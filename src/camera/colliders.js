import * as THREE from 'three';

const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * Extracts real-world colliders directly from the loaded courtyard geometry:
 *   - cylinders: fountain basin rim
 *   - boxes: gate leaves, arch piers, stair balustrades, garden wall segments
 *   - walkableMeshes: ground, roads, stairs, landings, forecourt for ground/stair raycasting
 */
export function buildCourtyardColliders(courtyardRoot) {
  courtyardRoot.updateMatrixWorld(true);

  const cylinders = [];
  const boxes = [];
  const walkableMeshes = [];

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

  // Named solid obstacles (boxes)
  const solidPattern = /^(Gate_Left|Gate_Right|Arch_Pier|Balustrade_F\d+|Balustrade_L\d+|Garden_Wall)$/i;
  courtyardRoot.traverse((obj) => {
    if (!obj.name) return;

    if (solidPattern.test(obj.name)) {
      tmpBox.setFromObject(obj);
      if (!tmpBox.isEmpty()) {
        boxes.push({
          name: obj.name,
          box: tmpBox.clone(),
        });
      }
    }

    if (obj.isMesh) {
      if (/^(Stairs_Flight|Landing_|Path_To_Stairs|Path_From_Palace|Courtyard_Road|Long_Road|Forecourt_Circle|Forecourt_InnerRing|Upper_Lawn|Ground_Far)/i.test(obj.name)) {
        walkableMeshes.push(obj);
      }
    }
  });

  const raycaster = new THREE.Raycaster();
  function sampleGroundY(x, z, fromY = 40) {
    raycaster.set(new THREE.Vector3(x, fromY, z), DOWN);
    const hits = raycaster.intersectObjects(walkableMeshes, true);
    return hits.length > 0 ? hits[0].point.y : 0;
  }

  return { cylinders, boxes, walkableMeshes, sampleGroundY };
}

/**
 * Builds a toggleable wireframe debug group showing all extracted colliders:
 *   - Cyan cylinder: fountain rim (camera & actor obstacle)
 *   - Coral boxes: walls, gate leaves, piers, balustrades
 */
export function createColliderDebugGroup(colliders) {
  const group = new THREE.Group();
  group.name = 'ColliderDebugView';

  const cylMat = new THREE.MeshBasicMaterial({
    color: 0x00e5ff,
    wireframe: true,
    transparent: true,
    opacity: 0.85,
  });

  for (const c of colliders.cylinders) {
    const h = Math.max(0.2, c.maxY - c.minY);
    const geom = new THREE.CylinderGeometry(c.radius, c.radius, h, 32, 1, false);
    const mesh = new THREE.Mesh(geom, cylMat);
    mesh.position.set(c.x, c.minY + h * 0.5, c.z);
    mesh.name = `Collider_${c.name}`;
    group.add(mesh);
  }

  for (const b of colliders.boxes) {
    const color = /Gate/i.test(b.name)
      ? 0xffb300
      : /Balustrade/i.test(b.name)
        ? 0xff6bd6
        : 0xff5252;
    const helper = new THREE.Box3Helper(b.box, color);
    helper.name = `Collider_${b.name}`;
    group.add(helper);
  }

  return group;
}
