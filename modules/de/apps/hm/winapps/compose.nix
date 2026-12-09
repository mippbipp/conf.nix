{
  config,
  username,
  oem,
}:
''
  name: "winapps"
  volumes:
    data:
  services:
    windows:
      image: ghcr.io/dockur/windows:latest
      container_name: WinApps
      environment:
        VERSION: "11"
        RAM_SIZE: "8G"
        CPU_CORES: "6"
        DISK_SIZE: "256G"
        USERNAME: "${username}"
        PASSWORD: "asdf"
        HOME: "${config.home.homeDirectory}"
      privileged: false
      ports:
        - 8006:8006
        - 3389:3389/tcp
        - 3389:3389/udp
      cap_add:
        - NET_ADMIN
      stop_grace_period: 120s
      restart: on-failure
      volumes:
        - data:/storage
        - ${config.home.homeDirectory}:/shared
        - ${oem}:/oem
      devices:
        - /dev/kvm
        - /dev/net/tun
      group_add:
        - keep-groups
''
