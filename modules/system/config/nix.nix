{
  username,
  globals,
  ...
}:
{
  nixpkgs.config = {
    allowUnfree = true;
  };
  environment.sessionVariables = {
    NIXPKGS_ALLOW_UNFREE = "1";
  };

  nix = {
    settings = {
      auto-optimise-store = true;
      experimental-features = [
        "nix-command"
        "flakes"
      ];
      substituters = globals.cache.substituters;
      trusted-public-keys = globals.cache.trustedKeys;
      trusted-users = [ username ];
    };
    gc = {
      automatic = true;
      dates = "weekly";
      options = "--delete-older-than 7d";
    };
  };
}
