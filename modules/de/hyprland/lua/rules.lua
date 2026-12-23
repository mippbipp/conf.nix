hl.window_rule({
	name = "inhibit-fullscreen-idle",
	match = { class = "^(.*)$", fullscreen = true },
	idle_inhibit = "fullscreen",
})

hl.window_rule({
	name = "ide",
	match = { class = "^(com.mitchellh.ghostty|cursor|ai.opencode.desktop)$" },
	workspace = 1,
})
hl.window_rule({
	name = "browsers",
	match = { class = "^([Hh]elium.*)$" },
	workspace = 2,
})
hl.window_rule({
	name = "games-workspace3",
	match = {
		class = "^(xmcl|steam|lunarclient|Lunar\\s+Client.*|Minecraft.*)$",
	},
	workspace = 3,
})
hl.window_rule({
	name = "spotify-discord-workspace4",
	match = { class = "^([Ss]potify|discord)$" },
	workspace = 4,
})
hl.window_rule({
	name = "virt-manager-workspace4",
	match = { class = "^(.virt-manager.*)$" },
	workspace = 4,
})

hl.window_rule({
	name = "zoom",
	match = { class = "zoom" },
	float = true,
})
hl.window_rule({
	name = "files",
	match = { class = "^(io\\.github\\.lgse\\.Strata(\\.FileChooser)?)$" },
	float = true,
	size = { "monitor_w * 0.7", "monitor_h * 0.7" },
	center = true,
})
hl.window_rule({
	name = "theme-tools",
	match = { class = "^(nwg-look|qt5ct|qt6ct)$" },
	float = true,
	size = { "monitor_w * 0.6", "monitor_h * 0.7" },
})
hl.window_rule({
	name = "media-player",
	match = { class = "^(mpv|com.github.rafostar.Clapper)$" },
	float = true,
	size = { "monitor_w * 0.7", "monitor_h * 0.7" },
})
hl.window_rule({
	name = "pip",
	match = { title = "^(Picture-in-Picture)$" },
	float = true,
	size = { "monitor_w * 0.25", "monitor_h * 0.25" },
	pin = true,
})
hl.window_rule({
	name = "auth",
	match = { title = "^(Authentication Required)$" },
	float = true,
})
hl.window_rule({
	name = "bitwarden-popout",
	match = { class = "^chrome-nngceckbapebfimnlniiiahkandclblb-.*$" },
	float = true,
	size = { 480, 630 },
	center = true,
})

hl.layer_rule({
	name = "vicinae-blur",
	match = { namespace = "vicinae" },
	blur = true,
	ignore_alpha = 0,
})

hl.layer_rule({
	name = "omasnap",
	match = { namespace = "^omasnap$" },
	no_anim = true,
	animation = "none",
})
