{ config, ... }: {
  imports = [
    ./apps/hm/vicinae.nix
  ];

  home.file."Pictures/Wallpapers".source =
    config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/conf.nix/modules/de/wallpapers";
}
