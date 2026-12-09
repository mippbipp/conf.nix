{
  lib,
  pkgs,
  config,
  ...
}:
with lib;
let
  cfg = config.drivers.nvidia;
in
{
  options.drivers.nvidia = {
    enable = mkEnableOption "Enable Nvidia Drivers";
  };

  config = mkIf cfg.enable {
    services.xserver.videoDrivers = [ "nvidia" ];

    # https://www.ddcutil.com/nvidia/
    boot.extraModprobeConfig = "options nvidia NVreg_RegistryDwords=RMUseSwI2c=0x01;RMI2cSpeed=100";

    hardware.graphics = {
      enable = true;
      extraPackages = with pkgs; [
        nvidia-vaapi-driver
        egl-wayland
        libvdpau
        libGL
      ];
    };

    # Chromium's GPU sandbox only lets Vulkan read ICDs from /etc/vulkan/icd.d and
    # /usr/share/vulkan/icd.d, not /run/opengl-driver. Needed for WebGPU in Helium.
    environment.etc."vulkan/icd.d/nvidia_icd.json".source =
      "${config.hardware.nvidia.package}/share/vulkan/icd.d/nvidia_icd.json";

    hardware.nvidia = {
      modesetting.enable = true;
      powerManagement = {
        enable = true;
      };
      open = true;
      nvidiaSettings = true;
      package = config.boot.kernelPackages.nvidiaPackages.stable;
    };
  };
}
