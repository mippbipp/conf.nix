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
  bun2nix = inputs.bun2nix.packages.${pkgs.stdenv.hostPlatform.system}.default;
  kiro = pkgs.callPackage ./kiro/package.nix { inherit bun2nix; };
  mippmap = pkgs.callPackage ./mippmap/package.nix { inherit bun2nix; };
in
{
  programs.opencode = {
    enable = true;
    settings = {
      model = "kiro/claude-opus-5.5#medium";
      experimental.todo = true;
      # Parallel scored near the top of the independent search benchmarks.
      # Its key comes from sops through the opencode wrapper in overlay.nix.
      # The Console's hosted search, picked by default, fails with HTTP 402.
      websearch.provider = "parallel";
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
  home.activation.restartOpencodeForPlugins = lib.hm.dag.entryAfter [ "linkGeneration" ] ''
    changed=0
    for plugin in kiro:${kiro} mippmap:${mippmap}; do
      old=""
      if [[ -n "''${oldGenPath:-}" ]]; then
        old="$(readlink -f "$oldGenPath/home-files/.config/opencode/plugins/''${plugin%%:*}" || true)"
      fi
      [[ "$old" == "''${plugin#*:}" ]] || changed=1
    done
    if [[ "$changed" == 1 ]]; then
      run ${pkgs.coreutils}/bin/timeout 30 \
        ${lib.getExe config.programs.opencode.package} service stop \
        || warnEcho "Couldn't stop the OpenCode server; restart it to load the new plugins."
    fi
  '';
  home = {
    file = {
      ".config/opencode/plugins/kiro".source = kiro;
      ".config/opencode/plugins/mippmap".source = mippmap;
    };
    packages = with pkgs; [ sqlite ] ++ lib.optionals hostRecord.hasDE [ opencode-desktop ];
  };
}
