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

## Next
- Visually verify updated Panel 2 pace (`~3.17 m/s`), treadmill `slow_run.fbx`, and Play/Pause UI (`npm run dev`).
- Test `cabinClip.js` (`K` seats Cinderella, `B` shows outline) and tune `CABIN`.
- **Session 4 (Panels 4–6):**
  - Panel 4 (`30–34s`, may extend if needed): scale/light `castle_passage.glb`, upgrade all 66 unlit materials, run Prince along L-shaped carpet using `standard_run` + `running_right_turn` with warm candlelight and back→front handheld camera.
  - Panel 5 (`34–39s`): slipper finishes tumbling and settles **flat on its side** on `Landing_2` (`y = 5.01`); close-up FOV zoom in (`50 → 20`), hold `2s`, zoom out; Cinderella glances back (`run_look_back`), starts back, cuts to Prince at top of stairs.
  - Panel 6 (`39–48s`): Prince crosses forecourt (`standard_run` → `walk_to_stop` / `goalkeeper_idle`), camera swings `180°` over-the-shoulder; Cinderella turns `180°` (`walking_turn_180` / `running_to_turn`) and flees down stairs while Prince gives chase (`descending_stairs`).

## Known problems
- Cinderella's tucked skirt still passes through the carriage floor without the cabin clip (`cabinClip.js` added, not yet browser-checked).
- Horses are placed right in front of the carriage but not yet visibly hitched with shafts/harnesses.
- Slipper model is heavy (357k triangles; bounds cached for runtime clamping).
- Castle passage scale, material upgrade (66 unlit mats), and orientation are not set up yet (Session 4).