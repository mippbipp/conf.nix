{
  inputs,
  lib,
  pkgs,
  ...
}:
let
  helium = inputs.helium.packages.${pkgs.stdenv.hostPlatform.system}.default;
  # WebGPU on Linux runs on Dawn's Vulkan backend. ForceEnableWebGpuInterop runs it
  # there and shares frames with the OpenGL compositor; Chromium's blocklist turns
  # that interop off on this driver otherwise. Don't enable the Vulkan feature: it
  # moves compositing to Vulkan, which can't present on Wayland (black window).
  # Helium's bundled libvulkan fails inside the GPU sandbox, so nixpkgs' loader is
  # preloaded. The ICD it needs is in /etc/vulkan
  # (../../../system/hardware/nvidia-drivers.nix). The flake's wrapper already
  # passes --enable-features; Chromium keeps the last one, so both are repeated.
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
  # Policies and force-installed extensions come from programs.chromium in
  # ../system/chromium.nix, since Helium reads /etc/chromium/policies.
  home.packages = [ heliumWithWebgpu ];

  xdg.mimeApps = {
    defaultApplications = lib.genAttrs mimeTypes (_: desktopFile);
    associations.added = lib.genAttrs mimeTypes (_: desktopFile);
  };
}
