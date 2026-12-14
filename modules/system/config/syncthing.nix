{
  lib,
  username,
  host,
  globals,
  ...
}:
let
  mesh = import ../../ssh/mesh.nix { inherit lib; };
  remotePeers = lib.filterAttrs (_: peer: peer.syncId != null) (mesh.exceptSelf globals.hosts host);

  remoteDevices = lib.mapAttrs (name: peer: {
    id = peer.syncId;
    addresses = [ "tcp://${name}.${globals.tailnet.suffix}:22000" ];
  }) remotePeers;

  remotePeerNames = lib.attrNames remoteDevices;
in
{
  services.syncthing = {
    enable = true;
    user = username;
    dataDir = "/home/${username}";
    configDir = "/home/${username}/.config/syncthing";
    openDefaultPorts = false;

    overrideDevices = true;
    overrideFolders = true;

    settings = {
      options = {
        listenAddresses = [ "tcp://0.0.0.0:22000" ];
        relaysEnabled = false;
        globalAnnounceEnabled = false;
        localAnnounceEnabled = false;
        natEnabled = false;
      };

      devices = remoteDevices;

      folders = {
        "things" = {
          path = "/home/${username}/things";
          devices = remotePeerNames;
          type = "sendreceive";
          ignorePerms = true;
          versioning = {
            type = "staggered";
            params = {
              cleanInterval = "3600";
              maxAge = "2592000";
            };
          };
        };

        "pictures" = {
          path = "/home/${username}/Pictures";
          devices = remotePeerNames;
          type = "sendreceive";
          ignorePerms = true;
          versioning = {
            type = "staggered";
            params = {
              cleanInterval = "3600";
              maxAge = "2592000";
            };
          };
        };
      };
    };
  };

  systemd.services.syncthing-init.wantedBy = lib.mkForce [ "network-online.target" ];
}
