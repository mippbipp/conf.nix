import { Model, Provider } from "@opencode/plugin/effect";
import { Array as Arr, Predicate, Schema, String as Str } from "effect";

import { field, ID } from "./kiro.ts";

export const BUDGETS = new Map([
  ["low", 10_000],
  ["medium", 20_000],
  ["high", 30_000],
  ["xhigh", 50_000],
  ["max", 50_000],
]);
const PROMPT_EFFORTS = ["low", "medium", "high", "max"];
export const thinks = (id: string) => /claude/iu.test(id) || id === "auto";

export const KiroModel = Schema.Struct({
  context: Schema.Finite,
  efforts: Schema.Array(Schema.String),
  fields: Schema.Literals(["claude", "openai", ""]),
  id: Schema.String,
  images: Schema.Boolean,
  maxTokens: Schema.optional(Schema.Tuple([Schema.Finite, Schema.Finite])),
  name: Schema.String,
  off: Schema.optional(Schema.Boolean),
  output: Schema.Finite,
  summarized: Schema.optional(Schema.Boolean),
});
export type KiroModel = typeof KiroModel.Type;

export const decodeSaved = Schema.decodeUnknownOption(
  Schema.NonEmptyArray(KiroModel)
);
export const sameModels = Schema.toEquivalence(Schema.Array(KiroModel));

export const FALLBACK: ReadonlyArray<KiroModel> = [
  {
    context: 200_000,
    efforts: [],
    fields: "",
    id: "auto",
    images: true,
    name: "Auto",
    output: 64_000,
  },
];

const Values = Schema.Array(Schema.Unknown);
const Enum = field(Schema.Struct({ enum: field(Values) }));
const withProperties = <F extends Schema.Struct.Fields>(fields: F) => {
  const properties = field(Schema.Struct(fields));
  return field(Schema.Struct({ properties }));
};

const MaxTokens = Schema.Struct({
  maximum: field(Schema.Finite),
  minimum: field(Schema.Finite),
});
const RequestFields = Schema.Struct({
  max_tokens: field(MaxTokens),
  output_config: withProperties({ effort: Enum }),
  reasoning: withProperties({ effort: Enum }),
  thinking: withProperties({ display: Enum, type: Enum }),
});
const TokenLimits = Schema.Struct({
  maxInputTokens: field(Schema.Finite),
  maxOutputTokens: field(Schema.Finite),
});

const RequestFieldsSchema = Schema.Struct({ properties: field(RequestFields) });

const ListedModel = Schema.Struct({
  additionalModelRequestFieldsSchema: field(RequestFieldsSchema),
  modelId: Schema.String,
  modelName: field(Schema.String),
  supportedInputTypes: field(Schema.Array(Schema.Unknown)),
  tokenLimits: field(TokenLimits),
});
type ListedModel = typeof ListedModel.Type;
export const decodeListedModel = Schema.decodeUnknownOption(ListedModel);

type Fields = NonNullable<
  NonNullable<ListedModel["additionalModelRequestFieldsSchema"]>["properties"]
>;

function thinkingOf(
  fields: Fields
): Pick<KiroModel, "fields" | "efforts" | "off" | "summarized"> {
  const thinking = fields.thinking?.properties ?? {};
  const style = Predicate.isNotNullish(fields.output_config)
    ? "claude"
    : Predicate.isNotNullish(fields.reasoning)
      ? "openai"
      : "";
  const efforts =
    (style === "claude"
      ? fields.output_config?.properties?.effort?.enum
      : fields.reasoning?.properties?.effort?.enum) ?? [];
  return {
    efforts: Arr.filter(efforts, Predicate.isString),
    fields: style,
    off: (thinking.type?.enum ?? []).includes("disabled"),
    summarized: (thinking.display?.enum ?? []).includes("summarized"),
  };
}

export function modelOf(listed: ListedModel): KiroModel {
  const fields = listed.additionalModelRequestFieldsSchema?.properties ?? {};
  const maxTokens = fields.max_tokens;
  let name = listed.modelName ?? "";
  if (name === "" || name === listed.modelId) {
    name = listed.modelId === "auto" ? "Auto" : listed.modelId;
  }
  const model: KiroModel = {
    context: listed.tokenLimits?.maxInputTokens ?? 0,
    id: listed.modelId,
    images: Arr.some(
      listed.supportedInputTypes ?? [],
      (type) => Str.toUpperCase(String(type)) === "IMAGE"
    ),
    name,
    output: listed.tokenLimits?.maxOutputTokens ?? 0,
    ...thinkingOf(fields),
  };
  const maximum = maxTokens?.maximum ?? 0;
  return maximum > 0
    ? { ...model, maxTokens: [maxTokens?.minimum ?? 1, maximum] }
    : model;
}

function variantsOf(model: KiroModel): Array<Model.Variant> {
  let levels: ReadonlyArray<string> = [];
  if (model.fields === "claude") {
    levels = [...(model.off === true ? ["none"] : []), ...model.efforts];
  } else if (model.fields === "openai") {
    levels = model.efforts;
  } else if (thinks(model.id)) {
    levels = PROMPT_EFFORTS;
  }
  return Arr.map(levels, (effort) => ({
    id: Model.VariantID.make(effort),
    settings: { effort },
  }));
}

export function modelInfo(model: KiroModel): Model.Info {
  return {
    capabilities: {
      input: model.images ? ["text", "image"] : ["text"],
      output: ["text"],
      tools: true,
    },
    compatibility: {
      supportsEffortUpdates: false,
      supportsThinkingBlockBinding: false,
    },
    cost: [],
    enabled: true,
    id: Model.ID.make(model.id),
    limit: {
      context: model.context || 200_000,
      output: model.output || 32_000,
    },
    modelID: Model.ID.make(model.id),
    name: model.name,
    providerID: Provider.ID.make(ID),
    status: "active",
    time: { released: 0 },
    variants: variantsOf(model),
  };
}
