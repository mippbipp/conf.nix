{
  inputs,
  lib,
  pkgs,
  ...
}:
let
  desktopFile = "helium.desktop";
  mimeTypes = [
    "text/html"
    "text/xml"
    "application/xhtml+xml"
    "x-scheme-handler/http"
    "x-scheme-handler/https"
    "x-scheme-handler/about"
    "x-scheme-handler/unknown"
  ];
in
{
  # Policies and force-installed extensions come from programs.chromium in
  # ../system/chromium.nix, since Helium reads /etc/chromium/policies.
  home.packages = [ inputs.helium.packages.${pkgs.stdenv.hostPlatform.system}.default ];

  xdg.mimeApps = {
    defaultApplications = lib.genAttrs mimeTypes (_: desktopFile);
    associations.added = lib.genAttrs mimeTypes (_: desktopFile);
  };
}
