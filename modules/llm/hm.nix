{
  pkgs,
  config,
  inputs,
  ...
}:
{
  imports = [
    ./opencode/app.nix
    ./strobe.nix
  ];

  home = {
    file.".agents".source =
      config.lib.file.mkOutOfStoreSymlink "${config.home.homeDirectory}/conf.nix/modules/llm/.agents";

    packages = with pkgs; [
      kiro-cli
      inputs.axonometric.packages.${pkgs.stdenv.hostPlatform.system}.default
      t3code
    ];
  };
}
