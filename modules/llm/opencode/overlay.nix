{ lib, ... }:
{
  nixpkgs.overlays = [
    (final: prev: {
      opencode = final.symlinkJoin {
        name = "opencode-${prev.opencode.version}";
        paths = [ prev.opencode ];
        nativeBuildInputs = [ final.makeBinaryWrapper ];
        # OpenCode reads web search keys only from its environment, and the CLI,
        # the server it spawns and opencode-desktop all start through here. The
        # outer wrapper stays native because opencode-desktop's packager rejects
        # a script.
        postBuild = ''
          rm $out/bin/opencode
          makeBinaryWrapper ${final.writeShellScript "opencode-with-keys" ''
            if [ -z "''${PARALLEL_API_KEY-}" ] && [ -r /run/secrets/parallel_api_key ]; then
              PARALLEL_API_KEY="$(< /run/secrets/parallel_api_key)"
              export PARALLEL_API_KEY
            fi
            exec ${prev.opencode}/bin/opencode "$@"
          ''} $out/bin/opencode \
            --prefix PATH : ${lib.makeBinPath [ final.kiro-cli ]}
        '';
        inherit (prev.opencode) meta;
        # opencode-desktop builds from these, and bundles this wrapper as its
        # local server.
        passthru = prev.opencode.passthru // {
          inherit (prev.opencode)
            version
            src
            bunDeps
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
