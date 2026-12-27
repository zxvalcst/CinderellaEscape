# Progress

## Done
- **Session 1:** Set up Vite (`^6.2.0`) + Three.js (`^0.174.0`) with multi-page build (`index.html` placeholder + `viewer.html`).
- Built shared asset manifest (`src/core/assetManifest.js`) and GLB/FBX loaders (`src/core/loaders.js`) that name Mixamo animation clips after their filenames.
- Added static binary inspector (`scripts/inspect-assets.mjs`, `npm run inspect:assets` → `scripts/static-asset-report.json`) and live runtime inspector (`src/viewer/inspector.js`).
- Built interactive Model & Animation Viewer (`viewer.html`, `src/viewer/main.js`, `src/viewer/styles.css`) with playback/seek/speed/loop/bind-pose controls, Grid/Axes/Bounding Box/Skeleton/Wireframe/2-Side helpers, Studio/Night light presets, `near=1` vs `near=0.01` toggle, Fit-Check overlay (Cinderella × carriage with x-ray & open door), and Full Audit JSON/MD export.
- Audited all 26 files (109.33 MB, 10 models, 0 load errors) both statically and live in the browser. Full findings documented in `docs/asset_report.md`.
- Verified `npm run build` passes cleanly (`dist/index.html` and `dist/viewer.html`).

## Next
- Resolve the 4 broken Cinderella FBX animations (`edge_slip`, `run_look_back`, `running_to_turn`, `walking_turn_180`) before animating Panels 2–6.
- Decide unified scene scale (e.g. meters: horses `1×`, Mixamo chars `~0.01×`, carriage `~3.0–3.5×`, slipper `~0.15×`, courtyard & passage scaled to match) and convert `castle_courtyard.glb` & `castle_passage.glb` unlit `MeshBasicMaterial`s to lit `MeshStandardMaterial`s so rubric lighting/shadows work.
- Begin Session 2: core scene assembly, unified scale, lighting, and collider debug view.

## Known problems
- **4 Cinderella FBX clips incompatible (`mixamorig*` vs `custom` 66-bone rig):** `edge_slip` (`0/53`), `run_look_back` (`0/53`, root ΔZ `418.63`), `running_to_turn` (`1/54`), `walking_turn_180` (`1/54`).
- **Cinderella dress clips inside carriage:** Her rigid bell skirt is nearly as wide as she is tall (`148.38 × 154.94 × 146.77`), wider than the carriage cabin interior even when scaled down to fit cabin height (`0.588 × 0.918 × 0.981` outer bounds). Needs skirt compression/mesh swap once seated.
- **Scale mismatch across assets:** Mixamo FBX in cm (`~155–168`), horses in m (`~1.85`), carriage tiny (`0.92`), slipper giant (`1.90`), courtyard huge (`591 × 266 × 591`, `min.y = -54.24`), passage (`67.5 × 38.3 × 72.4`).
- **Unlit environment materials:** `castle_courtyard.glb` (70/79) and `castle_passage.glb` (66/66) use `KHR_materials_unlit` (`MeshBasicMaterial`), which ignores lights and shadows.
- **Carriage clips split across 3 redundant ~10.7 MB GLBs:** `carriage_door.glb` (doors only), `carriage_driving.glb` (drive only + 28 zero-scale `Sparkle_*` nodes), `gold_pumpkin.glb` (left+right doors, no wheels).
- **Slipper is very heavy & clips at `near=1`:** `glass_slipper_enchantment.glb` is 21.54 MB / 357,089 tris, opaque dark material until `slipper.js` overrides it, and clips close-up at `near=1` (needs temporary `near=0.01`).
- **`src/effects/slipper.js`** uses delta accumulation (`this.time += delta`), needs timeline-time seeking refactor in a later session.
- **Doc discrepancies:** `storyboard_narrative.pdf` subtitle says `1:50` vs `1:40` end time; overview says no cuts while Panels 3 & 5 specify cuts; `prince/anims/kneel.fbx` isn't listed in `asset_list.pdf`.
- **Minor viewer quirk:** Toggling Fit-Check x-ray checkbox in `viewer.html` was noted as resetting Cinderella to T-pose in one test pass — double-check during manual review.
