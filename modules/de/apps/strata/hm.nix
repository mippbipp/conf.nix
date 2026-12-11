{
  config,
  lib,
  pkgs,
  ...
}:
let
  toml = pkgs.formats.toml { };
  colors = config.lib.stylix.colors.withHashtag;

  # Strata's own Base16 mapping, from docs/themes.md.
  theme = toml.generate "strata-mipp.toml" {
    name = "Mipp";
    background = colors.base00;
    surface = colors.base01;
    text = colors.base05;
    accent = colors.base0D;
    danger = colors.base08;
    muted = colors.base02;
    highlight = colors.base02;
    border = colors.base03;
    dim_text = colors.base04;
    syntax_keyword = colors.base0E;
    syntax_string = colors.base0B;
    syntax_constant = colors.base09;
    syntax_type = colors.base0A;
    syntax_preprocessor = colors.base0C;
  };

  # Strata rewrites settings.toml itself, so it is seeded once instead of linked from the store.
  initialSettings = toml.generate "strata-settings.toml" {
    # Strata requires both keys and logs a repair warning when they are missing.
    mode = "theme";
    theme = "mipp";
    show_hidden = true;
    browser_mode = "list";
    # Off, h/j/k/l act as the arrow keys in every view.
    type_to_search = false;
  };

  desktopFile = "io.github.lgse.Strata.desktop";
  mimeTypes = [
    "inode/directory"
    "x-scheme-handler/trash"
    "x-scheme-handler/sftp"
    "x-scheme-handler/smb"
  ];
in
{
  # Strata only reads theme files, so this one can be a store link.
  xdg.configFile."strata/themes/mipp.toml".source = theme;

  home.activation.strataSettings = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    target="$HOME/.config/strata/settings.toml"
    if [ ! -e "$target" ]; then
      run mkdir -p "$(dirname "$target")"
      run install -m644 ${initialSettings} "$target"
    fi
  '';

  xdg.mimeApps = {
    defaultApplications = lib.genAttrs mimeTypes (_: desktopFile);
    associations.added = lib.genAttrs mimeTypes (_: desktopFile);
  };
}
