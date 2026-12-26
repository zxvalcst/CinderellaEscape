# Cinderella Escape (Three.js)
Recreation of the palace escape scene from Cinderella (2015) as a timed, automatic 3D animation.

## Sources, in priority order
1. docs/storyboard_narrative.pdf: the truth for story, camera and timing.
2. docs/asset_list.pdf: models and animation clip names.
3. docs/storyboard_drawn_outdated.pdf: composition sketches only. Ignore its timings.
4. docs/refs/: movie screenshots, for mood and framing.

## Rubric (every item must be visible in the final animation)
Camera: zoom in/out, roll, pitch, yaw, orbit, collision, cinematography.
Lighting: ambient, diffuse, specular, shadow, transparency, theme-appropriate lighting, environment.

## Stack
Vite + Three.js, plain JavaScript modules. Models are GLB in public/models/.
raw-assets/ holds original downloads and is not committed.

## Code layout
- src/core: renderer, scene, asset loading
- src/camera: camera moves and collision
- src/lighting: lights, shadows, materials
- src/actors: characters, horses, carriage and their animation clips
- src/effects: slipper (slipper.js exists), particles
- src/timeline: one entry per storyboard panel with start and end time

## Camera
new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 700)
- near = 1 reduces depth flicker at long distance. If a close-up clips (slipper zoom or orbit),
  lower near for that shot only, then restore it.
- Call updateProjectionMatrix() after changing fov, near or far.

## Cuts (team to confirm)
The overview says one continuous take, but panels 3, 5 and 7 ask for cuts.
Until confirmed: cut only where a panel says so, otherwise fly the camera.

## Working rules
- Never run git commit or git push, and never change git history. The user does this.
- Work on one session goal at a time. Propose a short plan before editing.
- Check real model scale, clip names and skeletons before writing animation code. Do not guess.
- Include a debug mode: free OrbitControls, time scrubber, jump to panel.
- End each session by updating docs/progress.md and suggesting a commit message.
