import { assert, describe, it } from "@effect/vitest";
import type { RpcHandlers } from "@opencode/plugin/effect/rpc";
import {
  Array as Arr,
  Deferred,
  Effect,
  Fiber,
  type Schema,
  type Scope,
} from "effect";
import { TestClock } from "effect/testing";

import { KiroAccount } from "../src/account.ts";
import { KiroApiError } from "../src/failure.ts";
import type { AccountUsage, KiroRpc } from "../src/rpc.ts";
import { type Host as UsageHost, make as makeUsage } from "../src/usage.ts";
import { assertCloseTo } from "./assert.ts";
import { ticker } from "./signal.ts";

const ACCOUNT: AccountUsage = {
  allowances: [{ limit: 1000, name: "Credits", used: 12 }],
  checkedAt: 1_793_000_000_000,
  plan: "Kiro Pro",
  resetsAt: 1_793_491_200_000,
};

function fakeAccount() {
  const unused = Effect.die("the tracker doesn't call this");
  const read: Effect.Effect<AccountUsage, KiroApiError> =
    Effect.succeed(ACCOUNT);
  const fake = { read, reads: 0, started: ticker() };
  const service = KiroAccount.of({
    credentials: () => unused,
    models: unused,
    usage: Effect.suspend(() => {
      fake.reads += 1;
      fake.started.tick();
      return fake.read;
    }),
  });
  return Object.assign(fake, { service });
}

type Handler = RpcHandlers<typeof KiroRpc>["usage"];
const noErrors = (): never => {
  throw new Error("the usage method declares no errors");
};

function fakeHost(registers = true) {
  const store = new Map<string, Schema.Json>();
  const emitted: Array<string> = [];
  const handlers: Array<Handler> = [];
  const gates: Array<Deferred.Deferred<boolean>> = [];
  const held = ticker();
  const stored = ticker();
  const emits = ticker();
  const host: UsageHost = {
    rpc: {
      register: (_definition, registered) =>
        registers
          ? Effect.sync(() => {
              handlers.push(registered.usage);
              return {
                dispose: Effect.void,
                events: {
                  emit: (...[name]) =>
                    Effect.sync(() => {
                      emitted.push(name);
                      emits.tick();
                    }),
                },
              };
            })
          : Effect.fail("the RPC is unavailable"),
    },
    storage: {
      get: (key) =>
        Effect.suspend(() => {
          const value = store.get(key);
          const gate = gates.shift();
          return gate === undefined
            ? Effect.succeed(value)
            : Effect.sync(() => held.tick()).pipe(
                Effect.andThen(Deferred.await(gate)),
                Effect.as(value)
              );
        }),
      set: (key, value) =>
        Effect.sync(() => {
          store.set(key, value);
          stored.tick();
        }),
    },
  };
  return {
    ask: (...sessionIDs: Array<string>) =>
      Effect.fromOption(Arr.last(handlers)).pipe(
        Effect.orDie,
        Effect.flatMap((handler) =>
          handler({ sessionIDs }, { error: noErrors })
        )
      ),
    emits,
    emitted,
    held,
    holdNextRead: (gate: Deferred.Deferred<boolean>) => {
      gates.push(gate);
    },
    host,
    store,
    stored,
  };
}

const run = <A, E>(
  account: ReturnType<typeof fakeAccount>,
  effect: Effect.Effect<A, E, KiroAccount | Scope.Scope>
) =>
  effect.pipe(
    Effect.scoped,
    Effect.provideService(KiroAccount, account.service)
  );

