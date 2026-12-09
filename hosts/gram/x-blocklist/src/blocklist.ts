import {
  Array as Arr,
  Duration,
  Effect,
  HashSet,
  Option,
  Random,
} from "effect";

import type { Account, AccountsPage } from "./account.ts";
import { Clankwall, ClankwallError } from "./clankwall.ts";
import { Settings } from "./settings.ts";
import { XSession } from "./x-session.ts";
import type { ChangeResponse } from "./x-session.ts";

export interface Action {
  readonly confirmed: boolean;
  readonly handle: string;
  readonly id: string;
  readonly kind: "block" | "unblock";
  readonly status: number;
}

export interface Report {
  readonly actions: ReadonlyArray<Action>;
  readonly blockedBefore: number;
  readonly flagged: number;
  readonly pending: { readonly block: number; readonly unblock: number };
  readonly stoppedAt: Option.Option<number>;
}

const stopStatuses: ReadonlySet<number> = new Set([401, 403, 429]);

const readAll = Effect.fnUntraced(function* <E, R>(
  page: (cursor: Option.Option<string>) => Effect.Effect<AccountsPage, E, R>
) {
  const accounts: Array<Account> = [];
  let cursor = Option.none<string>();

  do {
    const current = yield* page(cursor);

    accounts.push(...current.accounts);
    cursor = Arr.isReadonlyArrayNonEmpty(current.accounts)
      ? current.next
      : Option.none();
  } while (Option.isSome(cursor));

  return accounts;
});

const idsOf = (accounts: ReadonlyArray<Account>) =>
  HashSet.fromIterable(Arr.map(accounts, (entry) => entry.id));

export const run = Effect.fn("Blocklist.run")(function* () {
  const x = yield* XSession;
  const clankwall = yield* Clankwall;
  const settings = yield* Settings;
  const flagged = yield* readAll(clankwall.flaggedPage);

  if (!Arr.isReadonlyArrayNonEmpty(flagged)) {
    return yield* ClankwallError.make({
      message: "Clankwall lists no accounts",
    });
  }

  const blocked = yield* readAll(x.blockedPage);
  const flaggedIds = idsOf(flagged);
  const blockedIds = idsOf(blocked);

  const toBlock = Arr.filter(
    Arr.dedupeWith(flagged, (a, b) => a.id === b.id),
    (entry) => !HashSet.has(blockedIds, entry.id)
  );

  const toUnblock = Arr.filter(
    blocked,
    (entry) => !HashSet.has(flaggedIds, entry.id)
  );

  const planned = [
    ...Arr.map(toBlock, (target) => ({ kind: "block" as const, target })),
    ...Arr.map(toUnblock, (target) => ({ kind: "unblock" as const, target })),
  ];

  const pause = Effect.flatMap(
    Random.nextIntBetween(settings.pause.min, settings.pause.max),
    (millis) => Effect.sleep(Duration.millis(millis))
  );

  const send = (kind: Action["kind"], target: Account) =>
    kind === "block" ? x.block(target) : x.unblock(target);

  const actions: Array<Action> = [];
  let stoppedAt = Option.none<number>();

  for (const { kind, target } of settings.dryRun ? [] : planned) {
    if (Arr.isReadonlyArrayNonEmpty(actions)) {
      yield* pause;
    }

    const response: ChangeResponse = yield* send(kind, target);

    actions.push({
      confirmed:
        response.status === 200 && Option.contains(response.id, target.id),
      handle: target.handle,
      id: target.id,
      kind,
      status: response.status,
    });

    if (stopStatuses.has(response.status)) {
      stoppedAt = Option.some(response.status);
      break;
    }
  }

  const done = (kind: Action["kind"]) =>
    Arr.filter(actions, (action) => action.kind === kind && action.confirmed)
      .length;

  return {
    actions,
    blockedBefore: blocked.length,
    flagged: flagged.length,
    pending: {
      block: toBlock.length - done("block"),
      unblock: toUnblock.length - done("unblock"),
    },
    stoppedAt,
  } satisfies Report;
});
