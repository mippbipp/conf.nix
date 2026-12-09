import { randomUUID } from "node:crypto";

import { type Plugin, Provider } from "@opencode/plugin/effect";
import type { ProviderEditor } from "@opencode/plugin/effect/provider";
import type {
  ModelHookOptions,
  Registration,
  Transform,
} from "@opencode/plugin/effect/registration";
import type {
  SessionHooks,
  SessionHttpRequest,
  SessionHttpResponse,
} from "@opencode/plugin/effect/session";
import {
  Array as Arr,
  Cause,
  Effect,
  Layer,
  Option,
  Ref,
  Schedule,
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

import { type Auth, authHeaders, KiroAccount } from "./account.ts";
import { MessagesRequestSchema, type Turn, open } from "./conversation.ts";
import {
  type Failure,
  KiroApiError,
  RefreshError,
  SignInError,
  fromCause,
  fromReply,
  toResponse,
} from "./failure.ts";
import { send } from "./http.ts";
import { Images } from "./images.ts";
import { HEADERS_SECONDS, ID, IDLE_SECONDS, isOk } from "./kiro.ts";
import { decodeSaved, FALLBACK, modelInfo, sameModels } from "./models.ts";
import { type Host as UsageHost, make as makeUsage } from "./usage.ts";

const PACKAGE = "@opencode/ai/providers/anthropic";
const BASE = "https://runtime.us-east-1.kiro.dev";
const MODELS_KEY = "models";

const runtime = (region: string) => `https://runtime.${region}.kiro.dev`;

const PROVIDER: Provider.Info = {
  activation: "enabled",
  id: Provider.ID.make(ID),
  name: "Kiro",
  package: PACKAGE,
  settings: {
    baseURL: BASE,
    // OpenCode times the response headers up to the end of http.response,
    // which waits for Kiro's first event. At its default, 5 minutes, it
    // would cut off a slow first event before the stall check said why.
    headerTimeout: (HEADERS_SECONDS + IDLE_SECONDS) * 1000,
  },
};

function kiroCall(auth: Auth, body: string) {
  const ua = `aws-sdk-rust/1.0.0 ua/2.1 os/other lang/rust api/codewhispererstreaming#1.28.3 m/E app/AmazonQ-For-CLI md/appVersion-1.28.3-${Str.replaceAll("-", "")(randomUUID())}`;
  return HttpClientRequest.post(
    `${runtime(auth.region)}/generateAssistantResponse`
  ).pipe(
    HttpClientRequest.setHeaders({
      ...authHeaders(auth),
      Accept: "application/vnd.amazon.eventstream",
      "amz-sdk-invocation-id": randomUUID(),
      "amz-sdk-request": "attempt=1; max=1",
      "User-Agent": ua,
      "x-amz-user-agent": ua,
      "x-amzn-codewhisperer-optout": "true",
      "x-amzn-kiro-agent-mode": "vibe",
    }),
    HttpClientRequest.bodyText(body, "application/json")
  );
}

const decodeRequest = Schema.decodeUnknownEffect(MessagesRequestSchema);

const standIn = () =>
  new Request("data:application/json,%7B%7D", { body: "{}", method: "POST" });

type Sent = { auth: Auth; error?: never; turn: Turn } | { error: Failure };

export type RequestEvent = Pick<SessionHttpRequest, "request">;
export type ResponseEvent = Pick<
  SessionHttpResponse,
  "request" | "response"
> & {
  readonly sessionID?: string | undefined;
};
export interface Events {
  readonly "http.request": RequestEvent;
  readonly "http.response": ResponseEvent;
}

type Host = UsageHost & {
  readonly provider: {
    readonly reload: Plugin.Context["provider"]["reload"];
    readonly transform: Transform<Pick<ProviderEditor, "add">>;
  };
  readonly session: {
    readonly hook: <Name extends keyof Events>(
      name: Name,
      callback: (input: Events[Name]) => Effect.Effect<void>,
      options?: SessionHooks[Name] extends { readonly model: unknown }
        ? ModelHookOptions
        : never
    ) => Effect.Effect<Registration, never, Scope.Scope>;
  };
};

const make = Effect.fn("Kiro.make")(function* (ctx: Host) {
  const account = yield* KiroAccount;
  const images = yield* Images;
  const http = yield* HttpClient.HttpClient;
  const sent = new WeakMap<Request, Sent>();
  const saved = yield* ctx.storage.get(MODELS_KEY);
  const models = yield* Ref.make(
    Option.getOrElse(decodeSaved(saved), () => FALLBACK)
  );
  const usage = yield* makeUsage(ctx);

  const listAgain = yield* Ref.make(false);
  const mayPass = (error: Effect.Error<typeof account.models>) =>
    Schema.is(RefreshError)(error) ||
    (Schema.is(KiroApiError)(error) &&
      (error.status === 429 || error.status >= 500));
  const listModels = Effect.gen(function* () {
    const found = yield* account.models;
    const known = yield* Ref.get(models);
    if (sameModels(found, known)) {
      return;
    }
    yield* Ref.set(models, found);
    yield* ctx.storage.set(MODELS_KEY, found);
    yield* ctx.provider.reload();
  }).pipe(
    Effect.retry({
      schedule: Schedule.exponential("5 seconds", 4),
      times: 3,
      while: mayPass,
    }),
    Effect.tapError((failed) =>
      Schema.is(SignInError)(failed) || mayPass(failed)
        ? Ref.set(listAgain, true)
        : Effect.void
    ),
    Effect.catchCause((cause) =>
      Effect.logWarning("Kiro: listing the account's models failed", cause)
    )
  );
  const scope = yield* Effect.scope;
  const listIfAsked = Effect.gen(function* () {
    if (yield* Ref.getAndSet(listAgain, false)) {
      yield* Effect.forkIn(listModels, scope);
    }
  });

  const callFor = (turn: Turn, auth: Auth) =>
    images.fit(turn.request(auth.profile)).pipe(
      Effect.map((request) =>
        // oxlint-disable-next-line effecttsgo/global-json -- the Kiro request is built from plain JSON values, so stringify cannot throw
        kiroCall(auth, JSON.stringify(request))
      )
    );

  yield* ctx.provider.transform((editor) => {
    editor.add({
      info: PROVIDER,
      models: Arr.map(Ref.getUnsafe(models), modelInfo),
    });
  });

  yield* ctx.session.hook(
    "http.request",
    Effect.fn("Kiro.request")(
      function* (event) {
        if (!Str.endsWith("/messages")(new URL(event.request.url).pathname)) {
          return;
        }
        const body = yield* Effect.tryPromise({
          catch: (cause) =>
            new Cause.UnknownError(
              cause,
              "An error occurred in Effect.tryPromise"
            ),
          try: () => event.request.clone().json(),
        });
        const req = yield* decodeRequest(body);
        const known = yield* Ref.get(models);
        const turn = open(req, known);
        const auth = yield* account.credentials();
        yield* listIfAsked;
        const request = yield* callFor(turn, auth);
        const call = yield* HttpClientRequest.toWeb(request);
        sent.set(call, { auth, turn });
        event.request = call;
      },
      (effect, event) =>
        Effect.catchCause(effect, (cause) =>
          Effect.sync(() => {
            const call = standIn();
            sent.set(call, { error: fromCause(cause) });
            event.request = call;
          })
        )
    ),
    { providerID: ID }
  );

  yield* ctx.session.hook(
    "http.response",
    Effect.fn("Kiro.response")(
      function* (event) {
        const call = sent.get(event.request);
        if (call === undefined) {
          return;
        }
        sent.delete(event.request);
        if (call.error !== undefined) {
          event.response = toResponse(call.error);
          return;
        }
        let res = HttpClientResponse.fromWeb(
          HttpClientRequest.fromWeb(event.request),
          event.response
        );
        if (res.status === 401 || res.status === 403) {
          const turnedDown = event.response;
          yield* Effect.tryPromise({
            catch: (cause) => new Cause.UnknownError(cause),
            try: () => turnedDown.body?.cancel() ?? Promise.resolve(),
          }).pipe(Effect.ignore);
          const auth = yield* account.credentials(call.auth.token);
          const again = yield* callFor(call.turn, auth);
          res = yield* send(again, HEADERS_SECONDS);
        }
        if (!isOk(res.status)) {
          const body = yield* res.text.pipe(Effect.orElseSucceed(() => ""));
          event.response = toResponse(
            fromReply(res.status, Str.slice(0, 2 ** 20)(body), res.headers)
          );
          return;
        }
        event.response = yield* call.turn.answer(res.stream, (spent) =>
          usage.record(event.sessionID, spent)
        );
      },
      (effect, event) =>
        effect.pipe(
          Effect.provideService(HttpClient.HttpClient, http),
          Effect.catchCause((cause) =>
            Effect.sync(() => {
              event.response = cause.pipe(fromCause, toResponse);
            })
          )
        )
    ),
    { providerID: ID }
  );

  yield* Effect.forkScoped(listModels);
});

const layer = Layer.mergeAll(KiroAccount.layer, Images.layer).pipe(
  Layer.provideMerge(FetchHttpClient.layer)
);

export default {
  id: ID,
  // oxlint-disable-next-line effecttsgo/strict-effect-provide -- the plugin's entry point
  effect: (ctx) => make(ctx).pipe(Effect.provide(layer)),
} satisfies Plugin.Plugin;

export const internal = { make };
