import { assert, describe, it } from "@effect/vitest";
import {
  Array as Arr,
  Cause,
  DateTime,
  Effect,
  Exit,
  Option,
  String as Str,
} from "effect";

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

type StatusExecute = (
  input: { readonly sessionID: string },
  context: Called
) => Effect.Effect<
  { readonly content?: unknown; readonly output?: unknown },
  { readonly message: string }
>;

interface FakeSession {
  readonly agent?: string;
  readonly busy?: number;
  readonly directory?: string;
  readonly idle?: number;
  readonly outcome?: string;
  readonly parentID?: string;
}
type FakeMessage =
  | {
      readonly at: number;
      readonly text: ReadonlyArray<string>;
      readonly type: "assistant";
    }
  | { readonly at: number; readonly type: "user" | "idle" };

const fakeHost = (mode = "subagent") => {
  const sessions: Record<string, FakeSession> = {};
  const messages: Record<string, ReadonlyArray<FakeMessage>> = {};
  const created: Array<unknown> = [];
  const prompted: Array<unknown> = [];
  const moved: Array<unknown> = [];
  const calls: Array<string> = [];
  const tools: Array<Tool> = [];
  const puts: Array<{ key: string; sessionID: string; value: unknown }> = [];
  const hooks: Record<string, (event: never) => Effect.Effect<void>> = {};
  let skills: ReadonlyArray<{ content: string; id: string }> = [];
  let failPuts = false;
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
      context: ({ sessionID }: { sessionID: string }) =>
        Effect.succeed(
          Arr.map(messages[sessionID] ?? [], (message) => ({
            content:
              message.type === "assistant"
                ? Arr.map(message.text, (text) => ({ text, type: "text" }))
                : [],
            id: "msg",
            time: { created: DateTime.makeUnsafe(message.at) },
            type: message.type,
          }))
        ),
      create: (input: unknown) =>
        Effect.sync(() => {
          calls.push("create");
          created.push(input);
          return { id: CHILD };
        }),
      get: ({ sessionID }: { sessionID: string }) => {
        if (sessionID === PARENT) {
          return Effect.succeed({
            id: PARENT,
            model: { id: "parent-model", providerID: "opencode" },
          });
        }
        const found = sessions[sessionID];
        return found === undefined
          ? Effect.fail("not found")
          : Effect.succeed({
              agent: found.agent ?? "general",
              id: sessionID,
              location: { directory: found.directory ?? "/work/child" },
              model: { id: "deepseek-v4.1-flash-free", providerID: "opencode" },
              outcome: found.outcome,
              parentID: found.parentID,
              time: {
                busy:
                  found.busy === undefined
                    ? undefined
                    : DateTime.makeUnsafe(found.busy),
                created: DateTime.makeUnsafe(0),
                idle:
                  found.idle === undefined
                    ? undefined
                    : DateTime.makeUnsafe(found.idle),
                updated: DateTime.makeUnsafe(0),
              },
            });
      },
      hook: (name: string, handler: (event: never) => Effect.Effect<void>) =>
        Effect.sync(() => {
          hooks[name] = handler;
          return { dispose: Effect.void };
        }),
      instructions: {
        entry: {
          put: (input: { key: string; sessionID: string; value: unknown }) =>
            failPuts
              ? Effect.fail("413 too large")
              : Effect.sync(() => {
                  puts.push(input);
                }),
        },
      },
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
    skill: {
      list: () =>
        Effect.succeed({ data: skills, location: { directory: "/work" } }),
    },
    tool: {
      transform: (fn: (editor: Editor) => void) =>
        Effect.sync(() => {
          fn(editor as Editor);
          return { dispose: Effect.void };
        }),
    },
  };
  const status = Effect.gen(function* () {
    // oxlint-disable-next-line quality/no-chained-type-assertions -- the fake host holds only what the plugin calls
    yield* plugin.make(ctx as unknown as Host).pipe(Effect.scoped);
    const found = Arr.findFirst(tools, (item) => item.name === "status");
    assert.isTrue(Option.isSome(found));
    // oxlint-disable-next-line quality/no-chained-type-assertions -- the fake host's tool is called with a partial context
    const execute = Option.getOrThrow(found)
      .execute as unknown as StatusExecute;
    return (sessionID: string) => execute({ sessionID }, { sessionID: PARENT });
  });
  const spawn = Effect.gen(function* () {
    // oxlint-disable-next-line quality/no-chained-type-assertions -- the fake host holds only what the plugin calls
    yield* plugin.make(ctx as unknown as Host).pipe(Effect.scoped);
    const [tool] = tools;
    assert.isDefined(tool);
    // oxlint-disable-next-line quality/no-chained-type-assertions -- the fake host's tool is called with a partial context
    const execute = tool.execute as unknown as Execute;
    return (input: Input) => execute(input, { sessionID: PARENT });
  });
  const pin = (ids: ReadonlyArray<string>) =>
    Effect.gen(function* () {
      // oxlint-disable-next-line quality/no-chained-type-assertions -- the fake host holds only what the plugin calls
      yield* plugin.make(ctx as unknown as Host).pipe(Effect.scoped);
      const hook = hooks.prompt;
      assert.isDefined(hook);
      yield* hook({
        prompt: { skills: Arr.map(ids, (id) => ({ id })), text: "go" },
        sessionID: PARENT,
      } as never);
    });
  return {
    calls,
    created,
    failPuts: (value: boolean) => {
      failPuts = value;
    },
    moved,
    pin,
    prompted,
    puts,
    setSession: (
      id: string,
      session: FakeSession,
      list: ReadonlyArray<FakeMessage>
    ) => {
      sessions[id] = session;
      messages[id] = list;
    },
    setSkills: (next: typeof skills) => {
      skills = next;
    },
    spawn,
    status,
    tools,
  };
};

