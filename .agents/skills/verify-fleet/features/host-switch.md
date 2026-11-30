# Host switch

Host switch applies a change to the current host with `nrs` and proves that the running system, its systemd units and its Home Manager profile match the change.

## Sub-features

- `switch-build` builds the current host's toplevel from the checkout.
- `switch-preview` records the closure diff and the unit actions before switching.
- `switch-apply` switches the live host with `nrs`.
- `switch-readback` proves the running system equals the build and the changed thing is live.

## How to get to it (user POV)

- Run `nrs` on the host after editing a file under `hosts/<host>/` or `modules/`.
- Run `nrs --push` to switch and publish the closure to the Attic cache.

## Driving it with vf

Preconditions:

- `vf doctor` passes and the change is in `~/conf.nix`.

- **Build.** Run `vf build "$(hostname)"`. `build-<host>.log` ends without an error and the output prints `built: /nix/store/...-nixos-system-<host>-...`.
- **Preview.** Run `vf preview`. `diff-closures.txt` lists the package version changes you expect and no unexpected ones. `dry-activate.txt` lists the units that would start, stop, restart or reload. An identical system prints `new system equals the running system`.
- **Switch.** Run `nrs`. It exits 0. Skip this step and report it when `dry-activate.txt` names `opencode.service` and the user has not agreed.
- **Health.** Run `vf health <units from dry-activate.txt>`. `health.txt` shows `current system` equal to `expected`, `Result=success` for Home Manager, and no failed units beyond the doctor baseline.
- **Readback.** Read the changed thing from the live system and save it, for example `systemctl cat <unit> | tee "$VF_RUN/unit.txt"`, `readlink -f ~/.config/<app>/<file> | tee "$VF_RUN/file.txt"`, or `command -v <pkg> | tee "$VF_RUN/path.txt"`. The output contains the new value.
- **Cleanup.** Run `vf cleanup`. The logs stay in `$VF_RUN`.

## Gotchas

- `nrs` ignores the checkout you are in and builds `~/conf.nix`. Building a worktree with `vf build` and then running `nrs` switches to a different system.
- Home Manager runs as `home-manager-<user>.service` during the switch. A failure there leaves the system switched and the profile stale; check its `Result` in `health.txt`.
- When the agent runs in `opencode.service`, a restart of that unit kills the shell running `nrs`. Run `vf health` in a new command once the service is back.
- Repo-relative Home Manager files are out-of-store symlinks and change without a switch. A switch only proves the symlink, not the file content.
