import * as THREE from 'three';

/**
 * Isolated world offset for castle_passage.glb so it never overlaps or bleeds
 * light/fog into the exterior castle_courtyard.glb.
 */
export const PASSAGE_OFFSET = new THREE.Vector3(500, 0, 500);

/**
 * Measured interior L-shaped corridor geometry at scale = 1.0 (1 u = 1 m):
 *   - Floor (Object_64): Y = 0.00, X = [-8.75, 30.49], Z = [-3.22, 13.42]
 *   - Carpet (Object_66): X = [3.14, 23.36], Z = [-2.63, 0.94] (width 3.57 m, center Z = -0.85)
 *   - Ceiling (Object_136): Y = 8.32 (arch beam at X ≈ 14 lowers clearance to Y = 6.41)
 *   - West Leg (entrance from Object_60 door @ Z = 6.11):
 *       X = [-2.80, 4.33], Z = [-3.22, 6.11] (7.13 m wide)
 *   - Long Hallway (eastward along red carpet):
 *       X = [-2.80, 28.11], Z = [-3.22, 1.48] (4.70 m wide)
 *   - South-wall side table + vase (Object_134/86/126):
 *       X = [15.25, 17.11], Z = [0.69, 1.43]
 */
export const PASSAGE_BOUNDS = {
  floorY: 0.0,
  carpetCenterZ: -0.85,
  carpetMinX: 3.14,
  carpetMaxX: 23.36,
  carpetMinZ: -2.63,
  carpetMaxZ: 0.94,
  westLeg: { minX: -2.80, maxX: 4.33, minZ: -3.22, maxZ: 6.11 },
  longHall: { minX: -2.80, maxX: 28.11, minZ: -3.22, maxZ: 1.48 },
  tableBox: { minX: 15.25, maxX: 17.11, minZ: 0.69, maxZ: 1.43 },
  pipeBox: { minX: 9.58, maxX: 9.90, minZ: -3.09, maxZ: -2.65 },
  minCamY: 0.28,
  maxCamY: 5.60, // stays safely under arch beam at Y = 6.41
};

function convertPassageMaterial(oldMat, meshName) {
  const isCarpet = /Object_66/i.test(meshName);
  const isFloor = /Object_64/i.test(meshName);
  const isWindow = /Object_138|Object_140/i.test(meshName);

  if (isWindow) {
    return new THREE.MeshStandardMaterial({
      name: oldMat?.name || meshName,
      color: oldMat?.color ? oldMat.color.clone() : new THREE.Color(0x304a78),
      emissive: new THREE.Color(0x28406e),
      emissiveIntensity: 0.65,
      map: oldMat?.map ?? null,
      roughness: 0.25,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
  }

  const mat = new THREE.MeshStandardMaterial({
    name: oldMat?.name || meshName,
    color: oldMat?.color ? oldMat.color.clone() : new THREE.Color(0xffffff),
    map: oldMat?.map ?? null,
    transparent: Boolean(oldMat?.transparent),
    opacity: oldMat?.opacity ?? 1,
    alphaTest: oldMat?.alphaTest ?? 0,
    side: oldMat?.side ?? THREE.FrontSide,
    // Subtle polished marble floor vs matte velvet carpet vs warm gilded plaster walls
    roughness: isCarpet ? 0.94 : isFloor ? 0.34 : 0.78,
    metalness: isFloor ? 0.08 : isCarpet ? 0.0 : 0.06,
  });

  if (mat.transparent && mat.opacity < 0.95) {
    mat.depthWrite = false;
  }
  return mat;
}

/**
 * Upgrades all 66 unlit MeshBasicMaterials in castle_passage.glb to lit PBR
 * materials, sets shadows, and creates a warm flickering candlelit lighting rig.
 */
export function setupCastlePassage(scene, passageRoot) {
  const group = new THREE.Group();
  group.name = 'CastlePassageGroup';
  group.position.copy(PASSAGE_OFFSET);
  group.visible = false;

  const matCache = new Map();
  let convertedCount = 0;

  passageRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const isFloorOrCarpet = /Object_(64|66)/i.test(obj.name || '');

    const swap = (m) => {
      if (!m) return m;
      const key = `${m.uuid}_${isFloorOrCarpet ? obj.name : ''}`;
      if (matCache.has(key)) return matCache.get(key);
      let next = m;
      if (m.type === 'MeshBasicMaterial' || isFloorOrCarpet || /Object_138|Object_140/i.test(obj.name || '')) {
        next = convertPassageMaterial(m, obj.name || '');
        convertedCount += 1;
      }
      matCache.set(key, next);
      return next;
    };

    obj.material = Array.isArray(obj.material) ? obj.material.map(swap) : swap(obj.material);
    obj.castShadow = !isFloorOrCarpet;
    obj.receiveShadow = true;
    // Keep skinned passage meshes from frustum-culling away during close interior shots
    obj.frustumCulled = false;
  });

  group.add(passageRoot);

  // --- Warm golden-yellow candlelit interior lighting (isolated inside passage group; +20% brighter) ---
  const lightGroup = new THREE.Group();
  lightGroup.name = 'PassageLights';

  const ambient = new THREE.AmbientLight(0x3a2408, 0.26);
  lightGroup.add(ambient);

  const hemi = new THREE.HemisphereLight(0xffb838, 0x201204, 0.29);
  lightGroup.add(hemi);

  // Soft warm golden directional key (+20%)
  const key = new THREE.DirectionalLight(0xffb942, 0.34);
  key.position.set(12, 8.8, -1.2);
  key.target.position.set(10, 0, -0.85);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 40;
  key.shadow.camera.left = -24;
  key.shadow.camera.right = 24;
  key.shadow.camera.top = 12;
  key.shadow.camera.bottom = -12;
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.03;
  lightGroup.add(key);
  lightGroup.add(key.target);

  // Flickering rich amber-yellow chandelier PointLights (+20%)
  const candleSpecs = [
    { pos: [0.8, 3.8, 4.4], intensity: 7.2, distance: 13 },
    { pos: [0.8, 4.0, 0.2], intensity: 6.0, distance: 13 }, // dimmer back corner so far west end recedes moodily
    { pos: [5.5, 4.2, -0.85], intensity: 9.6, distance: 14 },
    { pos: [10.5, 4.2, -0.85], intensity: 10.8, distance: 14 },
    { pos: [15.5, 4.2, -0.85], intensity: 10.8, distance: 14 },
    { pos: [20.5, 4.2, -0.85], intensity: 9.6, distance: 14 },
    { pos: [25.2, 4.0, -0.85], intensity: 7.2, distance: 13 },
  ];

  const candleLights = [];
  candleSpecs.forEach((spec, idx) => {
    const pt = new THREE.PointLight(0xffa726, spec.intensity, spec.distance, 1.85);
    pt.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
    pt.userData.baseIntensity = spec.intensity;
    pt.userData.phase = idx * 1.43;
    lightGroup.add(pt);
    candleLights.push(pt);
  });

  // Subtle warm golden rim/fill near Prince (+20%)
  const princeFollowLight = new THREE.PointLight(0xffbc4a, 2.5, 7.0, 1.9);
  princeFollowLight.position.set(1, 2.5, 3);
  lightGroup.add(princeFollowLight);

  group.add(lightGroup);
  scene.add(group);

  const passageBg = new THREE.Color(0x100902);
  const passageFog = new THREE.FogExp2(0x140c03, 0.036);

  function updateAtTime(timeSec, princeLocalPos = null) {
    for (const pt of candleLights) {
      const f =
        1 +
        0.08 * Math.sin(timeSec * 6.1 + pt.userData.phase) +
        0.05 * Math.sin(timeSec * 12.9 + pt.userData.phase * 1.7);
      pt.intensity = pt.userData.baseIntensity * f;
    }
    if (princeLocalPos) {
      princeFollowLight.position.set(princeLocalPos.x + 0.9, princeLocalPos.y + 2.45, princeLocalPos.z + 0.35);
    }
  }

  return {
    group,
    lightGroup,
    offset: PASSAGE_OFFSET,
    convertedCount,
    candleCount: candleLights.length,
    passageBg,
    passageFog,
    setVisible(v) {
      group.visible = Boolean(v);
    },
    updateAtTime,
  };
}

