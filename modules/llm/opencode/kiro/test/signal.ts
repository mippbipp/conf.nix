import {
  Array as Arr,
  Clock,
  Deferred,
  Duration,
  Effect,
  Fiber,
  Logger,
} from "effect";
import { TestClock } from "effect/testing";

export interface Ticker {
  readonly count: () => number;
  readonly reached: (count: number) => Effect.Effect<void>;
  readonly tick: () => void;
}

export const ticker = (): Ticker => {
  let count = 0;
  let waiting: Array<{
    readonly at: number;
    readonly done: Deferred.Deferred<boolean>;
  }> = [];
  return {
    count: () => count,
    reached: (target) =>
      Effect.suspend(() => {
        if (count >= target) {
          return Effect.void;
        }
        const done = Deferred.makeUnsafe<boolean>();
        waiting.push({ at: target, done });
        return Effect.asVoid(Deferred.await(done));
      }),
    tick: () => {
      count += 1;
      const ready = Arr.filter(waiting, (waiter) => waiter.at <= count);
      waiting = Arr.filter(waiting, (waiter) => waiter.at > count);
      for (const waiter of ready) {
        Deferred.doneUnsafe(waiter.done, Effect.succeed(true));
      }
    },
  };
};

export interface Sleeps {
  readonly reached: (millis: number, count: number) => Effect.Effect<void>;
}

export const countingSleeps = <A, E, R>(
  effect: (sleeps: Sleeps) => Effect.Effect<A, E, R>
) =>
  TestClock.testClockWith((testClock) => {
    const byMillis = new Map<number, Ticker>();
    const tickerOf = (millis: number) => {
      const found = byMillis.get(millis) ?? ticker();
      byMillis.set(millis, found);
      return found;
    };
    return Effect.provideService(
      effect({ reached: (millis, count) => tickerOf(millis).reached(count) }),
      Clock.Clock,
      {
        ...testClock,
        sleep: (duration) =>
          Effect.gen(function* () {
            const sleeping = yield* Effect.forkChild(
              testClock.sleep(duration),
              { startImmediately: true }
            );
            tickerOf(Duration.toMillis(duration)).tick();
            yield* Fiber.join(sleeping);
          }),
      }
    );
  });

export const warned = (first: string) => {
  const seen = ticker();
  const layer = Logger.layer([
    Logger.make(({ message }) => {
      if (Arr.isArray(message) && message[0] === first) {
        seen.tick();
      }
    }),
  ]);
  return { layer, seen };
};
