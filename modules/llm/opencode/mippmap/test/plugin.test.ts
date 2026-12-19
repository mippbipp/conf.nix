import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Cause, Effect, Exit } from "effect";

import { internal as plugin } from "../src/index.ts";
import { missingFolder, throwawayFolder } from "./folder.ts";

type Host = Parameters<typeof plugin.make>[0];
type Editor = Parameters<Parameters<Host["tool"]["transform"]>[0]>[0];
type Tool = Parameters<Editor["add"]>[0];

const PARENT = "ses_parent";
const CHILD = "ses_child";

interface Input {
  readonly agent?: string;
  readonly description: string;
  readonly directory: string;
  readonly model?: string;
  readonly prompt: string;
}
interface Called {
  readonly sessionID: string;
}
type Execute = (
  input: Input,
  context: Called
) => Effect.Effect<
  { readonly content?: unknown; readonly output?: unknown },
  { readonly message: string }
>;

const fakeHost = (mode = "subagent") => {
  const created: Array<unknown> = [];
  const prompted: Array<unknown> = [];
  const moved: Array<unknown> = [];
  const calls: Array<string> = [];
  const tools: Array<Tool> = [];
  const editor: Pick<Editor, "add" | "namespace"> = {
    add: (tool) => {
      tools.push(tool);
    },
    namespace: () => {},
  };
  const ctx = {
    agent: {
      get: ({ agentID }: { agentID: string }) =>
        agentID === "nope"
          ? Effect.fail("no such agent")
          : Effect.succeed({ data: { id: agentID, mode } }),
    },
    session: {
      create: (input: unknown) =>
        Effect.sync(() => {
          calls.push("create");
          created.push(input);
          return { id: CHILD };
        }),
      get: () =>
        Effect.succeed({
          id: PARENT,
          model: { id: "parent-model", providerID: "kiro" },
        }),
      move: (input: unknown) =>
        Effect.sync(() => {
          calls.push("move");
          moved.push(input);
        }),
      prompt: (input: unknown) =>
        Effect.sync(() => {
          calls.push("prompt");
          prompted.push(input);
          return {};
        }),
    },
    tool: {
      transform: (fn: (editor: Editor) => void) =>
        Effect.sync(() => {
          fn(editor as Editor);
          return { dispose: Effect.void };
        }),
    },
  };
  const spawn = Effect.gen(function* () {
    // oxlint-disable-next-line quality/no-chained-type-assertions -- the fake host holds only what the plugin calls
    yield* plugin.make(ctx as unknown as Host).pipe(Effect.scoped);
    const [tool] = tools;
    assert.isDefined(tool);
    // oxlint-disable-next-line quality/no-chained-type-assertions -- the fake host's tool is called with a partial context
    const execute = tool.execute as unknown as Execute;
    return (input: Input) => execute(input, { sessionID: PARENT });
  });
  return { calls, created, moved, prompted, spawn, tools };
};

const messageOf = (exit: Exit.Exit<unknown, { readonly message: string }>) =>
  Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";

describe("spawn", () => {
  it.effect("registers one tool named spawn without Code Mode", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      yield* host.spawn;
      assert.deepStrictEqual(
        Arr.map(host.tools, (tool) => [tool.name, tool.options]),
        [["spawn", { codemode: false, namespace: "mippmap" }]]
      );
    })
  );

  it.effect(
    "creates a child of the caller in the directory and prompts it",
    () =>
      throwawayFolder((directory) =>
        Effect.gen(function* () {
          const host = fakeHost();
          const spawn = yield* host.spawn;
          const result = yield* spawn({
            agent: "explore",
            description: "Look around",
            directory,
            model: "kiro/claude-haiku-5.5#medium",
            prompt: "Reply with the word ok.",
          });
          assert.deepStrictEqual(host.created, [
            {
              agent: "explore",
              model: {
                id: "claude-haiku-5.5",
                providerID: "kiro",
                variant: "medium",
              },
              parentID: PARENT,
              title: "Look around",
            },
          ]);
          assert.deepStrictEqual(host.prompted, [
            {
              sessionID: CHILD,
              text: "You are a subagent spawned by another session.\nReply with the word ok.",
            },
          ]);
          assert.deepStrictEqual(result.output, {
            sessionID: CHILD,
            status: "running",
          });
          assert.include(String(result.content), CHILD);
        })
      )
  );

  it.effect("defaults to the general agent and the parent's model", () =>
    throwawayFolder((directory) =>
      Effect.gen(function* () {
        const host = fakeHost();
        const spawn = yield* host.spawn;
        yield* spawn({ description: "Look around", directory, prompt: "go" });
        assert.deepStrictEqual(host.created, [
          {
            agent: "general",
            model: { id: "parent-model", providerID: "kiro" },
            parentID: PARENT,
            title: "Look around",
          },
        ]);
      })
    )
  );

  it.effect(
    "refuses a relative directory and says to pass an absolute one",
    () =>
      Effect.gen(function* () {
        const host = fakeHost();
        const spawn = yield* host.spawn;
        const exit = yield* Effect.exit(
          spawn({ description: "x", directory: "work/tree", prompt: "go" })
        );
        assert.include(messageOf(exit), "must be an absolute path");
        assert.deepStrictEqual(host.created, []);
        assert.deepStrictEqual(host.prompted, []);
      })
  );

  it.effect("refuses a missing directory and says to create it first", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      const spawn = yield* host.spawn;
      const exit = yield* Effect.exit(
        spawn({
          description: "x",
          directory: missingFolder(),
          prompt: "go",
        })
      );
      assert.include(messageOf(exit), "doesn't exist");
      assert.include(messageOf(exit), "Create it first");
      assert.deepStrictEqual(host.created, []);
    })
  );

  it.effect("refuses a primary agent", () =>
    throwawayFolder((directory) =>
      Effect.gen(function* () {
        const host = fakeHost("primary");
        const spawn = yield* host.spawn;
        const exit = yield* Effect.exit(
          spawn({ agent: "build", description: "x", directory, prompt: "go" })
        );
        assert.include(messageOf(exit), "can't run as a subagent");
        assert.deepStrictEqual(host.created, []);
      })
    )
  );

  it.effect("refuses an unknown agent", () =>
    throwawayFolder((directory) =>
      Effect.gen(function* () {
        const host = fakeHost();
        const spawn = yield* host.spawn;
        const exit = yield* Effect.exit(
          spawn({ agent: "nope", description: "x", directory, prompt: "go" })
        );
        assert.include(messageOf(exit), "Unknown agent: nope");
        assert.deepStrictEqual(host.created, []);
      })
    )
  );

  it.effect("refuses a malformed model", () =>
    throwawayFolder((directory) =>
      Effect.gen(function* () {
        const host = fakeHost();
        const spawn = yield* host.spawn;
        const exit = yield* Effect.exit(
          spawn({
            description: "x",
            directory,
            model: "no-slash",
            prompt: "go",
          })
        );
        assert.include(messageOf(exit), "providerID/modelID");
        assert.deepStrictEqual(host.created, []);
      })
    )
  );
});
