# Neovim stays out-of-store and reads the Stylix palette file

`modules/hm/devenv/nvim` is a git submodule symlinked out-of-store from `modules/hm/devenv/neovim.nix`. It must bootstrap with `lazy.nvim` on any distro without Nix. Stylix owns the palette, from `modules/theme/mipp.yaml`, and must not own `nvim`.

Status: accepted, amended. The first version kept the `nvim` palette equal to the Stylix `base16Scheme` by hand. That copy drifted from `mipp.yaml`, so `nvim` now reads the palette file Stylix already writes.

## Decision

`modules/hm/devenv/nvim/lua/plugins/theme.lua` reads `~/.config/stylix/palette.json` at startup and registers it with `tinted-nvim` as `base16-mipp`. When the file is missing or any of `base00` to `base0F` is not a six-digit hex value, `nvim` uses the bundled `base16-default-dark` scheme instead. A broken file also shows a warning.

Every NixOS host writes the file. `modules/theme/palette.nix` sets `stylix.enable`, `base16Scheme`, and `polarity` with `autoEnable = false`. The desktop hosts get it through `modules/theme/system.nix`, and pewter imports it directly. On pewter, Stylix only writes the palette files and adds no packages.

* `modules/theme/hm.nix` never enables `stylix.targets.neovim`, so Stylix does not inject a plugin through `programs.neovim`. That injection conflicts with the whole-dir symlink and would tie startup to Home Manager.
* `LazyVim` must point at the same scheme as `tinted-nvim`. Its default is `tokyonight`, so `theme.lua` overrides it.
* `lualine` must use `theme = "tinted"`. The `base16` lualine theme requires `base16-nvim`, which is not installed with `tinted-nvim`.
* `variant` is fixed to `"dark"` in `theme.lua`, matching `polarity = "dark"`. The palette file does not carry the variant.

## Considered options

* Stylix auto through `programs.neovim.plugins`. Rejected. It needs a Nix-generated `init.lua` and breaks the out-of-store symlink. It also makes `nvim` unbootable without Home Manager.
* Nix-templated `theme.lua` through `xdg.configFile.*.text`. Rejected for the same symlink conflict. It would also pull a Nix dependency back into the submodule.
* Manual sync, a second copy of the palette in `theme.lua`. Superseded. The copy has to be edited on every palette change and drifts silently.
* Converting `mipp.yaml` to JSON and having `nvim` read it through the symlink back into this repo. Rejected. It ties the submodule to this repo's layout, and it skips any Stylix `override`.
* Hosting the scheme on a website or upstreaming it to tinted-theming. Rejected. `nvim` would fetch colours over the network or wait on an upstream release for each palette change.

## Consequences

* A palette change reaches `nvim` after `nrs`, like every other Stylix target. Restart `nvim` to pick it up.
* On a machine without Nix, `nvim` starts with `base16-default-dark`.
* The disabled `tokyonight` and `catppuccin` entries remain in `lazy-lock.json`. Run `:Lazy clean` after switching plugins.
