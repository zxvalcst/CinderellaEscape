# Asset & Animation Inspection Report (Session 1)

Inspected all **26 files** (**109.33 MB** total) in `public/models/` using both static binary inspection (`npm run inspect:assets` → `scripts/static-asset-report.json`) and live Three.js loading in `viewer.html` (`10 models, 0 load errors`).

---

## 1. Model Inventory Summary

| Model | File | Format | Size | Scale | Bounds (W × H × D) | Ground `min.y` | Meshes (Skinned) | Tris | Verts | Mats (Unlit) | Textures (Max px) | Bones (Prefix) | Clips |
| --- | --- | --- | ---: | --- | --- | ---: | --- | ---: | ---: | --- | --- | --- | ---: |
| **Castle Courtyard** | `environment/castle_courtyard.glb` | GLB v2 | 5.40 MB | `[1,1,1]` | `590.89 × 266.16 × 590.90` | `-54.24` | 301 (0) | 54,102 | 162,306 | 79 (70) | 68 (256px) | 0 (`none`) | 0 |
| **Castle Passage** | `environment/castle_passage.glb` | GLB v2 | 1.18 MB | `[1,1,1]` | `67.52 × 38.33 × 72.35` | `-1.30` | 66 (66) | 12,299 | 13,087 | 66 (66) | 65 (256px) | 3 (`custom`) | 0 |
| **Carriage (Door)** | `props/carriage/carriage_door.glb` | GLB v2 | 10.60 MB | `[1,1,1]` | `0.588 × 0.918 × 0.981` | `0` | 19 (0) | 268,969 | 224,144 | 5 (0) | 5 (4096px) | 0 (`none`) | 3 |
| **Carriage (Driving)** | `props/carriage/carriage_driving.glb` | GLB v2 | 10.75 MB | `[1,1,1]` | `0.588 × 0.918 × 0.981` | `0` | 47 (0) | 269,417 | 225,488 | 6 (0) | 5 (4096px) | 0 (`none`) | 1 |
| **Carriage (Gold Pumpkin)** | `props/carriage/gold_pumpkin.glb` | GLB v2 | 10.85 MB | `[1,1,1]` | `0.588 × 0.918 × 0.981` | `0` | 25 (0) | 272,059 | 226,487 | 5 (0) | 5 (4096px) | 0 (`none`) | 2 |
| **Glass Slipper** | `props/slippers/glass_slipper_enchantment.glb` | GLB v2 | 21.54 MB | `[1,1,1]` | `1.903 × 1.613 × 0.735` | `-0.81` | 4 (0) | 357,089 | 214,804 | 1 (0) | 4 (1024px) | 0 (`none`) | 0 |
| **White Horse (v2)** | `horses/white/horse_white_v2.glb` | GLB v2 | 27.74 MB | `[1,1,1]` | `0.593 × 1.845 × 2.939` | `0` | 7 (7) | 162,188 | 115,682 | 4 (0) | 9 (1024px) | 88 (`custom`) | 5 |
| **Soldier + Horse** | `horses/soldier/soldier_horse.glb` | GLB v2 | 8.77 MB | `[1,1,1]` | `0.478 × 1.861 × 1.501` | `-0.02` | 2 (2) | 119,758 | 65,856 | 2 (0) | 3 (1024px) | 56 (`custom`, 2 skins) | 5 |
| **Cinderella** | `characters/cinderella/model.fbx` | FBX v7400 | 1.45 MB | `[1,1,1]` | `148.38 × 154.94 × 146.77` | `0` | 5 (5) | 4,898 | 14,694 | 5 (0) | 8 (512px) | 66 unique / 330 inst (`custom`, root `root`) | 9 ext |
| **Prince Charming** | `characters/prince/model.fbx` | FBX v7400 | 2.31 MB | `[1,1,1]` | `176.52 × 168.31 × 28.56` | `-0.50` | 1 (1) | 23,397 | 70,191 | 2 (0) | 2 (2048px) | 65 (`mixamorig`, root `mixamorigHips`) | 7 ext |

