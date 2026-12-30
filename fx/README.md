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

## v1.1 additions (this update)

- **Tiers retuned**: High/Medium gains raised (bloom/fog/sun); Low gains a
  lite post chain (bloom + motion + fog glow, lite cloud cover) instead of the
  zero-overhead direct path, plus a last-resort `postOff` auto-degrade step
  that fully disables post if FPS still collapses.
- **FX sliders**: per-effect overrides (bloom / reflection / fog glow / cloud
  cover / exposure) with tier gain as the Auto baseline + "FX AUTO" reset.
- **Jet geometry**: stock `e3()` mesh cache rebuilt at tiered density (lathe
  30/24/20, canopy/nozzle/cone segments) with new merged details: pitot tube,
  tailhook, drop tanks + pylons. Same helpers/cache, zero extra draw calls.
- **Textures**: procedural camo liveries (blue/red + panel lines, rivets,
  grime, tail band, nose number), brushed gunmetal, hull plates + rust +
  waterline grime, eroded smoke puff sprite.
- **Ocean**: low-frequency swell layer, second micro-ripple octave pair,
  glitter-path sparkle toward the sun, wind-stretched foam streaks.
- **Sky**: second thin cloud layer, high cirrus band, sun-tinted cloud
  silver linings + blue ambient occlusion in puff shadows.
- **Clouds**: +12 high-altitude cirrus sprites (High tier only).
- **Sun shafts**: additive god-ray billboards anchored to the sun (5 High,
  3 Medium, hidden on Low / last-resort).
- **Carrier**: Fresnel lens "meatball" + housing, landing floods, masthead
  strobes, parked deck tractor, cargo crates.
- **Controls**: Smooth/Balanced/Agile feel presets, separate pitch/roll
  sensitivity, auto-rudder (roll feeds yaw), hold-to-yaw ◀ ▶ rudder buttons
  on touch devices.
- **Panel**: Feel preset, new toggles (sun shafts, auto-rudder, rudder
  buttons), pitch/roll + 5 FX override sliders, expanded self-test.
- Tests: `test_logic.js` covers the new tier contract, `SK_EffVal`
  override semantics, preset ordering; `test_skfx.py` allowlist extended
  (`dm/e3/fs/qs/t3/Yn/$t/Dn/Fn/Ne/Rn/bo/ki`).
