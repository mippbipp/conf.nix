{
  inputs,
  lib,
  pkgs,
  ...
}:
let
  helium = inputs.helium.packages.${pkgs.stdenv.hostPlatform.system}.default;
  # The flake's wrapper already passes --enable-features; Chromium keeps the
  # last one, so both are repeated.
  heliumWithWebgpu = pkgs.symlinkJoin {
    name = "${helium.name}-webgpu";
    paths = [ helium ];
    nativeBuildInputs = [ pkgs.makeWrapper ];
    postBuild = ''
      wrapProgram $out/bin/helium \
        --prefix LD_LIBRARY_PATH : ${lib.makeLibraryPath [ pkgs.vulkan-loader ]} \
        --add-flags --enable-features=ForceEnableWebGpuInterop,WaylandWindowDecorations
    '';
  };
  desktopFile = "helium.desktop";
  mimeTypes = [
    "text/html"
    "text/xml"
    "application/xhtml+xml"
    "application/pdf"
    "x-scheme-handler/http"
    "x-scheme-handler/https"
    "x-scheme-handler/about"
    "x-scheme-handler/unknown"
  ];
in
{
  home.packages = [ heliumWithWebgpu ];

  xdg.mimeApps = {
    defaultApplications = lib.genAttrs mimeTypes (_: desktopFile);
    associations.added = lib.genAttrs mimeTypes (_: desktopFile);
  };
}
