import { Effect, Layer, Option, Predicate, Schema } from "effect";
import {
  HttpClient,
  HttpClientError,
  type HttpClientRequest,
  HttpClientResponse,
  UrlParams,
} from "effect/http";

type Request = HttpClientRequest.HttpClientRequest;

export class Unanswered extends Schema.TaggedError<
  Unanswered,
  { readonly brand: unique symbol }
>()("Unanswered", { message: Schema.String }) {}
export const unanswered = (message: string) =>
  Effect.fail(Unanswered.make({ message }));

export type Answer = (request: Request) => Effect.Effect<Response, Unanswered>;

export const offline: Answer = () => unanswered("no network in tests");

export function fakeNetwork() {
  const net = { answer: offline };
  const client = HttpClient.make((request) =>
    Effect.suspend(() => net.answer(request)).pipe(
      Effect.mapBoth({
        onFailure: (cause) =>
          new HttpClientError.HttpClientError({
            reason: new HttpClientError.TransportError({ cause, request }),
          }),
        onSuccess: (res) => HttpClientResponse.fromWeb(request, res),
      })
    )
  );
  return Object.assign(net, {
    layer: Layer.succeed(HttpClient.HttpClient, client),
    reset: <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      Effect.ensuring(
        effect,
        Effect.sync(() => {
          net.answer = offline;
        })
      ),
  });
}

export const recording =
  (record: (request: Request, json: unknown) => void, body: unknown) =>
  (request: Request) =>
    jsonOf(request).pipe(
      Effect.flatMap((json) => {
        record(request, json);
        return reply(body);
      })
    );

export const reply = (body: unknown, init?: ResponseInit) =>
  Effect.succeed(Response.json(body, init));

const decoder = new TextDecoder();
export const textOf = (request: Request) =>
  Predicate.isTagged(request.body, "Uint8Array")
    ? decoder.decode(request.body.body)
    : "";
const decodeJson = Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown));
export const jsonOf = (request: Request) =>
  request.pipe(textOf, decodeJson, Effect.orDie);
export const pathOf = (request: Request) => new URL(request.url).pathname;
export const param = (request: Request, name: string) =>
  Option.getOrUndefined(UrlParams.getFirst(request.urlParams, name));
