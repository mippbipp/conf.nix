import { createHash, randomBytes, randomUUID } from "node:crypto";

import {
  Array as Arr,
  Cause,
  Effect,
  Exit,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  Scope,
  Sink,
  Stream,
  String as Str,
} from "effect";

import {
  type Failure,
  brokeOff,
  emptyReply,
  fromBody,
  fromException,
  toError,
  toResponse,
} from "./failure.ts";
import { field, IDLE_SECONDS, isSet } from "./kiro.ts";
import { BUDGETS, type KiroModel, thinks } from "./models.ts";

interface Block {
  cache_control?: unknown;
  content?: string | Array<Block>;
  id?: string;
  input?: unknown;
  is_error?: boolean;
  name?: string;
  source?: {
    content?: string | Array<Block>;
    data?: string;
    media_type?: string;
    type?: string;
  };
  text?: string;
  title?: string;
  tool_use_id?: string;
  type?: string;
}
interface Message {
  content?: string | Array<Block>;
  role?: string;
}
interface Tool {
  cache_control?: unknown;
  description?: string;
  input_schema?: unknown;
  name?: string;
  type?: string;
}
interface OutputFormat {
  schema?: unknown;
  type?: string;
}
export interface MessagesRequest {
  max_tokens?: number;
  messages?: Array<Message>;
  model?: string;
  output_config?: { effort?: string; format?: OutputFormat };
  output_format?: OutputFormat;
  stream?: boolean;
  system?: string | Array<Block>;
  thinking?: { budget_tokens?: number; type?: string };
  tools?: Array<Tool>;
}

const Text = Schema.optional(Schema.String);
const Flag = Schema.optional(Schema.Boolean);
const Count = Schema.optional(Schema.Finite);
const Anything = Schema.optional(Schema.Unknown);
const lazyBlock = Schema.suspend((): Schema.Codec<Block> => BlockSchema);
const BlockList = Schema.mutable(Schema.Array(lazyBlock));
const Blocks = Schema.optional(Schema.Union([Schema.String, BlockList]));
const Source = Schema.Struct({
  content: Blocks,
  data: Text,
  media_type: Text,
  type: Text,
});
const BlockSchema: Schema.Codec<Block> = Schema.Struct({
  cache_control: Anything,
  content: Blocks,
  id: Text,
  input: Anything,
  is_error: Flag,
  name: Text,
  source: Schema.optional(Source),
  text: Text,
  title: Text,
  tool_use_id: Text,
  type: Text,
});
const MessageSchema = Schema.Struct({ content: Blocks, role: Text });
const ToolSchema = Schema.Struct({
  cache_control: Anything,
  description: Text,
  input_schema: Anything,
  name: Text,
  type: Text,
});
const OutputFormatSchema = Schema.Struct({ schema: Anything, type: Text });
const OutputConfig = Schema.Struct({
  effort: Text,
  format: Schema.optional(OutputFormatSchema),
});
const Thinking = Schema.Struct({ budget_tokens: Count, type: Text });
const MessageList = Schema.mutable(Schema.Array(MessageSchema));
const ToolList = Schema.mutable(Schema.Array(ToolSchema));
export const MessagesRequestSchema: Schema.Codec<MessagesRequest> =
  Schema.Struct({
    max_tokens: Count,
    messages: Schema.optional(MessageList),
    model: Text,
    output_config: Schema.optional(OutputConfig),
    output_format: Schema.optional(OutputFormatSchema),
    stream: Flag,
    system: Blocks,
    thinking: Schema.optional(Thinking),
    tools: Schema.optional(ToolList),
  });

interface KiroImage {
  format: string;
  source: { bytes: string };
}
interface ToolResult {
  content: Array<{ text: string }>;
  status: "success" | "error";
  toolUseId: string;
}
interface CachePoint {
  type: "default";
}
type KiroTool =
  | {
      cachePoint?: never;
      toolSpecification: {
        description: string;
        inputSchema: { json: unknown };
        name: string;
      };
    }
  | { cachePoint: CachePoint; toolSpecification?: never };
interface UserInput {
  cachePoint?: CachePoint;
  content: string;
  images?: Array<KiroImage>;
  modelId: string;
  origin: "KIRO_CLI";
  userInputMessageContext?: {
    toolResults?: Array<ToolResult>;
    tools?: Array<KiroTool>;
  };
}
interface ToolUse {
  input: object;
  name: string;
  toolUseId: string;
}
interface AssistantResponse {
  cachePoint?: CachePoint;
  content: string;
  toolUses?: Array<ToolUse>;
}
interface Entry {
  assistantResponseMessage?: AssistantResponse;
  userInputMessage?: UserInput;
}
// oxlint-disable-next-line typescript/consistent-type-definitions -- a type alias, so it is assignable to the Record Rec.isEmptyRecord takes
type Fields = {
  max_tokens?: number;
  output_config?: { effort: string };
  reasoning?: { effort: string };
  thinking?: { display?: "summarized"; type: "adaptive" | "disabled" };
};
export interface KiroRequest {
  additionalModelRequestFields?: Fields;
  agentMode: "vibe";
  conversationState: {
    agentTaskType: "vibe";
    chatTriggerType: "MANUAL";
    conversationId: string;
    currentMessage: { userInputMessage: UserInput };
    history?: Array<Entry>;
  };
  profileArn?: string;
}

