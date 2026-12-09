{ lib, ... }:
{
  nixpkgs.overlays = [
    (final: prev: {
      opencode = final.symlinkJoin {
        name = "opencode-${prev.opencode.version}";
        paths = [ prev.opencode ];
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

      opencode-browse = final.writeShellApplication {
        name = "browse";
        runtimeInputs = [
          final.bun
          final.nodejs
          final.bash
          final.coreutils
        ];
        # Its self-updater runs `npm install -g`, which can't write to the Nix store.
        runtimeEnv.OPENCODE_BROWSER_AUTO_UPDATE = "off";
        text = ''exec bunx @opencode/browse@0.3.1 "$@"'';
      };
    })
  ];
}
