{
  pkgs,
  username,
  ...
}:
{
  imports = [
    ./libinput.nix
    ./audio.nix
    ./mouse.nix
    ./ddcutil.nix
    ./ios.nix
    ./ly.nix
  ];

  environment.systemPackages = with pkgs; [
    libnotify
  ];

  # Bluetooth Support
  hardware.bluetooth = {
    enable = true;
    powerOnBoot = false;
  };

  networking.networkmanager.enable = true;
  users.users."${username}".extraGroups = [ "networkmanager" ];
}