const PROCEED = "Please proceed with the task.";
const NO_RESULT = "Tool use was interrupted and did not produce a result.";
const RESULT_LIMIT = 250_000;
const TOOL_ID = /^[a-zA-Z0-9_.:-]{1,64}$/u;

const toolID = (id: string | undefined) =>
  id !== undefined && id !== "" && TOOL_ID.test(id)
    ? id
    : `t_${Str.slice(
        0,
        32
      )(
        createHash("sha256")
          .update(id ?? "")
          .digest("base64url")
      )}`;

// Kiro answers a tool named past 64 characters, or outside these, "Invalid
// tool use format." and won't raise the limit (kirodotdev/Kiro#7684), and
// MCP tool names can run longer.
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/u;

const toolName = (given = "") => {
  if (TOOL_NAME.test(given)) {
    return given;
  }
  const hash = Str.slice(
    0,
    12
  )(createHash("sha256").update(given).digest("hex"));
  const head = Str.replaceAll(/[^a-zA-Z0-9_-]/gu, "_")(given);
  return `${Str.slice(0, 64 - 1 - hash.length)(head)}_${hash}`;
};

function toolNames(req: MessagesRequest) {
  const names = new Map<string, string>();
  const add = (name: string | undefined) => {
    if (!Predicate.isString(name) || name === "") {
      return;
    }
    const sentAs = toolName(name);
    if (sentAs !== name) {
      names.set(sentAs, name);
    }
  };
  for (const tool of req.tools ?? []) {
    add(tool?.name);
  }
  for (const message of req.messages ?? []) {
    if (Arr.isArray(message.content)) {
      for (const block of message.content) {
        if (block?.type === "tool_use") {
          add(block.name);
        }
      }
    }
  }
  return names;
}

