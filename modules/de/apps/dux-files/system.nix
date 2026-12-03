_: {
  programs.dux-files = {
    enable = true;
    systemd.enable = true;
    portal.enable = true;
  };

  # Replaces Hyprland's shipped hyprland-portals.conf, so its default is repeated here.
  xdg.portal.config.hyprland = {
    default = [
      "hyprland"
      "gtk"
    ];
    "org.freedesktop.impl.portal.FileChooser" = [
      "dfiles"
      "gtk"
    ];
  };

  services = {
    gvfs.enable = true; # Network shares, phones, trash on removable drives
    udisks2.enable = true; # Devices sidebar
  };
}
