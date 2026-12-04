# https://github.com/luisnquin/nixos-config/blob/main/home/modules/programs/browser/zen.nix
{
  config,
  inputs,
  lib,
  pkgs,
  ...
}:
let
  cfg = config.programs.zen-browser;
  unwrapped = inputs.zen-browser.packages.${pkgs.stdenv.hostPlatform.system}.beta-unwrapped;
in
{
  imports = [
    # Zen's stable releases are its "beta" channel (1.25b is "Release
    # build"); the flake has no other non-twilight variant.
    inputs.zen-browser.homeModules.beta
  ];
  programs.zen-browser = {
    enable = true;
    policies = import ./policies-config.nix;
    setAsDefaultBrowser = true;

    # Every launch listens for WebDriver BiDi on a random loopback port, so
    # the browse relay attaches whenever Zen runs. Any local process can
    # drive it there, and pages see navigator.webdriver = true.
    # The module only applies policies to its own unwrapped package, so
    # this one passes them itself.
    unwrappedPackage =
      (unwrapped.override { inherit (cfg) policies enablePrivateDesktopEntry; }).overrideAttrs
        (old: {
          preFixup = (old.preFixup or "") + ''
            gappsWrapperArgs+=(--add-flags "--remote-debugging-port 0")
          '';
          # Without this the remote agent applies its test prefs: no Safe
          # Browsing, password autofill or extension updates, and test-only
          # prefs pages can detect. Gecko reads defaults/pref next to the binary.
          postInstall = (old.postInstall or "") + ''
            pref_dir="$out/lib/${old.passthru.libName}/defaults/pref"
            chmod u+w "$pref_dir"
            echo 'pref("remote.prefs.recommended", false);' > "$pref_dir/browse.js"
          '';
        });
  };

  # The flake names the binary zen-beta. browse looks for `zen` on PATH.
  home.packages = [
    (pkgs.runCommand "zen" { } ''
      mkdir -p $out/bin
      ln -s ${lib.getExe cfg.finalPackage} $out/bin/zen
    '')
  ];

  home.sessionVariables = {
    # firefox
    MOZ_ENABLE_WAYLAND = 1;
    MOZ_DISABLE_RDD_SANDBOX = 1;
  };
}
