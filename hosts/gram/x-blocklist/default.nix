{
  pkgs,
  lib,
  config,
  inputs,
  ...
}:
let
  stateDir = "${config.xdg.stateHome}/x-blocklist";
  # The Effect program in src/. It drives Zen through the browse CLI.
  package = pkgs.callPackage ./package.nix {
    bun2nix = inputs.bun2nix.packages.${pkgs.stdenv.hostPlatform.system}.default;
  };
  zen = config.programs.zen-browser.finalPackage;
  run = pkgs.writeShellApplication {
    name = "x-blocklist-run";
    runtimeInputs = [
      package
      pkgs.opencode-browse
      pkgs.coreutils
      pkgs.jq
      pkgs.procps
      zen
    ];
    text = ''
      mkdir -p ${lib.escapeShellArg stateDir}

      zen_connected() {
        browse status --json | jq -e '[.browsers[]? | select(.name == "Zen" and .connected)] | length > 0' >/dev/null 2>&1
      }

      # Start Zen if it isn't running, and quit it afterwards. A Zen you
      # already had open is left alone. Its launcher always listens for
      # WebDriver BiDi, and the relay attaches the profile `browse firefox`
      # recorded.
      zen_pid=""
      # Zen's processes keep the unwrapped binary as argv[0].
      if ! pgrep -u "$UID" -f '/lib/zen-bin-[^/ ]*/zen( |$)' >/dev/null; then
        ${lib.getExe zen} --new-window about:blank >/dev/null 2>&1 &
        zen_pid=$!
        trap 'kill "$zen_pid" 2>/dev/null; wait "$zen_pid" 2>/dev/null || true' EXIT
      fi

      for _ in $(seq 30); do
        zen_connected && break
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
  # accounts, through the logged-in Zen on this host, which browse drives
  # over WebDriver BiDi. When Zen isn't running it opens a Zen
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
