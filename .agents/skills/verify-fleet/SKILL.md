---
name: verify-fleet
description: Prove a change to this NixOS/home-manager flake builds and works on a real host. Use before calling a Nix, host, module or workspace-package change done, before running nrs, or when a switch left a host broken.
---

# Verify the fleet

The thing a user touches here is a host: the system that `nrs` (see `GLOSSARY.md`) switches to, and the Home Manager profile and services it activates. Proving a change means building the host toplevel, previewing what the switch would do, switching, and reading the live system back.

`scripts/vf` wraps every step. Call it by path from the repo root:

```bash
.agents/skills/verify-fleet/scripts/vf help
```

## Launch

1. `export VF_RUN="$(.agents/skills/verify-fleet/scripts/vf start)"`. Every later `vf` call writes its logs under this directory, `.scratch/verify-fleet/<timestamp>/`, which git ignores.
2. Run `git add` on every new file. Nix only sees tracked files, so an untracked module evaluates as missing.

There is nothing to keep running. Each `vf` call is a one-shot build or read.

## Doctor

`vf doctor` is read-only. Run it first, and again whenever a result looks wrong. Every `FAIL` line must be fixed before going further. It reports:

- the host name and system, and whether the checkout is `~/conf.nix`
- untracked files that Nix cannot see
- whether a rebuild or switch is already running (never start a second one)
- passwordless `sudo`
- failed system and user units before the change, as a baseline
- which systemd unit the agent itself runs in

## Drive

Pick the recipe in [`features/`](features/README.md) that matches the change. Every recipe starts from `vf doctor` passing.

The usual order for a change to the current host:

1. `vf build <host>` for each host the change touches. A host of another arch is evaluated only; the Build gate builds it.
2. `vf checks` when the change touches `modules/globals.nix`, `checks.nix`, Role flags, the Build gate workflow, DNS or the Attic cache.
3. `vf preview` to see the closure diff and the units the switch would start, stop, restart or reload.
4. `nrs` to switch the current host. `sudo` is passwordless on every host, so run it yourself. `nrs` always builds `~/conf.nix#<this host>`, so a change in another worktree must land in `~/conf.nix` first.
5. `vf health <unit...>`, naming every unit the change or the preview touched.

Ask the user before running `nrs <host>` against any host other than the current one.

## Evidence

A proof needs all of these, saved in `$VF_RUN`:

- the build log or eval log for each touched host (`build-<host>.log`, `eval-<host>.log`)
- `diff-closures.txt` and `dry-activate.txt` from `vf preview`, which record the action before the switch
- `health.txt` from `vf health` after the switch, showing `/run/current-system` equal to the built toplevel and no new failed units compared with the doctor baseline
- the side effect itself, read from the live system: the rendered config file under `/etc` or `~`, the listening port, the unit's `ExecStart`, or the package on `PATH`. Save it with `tee "$VF_RUN/<name>.txt"`.

A green build proves evaluation and compilation only. Behaviour is proven when the live system shows the change. `dry-activate.txt` is a prediction of unit changes. Home Manager activation only runs during the real switch, through `home-manager-<user>.service`.

## Cleanup

`vf cleanup` deletes the `result-*` and `check-*` links in `$VF_RUN`, which are GC roots, and keeps every log. Run it at the end of every run, including failed ones.

To undo a bad switch on the current host, run `sudo nixos-rebuild switch --rollback`. Ask the user first, since it changes the live system.

## Gotchas

- On pewter the agent usually runs inside `opencode.service` (`vf doctor` shows this). A switch that restarts `opencode.service` kills the agent's own shell mid-command; the unit has `Restart=always` and comes back. When `dry-activate.txt` lists `opencode.service`, tell the user before switching, and run `vf health` in a new command afterwards.
- `warning: Git tree ... is dirty` is normal and harmless.
- Repo-relative Home Manager files (nvim, hyprland) are out-of-store symlinks into `~/conf.nix`. Editing them changes the live host without a switch, and building another checkout does not prove them.