function imageFormat(mediaType: string | undefined) {
  const lower = Str.toLowerCase(mediaType ?? "");
  const format = Str.replace(/^image\//u, "")(lower);
  if (format === "jpg") {
    return "jpeg";
  }
  if (format === "" || format === lower) {
    return "png";
  }
  return format;
}

function addImage(images: Array<KiroImage>, block: Block) {
  if (
    block.source?.type === "base64" &&
    block.source.data !== undefined &&
    block.source.data !== ""
  ) {
    images.push({
      format: imageFormat(block.source.media_type),
      source: { bytes: block.source.data },
    });
  }
}
const addImages = (images: Array<KiroImage>, blocks: Array<Block>) => {
  for (const block of blocks) {
    if (block?.type === "image") {
      addImage(images, block);
    }
  }
};

const textOf = (content: string | Array<Block> | undefined): string =>
  Predicate.isString(content)
    ? content
    : Arr.isArray(content)
      ? Arr.join(
          Arr.flatMap(content, (block) =>
            block?.type === "text" ? [block.text ?? ""] : []
          ),
          "\n\n"
        )
      : "";
const joinNonEmpty = (head: string, tail: string) =>
  head !== "" && tail !== "" ? `${head}\n\n${tail}` : head + tail;

function documentText(block: Block) {
  const title =
    block.title === undefined || block.title === "" ? "" : `${block.title}\n`;
  if (block.source?.type === "text") {
    return title + (block.source.data ?? "");
  }
  if (block.source?.type === "content") {
    return title + textOf(block.source.content);
  }
  return `${title}[a ${block.source?.media_type ?? "document"} attachment]`;
}

interface Thinking {
  budget?: number;
  fields?: Fields;
}

function effortFields(kiroModel: KiroModel, effort: string): Fields {
  const fields: Fields = {};
  if (kiroModel.fields === "openai") {
    if (kiroModel.efforts.includes(effort)) {
      fields.reasoning = { effort };
    }
  } else if (effort === "none") {
    if (kiroModel.off === true) {
      fields.thinking = { type: "disabled" };
    }
  } else if (kiroModel.efforts.includes(effort)) {
    fields.thinking =
      kiroModel.summarized === true
        ? { display: "summarized", type: "adaptive" }
        : { type: "adaptive" };
    fields.output_config = { effort };
  }
  return fields;
}

function thinkingFields(
  req: MessagesRequest,
  kiroModel: KiroModel,
  effort: string | undefined
): Fields {
  const fields =
    effort === undefined || effort === ""
      ? {}
      : effortFields(kiroModel, effort);
  const limits = kiroModel.maxTokens;
  if (
    limits !== undefined &&
    req.max_tokens !== undefined &&
    req.max_tokens > 0
  ) {
    fields.max_tokens = Math.min(
      Math.max(req.max_tokens, limits[0]),
      limits[1]
    );
  }
  return fields;
}

function thinkingOf(
  req: MessagesRequest,
  model: string,
  kiroModel: KiroModel | undefined
): Thinking {
  const effort = req.output_config?.effort;
  if (kiroModel !== undefined && kiroModel.fields !== "") {
    const fields = thinkingFields(req, kiroModel, effort);
    return Rec.isEmptyRecord<string, unknown>(fields) ? {} : { fields };
  }
  if (!thinks(model)) {
    return {};
  }
  if (
    req.thinking?.type === "enabled" &&
    req.thinking.budget_tokens !== undefined &&
    req.thinking.budget_tokens > 0
  ) {
    return { budget: req.thinking.budget_tokens };
  }
  const budget =
    effort === undefined || effort === "" ? undefined : BUDGETS.get(effort);
  return budget === undefined || !isSet(budget) ? {} : { budget };
}

function formatText(req: MessagesRequest) {
  const format = req.output_config?.format ?? req.output_format;
  if (
    format?.type !== "json_schema" ||
    !Predicate.isObjectOrArray(format.schema)
  ) {
    return "";
  }
  // oxlint-disable-next-line effecttsgo/global-json -- the schema was parsed from the request's JSON body, so stringify cannot throw
  const schema = JSON.stringify(format.schema);
  return `Respond with a single JSON value and nothing else, matching this JSON schema:\n${schema}.`;
}

type KiroMessage = UserInput | AssistantResponse;

type Marked = WeakSet<KiroMessage>;
function mark(marked: Marked, message: KiroMessage, blocks: Array<Block>) {
  if (Arr.some(blocks, (block) => Boolean(block?.cache_control))) {
    marked.add(message);
  }
}

const blocksOf = (message: Message): Array<Block> =>
  Predicate.isString(message.content)
    ? [{ text: message.content, type: "text" }]
    : (message.content ?? []);

function assistantResponse(blocks: Array<Block>): AssistantResponse {
  const texts: Array<string> = [];
  const uses: Array<ToolUse> = [];
  for (const block of blocks) {
    if (
      block?.type === "text" &&
      block.text !== undefined &&
      block.text !== ""
    ) {
      texts.push(block.text);
    } else if (block?.type === "tool_use") {
      const input = Predicate.isObject(block.input) ? block.input : {};
      uses.push({
        input,
        name: toolName(block.name),
        toolUseId: toolID(block.id),
      });
    }
  }
  return { content: Arr.join(texts, "\n\n"), toolUses: uses };
}

function toolResult(block: Block): ToolResult {
  let out = textOf(block.content);
  if (out.length > RESULT_LIMIT) {
    out = `${Str.slice(0, RESULT_LIMIT)(out)}\n… (cut)`;
  }
  return {
    content: [{ text: out === "" ? "(no output)" : out }],
    status: block.is_error === true ? "error" : "success",
    toolUseId: toolID(block.tool_use_id),
  };
}

function userInput(blocks: Array<Block>, model: string): UserInput {
  const texts: Array<string> = [];
  const images: Array<KiroImage> = [];
  const results: Array<ToolResult> = [];
  for (const block of blocks) {
    if (block?.type === "text") {
      if (block.text !== undefined && block.text !== "") {
        texts.push(block.text);
      }
    } else if (block?.type === "document") {
      texts.push(documentText(block));
    } else if (block?.type === "image") {
      addImage(images, block);
    } else if (block?.type === "tool_result") {
      results.push(toolResult(block));
      if (Arr.isArray(block.content)) {
        addImages(images, block.content);
      }
    }
  }
  const input: UserInput = {
    content: Arr.join(texts, "\n\n"),
    images,
    modelId: model,
    origin: "KIRO_CLI",
  };
  if (results.length > 0) {
    input.userInputMessageContext = { toolResults: results };
  }
  return input;
}

function addAssistant(
  entries: Array<Entry>,
  response: AssistantResponse
): AssistantResponse {
  const prev = entries.at(-1)?.assistantResponseMessage;
  if (prev === undefined) {
    entries.push({ assistantResponseMessage: response });
    return response;
  }
  prev.content = joinNonEmpty(prev.content, response.content);
  (prev.toolUses ??= []).push(...(response.toolUses ?? []));
  return prev;
}

function addUser(entries: Array<Entry>, input: UserInput): UserInput {
  const prev = entries.at(-1)?.userInputMessage;
  if (prev === undefined) {
    entries.push({ userInputMessage: input });
    return input;
  }
  prev.content = joinNonEmpty(prev.content, input.content);
  (prev.images ??= []).push(...(input.images ?? []));
  const results = input.userInputMessageContext?.toolResults ?? [];
  if (results.length > 0) {
    ((prev.userInputMessageContext ??= {}).toolResults ??= []).push(...results);
  }
  return prev;
}

function entriesOf(
  req: MessagesRequest,
  model: string,
  marked: Marked
): Array<Entry> {
  const entries: Array<Entry> = [];
  for (const message of req.messages ?? []) {
    const blocks = blocksOf(message);
    const dropped =
      message.role === "system" &&
      !Arr.some(
        blocks,
        (block) => block?.type === "text" && Boolean(block.text)
      );
    if (message.role === "assistant") {
      const response = assistantResponse(blocks);
      if (response.content !== "" || (response.toolUses?.length ?? 0) > 0) {
        mark(marked, addAssistant(entries, response), blocks);
      }
    } else if (!dropped) {
      mark(marked, addUser(entries, userInput(blocks, model)), blocks);
    }
  }
  return entries;
}

function dropLeading(entries: Array<Entry>) {
  while (entries.length > 0) {
    const first = entries[0]?.userInputMessage;
    if (
      first !== undefined &&
      !(
        first.userInputMessageContext !== undefined &&
        first.content === "" &&
        (first.images?.length ?? 0) === 0
      )
    ) {
      delete first.userInputMessageContext;
      break;
    }
    entries.shift();
  }
}

function currentMessage(entries: Array<Entry>, model: string): UserInput {
  const last = entries.at(-1)?.userInputMessage;
  if (last !== undefined) {
    return last;
  }
  const current: UserInput = {
    content: "",
    images: [],
    modelId: model,
    origin: "KIRO_CLI",
  };
  entries.push({ userInputMessage: current });
  return current;
}

function answerCalls(entries: Array<Entry>) {
  Arr.forEach(entries, (entry, i) => {
    const input = entry.userInputMessage;
    if (input === undefined) {
      return;
    }
    const calls = entries[i - 1]?.assistantResponseMessage?.toolUses ?? [];
    const results = input.userInputMessageContext?.toolResults ?? [];
    const answered = new Set<string>();
    const kept: Array<ToolResult> = [];
    for (const result of results) {
      if (
        !answered.has(result.toolUseId) &&
        Arr.some(calls, (call) => call.toolUseId === result.toolUseId)
      ) {
        answered.add(result.toolUseId);
        kept.push(result);
      }
    }
    for (const call of calls) {
      if (!answered.has(call.toolUseId)) {
        answered.add(call.toolUseId);
        kept.push({
          content: [{ text: NO_RESULT }],
          status: "error",
          toolUseId: call.toolUseId,
        });
      }
    }
    delete input.userInputMessageContext;
    if (kept.length > 0) {
      input.userInputMessageContext = { toolResults: kept };
    }
    if (input.content === "" && input.userInputMessageContext === undefined) {
      input.content = PROCEED;
    }
  });
}

function keepLatestImages(entries: Array<Entry>) {
  let latest = -1;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    if ((entries[i]?.userInputMessage?.images?.length ?? 0) > 0) {
      latest = i;
      break;
    }
  }
  Arr.forEach(entries, (entry, i) => {
    const input = entry.userInputMessage;
    if (
      input !== undefined &&
      (i !== latest || (input.images?.length ?? 0) === 0)
    ) {
      delete input.images;
    }
  });
}