const messageOf = (exit: Exit.Exit<unknown, { readonly message: string }>) =>
  Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "";

describe("spawn", () => {
  it.effect("registers spawn and status without Code Mode", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      yield* host.spawn;
      assert.deepStrictEqual(
        Arr.map(host.tools, (tool) => [tool.name, tool.options]),
        [
          ["spawn", { codemode: false, namespace: "mippmap" }],
          ["status", { codemode: false, namespace: "mippmap" }],
        ]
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
            model: "opencode/deepseek-v4.1-flash-free#medium",
            prompt: "Reply with the word ok.",
          });
          assert.deepStrictEqual(host.created, [
            {
              agent: "explore",
              model: {
                id: "deepseek-v4.1-flash-free",
                providerID: "opencode",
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
            model: { id: "parent-model", providerID: "opencode" },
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

const TEXT_LIMIT = 32 * 1024;
const ATTACHED =
  "The user attached this skill earlier in the session. It stays in force after compaction.";
const wrapped = (id: string, body: string) =>
  `<skill_content name="${id}">\n${body}\n</skill_content>\n\n${ATTACHED}`;

describe("pinning attached skills", () => {
  it.effect("puts one wrapped entry per attached skill", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSkills([
        { content: "---\nname: alpha\n---\n# Alpha\nDo A.", id: "alpha" },
        { content: "# Beta\nDo B.", id: "beta" },
        { content: "unused", id: "gamma" },
      ]);
      yield* host.pin(["alpha", "beta"]);
      assert.deepStrictEqual(host.puts, [
        {
          key: "skill-alpha",
          sessionID: PARENT,
          value: wrapped("alpha", "# Alpha\nDo A."),
        },
        {
          key: "skill-beta",
          sessionID: PARENT,
          value: wrapped("beta", "# Beta\nDo B."),
        },
      ]);
    })
  );

  it.effect("puts nothing when the prompt has no skills", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSkills([{ content: "x", id: "alpha" }]);
      yield* host.pin([]);
      assert.deepStrictEqual(host.puts, []);
    })
  );

  it.effect("uses the same key when a skill is attached again", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSkills([{ content: "old", id: "alpha" }]);
      yield* host.pin(["alpha"]);
      host.setSkills([{ content: "new", id: "alpha" }]);
      yield* host.pin(["alpha"]);
      assert.deepStrictEqual(
        Arr.map(host.puts, (put) => put.key),
        ["skill-alpha", "skill-alpha"]
      );
      assert.deepStrictEqual(host.puts[1]?.value, wrapped("alpha", "new"));
    })
  );

  it.effect("skips a skill over 32 KiB and pins the others", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSkills([
        { content: Str.repeat(TEXT_LIMIT + 1)("x"), id: "huge" },
        { content: "small", id: "alpha" },
      ]);
      yield* host.pin(["huge", "alpha"]);
      assert.deepStrictEqual(
        Arr.map(host.puts, (put) => put.key),
        ["skill-alpha"]
      );
    })
  );

  it.effect("doesn't fail the prompt when a put fails", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSkills([{ content: "small", id: "alpha" }]);
      host.failPuts(true);
      const exit = yield* Effect.exit(host.pin(["alpha"]));
      assert.isTrue(Exit.isSuccess(exit));
    })
  );
});

