{
  lib,
  pkgs,
  username,
  ...
}:
let
  libvirtNetworks = {
    sandbox = ''
      <network>
        <name>sandbox</name>
        <uuid>5c69bd94-c97d-48fb-b14b-1c3ebed8511c</uuid>
        <bridge name="virbr1" stp="on" delay="0"/>
        <ip address="192.168.210.1" netmask="255.255.255.0">
          <dhcp>
            <range start="192.168.210.2" end="192.168.210.254"/>
          </dhcp>
        </ip>
      </network>
    '';
    default = ''
      <network>
        <name>default</name>
        <uuid>10b5c7e1-cc5e-489a-a11b-88220f33e707</uuid>
        <forward mode="nat"/>
        <bridge name="virbr0" stp="on" delay="0"/>
        <mac address="52:54:00:c2:b3:23"/>
        <ip address="192.168.122.1" netmask="255.255.255.0">
          <dhcp>
            <range start="192.168.122.2" end="192.168.122.254"/>
          </dhcp>
        </ip>
      </network>
    '';
  };

  libvirtNetworkEtc = lib.mapAttrs' (
    name: xml: lib.nameValuePair "libvirt/qemu/networks/${name}.xml" { text = xml; }
  ) libvirtNetworks;

  mkNetUnit = name: {
    description = "Apply libvirt network '${name}'";
    after = [
      "libvirtd.service"
      "libvirtd.socket"
    ];
    wantedBy = [ "libvirtd.service" ];
    environment.LIBVIRT_DEFAULT_URI = "qemu:///system";
    serviceConfig = {
      Type = "oneshot";
      RemainAfterExit = true;
    };
    path = [
      pkgs.libvirt
      pkgs.gnugrep
      pkgs.coreutils
    ];
    script = ''
      if ! virsh --connect qemu:///system net-info ${name} >/dev/null 2>&1; then
        virsh --connect qemu:///system net-define /etc/libvirt/qemu/networks/${name}.xml
      fi
      virsh --connect qemu:///system net-autostart ${name}
      if ! virsh --connect qemu:///system net-info ${name} | grep -q "Active:.*yes"; then
        virsh --connect qemu:///system net-start ${name}
      fi
    '';
  };
in
{
  environment = {
    sessionVariables = {
      LIBVIRT_DEFAULT_URI = "qemu:///system";
      DOCKER_HOST = "unix://\${XDG_RUNTIME_DIR}/podman/podman.sock";
      ZSH_DISABLE_COMPFIX = "true";
    };
    systemPackages = with pkgs; [
      libvirt
      podman-compose
      distrobox
      lazydocker
      quickemu
      virt-viewer
    ];

    etc = {
      "distrobox/distrobox.conf".text = ''
        container_additional_volumes="/nix/store:/nix/store:ro /etc/profiles/per-user:/etc/profiles/per-user:ro /etc/static/profiles/per-user:/etc/static/profiles/per-user:ro"
      '';
    }
    // libvirtNetworkEtc;
  };
  programs.virt-manager.enable = true;

  systemd.services = {
    libvirtd.wantedBy = lib.mkForce [ ];

    nvidia-container-toolkit-cdi-generator.wantedBy = lib.mkForce [ ];
  }
  // lib.mapAttrs' (
    name: _: lib.nameValuePair "libvirt-${name}-net" (mkNetUnit name)
  ) libvirtNetworks;

  virtualisation = {
    containers.enable = true;
    libvirtd = {
      enable = true;
      qemu = {
        runAsRoot = false;
        swtpm.enable = true;
        vhostUserPackages = [ pkgs.virtiofsd ];
      };
    };
    podman = {
      enable = true;
      dockerCompat = true;
      dockerSocket.enable = true;
      defaultNetwork.settings.dns_enabled = true;
    };
    oci-containers = {
      backend = "podman";
    };
  };
  users.extraUsers."${username}".extraGroups = [
    "kvm"
    "podman"
    "libvirt"
    "libvirtd"
  ];

  hardware.nvidia-container-toolkit.enable = true;
}
