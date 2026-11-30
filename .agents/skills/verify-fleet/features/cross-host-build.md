# Cross-host build

Cross-host build proves that a change to a shared module, a Role flag or Globals still evaluates and builds for every host it reaches, not only the host you are on.

## Sub-features

- `cross-native` builds every touched host whose arch matches this machine.
- `cross-eval` evaluates touched hosts of another arch.
- `cross-gate` confirms the Build gate built every host on the pull request.

## How to get to it (user POV)

- Edit a file under `modules/`, `modules/globals.nix` or `flake.nix`.
- Open a pull request; the Build gate's `build x86_64-linux` and `build aarch64-linux` jobs build every host.

## Driving it with vf

Preconditions:

- `vf doctor` passes.
- You know which hosts import the changed file. Shared modules under `modules/fleet/` reach every host.

- **List hosts.** Run `nix eval --json .#nixosConfigurations --apply 'c: builtins.mapAttrs (h: v: v.config.nixpkgs.hostPlatform.system) c' | tee "$VF_RUN/hosts.json"`. It prints each host with its system.
- **Build or evaluate each.** Run `vf build <host>` for each touched host. A same-arch host prints `built: ...`; another-arch host prints `evaluating only` and a `.drv` path in `eval-<host>.log`.
- **Gate.** After pushing, run `gh pr checks <pr> | tee "$VF_RUN/gate.txt"`. Both `build <system>` jobs pass.
- **Cleanup.** Run `vf cleanup`.

## Gotchas

- Evaluation succeeding on another arch does not prove it builds. Report those hosts as evaluated, not built, until the Build gate is green.
- A full build of a desktop host such as gram can fetch gigabytes; check `nix build --dry-run` first when disk or time is short.
- A typo'd Role flag fails evaluation in `modules/globals.nix` for every host at once. The error names the option.
