{
  pkgs,
  config,
  inputs,
  username,
  ...
}:
{
  home.packages = [
    inputs.winapps.packages.${pkgs.stdenv.hostPlatform.system}.winapps
  ];
  xdg.configFile."winapps/compose.yaml".text = "${
    (import ./compose.nix {
      inherit config username;
      oem = "${inputs.winapps}/oem";
    })
  }";
  xdg.configFile."winapps/winapps.conf".text = ''
    RDP_USER="${username}"

    RDP_PASS="asdf"

    RDP_DOMAIN=""

    RDP_IP=""

    WAFLAVOR="podman"

    RDP_SCALE="100"

    RDP_FLAGS="/cert:tofu /sound /microphone +home-drive"

    DEBUG="true"

    AUTOPAUSE="on"

    AUTOPAUSE_TIME="300"

    FREERDP_COMMAND=""

    PORT_TIMEOUT="5"

    RDP_TIMEOUT="30"

    APP_SCAN_TIMEOUT="60"

    BOOT_TIMEOUT="120"
  '';
}
