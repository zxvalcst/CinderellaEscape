import * as THREE from 'three';

const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Splits a merged left+right mesh (e.g. Arch_Pier, Balustrade_*, Garden_Wall)
 * into two separate world-space Box3 colliders (x < 0 and x > 0) so openings
 * across the stairs and archway remain open while both walls stay solid.
 */
function buildSplitLeftRightBoxes(obj, splitX = 0) {
  const left = new THREE.Box3();
  const right = new THREE.Box3();
  const v = new THREE.Vector3();

  obj.traverse((child) => {
    if (!child.isMesh || !child.geometry?.attributes?.position) return;
    const pos = child.geometry.attributes.position;
    child.updateMatrixWorld(true);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
      if (v.x < splitX) left.expandByPoint(v);
      else right.expandByPoint(v);
    }
  });

  const out = [];
  if (!left.isEmpty()) out.push({ name: `${obj.name}_L`, box: left });
  if (!right.isEmpty()) out.push({ name: `${obj.name}_R`, box: right });
  return out;
}

/**
 * Extracts real-world colliders directly from the loaded courtyard geometry:
 *   - cylinders: fountain basin rim + forecourt/arch/stair lamp posts
 *   - boxes: gate leaves + split left/right arch piers, stair balustrades, garden walls
 *   - walkableMeshes: ground, roads, stairs, landings, forecourt for ground/stair raycasting
 *   - stairMeshes: stairs & landings only (for slipper raycasting)
 */
export function buildCourtyardColliders(courtyardRoot) {
  courtyardRoot.updateMatrixWorld(true);

  const cylinders = [];
  const boxes = [];
  const walkableMeshes = [];
  const stairMeshes = [];

  const tmpBox = new THREE.Box3();
  const tmpSize = new THREE.Vector3();
  const tmpCenter = new THREE.Vector3();

  // Fountain basin (round cylinder collider)
  const fountain = courtyardRoot.getObjectByName('Fountain_Basin');
  if (fountain) {
    tmpBox.setFromObject(fountain);
    tmpBox.getSize(tmpSize);
    tmpBox.getCenter(tmpCenter);
    cylinders.push({
      name: 'Fountain_Basin',
      x: tmpCenter.x,
      z: tmpCenter.z,
      radius: Math.max(tmpSize.x, tmpSize.z) * 0.5,
      minY: tmpBox.min.y,
      maxY: tmpBox.max.y,
    });
  }

  // Merged symmetric meshes that span across walkable openings (split into L/R boxes)
  const splitPattern = /^(Arch_Pier|Balustrade_F\d+|Balustrade_L\d+|Garden_Wall)$/i;
  // Single-side solid meshes
  const singleBoxPattern = /^(Gate_Left|Gate_Right|Arch)$/i;
  // Key lamp posts along the escape route
  const lampPattern = /^LampPost_(forecourt\d+|arch-?\d+|0[LR]|fountain\d+)$/i;

  courtyardRoot.traverse((obj) => {
    if (!obj.name) return;

    if (splitPattern.test(obj.name)) {
      const pair = buildSplitLeftRightBoxes(obj, 0);
      for (const b of pair) boxes.push(b);
    } else if (singleBoxPattern.test(obj.name)) {
      tmpBox.setFromObject(obj);
      if (!tmpBox.isEmpty()) {
        boxes.push({
          name: obj.name,
          box: tmpBox.clone(),
        });
      }
    } else if (lampPattern.test(obj.name)) {
      tmpBox.setFromObject(obj);
      if (!tmpBox.isEmpty()) {
        tmpBox.getSize(tmpSize);
        tmpBox.getCenter(tmpCenter);
        cylinders.push({
          name: obj.name,
          x: tmpCenter.x,
          z: tmpCenter.z,
          radius: Math.max(0.28, Math.max(tmpSize.x, tmpSize.z) * 0.45),
          minY: tmpBox.min.y,
          maxY: tmpBox.max.y,
        });
      }
    }

    if (obj.isMesh) {
      if (/^(Stairs_Flight|Landing_)/i.test(obj.name)) {
        stairMeshes.push(obj);
        walkableMeshes.push(obj);
      } else if (/^(Path_To_Stairs|Path_From_Palace|Courtyard_Road|Long_Road|Forecourt_Circle|Forecourt_InnerRing|Upper_Lawn|Ground_Far)/i.test(obj.name)) {
        walkableMeshes.push(obj);
      }
    }
  });

  const raycaster = new THREE.Raycaster();
  const origin = new THREE.Vector3();

  function sampleGroundY(x, z, fromY = 40) {
    origin.set(x, fromY, z);
    raycaster.set(origin, DOWN);
    const hits = raycaster.intersectObjects(walkableMeshes, true);
    return hits.length > 0 ? hits[0].point.y : 0;
  }

  function sampleStairY(x, z, fromY = 40) {
    origin.set(x, fromY, z);
    raycaster.set(origin, DOWN);
    const hits = raycaster.intersectObjects(stairMeshes, true);
    return hits.length > 0 ? hits[0].point.y : sampleGroundY(x, z, fromY);
  }

  return { cylinders, boxes, walkableMeshes, stairMeshes, sampleGroundY, sampleStairY };
}

/**
 * Pushes a world position outside all cylinder and box colliders, sliding
 * cleanly along the surface normal, and enforces a minimum height above the
 * ground/stairs underneath. Returns true if a collision adjustment occurred.
 */
