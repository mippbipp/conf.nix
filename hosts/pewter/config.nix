{
  inputs,
  modulesPath,
  pkgs,
  lib,
  globals,
  ...
}:
{
  nixpkgs.hostPlatform = "aarch64-linux";
  system.stateVersion = "26.05";

  imports = [
    (modulesPath + "/profiles/qemu-guest.nix")
    inputs.disko.nixosModules.disko
    ./disko.nix
    ./users.nix
    ../../modules/llm/t3code/server.nix
    ../../modules/llm/opencode/server.nix
    ../../modules/llm/opencode/browse-relay.nix
    ../../modules/system/config/syncthing.nix
    ../../modules/theme/palette.nix
    ./attic.nix
    ./karakeep.nix
    ./flake-updater
  ];

  services.flake-updater = {
    enable = true;
    agent.enable = true;
  };

  services.fstrim.enable = false;

  boot = {
    kernelPackages = pkgs.linuxPackages_latest;
    supportedFilesystems = [ "btrfs" ];
    loader = {
      systemd-boot.enable = true;
      efi.canTouchEfiVariables = true;
    };
    initrd = {
      availableKernelModules = [
        "nvme"
        "ahci"
        "virtio_net"
        "virtio_pci"
        "virtio_scsi"
        "virtio_blk"
      ];
      kernelModules = [
        "btrfs"
        "dm-crypt"
      ];
      network = {
        enable = true;
        ssh = {
          enable = true;
          port = globals.hosts.pewter.sshPort;
          hostKeys = [ "/etc/secrets/initrd/ssh_host_ed25519_key" ];
          authorizedKeys = map (name: globals.hosts.${name}.pubkey) (
            (import ../../modules/ssh/mesh.nix { inherit lib; }).luksUnlockers globals.hosts
          );
        };
      };
    };
  };

  networking = {
    # Oracle Cloud dynamically assigns the IP/Gateway via DHCP
    useDHCP = true;
    nftables = {
      enable = true;
      tables = {
        "pewter-nat" = {
          family = "ip";
          content = ''
            chain postrouting {
              type nat hook postrouting priority srcnat; policy accept;
              # "enp0s6" is the public interface name in `ip a` matching VNIC's MAC address
              oifname "enp0s6" masquerade
            }

            chain forward {
              type filter hook forward priority filter; policy accept;
              tcp flags syn tcp option maxseg size set rt mtu
            }
          '';
        };
      };
    };
  };
}
