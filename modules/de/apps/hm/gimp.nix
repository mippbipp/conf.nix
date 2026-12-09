{
  pkgs,
  ...
}:
let
  gimp-plugins = pkgs.gimp-with-plugins.override {
    plugins = with pkgs; [
      gimpPlugins.gmic
      gimpPlugins.resynthesizer
    ];
  };
in
{
  home.packages = [ gimp-plugins ];
}
