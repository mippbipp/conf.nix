{
  inputs,
  lib,
  ...
}:
{
  imports = [
    inputs.vicinae.homeManagerModules.default
  ];
  programs.vicinae = {
    enable = true;
    systemd = {
      enable = true;
      autoStart = true;
    };
    settings = {
      favicon_service = "twenty";
      keybinding = "emacs";
      pop_to_root_on_close = true;
      search_files_in_root = false;
      launcher_window = {
        opacity = lib.mkForce 0.5;
      };
    };
  };
}
