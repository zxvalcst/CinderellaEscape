import * as THREE from 'three';
import { resolveCameraCollision } from './colliders.js';
import { PASSAGE_BOUNDS, PASSAGE_OFFSET, resolvePassageCamera } from '../lighting/passageScene.js';

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(x) {
  const t = Math.max(0, Math.min(1, x));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Pure-time camera choreography matching reference video (23-08-31.mp4):
 *   - Panel 1 (0–7s): High above the gate crest gliding forward & zooming in (FOV 56 -> 30).
 *   - Panel 2 (7–20s): Elevated SIDE tracking shot sweeping around behind and above her.
 *   - Panel 3 (20–29.2s): Sweeps to dynamic low-angle front/3-4 tracking shot down the stairs
 *     with ~15° Dutch roll on stumble; then tight low close-up (near=0.08) as the glass slipper
 *     tumbles mid-air behind her — hard cut mid-tumble (+0.21 m).
 *   - Panel 4 (29.2–35.2s): Inside castle_passage.glb — low tight rear follow behind Prince's
 *     stride as he corners right onto the carpet, then cuts to symmetrical front-on hero tracking
 *     moving backward down the candlelit hall with subtle handheld shake.
 *   - Panel 5 (35.2–46.0s):
 *       1) Slipper settles diagonally on Landing_2; FOV 50 -> 20, hold 2.0 s (near=0.08).
 *       2) Zoom out (20 -> 50) to dynamic side-front medium close-up of Cinderella glancing back.
 *       3) Cut to symmetrical wide shot looking straight up the empty grand staircase, then hold as
 *          Prince bursts through the top archway.
 *   - Panel 6 (46.0–54.0s):
 *       1) Continue from P5's exact final frame, dolly up & swing 180° behind Prince into OTS.
 *       2) Cut to low front-facing medium shot just above Cinderella (golden carriage glowing behind)
 *          as she reaches/stumbles & stares upward.
 *       3) Cut to symmetrical view right behind/above the carriage crown looking straight up the
 *          grand staircase as she turns 180° and races down toward us.
 *   - Panel 7 (54.0–64.0s):
 *       1) Continue from P6's exact final frame, sweep past the carriage & dive low to hit the
 *          fountain rim, stop 0.5 s, slide around rim with transparent water in foreground.
 *       2) Cut to angled 3/4 tracking shot of Prince descending/stopping on the grand staircase.
 *       3) Cut to intimate doorway shot framing Cinderella stepping into the carriage & settling.
 */
