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

- **Session 6 (Panels 4–7 fixed/built and visually verified via browser screenshots):**
  - Updated `AGENTS.md` with the **Panel work rules** section.
  - **Panel 4 (`29.2–35.2s`, `src/lighting/passageScene.js`, `src/actors/timelineActors.js`, `src/camera/shots.js`):**
    - Pulled start/end from `getPanelById(4)`.
    - Started Prince at local `z = 3.00` (previously `5.20`, where `resolvePassageCamera` clamped the camera onto him), keeping the follow camera `≥ 2.3 m` behind; started mid-stride at full `standard_run` on frame 0 and matched run speed directly to measured `princeStrideInfo.strideSpeed`.
    - Blended `running_right_turn` smoothly both into and out of `standard_run`, then **cut immediately** at `p4RunStart` to the symmetrical carpet-centered front backward-tracking camera with subtle pure-time handheld shake (closed far east wall never shown).
    - Re-tuned `passageScene.js` from pale/bright orange to warmer golden-yellow candlelight (`ambient 0x3f2e12/0.30`, `hemi 0xffd06e/0.34`, `key 0xffd480/0.44` with widened frustum, dimmer golden chandelier lights, subtle `princeFollowLight 3.8`, crisp cool blue windows, and moody fog `0.029`).
    - Visually verified screenshots at `29.3`, `29.9`, `30.6`, `32.5`, and `35.1`.
  - **Panels 5 & 6 (`35.2–46.0s` and `46.0–54.0s`, `src/actors/timelineActors.js`, `src/camera/shots.js`):**
    - Pulled start/end from `getPanelById(5)` and `getPanelById(6)`.
    - Panel 5: slipper settles on `Landing_2` (`slipperIntensity` lowered to `2.6–3.2` for crisp contrast); FOV `50 → 20` with `2.0s` hold; brisk ease-out zoom-out + camera pull-back and up (`wide (1.6, 12.6, -27.5)`) so the whole long staircase is visible as Cinderella notices, glances back, and starts back for the slipper; **cut** to Prince arriving at top of stairs (`43.2–46.0s`).
    - Panel 6 reordered to exact sequence: (1) `46.0–48.5s` continues from P5 final frame, follows Prince to stop at top lip (`-68.6`), swings `180°` into OTS view with Cinderella far below; (2) `48.5–50.0s` **cut** to Cinderella front view (golden carriage behind) reaching & almost slipping (`edge_slip` trimmed); (3) from `50.0s` she turns `180°` (`walking_turn_180`) and runs down at matched `slow_run` stride speed without picking up the slipper; (4) Prince follows at `51.0s`, reaching `z = -59.0` at `54.0s` (well above slipper at `-48.10`).
    - Visually verified screenshots at `37.5`, `40.8`, `44.5`, `47.0`, `48.3`, `49.5`, `50.5`, and `53.8`.
  - **Panel 7 (`54.0–64.0s`, `src/timeline/panels.js`, `src/main.js`, `src/actors/timelineActors.js`, `src/camera/shots.js`):**
    - Marked Panel 7 `implemented: true` and updated `ACTIVE_DURATION = 64.0`.
    - Removed the `Math.min(-26.5, ...)` clamp; Cinderella runs seamlessly from Panel 6 down to the foot of the stairs (`z = -25.0`), curves around the carriage rear to the real animated door side (`Door_Right_Front`/`Door_Right_Rear` on local `+X` = world `+Z` facing the fountain, `z ≈ -19.75`), climbs in (`walking_up_the_stairs`), ducks (`standing_to_crouch`), and sits (`sitting`).
    - Passed `carriage.clips`, `cabinClip`, and `setSkirtTuck` into `createTimelineDirector` so `DoorsOpen` → `DoorsClose`, `cabinClip`, and skirt tuck all run purely from timeline time (keeping `K` as manual override). Zero blue dress outside the carriage.
    - Prince continues descending from `-59.0` and slows to a stop at `z = -50.6` (`2.5 m` above the slipper).
    - Camera continues from Panel 6's exact final frame, dives low (`y = 0.94`, below rim top `1.00`), visibly hits the fountain rim (`0, -11.45, r = 6.9`) with damped jolt, stops `0.5s`, slides around the rim keeping transparent water/jets in frame, cuts briefly to the Prince on the stairs (`58.6–59.8s`), then cuts back to the open/closing carriage doorway (`59.8–64.0s`).
    - Visually verified screenshots at `54.1`, `56.0`, `56.8`, `58.2`, `59.2`, `60.4`, and `63.8`.
  - `npm run build` passed cleanly.

