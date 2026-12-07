# Gram renders on the dGPU

gram is a GIGABYTE G5 KC with an iGPU (Intel UHD) and a dGPU (RTX 3060). It has no display MUX. Its ACPI tables have no `MXDS` or `MXMX` methods, and only the iGPU has an eDP connector, so the laptop panel can only be driven by the iGPU. The home monitor connects to an output wired to the dGPU.

Hyprland always renders on the dGPU. `modules/de/hyprland/env.nix` orders `AQ_DRM_DEVICES` at login so the dGPU comes first, because it does not own the panel. Apps that follow the compositor's GPU, including Chromium and Electron on native Wayland, XWayland and GTK and Qt apps, render there too. Vulkan lists the dGPU first and VA-API picks the NVIDIA decoder without any environment variables.

- **Lid open.** The dGPU renders the session and drives the home monitor if it is connected. The iGPU drives the panel.
- **Lid closed with the home monitor connected.** The iGPU is left out of `AQ_DRM_DEVICES`, and no frame crosses GPUs. The panel stays off until the next login with the lid open.

The reason is a bug in the open NVIDIA module: other GPUs cannot read buffers in dGPU memory ([NVIDIA/open-gpu-kernel-modules#1037](https://github.com/NVIDIA/open-gpu-kernel-modules/issues/1037)). When Hyprland ran on the iGPU and an app rendered natively on the dGPU, the iGPU accepted the app's buffers and then failed to map them. Mesa logged `intel: the execbuf ioctl keeps returning ENOMEM` and Hyprland aborted. Chromium apps did this whenever they were pointed at the dGPU render node, so dGPU use needed per-app XWayland launches. With the dGPU rendering everything, no app hands dGPU buffers to an iGPU compositor.

Panel frames still go from the dGPU to the iGPU, through a path that works. The iGPU rejects dGPU buffers up front (`EGL_BAD_MATCH`), and the dGPU cannot allocate linear buffers or render into iGPU buffers. Aquamarine falls back to reading each changed panel frame back on the dGPU and uploading it to the iGPU through the CPU. Measured on 2026-12-06 with Hyprland 0.57.2, aquamarine 0.16.0 and NVIDIA 620.73.04, the 1920x1080 240 Hz panel cost:

| Video playing in Helium on | Hyprland CPU |
|---|---|
| The panel | 40 to 48% of one core |
| The home monitor | 4 to 9% of one core |

A static panel costs nothing extra. Turning the panel off and on with DPMS and closing and opening the lid both restore the picture. [aquamarine#324](https://github.com/hyprwm/aquamarine/issues/324), a black panel after DPMS in this setup, did not reproduce.

The dGPU stays powered all the time, including at the login screen, about 17 W more at idle than when it deep-sleeps. gram no longer enables NixOS's PRIME offload option, which only writes X server config, so fine-grained dGPU power management, which depends on it, is off too. That shortens battery life, and the user accepted it.

Considered and rejected:

- The iGPU rendering, with per-app offload launches (`__NV_PRIME_RENDER_OFFLOAD=1` and related variables) for the dGPU. The dGPU can sleep, but Chromium apps can't use it on native Wayland, and every app that should use it needs its own launch entry.
- The dGPU rendering only while the home monitor is connected. Without the monitor, apps go back to the iGPU and need offload launches again.
- PRIME sync, which is for X11 sessions and does not change how Hyprland on Wayland uses the GPUs.
- A patch to `nvidia-drm` so other GPUs can map its buffers. The real fix needs NVIDIA's memory manager to move buffers to system memory on demand. A simpler patch that puts shared buffers in system memory would break scanout to the home monitor.

The Steam gamescope session sets `__NV_PRIME_RENDER_OFFLOAD=1`, `__GLX_VENDOR_LIBRARY_NAME=nvidia` and `__VK_LAYER_NV_optimus=NVIDIA_only` session-wide (ticket #183). Gamescope runs outside Hyprland, so `AQ_DRM_DEVICES` does not apply to it.

Status: accepted