**GLB extensions used (none are required/blocking — zero Draco/KTX2/Meshopt):**
- `castle_courtyard.glb` & `castle_passage.glb`: `KHR_materials_unlit`
- `horse_white_v2.glb`: `KHR_materials_clearcoat`, `KHR_materials_specular`
- `carriage_driving.glb`: `KHR_materials_emissive_strength`
- Zero external image references across all GLBs. Zero broken/empty textures reported across all 10 models.

---

## 2. Animation Clips & Skeleton Binding Audit

### Cinderella (`characters/cinderella/anims/*.fbx`, named after filename)
Skeleton: **66 unique bones** (`330` traversed instances across 5 skinned meshes), prefix **`custom`**, root **`root`**.

| Clip Name (Filename) | File Size | Duration | Bound / Total | Status | Root Motion |
| --- | ---: | ---: | --- | --- | --- |
| `holding_idle` | 0.76 MB | 6.00s | `55 / 55` | OK | — |
| `sitting` | 0.98 MB | 9.57s | `55 / 55` | OK | — |
| `slow_run` | 0.33 MB | 0.73s | `55 / 55` | OK | — |
| `standing_to_crouch` | 0.31 MB | 0.63s | `55 / 55` | OK | — |
| `walking_up_the_stairs` | 0.36 MB | 1.37s | `55 / 55` | OK | — |
| **`edge_slip`** | 0.73 MB | 2.83s | **`0 / 53`** | **BROKEN (skeleton mismatch)** | `Δ(3.32, -0.2, -24.53)` MOVING |
| **`run_look_back`** | 0.63 MB | 2.22s | **`0 / 53`** | **BROKEN (skeleton mismatch)** | `Δ(0, 0, 418.63)` MOVING |
| **`running_to_turn`** | 0.48 MB | 2.27s | **`1 / 54`** | **BROKEN (skeleton mismatch)** | `Δ(0.3, -3.59, 0.08)` in-place |
| **`walking_turn_180`** | 0.32 MB | 0.73s | **`1 / 54`** | **BROKEN (skeleton mismatch)** | `Δ(0, 0.08, 0)` in-place |

All 9 FBX files store `mixamo.com` as their original embedded clip name (renamed to filename by `src/core/loaders.js`).

### Prince Charming (`characters/prince/anims/*.fbx`, named after filename)
Skeleton: **65 unique bones**, prefix **`mixamorig`**, root **`mixamorigHips`**.

| Clip Name (Filename) | File Size | Duration | Bound / Total | Status | Root Motion |
| --- | ---: | ---: | --- | --- | --- |
| `descending_stairs` | 0.31 MB | 0.60s | `54 / 54` | OK | `Δ(0, -0.42, -0.46)` in-place |
| `goalkeeper_idle` | 0.55 MB | 4.87s | `54 / 54` | OK | `Δ(0, 0, 0)` in-place |
| `kneel` | 0.96 MB | 8.43s | `54 / 54` | OK | `Δ(0, 0, 0)` in-place *(extra, not in `asset_list.pdf`)* |
| `picking_up` | 0.83 MB | 6.90s | `54 / 54` | OK | `Δ(-0.02, 0.01, 0)` in-place |
| `running_right_turn` | 0.33 MB | 0.77s | `54 / 54` | OK | `Δ(-0.53, -2.67, 0)` in-place |
| `standard_run` | 0.33 MB | 0.80s | `54 / 54` | OK | `Δ(0, -2.85, 0)` in-place |
| `walk_to_stop` | 0.49 MB | 2.47s | `54 / 54` | OK | `Δ(0.01, -1.45, -0.02)` in-place |

### Horses & Carriages (embedded GLB clips)