const HOUR = 3_600_000;

describe("status", () => {
  it.effect("reports a running child without a report", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSession(CHILD, { busy: 5 * HOUR, parentID: PARENT }, [
        { at: 5 * HOUR, type: "user" },
      ]);
      const status = yield* host.status;
      const result = yield* status(CHILD);
      assert.deepStrictEqual(result.output, {
        agent: "general",
        directory: "/work/child",
        lastMessageAt: "1970-01-01T05:00:00.000Z",
        model: "opencode/deepseek-v4.1-flash-free",
        sessionID: CHILD,
        state: "running",
      });
    })
  );

  it.effect("returns the last assistant message of an idle child", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSession(
        CHILD,
        {
          busy: 4 * HOUR,
          idle: 6 * HOUR,
          outcome: "succeeded",
          parentID: PARENT,
        },
        [
          { at: HOUR, text: ["early"], type: "assistant" },
          { at: 5 * HOUR, text: ["All ", "done."], type: "assistant" },
          { at: 6 * HOUR, type: "idle" },
        ]
      );
      const status = yield* host.status;
      const result = yield* status(CHILD);
      const { idleFor, ...rest } = result.output as { idleFor: string };
      assert.isString(idleFor);
      assert.deepStrictEqual(rest, {
        agent: "general",
        directory: "/work/child",
        idleSince: "1970-01-01T06:00:00.000Z",
        lastMessageAt: "1970-01-01T06:00:00.000Z",
        model: "opencode/deepseek-v4.1-flash-free",
        outcome: "succeeded",
        report: "All done.",
        sessionID: CHILD,
        state: "idle",
        truncated: false,
      });
      assert.include(String(result.content), "All done.");
    })
  );

  it.effect("cuts a long report at 4,000 characters and says so", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSession(
        CHILD,
        { idle: HOUR, outcome: "succeeded", parentID: PARENT },
        [{ at: HOUR, text: [Str.repeat(5000)("a")], type: "assistant" }]
      );
      const status = yield* host.status;
      const result = yield* status(CHILD);
      const output = result.output as { report: string; truncated: boolean };
      assert.strictEqual(output.report.length, 4000);
      assert.isTrue(output.truncated);
      assert.include(String(result.content), "cut at 4,000 characters");
    })
  );

  it.effect("refuses an unknown session", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      const status = yield* host.status;
      const exit = yield* Effect.exit(status("ses_missing"));
      assert.include(messageOf(exit), "Session not found: ses_missing");
    })
  );

  it.effect("refuses a session that isn't the caller's child", () =>
    Effect.gen(function* () {
      const host = fakeHost();
      host.setSession(CHILD, { parentID: "ses_other" }, []);
      const status = yield* host.status;
      const exit = yield* Effect.exit(status(CHILD));
      assert.include(messageOf(exit), "isn't a child of this session");
    })
  );
});
