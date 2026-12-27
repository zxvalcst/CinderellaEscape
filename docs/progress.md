# Progress

## Done
- **Session 1:** Set up Vite (`^6.2.0`) + Three.js (`^0.174.0`) with multi-page build (`index.html` placeholder + `viewer.html`).
- Built shared asset manifest (`src/core/assetManifest.js`) and GLB/FBX loaders (`src/core/loaders.js`) that name Mixamo animation clips after their filenames.
- Added static binary inspector (`scripts/inspect-assets.mjs`, `npm run inspect:assets` → `scripts/static-asset-report.json`) and live runtime inspector (`src/viewer/inspector.js`).
- Built interactive Model & Animation Viewer (`viewer.html`, `src/viewer/main.js`, `src/viewer/styles.css`) with playback/seek/speed/loop/bind-pose controls, Grid/Axes/Bounding Box/Skeleton/Wireframe/2-Side helpers, Studio/Night light presets, `near=1` vs `near=0.01` toggle, Fit-Check overlay (Cinderella × carriage with x-ray & open door), and Full Audit JSON/MD export.
- Audited all 26 files (109.33 MB, 10 models, 0 load errors) both statically and live in the browser. Full findings documented in `docs/asset_report.md`.
- Verified `npm run build` passes cleanly (`dist/index.html` and `dist/viewer.html`).

- **Session 2 (checked by the team from screenshots):** 1 u = 1 m scales, lit courtyard materials, night lighting, shadows, courtyard colliders, unified carriage clips, `Skirt_Dress` tuck morph. `npm run build` passed (reported by Antigravity).
- The 4 broken Cinderella clips are retargeted at load time by `src/actors/retarget.js`.
- Added `src/actors/cabinClip.js` to hide anything outside the carriage cabin (**not yet checked in the browser**).

- **Session 3 (build passed, awaiting final visual check):**
  - Timeline & playback: single-source panel timings (`src/timeline/panels.js`, all 12 panels / `103s`, Panels 1–3 active `0–30s`), pure-time `TimelineEngine` (`src/timeline/engine.js`), bottom playback bar (Play/Pause, Restart, `1×/2×/4×`, seek bar with full-sequence panel segments, Jump to Panel, Hide UI `H`, Free Orbit debug mode). Removed centered Start overlay button per user preference.
  - Deterministic slipper: refactored `src/effects/slipper.js` (`SlipperFall`) with `configure()`, `setTime(localTime)`, `placeOnGround()`, `setVisible()`, and cached 8-corner bounds for fast floor clamping.
  - Split colliders & camera collision: split merged `Arch_Pier`, `Balustrade_F*/L*`, and `Garden_Wall` into L/R boxes in `src/camera/colliders.js` so openings stay clear; added lamp post cylinders, `resolveCameraCollision()`, and `resolveActorXZ()`.
  - Lighting & placement: balanced night moonlight + warm carriage/horse fill lights + warm doorway glow + close-up `slipperLight` (`src/lighting/courtyardLighting.js`) and `tuneWhiteHorseMaterials()`. Moved carriage (`5.0, 0, -21.7`) and white horses (`1.2, 0, -22.55/-20.85`) right in front of `Stairs_Flight1` facing `-X` (matching `panel01` ref).
  - Doors, actors & Panels 1–3: hinged real palace double doors at `z = -125.97` (`src/actors/doors.js`, splitting `Object_172`/`Object_176`); pure-time director (`src/actors/timelineActors.js`) with seamless dual-action loop crossfade (`0.08s` fade for the new treadmill `slow_run.fbx`) and foot-stride measurement. Panel 2 set to `7–20s` (`13s`, `~3.17 m/s`, matching the stairs pace `~3.28 m/s`) with elevated side→behind camera (`cinderella_escape.mp4` / `panel02` ref). Panel 1 clears the `y = 20.5` gate crest (`y = 33.5 → 13.8`, `≥ 23.0` behind `z = 6.5`). Panel 3 (`20–30s`) stumbles on `Stairs_Flight3`, pops the slipper behind her heel, zooms into a tight step-level close-up (`FOV 36→32`, `near = 0.08`, `glass_slippers.mp4` ref), and hard-cuts mid-tumble at `30.0s` before landing (Panel 5 will land it flat on its side on `Landing_2`).
  - Docs updated: `docs/asset_report.md` records new treadmill `slow_run.fbx` (`549,616` bytes; old kept as `slow_run2.fbx`), Prince clip status, and `castle_passage.glb` raw bounds.

