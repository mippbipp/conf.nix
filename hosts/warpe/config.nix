{
  lib,
  ...
}:
{
  nixpkgs.hostPlatform = lib.mkDefault "x86_64-linux";
  system.stateVersion = "24.05";

  imports = [
    ../../modules/system/config/wsl
    ./users.nix
    ./work.nix
    ../../modules/theme/system.nix
  ];

  # Mirrored networking routes tailnet traffic over the work VPN adapter
  # (eth1, MTU 1300). Tailscale's default 1280 TUN plus 80 bytes of WireGuard
  # overhead exceeds that, so large packets such as the ML-KEM SSH key
  # exchange are dropped and `ssh warpe` hangs. 1300 - 80 = 1220.
  systemd.services.tailscaled.environment.TS_DEBUG_MTU = "1220";
}
