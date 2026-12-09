import { assert, describe, it } from "@effect/vitest";
import type { RpcHandlers } from "@opencode/plugin/effect/rpc";
import {
  Array as Arr,
  Effect,
  Layer,
  Option,
  Schema,
  type Scope,
  String as Str,
} from "effect";
import {
  FetchHttpClient,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from "effect/http";
import { TestClock } from "effect/testing";

import { KiroAccount } from "../src/account.ts";
import type { MessagesRequest } from "../src/conversation.ts";
import { Images } from "../src/images.ts";
import { type Events, internal as plugin } from "../src/index.ts";
import type { KiroRpc } from "../src/rpc.ts";
import { assertCloseTo, assertStartsWith, assertSubset } from "./assert.ts";
import { errorOf, frame, sse } from "./eventstream.ts";
import { toJson } from "./json.ts";
import {
  codex,
  imagesOf,
  KiroRequestSchema,
  LIMIT,
  REPORTED,
} from "./messages.ts";
import { fakeNetwork, offline, pathOf, reply, unanswered } from "./network.ts";
import { countingSleeps, ticker, warned } from "./signal.ts";
import { throwawayHome } from "./signin.ts";

const { signIn, signOut } = throwawayHome();

const net = fakeNetwork();
const layer = Layer.mergeAll(KiroAccount.layer, Images.layer).pipe(
  Layer.provideMerge(net.layer)
);
type Services = Layer.Success<typeof layer>;
const run = <A, E>(effect: Effect.Effect<A, E, Services | Scope.Scope>) =>
  effect.pipe(Effect.scoped, Effect.provide(layer), net.reset);

const stream = (...frames: Array<Uint8Array>) =>
  new Response(new Blob(frames), { status: 200 });

interface HookEvent {
  request: Request;
  response?: Response;
  sessionID?: string;
}
interface Slot<Event> {
  fn: (event: Event) => Effect.Effect<void>;
  options: unknown;
}
type Slots<Registry> = {
  [Name in keyof Registry]: Slot<Registry[Name]> | undefined;
};
const register = <Registry, Name extends keyof Registry>(
  slots: Slots<Registry>,
  name: Name,
  slot: Slot<Registry[Name]>
) => {
  slots[name] = slot;
};
type Host = Parameters<typeof plugin.make>[0];
type Editor = Parameters<Parameters<Host["provider"]["transform"]>[0]>[0];

const SAVED = [
  {
    context: 1000,
    efforts: ["low"],
    fields: "claude",
    id: "claude-x",
    images: true,
    name: "claude-x",
    output: 100,
  },
];
interface Added {
  readonly info: { readonly id: string };
  readonly models: ReadonlyArray<{ readonly id: string }>;
}
type UsageHandler = RpcHandlers<typeof KiroRpc>["usage"];

const noErrors = (): never => {
  throw new Error("the usage method declares no errors");
};

function fakeHost() {
  const hooks: Slots<Events> = {
    "http.request": undefined,
    "http.response": undefined,
  };
  const added: Array<Added> = [];
  const saved: Array<unknown> = [];
  const store = new Map<string, Schema.Json>([["models", SAVED]]);
  const registered = { dispose: Effect.void };
  const usageHandlers: Array<UsageHandler> = [];
  const emitted: Array<string> = [];
  const fake = { reloads: 0 };
  const emits = ticker();
  const reloaded = ticker();
  const ctx: Host = {
    provider: {
      reload: () =>
        Effect.sync(() => {
          fake.reloads += 1;
          reloaded.tick();
        }),
      transform: (fn) =>
        Effect.sync(() => {
          const editor: Editor = {
            add: (entry) => {
              added.push(entry);
            },
          };
          fn(editor);
          return registered;
        }),
    },
    rpc: {
      register: (_definition, handlers) =>
        Effect.sync(() => {
          usageHandlers.push(handlers.usage);
          return {
            ...registered,
            events: {
              emit: (...[name]) =>
                Effect.sync(() => {
                  emitted.push(name);
                  emits.tick();
                }),
            },
          };
        }),
    },
    session: {
      hook: (name, fn, options) =>
        Effect.sync(() => {
          register(hooks, name, { fn, options });
          return registered;
        }),
    },
    storage: {
      get: (key) => Effect.sync(() => store.get(key)),
      set: (key, value) =>
        Effect.sync(() => {
          if (key === "models") {
            saved.push(value);
          }
          store.set(key, value);
        }),
    },
  };
  const hook = <Name extends keyof Events>(name: Name) => {
    const found = hooks[name];
    if (found === undefined) {
      throw new Error(`no ${name} hook was registered`);
    }
    return found;
  };
  const usageOfRpc = (sessionIDs: Array<string> = []) =>
    Effect.fromOption(Arr.last(usageHandlers)).pipe(
      Effect.orDie,
      Effect.flatMap((handler) => handler({ sessionIDs }, { error: noErrors }))
    );
  return Object.assign(fake, {
    added,
    ctx,
    emits,
    emitted,
    hook,
    reloaded,
    saved,
    store,
    usageOfRpc,
  });
}
type FakeHost = ReturnType<typeof fakeHost>;

const load = () => {
  const host = fakeHost();
  return run(plugin.make(host.ctx)).pipe(Effect.as(host));
};
const messages = (body: MessagesRequest) =>
  new Request("https://runtime.us-east-1.kiro.dev/messages", {
    body: toJson(body),
    headers: { "content-type": "application/json", "x-api-key": "unused" },
    method: "POST",
  });
const HI: MessagesRequest = {
  messages: [{ content: "hi", role: "user" }],
  model: "claude-x",
};
const respond = Effect.fnUntraced(function* (
  host: FakeHost,
  event: HookEvent,
  response: Response
) {
  const res: Events["http.response"] = {
    request: event.request,
    response,
    sessionID: event.sessionID,
  };
  yield* host.hook("http.response").fn(res);
  return yield* Effect.fromOption(Option.fromUndefinedOr(res.response)).pipe(
    Effect.orDie
  );
});
const ask = Effect.fnUntraced(function* (
  host: FakeHost,
  response: Response,
  { body = HI, sessionID }: { body?: MessagesRequest; sessionID?: string } = {}
) {
  const event: HookEvent = { request: messages(body), sessionID };
  yield* host.hook("http.request").fn(event);
  return yield* respond(host, event, response);
});
const fetched = (request: Request) =>
  HttpClient.execute(HttpClientRequest.fromWeb(request)).pipe(
    Effect.flatMap((res) => Effect.fromOption(HttpClientResponse.toWeb(res))),
    Effect.orDie,
    Effect.provide(FetchHttpClient.layer)
  );
const decodeSent = Schema.decodeUnknownEffect(
  Schema.fromJsonString(KiroRequestSchema)
);
const sentBody = (request: Request) =>
  Effect.promise(() => request.clone().text()).pipe(
    Effect.flatMap(decodeSent),
    Effect.orDie
  );
const contentDelta = (res: Response) =>
  sse(res).pipe(
    Effect.map((events) =>
      Option.getOrThrow(
        Arr.findFirst(events, (event) => event.type === "content_block_delta")
      )
    )
  );
const CLAUDE_Y = { models: [{ modelId: "claude-y", modelName: "Claude Y" }] };
const savedIsClaudeY = (saved: Array<unknown>) => {
  assert.lengthOf(saved, 1);
  const [listing] = saved;
  assert.isTrue(Arr.isArray(listing));
  const models: ReadonlyArray<unknown> = Arr.isArray(listing) ? listing : [];
  assert.lengthOf(models, 1);
  assertSubset(models[0], { id: "claude-y", name: "Claude Y" });
};

describe("hooks", () => {
  it.live(
    "hooks: Kiro is sent the fitted image",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        const event: HookEvent = { request: messages(codex(REPORTED, true)) };
        yield* host.hook("http.request").fn(event);
        assert.strictEqual(
          event.request.url,
          "https://runtime.us-east-1.kiro.dev/generateAssistantResponse"
        );
        const body = yield* sentBody(event.request);
        const sentImages = imagesOf(body.conversationState);
        assert.lengthOf(sentImages, 1);
        assert.isAtMost(sentImages[0]?.source.bytes.length ?? Infinity, LIMIT);
      }).pipe(net.reset),
    60_000
  );

  it.live(
    "hooks: a Messages request goes to Kiro, and its event stream comes back as Messages events",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        assert.deepStrictEqual(host.hook("http.request").options, {
          providerID: "kiro",
        });
        const [provider] = host.added;
        assert.isDefined(provider);
        assertSubset(provider.info, {
          activation: "enabled",
          id: "kiro",
          package: "@opencode/ai/providers/anthropic",
        });
        assert.deepStrictEqual(
          Arr.map(provider.models, (model) => model.id),
          ["claude-x"]
        );

        const longTool =
          "mcp__a_very_long_server_name__and_an_even_longer_tool_name_for_this";
        const event: HookEvent = {
          request: messages({
            max_tokens: 1000,
            messages: [
              { content: [{ text: "weather?", type: "text" }], role: "user" },
            ],
            model: "claude-x",
            stream: true,
            tools: [{ input_schema: { type: "object" }, name: longTool }],
          }),
        };
        yield* host.hook("http.request").fn(event);
        assert.strictEqual(
          event.request.url,
          "https://runtime.us-east-1.kiro.dev/generateAssistantResponse"
        );
        assert.strictEqual(
          event.request.headers.get("authorization"),
          "Bearer tok"
        );
        assert.strictEqual(
          event.request.headers.get("content-type"),
          "application/json"
        );
        assert.isNull(event.request.headers.get("traceparent"));
        const body = yield* sentBody(event.request);
        const current = body.conversationState.currentMessage.userInputMessage;
        assertSubset(current, { content: "weather?", modelId: "claude-x" });
        const kiroTool =
          current.userInputMessageContext?.tools?.[0]?.toolSpecification
            ?.name ?? "";
        assert.isAtMost(kiroTool.length, 64);

        const res = yield* respond(
          host,
          event,
          stream(
            frame("reasoningContentEvent", { text: "hmm" }),
            frame("assistantResponseEvent", { content: "Let me look." }),
            frame("toolUseEvent", { name: kiroTool, toolUseId: "t1" }),
            frame("toolUseEvent", {
              input: '{"city":',
              name: kiroTool,
              toolUseId: "t1",
            }),
            frame("toolUseEvent", {
              input: '"Paris"}',
              name: kiroTool,
              toolUseId: "t1",
            }),
            frame("contextUsageEvent", { contextUsagePercentage: 10 }),
            frame("metadataEvent", { stopReason: "TOOL_USE" })
          )
        );
        const out = yield* sse(res);
        assert.deepStrictEqual(
          Arr.map(out, (streamed) => streamed.type),
          [
            "message_start",
            "content_block_start",
            "content_block_delta",
            "content_block_stop",
            "content_block_start",
            "content_block_delta",
            "content_block_stop",
            "content_block_start",
            "content_block_delta",
            "content_block_delta",
            "content_block_stop",
            "message_delta",
            "message_stop",
          ]
        );
        assert.strictEqual(out[1]?.content_block?.type, "thinking");
        assertSubset(out[7]?.content_block, {
          name: longTool,
          type: "tool_use",
        });
        assertSubset(out[11], {
          delta: { stop_reason: "tool_use" },
          usage: { input_tokens: 100 },
        });
      }).pipe(net.reset)
  );

  it.live.each([401, 403])(
    "hooks: a token Kiro turns down (%i) is refreshed and the request sent once more",
    (status) =>
      Effect.gen(function* () {
        signIn({ access: "stale" });
        const host = yield* load();
        const sent: Array<string | undefined> = [];
        net.answer = (request) => {
          if (Str.includes("oidc")(request.url)) {
            return reply({
              accessToken: "fresh",
              expiresIn: 3600,
              refreshToken: "r2",
            });
          }
          sent.push(request.headers.authorization);
          return Effect.succeed(
            stream(
              frame("assistantResponseEvent", { content: "ok" }),
              frame("metadataEvent", { stopReason: "END_TURN" })
            )
          );
        };
        const res = yield* ask(host, new Response("{}", { status }));
        net.answer = offline;
        assert.deepStrictEqual(sent, ["Bearer fresh"]);
        const delta = yield* contentDelta(res);
        assert.strictEqual(delta.delta?.text, "ok");
      }).pipe(net.reset)
  );

  it.live(
    "hooks: an error Kiro answers with, or an exception before the answer, is a status",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        const answered = Effect.fnUntraced(function* (response: Response) {
          const res = yield* ask(host, response);
          const error = yield* errorOf(res);
          return { error, headers: res.headers, status: res.status };
        });
        // a 429 keeps Kiro's Retry-After, which OpenCode waits for
        const throttled = yield* answered(
          Response.json(
            { message: "Too many requests" },
            {
              headers: {
                "retry-after": "7",
                "x-amzn-errortype":
                  "ThrottlingException:http://internal.amazon.com/coral/",
              },
              status: 429,
            }
          )
        );
        assert.strictEqual(throttled.status, 429);
        assert.strictEqual(throttled.headers.get("retry-after"), "7");
        assert.deepStrictEqual(throttled.error, {
          message:
            "Kiro is rate limiting requests. Kiro said: Too many requests",
          type: "rate_limit_error",
        });
        const streamed = yield* answered(
          stream(
            frame("ThrottlingException", { message: "slow down" }, "exception")
          )
        );
        assert.strictEqual(streamed.status, 429);
        assert.strictEqual(
          streamed.error.message,
          "Kiro is rate limiting requests. Kiro said: slow down"
        );
      }).pipe(net.reset)
  );

  it.live(
    "hooks: a request the plugin can't handle says so, and isn't retried",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        const event: HookEvent = {
          request: new Request("https://runtime.us-east-1.kiro.dev/messages", {
            body: "not json",
            method: "POST",
          }),
        };
        yield* host.hook("http.request").fn(event);
        const standIn = yield* fetched(event.request);
        const res = yield* respond(host, event, standIn);
        assert.strictEqual(res.status, 500);
        assert.strictEqual(res.headers.get("x-should-retry"), "false");
        const error = yield* errorOf(res);
        assertStartsWith(
          error.message,
          "The Kiro plugin failed on this request"
        );
      }).pipe(net.reset)
  );

  it.live(
    "hooks: a reply that breaks off after it began ends in an error event",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        const broken = new ReadableStream<Uint8Array>({
          start(ctl) {
            ctl.enqueue(frame("assistantResponseEvent", { content: "Half" }));
            const next = frame("assistantResponseEvent", {
              content: " an answer",
            });
            ctl.enqueue(next.subarray(0, 20));
            ctl.close();
          },
        });
        const res = yield* ask(host, new Response(broken, { status: 200 }));
        assert.strictEqual(res.status, 200);
        const out = yield* sse(res);
        assert.deepStrictEqual(
          Arr.map(out, (event) => event.type),
          [
            "message_start",
            "content_block_start",
            "content_block_delta",
            "content_block_stop",
            "error",
          ]
        );
        assert.deepStrictEqual(out[4]?.error, {
          message:
            "Kiro's reply broke off before it finished: the connection closed partway through an event",
          type: "api_error",
        });
      }).pipe(net.reset)
  );
});

