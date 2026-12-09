_: {
  services = {
    logind.settings.Login = {
      HandleLidSwitch = "ignore";
      HandlePowerKeyLongPress = "poweroff";
      HandlePowerKey = "suspend";
    };
  };
}
