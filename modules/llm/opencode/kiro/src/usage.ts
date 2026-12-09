import type { Plugin } from "@opencode/plugin/effect";
import type { RpcHandlers, RpcRegistration } from "@opencode/plugin/effect/rpc";
import {
  Effect,
  Exit,
  Option,
  Schema,
  type Scope,
  Semaphore,
  String as Str,
} from "effect";

import { KiroAccount } from "./account.ts";
import type { Usage } from "./conversation.ts";
import { fromCause } from "./failure.ts";
import { KiroRpc, type UsageAnswer } from "./rpc.ts";

export interface Host {
  readonly rpc: {
    readonly register: (
      definition: typeof KiroRpc,
      handlers: RpcHandlers<typeof KiroRpc>
    ) => Effect.Effect<RpcRegistration<typeof KiroRpc>, unknown, Scope.Scope>;
  };
  readonly storage: Pick<Plugin.Context["storage"], "get" | "set">;
}

type AccountNow = Omit<UsageAnswer, "credits">;

const creditsKey = (sessionID: string) => `credits/${sessionID}`;
const decodeCredits = Schema.decodeUnknownOption(Schema.Finite);

export interface Tracker {
  readonly record: (
    sessionID: string | undefined,
    usage: Pick<Usage, "credits">
  ) => Effect.Effect<void>;
}

export const make = Effect.fn("Usage.make")(function* (host: Host) {
  const account = yield* KiroAccount;
  const scope = yield* Effect.scope;

  const [usageCached, usageStale] = yield* Effect.cachedInvalidateWithTTL(
    account.usage,
    (exit) => (Exit.isSuccess(exit) ? "60 seconds" : "10 seconds")
  );
  const accountNow = usageCached.pipe(
    Effect.map((usage): AccountNow => ({ account: usage })),
    Effect.catchCause((cause) =>
      Effect.succeed({
        account: null,
        error: Str.slice(0, 200)(fromCause(cause).message),
      })
    )
  );

  const credits = new Map<string, number>();
  const creditLock = yield* Semaphore.make(1);
  const creditsOf = Effect.fnUntraced(function* (sessionID: string) {
    const known = credits.get(sessionID);
    if (known !== undefined) {
      return known;
    }
    const stored = yield* host.storage.get(creditsKey(sessionID));
    const saved = Option.getOrElse(decodeCredits(stored), () => 0);
    const total = credits.get(sessionID) ?? saved;
    credits.set(sessionID, total);
    return total;
  });
  const addCredits = Effect.fnUntraced(function* (
    sessionID: string,
    spent: number
  ) {
    const total = (yield* creditsOf(sessionID)) + spent;
    credits.set(sessionID, total);
    yield* host.storage.set(creditsKey(sessionID), total);
  }, creditLock.withPermits(1));

  // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- OpenCode's RPC API fails with unknown
  const registration = yield* host.rpc
    .register(KiroRpc, {
      usage: Effect.fnUntraced(function* ({ sessionIDs }) {
        const spent: Record<string, number> = {};
        for (const id of sessionIDs) {
          spent[id] = yield* creditsOf(id);
        }
        const answer: UsageAnswer = { ...(yield* accountNow), credits: spent };
        return answer;
      }),
    })
    .pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("Kiro: registering the usage RPC failed", cause)
      )
    );
  const emitUpdated =
    registration === undefined
      ? Effect.void
      : // oxlint-disable-next-line effecttsgo/any-unknown-in-error-context -- OpenCode's RPC fails with unknown
        registration.events.emit("updated", {}).pipe(Effect.ignore);

  const refreshing = yield* Semaphore.make(1);
  const refreshUsage = usageStale.pipe(
    Effect.andThen(accountNow),
    Effect.andThen(emitUpdated),
    Effect.ignore,
    refreshing.withPermitsIfAvailable(1)
  );

  const record: Tracker["record"] = Effect.fnUntraced(
    function* (sessionID, usage) {
      if (sessionID !== undefined && sessionID !== "" && usage.credits > 0) {
        yield* addCredits(sessionID, usage.credits);
      }
      yield* refreshUsage;
    },
    Effect.catchCause((cause) =>
      Effect.logWarning("Kiro: counting a reply's credits failed", cause)
    ),
    Effect.forkIn(scope),
    Effect.asVoid
  );

  return { record } satisfies Tracker;
});
