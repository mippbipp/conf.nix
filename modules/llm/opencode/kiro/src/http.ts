import { Cause, Effect, Tracer } from "effect";
import { HttpClient, type HttpClientRequest } from "effect/http";

// send makes a request with tracing off: OpenCode's tracer then adds no
// headers to what Kiro and AWS are sent, and records none of them. A
// request with a deadline fails with a TimeoutError that names the host if
// the headers take longer; a caller that reads the body puts its own
// deadline around both.
export const send = (
  request: HttpClientRequest.HttpClientRequest,
  seconds?: number
) =>
  HttpClient.execute(request).pipe(
    seconds === undefined ? (effect) => effect : deadline(request.url, seconds),
    Effect.provideService(Tracer.DisablePropagation, true)
  );

export const deadline =
  (url: string, seconds: number) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.timeoutOrElse(effect, {
      duration: `${seconds} seconds`,
      orElse: () =>
        Effect.fail(
          new Cause.TimeoutError(
            `${new URL(url).host} didn't answer within ${seconds} seconds`
          )
        ),
    });
