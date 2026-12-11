{ inputs, pkgs, ... }:
let
  strata = inputs.strata.packages.${pkgs.stdenv.hostPlatform.system}.default;
in
{
  environment.systemPackages = [ strata ];
  services.dbus.packages = [ strata.fileManagerService ];

  xdg.portal = {
    enable = true;
    extraPortals = [ strata.fileChooserPortal ];
    # Replaces Hyprland's shipped hyprland-portals.conf, so its default is repeated here.
    config.hyprland = {
      default = [
        "hyprland"
        "gtk"
      ];
      "org.freedesktop.impl.portal.FileChooser" = [
        "strata"
        "gtk"
      ];
    };
  };

  services = {
    gvfs.enable = true;
    udisks2.enable = true;
  };
}
