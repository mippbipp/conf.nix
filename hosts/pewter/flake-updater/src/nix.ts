import type { Effect } from "effect";
import { Context, Schema } from "effect";

export class NixError extends Schema.TaggedError<
  NixError,
  { readonly brand: unique symbol }
>()("NixError", { cause: Schema.Defect(), message: Schema.String }) {}

export class Nix extends Context.Service<
  Nix,
  {
    readonly update: Effect.Effect<void, NixError>;
  }
>()("flake-updater/nix") {}
