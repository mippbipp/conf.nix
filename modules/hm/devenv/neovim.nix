{
  pkgs,
  config,
  lib,
  ...
}:
let
  desktopFile = "nvim.desktop";
  mimeTypes = [
    "text/plain"
    "text/markdown"
    "text/x-log"
    "text/csv"
    "text/x-patch"
    "text/x-nix"
    "text/x-lua"
    "text/x-python"
    "text/x-shellscript"
    "application/x-shellscript"
    "text/javascript"
    "text/css"
    "text/rust"
    "text/x-go"
    "text/x-csrc"
    "text/x-chdr"
    "text/x-c++src"
    "text/x-c++hdr"
    "application/json"
    "application/yaml"
    "application/toml"
  ];
in
{
  home = {
    packages = with pkgs; [
      clang
      tree-sitter

      lua51Packages.lua
      lua51Packages.luarocks

      statix
      oxfmt
    ];

    sessionVariables = {
      EDITOR = "nvim";
      MANPAGER = "nvim +Man!";
    };
  };

  programs = {
    neovim = {
      enable = true;
      defaultEditor = true;
      viAlias = true;
      vimAlias = true;
      vimdiffAlias = true;
      extraPackages = with pkgs; [
        lua-language-server
        python312Packages.pylatexenc
        lua51Packages.jsregexp
        nil
        qt6.qtdeclarative
        clang-tools # clangd (mason has no aarch64 build; see lsp.lua)

        imagemagick
        ghostscript
        tectonic
        mermaid-cli
      ];
      withRuby = false;
      withPython3 = false;
    };
  };

  xdg = {
    mimeApps = {
      defaultApplications = lib.genAttrs mimeTypes (_: desktopFile);
      associations.added = lib.genAttrs mimeTypes (_: desktopFile);
    };
    configFile."nvim/init.lua".enable = pkgs.lib.mkForce false;
    configFile."nvim".source =
      config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/conf.nix/modules/hm/devenv/nvim";
  };
}
