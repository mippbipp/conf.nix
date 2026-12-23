local mod = H.mod
local term = H.env.terminal

hl.bind(mod .. " + mouse:272", hl.dsp.window.drag(), { mouse = true })
hl.bind(mod .. " + mouse:273", hl.dsp.window.resize(), { mouse = true })

hl.bind(mod .. " + Return", hl.dsp.exec_cmd(term))
hl.bind(mod .. " + SHIFT + N", hl.dsp.exec_cmd("caelestia shell drawers toggle sidebar"))
hl.bind(mod .. " + ALT + L", hl.dsp.exec_cmd("caelestia shell lock lock"))
hl.bind(mod .. " + X", hl.dsp.exec_cmd("caelestia shell drawers toggle session"))
hl.bind(mod .. " + SHIFT + C", hl.dsp.exec_cmd("hyprpicker -a"))
hl.bind("CTRL + ALT + Delete", hl.dsp.exit())

hl.bind(mod .. " + B", hl.dsp.exec_cmd("caelestia shell drawers toggle bar"))

hl.bind(mod .. " + Q", hl.dsp.window.close())
hl.bind("F11", hl.dsp.window.fullscreen())
hl.bind(mod .. " + CTRL + F", hl.dsp.window.float({ action = "toggle" }))
hl.bind(mod .. " + F", function()
	local ws = hl.get_active_workspace()
	if not ws then
		return
	end
	local next = ws.tiled_layout == "monocle" and "dwindle" or "monocle"
	hl.workspace_rule({ workspace = tostring(ws.id), layout = next })
end)

hl.bind("ALT + tab", function()
	local ws = hl.get_active_workspace()
	if not ws or ws.tiled_layout ~= "monocle" then
		hl.dispatch(hl.dsp.window.cycle_next())
		hl.dispatch(hl.dsp.window.alter_zorder({ mode = "top" }))
		return
	end
	hl.dispatch(hl.dsp.layout("cyclenext"))
end)

hl.bind(mod .. " + h", hl.dsp.focus({ direction = "left" }))
hl.bind(mod .. " + l", hl.dsp.focus({ direction = "right" }))
hl.bind(mod .. " + k", hl.dsp.focus({ direction = "up" }))
hl.bind(mod .. " + j", hl.dsp.focus({ direction = "down" }))

hl.bind(mod .. " + SHIFT + h", hl.dsp.window.move({ direction = "left" }))
hl.bind(mod .. " + SHIFT + l", hl.dsp.window.move({ direction = "right" }))
hl.bind(mod .. " + SHIFT + k", hl.dsp.window.move({ direction = "up" }))
hl.bind(mod .. " + SHIFT + j", hl.dsp.window.move({ direction = "down" }))

hl.bind("XF86AudioMute", hl.dsp.exec_cmd("wpctl set-mute @DEFAULT_AUDIO_SINK@ toggle"), { repeating = true })
hl.bind("XF86AudioRaiseVolume", hl.dsp.exec_cmd("wpctl set-volume @DEFAULT_AUDIO_SINK@ 5%+"), { repeating = true })
hl.bind("XF86AudioLowerVolume", hl.dsp.exec_cmd("wpctl set-volume @DEFAULT_AUDIO_SINK@ 5%-"), { repeating = true })
hl.bind("XF86AudioPlay", hl.dsp.exec_cmd("playerctl play-pause"), { locked = true })
hl.bind("XF86AudioPause", hl.dsp.exec_cmd("playerctl play-pause"), { locked = true })
hl.bind("XF86AudioNext", hl.dsp.exec_cmd("playerctl next"), { locked = true })
hl.bind("XF86AudioPrev", hl.dsp.exec_cmd("playerctl previous"), { locked = true })
hl.bind("XF86AudioStop", hl.dsp.exec_cmd("playerctl stop"), { locked = true })

hl.bind("Print", hl.dsp.exec_cmd("omasnap --capture-fullscreen --editor overlay"))
hl.bind(mod .. " + SHIFT + S", hl.dsp.exec_cmd("omasnap --capture-region --editor overlay"))

hl.bind(mod .. " + SHIFT + m", hl.dsp.workspace.move({ monitor = "+1" }))
hl.bind(mod .. " + mouse_down", hl.dsp.focus({ workspace = "e+1" }))
hl.bind(mod .. " + mouse_up", hl.dsp.focus({ workspace = "e-1" }))

hl.bind(mod .. " + SHIFT + U", hl.dsp.window.move({ workspace = "special:1" }))
hl.bind(mod .. " + U", hl.dsp.workspace.toggle_special())

hl.bind(mod .. " + Space", hl.dsp.exec_cmd("vicinae vicinae://toggle"))
hl.bind(mod .. " + V", hl.dsp.exec_cmd("vicinae vicinae://launch/clipboard/history?toggle=true"))

hl.bind("Next", hl.dsp.global("anomaly.hex:dictation-ALT-space"))
hl.bind("F9", hl.dsp.global("anomaly.hex:paste-last-CTRL-ALT-v"))
hl.bind(mod .. " + Escape", hl.dsp.global("anomaly.hex:cancel-dictation"))
hl.bind("F10", hl.dsp.global("anomaly.hex:capture-F9"))

hl.bind("XF86MonBrightnessDown", hl.dsp.exec_cmd("caelestia shell brightness set 5%-"), { repeating = true })
hl.bind("XF86MonBrightnessUp", hl.dsp.exec_cmd("caelestia shell brightness set +5%"), { repeating = true })

local function workspace_or_launch(id, cmd)
	return function()
		hl.dispatch(hl.dsp.focus({ workspace = id }))
		local ws = hl.get_workspace(tostring(id))
		if not ws or ws.is_empty then
			hl.exec_cmd(cmd)
		end
	end
end

local workspace_apps = { term, "helium", "steam" }

for i = 1, 10 do
	local key = i % 10
	local app = workspace_apps[i]
	hl.bind(mod .. " + " .. key, app and workspace_or_launch(i, app) or hl.dsp.focus({ workspace = i }))
	hl.bind(mod .. " + SHIFT + " .. key, hl.dsp.window.move({ workspace = i }))
end
