# https://github.com/luisnquin/nixos-config/blob/main/home/modules/programs/browser/zen.nix
{
  config,
  inputs,
  lib,
  pkgs,
  ...
}:
{
  imports = [
    inputs.zen-browser.homeModules.beta
  ];
  programs.zen-browser = {
    enable = true;
    policies = import ./policies-config.nix;
    setAsDefaultBrowser = true;
  };

  # The flake names the binary zen-beta. browse looks for `zen` on PATH.
  home.packages = [
    (pkgs.runCommand "zen" { } ''
      mkdir -p $out/bin
      ln -s ${lib.getExe config.programs.zen-browser.finalPackage} $out/bin/zen
    '')
  ];

  home.sessionVariables = {
    # firefox
    MOZ_ENABLE_WAYLAND = 1;
    MOZ_DISABLE_RDD_SANDBOX = 1;
  };
}
