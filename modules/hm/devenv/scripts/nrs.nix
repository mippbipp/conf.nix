{
  pkgs,
  username,
  host,
  lib,
  globals,
  sopsSecrets,
}:

let
  mesh = import ../../../ssh/mesh.nix { inherit lib; };
  # Hosts that build for themselves (e.g. ARM boxes) need --build-host when
  # targeted from elsewhere. Self is excluded: a remote build always means ssh
  # to another machine, never to self.
  remoteBuildHosts = lib.attrNames (
    lib.filterAttrs (_: peer: peer.remoteBuilds) (mesh.exceptSelf globals.hosts host)
  );
in
pkgs.writeShellApplication {
  name = "nrs";

  runtimeInputs = [ pkgs.nix-output-monitor ];

  text = ''
    REMOTE_BUILD_HOSTS="${lib.concatStringsSep " " remoteBuildHosts}"
    push_cache=false
    if [[ "''${1:-}" == "--push" ]]; then
        push_cache=true
        shift
    fi

    target_host=""
    if [ $# -gt 0 ] && [[ "$1" != -* ]]; then
        target_host="$1"
        shift
    fi
    # Naming this machine is a local switch, not an ssh to ourselves.
    if [ "$target_host" = "${host}" ]; then
        target_host=""
    fi

    rebuild() {
        action="$1"
        shift
        if [ -z "$target_host" ]; then
            sudo nixos-rebuild "$action" --flake "/home/${username}/conf.nix#${host}" \
                --log-format internal-json "$@" |& nom --json
            return
        fi

        build_flags="--target-host root@$target_host"
        if [[ " $REMOTE_BUILD_HOSTS " == *" $target_host "* ]]; then
            build_flags="$build_flags --build-host root@$target_host"
        fi

        # shellcheck disable=SC2086
        nixos-rebuild "$action" --flake "/home/${username}/conf.nix#$target_host" $build_flags \
            --log-format internal-json "$@" |& nom --json
    }

    workdir=""
    if [ "$push_cache" = true ]; then
        workdir="$(mktemp -d "''${TMPDIR:-/tmp}/nrs-XXXXXX")"
        trap 'rm -rf "$workdir"' EXIT
        # nixos-rebuild build always links ./result in CWD (no out-link flag),
        # so build in the temp dir to keep the repo clean.
        ( cd "$workdir" && rebuild build "$@" )
    fi
    rebuild switch "$@"

    if [ "$push_cache" = true ]; then
        ${
          if sopsSecrets ? attic_cache_token then
            ''
              attic login cache ${globals.cache.endpoint} "$(< ${sopsSecrets.attic_cache_token.path})"
              attic push cache:${globals.cache.cacheName} "$workdir/result"
            ''
          else
            ''
              echo "attic push skipped: no attic_cache_token on ${host} (pull-only cache)" >&2
              exit 1
            ''
        }
    fi
  '';
}
