{
  host,
  lib,
  globals,
  ...
}:
let
  acceptsSsh = globals.hosts.${host}.acceptsSsh;
  sshPort = globals.hosts.${host}.sshPort;
in
{
  services.openssh = lib.mkMerge [
    {
      settings.PermitRootLogin = "prohibit-password";
      settings.PasswordAuthentication = false;
      openFirewall = true;
    }
    (lib.mkIf acceptsSsh {
      enable = true;
      ports = [ sshPort ];
    })
  ];
}
