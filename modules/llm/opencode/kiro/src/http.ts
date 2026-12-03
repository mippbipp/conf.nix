// How the plugin sends Kiro and AWS requests: with tracing off, and with a
// deadline that names the host. Apart from kiro.ts so the desktop GUI, which
// has no effect/http, can import kiro.ts.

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

// deadline fails an effect that runs longer than seconds with a TimeoutError
// that names url's host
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
