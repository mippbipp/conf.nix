{
  pkgs,
  lib,
  host,
  globals,
  ...
}:
let
  isWorkPc = globals.hosts.${host}.isWorkPc;
  inherit (globals) nextdns;
in
{
  services.tailscale = lib.mkIf isWorkPc {
    extraUpFlags = [ "--accept-dns=false" ];
    extraSetFlags = [ "--accept-dns=false" ];
  };

  systemd.services.tailscale-magicdns-split = lib.mkIf isWorkPc {
    description = "Route MagicDNS domains to Tailscale MagicDNS (Quad100)";
    after = [
      "tailscaled.service"
      "tailscaled-set.service"
      "systemd-resolved.service"
    ];
    wants = [ "tailscaled.service" ];
    wantedBy = [ "tailscaled.service" ];
    partOf = [ "tailscaled.service" ];
    # tailscaled.service being active does not mean configured: its startup
    # DNS reconfig (accept-dns=false enforces empty state) runs during
    # Starting, after the service is already active, and wipes routes applied
    # any earlier. So require BackendState=Running, fail fast otherwise, and
    # retry in the background (no rate limit) rather than dying on systemd's
    # default start burst limit. Nothing orders on this unit, so retries never
    # stall the boot transaction.
    unitConfig = {
      StartLimitIntervalSec = 0;
    };
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
      Restart = "on-failure";
      RestartSec = 2;
      ExecStart = pkgs.writeShellScript "tailscale-dns-split" ''
        status=$(${pkgs.tailscale}/bin/tailscale status --json 2>/dev/null)
        state=$(echo "$status" | ${pkgs.jq}/bin/jq -r '.BackendState // empty')
        suffix=$(echo "$status" | ${pkgs.jq}/bin/jq -r '.MagicDNSSuffix // empty')
        [ "$state" = "Running" ] || exit 1
        [ -n "$suffix" ] && [ "$suffix" != "." ] || exit 1

        ${pkgs.systemd}/bin/resolvectl dns tailscale0 100.100.100.100
        ${pkgs.systemd}/bin/resolvectl domain tailscale0 "~ts.net" "$suffix"
        ${pkgs.systemd}/bin/resolvectl default-route tailscale0 false
      '';
    };
  };
  services.resolved = lib.mkIf (!isWorkPc) {
    enable = true;
    settings = {
      Resolve = {
        Domains = [
          "~."
        ];
        DNS = nextdns.DNS host;
        DNSOverTLS = "yes";
      };
    };
  };
}