describe("the usage tracker", () => {
  it.effect(
    "usage: a session's replies add up in storage, and the RPC answers what each session spent",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        const fake = fakeHost();
        const answer = yield* run(
          account,
          Effect.gen(function* () {
            const tracker = yield* makeUsage(fake.host);
            yield* tracker.record("ses_a", { credits: 0.091 });
            yield* fake.emits.reached(1);
            yield* tracker.record("ses_a", { credits: 0.25 });
            yield* fake.emits.reached(2);
            return yield* fake.ask("ses_a", "ses_b");
          })
        );
        assert.deepStrictEqual(answer.account, ACCOUNT);
        assert.isUndefined(answer.error);
        assertCloseTo(answer.credits.ses_a, 0.341);
        assert.strictEqual(answer.credits.ses_b, 0);
        assertCloseTo(fake.store.get("credits/ses_a"), 0.341);
        assert.isFalse(fake.store.has("credits/ses_b"));
        assert.deepStrictEqual(fake.emitted, ["updated", "updated"]);
      })
  );

  it.effect(
    "usage: a session's credits from an earlier run are read from storage",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        const fake = fakeHost();
        fake.store.set("credits/ses_old", 12.4);
        const answer = yield* run(
          account,
          Effect.gen(function* () {
            const tracker = yield* makeUsage(fake.host);
            yield* tracker.record("ses_old", { credits: 1 });
            yield* fake.stored.reached(1);
            return yield* fake.ask("ses_old");
          })
        );
        assertCloseTo(answer.credits.ses_old, 13.4);
        assertCloseTo(fake.store.get("credits/ses_old"), 13.4);
      })
  );

  it.effect(
    "usage: an account Kiro won't show is an error in the answer, not a failure",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        account.read = KiroApiError.fromReply(
          403,
          '{"message":"Not allowed","reason":null}'
        );
        const fake = fakeHost();
        const answer = yield* run(
          account,
          Effect.gen(function* () {
            yield* makeUsage(fake.host);
            return yield* fake.ask("ses_x");
          })
        );
        assert.deepStrictEqual(answer, {
          account: null,
          credits: { ses_x: 0 },
          error: "Kiro: Not allowed (HTTP 403)",
        });
      })
  );

  it.effect(
    "usage: the account is read again 60 seconds after a read that worked, not sooner",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        const fake = fakeHost();
        const reads = yield* run(
          account,
          Effect.gen(function* () {
            yield* makeUsage(fake.host);
            const seen: Array<number> = [];
            yield* fake.ask();
            seen.push(account.reads);
            yield* TestClock.adjust("59 seconds");
            yield* fake.ask();
            seen.push(account.reads);
            yield* TestClock.adjust("1 second");
            yield* fake.ask();
            seen.push(account.reads);
            return seen;
          })
        );
        assert.deepStrictEqual(reads, [1, 1, 2]);
      })
  );

  it.effect(
    "usage: the account is read again 10 seconds after a read that failed",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        account.read = KiroApiError.fromReply(500, "");
        const fake = fakeHost();
        const reads = yield* run(
          account,
          Effect.gen(function* () {
            yield* makeUsage(fake.host);
            const seen: Array<number> = [];
            yield* fake.ask();
            seen.push(account.reads);
            yield* TestClock.adjust("9 seconds");
            yield* fake.ask();
            seen.push(account.reads);
            yield* TestClock.adjust("1 second");
            yield* fake.ask();
            seen.push(account.reads);
            return seen;
          })
        );
        assert.deepStrictEqual(reads, [1, 1, 2]);
      })
  );

  it.effect(
    "usage: a reply ending while the account is being read counts, and starts no second read",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        const fake = fakeHost();
        const out = yield* run(
          account,
          Effect.gen(function* () {
            const gate = yield* Deferred.make<AccountUsage>();
            account.read = Deferred.await(gate);
            const tracker = yield* makeUsage(fake.host);
            yield* tracker.record("ses_a", { credits: 1 });
            yield* account.started.reached(1);
            yield* tracker.record("ses_a", { credits: 2 });
            yield* fake.stored.reached(2);
            const during = { emitted: [...fake.emitted], reads: account.reads };
            yield* Deferred.succeed(gate, ACCOUNT);
            yield* fake.emits.reached(1);
            return { answer: yield* fake.ask("ses_a"), during };
          })
        );
        assert.deepStrictEqual(out.during, { emitted: [], reads: 1 });
        assert.deepStrictEqual(fake.emitted, ["updated"]);
        assert.strictEqual(account.reads, 1);
        assert.strictEqual(out.answer.credits.ses_a, 3);
      })
  );

  it.effect(
    "usage: an RPC whose storage read answers late keeps a reply's credits counted meanwhile",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        const fake = fakeHost();
        fake.store.set("credits/ses_a", 5);
        const answer = yield* run(
          account,
          Effect.gen(function* () {
            const tracker = yield* makeUsage(fake.host);
            const gate = yield* Deferred.make<boolean>();
            fake.holdNextRead(gate);
            const asking = yield* Effect.forkChild(fake.ask("ses_a"));
            yield* fake.held.reached(1);
            yield* tracker.record("ses_a", { credits: 1 });
            yield* fake.stored.reached(1);
            yield* Deferred.succeed(gate, true);
            const late = yield* Fiber.join(asking);
            yield* tracker.record("ses_a", { credits: 2 });
            yield* fake.stored.reached(2);
            return late;
          })
        );
        assert.strictEqual(answer.credits.ses_a, 6);
        assert.strictEqual(fake.store.get("credits/ses_a"), 8);
      })
  );

  it.effect(
    "usage: when the RPC can't be registered, replies still count and nothing is emitted",
    () =>
      Effect.gen(function* () {
        const account = fakeAccount();
        const fake = fakeHost(false);
        yield* run(
          account,
          Effect.gen(function* () {
            const tracker = yield* makeUsage(fake.host);
            yield* tracker.record("ses_a", { credits: 0.5 });
            yield* fake.stored.reached(1);
          })
        );
        assert.strictEqual(fake.store.get("credits/ses_a"), 0.5);
        assert.deepStrictEqual(fake.emitted, []);
      })
  );
});