| Model | Clip Name | Duration | Bound / Total | Root Motion / Notes |
| --- | --- | ---: | --- | --- |
| `horse_white_v2.glb` | `Chewing` | 9.40s | `112 / 112` | in-place *(extra clip)* |
| `horse_white_v2.glb` | `Run_Gallop` | 2.00s | `106 / 106` | in-place |
| `horse_white_v2.glb` | `Trot` | 2.93s | `104 / 104` | in-place |
| `horse_white_v2.glb` | `Rear` | 2.90s | `176 / 176` | in-place |
| `horse_white_v2.glb` | `Idle` | 2.63s | `176 / 176` | in-place |
| `soldier_horse.glb` | `Idle` | 2.63s | `57 / 57` | in-place |
| `soldier_horse.glb` | `Rear` | 2.90s | `57 / 57` | in-place |
| `soldier_horse.glb` | `Rest_Pose` | 0.93s | `57 / 57` | — |
| `soldier_horse.glb` | `Run` | 0.43s | `57 / 57` | in-place |
| `soldier_horse.glb` | `Trot` | 0.67s | `57 / 57` | in-place |
| `carriage_door.glb` | `DoorsOpen` | 1.20s | `2 / 2` | Opens `Door_Right_Front` & `Door_Right_Rear` |
| `carriage_door.glb` | `DoorsClose` | 1.20s | `2 / 2` | Closes right-side doors |
| `carriage_door.glb` | `DoorsOpenAndClose` | 4.00s | `2 / 2` | Full open/close cycle |
| `carriage_driving.glb` | `Drive` | 2.40s | `90 / 90` | Wheels + 28 `Sparkle_*` nodes (0-scale at frame 0) |
| `gold_pumpkin.glb` | `DoorsOpen` | 1.20s | `4 / 4` | Opens both left & right doors (`Door_Left_*`, `Door_Right_*`) |
| `gold_pumpkin.glb` | `DoorsClose` | 1.20s | `4 / 4` | Closes both left & right doors |

---

## 3. Critical Issues: Broken, Missing, Incompatible & Collision Risks

### 1. CRITICAL — 4 Cinderella FBX Animations Do Not Bind (`mixamorig*` vs `custom` rig)
- `edge_slip`, `run_look_back`, `running_to_turn`, and `walking_turn_180` target `mixamorigHips`, `mixamorigSpine*`, etc. (`mixamo=true, colon=true` in FBX v7700 binary), whereas `cinderella/model.fbx` uses a **custom 66-bone rig** (root `root`, `pelvis`, etc.).
- Those 4 clips currently produce **0/53** or **1/54** bound tracks (Cinderella freezes in bind pose).
- **Fix options for Session 2:**
  1. Re-download those 4 animations from Mixamo using `cinderella/model.fbx` uploaded as the target character (cleanest), OR
  2. Build a bone-retargeting map from `mixamorig*` → Cinderella's bone names with rest-pose rotation compensation.
- Note also that `run_look_back` has huge horizontal root motion (`ΔZ = 418.63 cm`) and `edge_slip` has `Δ(3.32, -0.2, -24.53) cm`, so either strip root XZ or compensate character position when sequencing.

### 2. CRITICAL — Cinderella's Dress vs Carriage Interior Collision
- Raw dimensions:
  - `cinderella/model.fbx`: **`148.38 × 154.94 × 146.77`** (bell skirt width/height ratio = **`0.958`**, almost as wide and deep as she is tall!)
  - `carriage_door.glb` / `carriage_driving.glb` / `gold_pumpkin.glb`: **`0.588 × 0.918 × 0.981`** (outer bounds *including* wheels and crown!)
- In Fit-Check (`sitting` inside `carriage_door.glb` at `0.005×` scale = `0.74 × 0.77 × 0.73`), Cinderella's dress clips heavily through the front wall, both side walls, floor, and open door.
- Even at realistic scale (~`0.0032×`, height `~0.50` so her head clears the curved cabin roof), her rigid skirt is **`0.475` wide × `0.470` deep**, while the *entire carriage outer width* (including wheels) is only **`0.588`** — meaning the narrow cabin interior is guaranteed to be narrower than her flared skirt!
- **Required fix when boarding (Panel 7–8):** Once Cinderella enters the carriage in `sitting` / `standing_to_crouch`, smoothly compress/scale her skirt X/Z (or hide her lower skirt mesh / swap to tucked seated skirt pose) so zero dress geometry pokes through carriage walls, doors, or floor.

