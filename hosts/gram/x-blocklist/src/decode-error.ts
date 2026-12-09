import { Schema } from "effect";

export class DecodeError extends Schema.TaggedError<
  DecodeError,
  { readonly brand: unique symbol }
>()("DecodeError", { cause: Schema.Defect(), message: Schema.String }) {}