function systemText(req: MessagesRequest, budget: number | undefined) {
  let system = Predicate.isString(req.system) ? req.system : textOf(req.system);
  const format = formatText(req);
  if (format !== "") {
    system = system === "" ? format : `${system}\n\n${format}`;
  }
  if (budget !== undefined && isSet(budget)) {
    system = `<thinking_mode>enabled</thinking_mode><max_thinking_length>${budget}</max_thinking_length>${
      system === "" ? "" : `\n${system}`
    }`;
  }
  return system;
}

function kiroTools(
  req: MessagesRequest,
  entries: Array<Entry>
): Array<KiroTool> {
  const tools: Array<KiroTool> = [];
  const offered = new Set<string>();
  const EMPTY = { properties: {}, type: "object" };
  for (const tool of req.tools ?? []) {
    const given = tool?.name;
    const server = (kind: string | undefined) =>
      kind !== undefined &&
      kind !== "" &&
      kind !== "custom" &&
      !Predicate.isTruthy(tool.input_schema);
    if (given !== undefined && given !== "" && !server(tool.type)) {
      const name = toolName(given);
      offered.add(name);
      tools.push({
        toolSpecification: {
          description:
            tool.description === undefined || tool.description === ""
              ? given
              : tool.description,
          inputSchema: { json: tool.input_schema ?? EMPTY },
          name,
        },
      });
      if (Predicate.isTruthy(tool.cache_control)) {
        tools.push({ cachePoint: { type: "default" } });
      }
    }
  }
  for (const entry of entries) {
    for (const call of entry.assistantResponseMessage?.toolUses ?? []) {
      if (!offered.has(call.name)) {
        offered.add(call.name);
        tools.push({
          toolSpecification: {
            description: "Tool",
            inputSchema: { json: EMPTY },
            name: call.name,
          },
        });
      }
    }
  }
  return tools;
}

// placeCachePoints puts a cachePoint on each marked message. Kiro's
// cachePoint is Bedrock's: it caches the prompt up to the point, and a
// request may hold 4 at most; past that the last ones are kept, as they
// cover the most of the prompt
function placeCachePoints(
  tools: Array<KiroTool>,
  entries: Array<Entry>,
  marked: Marked
) {
  const points: Array<() => void> = [];
  for (const tool of tools) {
    if (tool.cachePoint !== undefined) {
      points.push(() => {
        tools.splice(tools.indexOf(tool), 1);
      });
    }
  }
  for (const entry of entries) {
    const message = entry.userInputMessage ?? entry.assistantResponseMessage;
    if (message !== undefined && marked.has(message)) {
      message.cachePoint = { type: "default" };
      points.push(() => {
        delete message.cachePoint;
      });
    }
  }
  for (const drop of points.slice(0, Math.max(0, points.length - 4))) {
    drop();
  }
}

