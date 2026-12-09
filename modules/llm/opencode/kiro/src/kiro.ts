import { Schema } from "effect";

export const ID = "kiro";

export const IDLE_SECONDS = 300;
export const HEADERS_SECONDS = 60;

export const field = <S extends Schema.Constraint>(schema: S) =>
  Schema.optional(Schema.NullOr(schema));

export const isOk = (status: number) => status >= 200 && status <= 299;

export const isSet = (value: number) => value !== 0 && !Number.isNaN(value);
