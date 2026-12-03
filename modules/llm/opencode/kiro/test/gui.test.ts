// The desktop GUI bundle that `bun run build` writes: one CommonJS file that
// requires only what the OpenCode desktop app provides, and default-exports
// a Plugin.define with a window setup.

/* oxlint-disable effecttsgo/node-builtin-import, import/no-commonjs -- the test reads the bundle and evaluates it as CommonJS, as the desktop app does */

import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, Predicate } from "effect";

// what the desktop app shares with a plugin's GUI bundle in a window, from
// @opencode/plugin's dist/gui/modules.js
const SHARED = new Set([
  "effect",
  "@opencode/plugin/gui",
  "@opencode/plugin/gui/main",
  "@opencode/plugin/rpc",
  "@opencode/schema/rpc",
  "@opencode/client",
  "@opencode/client/effect",
  "solid-js",
  "solid-js/web",
  "solid-js/store",
  "@opencode/plugin/gui/file",
  "@opencode/plugin/gui/review",
  "@opencode/plugin/gui/browser",
  "@opencode/client/solid",
]);

const bundle = Effect.promise(() =>
  readFile(new URL("../dist/gui-experimental.cjs", import.meta.url), "utf8")
);

// the modules the bundle requires, loaded here as the app loads its own
const provided = Effect.promise(() =>
  Promise.all([
    import("@opencode/plugin/gui"),
    import("@opencode/plugin/rpc"),
    import("effect"),
    import("solid-js"),
    import("solid-js/store"),
    import("solid-js/web"),
  ])
).pipe(
  Effect.map(
    ([gui, rpc, effect, solid, store, web]) =>
      new Map<string, object>([
        ["@opencode/plugin/gui", gui],
        ["@opencode/plugin/rpc", rpc],
        ["effect", effect],
        ["solid-js", solid],
        ["solid-js/store", store],
        ["solid-js/web", web],
      ])
  )
);

describe("the desktop GUI bundle", () => {
  it.effect(
    "is CommonJS that requires only the app's shared modules and exports a window setup",
    () =>
      Effect.gen(function* () {
        const code = yield* bundle;
        const modules = yield* provided;
        const required: Array<string> = [];
        // what the app's evaluatePluginBundle gives the bundle
        const exports = {};
        const module = { exports };
        const require = (name: string) => {
          required.push(name);
          return modules.get(name) ?? {};
        };
        runInNewContext(code, { exports, module, require });
        assert.deepStrictEqual(
          Arr.filter(required, (name) => !SHARED.has(name)),
          []
        );
        const plugin: unknown = Predicate.hasProperty(module.exports, "default")
          ? module.exports.default
          : undefined;
        assert.isTrue(
          Predicate.hasProperty(plugin, "setup") &&
            Predicate.isFunction(plugin.setup)
        );
      })
  );
});
