import type { Effect, Option } from "effect";
import { Context, Schema } from "effect";

import type { Account, AccountsPage } from "./account.ts";
import type { DecodeError } from "./decode-error.ts";

export class XRequestError extends Schema.TaggedError<
  XRequestError,
  { readonly brand: unique symbol }
>()("XRequestError", {
  message: Schema.String,
  status: Schema.Finite,
}) {}

export interface ChangeResponse {
  readonly id: Option.Option<string>;
  readonly status: number;
}

export class XSession extends Context.Service<
  XSession,
  {
    readonly block: (
      account: Account
    ) => Effect.Effect<ChangeResponse, XRequestError>;
    readonly blockedPage: (
      cursor: Option.Option<string>
    ) => Effect.Effect<AccountsPage, XRequestError | DecodeError>;
    readonly unblock: (
      account: Account
    ) => Effect.Effect<ChangeResponse, XRequestError>;
  }
>()("x-blocklist/x-session/XSession") {}
