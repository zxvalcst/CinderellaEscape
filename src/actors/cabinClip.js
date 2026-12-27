// Hides every part of a character that is outside the carriage cabin.
// Needs: renderer.localClippingEnabled = true
import * as THREE from 'three';

// Cabin interior in the carriage's own (unscaled) units. These are ESTIMATES
// read from a screenshot: tune them with the debug outline.
export const CABIN = {
  x: 0, z: 0,          // centre
  halfX: 0.17,         // half width (door side)
  halfZ: 0.21,         // half length
  floor: 0.265,
  ceiling: 0.76,
};

export function createCabinClip(carriage, character, cabin = CABIN) {
  // 8 walls (rounded like the pumpkin) + floor + ceiling, normals pointing inward
  const local = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const reach = Math.hypot(c * cabin.halfX, s * cabin.halfZ);
    const n = new THREE.Vector3(-c, 0, -s);
    const point = new THREE.Vector3(cabin.x + c * reach, 0, cabin.z + s * reach);
    local.push(new THREE.Plane().setFromNormalAndCoplanarPoint(n, point));
  }
  local.push(new THREE.Plane(new THREE.Vector3(0, 1, 0), -cabin.floor));
  local.push(new THREE.Plane(new THREE.Vector3(0, -1, 0), cabin.ceiling));
  const planes = local.map((p) => p.clone());

  const materials = [];
  character.traverse((o) => {
    if (!o.isMesh) return;
    const own = (m) => {
      const copy = m.clone();
      materials.push(copy);
      return copy;
    };
    o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
  });

  const outline = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, cabin.ceiling - cabin.floor, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x00ff66, wireframe: true })
  );
  outline.scale.set(cabin.halfX, 1, cabin.halfZ);
  outline.position.set(cabin.x, (cabin.floor + cabin.ceiling) / 2, cabin.z);
  outline.visible = false;
  carriage.add(outline);

  // call every frame so the planes follow the moving carriage
  function update() {
    carriage.updateMatrixWorld(true);
    planes.forEach((p, i) => p.copy(local[i]).applyMatrix4(carriage.matrixWorld));
  }

  function setEnabled(on) {
    update();
    for (const m of materials) {
      m.clippingPlanes = on ? planes : null;
      m.clipShadows = true;
      m.needsUpdate = true;
    }
  }

  return { update, setEnabled, outline, planes };
}