- **Session 7 (Panels 3–7 camera POV & motion matched to reference capture `23-08-31.mp4`, visually verified):**
  - Updated `src/camera/shots.js` (keeping pure-time determinism, panel bounds from `src/timeline/panels.js`, exact non-cut handoffs, and Panel 7 fountain rim collision):
    - **Panel 3 (`20.0–29.2s`):** Sweeps on a curved `+X` arc from Panel 2's end frame into a dynamic low-angle front/3-4 tracking shot (`2.15, cy+0.92, cz+3.65`, FOV `44`) with `15°` Dutch roll on stumble, then cuts to a tighter low step-level slipper close-up (`FOV 35→31`, `near=0.08`).
    - **Panel 4 (`29.2–35.2s`):** Tighter lower rear follow behind Prince's stride (`distBack 2.08→2.38`, `y 0.68→1.02`) through the right corner turn, cutting to a symmetrical lower front-on hero tracking shot (`y 1.28`, `FOV 50→44`) dead-center on the red carpet.
    - **Panel 5 (`35.2–46.0s`):** Low angled slipper settle close-up (`FOV 50→20`, `2.0s` hold, quick `20→50` zoom-out) → cuts to a side-front medium close-up of Cinderella glancing back (`running_to_turn`) with the lost slipper visible on `Landing_2` → cuts to a symmetrical wide shot looking straight up the lamp-lined grand staircase as Prince bursts into the top arch.
    - **Panel 6 (`46.0–54.0s`):** Continues seamlessly from Panel 5's final frame, dollies up the stairs & swings `180°` behind Prince into an OTS view → cuts to a front-facing low medium shot of Cinderella with the golden carriage, white horses, fountain, and gate arch centered directly behind her → cuts to a symmetrical view right behind/above the golden carriage roof crown looking straight up the staircase as she races down toward us.
    - **Panel 7 (`54.0–64.0s`):** Continues from Panel 6's exact final frame, sweeps cleanly past the carriage/fountain to hit the south-east fountain rim lip (`hitAngle 0.42`, `hitY 1.16`, clear of lamp posts) with damped jolt, `0.5s` stop, and slide → cuts to an angled 3/4 side-front shot of the Prince descending the stairs → cuts to a wider boarding view across the open golden doorway (`2.65, 1.88, -18.85`, FOV `43`) gliding to a clear window profile close-up (`1.65, 1.72, -19.45`, FOV `39`) as Cinderella sits inside.
  - Rebuilt cleanly with `npm run build` and visually verified screenshots across Panels 3–7 (`t = 22.5, 26.3, 27.8, 29.6, 32.5, 38.0, 41.0, 42.5, 44.8, 48.2, 49.3, 52.0, 56.8, 59.2, 60.6, 63.6`) with zero console errors.

