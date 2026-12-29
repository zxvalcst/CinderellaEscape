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
Vite + Three.js, plain JavaScript modules. Models are GLB or FBX in public/models/.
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

## Collision (applies to camera AND models)
- Characters, horses and carriage stay on the ground and stairs: feet never sink or float.
- The slipper rests on the steps and never passes through them.
- Nothing passes through walls, doors, the fountain, the gate or other actors.
- Cinderella's body and dress stay fully inside the carriage once she has boarded.
- The camera never passes through geometry. In panel 7 it hits the fountain rim, stops, then slides around it.
- Add a debug view showing colliders.

## Playback
- One button starts the whole 1:40 sequence, with no further input.
- "One take" means automatic playback. Camera cuts are allowed where the storyboard says so.
- Playback UI: play/pause, seek bar, fast forward, hide UI.
- Everything must be computed from timeline time, so seeking works (including slipper.js).
- Panel timings live in one file. Panel 4 may be made longer to show the prince and Cinderella's simultaneous actions.

## Working rules
- Never run git commit or git push, and never change git history. The user does this.
- Work on one session goal at a time. Propose a short plan before editing.
- Check real model scale, clip names and skeletons before writing animation code. Do not guess.
- Include a debug mode: free OrbitControls, time scrubber, jump to panel.
- End each session by updating docs/progress.md and suggesting a commit message.

## Panel work rules
- Work only on the panels named in the prompt. Do not change other panels unless the prompt says so.
- Everything is a pure function of timeline time, so seeking forwards and backwards works.
- Take panel start/end from src/timeline/panels.js. Replace hardcoded times in the panels you touch.
- When a panel is done, set implemented: true and update ACTIVE_DURATION.
- Where camera moves continue from the previous panel, start at its exact final position, target and FOV. Cut only where the prompt says CUT.
- Keep feet grounded, match run speed to stride (no sliding), and keep camera and actors out of geometry.
- "Build passes" is not done. Open the app, use window.__courtyard.seek(t), take screenshots at the times in the prompt, look at them, fix what is wrong, then show them to me. If you cannot take screenshots, say so.
- Propose a short plan first and wait for my OK.