const deadlinesThenRetry = (listings: number) => listings + 1;
const GAVE_UP = "Kiro: listing the account's models failed";
const settleLive = Effect.sleep("30 millis");

describe("models", () => {
  it.effect(
    "models: a listing Kiro fails is tried again, 5 and then 20 seconds later",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = fakeHost();
        const calls = ticker();
        net.answer = () => {
          calls.tick();
          if (calls.count() < 3) {
            return reply({ message: "busy" }, { status: 500 });
          }
          return reply(CLAUDE_Y);
        };
        yield* run(
          countingSleeps((sleeps) =>
            Effect.gen(function* () {
              yield* plugin.make(host.ctx);
              yield* sleeps.reached(5000, 1);
              assert.strictEqual(calls.count(), 1);
              yield* TestClock.adjust("4 seconds");
              assert.strictEqual(calls.count(), 1);
              yield* TestClock.adjust("1 second");
              yield* calls.reached(2);
              yield* sleeps.reached(20_000, deadlinesThenRetry(2));
              yield* TestClock.adjust("20 seconds");
              yield* calls.reached(3);
              yield* host.reloaded.reached(1);
            })
          )
        );
        savedIsClaudeY(host.saved);
      })
  );

  it.live(
    "models: a listing that found no sign-in is made again once a request finds one",
    () =>
      Effect.gen(function* () {
        signOut();
        const host = fakeHost();
        const listings: Array<string> = [];
        net.answer = (request) => {
          listings.push(pathOf(request));
          return reply(CLAUDE_Y);
        };
        const gaveUp = warned(GAVE_UP);
        yield* run(
          Effect.gen(function* () {
            yield* plugin.make(host.ctx);
            yield* gaveUp.seen.reached(1);
            assert.deepStrictEqual(listings, []);
            signIn({ access: "tok" });
            yield* host.hook("http.request").fn({ request: messages(HI) });
            yield* host.reloaded.reached(1);
          }).pipe(Effect.provide(gaveUp.layer))
        );
        assert.deepStrictEqual(listings, ["/List-Available-Models"]);
        savedIsClaudeY(host.saved);
        assert.strictEqual(host.reloads, 1);
      })
  );

  it.effect(
    "models: a listing that gave up on Kiro's errors is made again by the next request",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = fakeHost();
        const calls = ticker();
        let busy = true;
        net.answer = () => {
          calls.tick();
          if (busy) {
            return reply({ message: "busy" }, { status: 503 });
          }
          return reply(CLAUDE_Y);
        };
        const gaveUp = warned(GAVE_UP);
        yield* run(
          countingSleeps((sleeps) =>
            Effect.gen(function* () {
              yield* plugin.make(host.ctx);
              for (const [seconds, registered] of [
                [5, 1],
                [20, deadlinesThenRetry(2)],
                [80, 1],
              ] as const) {
                yield* sleeps.reached(seconds * 1000, registered);
                yield* TestClock.adjust(`${seconds} seconds`);
              }
              yield* gaveUp.seen.reached(1);
              assert.strictEqual(calls.count(), 4);
              yield* TestClock.adjust("10 minutes");
              assert.strictEqual(calls.count(), 4);
              assert.deepStrictEqual(host.saved, []);
              busy = false;
              yield* host.hook("http.request").fn({ request: messages(HI) });
              yield* host.reloaded.reached(1);
            }).pipe(Effect.provide(gaveUp.layer))
          )
        );
        assert.strictEqual(calls.count(), 5);
        savedIsClaudeY(host.saved);
        assert.strictEqual(host.reloads, 1);
      })
  );

  it.live(
    "models: a listing Kiro refused (403) isn't made again by a request",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = fakeHost();
        const calls = ticker();
        net.answer = () => {
          calls.tick();
          return reply({ message: "not allowed" }, { status: 403 });
        };
        const gaveUp = warned(GAVE_UP);
        yield* run(
          Effect.gen(function* () {
            yield* plugin.make(host.ctx);
            yield* gaveUp.seen.reached(1);
            yield* host.hook("http.request").fn({ request: messages(HI) });
            yield* settleLive;
          }).pipe(Effect.provide(gaveUp.layer))
        );
        assert.strictEqual(calls.count(), 1);
        assert.deepStrictEqual(host.saved, []);
      })
  );
});