- **Session 8 (Panels 3–7 deeper motion & POV match to Google Drive reference video, lizard-men cuts skipped; visually verified):**
  - Accessed and analyzed the full 45.4s reference capture (`1DTLC2vPeyoqZcYiHi8ela9GK4DNXFkOd` / `23-08-31.mp4`) frame-by-frame via contact sheets, skipping the footman/coachman lizard-man shots (`18.0–18.6s`, `28.8–29.4s`).
  - `src/lighting/passageScene.js`: lowered `PASSAGE_BOUNDS.minCamY` from `0.55` to `0.28` so the Panel 4a boots-height follow camera stays safely above the floor without clamping.
  - `src/actors/timelineActors.js`:
    - Panel 5: Cinderella now eases forward/decelerates (`-46.85 → -46.20`) during her glance-back realization instead of standing frozen on `Landing_2`.
    - Panels 6–7: adjusted `p6PrinceFollowStart` to `52.8s` (`2.75 m/s`) and `p7PrinceStopT` to `59.7s` so the Prince is actively sprinting downhill through the entire `58.6–59.8s` tracking cut before braking cleanly at `-48.95` above the slipper.
  - `src/camera/shots.js`:
    - Panel 3a (`20.0–26.65s`): lower, closer front-3/4 shot (`1.05, cy+0.64, cz+3.05, fov=46`) with subtle stride shake + `15°` Dutch roll on stumble; Panel 3b diagonal step-edge slipper close-up (`fov=34→30, near=0.08`).
    - Panel 4a (`29.2–~30.6s`): super-low boots/calf-height side-rear follow (`y=0.36→0.78, distBack=1.78→2.25, latOffset=-0.36→0, near=0.25`) hugging Prince's stride across the checkered floor.
    - Panel 4b (`~30.6–35.2s`): symmetrical dead-center wide corridor front shot starting much further down the hall (`ahead=11.6→2.75, y=1.12, fov=52→45`) so he charges from small in the distance straight toward the lens.
    - Panel 5b (`40.35–41.8s`): tightened waist-up side-front profile (`1.55→1.45, cy+1.24→1.28, cz-0.28→-0.52, fov=36→34`) so Cinderella's face glancing back reads clearly; Panel 5c/d dead-center symmetrical (`x=0.0, y=3.55, fov=44→41`).
    - Panel 6b (`48.5–50.0s`): raised slightly (`0.12→0.08, 6.54→6.38, -49.75→-49.40, fov=39→36`) keeping the golden carriage, white horses, fountain, and gate arch symmetrically framed behind her.
    - Panel 6c (`50.0–54.0s`): replaced static hold with the signature vertical crane drop behind the golden carriage crown (`y=5.35→3.92, z=-18.55→-19.25, fov=44→42`), stopping cleanly so the finial frames Cinderella from below without overlapping her dress; exact handoff into Panel 7 (`54.0s`).
    - Panel 7: kept fountain rim impact/stop/slide; shifted Prince stairs cut to a tighter diagonal 3/4 tracking shot (`3.45→3.30, py+1.16, pz+2.05→1.75, fov=36`); centered the seated carriage window shot straight-on (`0.88, 1.64, -19.55, target=(0.22, 1.56, -21.55), fov=38`) so Cinderella's profile sits cleanly inside the open golden oval window.
  - Rebuilt with `npm run build` and visually verified screenshots at `t=23.5, 27.8, 29.5, 31.0, 34.2, 40.8, 44.6, 49.2, 49.7, 50.8, 53.8, 54.1, 56.8, 59.1, 60.5, 63.5` with zero console errors.

- **Session 9 (Panel 7 window shot and seating; awaiting browser visual check):**
  - `src/camera/shots.js` (manual edits): oval window shot (`59.1–64.0s`) changed to a straight, level view: camera `(0.00, 1.90, -18.80)`, target `(0.00, 1.90, -21.70)`, `fov = 26`. The Panels 8–12 hold frame uses the same values.
  - The fountain rim sweep and hit described in Sessions 6–8 is no longer in the Panel 7 camera.
  - `src/actors/timelineActors.js`: replaced the climb-in, crouch and seated phases with one phase. At `59.1s` Cinderella is already inside and sits down over `1.2s` (`standing_to_crouch` blended into `sitting`). Seat local position `(0.06, 0.274, 0.0)`: slightly forward and centred in the window. Syntax check passed; `npm run build` not run.

