import { assert } from "@effect/vitest";
import {
  Array as Arr,
  Predicate,
  Record as Rec,
  type Schema,
  String as Str,
} from "effect";

const isPlainObject = (
  value: Schema.Json | undefined
): value is Schema.JsonObject =>
  Predicate.isObject(value) && !Arr.isArray(value);

export const assertSubset = (
  actual: unknown,
  expected: Readonly<Record<string, Schema.Json | undefined>>,
  path = "the value"
): void => {
  if (!Predicate.isObject(actual)) {
    return assert.fail(`expected ${path} to be an object`);
  }
  for (const [key, want] of Rec.toEntries(expected)) {
    const got = actual[key];
    if (isPlainObject(want)) {
      assertSubset(got, want, `${path}.${key}`);
    } else {
      assert.deepStrictEqual(got, want, `${path}.${key}`);
    }
  }
};

export const assertStartsWith = (actual: unknown, affix: string) => {
  assert.isTrue(
    Predicate.isString(actual) && Str.startsWith(affix)(actual),
    `expected ${String(actual)} to start with ${affix}`
  );
};
export const assertEndsWith = (actual: unknown, affix: string) => {
  assert.isTrue(
    Predicate.isString(actual) && Str.endsWith(affix)(actual),
    `expected ${String(actual)} to end with ${affix}`
  );
};

export const assertCloseTo = (actual: unknown, expected: number) => {
  assert.isTrue(
    Predicate.isNumber(actual) && Math.abs(actual - expected) < 0.005,
    `expected ${String(actual)} to be close to ${expected}`
  );
};
