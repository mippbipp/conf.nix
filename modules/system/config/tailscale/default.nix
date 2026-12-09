{
  config,
  pkgs,
  lib,
  host,
  username,
  globals,
  ...
}:
let
  self = globals.hosts.${host};
  inherit (self) isExitNode acceptsTailnetSsh;
  hasExposes = config.tailnetExpose != { };
in
{
  imports = [ ./serve.nix ];

  services.tailscale = lib.mkMerge [
    {
      enable = true;
      disableUpstreamLogging = true;
      useRoutingFeatures = "client";
    }

    # Operator grant, scoped to hosts that actually expose something: lets
    # $username manage `tailscale serve` without sudo via the module's
    # `tailscaled-set` oneshot. Kept here singly: extraSetFlags lists
    # concatenate across modules, so defining it in each feature duplicates
    # --operator and breaks tailscaled-set ("flag provided multiple times").
    (lib.mkIf hasExposes {
      extraSetFlags = [ "--operator=${username}" ];
    })

    (lib.mkIf isExitNode {
      useRoutingFeatures = lib.mkForce "both";
      authKeyFile = "/var/lib/tailscale/authkey";
      extraUpFlags = [
        "--netfilter-mode=nodivert"
        "--advertise-exit-node"
      ];
    })
    (lib.mkIf acceptsTailnetSsh {
      extraUpFlags = [ "--ssh" ];
      extraSetFlags = [ "--ssh" ];
    })
  ];

  networking = {
    nftables.enable = true;
    firewall = {
      enable = true;
      trustedInterfaces = [ config.services.tailscale.interfaceName ];
      allowedUDPPorts = [ config.services.tailscale.port ];
    };
  };

  systemd.services.tailscaled.serviceConfig.Environment = [
    "TS_DEBUG_FIREWALL_MODE=nftables"
  ];

  systemd.network.wait-online.enable = lib.mkForce false;
  boot.initrd.systemd.network.wait-online.enable = lib.mkForce false;

  environment.systemPackages = with pkgs; [
    ethtool
  ];
  services.udev.extraRules = ''
    ACTION=="add", SUBSYSTEM=="net", KERNEL=="en*|wl*", RUN+="${pkgs.ethtool}/bin/ethtool -K $name rx-udp-gro-forwarding on rx-gro-list off"
  '';
}
