# Fleet verification map

This directory is the maintained source for verifying changes to the conf.nix fleet. Read this index, then use the feature file that matches the change as the recipe. All commands run from the repo root, with `vf` meaning `.agents/skills/verify-fleet/scripts/vf`.

## Baseline preconditions

- `VF_RUN` is exported from `vf start`.
- `vf doctor` reports no `FAIL` line. Its failed-unit lists are the baseline for later health checks.
- Every new file is tracked with `git add`.
- For a switch, the change is in `~/conf.nix`, because `nrs` builds only that checkout.

## Driving conventions

- Change the current host only. Ask the user before `nrs <host>` against any other host.
- Run one rebuild at a time per host. `vf doctor` fails when a rebuild is already running.
- Hosts of another arch are evaluated locally and built by the Build gate. pewter is `aarch64-linux`; gram, harpe and warpe are `x86_64-linux`.
- Use the names in `GLOSSARY.md` (Role flag, Globals, Build gate, Tailnet expose, Workspace package) in reports.

## Proof and skip reporting

- Save every log and readback under `$VF_RUN`.
- Pair the action (`diff-closures.txt`, `dry-activate.txt`) with the resulting live state (`health.txt` plus a readback of the changed file, unit or port).
- When a host could only be evaluated, report it as "evaluated, not built" and name the Build gate job that builds it (`build x86_64-linux` or `build aarch64-linux`).
- When a switch was skipped, say so and give the reason. A build alone is not a verified switch.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the change it covers, then four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with vf`, `Gotchas`.

## Features

- [Host switch](./host-switch.md) covers building, previewing, switching and reading back a NixOS or Home Manager change on the current host.
- [Cross-host build](./cross-host-build.md) covers proving a change to a shared module or Globals on every affected host, including hosts of another arch.
- [Flake checks](./flake-checks.md) covers the fleet-wide checks in `checks.nix` that the Build gate runs.
- [Workspace package](./workspace-package.md) covers the TypeScript packages and the Nix packages that build and check them.
- [Tailnet expose](./tailnet-expose.md) covers a loopback service made reachable over the tailnet.
