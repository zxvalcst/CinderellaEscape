import * as THREE from 'three';
import { resolveCameraCollision } from './colliders.js';

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(x) {
  const t = Math.max(0, Math.min(1, x));
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Pure-time camera choreography for Panels 1–3 (0:00–0:35):
 *   - Panel 1 (0–7s): High above the gate crest (y >= 22.8 while z > 7.5 so the
 *     z=8.2 crest ornament NEVER blocks the view!), gliding smoothly over the crest,
 *     pitching down and zooming in (FOV 56 -> 30) across the fountain, waiting
 *     carriage & white horses at the foot of the stairs, and up to the castle door.
 *   - Panel 2 (7–25s): Matches cinderella_escape.mp4 & panel02 ref:
 *     starts on an elevated SIDE tracking shot as Cinderella crosses the forecourt,
 *     then sweeps around behind and above her until she runs straight through the
 *     center of the arch looking out toward the courtyard & glowing carriage below.
 *   - Panel 3 (25–35s): Side tracking down the stairs with yaw & ~15° Dutch roll
 *     during her stumble; then cuts to a tight step-level CLOSE-UP (near=0.08,
 *     FOV=34, distance ~1.05m) matching glass_slippers.mp4 as her blue dress exits
 *     frame and the glass slipper tumbles behind her on the stairs — hard cutting
 *     at t=35.0s before it finishes landing!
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
    } else {
      // Panels 4–12 not implemented yet: hold final close-up frame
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
