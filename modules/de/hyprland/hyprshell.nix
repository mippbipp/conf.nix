{
  services.hyprshell = {
    enable = true;
    style = ./hyprshell.css;
    settings = {
      version = 4;
      windows = {
        switch = {
          modifier = "super";
          key = "Tab";
          filter_by = [ ];
          switch_workspaces = false;
        };
      };
    };
  };
}
