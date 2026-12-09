import type { Effect } from "effect";
import { Context, Schema } from "effect";

import type { PullRequest } from "./github.ts";

export class GateError extends Schema.TaggedError<
  GateError,
  { readonly brand: unique symbol }
>()("GateError", { cause: Schema.Defect(), message: Schema.String }) {}

export interface FailedCheck {
  readonly log: string;
  readonly name: string;
  readonly url: string;
}

export interface GateVerdict {
  readonly failed: ReadonlyArray<FailedCheck>;
}

export class Gate extends Context.Service<
  Gate,
  {
    readonly verdict: (
      pr: PullRequest,
      sha: string
    ) => Effect.Effect<GateVerdict, GateError>;
  }
>()("flake-updater/gate") {}