export function createShotCameraController(camera, colliders) {
  const pos = new THREE.Vector3();
  const target = new THREE.Vector3();

  let lastFov = camera.fov;
  let lastNear = camera.near;

  function applyLens(fov, near = 1) {
    if (Math.abs(fov - lastFov) > 1e-3 || Math.abs(near - lastNear) > 1e-4) {
      camera.fov = fov;
      camera.near = near;
      camera.updateProjectionMatrix();
      lastFov = fov;
      lastNear = near;
    }
  }

  function update(ctx, actorState) {
    if (ctx.freeCamera) return { collided: false };

    const t = ctx.time;
    const panelId = ctx.panel.id;
    let fov = 50;
    let roll = 0;
    let near = 1;

    const cx = actorState.cindPos.x;
    const cy = actorState.cindPos.y;
    const cz = actorState.cindPos.z;

    if (panelId === 1) {
      // Panel 1 (0:00–0:07): Start high above the gate crest (z=8.2, top y=20.5)
      // and swoop gracefully over/forward so nothing blocks the courtyard!
      const u = easeInOutCubic(ctx.u);
      pos.set(
        0.0,
        THREE.MathUtils.lerp(33.5, 13.8, u * u * u * u), // stays high over the gate, then eases down
        THREE.MathUtils.lerp(24.0, 3.8, u)
      );

      target.set(
        THREE.MathUtils.lerp(0.8, 0.0, u),
        THREE.MathUtils.lerp(2.5, 13.5, u),
        THREE.MathUtils.lerp(-22.0, -125.97, u)
      );
      fov = THREE.MathUtils.lerp(56, 30, u);
      roll = 0;
    } else if (panelId === 2) {
      // Panel 2 (0:07–0:20): Elevated SIDE shot -> sweeps smoothly behind her back
      // (matching cinderella_escape.mp4 & docs/refs/panel02_cinderella_runs_bfore_staircase.png)
      const local = ctx.localTime; // 0..13s
      const orbitBlend = easeInOutCubic(smoothstep(3.0, 8.6, local));
      const archApproach = easeInOutCubic(smoothstep(10.0, 13.0, local));

      // Side tracking offset (looking across forecourt from right side)
      const sideX = cx + 12.2;
      const sideY = cy + 6.8;
      const sideZ = cz + 2.8;

      // High-behind offset (matching movie overhead behind-her view toward arch/courtyard)
      const backHighX = cx * 0.25;
      const backHighY = cy + 9.2;
      const backHighZ = cz - 14.5;

      // Approach-arch offset (drops smoothly below arch ceiling y=17.03, centered inside ±5.10)
      const archX = cx * 0.1;
      const archY = cy + 3.2;
      const archZ = cz - 7.8;

      const midX = THREE.MathUtils.lerp(sideX, backHighX, orbitBlend);
      const midY = THREE.MathUtils.lerp(sideY, backHighY, orbitBlend);
      const midZ = THREE.MathUtils.lerp(sideZ, backHighZ, orbitBlend);

      pos.set(
        THREE.MathUtils.lerp(midX, archX, archApproach),
        THREE.MathUtils.lerp(midY, archY, archApproach),
        THREE.MathUtils.lerp(midZ, archZ, archApproach)
      );

      // Look slightly ahead of her along her escape route so arch & courtyard glow beyond her
      const lookAhead = THREE.MathUtils.lerp(0.5, 11.0, orbitBlend);
      target.set(
        THREE.MathUtils.lerp(cx, 0, orbitBlend * 0.7),
        cy + THREE.MathUtils.lerp(1.0, 0.2, orbitBlend * (1 - archApproach)),
        cz + lookAhead
      );

      fov = THREE.MathUtils.lerp(46, 52, orbitBlend);
      roll = 0;
    } else if (panelId === 3) {
      // Panel 3 (20.0–29.2s): Matches revisi.mp4 21.5s–29.5s — elevated +X diagonal
      // tracking shot looking across the stairs toward the -X balustrade & colonnade
      // (~15° Dutch roll on stumble), then +X diagonal step-level slipper close-up!
      const closeUpActive = actorState.slipperActive && actorState.slipperLocalTime >= 0.22;

      if (!closeUpActive) {
        // Blend seamlessly from Panel 2's end frame inside the 9m staircase (balustrades at ±4.50)
        const blendFront = easeInOutCubic(Math.min(1, ctx.localTime / 1.25));
        const backX = 0;
        const backY = cy + 3.2;
        const backZ = cz - 7.8;

        const frontX = 3.35; // near +X balustrade (safely inside ±4.50 - 0.65 margin = 3.85)
        const frontY = cy + 1.48;
        const frontZ = cz + 3.25;

        const arcOutX = Math.sin(blendFront * Math.PI) * 0.55;
        pos.set(
          THREE.MathUtils.lerp(backX, frontX, blendFront) + arcOutX,
          THREE.MathUtils.lerp(backY, frontY, blendFront),
          THREE.MathUtils.lerp(backZ, frontZ, blendFront)
        );
        target.set(
          cx - 0.10 * blendFront,
          cy + THREE.MathUtils.lerp(0.2, 0.92, blendFront),
          cz + THREE.MathUtils.lerp(11.0, -0.35, blendFront)
        );
        roll = THREE.MathUtils.degToRad(15) * actorState.slipFactor;
        fov = THREE.MathUtils.lerp(52, 48, blendFront);
        near = 1;
      } else {
        // Diagonal +X step-edge close-up matching revisi.mp4 28.2s–29.5s!
        // Shows full -X balustrade rising behind the tumbling glass slipper.
        const sx = actorState.slipperPos.x;
        const sy = actorState.slipperPos.y;
        const sz = actorState.slipperPos.z;
        const cuU = Math.min(1, (actorState.slipperLocalTime - 0.22) / 2.8);

        pos.set(
          sx + THREE.MathUtils.lerp(1.18, 0.98, cuU),
          sy + THREE.MathUtils.lerp(0.32, 0.24, cuU),
          sz + THREE.MathUtils.lerp(0.56, 0.42, cuU)
        );
        target.set(sx, sy + 0.04, sz);
        fov = THREE.MathUtils.lerp(38, 33, cuU);
        roll = THREE.MathUtils.degToRad(3.5) * (1 - cuU);
        near = 0.08; // temporary close-up near plane (restored to 1 on all other shots!)
      }
    } else if (panelId === 4) {
      // Panel 4 inside castle_passage.glb
      const local = t - ctx.panel.start;
      const p4Dur = ctx.panel.end - ctx.panel.start;
      const turnStart = actorState.p4TurnStart ?? 0.38;
      const turnDur = actorState.p4TurnDur ?? 0.767;
      const cutToFront = actorState.p4RunStart ?? (turnStart + turnDur);
      const pl = actorState.princeLocalPos;
      const localCam = pos;

      if (local < cutToFront) {
        // Follow cleanly behind Prince (well outside his model, inside westLeg.maxZ) through the right turn
        const turnU = easeInOutCubic(smoothstep(turnStart, cutToFront, local));
        const heading = THREE.MathUtils.lerp(Math.PI, Math.PI * 0.5, turnU); // -Z -> +X
        const fx = Math.sin(heading);
        const fz = Math.cos(heading);
        const distBack = THREE.MathUtils.lerp(2.75, 2.95, turnU);

        localCam.set(
          pl.x - fx * distBack,
          THREE.MathUtils.lerp(1.18, 1.24, turnU),
          pl.z - fz * distBack
        );
        resolvePassageCamera(localCam, 0.45);

        pos.copy(localCam).add(PASSAGE_OFFSET);
        target.set(
          PASSAGE_OFFSET.x + pl.x + fx * 2.2,
          PASSAGE_OFFSET.y + pl.y + 1.05,
          PASSAGE_OFFSET.z + pl.z + fz * 2.2
        );
        fov = THREE.MathUtils.lerp(50, 48, turnU);
        roll = 0;
        near = 0.5;
      } else {
        // Immediately after running_right_turn ends: cut to symmetrical front-on hero tracking
        // moving backward down the red carpet (missing entrance door at Z=6.11 is never shown).
        const u = Math.max(0, Math.min(1, (local - cutToFront) / Math.max(0.1, p4Dur - cutToFront)));
        const maxCamX = PASSAGE_BOUNDS.longHall.maxX - 0.85;
        const desiredAhead = THREE.MathUtils.lerp(9.8, 2.85, u);
        const ahead = Math.min(desiredAhead, Math.max(2.5, maxCamX - pl.x));

        const shakeZ = 0.022 * Math.sin(local * 11.3) + 0.012 * Math.sin(local * 23.7);
        const shakeY = 0.028 * Math.sin(local * 9.8 + 0.6) + 0.014 * Math.sin(local * 19.4);
        roll = THREE.MathUtils.degToRad(0.55 * Math.sin(local * 7.2) + 0.25 * Math.sin(local * 15.1));

        localCam.set(
          pl.x + ahead,
          1.16 + shakeY,
          PASSAGE_BOUNDS.carpetCenterZ + shakeZ
        );
        resolvePassageCamera(localCam, 0.55);

        pos.copy(localCam).add(PASSAGE_OFFSET);
        target.set(
          PASSAGE_OFFSET.x + pl.x,
          PASSAGE_OFFSET.y + pl.y + 1.12 + shakeY * 0.3,
          PASSAGE_OFFSET.z + PASSAGE_BOUNDS.carpetCenterZ + shakeZ * 0.3
        );
        fov = THREE.MathUtils.lerp(50, 45, u);
        near = 0.45;
      }

      // Skip courtyard collider pass (already clamped inside the passage L-corridor)
      camera.position.copy(pos);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      if (Math.abs(roll) > 1e-4) {
        camera.rotateZ(roll);
      }
      applyLens(fov, near);
      return { collided: false, fov, rollDeg: THREE.MathUtils.radToDeg(roll), near };
    } else if (panelId === 5) {
      // Panel 5 (35.2–46.0s): Matches revisi.mp4 35.8s–44.5s
      //   1) Slipper settles diagonally on Landing_2; FOV 50 -> 20, hold 2.0 s.
      //   2) Quick zoom out (20 -> 50) showing horizontal -X balustrade & rising Flight 3.
      //   3) Wider elevated +X diagonal shot of Cinderella glancing back with the lost slipper
      //      AND full grand staircase clearly in frame (revisi.mp4 40.8s–42.2s).
      //   4) Symmetrical view from Landing_2 edge straight UP Flight 3, Landing 3, Flight 4 & Arch
      //      as Prince arrives (revisi.mp4 42.6s–44.5s).
      const sx = actorState.slipperPos.x;
      const sy = actorState.slipperPos.y;
      const sz = actorState.slipperPos.z;
      const zInStart = actorState.p5ZoomInStart ?? (ctx.panel.start + 0.8);
      const zInEnd = actorState.p5ZoomInEnd ?? (ctx.panel.start + 2.6);
      const holdEnd = actorState.p5HoldEnd ?? (zInEnd + 2.0);
      const glanceEnd = actorState.p5GlanceEnd ?? (ctx.panel.start + 6.6);
      const povStart = actorState.p5PovStart ?? (ctx.panel.start + 8.0);

      if (t < holdEnd) {
        // Low angled landing close-up matching revisi.mp4 35.8s–39.5s
        const zoomU = t < zInStart ? 0 : easeInOutCubic(Math.min(1, (t - zInStart) / Math.max(0.1, zInEnd - zInStart)));
        const settleU = smoothstep(0, 1.4, t - ctx.panel.start);
        pos.set(
          sx + THREE.MathUtils.lerp(1.65, 1.40, settleU),
          sy + THREE.MathUtils.lerp(0.38, 0.26, zoomU),
          sz + THREE.MathUtils.lerp(0.55, 0.36, zoomU)
        );
        target.set(sx, sy + 0.04, sz);
        fov = THREE.MathUtils.lerp(50, 20, zoomU);
        roll = 0;
        near = 0.08;
      } else if (t < holdEnd + 0.55) {
        // Quick zoom-out (20 -> 50) matching revisi.mp4 40.2s
        const outU = easeInOutCubic(Math.min(1, (t - holdEnd) / 0.55));
        pos.set(
          sx + THREE.MathUtils.lerp(1.40, 2.05, outU),
          sy + THREE.MathUtils.lerp(0.26, 0.48, outU),
          sz + THREE.MathUtils.lerp(0.36, 0.78, outU)
        );
        target.set(sx, sy + 0.04, sz);
        fov = THREE.MathUtils.lerp(20, 50, outU);
        roll = 0;
        near = outU < 0.3 ? 0.08 : 1;
      } else if (t < glanceEnd) {
        // revisi.mp4 40.8s–42.2s: Wider elevated +X diagonal showing Cinderella glancing back,
        // the glass slipper resting on Landing_2 to her right, and Flight 3–4 rising behind!
        const u = Math.min(1, (t - (holdEnd + 0.55)) / Math.max(0.1, glanceEnd - (holdEnd + 0.55)));
        pos.set(
          THREE.MathUtils.lerp(3.15, 2.85, u),
          cy + THREE.MathUtils.lerp(1.52, 1.48, u),
          cz + THREE.MathUtils.lerp(2.05, 1.75, u)
        );
        target.set(
          THREE.MathUtils.lerp(cx * 0.25 - 0.15, cx * 0.15 - 0.10, u),
          cy + 1.05,
          THREE.MathUtils.lerp(cz - 1.15, cz - 1.45, u)
        );
        fov = THREE.MathUtils.lerp(50, 48, u);
        roll = 0;
        near = 0.5;
      } else if (t < povStart) {
        // revisi.mp4 42.6s–44.2s: Symmetrical wide shot straight UP Flight 3, Landing 3, Flight 4 & Arch
        // (positioned just ahead of Cinderella at -48.6 so she never blocks the lens!)
        const u = Math.min(1, (t - glanceEnd) / Math.max(0.1, povStart - glanceEnd));
        pos.set(0.0, 6.70, THREE.MathUtils.lerp(-48.45, -48.60, u));
        target.set(0.0, 9.65, -70.6);
        fov = 48;
        roll = 0;
        near = 1;
      } else {
        // panels5-6.mp4 00:06.0–00:07.0: Symmetrical wide shot straight UP the grand staircase;
        // Prince is ALREADY visible arriving at the archway on the exact cut frame!
        const u = easeInOutCubic(Math.min(1, (t - povStart) / Math.max(0.1, ctx.panel.end - povStart)));
        const px = actorState.princePos.x;
        const py = actorState.princePos.y;
        const pz = actorState.princePos.z;
        pos.set(0.0, 6.70, -48.60);
        target.set(
          px,
          THREE.MathUtils.lerp(py + 1.05, py + 1.15, u),
          THREE.MathUtils.lerp(-70.2, Math.max(-71.2, pz), u)
        );
        fov = THREE.MathUtils.lerp(45, 42, u);
        roll = 0;
        near = 1;
      }
    } else if (panelId === 6) {
      // Panel 6 (46.0–51.5s):
      //   1) 46.0–47.5s: CUT directly to elevated centered front shot of Cinderella reaching/almost
      //      slipping with the golden carriage, horses, fountain & gate framed behind her (Prince OTS removed).
      //   2) 47.5–51.5s: Return to the original carriage-crown crane-drop POV looking straight UP the
      //      stairs as Cinderella turns 180° & races down toward the carriage!
      const turnStart = actorState.p6TurnStart ?? (ctx.panel.start + 1.5);

      if (t < turnStart) {
        // revisi.mp4 45.5s–46.5s: Elevated centered front shot of Cinderella stooping & rising
        // with the entire golden carriage, horses, fountain & gate arch framed above her!
        const u = Math.min(1, (t - ctx.panel.start) / Math.max(0.1, turnStart - ctx.panel.start));
        pos.set(
          THREE.MathUtils.lerp(0.05, 0.0, u),
          cy + THREE.MathUtils.lerp(1.98, 1.88, u),
          cz + THREE.MathUtils.lerp(-3.35, -3.55, u)
        );
        target.set(
          0.0,
          cy + THREE.MathUtils.lerp(0.95, 1.05, u),
          cz + 0.65
        );
        fov = THREE.MathUtils.lerp(46, 44, u);
        roll = 0;
        near = 1;
      } else {
        // Original carriage-crown POV (part 1 of continuous crane drop into Panel 7):
        // High behind the golden carriage crown showing Prince chasing Cinderella down the stairs,
        // gliding smoothly downward behind the ornate crown finial.
        const runDur = Math.max(0.1, ctx.panel.end - turnStart);
        const u = easeInOutCubic(Math.min(1, (t - turnStart) / runDur));
        pos.set(
          0.0,
          THREE.MathUtils.lerp(5.45, 3.35, u),
          THREE.MathUtils.lerp(-18.55, -19.10, u)
        );
        target.set(
          cx * 0.12,
          THREE.MathUtils.lerp(cy + 1.15, 2.85, smoothstep(0.45, 1.0, u)),
          THREE.MathUtils.lerp(cz + 0.5, -24.5, smoothstep(0.45, 1.0, u))
        );
        fov = THREE.MathUtils.lerp(44, 42, u);
        roll = 0;
        near = 0.5;
      }
    } else if (panelId === 7) {
      const p7Start = ctx.panel.start;
      const princeCutStart = actorState.p7PrinceCutStart ?? (p7Start + 3.9);
      const princeCutEnd = actorState.p7PrinceCutEnd ?? (p7Start + 5.1);

      if (t < princeCutStart) {
        // Original Panel 7a continuation from Panel 6's exact carriage-crown end pose:
        //   pos(0.0, 3.35, -19.10), target(cx*0.12, 2.85, -24.5), fov 42
        const u = easeInOutCubic(Math.min(1, (t - p7Start) / Math.max(0.1, princeCutStart - p7Start)));
        pos.set(
          0.0,
          THREE.MathUtils.lerp(3.35, 2.48, u),
          THREE.MathUtils.lerp(-19.10, -19.45, u)
        );
        target.set(
          THREE.MathUtils.lerp(cx * 0.12, 0.0, u),
          THREE.MathUtils.lerp(2.85, 2.25, u),
          THREE.MathUtils.lerp(-24.5, -26.5, u)
        );
        fov = THREE.MathUtils.lerp(42, 40, u);
        roll = 0;
        near = 0.5;
      } else if (t < princeCutEnd) {
        // Matches revisi.mp4 diagonal +X stairs angle for Prince sprinting down the stairs!
        const u = Math.min(1, (t - princeCutStart) / Math.max(0.1, princeCutEnd - princeCutStart));
        const px = actorState.princePos.x;
        const py = actorState.princePos.y;
        const pz = actorState.princePos.z;
        pos.set(
          THREE.MathUtils.lerp(3.35, 3.15, u),
          py + 1.48,
          pz + THREE.MathUtils.lerp(3.05, 2.75, u)
        );
        target.set(px - 0.1, py + 1.02, pz - 0.35);
        fov = 46;
        roll = 0;
        near = 1;
      } else {
        // User ref 1:35: Oval window POV from the closed fountain-side window (+Z) looking straight
        // NORTH (-Z) at Cinderella climbing IN through the open stair-facing door (Door_Left_*),
        // with the grand staircase framed directly behind her inside the golden oval!
        const u = easeInOutCubic(Math.min(1, (t - princeCutEnd) / Math.max(0.1, ctx.panel.end - princeCutEnd)));
        pos.set(
          THREE.MathUtils.lerp(0.00, 0.00, u),
          THREE.MathUtils.lerp(1.90, 1.90, u),
          THREE.MathUtils.lerp(-18.80, -18.80, u)
        );
        target.set(
          THREE.MathUtils.lerp(0.00, 0.00, u),
          THREE.MathUtils.lerp(1.90, 1.90, u),
          THREE.MathUtils.lerp(-21.70, -21.70, u)
        );
        fov = THREE.MathUtils.lerp(26, 26, u);
        roll = 0;
        near = 0.40;
      }
    } else if (panelId === 8) {
      // Panel 8 (61.5–71.5s): Carriage departs, circles fountain, exits iron gate
      // (matches 17-11-06.mp4 6.0–14.0s & panel08 ref, skipping Cinderella peeking out window!)
      const p8Start = ctx.panel.start;
      const winEnd = actorState.p8WindowCutEnd ?? (p8Start + 2.4);
      const wideEnd = actorState.p8WideCutEnd ?? (p8Start + 6.7);
      const car = actorState.carriagePos ?? { x: 0, y: 0, z: -21.7 };

      if (t < winEnd) {
        // Beat 8a (61.5–63.9s): Exact handoff from Panel 7's oval window shot!
        // As the carriage pulls away leftward (-X), widen/tilt smoothly to reveal the grand
        // staircase behind it and the Prince watching from Landing_2!
        const u = easeInOutCubic(Math.min(1, (t - p8Start) / Math.max(0.1, winEnd - p8Start)));
        pos.set(
          THREE.MathUtils.lerp(0.0, 0.35, u),
          THREE.MathUtils.lerp(1.90, 2.35, u),
          THREE.MathUtils.lerp(-18.80, -19.25, u) // stays safely clear of fountain rim (-18.35)
        );
        target.set(
          THREE.MathUtils.lerp(0.0, -1.2, u),
          THREE.MathUtils.lerp(1.90, 4.1, u),
          THREE.MathUtils.lerp(-21.70, -40.5, u)
        );
        fov = THREE.MathUtils.lerp(26, 46, u);
        roll = 0;
        near = u < 0.25 ? 0.40 : 1;
      } else if (t < wideEnd) {
        // Beat 8b (63.9–68.2s): Locked-off (static) dead-center symmetrical fountain shot
        // matching the uploaded fountain reference picture — perched at the foot of the stairs
        // with flanking stair lamps/balustrades framing the bottom corners and the gate centered behind!
        pos.set(0.0, 6.8, -33.2);
        target.set(0.0, 1.85, -10.8);
        fov = 52;
        roll = 0;
        near = 1;
      } else {
        // Beat 8c (68.2–71.5s): Tight zoomed-in side-profile pan from FRONT (galloping white horses)
        // to BACK (golden carriage body, Cinderella in window & rear wheels) matching pictures 2 -> 3!
        // Placed on -X side so horses travel LEFT -> RIGHT across frame, clearing Gate_Left & road lamps.
        const u = easeInOutCubic(Math.min(1, (t - wideEnd) / Math.max(0.1, ctx.panel.end - wideEnd)));
        const horseZ = car.z + 3.8;
        const backZ = car.z - 0.55;
        const aimZ = THREE.MathUtils.lerp(horseZ, backZ, u);
        const camZ = Math.max(15.6, car.z + THREE.MathUtils.lerp(4.6, -1.2, u));
        pos.set(
          -4.55,
          THREE.MathUtils.lerp(1.68, 1.88, u),
          camZ
        );
        target.set(
          car.x,
          THREE.MathUtils.lerp(1.42, 1.72, u),
          aimZ
        );
        fov = THREE.MathUtils.lerp(36, 40, u);
        roll = 0;
        near = 0.5;
      }
    } else if (panelId === 9) {
      // Panel 9 (71.5–76.4s):
      //   Beat 9a (71.5–75.5s, 4.0s): 360° orbit around the crystal slipper flat on its side on Landing_2:
      //     - First 3/4 (71.5–74.5s): steep tight focus on the crystal slipper only (no Prince boots).
      //     - Final 1/4 (74.5–75.5s): sweeps around front (+Z looking -Z) and lowers/opens slightly so
      //       Prince's boots & lower legs enter the frame right behind the slipper!
      //   Beat 9b (75.5–76.4s, 0.9s): Close side/rear-3/4 shot of Prince reaching down into `picking_up`,
      //     cutting immediately to Panel 10 as his hand touches the glass slipper!
      const p9Start = ctx.panel.start;
      const orbitEnd = actorState.p9OrbitEnd ?? (p9Start + 4.0);
      const sx = actorState.slipperPos.x;
      const sy = actorState.slipperPos.y;
      const sz = actorState.slipperPos.z;

      if (t < orbitEnd) {
        const u = Math.max(0, Math.min(1, (t - p9Start) / Math.max(0.1, orbitEnd - p9Start)));
        // Full 360° ending at +PI/2 (+Z looking -Z directly past slipper toward Prince behind it!)
        // First 3/4 (u = 0..0.75, 0..3.0s): strict steep focus on the crystal slipper only.
        // Final 1/4 (u = 0.75..1.0, 3.0..4.0s): brisk ease-out reveal so Prince's boots enter
        // the frame cleanly right after 3.0s (~74.7s) and fill behind the slipper by 75.5s!
        const angle = Math.PI * 0.5 + u * Math.PI * 2;
        const revRaw = Math.max(0, Math.min(1, (u - 0.72) / 0.28));
        const revU = 1 - Math.pow(1 - revRaw, 1.6);
        const r = THREE.MathUtils.lerp(0.72, 1.24, revU);
        const h = THREE.MathUtils.lerp(1.92, 0.86, revU);
        pos.set(
          sx + Math.cos(angle) * r,
          sy + h,
          sz + Math.sin(angle) * r
        );
        target.set(
          sx,
          sy + THREE.MathUtils.lerp(0.03, 0.14, revU),
          sz - THREE.MathUtils.lerp(0.0, 0.24, revU)
        );
        fov = THREE.MathUtils.lerp(34, 42, revU);
        roll = 0;
        near = 0.20;
      } else {
        const u = easeInOutCubic(Math.min(1, (t - orbitEnd) / Math.max(0.1, ctx.panel.end - orbitEnd)));
        const px = actorState.princePos.x;
        const py = actorState.princePos.y;
        const pz = actorState.princePos.z;
        // Side/rear-3/4 angle keeping Prince's full silhouette (head to boots) & slipper framed
        // cleanly, cutting right on hand contact before any empty-handed grab follow-through!
        pos.set(
          px + THREE.MathUtils.lerp(1.62, 1.32, u),
          py + THREE.MathUtils.lerp(1.42, 1.16, u),
          pz - THREE.MathUtils.lerp(2.38, 1.88, u)
        );
        target.set(
          THREE.MathUtils.lerp(sx, px + 0.04, u),
          py + THREE.MathUtils.lerp(0.68, 0.44, u),
          THREE.MathUtils.lerp(sz, sz - 0.12, u)
        );
        fov = THREE.MathUtils.lerp(46, 42, u);
        roll = 0;
        near = 0.30;
      }
    } else if (panelId === 10) {
      // Panel 10 (77.2–85.2s): Front torso-up medium shot of Prince rising from a slight kneel
      // into goalkeeper_idle holding the glass slipper! Smooth rise + zoom to slipper, then tilt up to face.
      // holding the glass slipper between his hands! Slow zoom to slipper, then tilt up to his face.
      const p10Start = ctx.panel.start;
      const slipZoomEnd = actorState.p10SlipperZoomEnd ?? (p10Start + 3.7);
      const hold = actorState.princeHoldSlipperPos;
      const head = actorState.princeHeadPos;
      const px = actorState.princePos.x;
      const pz = actorState.princePos.z;

      if (t < slipZoomEnd) {
        const u = easeInOutCubic(Math.min(1, (t - p10Start) / Math.max(0.1, slipZoomEnd - p10Start)));
        pos.set(
          THREE.MathUtils.lerp(px + 0.14, px + 0.08, u),
          THREE.MathUtils.lerp(head.y - 0.14, hold.y + 0.14, u),
          pz + THREE.MathUtils.lerp(2.42, 1.65, u)
        );
        target.set(
          THREE.MathUtils.lerp(px, hold.x, u),
          THREE.MathUtils.lerp((hold.y + head.y) * 0.5, hold.y + 0.02, u),
          THREE.MathUtils.lerp(pz + 0.18, hold.z, u)
        );
        fov = THREE.MathUtils.lerp(42, 26, u);
        roll = 0;
        near = 0.35;
      } else {
        const u = easeInOutCubic(Math.min(1, (t - slipZoomEnd) / Math.max(0.1, ctx.panel.end - slipZoomEnd)));
        pos.set(
          THREE.MathUtils.lerp(px + 0.08, px + 0.04, u),
          THREE.MathUtils.lerp(hold.y + 0.14, head.y - 0.04, u),
          pz + THREE.MathUtils.lerp(1.65, 1.92, u)
        );
        target.set(
          THREE.MathUtils.lerp(hold.x, head.x, u),
          THREE.MathUtils.lerp(hold.y + 0.02, head.y - 0.08, u),
          THREE.MathUtils.lerp(hold.z, head.z, u)
        );
        fov = THREE.MathUtils.lerp(26, 28, u);
        roll = 0;
        near = 0.35;
      }
    } else if (panelId === 11) {
      // Panel 11 (85.2–95.2s): Matches docs/refs/panel11-12.mp4 (00:00–00:05) with smooth motion
      // (zero horse gallop bounce, zero rapid hoofbeat shake):
      //   - Beat 11a (85.2–88.8s): Outer east (+X) side-tracking shot beside the glowing fountain;
      //     riders sweep RIGHT -> LEFT around the fountain water jets toward the gate.
      //   - Beat 11b (88.8–92.0s): CUT to low dead-center shot outside the open iron gate looking
      //     north (-Z) back at the fountain as the 9-rider V-wedge charges straight out.
      //   - Beat 11c (92.0–95.2s): CUT behind the riders centered on the gate axis looking straight
      //     south (+Z) down the lantern-lined Long_Road toward Cinderella's distant blue glow.
      const p11Start = ctx.panel.start;
      const p11End = ctx.panel.end;
      const gateCutT = actorState.p11GateCutTime ?? (p11Start + 3.6);
      const rearCutT = actorState.p11RearCutTime ?? (p11Start + 6.8);
      const center = actorState.soldierCenterPos ?? { x: 8.35, y: 0, z: -20.9 };

      if (t < gateCutT) {
        const u = Math.min(1, Math.max(0, (t - p11Start) / Math.max(0.1, gateCutT - p11Start)));
        const su = easeInOutCubic(u);
        pos.set(
          THREE.MathUtils.lerp(18.6, 17.8, su),
          THREE.MathUtils.lerp(2.35, 2.50, su),
          THREE.MathUtils.lerp(-18.2, -2.5, su)
        );
        // Smooth flat-ground target blending riders with fountain center (zero horse vertical bounce)
        const aimX = THREE.MathUtils.lerp(center.x * 0.45, center.x * 0.55, su);
        const aimZ = THREE.MathUtils.lerp(center.z - 0.5, center.z + 0.5, su);
        target.set(aimX, 1.85, aimZ);
        fov = THREE.MathUtils.lerp(46, 44, su);
        roll = 0;
        near = 0.8;
      } else if (t < rearCutT) {
        const u = Math.min(1, Math.max(0, (t - gateCutT) / Math.max(0.1, rearCutT - gateCutT)));
        const su = easeInOutCubic(u);
        pos.set(
          0.0,
          THREE.MathUtils.lerp(2.05, 2.35, su),
          THREE.MathUtils.lerp(23.2, 25.0, su)
        );
        target.set(
          0.0,
          THREE.MathUtils.lerp(2.00, 1.75, su),
          THREE.MathUtils.lerp(-3.5, 4.5, su)
        );
        fov = THREE.MathUtils.lerp(42, 46, su);
        // Gentle single smooth roll wave (keeps rubric roll subtle & completely smooth)
        roll = THREE.MathUtils.degToRad(0.55 * Math.sin(u * Math.PI));
        near = 0.8;
      } else {
        const u = Math.min(1, Math.max(0, (t - rearCutT) / Math.max(0.1, p11End - rearCutT)));
        const su = easeInOutCubic(u);
        pos.set(
          0.0,
          THREE.MathUtils.lerp(4.6, 7.6, su),
          THREE.MathUtils.lerp(6.8, 5.0, su)
        );
        target.set(
          0.0,
          THREE.MathUtils.lerp(2.2, 2.0, su),
          THREE.MathUtils.lerp(48.0, 62.0, su)
        );
        fov = THREE.MathUtils.lerp(48, 50, su);
        roll = 0;
        near = 0.8;
      }
    } else if (panelId === 12) {
      // Panel 12 (95.2–102.2s): Matches docs/refs/panel11-12.mp4 (00:06–00:09).
      //   - Exact continuous handoff from Panel 11c end pose: pos(0, 7.6, 5.0), target(0, 2.0, 62.0), fov 50.
      //   - Phase 12a (95.2–98.8s): Smooth vertical crane-up above the gate/courtyard looking
      //     symmetrically down the twin lantern-lined Long_Road.
      //   - Phase 12b (98.8–102.2s): High wide aerial sweep west (-X) revealing palace, receding
      //     soldiers, and distant pale-blue carriage point of light before fade-out.
      const p12Start = ctx.panel.start;
      const p12End = ctx.panel.end;
      const p12Mid = p12Start + (p12End - p12Start) * 0.514; // ~98.8s (3.6s crane + 3.4s wide sweep)

      if (t < p12Mid) {
        const u = easeInOutCubic(Math.min(1, Math.max(0, (t - p12Start) / Math.max(0.1, p12Mid - p12Start))));
        pos.set(
          0.0,
          THREE.MathUtils.lerp(7.6, 38.0, u),
          THREE.MathUtils.lerp(5.0, -4.0, u)
        );
        target.set(
          0.0,
          THREE.MathUtils.lerp(2.0, 3.0, u),
          THREE.MathUtils.lerp(62.0, 72.0, u)
        );
        fov = THREE.MathUtils.lerp(50, 52, u);
        roll = 0;
        near = THREE.MathUtils.lerp(0.8, 1.0, Math.min(1, u * 3));
      } else {
        const u = easeInOutCubic(Math.min(1, Math.max(0, (t - p12Mid) / Math.max(0.1, p12End - p12Mid))));
        pos.set(
          THREE.MathUtils.lerp(0.0, -96.0, u),
          THREE.MathUtils.lerp(38.0, 58.0, u),
          THREE.MathUtils.lerp(-4.0, 16.0, u)
        );
        target.set(
          0.0,
          THREE.MathUtils.lerp(3.0, 4.0, u),
          THREE.MathUtils.lerp(72.0, 42.0, u)
        );
        fov = THREE.MathUtils.lerp(52, 56, u);
        roll = 0;
        near = 1.0;
      }
    } else {
      // Fallback safety pose (holds final Panel 12 frame)
      pos.set(-96.0, 58.0, 16.0);
      target.set(0.0, 4.0, 42.0);
      fov = 56;
      roll = 0;
      near = 1.0;
    }

    // Only clamp above ground with generous margin for wide shots; tight slipper close-up uses 0.12m
    const groundClearance = near < 0.5 ? 0.12 : 0.75;
    const margin = near < 0.5 ? 0.25 : 0.65;
    const collided = resolveCameraCollision(pos, colliders, {
      margin,
      groundClearance,
      sampleFromY: Math.max(pos.y + 4, 22),
    });

    camera.position.copy(pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    if (Math.abs(roll) > 1e-4) {
      camera.rotateZ(roll);
    }
    applyLens(fov, near);

    return { collided, fov, rollDeg: THREE.MathUtils.radToDeg(roll), near };
  }

  return { update };
}
