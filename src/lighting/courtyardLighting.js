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
 * Ensures the white horses' PBR materials reflect diffuse & specular light cleanly
 * at night instead of absorbing light and turning deep navy blue.
 */
export function tuneWhiteHorseMaterials(horseRoot) {
  horseRoot.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m || !m.isMeshStandardMaterial) continue;
      if (/Akhal_Teke|Horse_Hair/i.test(m.name || '')) {
        m.color.setHex(0xffffff);
        m.metalness = 0.02;
        if (/Akhal_Teke/i.test(m.name || '')) {
          m.roughness = 0.6;
        }
        // Subtle warm ivory bounce so white hair/coat doesn't collapse to blue-black
        m.emissive.setHex(0x1b1814);
        m.emissiveIntensity = 0.35;
        m.needsUpdate = true;
      }
    }
  });
}

/**
 * Sets up Night Palace lighting (default) and Studio inspection lighting toggle.
 */
export function setupCourtyardLighting(scene, courtyardRoot) {
  const nightGroup = new THREE.Group();
  nightGroup.name = 'NightLights';

  // Weak ambient + cool-sky / neutral-ground hemisphere so night stays dark blue
  // while white/ivory surfaces aren't crushed into pure navy.
  const ambient = new THREE.AmbientLight(0x3a4e78, 0.62);
  nightGroup.add(ambient);

  const hemi = new THREE.HemisphereLight(0x7898cf, 0x262428, 0.72);
  nightGroup.add(hemi);

  // Moonlight directional key light (silvery-cool rather than saturated blue)
  const moon = new THREE.DirectionalLight(0xd2e1fa, 1.95);
  moon.position.set(-28, 52, 24);
  moon.target.position.set(0, 4, -26);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  moon.shadow.camera.near = 5;
  moon.shadow.camera.far = 160;
  const d = 52;
  moon.shadow.camera.left = -d;
  moon.shadow.camera.right = d;
  moon.shadow.camera.top = d;
  moon.shadow.camera.bottom = -d;
  moon.shadow.bias = -0.0005;
  moon.shadow.normalBias = 0.04;
  nightGroup.add(moon);
  nightGroup.add(moon.target);

  // Subtle rim light from behind castle to separate silhouettes
  const rim = new THREE.DirectionalLight(0x8cb4f5, 0.55);
  rim.position.set(18, 26, -85);
  nightGroup.add(rim);

  // Warm flickering torch PointLights placed at real Flame_* meshes
  const lampPositions = collectLampPositions(courtyardRoot);
  const torchLights = [];
  for (const { name, pos } of lampPositions) {
    const intensity = /fountain|arch/i.test(name) ? 30 : 18;
    const distance = /fountain|arch/i.test(name) ? 24 : 18;
    const pt = new THREE.PointLight(0xffb563, intensity, distance, 1.6);
    pt.position.set(pos.x, pos.y + 0.25, pos.z);
    pt.userData.baseIntensity = intensity;
    pt.userData.phase = torchLights.length * 1.37;
    nightGroup.add(pt);
    torchLights.push(pt);
  }

  // Dedicated warm practical fill around the waiting carriage & white horses
  // positioned in front of the grand staircase (x = 1..5, z = -21.7)
  const carriageWarmFill = new THREE.PointLight(0xffedd4, 38, 22, 1.3);
  carriageWarmFill.position.set(1.2, 3.8, -19.2);
  carriageWarmFill.userData.baseIntensity = 38;
  carriageWarmFill.userData.phase = 4.2;
  nightGroup.add(carriageWarmFill);
  torchLights.push(carriageWarmFill);

  const carriageSideFill = new THREE.PointLight(0xfff3e0, 26, 18, 1.35);
  carriageSideFill.position.set(4.8, 3.4, -19.0);
  carriageSideFill.userData.baseIntensity = 26;
  carriageSideFill.userData.phase = 5.9;
  nightGroup.add(carriageSideFill);
  torchLights.push(carriageSideFill);

  // Small warm sparkle light that follows the glass slipper during its stair close-up
  const slipperLight = new THREE.PointLight(0xffe9c2, 0, 5.5, 1.5);
  slipperLight.position.set(0, 7, -52);
  nightGroup.add(slipperLight);

  // Warm palace doorway glow behind z = -125.97 (ramps up when doors open in Panel 2)
  const doorwayGlow = new THREE.PointLight(0xffcf86, 0, 28, 1.3);
  doorwayGlow.position.set(0, 14.0, -124.2);
  nightGroup.add(doorwayGlow);

  // Subtle moonlight highlight near the upper stairs/forecourt to sculpt Cinderella's shadow
  const stairKey = new THREE.PointLight(0xffcc88, 22, 34, 1.4);
  stairKey.position.set(5.5, 13.5, -71.0);
  stairKey.userData.baseIntensity = 22;
  stairKey.userData.phase = 2.5;
  nightGroup.add(stairKey);
  torchLights.push(stairKey);

  // Arch key light so Prince reads clearly at the top of the stairs in Panels 5–6
  const archPrinceKey = new THREE.PointLight(0xffe0b2, 0, 26, 1.35);
  archPrinceKey.position.set(-2.2, 13.6, -68.2);
  nightGroup.add(archPrinceKey);

  // Subtle warm-silver gate chase fill active only during Panels 11–12 so dark
  // soldier uniforms/horses read clearly charging out past the glowing fountain
  const gateChaseFill = new THREE.PointLight(0xffdfb0, 0, 36, 1.3);
  gateChaseFill.position.set(0, 5.2, 12.2);
  nightGroup.add(gateChaseFill);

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
  const nightFog = new THREE.FogExp2(0x0b152b, 0.0042);
  const studioBg = new THREE.Color(0x1e2636);

  function setMood(mood = 'night') {
    const isNight = mood === 'night';
    nightGroup.visible = isNight;
    studioGroup.visible = !isNight;
    scene.background = isNight ? nightBg : studioBg;
    scene.fog = isNight ? nightFog : null;
  }

  /**
   * Pure-time light animation (flicker + doorway glow + clock strike pulse + slipper sparkle).
   * Safe for seeking because it depends only on `timeSec` and input state.
   */
  function updateAtTime(
    timeSec,
    {
      doorOpen = 0,
      clockPulse = 0,
      slipperActive = false,
      slipperPos = null,
      slipperIntensity = 6.5,
      slipperLightOffset = null,
      princeArchKey = 0,
      carriagePos = null,
      gateChaseIntensity = 0,
    } = {}
  ) {
    if (!nightGroup.visible) return;
    for (const pt of torchLights) {
      const f =
        1 +
        0.07 * Math.sin(timeSec * 5.2 + pt.userData.phase) +
        0.04 * Math.sin(timeSec * 11.7 + pt.userData.phase * 2.1);
      pt.intensity = pt.userData.baseIntensity * f;
    }
    if (carriagePos) {
      carriageWarmFill.position.set(carriagePos.x + 1.2, carriagePos.y + 3.8, carriagePos.z + 2.5);
      carriageSideFill.position.set(carriagePos.x + 4.8, carriagePos.y + 3.4, carriagePos.z + 2.7);
    }
    doorwayGlow.intensity = 6 + doorOpen * 62 + clockPulse * 24;
    archPrinceKey.intensity = princeArchKey;
    gateChaseFill.intensity = gateChaseIntensity;
    if (slipperActive && slipperPos) {
      if (slipperLightOffset) {
        slipperLight.position.set(
          slipperPos.x + slipperLightOffset.x,
          slipperPos.y + slipperLightOffset.y,
          slipperPos.z + slipperLightOffset.z
        );
      } else {
        slipperLight.position.set(slipperPos.x + 0.35, slipperPos.y + 0.45, slipperPos.z + 0.25);
      }
      slipperLight.intensity = slipperIntensity;
    } else {
      slipperLight.intensity = 0;
    }
  }

  setMood('night');
  return {
    setMood,
    updateFlicker: (t) => updateAtTime(t),
    updateAtTime,
    lampCount: torchLights.length,
    moon,
    torchLights,
    doorwayGlow,
  };
}