const usageOf = (res: Response) =>
  sse(res).pipe(
    Effect.map(
      (events) =>
        Option.getOrThrow(
          Arr.findFirst(events, (event) => event.type === "message_delta")
        ).usage
    )
  );

describe("replies", () => {
  it.live(
    "hooks: with no sign-in, the request answers with why instead of reaching Kiro",
    () =>
      Effect.gen(function* () {
        signOut();
        const host = yield* load();
        const event: HookEvent = { request: messages(HI) };
        yield* host.hook("http.request").fn(event);
        assertStartsWith(event.request.url, "data:");
        const standIn = yield* fetched(event.request);
        const res = yield* respond(host, event, standIn);
        assert.strictEqual(res.status, 401);
        const error = yield* errorOf(res);
        assert.include(error.message, "kiro-cli login");
      }).pipe(net.reset)
  );

  it.live(
    "hooks: a reply with no token counts leaves the cache out, and reckons the input",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        const res = yield* ask(
          host,
          stream(
            frame("assistantResponseEvent", { content: "OK" }),
            frame("metadataEvent", { stopReason: "END_TURN" }),
            frame("contextUsageEvent", {
              contextUsagePercentage: 11.032500267028809,
            }),
            frame("meteringEvent", {
              unit: "credit",
              unitPlural: "credits",
              usage: 0.091,
            })
          )
        );
        const usage = yield* usageOf(res);
        assert.deepStrictEqual(usage, { input_tokens: 110, output_tokens: 1 });
      }).pipe(net.reset)
  );

  it.live(
    "hooks: a reply whose metadataEvent counts tokens tells them, cache included",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        const tokenUsage = {
          cacheReadInputTokens: 9000,
          cacheWriteInputTokens: 0,
          outputTokens: 3,
          totalTokens: 9123,
          uncachedInputTokens: 120,
        };
        const res = yield* ask(
          host,
          stream(
            frame("assistantResponseEvent", { content: "OK" }),
            frame("metadataEvent", { stopReason: "END_TURN", tokenUsage })
          )
        );
        const usage = yield* usageOf(res);
        assert.deepStrictEqual(usage, {
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: 9000,
          input_tokens: 120,
          output_tokens: 3,
        });
      }).pipe(net.reset)
  );

  it.live(
    "hooks: an exception after the answer began ends the stream with an error event",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        const host = yield* load();
        const res = yield* ask(
          host,
          stream(
            frame("assistantResponseEvent", { content: "Hello" }),
            frame("ThrottlingException", { message: "slow down" }, "exception")
          )
        );
        assert.strictEqual(res.status, 200);
        const out = yield* sse(res);
        assert.deepStrictEqual(
          Arr.map(out, (event) => event.type),
          [
            "message_start",
            "content_block_start",
            "content_block_delta",
            "content_block_stop",
            "error",
          ]
        );
        assert.strictEqual(out[2]?.delta?.text, "Hello");
        assert.strictEqual(out[4]?.error?.type, "rate_limit_error");
      }).pipe(net.reset)
  );

  it.live(
    "hooks: a refresh failing after Kiro turned the token down is a status, not a stream",
    () =>
      Effect.gen(function* () {
        signIn({ access: "stale" });
        const host = yield* load();
        net.answer = () => Effect.succeed(new Response("", { status: 503 }));
        const retried = yield* ask(host, new Response("{}", { status: 403 }));
        assert.strictEqual(retried.status, 502);
        const retriedError = yield* errorOf(retried);
        assertStartsWith(
          retriedError.message,
          "Couldn't refresh Kiro's sign-in"
        );
        net.answer = (request) =>
          request.url === "https://oidc.us-east-1.amazonaws.com/token"
            ? reply({}, { status: 400 })
            : Effect.succeed(new Response("", { status: 500 }));
        const refused = yield* ask(host, new Response("{}", { status: 403 }));
        assert.strictEqual(refused.status, 401);
        const refusedError = yield* errorOf(refused);
        assert.include(refusedError.message, "kiro-cli login");
      }).pipe(net.reset)
  );
});

