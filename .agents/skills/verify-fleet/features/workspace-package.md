# Workspace package

A Workspace package is a TypeScript program in the Bun workspace, kept beside the Nix module that runs it: `hosts/gram/x-blocklist`, `hosts/pewter/flake-updater`, `modules/llm/opencode/kiro` and `modules/llm/opencode/mippmap`. Each `package.nix` runs typecheck, tests, oxfmt and oxlint in its `checkPhase`, so the host build fails when they fail.

## Sub-features

- `pkg-ox` runs lint, format and typecheck across the workspace.
- `pkg-test` runs one package's tests.
- `pkg-nix` builds the package through the host that installs it.
- `pkg-live` proves the deployed program runs.

## How to get to it (user POV)

- Edit `src/` or `test/` in a package directory.
- Change `bun.lock`, which also needs a regenerated `bun.nix`.

## Driving it with vf

Preconditions:

- `vf doctor` passes and `bun install` has run.

- **Static checks.** Run `bun run ox 2>&1 | tee "$VF_RUN/ox.txt"`. It exits 0.
- **Tests.** Run `bun run --cwd <package dir> test 2>&1 | tee "$VF_RUN/test.txt"`. Vitest reports every test passed.
- **Nix build.** Run `vf build <host>` for the host that installs it: gram for x-blocklist, pewter for flake-updater, every host with the opencode module for kiro and mippmap. The package's `checkPhase` runs inside that build.
- **Live run, flake-updater.** On pewter, run `flake-updater --dry-run --repo-dir /tmp/flake-updater-dry 2>&1 | tee "$VF_RUN/updater-dry.txt"`. It prints the PR body it would write and pushes nothing. See `docs/adr/0009-flake-update-pipeline.md` before adding `--agent`.
- **Live run, kiro.** After the switch, start a new OpenCode session and confirm a `kiro/` model answers.
- **Cleanup.** Run `vf cleanup`.

## Gotchas

- `bun.lock` and `bun.nix` must change in the same commit. The Nix build fails with a missing dependency when `bun.nix` is stale.
- x-blocklist drives the user's real X account through Helium. Do not run it as a test; prove it with its tests and the gram build.
- The Nix sandbox has no network, so a test that passes locally but fetches at runtime fails in `checkPhase`.
