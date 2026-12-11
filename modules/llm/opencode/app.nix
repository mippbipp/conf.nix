{
  lib,
  pkgs,
  config,
  host,
  globals,
  inputs,
  ...
}:
let
  hostRecord = globals.hosts.${host};
  kiro = pkgs.callPackage ./kiro/package.nix {
    bun2nix = inputs.bun2nix.packages.${pkgs.stdenv.hostPlatform.system}.default;
  };
in
{
  programs.opencode = {
    enable = true;
    settings = {
      model = "kiro/claude-opus-5.5#medium";
      experimental.todo = true;
      compaction = {
        buffer = 500000;
        keep.tokens = 20000;
      };
      tool_output = {
        max_lines = 500;
        max_bytes = 20480;
      };
      agents.explore.permissions = [
        {
          action = "skill";
          resource = "*";
          effect = "allow";
        }
      ];
      instructions = [ "${config.home.homeDirectory}/conf.nix/modules/llm/.agents/global.md" ];
    }
    // lib.optionalAttrs (hostRecord.hasDE || hostRecord.isServer) {
      mcp.servers.browse = {
        type = "local";
        command = [
          (lib.getExe pkgs.opencode-browse)
          "mcp"
        ];
      };
    };
    validateFiles = {
      config = true;
      cli = true;
    };
  };
  home.activation.restartOpencodeForKiro = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    old=""
    if [[ -n "''${oldGenPath:-}" ]]; then
      old="$(readlink -f "$oldGenPath/home-files/.config/opencode/plugins/kiro" || true)"
    fi
    if [[ "$old" != "${kiro}" ]]; then
      run ${pkgs.coreutils}/bin/timeout 30 \
        ${lib.getExe config.programs.opencode.package} service stop \
        || warnEcho "Couldn't stop the OpenCode server; restart it to load the new Kiro plugin."
    fi
  '';
  home = {
    file = {
      ".config/opencode/plugins/kiro".source = kiro;
    };
    packages = with pkgs; [ sqlite ] ++ lib.optionals hostRecord.hasDE [ opencode-desktop ];
  };
}
