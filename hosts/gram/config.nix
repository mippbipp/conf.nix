{
  options,
  pkgs,
  ...
}:
{
  imports = [
    ./hardware.nix
    ./boot.nix
    ./users.nix
    ../../modules/system/hardware/tools.nix
    ../../modules/system/hardware/nvidia-drivers.nix
    ../../modules/system/config/virtualization.nix
    ../../modules/theme/system.nix
    ../../modules/system/config/secret.nix
    ../../modules/system/config/syncthing.nix
    ../../modules/system/config/printing.nix
    ../../modules/de/apps/system/obs.nix
    ../../modules/de/apps/system/gaming.nix
    ../../modules/de/apps/system/chromium.nix
    ../../modules/llm/opencode/browse-relay.nix
    ../../modules/de/system
    ../../modules/de/hyprland/system.nix
    ../../modules/de/apps/dux-files/system.nix
    ../../modules/llm/t3code/server.nix
  ];

  drivers.nvidia.enable = true;

  networking = {
    timeServers = options.networking.timeServers.default ++ [ "pool.ntp.org" ];
    firewall = {
      enable = true;
      allowedTCPPorts = [
        25565
      ];
      allowedUDPPorts = [
        25565
      ];
    };
  };

  programs = {
    nix-ld = {
      libraries = with pkgs; [
        libplist
        libimobiledevice
      ];
    };
  };

  environment = {
    shells = [
      pkgs.zsh
    ];
    systemPackages = with pkgs; [
      lz4
      appimage-run
      playerctl
      imv
    ];
  };

  services = {
    fstrim.enable = true;
  };

  systemd.tpm2 = {
    enable = false;
  };

  system.stateVersion = "23.11";
}