const kiroRequest =
  (req: MessagesRequest, model: string, { budget, fields }: Thinking) =>
  (profile: string): KiroRequest => {
    const marked: Marked = new WeakSet();
    const entries = entriesOf(req, model, marked);
    dropLeading(entries);
    const current = currentMessage(entries, model);
    answerCalls(entries);
    keepLatestImages(entries);
    for (const entry of entries) {
      if (
        entry.assistantResponseMessage !== undefined &&
        (entry.assistantResponseMessage.toolUses?.length ?? 0) === 0
      ) {
        delete entry.assistantResponseMessage.toolUses;
      }
    }
    const first = entries[0]?.userInputMessage ?? current;
    const system = systemText(req, budget);
    if (system !== "") {
      first.content = `${system}\n\n${first.content}`;
    }
    if (Arr.isArray(req.system)) {
      mark(marked, first, req.system);
    }

    const tools = kiroTools(req, entries);
    if (tools.length > 0) {
      (current.userInputMessageContext ??= {}).tools = tools;
    }
    placeCachePoints(tools, entries, marked);

    const out: KiroRequest = {
      agentMode: "vibe",
      conversationState: {
        agentTaskType: "vibe",
        chatTriggerType: "MANUAL",
        conversationId: randomUUID(),
        currentMessage: { userInputMessage: current },
      },
    };
    if (entries.length > 1) {
      out.conversationState.history = entries.slice(0, -1);
    }
    if (profile !== "") {
      out.profileArn = profile;
    }
    if (fields !== undefined) {
      out.additionalModelRequestFields = fields;
    }
    return out;
  };

const HEADER_SIZES = new Map([
  [0, 0],
  [1, 0],
  [2, 1],
  [3, 2],
  [4, 4],
  [5, 8],
  [8, 8],
  [9, 16],
]);

function frameHeaders(headers: Uint8Array) {
  const out: Record<string, string> = {};
  const dec = new TextDecoder();
  const view = new DataView(
    headers.buffer,
    headers.byteOffset,
    headers.byteLength
  );
  let i = 0;
  while (i < headers.length) {
    const nameLength = view.getUint8(i);
    if (headers.length < i + 2 + nameLength) {
      break;
    }
    const name = dec.decode(headers.subarray(i + 1, i + 1 + nameLength));
    const type = view.getUint8(i + 1 + nameLength);
    i += 2 + nameLength;
    if (type === 6 || type === 7) {
      if (headers.length < i + 2) {
        break;
      }
      const length = view.getUint16(i);
      if (headers.length < i + 2 + length) {
        break;
      }
      if (type === 7) {
        out[name] = dec.decode(headers.subarray(i + 2, i + 2 + length));
      }
      i += 2 + length;
    } else {
      const size = HEADER_SIZES.get(type);
      if (size === undefined || headers.length < i + size) {
        break;
      }
      i += size;
    }
  }
  return out;
}

const OPEN = "<thinking>";
const CLOSE = "</thinking>";
function partialSuffix(text: string, tag: string) {
  for (
    let length = Math.min(tag.length - 1, text.length);
    length > 0;
    length -= 1
  ) {
    if (Str.endsWith(Str.slice(0, length)(tag))(text)) {
      return length;
    }
  }
  return 0;
}

interface Said {
  kind: "text" | "think";
  text: string;
}

class ThinkParser {
  private state: "unknown" | "thinking" | "text" = "unknown";
  private buf = "";
  private said = false;
  public feed(piece: string): Array<Said> {
    this.buf += piece;
    const out: Array<Said> = [];
    let more = true;
    while (more) {
      more = this.step(out);
    }
    return out;
  }
  public end(): Array<Said> {
    if (this.buf === "") {
      return [];
    }
    const ev: Said = {
      kind: this.state === "thinking" ? "think" : "text",
      text: this.buf,
    };
    this.buf = "";
    if (this.state === "unknown") {
      this.state = "text";
    }
    return [ev];
  }
  private step(out: Array<Said>): boolean {
    if (this.state === "unknown") {
      const trimmed = Str.replace(/^[ \t\r\n]+/u, "")(this.buf);
      if (Str.startsWith(OPEN)(trimmed)) {
        [this.buf, this.state] = [Str.slice(OPEN.length)(trimmed), "thinking"];
        return true;
      }
      if (trimmed.length < OPEN.length && Str.startsWith(trimmed)(OPEN)) {
        return false;
      }
      this.state = "text";
      return true;
    }
    if (this.state === "thinking") {
      if (!this.said) {
        this.buf = Str.replace(/^[\r\n]+/u, "")(this.buf);
        if (this.buf === "") {
          return false;
        }
      }
      const found = Str.indexOf(CLOSE)(this.buf);
      if (Option.isSome(found)) {
        const i = found.value;
        if (i > 0) {
          out.push({ kind: "think", text: Str.slice(0, i)(this.buf) });
          this.said = true;
        }
        const after = Str.slice(i + CLOSE.length)(this.buf);
        [this.buf, this.state] = [Str.replace(/^[\r\n]+/u, "")(after), "text"];
        return true;
      }
      const sure = this.buf.length - partialSuffix(this.buf, CLOSE);
      if (sure > 0) {
        out.push({ kind: "think", text: Str.slice(0, sure)(this.buf) });
        [this.buf, this.said] = [Str.slice(sure)(this.buf), true];
      }
      return false;
    }
    if (this.buf !== "") {
      out.push({ kind: "text", text: this.buf });
    }
    this.buf = "";
    return false;
  }
}

