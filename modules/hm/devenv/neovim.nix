{
  pkgs,
  config,
  ...
}:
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

  xdg.configFile."nvim/init.lua".enable = pkgs.lib.mkForce false;
  xdg.configFile."nvim".source =
    config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/conf.nix/modules/hm/devenv/nvim";
}