- **Session 10 (Stair scenes matched to `revisi.mp4` + Panel 4 revisions; built & visually verified):**
  - Downloaded and inspected `revisi.mp4` (`1fstGIjenbTjEk0mK2haeZTl7r8hjswE5`, `2878×1582`, `30 fps`, `54.50s`) via contact sheets and full-resolution key frames (`20s–54.5s`).
  - `src/camera/shots.js` — matched all stair-scene POVs to `revisi.mp4`:
    - **Panel 3a (`20.0–26.65s`):** Elevated `+X` diagonal tracking shot (`3.35, cy+1.48, cz+3.25`, `fov 52→48`, `15°` Dutch roll on stumble) looking across the stairs toward the `-X` balustrade and arched colonnade; **Panel 3b:** diagonal `+X` slipper close-up (`sx+1.18→0.98, sy+0.32→0.24, sz+0.56→0.42`, `fov 38→33`, `near=0.08`).
    - **Panel 5a:** landing slipper close-up showing horizontal `-X` balustrade and rising `Stairs_Flight3` (`sx+1.65→1.40`, zoom `50→20→50`); **Panel 5b:** wider elevated `+X` diagonal shot (`3.15→2.85, cy+1.52→1.48, cz+2.05→1.75`) showing Cinderella, the lost slipper, and Flights 3–4; **Panel 5c/5d:** symmetrical wide shot from `Landing_2` edge (`0.0, 6.70, -48.60`) looking straight up Flight 3, Landing 3, Flight 4, and the Arch as Prince arrives.
    - **Panel 6a:** exact handoff from Panel 5's end pose, dollies up and swings `180°` around Prince's `+X` side into right-side OTS (`theta → π - 0.31`); **Panel 6b:** elevated centered front shot (`0.05→0.0, cy+1.98→1.88, cz-3.35→-3.55`) framing the golden carriage, white horses, fountain, and gate arch behind Cinderella; **Panel 6c:** seamless rear stairs follow down toward the carriage/fountain/gate.
    - **Panel 7a:** continues seamlessly from Panel 6c's exact end pose; **Panel 7b (`57.9–59.1s`):** matched diagonal `+X` stairs angle (`3.35→3.15, py+1.48, pz+3.05→2.75`, `fov 46`) for Prince sprinting down the stairs. Panel 7's oval window shot (`59.1–64.0s`) left untouched.
  - **Panel 4 revisions (`29.2–35.2s`):**
    - `src/actors/timelineActors.js`: moved Prince start to `p4StartZ = 2.65`, `p4TurnEntryZ = 1.05` so `running_right_turn` starts earlier (`~0.38s` into Panel 4) with `startPhase = 0.36`, `blendIn = 0.18s`, `blendOut = 0.16s` so Prince is already mid-stride on frame 0 and blends cleanly into/out of the turn.
    - `src/camera/shots.js`: pushed follow camera back clear of Prince's model (`distBack 2.75→2.95`, `y 1.18→1.24`, `near 0.5`, clamped inside `westLeg.maxZ - 0.45 = 5.66`), cutting immediately after `running_right_turn` ends to the symmetrical front backward-tracking shot (`ahead 9.8→2.85`, missing door at `Z = 6.11` never shown).
    - `src/lighting/passageScene.js`: dimmed and warmed the passage candlelight to amber-gold (`ambient 0x3a2408/0.22`, `hemi 0xffb838/0.24`, `key 0xffb942/0.28`, chandeliers `0xffa726` at `5–9` with decay `1.85`, `princeFollowLight 0xffbc4a/2.1`, fog `0x140c03/0.036`).
  - Rebuilt (`npm run build` passed in `2.75s`) and visually verified 20 screenshots via browser (`t = 22.5, 26.5, 28.0, 29.26, 29.6, 30.0, 30.5, 32.5, 35.0, 38.0, 40.1, 41.0, 42.2, 44.6, 47.2, 48.4, 49.3, 51.8, 55.5, 58.5`) with zero console errors.

