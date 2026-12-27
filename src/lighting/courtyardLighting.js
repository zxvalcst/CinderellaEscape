import * as THREE from 'three';

function convertUnlitMaterial(oldMat) {
  const name = oldMat.name || '';
  const isFlame = /^flame$/i.test(name);
  const isLantern = /^lantern$/i.test(name);
  const isWater = /^water$/i.test(name);
  const isWaterJet = /^water_jet$/i.test(name);

  if (isFlame || isLantern) {
    return new THREE.MeshStandardMaterial({
      name,
      color: isFlame ? 0xffc66e : 0xffdfa2,
      emissive: isFlame ? 0xff8c24 : 0xffa642,
      emissiveIntensity: isFlame ? 2.8 : 1.6,
      roughness: 0.4,
      metalness: 0,
      side: THREE.DoubleSide,
      map: oldMat.map ?? null,
    });
  }

  if (isWater || isWaterJet) {
    return new THREE.MeshPhysicalMaterial({
      name,
      color: isWaterJet ? 0xaedcff : 0x24557a,
      roughness: isWaterJet ? 0.15 : 0.08,
      metalness: 0.05,
      transmission: 0,
      transparent: true,
      opacity: isWaterJet ? 0.52 : 0.72,
      reflectivity: 0.9,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      side: THREE.DoubleSide,
      depthWrite: false,
      map: oldMat.map ?? null,
    });
  }

  // Convert MeshBasicMaterial (from KHR_materials_unlit) → lit MeshStandardMaterial
  const mat = new THREE.MeshStandardMaterial({
    name,
    color: oldMat.color ? oldMat.color.clone() : new THREE.Color(0xffffff),
    map: oldMat.map ?? null,
    transparent: Boolean(oldMat.transparent),
    opacity: oldMat.opacity ?? 1,
    alphaTest: oldMat.alphaTest ?? 0,
    side: oldMat.side ?? THREE.FrontSide,
    roughness: /stone|rock|road|grass|hedge/i.test(name) ? 0.88 : 0.78,
    metalness: /metal/i.test(name) ? 0.7 : 0.04,
  });

  if (mat.transparent && mat.opacity < 0.95) {
    mat.depthWrite = false;
  }
  return mat;
}

/**
 * Converts unlit MeshBasicMaterial instances in the courtyard to lit PBR materials,
 * upgrades water/flame materials, and sets shadow flags across meshes.
 */
export function upgradeCourtyardMaterials(courtyardRoot) {
  const matCache = new Map();
  let convertedCount = 0;

  const swap = (m) => {
    if (!m) return m;
    if (matCache.has(m)) return matCache.get(m);

    let next = m;
    const isSpecial = /^(flame|lantern|water|water_jet)$/i.test(m.name || '');
    if (m.type === 'MeshBasicMaterial' || isSpecial) {
      next = convertUnlitMaterial(m);
      convertedCount += 1;
    } else if (m.isMeshStandardMaterial && /metal/i.test(m.name || '')) {
      m.metalness = Math.max(m.metalness ?? 0, 0.65);
      m.roughness = Math.min(m.roughness ?? 1, 0.42);
    }
    matCache.set(m, next);
    return next;
  };

  courtyardRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map(swap);
    } else {
      obj.material = swap(obj.material);
    }

    const name = obj.name || '';
    const isFlame = /Flame_/i.test(name);
    const isWater = /Fountain_Water|Water_Jet/i.test(name);
    const isGroundOnly = /Ground_Far|Long_Road|Courtyard_Road|Upper_Lawn|Forecourt_Circle|Forecourt_InnerRing/i.test(name);

    obj.castShadow = !isFlame && !isWater && !isGroundOnly;
    obj.receiveShadow = !isFlame;
  });

  return { convertedCount };
}

/**
 * Collects representative Flame_* world positions to attach warm torch PointLights
 * without exceeding WebGL uniform limits.
 */
