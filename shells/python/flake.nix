{
  description = "Python";

  inputs = {
    nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.zst";
  };

  outputs =
    {
      self,
      nixpkgs,
    }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs {
        inherit system;
      };
      pythonVersion = "3.14";
    in
    {
      devShells."${system}".default = pkgs.mkShell {
        NIX_LD_LIBRARY_PATH = pkgs.lib.makeLibraryPath [
          pkgs.stdenv.cc.cc.lib
          pkgs.zlib
          pkgs.glib
          pkgs.libGL
          pkgs.libxkbcommon
        ];
        NIX_LD = pkgs.lib.fileContents "${pkgs.stdenv.cc}/nix-support/dynamic-linker";

        packages = with pkgs; [
          uv
        ];

        shellHook = ''
          if [ ! -f pyproject.toml ]; then
            echo "🚀 Bootstrapping new uv project with Python ${pythonVersion}..."
            uv init --python ${pythonVersion} --no-workspace
          fi

          uv sync
          source .venv/bin/activate
        '';
      };
    };
}
