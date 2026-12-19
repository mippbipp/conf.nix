import { recommended } from "@effect/tsgo/oxlint-presets";
import nkzw from "@nkzw/oxlint-config/with-sorting";
import { defineConfig } from "oxlint";

const MANUAL_EFFECT_RUNNER_MESSAGE =
  "Write the test with `it.effect(...)` or `layer(...)(...)` from `@effect/vitest`.";

const KIRO_RUNTIME_IMPORTS = [
  "!effect",
  "!effect/**",
  "!@opencode/plugin",
  "!@opencode/plugin/**",
  "!bun:*",
  "!node:*",
  "!node:*/*",
  "!./*",
];

export default defineConfig({
  categories: {
    correctness: "error",
    nursery: "off",
    pedantic: "warn",
    perf: "error",
    restriction: "warn",
    style: "warn",
    suspicious: "warn",
  },
  env: {
    builtin: true,
  },
  extends: [recommended, nkzw],
  globals: {},
  ignorePatterns: [
    "**/node_modules/**",
    ".agent/**",
    ".agents/**",
    ".claude/**",
    ".codex/**",
    ".continue/**",
    ".cursor/**",
    ".gemini/**",
    ".opencode/**",
    ".pi/**",
    ".roo/**",
    ".windsurf/**",
    "**/test/fixtures/**",
    "**/dist/**",
    "modules/llm/.agents/**",
  ],
  options: {
    denyWarnings: true,
    typeAware: true,
    typeCheck: true,
  },
  overrides: [
    {
      files: ["**/*.config.ts"],
      rules: {
        "node/no-process-env": "off",
      },
    },
    {
      files: ["**/src/main.ts", "**/tools/*.ts"],
      rules: {
        "effecttsgo/strict-effect-provide": "off",
        "vitest/require-hook": "off",
      },
    },
    {
      files: ["**/*.{test,spec}.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
      rules: {
        "eslint/no-restricted-properties": [
          "error",
          ...[
            "runCallback",
            "runCallbackWith",
            "runFork",
            "runForkWith",
            "runPromise",
            "runPromiseExit",
            "runPromiseExitWith",
            "runPromiseWith",
            "runSync",
            "runSyncExit",
            "runSyncExitWith",
            "runSyncWith",
          ].map((property) => ({
            message: MANUAL_EFFECT_RUNNER_MESSAGE,
            object: "Effect",
            property,
          })),
          {
            message: MANUAL_EFFECT_RUNNER_MESSAGE,
            object: "ManagedRuntime",
            property: "make",
          },
        ],
      },
    },
    {
      files: ["**/*.test.ts", "**/test/**/*.ts"],
      rules: {
        "vitest/no-importing-vitest-globals": "off",
        "vitest/require-hook": "off",
        "effecttsgo/strict-effect-provide": "off",
      },
    },
    {
      files: ["modules/llm/opencode/kiro/src/**"],
      rules: {
        "effecttsgo/node-builtin-import": "off",
        "effecttsgo/process-env": "off",
        "eslint/no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: ["*", ...KIRO_RUNTIME_IMPORTS],
                message:
                  "The Kiro plugin may import only effect, @opencode/plugin, bun:*, node:* and files in src/.",
              },
            ],
          },
        ],
        "node/no-process-env": "off",
      },
    },
    {
      files: ["modules/llm/opencode/mippmap/src/**"],
      rules: {
        "effecttsgo/node-builtin-import": "off",
        "eslint/no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: ["*", ...KIRO_RUNTIME_IMPORTS],
                message:
                  "The mippmap plugin may import only effect, @opencode/plugin, bun:*, node:* and files in src/.",
              },
            ],
          },
        ],
      },
    },
    {
      files: ["modules/llm/opencode/kiro/src/tui.tsx"],
      rules: {
        "eslint/no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: [
                  "*",
                  ...KIRO_RUNTIME_IMPORTS,
                  "!solid-js",
                  "!solid-js/**",
                  "!@opentui/**",
                ],
                message:
                  "The Kiro sidebar may import only effect, @opencode/plugin, solid-js, @opentui/*, bun:*, node:* and files in src/.",
              },
            ],
          },
        ],
        "react/jsx-filename-extension": "off",
        "react/jsx-max-depth": "off",
        "react/no-unknown-property": "off",
        "react/only-export-components": "off",
        "react/purity": "off",
        "react/react-in-jsx-scope": "off",
      },
    },
    {
      files: ["modules/llm/opencode/kiro/src/gui.ts"],
      rules: {
        "eslint/no-restricted-imports": [
          "error",
          {
            patterns: [
              {
                group: [
                  "*",
                  "!effect",
                  "!@opencode/plugin/gui",
                  "!@opencode/plugin/rpc",
                  "!solid-js",
                  "!solid-js/store",
                  "!solid-js/web",
                  "!./*",
                ],
                message:
                  "The Kiro GUI may import only effect, @opencode/plugin/gui, @opencode/plugin/rpc, solid-js, solid-js/store, solid-js/web and files in src/.",
              },
            ],
          },
        ],
      },
    },
  ],
  plugins: [
    "unicorn",
    "typescript",
    "oxc",
    "eslint",
    "vitest",
    "node",
    "import",
  ],
  rules: {
    "effecttsgo/api-stability-leak": "off",
    "effecttsgo/missing-pipeable-signature": "off",
    "oxc/no-async-await": "off",
    "oxc/no-optional-chaining": "off",
    "oxc/no-rest-spread-properties": "off",
    "unicorn/throw-new-error": "off",

    "eslint/capitalized-comments": "off",
    "eslint/class-methods-use-this": "off",
    "eslint/func-names": "off",
    "eslint/func-style": "off",
    "eslint/id-length": "off",
    "eslint/max-classes-per-file": "off",
    "eslint/max-lines": "off",
    "eslint/max-lines-per-function": "off",
    "eslint/max-statements": "off",
    "eslint/new-cap": "off",
    "eslint/no-await-in-loop": "off",
    "eslint/no-duplicate-imports": [
      "error",
      {
        allowSeparateTypeImports: true,
      },
    ],
    "eslint/no-empty-function": "off",
    "eslint/no-inline-comments": "off",
    "eslint/no-magic-numbers": "off",
    "eslint/no-nested-ternary": "off",
    "eslint/no-ternary": "off",
    "eslint/no-undefined": "off",
    "eslint/no-use-before-define": "off",
    "eslint/no-void": "off",
    "eslint/no-warning-comments": [
      "error",
      { terms: ["@nocommit", "fixme", "xxx"] },
    ],
    "eslint/sort-imports": "off",
    "eslint/sort-keys": "off",
    "eslint/one-var": ["error", "never"],

    "import/consistent-type-specifier-style": "off",
    "import/exports-last": "off",
    "import/group-exports": "off",
    "import/max-dependencies": "off",
    "import/no-default-export": "off",
    "import/no-named-export": "off",
    "import/no-nodejs-modules": "off",
    "import/no-relative-parent-imports": "off",
    "import/prefer-default-export": "off",

    "typescript/explicit-function-return-type": "off",
    "typescript/explicit-module-boundary-types": "off",
    "typescript/no-confusing-void-expression": "off",
    "typescript/no-unsafe-type-assertion": "off",
    "typescript/prefer-readonly-parameter-types": "off",
    "typescript/promise-function-async": "off",

    "unicorn/no-array-callback-reference": "off",
    "unicorn/no-array-method-this-argument": "off",
    "unicorn/no-array-for-each": "off",

    "promise/prefer-await-to-then": "off",
    "unicorn/no-nested-ternary": "off",
    "unicorn/no-null": "off",
  },
  settings: {
    vitest: {
      typecheck: false,
    },
  },
});