const PRO_USAGE = {
  daysUntilReset: null,
  limits: null,
  nextDateReset: 1_793_491_200,
  overageConfiguration: { overageStatus: "ENABLED" },
  subscriptionInfo: {
    overageCapability: "OVERAGE_CAPABLE",
    subscriptionManagementTarget: "MANAGE",
    subscriptionTitle: "KIRO PRO",
    type: "Q_DEVELOPER_STANDALONE_PRO",
    upgradeCapability: "UPGRADE_INCAPABLE",
  },
  usageBreakdownList: [
    {
      bonuses: [],
      currency: "USD",
      currentOverages: 7978,
      currentOveragesWithPrecision: 7978.62,
      currentUsage: 8978,
      currentUsageWithPrecision: 8978.62,
      displayName: "Credit",
      displayNamePlural: "Credits",
      freeTrialInfo: null,
      nextDateReset: 1_793_491_200,
      overageCap: 40_000,
      overageCapWithPrecision: 40_000,
      overageCharges: 319.144848378096,
      overageCredits: [],
      overageRate: 0.04,
      resourceType: "CREDIT",
      unit: "INVOCATIONS",
      usageLimit: 1000,
      usageLimitWithPrecision: 1000,
    },
  ],
  userInfo: { email: "someone@example.com", userId: "user-1" },
};

