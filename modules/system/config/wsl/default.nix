{
  inputs,
  pkgs,
  username,
  lib,
  ...
}:
{
  imports = [
    inputs.nixos-wsl.nixosModules.default
    ../secret.nix
  ];

  wsl = {
    enable = true;
    defaultUser = username;
    # Cold boot took ~18s (HM 6.5s + nftables 6s + tailscaled 2s, see
    # `systemd-analyze blame`), but WSL only waits 10s for /sbin/init by
    # default (`WaitForBootProcess ... failed to start within 10000ms`),
    # then races CreateLoginSession against a not-yet-ready logind and
    # warns `Failed to start the systemd user session`. Wait 30s instead
    # so the login session is attempted after multi-user.target is ready.
    # (Host firewall/nftables are disabled below, removing the nftables
    # leg; initTimeout covers the HM + tailscaled remainder.)
    wslConf.boot.initTimeout = 30000;
    useWindowsDriver = true;

    wslConf.network.generateResolvConf = false;
  };

  systemd.sockets.avahi-daemon.wantedBy = lib.mkForce [ ];

  users.users.${username}.linger = true;

  networking = {
    resolvconf.enable = false;
    firewall.enable = lib.mkForce false;
    nftables.enable = lib.mkForce false;
  };
  services.resolved = {
    enable = true;
    settings.Resolve.FallbackDNS = [ "10.255.255.254" ]; # cat /etc/resolv.conf, default for WSL
  };

  environment.systemPackages = with pkgs; [
    wl-clipboard
  ];
}
