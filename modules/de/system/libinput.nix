{ username, ... }: {
  services.libinput.enable = true;
  environment.etc."libinput/local-overrides.quirks".text = ''
    [Never Debounce]
    MatchUdevType=mouse
    ModelBouncingKeys=1
  '';

  users.users."${username}".extraGroups = [ "input" ];
}