export interface Usage {
  cacheRead: number;
  cacheWrite: number;
  credits: number;
  input: number;
  output: number;
  reported: boolean;
}

type KiroEvent =
  | Said
  | { kind: "sig" | "toolArgs"; text: string }
  | { id: string; kind: "toolStart"; name: string }
  | ({ kind: "error" } & Failure)
  | { kind: "stop"; reason: string; usage: Usage };

const count = field(Schema.Finite);
const Payload = Schema.Struct({
  content: Schema.optional(Schema.Unknown),
  contextUsagePercentage: count,
  input: Schema.optional(Schema.Unknown),
  name: field(Schema.String),
  signature: field(Schema.String),
  stopReason: field(Schema.String),
  text: field(Schema.String),
  tokenUsage: field(
    Schema.Struct({
      cacheReadInputTokens: count,
      cacheWriteInputTokens: count,
      contextUsagePercentage: count,
      inputTokens: count,
      outputTokens: count,
      uncachedInputTokens: count,
    })
  ),
  toolUseId: field(Schema.String),
  usage: count,
});
type Payload = typeof Payload.Type;
const decodePayload = Schema.decodeUnknownOption(
  Schema.fromJsonString(Payload)
);

const FAILURE_EVENTS = new Set([
  "error",
  "throttlingError",
  "validationError",
  "serviceUnavailableError",
  "internalServerException",
]);

// ReplyDecoder reads Kiro's reply, an AWS event stream, piece by piece into
// events: text, thinking, tool calls (the arguments in pieces), then the
// usage and why it stopped, or an error. Each message of the stream is its
// length, its headers' length and a checksum, the headers, the payload, and
// a checksum of the whole.
class ReplyDecoder {
  private buf: Uint8Array = new Uint8Array(0);
  private readonly think = new ThinkParser();
  private tool = "";
  private tools = 0;
  private stop = "";
  private readonly usage: Usage = {
    cacheRead: 0,
    cacheWrite: 0,
    credits: 0,
    input: 0,
    output: 0,
    reported: false,
  };
  private pct = 0;
  private said = 0;
  private heard = false;
  private failed: Failure | undefined = undefined;
  private ended = false;
  private readonly window: number;
  private readonly budget: number | undefined;

  public constructor(window: number, budget: number | undefined) {
    this.window = window;
    this.budget = budget;
  }

  public get done() {
    return this.failed !== undefined;
  }

  public push(chunk: Uint8Array): Array<KiroEvent> {
    const out: Array<KiroEvent> = [];
    const joined = new Uint8Array(this.buf.length + chunk.length);
    joined.set(this.buf);
    joined.set(chunk, this.buf.length);
    this.buf = joined;
    while (this.failed === undefined && this.buf.length >= 12) {
      const view = new DataView(
        this.buf.buffer,
        this.buf.byteOffset,
        this.buf.byteLength
      );
      const total = view.getUint32(0);
      const hlen = view.getUint32(4);
      if (total < 16 || total > 16 * 2 ** 20 || hlen > total - 16) {
        this.broke("its event stream was malformed");
        break;
      }
      if (this.buf.length < total) {
        break;
      }
      this.heard = true;
      const rest = this.buf.subarray(12, total);
      this.message(
        frameHeaders(rest.subarray(0, hlen)),
        rest.subarray(hlen, -4),
        out
      );
      this.buf = this.buf.slice(total);
    }
    return out;
  }

  public broke(message: string) {
    this.fail(brokeOff(message));
  }

  public fail(failure: Failure) {
    this.failed ??= failure;
  }

  public end(): Array<KiroEvent> {
    if (this.ended) {
      return [];
    }
    this.ended = true;
    if (this.buf.length > 0) {
      this.broke("the connection closed partway through an event");
    } else if (!this.heard) {
      this.fail(emptyReply);
    }
    const out: Array<KiroEvent> = this.think.end();
    if (this.failed !== undefined) {
      out.push({ kind: "error", ...this.failed });
      return out;
    }
    const { usage } = this;
    if (!isSet(usage.input) && this.pct > 0 && this.window > 0) {
      usage.input = Math.floor((this.pct / 100) * this.window);
    }
    if (!isSet(usage.output)) {
      usage.output = Math.floor((this.said + 3) / 4);
    }
    let reason = "end_turn";
    if (this.tools > 0) {
      reason = "tool_use";
    } else if (/^max_tokens$/iu.test(this.stop)) {
      reason = "max_tokens";
    } else if (/^content_filtered$/iu.test(this.stop)) {
      reason = "refusal";
    }
    out.push({ kind: "stop", reason, usage });
    return out;
  }

