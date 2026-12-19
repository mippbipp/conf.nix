/* oxlint-disable effecttsgo/any-unknown-in-error-context -- the plugin context types every client call's error as unknown, and each call here maps it to Refused */

import { stat } from "node:fs/promises";
import path from "node:path";

import { Agent, Location, Model, type Plugin } from "@opencode/plugin/effect";
import { Error as ToolError } from "@opencode/plugin/promise/tool";
import {
  Array as Arr,
  DateTime,
  Effect,
  Option,
  Result,
  Schema,
  String as Str,
  type Types,
} from "effect";

const DEFAULT_AGENT = "general";

const Input = Schema.Struct({
  agent: Schema.optionalKey(Schema.String).annotate({
    description: `The agent that runs the task. Defaults to "${DEFAULT_AGENT}". It must be a subagent.`,
  }),
  description: Schema.String.annotate({
    description: "A short 3-5 word label for the task, displayed to the user",
  }),
  directory: Schema.String.annotate({
    description:
      "The absolute path of an existing folder, such as a git worktree. The child session works there.",
  }),
  model: Schema.optionalKey(Schema.String).annotate({
    description:
      'Leave unset unless the user asked for a model. Written as "providerID/modelID" or "providerID/modelID#variant". Defaults to your own model.',
  }),
  prompt: Schema.String.annotate({
    description: "The task for the subagent to perform",
  }),
});

const Output = Schema.Struct({
  sessionID: Schema.String,
  status: Schema.Literal("running"),
});

const description = Arr.join(
  [
    "Spawns an agent in a child session that works in the given directory, in one call.",
    "Use it instead of calling subagent, moving the session, then prompting it.",
    'It returns the child\'s sessionID at once. You receive a `<background-result kind="subagent">` message each time the child goes idle.',
    "To send the child a follow-up, call subagent with this sessionID.",
    "Do not sleep, poll, or check on the child's progress.",
  ],
  "\n"
);

const StatusInput = Schema.Struct({
  sessionID: Schema.String.annotate({
    description: "The sessionID that mippmap_spawn returned for the subagent",
  }),
});

const StatusOutput = Schema.Struct({
  agent: Schema.optionalKey(Schema.String),
  directory: Schema.String,
  idleFor: Schema.optionalKey(Schema.String),
  idleSince: Schema.optionalKey(Schema.String),
  lastMessageAt: Schema.optionalKey(Schema.String),
  model: Schema.optionalKey(Schema.String),
  outcome: Schema.optionalKey(Schema.String),
  report: Schema.optionalKey(Schema.String),
  sessionID: Schema.String,
  state: Schema.Literals(["running", "idle"]),
  truncated: Schema.optionalKey(Schema.Boolean),
});

type StatusReport = Types.Mutable<typeof StatusOutput.Type>;

const statusDescription =
  "Reports whether a subagent you spawned is running or idle, and returns its last report when idle. Call it before you tell the user a subagent is still running, and when a subagent's report seems overdue.";

const REPORT_LIMIT = 4000;

const formatAge = (ms: number) => {
  const minutes = Math.max(0, Math.floor(ms / 60_000));
  const hours = Math.floor(minutes / 60);
  return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
};

class Refused extends Schema.TaggedError<
  Refused,
  { readonly brand: unique symbol }
>()("Refused", {
  message: Schema.String,
}) {}

const refuse = (message: string) => Refused.make({ message });

const isFolder = (folder: string) =>
  Effect.tryPromise({
    catch: () => refuse(`Couldn't read ${folder}.`),
    try: () => stat(folder),
  }).pipe(
    Effect.map((info) => info.isDirectory()),
    Effect.orElseSucceed(() => false)
  );

const parseModel = (text: string) =>
  Effect.try({
    catch: () =>
      refuse(
        `model must look like providerID/modelID or providerID/modelID#variant, got "${text}".`
      ),
    try: () => Model.Ref.parse(text),
  });

const PIN_LIMIT_BYTES = 32 * 1024;
const PINNED_NOTE =
  "The user attached this skill earlier in the session. It stays in force after compaction.";
const FRONTMATTER = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/u;

const pinnedText = (id: string, content: string) =>
  Arr.join(
    [
      `<skill_content name="${id}">`,
      Str.trim(Str.replace(FRONTMATTER, "")(content)),
      "</skill_content>",
      "",
      PINNED_NOTE,
    ],
    "\n"
  );

type Host = Pick<Plugin.Context, "agent" | "session" | "skill" | "tool">;
interface Called {
  readonly sessionID: Parameters<Host["session"]["get"]>[0]["sessionID"];
}