### 3. MAJOR — Massive Cross-Asset Scale Mismatch
All assets live in **3 incompatible unit systems** and MUST be normalized into a single world scale (e.g., meters, 1 unit = 1 m):
- **Characters (Mixamo FBX):** centimeters (`~155–168` tall → need **`~0.01×`**)
- **Horses (GLB):** meters (`~1.85` tall → **`1.0×`** reference!)
- **Carriage (GLB):** tiny (`0.918` tall, ~2× *shorter* than the horses → need **`~3.0–3.5×`** to sit proportionally behind the white horses)
- **Glass Slipper (GLB):** giant (`1.903` long → need **`~0.15×`** or use `slipper.js` `length = 0.25–0.30`)
- **Castle Courtyard (GLB):** `590.89 × 266.16 × 590.90` with `min.y = -54.24` (note: check road/forecourt Y vs `-54.24` bottom skirt before placing actors!)
- **Castle Passage (GLB):** `67.52 × 38.33 × 72.35` with `min.y = -1.30` (L-shaped hallway — scale so Prince `~1.75 m` fits proportionally with arches/carpet/windows)

### 4. MAJOR — Unlit Materials (`KHR_materials_unlit` → `MeshBasicMaterial`)
- **`castle_courtyard.glb`**: **70 of 79** materials are `MeshBasicMaterial` (unlit).
- **`castle_passage.glb`**: **66 of 66** materials are `MeshBasicMaterial` (unlit).
- Because `MeshBasicMaterial` completely ignores Three.js lights and shadows, **ambient, diffuse, specular, and cast/receive shadows from the rubric will NOT appear on those walls/grounds/stairs/hallway** unless converted to `MeshStandardMaterial` / `MeshPhysicalMaterial` (preserving `map`, `transparent`, `opacity`, `side`).

### 5. MAJOR — Carriage Animations Are Split Across 3 Duplicate ~10.7 MB GLBs
- `carriage_door.glb`: has `DoorsOpen`, `DoorsClose`, `DoorsOpenAndClose` + `Wheel_*` nodes, **no `Drive` clip**.
- `carriage_driving.glb`: has `Drive` clip + identical `Door_Right_*` & `Wheel_*` node names, **no door clips**, plus **28 zero-scale nodes** (`Sparkle_00`..`Sparkle_27`) at frame 0.
- `gold_pumpkin.glb`: has **both** left & right door clips (`Door_Left_*`, `Door_Right_*`), **no `Wheel_*` nodes**, **no `Drive` clip**.
- **Recommendation:** Use `carriage_door.glb` (or `carriage_driving.glb`) as the single runtime carriage and transfer/merge the `Drive` clip + `DoorsOpen`/`DoorsClose` clips in Three.js (avoiding loading ~32 MB of redundant 4K-textured carriage geometry!).

### 6. MODERATE — Glass Slipper Size, Poly Count & Material
- `glass_slipper_enchantment.glb` is **21.54 MB** and **357,089 triangles** (heaviest mesh in the entire project — heavier than the carriage or entire courtyard!) with an **opaque dark glossy `StandardMaterial`** (`transparent: false`), centered at `min.y = -0.809`.
- It is a **single shoe** (not a pair) with a butterfly ornament.
- At close-up distance (`d = 1.3`), the project default `near = 1` **clips off the front of the shoe** — confirming `AGENTS.md`'s note to temporarily lower `near` for Panels 5 & 9 and restore `near = 1` afterward.
- `src/effects/slipper.js` already replaces the material with `glassMaterial()` (`transmission: 1, ior: 1.5, iridescence: 0.3`). Note: **performance check** — `transmission: 1` renders an extra full-scene pass, and combined with 357k tris it may hurt FPS on weaker GPUs; consider testing FPS or decimating a copy if needed.