  private message(
    headers: Record<string, string>,
    payload: Uint8Array,
    out: Array<KiroEvent>
  ) {
    const type = headers[":message-type"];
    if (type === "exception" || type === "error") {
      const exception = headers[":exception-type"];
      this.failed = fromException(
        exception === undefined || exception === ""
          ? headers[":error-code"]
          : exception,
        new TextDecoder().decode(payload)
      );
      return;
    }
    const kind = headers[":event-type"];
    if (kind !== undefined && kind !== "" && FAILURE_EVENTS.has(kind)) {
      this.failed = fromException(kind, new TextDecoder().decode(payload));
      return;
    }
    const event = Option.getOrUndefined(
      decodePayload(new TextDecoder().decode(payload))
    );
    if (event === undefined) {
      return;
    }
    if (kind === "assistantResponseEvent") {
      this.assistantResponse(event, out);
    } else if (kind === "reasoningContentEvent") {
      this.reasoningContent(event, out);
    } else if (kind === "toolUseEvent") {
      this.toolUse(event, out);
    } else if (kind === "metadataEvent" || kind === "messageMetadataEvent") {
      this.metadata(event);
    } else if (kind === "contextUsageEvent") {
      const pct = event.contextUsagePercentage ?? 0;
      if (pct > 0) {
        this.pct = pct;
      }
    } else if (kind === "meteringEvent") {
      const credits = event.usage ?? 0;
      if (credits > 0) {
        this.usage.credits += credits;
      }
    }
  }

  private assistantResponse(event: Payload, out: Array<KiroEvent>) {
    const text = Predicate.isString(event.content) ? event.content : "";
    this.said += text.length;
    if (this.budget !== undefined && isSet(this.budget)) {
      out.push(...this.think.feed(text));
    } else if (text !== "") {
      out.push({ kind: "text", text });
    }
  }

  private reasoningContent(event: Payload, out: Array<KiroEvent>) {
    const text = event.text ?? "";
    const signature = event.signature ?? "";
    if (text !== "") {
      this.said += text.length;
      out.push({ kind: "think", text });
    } else if (signature !== "") {
      out.push({ kind: "sig", text: signature });
    }
  }

  private toolUse(event: Payload, out: Array<KiroEvent>) {
    const id = event.toolUseId ?? "";
    if (id !== "" && id !== this.tool) {
      out.push(...this.think.end());
      this.tool = id;
      this.tools += 1;
      out.push({
        id,
        kind: "toolStart",
        name: event.name ?? "",
      });
    }
    if (event.input === undefined || event.input === null) {
      return;
    }
    if (Predicate.isString(event.input)) {
      if (event.input !== "") {
        out.push({ kind: "toolArgs", text: event.input });
      }
      this.said += event.input.length;
    } else {
      // oxlint-disable-next-line effecttsgo/global-json -- the input was decoded from Kiro's JSON payload, so stringify cannot throw
      const json = JSON.stringify(event.input);
      if (json !== "{}") {
        out.push({ kind: "toolArgs", text: json });
      }
      this.said += json.length;
    }
  }

  private metadata(event: Payload) {
    const stopReason = event.stopReason ?? "";
    if (stopReason !== "") {
      this.stop = stopReason;
    }
    const tokens = event.tokenUsage;
    if (tokens === undefined || tokens === null) {
      return;
    }
    const { usage } = this;
    usage.reported = true;
    const uncached = tokens.uncachedInputTokens ?? 0;
    usage.input += uncached === 0 ? (tokens.inputTokens ?? 0) : uncached;
    usage.output += tokens.outputTokens ?? 0;
    usage.cacheRead += tokens.cacheReadInputTokens ?? 0;
    usage.cacheWrite += tokens.cacheWriteInputTokens ?? 0;
    const pct = tokens.contextUsagePercentage ?? 0;
    if (pct > 0) {
      this.pct = pct;
    }
  }
}

interface Reading {
  budget: number | undefined;
  idleSeconds: number;
  window: number;
}

const events = (
  body: Stream.Stream<Uint8Array, unknown>,
  { budget, idleSeconds, window }: Reading
): Stream.Stream<KiroEvent> =>
  Stream.suspend(() => {
    const reader = new ReplyDecoder(window, budget);
    return body.pipe(
      Stream.timeoutOrElse({
        duration: `${idleSeconds} seconds`,
        orElse: () => Stream.fail(new Cause.TimeoutError()),
      }),
      Stream.map((chunk) => reader.push(chunk)),
      Stream.takeUntil(() => reader.done),
      Stream.flattenIterable,
      Stream.catchCause((cause) => {
        reader.fail(fromBody(cause, idleSeconds));
        return Stream.empty;
      }),
      Stream.concat(Stream.suspend(() => Stream.fromIterable(reader.end())))
    );
  });

const anthropicUsage = (usage: Usage) =>
  usage.reported
    ? {
        cache_creation_input_tokens: usage.cacheWrite,
        cache_read_input_tokens: usage.cacheRead,
        input_tokens: usage.input,
        output_tokens: usage.output,
      }
    : { input_tokens: usage.input, output_tokens: usage.output };

// the fields of an SSE event's data besides its type; JSON.stringify drops
// one that is undefined
interface SseData {
  readonly [field: string]: Schema.Json | SseData | undefined;
}

class MessagesEncoder {
  private readonly id = `msg_${randomBytes(12).toString("hex")}`;
  private readonly enc = new TextEncoder();
  private index = -1;
  private open = "";
  private started = false;
  private readonly model: string;
  private readonly names: Map<string, string>;

