_: {
  _module.args.terminal = "ghostty";
  home.stateVersion = "23.11";
  xdg.mimeApps.enable = true;

  imports = [
    ../../modules/theme/hm.nix
    ../../modules/llm/hm.nix
    ../../modules/de/hm.nix
    ../../modules/de/hyprland/hm.nix
    ../../modules/de/apps/dux-files/hm.nix
    ../../modules/de/apps/hm/ghostty.nix
    ../../modules/de/apps/hm/winapps
    ../../modules/de/apps/hm/helium.nix
    ../../modules/de/apps/hm/mpv.nix
    ../../modules/de/apps/hm/discord.nix
    ../../modules/de/apps/hm/hex.nix
    ./x-blocklist
  ];
}
