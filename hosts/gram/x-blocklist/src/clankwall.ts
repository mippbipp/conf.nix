import { Array as Arr, Context, Effect, Option, Schema } from "effect";

import type { AccountsPage } from "./account.ts";
import { DecodeError } from "./decode-error.ts";

export class ClankwallError extends Schema.TaggedError<
  ClankwallError,
  { readonly brand: unique symbol }
>()("ClankwallError", { message: Schema.String }) {}

export class Clankwall extends Context.Service<
  Clankwall,
  {
    readonly flaggedPage: (
      cursor: Option.Option<string>
    ) => Effect.Effect<AccountsPage, ClankwallError | DecodeError>;
  }
>()("x-blocklist/clankwall") {}

export const firstPage = "/api/accounts?flag=ai&limit=500";

const Response = Schema.Struct({
  accounts: Schema.Array(
    Schema.Struct({ id: Schema.String, username: Schema.String })
  ),
  next: Schema.NullOr(Schema.String),
});

const decodeResponse = Schema.decodeEffect(Schema.fromJsonString(Response));

export const decodeFlaggedPage = Effect.fn("decodeFlaggedPage")(function* (
  body: string
) {
  const response = yield* decodeResponse(body).pipe(
    Effect.mapError((cause) =>
      DecodeError.make({
        cause,
        message: "unexpected Clankwall response",
      })
    )
  );

  return {
    accounts: Arr.map(response.accounts, (entry) => ({
      handle: entry.username,
      id: entry.id,
    })),
    next: Option.fromNullishOr(response.next),
  } satisfies AccountsPage;
});
