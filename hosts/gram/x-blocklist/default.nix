{
  pkgs,
  lib,
  config,
  inputs,
  ...
}:
let
  stateDir = "${config.xdg.stateHome}/x-blocklist";
  # The Effect program in src/. It drives Helium through the browse CLI.
  package = pkgs.callPackage ./package.nix {
    bun2nix = inputs.bun2nix.packages.${pkgs.stdenv.hostPlatform.system}.default;
  };
  helium = inputs.helium.packages.${pkgs.stdenv.hostPlatform.system}.default;
  run = pkgs.writeShellApplication {
    name = "x-blocklist-run";
    runtimeInputs = [
      package
      pkgs.opencode-browse
      pkgs.coreutils
      pkgs.jq
      pkgs.procps
      helium
    ];
    text = ''
      mkdir -p ${lib.escapeShellArg stateDir}

      helium_connected() {
        browse status --json | jq -e '[.extension.browsers[]? | select(.connected)] | length > 0' >/dev/null 2>&1
      }

      # Start Helium if it isn't running, and quit it afterwards. A Helium
      # you already had open is left alone. The browse extension in it
      # connects to the relay by itself.
      helium_pid=""
      # The wrapper execs the binary under opt/helium.
      if ! pgrep -u "$UID" -f '/opt/helium/helium( |$)' >/dev/null; then
        ${lib.getExe helium} --new-window about:blank >/dev/null 2>&1 &
        helium_pid=$!
        trap 'kill "$helium_pid" 2>/dev/null; wait "$helium_pid" 2>/dev/null || true' EXIT
      fi

      for _ in $(seq 30); do
        helium_connected && break
        sleep 3
      done

      out=$(x-blocklist)
      jq -c '.actions[] + {at: (now | todate)}' <<<"$out" >>${lib.escapeShellArg "${stateDir}/actions.jsonl"}
      jq 'del(.actions)' <<<"$out"
      jq -e '.stoppedAt == null' <<<"$out" >/dev/null
    '';
  };
in
{
  # Keeps the X account's blocked list equal to Clankwall's AI-flagged
  # accounts, through the logged-in Helium on this host, which browse drives
  # through its extension. When Helium isn't running it opens a Helium
  # window for the run. That needs the graphical session, so a run before
  # login fails and retries hourly.
  systemd.user.services.x-blocklist = {
    Unit = {
      Description = "Sync X blocks to Clankwall's AI-flagged accounts";
      StartLimitIntervalSec = "1d";
      StartLimitBurst = 12;
    };
    Service = {
      Type = "oneshot";
      ExecStart = lib.getExe run;
      Restart = "on-failure";
      RestartSec = "1h";
    };
  };

  systemd.user.timers.x-blocklist = {
    Unit.Description = "Daily Clankwall block sync";
    Timer = {
      OnCalendar = "*-*-* 18:00:00";
      RandomizedDelaySec = "30m";
      # Run on the next wake or login if the laptop was off or asleep.
      Persistent = true;
    };
    Install.WantedBy = [ "timers.target" ];
  };
}
