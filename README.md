# HORIZON WORLD

A playable 3D open-world racing game built with **Three.js, TypeScript, and Vite**, featuring a seamless Japanese-inspired island, 21 original vehicles, 8 race modes, dynamic day/night & weather, procedural Web Audio synthesis, and an offline **Android APK** with mobile touch controls.

## Play & Download

- **Play in Browser (GitHub Pages):** [https://prashant208888.github.io/horizon-world/](https://prashant208888.github.io/horizon-world/)
- **Direct Android APK Download:** [HORIZON-WORLD.apk (262 KB)](https://github.com/Prashant208888/horizon-world/raw/main/releases/HORIZON-WORLD.apk)
  - Android 8.0+ (`minSdk 26`, `targetSdk 35`), landscape fullscreen, works 100% offline.
  - Tap the downloaded APK on your phone, allow *Install unknown apps* if prompted, and install.

## Features

- **Seamless 2.2km Open World:** Sakura Neon City, Shonan Coast Highway & Beach, Sakura Bay Suspension Bridge, Cedar Forest & Sakura trees, Rural Village with Torii gate, Mount Kuroi Touge & Vaulted Tunnel, Bayfront 400m Drag Strip, Highland Gravel Rally Trail, and Kuroi GP Circuit.
- **21 Original Vehicles Across 7 Classes:** JDM, Sports, Muscle, Supercar, Hypercar, Rally, and Off-Road (3 starter vehicles unlocked immediately; 18 unlockable via Credits or Sandbox toggle in Settings).
- **Driving Physics (120Hz sub-stepped):** Weight transfer, Pacejka-style tire grip, drifting & combos, ABS, TCS, Manual/Automatic transmission, turbo boost/blow-off, nitro, surface friction (`asphalt`, `wet`, `curb`, `gravel`, `sand`, `grass`, `water`), visual damage, and guardrail/building/traffic/AI collisions.
- **8 Event Modes:** Free Roam, Circuit Racing, Street Racing, Drift Challenge, Time Trial, 400m Drag Racing, Checkpoint Rush, Off-Road Rally, and 3-Round Championship.
- **5 Camera Views:** Chase, Cockpit (working 3-spoke steering wheel & gauge cluster), Hood, Bumper, and Cinematic.
- **Mobile Touch Controls:** Virtual Steering Wheel or Left/Right Buttons, Gas/Brake pedals, Handbrake, Nitro, and Manual shift buttons.
- **Garage & Progression:** Paint color/finish customization, 7 upgrade tracks, 5 tuning sliders, damage repair, Credits, XP/Level, 12 Achievements, and `localStorage` save/load.
- **Procedural Audio:** Unique engine synth profiles per class, turbo whine/blow-off, tire squeal/gravel crunch, wind, rain, gear shifts, impacts, and toggleable synth soundtrack.

## Controls

| Action | Desktop |
| --- | --- |
| Drive / Steer | `W/A/S/D` or `Arrow Keys` |
| Handbrake | `Space` |
| Nitro | `Shift` or `N` |
| Manual Shift | `E` (Up) / `Q` (Down) |
| Camera View | `C` |
| Look Back | `B` |
| Garage | `G` |
| World Map & Events | `M` or `Tab` |
| Reset to Road | `R` |
| Pause / Back | `Esc` or `P` |
| Enter Nearby Event | `Enter` |

## Run Locally

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

## Build the Android APK

The `android/` directory contains a lightweight zero-dependency Android WebView wrapper serving `dist/` offline over HTTPS (`https://horizonworld.local/`) with `shouldInterceptRequest`. Compile with Android SDK `build-tools/35.0.0` (`aapt2`, `javac`, `d8`, `zipalign`, `apksigner`) and `platforms/android-35/android.jar`.