export function collectLampPositions(courtyardRoot) {
  courtyardRoot.updateMatrixWorld(true);
  const picks = [
    'Flame_fountain0',
    'Flame_fountain2',
    'Flame_fountain4',
    'Flame_0L',
    'Flame_0R',
    'Flame_1L',
    'Flame_2R',
    'Flame_3L',
    'Flame_3R',
    'Flame_arch-1',
    'Flame_arch1',
    'Flame_forecourt0',
    'Flame_forecourt9',
    'Flame_road-1_1',
    'Flame_road1_1',
  ];
  const box = new THREE.Box3();
  const positions = [];
  for (const name of picks) {
    const obj = courtyardRoot.getObjectByName(name);
    if (!obj) continue;
    box.setFromObject(obj);
    if (!box.isEmpty()) {
      positions.push({ name, pos: box.getCenter(new THREE.Vector3()) });
    }
  }
  return positions;
}

/**
 * Sets up Night Palace lighting (default) and Studio inspection lighting toggle.
 */
export function setupCourtyardLighting(scene, courtyardRoot) {
  const nightGroup = new THREE.Group();
  nightGroup.name = 'NightLights';

  // Ambient + Hemisphere (cool moonlight sky, dark slate ground bounce)
  const ambient = new THREE.AmbientLight(0x284074, 0.55);
  nightGroup.add(ambient);

  const hemi = new THREE.HemisphereLight(0x4c72b8, 0x1a1e2e, 0.65);
  nightGroup.add(hemi);

  // Moonlight directional key light with soft shadows covering fountain, stairs, gate, carriage
  const moon = new THREE.DirectionalLight(0x9bc0ff, 1.85);
  moon.position.set(-28, 52, 24);
  moon.target.position.set(0, 4, -26);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.near = 5;
  moon.shadow.camera.far = 160;
  const d = 48;
  moon.shadow.camera.left = -d;
  moon.shadow.camera.right = d;
  moon.shadow.camera.top = d;
  moon.shadow.camera.bottom = -d;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.04;
  nightGroup.add(moon);
  nightGroup.add(moon.target);

  // Subtle rim light from behind castle to separate silhouettes
  const rim = new THREE.DirectionalLight(0x6e9eff, 0.45);
  rim.position.set(18, 26, -85);
  nightGroup.add(rim);

  // Warm flickering torch PointLights placed at real Flame_* meshes
  const lampPositions = collectLampPositions(courtyardRoot);
  const torchLights = [];
  for (const { name, pos } of lampPositions) {
    const intensity = /fountain|arch/i.test(name) ? 26 : 16;
    const distance = /fountain|arch/i.test(name) ? 22 : 16;
    const pt = new THREE.PointLight(0xffa94d, intensity, distance, 1.7);
    pt.position.set(pos.x, pos.y + 0.25, pos.z);
    pt.userData.baseIntensity = intensity;
    pt.userData.phase = torchLights.length * 1.37;
    nightGroup.add(pt);
    torchLights.push(pt);
  }

  scene.add(nightGroup);

  // Studio inspection group (bright neutral lights)
  const studioGroup = new THREE.Group();
  studioGroup.name = 'StudioLights';
  studioGroup.visible = false;
  studioGroup.add(new THREE.HemisphereLight(0xe4eeff, 0x3b4459, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.8);
  key.position.set(35, 65, 45);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.left = -50;
  key.shadow.camera.right = 50;
  key.shadow.camera.top = 50;
  key.shadow.camera.bottom = -50;
  key.shadow.camera.far = 200;
  studioGroup.add(key);
  scene.add(studioGroup);

  // Subtle dark blue night background + fog
  const nightBg = new THREE.Color(0x0a1326);
  const nightFog = new THREE.FogExp2(0x0b152b, 0.0045);
  const studioBg = new THREE.Color(0x1e2636);

  function setMood(mood = 'night') {
    const isNight = mood === 'night';
    nightGroup.visible = isNight;
    studioGroup.visible = !isNight;
    scene.background = isNight ? nightBg : studioBg;
    scene.fog = isNight ? nightFog : null;
  }

  function updateFlicker(timeSec) {
    if (!nightGroup.visible) return;
    for (const pt of torchLights) {
      const f =
        1 +
        0.08 * Math.sin(timeSec * 5.2 + pt.userData.phase) +
        0.05 * Math.sin(timeSec * 11.7 + pt.userData.phase * 2.1);
      pt.intensity = pt.userData.baseIntensity * f;
    }
  }

  setMood('night');
  return { setMood, updateFlicker, lampCount: torchLights.length, moon, torchLights };
}