const make = Effect.fn("Mippmap.make")(function* (ctx: Host) {
  const open = Effect.fn("Mippmap.open")(function* (
    input: typeof Input.Type,
    context: Called
  ) {
    if (!path.isAbsolute(input.directory)) {
      return yield* refuse(
        `directory must be an absolute path, got "${input.directory}". Pass the full path, such as /home/me/project.`
      );
    }
    if (!(yield* isFolder(input.directory))) {
      return yield* refuse(
        `directory "${input.directory}" doesn't exist or isn't a folder. Create it first, for example with git worktree add, and pass its absolute path.`
      );
    }
    const destination = yield* Schema.decodeEffect(Location.PublicRef)({
      directory: input.directory,
    }).pipe(
      Effect.mapError(() =>
        refuse(`directory "${input.directory}" isn't a usable path.`)
      )
    );
    const agentID = Agent.ID.make(input.agent ?? DEFAULT_AGENT);
    const agent = yield* ctx.agent
      .get({ agentID })
      .pipe(
        Effect.mapError(() =>
          refuse(`Unknown agent: ${agentID}. Pass the name of a subagent.`)
        )
      );
    if (agent.data.mode === "primary") {
      return yield* refuse(
        `Agent ${agentID} can't run as a subagent. Pick a subagent such as ${DEFAULT_AGENT}.`
      );
    }
    const parent = yield* ctx.session
      .get({ sessionID: context.sessionID })
      .pipe(
        Effect.mapError(() =>
          refuse(`Parent session not found: ${context.sessionID}`)
        )
      );
    const model =
      input.model === undefined ? parent.model : yield* parseModel(input.model);
    const child = yield* ctx.session
      .create({
        agent: agentID,
        model,
        parentID: context.sessionID,
        title: input.description,
      })
      .pipe(
        Effect.mapError(() =>
          refuse(`Couldn't create the child session in ${input.directory}.`)
        )
      );
    // A child created with parentID always starts in the parent's directory,
    // and an idle session applies a move at once, before the first prompt.
    yield* ctx.session
      .move({ directory: destination.directory, sessionID: child.id })
      .pipe(
        Effect.mapError(() =>
          refuse(
            `Couldn't move the child session ${child.id} to ${input.directory}.`
          )
        ),
        Effect.tapError(() =>
          ctx.session.remove({ sessionID: child.id }).pipe(Effect.ignore)
        )
      );
    yield* ctx.session
      .prompt({
        sessionID: child.id,
        text: Arr.join(
          ["You are a subagent spawned by another session.", input.prompt],
          "\n"
        ),
      })
      .pipe(
        Effect.mapError(() =>
          refuse(`Failed to prompt the child session ${child.id}.`)
        )
      );
    return child.id;
  });

  const spawn = (input: typeof Input.Type, context: Called) =>
    open(input, context).pipe(
      Effect.mapBoth({
        onFailure: (error) => ToolError.make({ message: error.message }),
        onSuccess: (sessionID) => ({
          content: Arr.join(
            [
              `The subagent is working in ${input.directory} (sessionID: ${sessionID}). You will receive a <background-result kind="subagent"> message when it goes idle, and again after each later round of work.`,
              "DO NOT sleep, poll, proactively check on its progress, or duplicate its work.",
              "To send it follow-ups, call subagent with this sessionID.",
            ],
            "\n"
          ),
          metadata: { sessionID, status: "running" },
          output: { sessionID, status: "running" as const },
        }),
      })
    );

  const inspect = Effect.fn("Mippmap.inspect")(function* (
    input: typeof StatusInput.Type,
    context: Called
  ) {
    const sessionID = input.sessionID as Called["sessionID"];
    const child = yield* ctx.session
      .get({ sessionID })
      .pipe(
        Effect.mapError(() =>
          refuse(
            `Session not found: ${input.sessionID}. Pass the sessionID mippmap_spawn returned.`
          )
        )
      );
    if (child.parentID !== context.sessionID) {
      return yield* refuse(
        `Session ${input.sessionID} isn't a child of this session. mippmap_status only reports on subagents you spawned.`
      );
    }
    // The plugin context has no session.active. time.busy is the start of the
    // latest run and time.idle the end of the last completed one, so a busy
    // time after the idle time means the session is still running.
    const busyAt = Option.fromNullishOr(child.time.busy);
    const idleAt = Option.fromNullishOr(child.time.idle);
    const running = Option.match(busyAt, {
      onNone: () => false,
      onSome: (busy) =>
        Option.match(idleAt, {
          onNone: () => true,
          onSome: (idle) =>
            DateTime.toEpochMillis(busy) > DateTime.toEpochMillis(idle),
        }),
    });
    const messages = yield* ctx.session
      .context({ sessionID })
      .pipe(
        Effect.mapError(() =>
          refuse(`Couldn't read the messages of ${input.sessionID}.`)
        )
      );
    const output: StatusReport = {
      directory: child.location.directory,
      sessionID: input.sessionID,
      state: "running",
    };
    if (child.agent !== undefined) {
      output.agent = child.agent;
    }
    if (child.model !== undefined) {
      output.model = `${child.model.providerID}/${child.model.id}`;
    }
    const lastMessage = Arr.last(messages);
    if (Option.isSome(lastMessage)) {
      output.lastMessageAt = DateTime.formatIso(lastMessage.value.time.created);
    }
    if (running) {
      return output;
    }
    output.state = "idle";
    if (child.outcome !== undefined) {
      output.outcome = child.outcome;
    }
    if (Option.isSome(idleAt)) {
      const now = yield* DateTime.now;
      output.idleSince = DateTime.formatIso(idleAt.value);
      output.idleFor = formatAge(
        DateTime.toEpochMillis(now) - DateTime.toEpochMillis(idleAt.value)
      );
    }
    const report = Arr.last(
      Arr.filterMap(messages, (message) => {
        if (message.type !== "assistant") {
          return Result.failVoid;
        }
        const text = Arr.join(
          Arr.filterMap(message.content, (part) =>
            part.type === "text" ? Result.succeed(part.text) : Result.failVoid
          ),
          ""
        );
        return Str.isNonEmpty(Str.trim(text))
          ? Result.succeed(text)
          : Result.failVoid;
      })
    );
    if (Option.isSome(report)) {
      output.report = Str.slice(0, REPORT_LIMIT)(report.value);
      output.truncated = report.value.length > REPORT_LIMIT;
    }
    return output;
  });

  const status = (input: typeof StatusInput.Type, context: Called) =>
    inspect(input, context).pipe(
      Effect.mapBoth({
        onFailure: (error) => ToolError.make({ message: error.message }),
        onSuccess: (output) => {
          const lines = [
            `Session ${output.sessionID} is ${output.state}.`,
            `Directory: ${output.directory}`,
            `Agent: ${output.agent ?? "unknown"}, model: ${output.model ?? "unknown"}`,
            `Last message: ${output.lastMessageAt ?? "none"}`,
          ];
          if (output.state === "idle") {
            lines.push(
              `Idle for ${output.idleFor ?? "an unknown time"} (since ${output.idleSince ?? "unknown"}), outcome: ${output.outcome ?? "unknown"}.`,
              output.report === undefined
                ? "It sent no assistant message."
                : `Last report${output.truncated === true ? ` (cut at ${REPORT_LIMIT.toLocaleString("en-US")} characters)` : ""}:\n${output.report}`
            );
          }
          return {
            content: Arr.join(lines, "\n"),
            metadata: { sessionID: output.sessionID, state: output.state },
            output,
          };
        },
      })
    );

  // The prompt hook runs before skill resolution, so it only sees skill IDs.
  // The text comes from the skill list, from the session's own directory.
  const pin = Effect.fn("Mippmap.pin")(function* (
    sessionID: Called["sessionID"],
    ids: ReadonlyArray<string>
  ) {
    const directory = yield* ctx.session.get({ sessionID }).pipe(
      Effect.map((session) =>
        Option.fromNullishOr(session.location?.directory)
      ),
      Effect.orElseSucceed(Option.none)
    );
    const listed = yield* ctx.skill.list(
      Option.match(directory, {
        onNone: () => ({}),
        onSome: (found) => ({ location: { directory: found } }),
      })
    );
    yield* Effect.forEach(
      Arr.dedupe(ids),
      (id) =>
        Option.match(
          Arr.findFirst(listed.data, (item) => item.id === id),
          {
            onNone: () =>
              Effect.logWarning(`mippmap: skill ${id} not found, not pinned`),
            onSome: (skill) => {
              const value = pinnedText(id, skill.content);
              const bytes = Buffer.byteLength(value);
              return bytes > PIN_LIMIT_BYTES
                ? Effect.logWarning(
                    `mippmap: skill ${id} is ${bytes} bytes, over the ${PIN_LIMIT_BYTES} byte limit, not pinned`
                  )
                : ctx.session.instructions.entry
                    .put({ key: `skill-${id}`, sessionID, value })
                    .pipe(
                      Effect.catchCause((cause) =>
                        Effect.logWarning(
                          `mippmap: pinning skill ${id} failed`,
                          cause
                        )
                      )
                    );
            },
          }
        ),
      { concurrency: 1 }
    );
  });

  yield* ctx.session.hook("prompt", (event) =>
    Effect.suspend(() => {
      const ids = Arr.map(event.prompt.skills ?? [], (skill) => skill.id);
      return Arr.isReadonlyArrayNonEmpty(ids)
        ? pin(event.sessionID, ids)
        : Effect.void;
    }).pipe(
      Effect.catchCause((cause) =>
        Effect.logWarning("mippmap: pinning attached skills failed", cause)
      )
    )
  );

  yield* ctx.tool.transform((editor) => {
    editor.namespace({
      description: "Spawns subagents in a folder of your choice",
      name: "mippmap",
    });
    editor.add({
      description,
      execute: spawn,
      input: Input,
      name: "spawn",
      options: { codemode: false, namespace: "mippmap" },
      output: Output,
    });
    editor.add({
      description: statusDescription,
      execute: status,
      input: StatusInput,
      name: "status",
      options: { codemode: false, namespace: "mippmap" },
      output: StatusOutput,
    });
  });
});

export default {
  effect: make,
  id: "mippmap",
} satisfies Plugin.Plugin;

export const internal = { make };
