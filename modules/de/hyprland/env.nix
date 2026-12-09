{ config, ... }:
{
  xdg.configFile."uwsm/env".text = ''
    export SDL_VIDEODRIVER=wayland
    export CLUTTER_BACKEND=wayland
    export GDK_BACKEND=wayland,x11,*
    export QT_AUTO_SCREEN_SCALE_FACTOR=1
    export QT_QPA_PLATFORM="wayland;xcb"
    export QT_QPA_PLATFORMTHEME=qt6ct
    export QT_SCALE_FACTOR=1
    export QT_WAYLAND_DISABLE_WINDOWDECORATION=1
    export XDG_CURRENT_DESKTOP=Hyprland
    export XDG_SESSION_TYPE=wayland
    export XDG_SESSION_DESKTOP=Hyprland

    export NIXOS_OZONE_WL=1

    {
      _panel=
      _display=
      _rest=
      for _c in /sys/class/drm/card[0-9]*; do
        [ -e "$_c" ] || continue
        case "$_c" in *-*) continue ;; esac
        _why=
        for _s in "$_c"-eDP-* "$_c"-DSI-* "$_c"-LVDS-*; do
          [ -e "$_s" ] && _why=panel
        done
        if [ -z "$_why" ]; then
          for _s in "$_c"-*-*; do
            [ -e "$_s" ] && [ "$(cat "$_s/status" 2>/dev/null)" = connected ] && _why=display
          done
        fi
        case "$_why" in
          panel) _panel="$_panel:''${_c##*/}" ;;
          display) _display="$_display:''${_c##*/}" ;;
          *) _rest="$_rest:''${_c##*/}" ;;
        esac
      done
      _lid=
      for _l in /proc/acpi/button/lid/*/state; do
        [ -e "$_l" ] && grep -q closed "$_l" && _lid=closed
      done
      if [ "$_lid" = closed ] && [ -n "$_display" ]; then
        _list=''${_display}''${_rest}
      else
        _list=''${_display}''${_rest}''${_panel}
      fi
      _list=''${_list#:}
      if [ -n "$_list" ]; then
        export AQ_DRM_DEVICES="$(printf '%s' "$_list" | sed 's|^|/dev/dri/|; s|:|:/dev/dri/|g')"
      fi
      unset _panel _display _rest _why _s _c _lid _l
    }
  '';

  xdg.configFile."uwsm/env-hyprland".text = ''
    export HYPRCURSOR_THEME=${config.stylix.cursor.name}
    export HYPRCURSOR_SIZE=${toString config.stylix.cursor.size}
  '';
}