- **Session 4 (Panels 5 & 6 built, awaiting browser visual check; Panel 4 placeholder, Panels 1–3 untouched):**
  - Updated `src/timeline/panels.js`: Panel 5 `34–44.8s` (`10.8s`), Panel 6 `44.8–52.8s` (`8.0s`), `ACTIVE_DURATION = 52.8s`, `TOTAL_DURATION = 107.8s` (`1:47.8`).
  - Added subtle `archPrinceKey` point light in `src/lighting/courtyardLighting.js` (0 during P1–P3, lit for Prince in P5–P6) and optional `slipperIntensity` parameter.
  - Loaded `prince` (`1.80 m`) in `src/main.js`, updated `index.html` seek max/labels dynamically, and wired dynamic cut label `P${id+1}`.
  - Updated `src/actors/timelineActors.js`:
    - Panel 5 slipper finishes rolling onto flat `Landing_2` (`0.12, 5.015, -48.10`), settling flat on its side (`Euler(π/2, 0.55, 0)`) without touching Panel 3's trajectory.
    - Trimmed `running_to_turn` start (`0.32s`) on `Landing_2`, trimmed `edge_slip` (`0.38–1.88s`, `1.50s`) to remove the standing lead-in/trailing rise so she's mid-trip on cut, then immediately plays `walking_turn_180` (`+165.7° → 0°`) into `slow_run`, with `groundByToes()` eliminating `edge_slip`'s `+12 cm` floating.
    - Prince uses the new treadmill `standard_run.fbx` (`2.000s`, 4 strides, `4.23 m/s` measured dynamically via `measureClipStrideSpeed()`) instead of the hardcoded `0.80s` / `3.05 m` cycle length (fixing the `2.77×` hyper-speed leg motion), descending at `3.20 m/s`.
  - Updated `src/camera/shots.js`:
    - Panel 5: slipper close-up (`near=0.08`, FOV `50→20` zoom in, `2.0s` hold, `20→50` zoom out), medium glance-back shot, cut to Cinderella's POV of Prince arriving at top of stairs.
    - Panel 6: cut to front view of Cinderella reaching (`edge_slip` → `walking_turn_180`) with carriage framed behind her, cut to Prince descending with `180°` swing around his `+X` side into an over-the-shoulder view.
  - Verified `npm run build` passes cleanly (`dist/index.html` and `dist/viewer.html`).

- **Session 5 (Panel 4 built, awaiting browser visual check; Panels 1–3 & 5–6 content untouched):**
  - Created `src/lighting/passageScene.js`: measured `castle_passage.glb` at `scale = 1.0` (`1 u = 1 m`, West Leg `X:[-2.80, 4.33] Z:[-3.22, 6.11]`, Long Hall `X:[-2.80, 28.11] Z:[-3.22, 1.48]`, carpet `X:[3.14, 23.36] Z:[-2.63, 0.94]`), upgraded all 66 unlit materials to lit PBR, added warm flickering candlelight + directional shadow key, and isolated passage collision helpers.
  - Updated `src/timeline/panels.js`: Panel 3 ends at `29.2s` (mid-air slipper tumble peak `+0.21 m`), Panel 4 `29.2–35.2s` (`6.0s`, `implemented: true`), Panels 5–12 shifted `+1.2s` (`ACTIVE_DURATION = 54.0s`, `TOTAL_DURATION = 109.0s`).
  - Loaded `castle_passage.glb` in `src/main.js` with clean courtyard↔passage visibility/lighting/fog switching for Panel 4.
  - Added Panel 4 Prince choreography in `src/actors/timelineActors.js`: West Leg `standard_run` → `running_right_turn` (`90°` right onto red carpet `Z = -0.85`) → `standard_run` east down carpet (`4.09 m/s`), clamped inside L-shaped corridor via `resolvePassageXZ()`, and shifted Panels 5–6 timings by `+1.2s` (Panel 5 picks up mid-air `+0.21 m` slipper tumble).
  - Added Panel 4 camera in `src/camera/shots.js`: follows behind Prince into the right turn (`0–2.95s`), then cuts in front going backward down the candlelit corridor with subtle pure-time handheld shake (`2.95–6.0s`), clamped via `resolvePassageCamera()`.
  - Verified `npm run build` passes cleanly (`dist/index.html` and `dist/viewer.html`).

## Next
- **Panel 4 revisions (requested, to do later):**
  - Camera starts inside the Prince's model — violates collision rule; push the starting camera further back.
  - Ensure Prince is already running right when Panel 4 starts, and start `running_right_turn` earlier so its frames align smoothly with `standard_run`.
  - Immediately after `running_right_turn` ends, cut/switch the camera to in front of the Prince (moving backward) during `standard_run` so the closed far end (no open door) isn't shown.
  - Passage lighting is too white / too bright — make it noticeably warmer / more golden-yellow candlelight.
- Browser visual check of Panel 4 (`P4`) and P3→P4→P5 mid-air slipper cut; then proceed to Panels 7–12.

## Known problems
- Cinderella's tucked skirt still passes through the carriage floor without the cabin clip (`cabinClip.js` added, not yet browser-checked).
- Horses are placed right in front of the carriage but not yet visibly hitched with shafts/harnesses.
- Slipper model is heavy (357k triangles; bounds cached for runtime clamping).
- Castle passage scale, material upgrade (66 unlit mats), and orientation are not set up yet (Session 4).