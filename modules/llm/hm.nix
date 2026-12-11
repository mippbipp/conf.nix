{
  lib,
  pkgs,
  config,
  inputs,
  ...
}:
let
  agentsDir = "${config.home.homeDirectory}/conf.nix/modules/llm/.agents";
in
{
  imports = [
    ./opencode/app.nix
    ./strobe.nix
  ];

  home = {
    file.".agents".source = config.lib.file.mkOutOfStoreSymlink agentsDir;

    activation.checkAgentsSubmodule = lib.hm.dag.entryBefore [ "writeBoundary" ] ''
      if [[ ! -f ${lib.escapeShellArg "${agentsDir}/global.md"} ]]; then
        errorEcho ${lib.escapeShellArg "${agentsDir}/global.md is missing; run `git submodule update --init` in ~/conf.nix."}
        exit 1
      fi
    '';

    packages = with pkgs; [
      kiro-cli
      inputs.axonometric.packages.${pkgs.stdenv.hostPlatform.system}.default
      t3code
    ];
  };
}
