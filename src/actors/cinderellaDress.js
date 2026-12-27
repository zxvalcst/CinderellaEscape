import * as THREE from 'three';

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Finds Cinderella's `Skirt_Dress` SkinnedMesh (falls back to name containing "skirt" or "dress").
 */
export function findSkirtMesh(root) {
  let exact = null;
  let fallback = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.name === 'Skirt_Dress') exact = o;
    else if (!fallback && /skirt/i.test(o.name)) fallback = o;
  });
  return exact ?? fallback;
}

/**
 * Adds a runtime morph target named `tuck` to `Skirt_Dress` that pulls the lower
 * skirt inward radially while leaving the waist (top ring) completely unchanged.
 *
 * Because Three.js applies morph targets before skinning on SkinnedMesh, the
 * tucked silhouette keeps deforming smoothly during `sitting` and `standing_to_crouch`.
 */
export function addSkirtTuckMorph(root, {
  targetRadiusRatioX = 0.24,
  targetRadiusRatioZ = 0.28,
  waistPreserveFraction = 0.14,
  liftHemFraction = 0.04,
} = {}) {
  const mesh = findSkirtMesh(root);
  if (!mesh?.geometry?.attributes?.position) {
    return { mesh: null, info: null };
  }

  const geom = mesh.geometry;
  // Already attached?
  if (mesh.morphTargetDictionary && mesh.morphTargetDictionary.tuck !== undefined) {
    return { mesh, info: mesh.userData.skirtTuckInfo ?? null };
  }

  const pos = geom.attributes.position;
  const count = pos.count;

  // Compute local bounding box along Y (works in rest bind pose of FBX geometry)
  // Auto-detect which axis is vertical (longest range near waist→hem vs horizontal width).
  geom.computeBoundingBox();
  const bb = geom.boundingBox;
  const size = bb.getSize(new THREE.Vector3());

  // Determine vertical axis in geometry space using actual world up transformed into mesh local space
  root.updateMatrixWorld(true);
  const invWorld = mesh.matrixWorld.clone().invert();
  const localUp = new THREE.Vector3(0, 1, 0).transformDirection(invWorld);
  const absUp = [Math.abs(localUp.x), Math.abs(localUp.y), Math.abs(localUp.z)];
  const upIdx = absUp.indexOf(Math.max(...absUp));
  const upSign = (upIdx === 0 ? localUp.x : upIdx === 1 ? localUp.y : localUp.z) >= 0 ? 1 : -1;

  const coord = (i, axis) =>
    axis === 0 ? pos.getX(i) : axis === 1 ? pos.getY(i) : pos.getZ(i);

  const horizAxes = [0, 1, 2].filter((a) => a !== upIdx);
  const aX = horizAxes[0];
  const aZ = horizAxes[1];

  // Find hem (lowest along up) and waist (highest along up)
  let minU = Infinity;
  let maxU = -Infinity;
  for (let i = 0; i < count; i++) {
    const u = coord(i, upIdx) * upSign;
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
  }
  const height = Math.max(1e-5, maxU - minU);

  // Waist center from the top 8% of vertices
  let wSumX = 0;
  let wSumZ = 0;
  let wCount = 0;
  let maxWaistR = 0;
  for (let i = 0; i < count; i++) {
    const fracFromTop = (maxU - coord(i, upIdx) * upSign) / height;
    if (fracFromTop <= 0.08) {
      wSumX += coord(i, aX);
      wSumZ += coord(i, aZ);
      wCount += 1;
    }
  }
  const centerX = wCount > 0 ? wSumX / wCount : (bb.min.getComponent(aX) + bb.max.getComponent(aX)) * 0.5;
  const centerZ = wCount > 0 ? wSumZ / wCount : (bb.min.getComponent(aZ) + bb.max.getComponent(aZ)) * 0.5;

  for (let i = 0; i < count; i++) {
    const fracFromTop = (maxU - coord(i, upIdx) * upSign) / height;
    if (fracFromTop <= 0.08) {
      const r = Math.hypot(coord(i, aX) - centerX, coord(i, aZ) - centerZ);
      if (r > maxWaistR) maxWaistR = r;
    }
  }

  // Build morphed position array (NOTE: Three.js expects *absolute* target positions when morphTargetsRelative=false)
  const targetArr = new Float32Array(pos.array.length);
  targetArr.set(pos.array);

  const setAxis = (idx, axis, val) => {
    targetArr[idx * 3 + axis] = val;
  };

  for (let i = 0; i < count; i++) {
    const x = coord(i, aX);
    const z = coord(i, aZ);
    const uSigned = coord(i, upIdx);
    const u = uSigned * upSign;
    const t = (maxU - u) / height; // 0 = waist (top), 1 = hem (bottom)

    if (t <= waistPreserveFraction) continue;

    // Smooth radial tuck factor (0 near waist → 1 at lower skirt/hem)
    const w = smoothstep(waistPreserveFraction, 0.78, t);
    const dx = x - centerX;
    const dz = z - centerZ;

    // Lerp radius factor from 1.0 → targetRadiusRatio, keeping slightly tighter than outer bell
    const scaleX = 1.0 + (targetRadiusRatioX - 1.0) * w;
    const scaleZ = 1.0 + (targetRadiusRatioZ - 1.0) * w;

    setAxis(i, aX, centerX + dx * scaleX);
    setAxis(i, aZ, centerZ + dz * scaleZ);

    // Slight upward lift of the bottom hem so skirt clears carriage floor cleanly
    const hemLift = smoothstep(0.45, 1.0, t) * height * liftHemFraction;
    setAxis(i, upIdx, uSigned + hemLift * upSign);
  }

  const morphAttr = new THREE.Float32BufferAttribute(targetArr, 3);
  morphAttr.name = 'tuck';
  geom.morphAttributes.position = [morphAttr];
  geom.morphTargetsRelative = false;

  mesh.updateMorphTargets();
  mesh.morphTargetDictionary = { tuck: 0 };
  mesh.morphTargetInfluences = [0];

  const info = {
    meshName: mesh.name,
    vertexCount: count,
    localSize: [+size.x.toFixed(2), +size.y.toFixed(2), +size.z.toFixed(2)],
    upAxis: ['x', 'y', 'z'][upIdx],
    upSign,
    waistCenter: [+centerX.toFixed(2), +centerZ.toFixed(2)],
    waistMaxRadius: +maxWaistR.toFixed(2),
    targetRadiusRatioX,
    targetRadiusRatioZ,
    waistPreserveFraction,
  };
  mesh.userData.skirtTuckInfo = info;
  return { mesh, info };
}

export function setSkirtTuck(root, value) {
  const mesh = findSkirtMesh(root);
  if (!mesh?.morphTargetInfluences) return;
  const idx = mesh.morphTargetDictionary?.tuck ?? 0;
  mesh.morphTargetInfluences[idx] = Math.max(0, Math.min(1, value));
}

export function setSkirtVisible(root, visible) {
  const mesh = findSkirtMesh(root);
  if (mesh) mesh.visible = Boolean(visible);
}
