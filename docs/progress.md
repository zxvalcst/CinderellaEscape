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

## Next
- Test the cabin clip (index page: K seats her, B shows the outline) and tune `CABIN`.
- Session 3: storyboard camera and timeline.

## Known problems
- Cinderella's tucked skirt still passes through the carriage floor without the cabin clip.
- White horses look dark blue under night lighting.
- Horses are placed but not yet visibly hitched to the carriage.
- Slipper model is heavy (357k triangles); `slipper.js` still needs timeline-time seeking.
- Castle passage scale is not set yet.