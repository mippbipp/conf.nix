import { Rpc } from "@opencode/plugin/rpc";
import { Schema } from "effect";

const Trial = Schema.Struct({
  expiresAt: Schema.optional(Schema.Finite),
  limit: Schema.Finite,
  used: Schema.Finite,
});

const Allowance = Schema.Struct({
  limit: Schema.Finite,
  name: Schema.String,
  overage: Schema.optional(
    Schema.Struct({
      cap: Schema.Finite,
      charges: Schema.Finite,
      credits: Schema.Finite,
      currency: Schema.String,
      enabled: Schema.Boolean,
      rate: Schema.Finite,
    })
  ),
  trial: Schema.optional(Trial),
  used: Schema.Finite,
});
export const AccountUsage = Schema.Struct({
  allowances: Schema.Array(Allowance),
  checkedAt: Schema.Finite,
  plan: Schema.String,
  resetsAt: Schema.Finite,
});
export const UsageAnswer = Schema.Struct({
  account: Schema.NullOr(AccountUsage),
  credits: Schema.Record(Schema.String, Schema.Finite),
  error: Schema.optional(Schema.String),
});
export type AccountUsage = typeof AccountUsage.Type;
export type Allowance = typeof Allowance.Type;
export type UsageAnswer = typeof UsageAnswer.Type;

const UsageQuestion = Schema.Struct({
  sessionIDs: Schema.Array(Schema.String),
});

export const KiroRpc = Rpc.define({
  events: {
    updated: { schema: Schema.toStandardSchemaV1(Schema.Struct({})) },
  },
  id: "kiro",
  methods: {
    usage: {
      input: Schema.toStandardSchemaV1(UsageQuestion),
      output: Schema.toStandardSchemaV1(UsageAnswer),
    },
  },
});
