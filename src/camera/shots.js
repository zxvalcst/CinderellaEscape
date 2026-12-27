import * as THREE from 'three';
import { resolveCameraCollision } from './colliders.js';
import { PASSAGE_OFFSET, resolvePassageCamera } from '../lighting/passageScene.js';

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(x) {
  const t = Math.max(0, Math.min(1, x));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Pure-time camera choreography for Panels 1–3 & 5–6 (Panel 4 placeholder):
 *   - Panel 1 (0–7s): High above the gate crest (y >= 22.8 while z > 7.5 so the
 *     z=8.2 crest ornament NEVER blocks the view!), gliding smoothly over the crest,
 *     pitching down and zooming in (FOV 56 -> 30) across the fountain, waiting
 *     carriage & white horses at the foot of the stairs, and up to the castle door.
 *   - Panel 2 (7–20s): Elevated SIDE tracking shot sweeping around behind and above her.
 *   - Panel 3 (20–29.2s): Side tracking down stairs with yaw & ~15° Dutch roll; then tight
 *     close-up (near=0.08) as the glass slipper tumbles behind her — hard cut mid-tumble (+0.21 m).
 *   - Panel 4 (29.2–35.2s): Inside castle_passage.glb — behind-follow tracking Prince as he
 *     runs & turns right onto the red carpet, then cuts in front going backward with handheld shake.
 *   - Panel 5 (35.2–46.0s):
 *       1) Slipper picks up mid-air tumble & settles on its side on Landing_2; FOV 50 -> 20 -> 50 (near=0.08).
 *       2) Medium side-front shot of Cinderella realizing & glancing back (running_to_turn trimmed).
 *       3) Cut to Cinderella's POV looking up the grand staircase as Prince arrives at the top.
 *   - Panel 6 (46.0–54.0s):
 *       4) Cut to front view of Cinderella reaching for slipper (trimmed edge_slip -> walking_turn_180), carriage behind.
 *       5) Cut to Prince starting down the stairs, camera swinging 180° into an over-the-shoulder view.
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
        THREE.MathUtils.lerp(0.0, 0.0, u),
        THREE.MathUtils.lerp(33.5, 13.8, u),
        THREE.MathUtils.lerp(24.0, 3.8, u)
      );
      // Guarantee clearance above gate arch crest (z=8.2, top=20.5) whenever behind z=7.0
      if (pos.z > 6.5) {
        const crestMinY = 23.0;
        if (pos.y < crestMinY) pos.y = crestMinY;
      }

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
      // Panel 3 (0:20–0:30): Side tracking down stairs with yaw & ~15° Dutch roll,
      // then tight low step-level close-up of the glass slipper tumbling BEHIND her!
      const closeUpActive = actorState.slipperActive && actorState.slipperLocalTime >= 0.22;

      if (!closeUpActive) {
        // Side tracking inside the 9m staircase (clear of balustrades at ±4.50)
        const blendSide = easeInOutCubic(Math.min(1, ctx.localTime / 1.0));
        const backX = 0;
        const backY = cy + 3.2;
        const backZ = cz - 7.8;

        const sideX = 3.2;
        const sideY = cy + 1.55;
        const sideZ = cz + 2.6;

        pos.set(
          THREE.MathUtils.lerp(backX, sideX, blendSide),
          THREE.MathUtils.lerp(backY, sideY, blendSide),
          THREE.MathUtils.lerp(backZ, sideZ, blendSide)
        );
        target.set(cx, cy + 1.0, cz + 0.4);
        roll = THREE.MathUtils.degToRad(15) * actorState.slipFactor;
        fov = 50;
        near = 1;
      } else {
        // Tight step-level close-up matching glass_slippers.mp4!
        // Her blue dress sweeps out of frame to the right (+Z) while the slipper
        // tumbles on the dark stone steps right in front of the lens.
        const sx = actorState.slipperPos.x;
        const sy = actorState.slipperPos.y;
        const sz = actorState.slipperPos.z;
        const cuU = Math.min(1, (actorState.slipperLocalTime - 0.22) / 2.8);

        pos.set(
          sx + THREE.MathUtils.lerp(1.18, 0.98, cuU),
          sy + THREE.MathUtils.lerp(0.28, 0.20, cuU),
          sz + THREE.MathUtils.lerp(0.36, 0.18, cuU)
        );
        target.set(sx, sy + 0.04, sz);
        fov = THREE.MathUtils.lerp(36, 32, cuU);
        roll = THREE.MathUtils.degToRad(4) * (1 - cuU); // tiny settle tilt out of stumble
        near = 0.08; // temporary close-up near plane (restored to 1 on all other shots!)
      }
    } else if (panelId === 4) {
      // Panel 4 (29.2–35.2s) inside castle_passage.glb (ref: docs/refs/panels5-6.mp4 @ 0.00–0.04)
      const local = t - 29.2; // 0..6.0s
      const pl = actorState.princeLocalPos;
      const localCam = pos;

      if (local < 2.95) {
        // Follow from behind as he runs in West Leg & turns 90° RIGHT onto the red carpet
        const turnU = easeInOutCubic(smoothstep(1.15, 2.25, local));
        const heading = THREE.MathUtils.lerp(Math.PI, Math.PI * 0.5, turnU); // -Z -> +X
        const fx = Math.sin(heading);
        const fz = Math.cos(heading);
        const distBack = THREE.MathUtils.lerp(2.55, 3.15, turnU);

        localCam.set(
          pl.x - fx * distBack,
          THREE.MathUtils.lerp(0.95, 1.52, smoothstep(0.35, 2.3, local)),
          pl.z - fz * distBack
        );
        resolvePassageCamera(localCam, 0.55);

        pos.copy(localCam).add(PASSAGE_OFFSET);
        target.set(
          PASSAGE_OFFSET.x + pl.x + fx * 3.0,
          PASSAGE_OFFSET.y + pl.y + 1.10,
          PASSAGE_OFFSET.z + pl.z + fz * 3.0
        );
        fov = THREE.MathUtils.lerp(48, 44, smoothstep(1.2, 2.6, local));
        roll = 0;
        near = 0.45;
      } else {
        // Front view moving backward down the golden candlelit hall with subtle handheld shake
        const u = smoothstep(2.95, 6.0, local);
        const ahead = THREE.MathUtils.lerp(6.8, 3.3, u);
        const shakeX = 0.032 * Math.sin(local * 11.3) + 0.018 * Math.sin(local * 23.7);
        const shakeY = 0.042 * Math.sin(local * 9.8 + 0.6) + 0.020 * Math.sin(local * 19.4);
        roll = THREE.MathUtils.degToRad(0.75 * Math.sin(local * 7.2) + 0.35 * Math.sin(local * 15.1));

        localCam.set(
          pl.x + ahead,
          1.62 + shakeY,
          pl.z + shakeX
        );
        resolvePassageCamera(localCam, 0.55);

        pos.copy(localCam).add(PASSAGE_OFFSET);
        target.set(
          PASSAGE_OFFSET.x + pl.x,
          PASSAGE_OFFSET.y + pl.y + 1.28 + shakeY * 0.35,
          PASSAGE_OFFSET.z + pl.z + shakeX * 0.35
        );
        fov = THREE.MathUtils.lerp(46, 42, u);
        near = 0.45;
      }

      // Skip courtyard collider pass (we already clamped inside the passage L-corridor!)
      camera.position.copy(pos);
      camera.up.set(0, 1, 0);
      camera.lookAt(target);
      if (Math.abs(roll) > 1e-4) {
        camera.rotateZ(roll);
      }
      applyLens(fov, near);
      return { collided: false, fov, rollDeg: THREE.MathUtils.radToDeg(roll), near };
    } else if (panelId === 5) {
      // Panel 5 (35.2–46.0s):
      //   1) 35.2–41.2s: Slipper settles flat on its side on Landing_2; FOV 50 -> 20, hold, 20 -> 50
      //   2) 41.2–43.2s: Medium shot of Cinderella realizing & glancing back (running_to_turn trimmed)
      //   3) 43.2–46.0s: Cut to Prince arriving at top of stairs from Cinderella's POV
      const sx = actorState.slipperPos.x;
      const sy = actorState.slipperPos.y;
      const sz = actorState.slipperPos.z;

      if (t < 41.2) {
        const local = t - 35.2; // 0..6.0s
        // Zoom in (0.8..2.6s), hold (2.6..4.6s), zoom out (4.6..6.0s)
        let zoomU = 0;
        if (local < 0.8) {
          zoomU = 0;
        } else if (local < 2.6) {
          zoomU = easeInOutCubic((local - 0.8) / 1.8);
        } else if (local < 4.6) {
          zoomU = 1;
        } else {
          zoomU = 1 - easeInOutCubic((local - 4.6) / 1.4);
        }

        const settleU = smoothstep(0, 1.4, local);
        pos.set(
          sx + THREE.MathUtils.lerp(1.05, 0.90, settleU),
          sy + THREE.MathUtils.lerp(0.28, 0.19, zoomU),
          sz + THREE.MathUtils.lerp(0.42, 0.28, zoomU)
        );
        target.set(sx, sy + 0.045, sz);
        fov = THREE.MathUtils.lerp(50, 20, zoomU);
        roll = 0;
        near = 0.08;
      } else if (t < 43.2) {
        // Beat 2: Cinderella realizes and glances back (docs/refs/panels5-6.mp4 @ 00:05)
        const u = smoothstep(0, 1, (t - 41.2) / 2.0);
        pos.set(
          cx + THREE.MathUtils.lerp(1.95, 1.72, u),
          cy + THREE.MathUtils.lerp(1.42, 1.38, u),
          cz + THREE.MathUtils.lerp(2.40, 1.95, u)
        );
        target.set(cx, cy + 1.18, cz - 0.12);
        fov = THREE.MathUtils.lerp(42, 38, u);
        roll = 0;
        near = 1;
      } else {
        // Beat 3: Prince arriving at top of stairs, seen from Cinderella's POV (@ 00:06)
        const px = actorState.princePos.x;
        const py = actorState.princePos.y;
        const pz = actorState.princePos.z;
        pos.set(cx, cy + 1.46, cz + 0.15);
        target.set(px, py + 1.12, Math.max(-70.8, pz));
        fov = 38;
        roll = 0;
        near = 1;
      }
    } else if (panelId === 6) {
      // Panel 6 (46.0–54.0s):
      //   4) 46.0–48.8s: Front view of Cinderella mid-trip reaching for slipper (trimmed edge_slip -> walking_turn_180 -> run), carriage behind
      //   5) 48.8–54.0s: Cut to Prince starting down stairs, camera swinging 180° into OTS view
      if (t < 48.8) {
        const u = (t - 46.0) / 2.8;
        pos.set(
          THREE.MathUtils.lerp(0.42, 0.28, u),
          6.42,
          THREE.MathUtils.lerp(-49.60, -49.35, u)
        );
        // Frame Cinderella heroically with the glowing golden carriage behind her shoulders (@ 00:07–00:09)
        target.set(cx * 0.4, cy + THREE.MathUtils.lerp(0.90, 1.05, smoothstep(0.45, 0.85, u)), cz + 0.15);
        fov = 44;
        roll = 0;
        near = 1;
      } else {
        // Beat 5: Prince descends grand staircase; camera swings 180° around his +X side into OTS (@ 00:10–00:11)
        const local = t - 48.8; // 0..5.2s
        const swingU = easeInOutCubic(smoothstep(0.6, 3.6, local));
        const px = actorState.princePos.x;
        const py = actorState.princePos.y;
        const pz = actorState.princePos.z;

        const theta = THREE.MathUtils.lerp(0.18, Math.PI - 0.30, swingU);
        const rx = 2.95; // stays well inside 9 m staircase balustrades (±4.5 m)
        const rz = THREE.MathUtils.lerp(4.20, 2.75, swingU);

        pos.set(
          px + Math.sin(theta) * rx,
          py + THREE.MathUtils.lerp(1.42, 1.88, swingU),
          pz + Math.cos(theta) * rz
        );

        const lookFrontX = px;
        const lookFrontY = py + 1.15;
        const lookFrontZ = pz;

        const lookOtsX = cx * 0.35;
        const lookOtsY = cy + 0.95;
        const lookOtsZ = Math.min(-21.7, cz + 6.0);

        const lookBlend = easeInOutCubic(smoothstep(0.35, 0.92, swingU));
        target.set(
          THREE.MathUtils.lerp(lookFrontX, lookOtsX, lookBlend),
          THREE.MathUtils.lerp(lookFrontY, lookOtsY, lookBlend),
          THREE.MathUtils.lerp(lookFrontZ, lookOtsZ, lookBlend)
        );
        fov = THREE.MathUtils.lerp(46, 52, swingU);
        roll = 0;
        near = 1;
      }
    } else {
      // Panels 4 & 7–12 not implemented yet: hold final close-up frame
      pos.set(actorState.slipperPos.x + 0.98, actorState.slipperPos.y + 0.2, actorState.slipperPos.z + 0.18);
      target.set(actorState.slipperPos.x, actorState.slipperPos.y + 0.04, actorState.slipperPos.z);
      fov = 32;
      roll = 0;
      near = 0.08;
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