  public constructor(model: string, names: Map<string, string>) {
    this.model = model;
    this.names = names;
  }

  public encode(event: KiroEvent): Array<Uint8Array> {
    const out: Array<Uint8Array> = [];
    const sse = (type: string, data: SseData) => {
      // oxlint-disable-next-line effecttsgo/global-json -- SseData holds only JSON values, so stringify cannot throw
      const json = JSON.stringify({ type, ...data });
      out.push(this.enc.encode(`event: ${type}\ndata: ${json}\n\n`));
    };
    const close = () => {
      if (this.open !== "") {
        sse("content_block_stop", { index: this.index });
      }
      this.open = "";
    };
    const begin = (kind: string, block: SseData) => {
      close();
      this.index += 1;
      this.open = kind;
      sse("content_block_start", { content_block: block, index: this.index });
    };
    if (!this.started) {
      this.started = true;
      sse("message_start", {
        message: {
          content: [],
          id: this.id,
          model: this.model,
          role: "assistant",
          stop_reason: null,
          stop_sequence: null,
          type: "message",
          usage: { input_tokens: 0, output_tokens: 0 },
        },
      });
    }
    const index = () => this.index;
    switch (event.kind) {
      case "text": {
        if (this.open !== "text") {
          begin("text", { text: "", type: "text" });
        }
        sse("content_block_delta", {
          delta: { text: event.text, type: "text_delta" },
          index: index(),
        });
        break;
      }
      case "think": {
        if (this.open !== "thinking") {
          begin("thinking", { signature: "", thinking: "", type: "thinking" });
        }
        sse("content_block_delta", {
          delta: { thinking: event.text, type: "thinking_delta" },
          index: index(),
        });
        break;
      }
      case "sig": {
        if (this.open === "thinking") {
          sse("content_block_delta", {
            delta: { signature: event.text, type: "signature_delta" },
            index: index(),
          });
        }
        break;
      }
      case "toolStart": {
        begin("tool", {
          id: event.id,
          input: {},
          name: this.names.get(event.name) ?? event.name,
          type: "tool_use",
        });
        break;
      }
      case "toolArgs": {
        if (this.open === "tool") {
          sse("content_block_delta", {
            delta: { partial_json: event.text, type: "input_json_delta" },
            index: index(),
          });
        }
        break;
      }
      case "error": {
        close();
        sse("error", { error: toError(event) });
        break;
      }
      case "stop": {
        close();
        sse("message_delta", {
          delta: { stop_reason: event.reason, stop_sequence: null },
          usage: anthropicUsage(event.usage),
        });
        sse("message_stop", {});
        break;
      }
      default: {
        break;
      }
    }
    return out;
  }
}

const isLast = (event: KiroEvent) =>
  event.kind === "error" || event.kind === "stop";

interface Answering {
  model: string;
  names: Map<string, string>;
}

const reply = Effect.fnUntraced(function* (
  kiro: Stream.Stream<KiroEvent>,
  { model, names }: Answering,
  finished: (usage: Usage) => Effect.Effect<void>
) {
  const scope = yield* Scope.make();
  const [head, rest] = yield* Stream.peel(kiro, Sink.head<KiroEvent>()).pipe(
    Scope.provide(scope),
    Effect.onError(() => Scope.close(scope, Exit.void))
  );
  const first = Option.getOrUndefined(head);
  if (first === undefined || first.kind === "error") {
    yield* Scope.close(scope, Exit.void);
    return toResponse(first ?? emptyReply);
  }
  const body = Stream.concat(Stream.make(first), rest).pipe(
    Stream.takeUntil(isLast),
    Stream.tap((event) =>
      event.kind === "stop" ? finished(event.usage) : Effect.void
    ),
    Stream.mapAccum(
      () => new MessagesEncoder(model, names),
      (encoder, event) => [encoder, encoder.encode(event)] as const
    ),
    Stream.ensuring(Scope.close(scope, Exit.void))
  );
  return new Response(Stream.toReadableStream(body), {
    headers: {
      "Cache-Control": "no-cache",
      "Content-Type": "text/event-stream",
    },
    status: 200,
  });
});

export interface Turn {
  readonly answer: (
    body: Stream.Stream<Uint8Array, unknown>,
    finished: (usage: Usage) => Effect.Effect<void>,
    idleSeconds?: number
  ) => Effect.Effect<Response>;
  readonly request: (profile: string) => KiroRequest;
}

export function open(
  req: MessagesRequest,
  models: ReadonlyArray<KiroModel>
): Turn {
  const model = req.model ?? "auto";
  const kiroModel = Option.getOrUndefined(
    Arr.findFirst(models, (listed) => listed.id === model)
  );
  const thinking = thinkingOf(req, model, kiroModel);
  const names = toolNames(req);
  return {
    answer: (body, finished, idleSeconds = IDLE_SECONDS) =>
      reply(
        events(body, {
          budget: thinking.budget,
          idleSeconds,
          window: kiroModel?.context ?? 0,
        }),
        { model, names },
        finished
      ),
    request: kiroRequest(req, model, thinking),
  };
}
