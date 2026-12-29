{
  ...
}:
{
  imports = [
    ../system/config/common.nix
    ../system/config/dns.nix
    ../system/config/nix.nix
    ../system/config/programs.nix
    ../system/config/tailscale

    ../system/config/sops.nix
    ../ssh/system.nix
  ];
}
