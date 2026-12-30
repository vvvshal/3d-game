# SkyStrike FX v1

Visual + performance enhancement pack for the SkyStrike carrier jet-combat game.
The game ships as one built `index.html` (minified React + Three.js), so this
pack is injected **inside the bundle's module scope** and reuses its THREE.js.

- `skfx.js` — the pack (source of truth). Loaded by `inject.py`, not by the page.
- `inject.py` — build step that splices `skfx.js` into `index.html`.
- `test_skfx.py` — static checks (run after every edit).

## Build

```sh
python3 fx/inject.py        # index.html must be pristine (no marker)
```

## What it adds

- **Quality tiers** Auto/High/Medium/Low + adaptive resolution + FPS-driven
  auto-degrade (dynamic pixel ratio, never below tier floor).
- **Ocean**: original gameplay-matched waves kept; fragment stage gains
  FBM erosion normals, sun glitter, eroded foam, planar reflections.
- **Planar reflection**: mirrored oblique-clip render into the water (tiered
  resolution / cadence, off on Low).
- **Sky**: Rayleigh+Mie atmospheric scattering, sun disc, haze, dithering,
  plus a procedural cloud deck (tiered octaves, off on Low).
- **Clouds**: eroded puff billboards, tiered counts, distance-culled.
- **Materials**: shared procedural normal/specular maps, gradient env cube,
  deck-texture downscaling, emissive HDR boost on burners/tracers/particles.
- **Post**: emissive bloom, motion blur (speed+rotation), screen-space
  fog + sun shafts, color grading presets, vignette, dither. Low tier uses a
  zero-overhead direct path.
- **Perf**: camera far 40km→20km, MSAA resolve targets on High/Med, HUD
  redraw throttling + DPR caps, aircraft/cloud distance culling.
- **Controls**: stick/gyro deadzone + sensitivity + smoothing; mobile layout
  CSS (joystick scale, button minima, throttle hit area); haptics.
- **UI**: floating FX button (with FPS) + panel; `window.SKYSTRIKE_FX` API
  with `selfTest()` for in-browser verification.
