{
  lib,
  ...
}:
{
  nixpkgs.hostPlatform = lib.mkDefault "x86_64-linux";
  system.stateVersion = "24.05";

  imports = [
    ./users.nix
    ../../modules/system/config/wsl
    ../../modules/theme/system.nix
  ];
}
