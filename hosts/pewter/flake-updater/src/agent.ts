import type { Effect, Option } from "effect";
import { Context, Schema } from "effect";

export class AgentError extends Schema.TaggedError<
  AgentError,
  { readonly brand: unique symbol }
>()("AgentError", {
  message: Schema.String,
  reason: Schema.Literals(["unavailable", "failed"]),
  session: Schema.optionalKey(Schema.String),
}) {}

export class RepairReport extends Schema.Class<
  RepairReport,
  { readonly brand: unique symbol }
>("RepairReport")({
  filesChanged: Schema.Array(Schema.String),
  outcome: Schema.Literals(["fixed", "reverted", "gave-up"]),
  revertedInputs: Schema.Array(Schema.String),
  summary: Schema.String,
}) {}

export interface RepairRequest {
  readonly changes: string;
  readonly failures: string;
  readonly feedback: Option.Option<string>;
  readonly mainLock: string;
  readonly pr: number;
  readonly round: number;
  readonly session: Option.Option<string>;
  readonly title: string;
}

export interface RepairResult {
  readonly report: RepairReport;
  readonly session: string;
}

export class Agent extends Context.Service<
  Agent,
  {
    readonly repair: (
      request: RepairRequest
    ) => Effect.Effect<RepairResult, AgentError>;
    readonly workspace: string;
  }
>()("flake-updater/agent") {}
