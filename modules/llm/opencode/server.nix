{
  pkgs,
  username,
  ...
}:
let
  inherit (pkgs) opencode;
  opencode_port = "4096";
in
{
  environment.systemPackages = [
    opencode
  ];

  tailnetExpose.opencode = {
    httpsPort = 8443;
    backend = "http://127.0.0.1:${opencode_port}";
    dependsOn = [ "opencode.service" ];
  };

  systemd.services.opencode = {
    description = "opencode API + web server (loopback, via Tailscale Serve)";
    wantedBy = [ "multi-user.target" ];
    after = [ "network.target" ];
    serviceConfig = {
      User = username;
      WorkingDirectory = "/home/${username}";
      ExecStart = "${opencode}/bin/opencode serve --service --hostname 127.0.0.1 --port ${opencode_port}";
      Restart = "always";
      RestartSec = 5;
    };
  };
}
