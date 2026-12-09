{ pkgs, ... }:
let
  browser = pkgs.writeShellScript "strobe-chromium" ''
    exec ${pkgs.chromium}/bin/chromium --disable-extensions "$@"
  '';
in
{
  home = {
    sessionVariables.STROBE_BROWSER = "${browser}";
  };
}
