{ lib }:
let
  exceptSelf = hosts: host: lib.filterAttrs (name: _: name != host) hosts;

  luksUnlockers = hosts: lib.attrNames (lib.filterAttrs (_: peer: peer.unlocksPewter) hosts);
in
{
  inherit exceptSelf luksUnlockers;

  peerEntries =
    {
      hosts,
      host,
      username,
    }:
    lib.mapAttrs (name: _: {
      hostname = name;
      user = username;
    }) (lib.filterAttrs (_: peer: peer.acceptsTailnetSsh && !peer.external) (exceptSelf hosts host));

  luksEntries =
    { hosts, host }:
    let
      unlockers = luksUnlockers hosts;
      luksHosts = lib.filterAttrs (_: peer: peer.luksHostname != null) (exceptSelf hosts host);
    in
    lib.optionalAttrs (builtins.elem host unlockers) (
      lib.mapAttrs' (
        name: peer:
        lib.nameValuePair "${name}-luks" {
          hostname = peer.luksHostname;
          user = "root";
          port = peer.sshPort;
          userKnownHostsFile = "~/.ssh/known_hosts.initrd";
        }
      ) luksHosts
    );
}
