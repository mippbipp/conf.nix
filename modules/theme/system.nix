{ pkgs, ... }:
{
  stylix = {
    enable = true;
    autoEnable = false;
    overlays.enable = true;
    targets = {
      console.enable = true;
      font-packages = {
        enable = true;
        fonts.enable = true;
      };
      fontconfig = {
        enable = true;
        fonts.enable = true;
      };
      gtksourceview.enable = true;
      nixos-icons.enable = true;
    };
    base16Scheme = ./mipp.yaml;
    polarity = "dark";
    cursor = {
      name = "Bibata-Original-Classic";
      package = pkgs.bibata-cursors;
      size = 16;
    };
    fonts = {
      monospace = {
        package = pkgs.nerd-fonts.jetbrains-mono;
        name = "JetBrainsMono Nerd Font";
      };
      sansSerif = {
        package = pkgs.montserrat;
        name = "Montserrat";
      };
      serif = {
        package = pkgs.noto-fonts;
        name = "Noto Serif";
      };
      sizes = {
        applications = 12;
        desktop = 12;
        popups = 12;
      };
    };
  };

  fonts = {
    packages = with pkgs; [
      noto-fonts-color-emoji
    ];
  };
}
