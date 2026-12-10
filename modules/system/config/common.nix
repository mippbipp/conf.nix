{
  host,
  lib,
  ...
}:
{
  boot = {
    loader.timeout = 1;
    initrd.systemd.network.wait-online.enable = false;
    kernelParams = [
      "quiet"
      "udev.loglevel=3"
    ];
    consoleLogLevel = 0;

    kernel.sysctl = {
      "vm.swappiness" = lib.mkDefault 10;
      "vm.vfs_cache_pressure" = lib.mkDefault 50;
      "kernel.perf_event_paranoid" = lib.mkDefault 1;
      "kernel.yama.ptrace_scope" = lib.mkDefault 0;
    };
  };

  i18n = {
    defaultLocale = "en_US.UTF-8";
    extraLocaleSettings = {
      LC_ADDRESS = "en_US.UTF-8";
      LC_IDENTIFICATION = "en_US.UTF-8";
      LC_MEASUREMENT = "en_US.UTF-8";
      LC_MONETARY = "en_US.UTF-8";
      LC_NAME = "en_US.UTF-8";
      LC_NUMERIC = "en_US.UTF-8";
      LC_PAPER = "en_US.UTF-8";
      LC_TELEPHONE = "en_US.UTF-8";
      LC_TIME = "en_US.UTF-8";
    };
  };

  networking = {
    hostName = host;
    nftables.enable = true;
    firewall.enable = true;
  };

  security = {
    sudo.wheelNeedsPassword = false;
    rtkit.enable = true;
    polkit.enable = true;
    polkit.extraConfig = ''
      polkit.addRule(function(action, subject) {
        if (
          subject.isInGroup("users")
            && (
              action.id == "org.freedesktop.login1.reboot" ||
              action.id == "org.freedesktop.login1.reboot-multiple-sessions" ||
              action.id == "org.freedesktop.login1.power-off" ||
              action.id == "org.freedesktop.login1.power-off-multiple-sessions"
            )
          )
        {
          return polkit.Result.YES;
        }
      })
    '';
  };

  systemd = {
    services = {
      systemd-udev-settle.enable = false;

      usbmuxd.serviceConfig = {
        TimeoutStopSec = 5;
        KillMode = "mixed";
      };

      systemd-journal-flush.after = lib.mkForce [ ];
      systemd-tmpfiles-setup.after = lib.mkForce [ ];

      avahi-daemon.wantedBy = lib.mkForce [ ];
      upower.wantedBy = lib.mkForce [ ];
      NetworkManager-wait-online.wantedBy = lib.mkForce [ ];
    };
    network.wait-online.enable = false;
    sockets.avahi-daemon.wantedBy = [ "sockets.target" ];

    settings.Manager = {
      DefaultTimeoutStartSec = 30;
      DefaultTimeoutStopSec = 15;
      DefaultTimeoutAbortSec = 15;
    };

    tmpfiles.rules = [
      "d /tmp 1777 root root mM:7d"
    ];
  };

  services.journald.settings.Journal = {
    SystemMaxUse = "100M";
    RuntimeMaxUse = "50M";
    MaxRetentionSec = "1week";
  };

  environment.localBinInPath = true;
}
