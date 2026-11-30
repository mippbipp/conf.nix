# Tailnet expose

Tailnet expose makes a loopback-only listener reachable over the tailnet through Tailscale Serve, declared with the `tailnetExpose.<name>` option in `modules/system/config/tailscale/serve.nix`.

## Sub-features

- `expose-backend` proves the backend listens on loopback.
- `expose-serve` proves Tailscale Serve maps the HTTPS port to the backend.
- `expose-reach` proves a request over the tailnet name reaches the backend.

## How to get to it (user POV)

- Add or change a `tailnetExpose.<name> = { httpsPort = ...; backend = ...; }` entry in a host or module.
- Open `https://<host>.wampus-gamut.ts.net:<httpsPort>` from another tailnet device.

## Driving it with vf

Preconditions:

- The host switch recipe has passed for the change.

- **Backend.** Run `ss -ltnp | grep <backend port> | tee "$VF_RUN/listen.txt"`. The port is bound to `127.0.0.1`, not `0.0.0.0`.
- **Serve mapping.** Run `tailscale serve status | tee "$VF_RUN/serve.txt"`. It shows `https://<host>.wampus-gamut.ts.net:<httpsPort>` proxying to the backend URL.
- **Reach.** Run `curl -sS -o /dev/null -w '%{http_code}\n' "https://$(hostname).wampus-gamut.ts.net:<httpsPort>/" | tee "$VF_RUN/reach.txt"`. It prints a status code from the backend, not a connection error.
- **Cleanup.** Run `vf cleanup`.

## Gotchas

- A request from the same host proves the Serve mapping but not tailnet ACLs. Proving access from another device needs that device; ask the user.
- The serve unit depends on the backend unit named in `dependsOn`. When the backend restarts, check `serve.txt` again.