### 7. MODERATE — `castle_courtyard.glb` & `castle_passage.glb` Quirks
- **Fountain shape verified:** From close overhead view in `viewer.html`, the fountain in `castle_courtyard.glb` is **round/circular** (matching the movie ref `docs/refs/panel08_carriage_leaving.png`!). It sits inside a square courtyard plaza framed by 4 lampposts, matching named nodes `Fountain_Basin`, `Fountain_Water`, `Fountain_Rock`, `Fountain_Pedestal`, `Fountain_Statue`, `Fountain_SmallStatue_0..3`, `Water_Jet_0..3`.
- **Named stair/arch/lamp hierarchy exists:** `Stairs_Flight1..4`, `Landing_1`, `Landing_2`, `Step_Nosing`, `Arch`, `LampPost_*`, `Flame_*`, `Path_To_Stairs`, `Garden_Wall` — super helpful for raycasting ground/stairs and attaching real PointLights to lamps in later sessions!
- `castle_passage.glb` is correctly **L-shaped** with red-carpeted corridor/stairs, arched columns, windows, paintings, and an exterior sky/tree backdrop — unexpectedly exported with 1 dummy `3`-bone skin (`_rootJoint`).
- Both environment models have low-res textures (**max 256px**).

### 8. MINOR — `src/effects/slipper.js` & Doc Discrepancies
- `src/effects/slipper.js` uses delta accumulation (`this.time += delta`), so timeline seeking will require refactoring it to `setTime(t)` in a later session.
- `docs/storyboard_narrative.pdf` subtitle says `"total about 1:50"` while Panel 12 ends at `1:40` (matching `AGENTS.md`).
- `docs/storyboard_narrative.pdf` overview says `"camera never cuts"` while Panels 3 and 5 explicitly call for cuts (resolved by `AGENTS.md`).
- `prince/anims/kneel.fbx` is present and working (`54/54`) even though omitted from `docs/asset_list.pdf`.
- `horse_white_v2.glb` includes an extra `Chewing` clip (`9.40s`, `112/112`).
- `carriage_driving.glb` has 4K textures (`4096px`), contributing to its 10.75 MB size; total `public/models/` is 109.33 MB.

---

## 9. Session 2 update (supersedes sections 2 and 3 where they differ)

- **Scale:** 1 unit = 1 m, set in `src/core/scales.js` (Cinderella 1.65 m, prince 1.80 m, slipper 0.28 m, carriage 3.5-4.0x, horses 1x).
- **Retargeting:** `edge_slip`, `run_look_back`, `running_to_turn` and `walking_turn_180` now bind `53/53` through `src/actors/retarget.js`. FBX files are unchanged.
- **Materials:** 73 courtyard materials converted to lit ones.
- **Carriage:** `carriage_door.glb` with the `Drive` clip merged from `carriage_driving.glb`.
- **Dress:** the `tuck` morph narrows the skirt but does not stop it passing through the floor. `src/actors/cabinClip.js` was added for this and is not yet verified in the browser.

## 10. Session 3 asset update
- **Cinderella `slow_run.fbx` replaced** with a treadmill-style loop (`549,616` bytes; previous version kept as `slow_run2.fbx`, `349,824` bytes, unused in manifest).
- **Prince `standard_run.fbx` & `running_right_turn.fbx`:** Both are already in-place (`54/54` bound, `0.80s` and `0.77s`). Keep `running_right_turn.fbx` for the L-bend in Panel 4; `standard_run.fbx` can be used as-is with our smooth dual-action loop crossfade (only swap for a treadmill version if a visual hitch appears during Panel 4 testing).
- **`castle_passage.glb` measured bounds:** `141` nodes, `66` meshes, `66` unlit materials (`0`–`43.*`), raw bounds `x:[-33.85, 75.18]`, `y:[-2.09, 59.81]`, `z:[-57.99, 58.85]` — all 66 materials must be upgraded from `MeshBasicMaterial` to lit PBR before Panel 4 lighting/shadows work.