/**
 * Clamps a passage-local XZ position inside the L-shaped corridor and outside
 * the south-wall table (Object_134/86/126) and north-wall pipe (Object_10).
 */
export function resolvePassageXZ(localX, localZ, margin = 0.45) {
  let x = localX;
  let z = localZ;
  const wl = PASSAGE_BOUNDS.westLeg;
  const lh = PASSAGE_BOUNDS.longHall;

  // Determine which leg we belong in (corner overlap zone is X <= maxX - margin, Z <= lh.maxZ - margin)
  const inWestLegX = x <= wl.maxX - margin;
  if (z > lh.maxZ - margin && inWestLegX) {
    x = THREE.MathUtils.clamp(x, wl.minX + margin, wl.maxX - margin);
    z = THREE.MathUtils.clamp(z, wl.minZ + margin, wl.maxZ - margin);
  } else if (x > wl.maxX - margin) {
    x = THREE.MathUtils.clamp(x, lh.minX + margin, lh.maxX - margin);
    z = THREE.MathUtils.clamp(z, lh.minZ + margin, lh.maxZ - margin);
  } else {
    x = THREE.MathUtils.clamp(x, wl.minX + margin, wl.maxX - margin);
    z = THREE.MathUtils.clamp(z, wl.minZ + margin, wl.maxZ - margin);
  }

  // Keep clear of south-wall table/vase (Object_134/86/126) and north-wall pipe (Object_10)
  for (const box of [PASSAGE_BOUNDS.tableBox, PASSAGE_BOUNDS.pipeBox]) {
    const minX = box.minX - margin;
    const maxX = box.maxX + margin;
    const minZ = box.minZ - margin;
    const maxZ = box.maxZ + margin;
    if (x > minX && x < maxX && z > minZ && z < maxZ) {
      const dN = z - minZ;
      const dS = maxZ - z;
      if (dN < dS) z = minZ;
      else z = maxZ;
    }
  }

  return { x, z };
}

export function resolvePassageCamera(localPos, margin = 0.55) {
  const safe = resolvePassageXZ(localPos.x, localPos.z, margin);
  localPos.x = safe.x;
  localPos.z = safe.z;
  localPos.y = THREE.MathUtils.clamp(localPos.y, PASSAGE_BOUNDS.minCamY, PASSAGE_BOUNDS.maxCamY);
  return localPos;
}