- **Session 11 (Panel 4 +20% lighting, Panel 6 direct cut, original carriage-crown POV restored; built & visually verified):**
  - `src/lighting/passageScene.js`: boosted all Panel 4 candlelit interior lights by ~20% while keeping the exact warm amber-gold palette (`ambient 0.26`, `hemi 0.29`, `key 0.34`, chandeliers `6.0–10.8`, `princeFollowLight 2.5`).
  - `src/timeline/panels.js` & `src/actors/timelineActors.js`: removed the `2.5s` Panel 6 Prince OTS zoom/turn shot (`p6PrinceOtsEnd = p6Start = 46.0s`); shifted Panel 6 to `46.0–51.5s` (`5.5s`) and Panels 7–12 by `-2.5s` (`ACTIVE_DURATION = 61.5s`, `TOTAL_DURATION = 106.5s`). Panel 6 now cuts straight to Cinderella reaching/almost slipping (`46.0–47.5s`), turns `180°` (`47.5–48.233s`), and runs down (`48.233–51.5s`), while Prince chases at `50.3s` (`1.2s` before `p7Start`).
  - `src/camera/shots.js`: removed the `46.0–48.5s` Prince OTS zoom/turn branch so Panel 6 cuts directly to Cinderella's elevated front view, and restored the original carriage-crown crane-drop POV for Panel 6c (`47.5–51.5s`, `y: 5.45→3.35, z: -18.55→-19.10`) seamlessly continuing into Panel 7a (`51.5–55.4s`, `y: 3.35→2.48, z: -19.10→-19.45`).
  - Rebuilt (`npm run build` passed in `3.28s`) and visually verified 10 screenshots (`t = 29.26, 32.5, 45.8, 46.2, 47.0, 47.8, 49.5, 51.5, 53.5, 56.0`) with zero console errors.

