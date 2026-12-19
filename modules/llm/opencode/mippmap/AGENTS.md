# mippmap OpenCode plugin

This directory is an Effect plugin and a package of the root Bun workspace
(see ADR 0022). Before writing Effect code here, read
`node_modules/effect/AGENTS.md` at the repo root completely and follow its
links when needed.

It adds two tools. `mippmap_spawn({ directory, prompt, description, agent?, model? })`
replaces three calls (spawn a subagent, `session.move`, send the real
prompt) with one: it creates a child session of the caller, moves it to
`directory`, prompts it and returns the child's session ID at once.
`mippmap_status({ sessionID })` reports whether a child of the caller is running or idle (from `time.busy` and `time.idle`, because the plugin context has no `session.active`) and, when idle, returns its last assistant message cut at 4,000 characters, so an agent can check before it says a child is still running.

## How it works

- `session.create` with `parentID` always starts the child in the parent's
  directory and ignores `location`, so the plugin moves the idle child before
  its first prompt. A failed move removes the child.
- The plugin sends no completion notice. OpenCode's core reports every child
  session that has a `parentID` to its parent as a
  `<background-result kind="subagent">` message each time it goes idle, with
  the same metadata as the built-in `subagent` tool. Follow-ups use the
  built-in `subagent` tool with the returned `sessionID`.
- The prompt starts with "You are a subagent spawned by another session.", as
  the built-in tool's does.

## Pinned skills

A `prompt` session hook pins every skill the user attaches in a prompt as the
session instruction entry `skill-<id>`, so the text survives compaction, which
drops it from the user message. The hook sees only skill IDs, so it reads the
text from `ctx.skill.list()`, strips the frontmatter and wraps it in
`<skill_content>`. A second attach replaces the entry. A skill over 32 KiB is
skipped with a warning, and a failed put is logged without failing the prompt.
Skills the agent loads with the `skill` tool are not pinned.

## Layout

`src/index.ts` is what OpenCode loads. `package.nix` runs the checks and
outputs `src/`, which `modules/llm/opencode/app.nix` installs at
`~/.config/opencode/plugins/mippmap`. `test/plugin.test.ts` tests it through
the `internal` export with a fake host. At runtime OpenCode supplies `effect`
and `@opencode/plugin`; `src/` may import only those, `node:*` and its own
files (an override in the root `oxlint.config.ts` enforces it).

Run `bun run test` and `bun run typecheck` here, and `bun run ox` at the root.
