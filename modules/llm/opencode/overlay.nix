{ lib, ... }:
{
  nixpkgs.overlays = [
    (final: prev: {
      # kiro-cli on opencode's PATH, so the Kiro plugin can have it refresh its
      # sign-in.
      opencode = final.symlinkJoin {
        name = "opencode-${prev.opencode.version}";
        paths = [ prev.opencode ];
        # Binary, because opencode-desktop rejects a script as its bundled CLI.
        nativeBuildInputs = [ final.makeBinaryWrapper ];
        postBuild = ''
          wrapProgram $out/bin/opencode \
            --prefix PATH : ${lib.makeBinPath [ final.kiro-cli ]}
        '';
        inherit (prev.opencode) meta;
        # opencode-desktop builds from these, and bundles this wrapper as its
        # local server.
        passthru = prev.opencode.passthru // {
          inherit (prev.opencode)
            version
            src
            node_modules
            patches
            ;
        };
      };

      # The one pin for @opencode/browse, used by the MCP server and x-blocklist.
      opencode-browse = final.writeShellApplication {
        name = "browse";
        runtimeInputs = [
          final.bun
          # The CLI's shebang is `node` and it uses node:sqlite, so bunx runs it with node.
          final.nodejs
          final.bash
          final.coreutils
        ];
        # Its self-updater runs `npm install -g`, which can't write to the Nix store.
        runtimeEnv.OPENCODE_BROWSER_AUTO_UPDATE = "off";
        text = ''exec bunx @opencode/browse@0.3.0 "$@"'';
      };
    })
  ];
}
