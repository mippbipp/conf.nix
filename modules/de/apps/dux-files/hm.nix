{ lib, pkgs, ... }:
let
  initialSettings = (pkgs.formats.json { }).generate "dfiles-ui-settings.json" {
    showHidden = true;
    defaultView = "list";
    vimKeys = true;
  };

  desktopFile = "dev.duxlabs.files.desktop";
  mimeTypes = [
    "inode/directory"
    "x-scheme-handler/trash"
    "x-scheme-handler/sftp"
    "x-scheme-handler/smb"
    "application/zip"
    "application/x-tar"
    "application/gzip"
    "application/x-compressed-tar"
    "application/x-bzip2"
    "application/x-bzip2-compressed-tar"
    "application/x-xz"
    "application/x-xz-compressed-tar"
    "application/zstd"
    "application/x-zstd-compressed-tar"
    "application/x-lzma"
    "application/x-lzma-compressed-tar"
    "application/x-7z-compressed"
    "application/vnd.rar"
    "application/x-cpio"
  ];
in
{
  # Seeded once instead of linked from the store, so the Settings page can still write it.
  home.activation.dfilesSettings = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    target="$HOME/.config/dfiles/ui-settings.json"
    if [ ! -e "$target" ]; then
      run mkdir -p "$(dirname "$target")"
      run install -m644 ${initialSettings} "$target"
    fi
  '';

  xdg.mimeApps = {
    defaultApplications = lib.genAttrs mimeTypes (_: desktopFile);
    associations.added = lib.genAttrs mimeTypes (_: desktopFile);
  };
}