export function resolveCameraCollision(
  pos,
  colliders,
  { margin = 0.65, groundClearance = 0.65, sampleFromY } = {}
) {
  if (!colliders) return false;
  let hit = false;

  // Iterative pass handles corners between adjacent colliders
  for (let pass = 0; pass < 3; pass++) {
    // Cylinders (fountain rim + lamp posts)
    for (const c of colliders.cylinders) {
      if (pos.y < c.minY - margin || pos.y > c.maxY + margin) continue;
      const dx = pos.x - c.x;
      const dz = pos.z - c.z;
      const dist = Math.hypot(dx, dz);
      const minDist = c.radius + margin;
      if (dist < minDist) {
        if (dist > 1e-4) {
          const push = minDist / dist;
          pos.x = c.x + dx * push;
          pos.z = c.z + dz * push;
        } else {
          pos.z = c.z + minDist;
        }
        hit = true;
      }
    }

    // Solid boxes (split arch piers, balustrades, garden walls, gate, arch top)
    for (const b of colliders.boxes) {
      const box = b.box;
      const minX = box.min.x - margin;
      const maxX = box.max.x + margin;
      const minY = box.min.y - margin;
      const maxY = box.max.y + margin;
      const minZ = box.min.z - margin;
      const maxZ = box.max.z + margin;

      if (
        pos.x > minX && pos.x < maxX &&
        pos.y > minY && pos.y < maxY &&
        pos.z > minZ && pos.z < maxZ
      ) {
        // Push out along the shallowest axis so camera slides along walls
        const dLeft = pos.x - minX;
        const dRight = maxX - pos.x;
        const dBack = pos.z - minZ;
        const dFront = maxZ - pos.z;
        const dDown = pos.y - minY;
        const dUp = maxY - pos.y;
        const best = Math.min(dLeft, dRight, dBack, dFront, dDown, dUp);

        if (best === dLeft) pos.x = minX;
        else if (best === dRight) pos.x = maxX;
        else if (best === dBack) pos.z = minZ;
        else if (best === dFront) pos.z = maxZ;
        else if (best === dUp) pos.y = maxY;
        else pos.y = minY;
        hit = true;
      }
    }
  }

  // Keep camera above ground / stairs (sample slightly above current camera Y so arches never interfere)
  const fromY = sampleFromY ?? Math.max(pos.y + 4, 20);
  const gy = colliders.sampleGroundY(pos.x, pos.z, fromY);
  if (pos.y < gy + groundClearance) {
    pos.y = gy + groundClearance;
    hit = true;
  }

  return hit;
}

/**
 * Checks whether an actor cylinder at (x, y, z) with given radius overlaps any solid collider.
 */
export function resolveActorXZ(x, z, y, radius, colliders) {
  let rx = x;
  let rz = z;
  if (!colliders) return { x: rx, z: rz, hit: false };
  let hit = false;

  for (const c of colliders.cylinders) {
    if (y > c.maxY || y + 1.6 < c.minY) continue;
    const dx = rx - c.x;
    const dz = rz - c.z;
    const dist = Math.hypot(dx, dz);
    const minDist = c.radius + radius;
    if (dist < minDist) {
      if (dist > 1e-4) {
        const s = minDist / dist;
        rx = c.x + dx * s;
        rz = c.z + dz * s;
      } else {
        rz = c.z + minDist;
      }
      hit = true;
    }
  }

  for (const b of colliders.boxes) {
    if (/^Arch$/i.test(b.name)) continue; // overhead bridge
    const box = b.box;
    if (y >= box.max.y || y + 1.6 <= box.min.y) continue;
    const minX = box.min.x - radius;
    const maxX = box.max.x + radius;
    const minZ = box.min.z - radius;
    const maxZ = box.max.z + radius;
    if (rx > minX && rx < maxX && rz > minZ && rz < maxZ) {
      const dL = rx - minX;
      const dR = maxX - rx;
      const dB = rz - minZ;
      const dF = maxZ - rz;
      const best = Math.min(dL, dR, dB, dF);
      if (best === dL) rx = minX;
      else if (best === dR) rx = maxX;
      else if (best === dB) rz = minZ;
      else rz = maxZ;
      hit = true;
    }
  }

  return { x: rx, z: rz, hit };
}

/**
 * Builds a toggleable wireframe debug group showing all extracted colliders:
 *   - Cyan cylinder: fountain rim (camera & actor obstacle)
 *   - Yellow cylinders: lamp posts
 *   - Coral/pink/amber boxes: split walls, arch piers, balustrades, gate leaves
 */
export function createColliderDebugGroup(colliders) {
  const group = new THREE.Group();
  group.name = 'ColliderDebugView';

  const fountainMat = new THREE.MeshBasicMaterial({
    color: 0x00e5ff,
    wireframe: true,
    transparent: true,
    opacity: 0.85,
  });
  const lampMat = new THREE.MeshBasicMaterial({
    color: 0xffe066,
    wireframe: true,
    transparent: true,
    opacity: 0.65,
  });

  for (const c of colliders.cylinders) {
    const h = Math.max(0.2, c.maxY - c.minY);
    const geom = new THREE.CylinderGeometry(c.radius, c.radius, h, 24, 1, false);
    const mesh = new THREE.Mesh(geom, /Fountain/i.test(c.name) ? fountainMat : lampMat);
    mesh.position.set(c.x, c.minY + h * 0.5, c.z);
    mesh.name = `Collider_${c.name}`;
    group.add(mesh);
  }

  for (const b of colliders.boxes) {
    const color = /Gate/i.test(b.name)
      ? 0xffb300
      : /Balustrade/i.test(b.name)
        ? 0xff6bd6
        : /^Arch$/i.test(b.name)
          ? 0x70a1ff
          : 0xff5252;
    const helper = new THREE.Box3Helper(b.box, color);
    helper.name = `Collider_${b.name}`;
    group.add(helper);
  }

  return group;
}