const answerUsage = (usage: Schema.JsonObject) => {
  net.answer = (request) => {
    const path = pathOf(request);
    if (!Str.endsWith("/Get-Usage-Limits")(path)) {
      return unanswered(`unexpected ${path}`);
    }
    return reply(usage);
  };
};
const replyIn = Effect.fnUntraced(function* (
  host: FakeHost,
  sessionID: string,
  ...frames: Array<Uint8Array>
) {
  const emitsBefore = host.emits.count();
  const res = yield* ask(host, stream(...frames), { sessionID });
  yield* sse(res);
  yield* host.emits.reached(emitsBefore + 1);
});
const metering = (usage: number) =>
  frame("meteringEvent", { unit: "credit", unitPlural: "credits", usage });

describe("usage", () => {
  it.live(
    "usage: a reply's meteringEvents add up, and a session's replies add up in storage",
    () =>
      Effect.gen(function* () {
        signIn({ access: "tok" });
        answerUsage(PRO_USAGE);
        const host = fakeHost();
        yield* plugin.make(host.ctx);
        yield* replyIn(
          host,
          "ses_a",
          frame("assistantResponseEvent", { content: "OK" }),
          metering(0.091)
        );
        assertCloseTo(host.store.get("credits/ses_a"), 0.091);
        yield* replyIn(
          host,
          "ses_a",
          frame("assistantResponseEvent", { content: "OK" }),
          metering(0.2),
          metering(0.05)
        );
        const { account, credits } = yield* host.usageOfRpc(["ses_a", "ses_b"]);
        assertSubset(account, {
          plan: "Kiro Pro",
          resetsAt: 1_793_491_200_000,
        });
        assertCloseTo(host.store.get("credits/ses_a"), 0.341);
        assert.isFalse(host.store.has("credits/ses_b"));
        assertCloseTo(credits.ses_a, 0.341);
        assert.strictEqual(credits.ses_b, 0);
        assert.deepStrictEqual(host.emitted, ["updated", "updated"]);
      }).pipe(run)
  );
});
