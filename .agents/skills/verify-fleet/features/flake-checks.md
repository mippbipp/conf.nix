# Flake checks

Flake checks are the fleet-wide invariants in `checks.nix`, such as Role flag wiring, host record correspondence and DNS profile sync. The Build gate's `checks <system>` jobs build them on every pull request.

## Sub-features

- `checks-all` builds every check for this machine's system.
- `checks-one` builds a named check after a targeted change.

## How to get to it (user POV)

- Run `nix build .#checks.<system>.<name>`.
- Open a pull request; the `checks x86_64-linux` and `checks aarch64-linux` jobs run them.

## Driving it with vf

Preconditions:

- `vf doctor` passes.

- **List.** Run `nix eval --json ".#checks.$(nix eval --impure --raw --expr builtins.currentSystem)" --apply builtins.attrNames`. It prints the check names.
- **Run all.** Run `vf checks`. Each check prints `pass <name>`; a failure prints `FAIL <name>` and the log path in `$VF_RUN`.
- **Run one.** Run `vf checks <name>` to repeat a single check after a fix.
- **Cleanup.** Run `vf cleanup`.

## Gotchas

- Many checks fail at evaluation with `throw`, so the reason is in the log's error message, not in a build step.
- The checks evaluate every host's configuration, so a broken host makes unrelated checks fail. Fix the host build first.
- `dns-profile-sync` reads `terraform/tailscale/main.tf`. A NextDNS profile change needs both files.