- **Session 12 (Panel 7 sitting alignment fixed + Panel 8 carriage departure built & visually verified):**
  - **Panel 7 sitting alignment (`src/actors/timelineActors.js`):** Replaced the deep-bowing `standing_to_crouch` blend (which threw Cinderella's head forward-left before snapping upright) with a smooth upright `holding_idle → sitting` transition over `1.15s`, compensating `pelvis` local XZ offset continuously against `sitting` so her torso lowers straight down onto the exact seated coordinate `(0.06, 0.274, 0.0)` with zero back→front drift or window-edge clipping.
  - **Panel 8 (`61.5–71.5s`, `10.0s`, `implemented: true`, `ACTIVE_DURATION = 71.5s`, `TOTAL_DURATION = 108.5s`):**
    - Matched reference video `Cinderella running scene ( escape from the palace) - YouTube - Google Chrome 2026-12-29 17-11-06.mp4` (`6.0–14.0s`) and `docs/refs/panel08_carriage_leaving.png` (skipping the Cinderella window-peek beat).
    - `src/actors/timelineActors.js`: added a parallel `carriageDriveMixer` so the 4 `Wheel_*` meshes spin proportionally to travel distance without interrupting the closed `Door_Left_*` state; built `panel8Curve` (`CatmullRomCurve3`) sweeping cleanly from `(0, 0, -21.7)` counter-clockwise around the west side of `Fountain_Basin` (`r >= 10.6 m`, clearing all `LampPost_fountain*` at `r = 7.57`), then exiting dead-center through the open iron gate (`±4.39`) onto `Long_Road` (`z = 42`). Both white horses gallop `3.8 m` ahead (`Run_Gallop`) offset `±0.85 m` laterally along the spline tangent; Cinderella stays seated inside with `cabinClip` + skirt tuck active.
    - `src/lighting/courtyardLighting.js`: added optional `carriagePos` so the warm practical fill lights (`carriageWarmFill`, `carriageSideFill`) follow the departing carriage and keep the white horses ivory-lit.
    - `src/camera/shots.js`:
      - **Beat 8a (`61.5–63.9s`):** Exact handoff from Panel 7's oval window frame `(0, 1.90, -18.80)`, widening (`fov 26→46`) and tilting up as the carriage pulls away `-X` to reveal the grand staircase and Prince watching from `Landing_2`.
      - **Beat 8b (`63.9–68.2s`):** Elevated wide fountain-circle shot (`0.8→2.2, 10.4→9.6, -31.8→-28.0`, `fov 50→46`) tracking the golden carriage and white horses circling cleanly around the fountain rim.
      - **Beat 8c (`68.2–71.5s`):** Dramatic low gate-side exit shot (`4.45→4.15, 2.25→2.45, 19.0→19.8`, `fov 48→52`) as the horses and carriage roar out through the open iron gate and speed down the lantern-lined road.
  - Rebuilt (`npm run build` passed in `3.06s`) and visually verified screenshots across Panel 7 (`t = 56.7, 57.1, 57.4, 57.8, 61.0`) and Panel 8 (`t = 62.0, 63.0, 63.8, 64.5, 66.0, 67.5, 68.8, 70.0, 71.2`) with zero console errors.

- **Session 13 (Panel 8b static fountain POV & Panel 8c tight front→back pan; built & visually verified):**
  - `src/camera/shots.js`:
    - **Beat 8b (`63.9–68.2s`):** Locked-off static dead-center symmetrical fountain shot (`pos = (0.0, 6.8, -33.2)`, `target = (0.0, 1.85, -10.8)`, `fov = 52`) matching the uploaded fountain reference picture while the white horses and golden carriage circle cleanly around the right side of the fountain toward the gate.
    - **Beat 8c (`68.2–71.5s`):** Tight telephoto side-profile pan on the `-X` side (`pos.x = -4.55`, `camZ = max(15.6, car.z + lerp(4.6, -1.2, u))`, `fov = 36→40`, `near = 0.5`) so horses travel left→right across the frame against the iron gate bars, panning smoothly from the front (galloping white horses, Picture 2) to the rear of the golden carriage (Cinderella seated in the oval window + ornate rear golden wheel, Picture 3).
  - Rebuilt (`npm run build` passed in `2.86s`) and visually verified 7 screenshots (`t = 64.2, 66.0, 67.5, 68.4, 69.4, 70.4, 71.4`) with zero console errors.

- **Session 14 (Pre-Panel 9/10 revisions across Panels 1–2, 5–6, 8 & mounted soldier; built & visually verified):**
  - **Panel 1 / Panel 2 start (`src/actors/timelineActors.js`):** Removed the `7.0–7.4s` `holding_idle` stand by changing `p2RunStart` from `7.4` to `7.0` and adding a `0.25s` mid-stride `slow_run` phase offset (carried seamlessly into Panel 3), with palace doors starting to open at `6.2s` (`smoothstep(6.2, 8.4, t)`). Cinderella is now already mid-stride running from the exact first frame she appears on camera.
  - **Panel 5→6 Prince arrival (`src/actors/timelineActors.js`, `src/camera/shots.js`):** Matched `docs/refs/panels5-6.mp4` (`00:05+`) by setting `p5PovStart = p5GlanceEnd` (`41.8s`, eliminating the `1.4s` empty-staircase wait), starting the Prince right inside the visible archway mouth (`z = -71.2` instead of `-76.8`) so he is already arriving on the cut frame, braking smoothly into `walk_to_stop` (`-69.15 → -68.6`), and tightening the symmetrical staircase FOV slightly (`45→42`).
  - **Panel 8 horse gallop speed (`src/actors/timelineActors.js`):** Replaced distance-scaled `gallopT = carriageDist * 0.42` (~3–4× fast-forward) with exact real-time `gallopT = Math.max(0, t - p8Start)` so both white horses play `Run_Gallop` at their original `1.0×` clip speed.
  - **Mounted soldier hidden until Panel 11 (`src/main.js`, `src/actors/timelineActors.js`):** Set `soldier.visible = false` on load, changed the evaluator visibility rule to `!inPassage && ctx.panel.id >= 11`, and gated `soldierEntry` animation updates behind `t >= p11Panel.start` so the mounted soldier no longer appears in the courtyard before Panel 11.
  - Rebuilt (`npm run build` passed in `1.56s`) and visually verified 10 screenshots (`t = 2.0, 6.5, 7.0, 7.3, 41.9, 42.6, 44.5, 46.2, 64.5, 69.5`) with zero console errors.

- **Session 15 (Panels 9 & 10 built & visually verified; Panels 1–8 untouched):**
  - `src/timeline/panels.js`: set `implemented: true` on Panels 9 (`71.5–83.5s`, `cutAtEnd: true`) and 10 (`83.5–91.5s`); updated `ACTIVE_DURATION = 91.5s`.
  - `src/lighting/courtyardLighting.js`: added optional `slipperLightOffset` param to `updateAtTime()` so Panel 9's specular sparkle gently orbits around the crystal slipper and Panel 10 illuminates the held slipper cleanly.
  - `src/actors/timelineActors.js`:
    - **Panel 9a (`71.5–81.2s`):** Slipper stays settled on `Landing_2` (`0.12, 5.015, -48.10`); orbiting `slipperLight` lowered to `1.8` so crystal glints pop cleanly against the stone without bleaching it; Prince placed at `z = -51.35` to compensate for `walk_to_stop`'s baked `+1.45 m` local Y hips offset (left untouched for P1–P8) so his body stays completely clear of the entire 360° orbit.
    - **Panel 9b (`81.2–83.5s`):** Plays `picking_up` into its lowest crouch (`0.35 → 2.85s`) from a rear-3/4 blind spot right before the Panel 10 cut.
    - **Panel 10 (`83.5–91.5s`):** Blind-spot reveal with Prince standing upright in `goalkeeper_idle` (`z = -48.55`), holding the glass slipper horizontally in world space (composed quaternion from `mixamorigLeftHand`/`mixamorigRightHand` midpoint + `(0.01, 0.045, 0.055)`) with full side-profile bridging cleanly across both gloved hands (zero permanent reparenting so backward seeking restores it to `Landing_2`).
  - `src/camera/shots.js`:
    - **Panel 9a (`71.5–81.2s`):** Steep overhead 360° orbit (`r = 0.90 m, h = 2.08 m, fov = 40°, near = 0.25`, distance `~2.27 m` matching `docs/refs/panel09_slippers_orbit_scene.png`).
    - **Panel 9b (`81.2–83.5s`):** Rear-3/4 blind-spot shot framing the full `picking_up` crouch silhouette cleanly clear of the HUD.
    - **Panel 10 (`83.5–91.5s`):** Front torso-up medium shot (`fov = 38 → 26`) zooming slowly onto the held glass slipper (`83.5–87.2s`), then tilting upward to Prince's chest/shoulders-up portrait looking toward the departed carriage (`87.2–91.5s`, `fov = 26 → 28`, generous headroom). Hold pose updated for Panels 11–12 placeholder.
  - Rebuilt (`npm run build` passed in `1.70s`) and visually verified Panel 8 regression (`71.4`), Panel 9 orbit (`71.8, 74.2, 76.5, 78.8`), Panel 9b `picking_up` (`81.8, 83.2`), Panel 10 (`83.8, 86.8, 89.0, 91.2`), and backward seek (`91.2 → 75.0`) with zero console errors.

- **Session 16 (Pre-Panel 11/12 revisions across slipper landing, Prince stair-edge stop, and Panel 9 orbit/pick-up; built & visually verified):**
  - **Slipper flat-on-side landing & zero floating (`src/effects/slipper.js`, `src/actors/timelineActors.js`):** Replaced the 8-corner AABB floor-clamping bounds (which floated the side-lying slipper by `3.46 cm`) with extremal real-mesh support vertices sampled along 220 Fibonacci sphere directions (`<0.5 mm` accuracy at any angle). Replaced the `XYZ` Euler rest pose (which tipped the shoe up to `0.175 m` height) with a world-composed flat-side quaternion (`Ry(0.55) * Euler(-6°, 0, -12°) * Rx(+90°)` → height `0.1065 m`, ball/heel cup/heel tip resting flush on `Landing_2`).
  - **Prince exact hips-offset compensation & stair-edge position (`src/actors/timelineActors.js`):** Dynamically measured `mixamorigHips` world Z offsets for `standard_run`, `walk_to_stop`, and `picking_up`, plus the lowest hand-contact timestamp inside `picking_up` (`princePickTouchT`). Placed Prince's actual body at `z = -70.25` (flat edge right behind `Stairs_Flight4` lip `-70.00`) in Panel 5d–6 (`0:44`), and chased smoothly to stop at `z = -49.25` (cleanly `1.15 m` behind the slipper at `-48.10`) through Panels 7–8 with zero jump into Panel 9.
  - **Panel 9 shortened 4.0s orbit & contact cut (`src/timeline/panels.js`, `src/camera/shots.js`, `src/actors/timelineActors.js`):**
    - Updated Panel 9 to `71.5–77.2s` (`5.7s`, `cutAtEnd: true`), shifted Panel 10 to `77.2–85.2s`, Panel 11 to `85.2–95.2s`, Panel 12 to `95.2–102.2s` (`ACTIVE_DURATION = 85.2s`, `TOTAL_DURATION = 102.2s`).
    - **Beat 9a (`71.5–75.5s`, `4.0s`):** Full 360° orbit around the grounded slipper — Prince stops further back at `z = -49.55` with a steeper initial orbit (`r = 0.72, h = 1.92, fov = 34`) so his boots stay completely out of frame from `71.5s` through `~74.7s`. During the final quarter (`74.38–75.5s`), the camera lowers/widens (`r = 1.24, h = 0.86, fov = 42`) while playing live `walk_to_stop` (`0.35 → 1.6s`) across `-49.55 → -48.85` so his boots visibly step in one by one right behind the slipper.
    - **Beat 9b (`75.5–77.2s`, `1.7s`):** Unhurried `picking_up` reach (lengthened from `0.9s` with gentle ease-in-out timing) from a pulled-back side/rear-3/4 shot (`fov 46→42`) keeping Prince's full head-to-boots silhouette and slipper cleanly framed, cutting straight to Panel 10 right as his left hand touches the slipper.
    - **Panel 10 rise transition (`77.2–78.65s`):** Blended `kneel` (`0.42 → 1.0`, lowest hips pose sampled dynamically) into `goalkeeper_idle` over `1.45s` while keeping the slipper cradled between both gloved hands, so the cut reveals Prince rising smoothly from a slight kneel to standing upright (`pos.z` widened slightly to `2.42`, `fov 42 → 26`).
  - Rebuilt (`npm run build` passed in `2.14s`) and visually verified screenshots across `t = 37.2, 38.5, 44.0, 45.8, 56.0, 71.4, 71.8, 73.0, 74.2, 74.4, 74.9, 75.4, 75.8, 76.5, 77.16, 77.24, 77.6, 78.0, 78.6` with zero console errors.

## Next
- Build Panels 11 & 12 (mounted soldiers chase, ending) and run a full continuous playback check (`0 → 102.2s`).

## Known problems
- Panel 7 has no scripted camera collision since the fountain shot was removed. `AGENTS.md` and the rubric still require a visible collision.
- Note: the browser verifier's `webview_browser` sandbox does not expose `page.evaluate` / direct `window.__courtyard.seek(t)` calls, so verification seeking used the UI timeline slider (`input[type="range"]`, `step=0.02`).
- Horses are placed right in front of the carriage but not yet visibly hitched with shafts/harnesses.
- Slipper model is heavy (357k triangles; bounds cached for runtime clamping).
- In `carriage_door.glb`, only the right-side doors (`Door_Right_Front`/`Door_Right_Rear`) are animated; with the carriage facing `-X`, that side faces `+Z` (the fountain) rather than the stairs (`-Z`), so Cinderella rounds the rear to board through the real animated doorway.