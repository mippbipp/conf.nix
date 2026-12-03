// What the plugin's modules share: its provider id, how long Kiro may take,
// and how they read Kiro's JSON. How they send requests is in http.ts.

import { Schema } from "effect";

export const ID = "kiro";

// Kiro's reply is dropped after this long with nothing from Kiro, the
// default of kiro-cli's own watchdog (api.streamIdleHardTimeout). A 504
// that OpenCode retries.
export const IDLE_SECONDS = 300;
// how long Kiro may take to answer a request this plugin sends itself
// (the one resent with a refreshed token) before it starts the reply
export const HEADERS_SECONDS = 60;

// a field kiro-cli or the IDE may leave out, or write as null
export const field = <S extends Schema.Constraint>(schema: S) =>
  Schema.optional(Schema.NullOr(schema));

// isOk is whether an HTTP status is a 2xx. HttpClientResponse.filterStatusOk
// would fail with the response behind an HttpClientError, and each caller
// reads the status and body itself.
export const isOk = (status: number) => status >= 200 && status <= 299;

// isSet is whether a number Kiro or the request gave is set: not 0, and not NaN
export const isSet = (value: number) => value !== 0 && !Number.isNaN(value);
