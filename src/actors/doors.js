import * as THREE from 'three';

/**
 * Splits a non-indexed planar door mesh at x = splitX into left and right leaf
 * BufferGeometries so each leaf can rotate around its outer hinge edge.
 */
function splitGeometryByX(geometry, splitX = 0) {
  const src = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = src.attributes.position;
  const norm = src.attributes.normal;
  const uv = src.attributes.uv;

  const leftPos = [];
  const rightPos = [];
  const leftNorm = [];
  const rightNorm = [];
  const leftUv = [];
  const rightUv = [];

  const pushTri = (i0, targetPos, targetNorm, targetUv) => {
    for (let k = 0; k < 3; k++) {
      const i = i0 + k;
      targetPos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
      if (norm) targetNorm.push(norm.getX(i), norm.getY(i), norm.getZ(i));
      if (uv) targetUv.push(uv.getX(i), uv.getY(i));
    }
  };

  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    if (cx < splitX) {
      pushTri(i, leftPos, leftNorm, leftUv);
    } else {
      pushTri(i, rightPos, rightNorm, rightUv);
    }
  }

  const makeGeo = (p, n, u) => {
    if (p.length === 0) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    if (n.length === p.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    else g.computeVertexNormals();
    if (u.length > 0) g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    return g;
  };

  return {
    left: makeGeo(leftPos, leftNorm, leftUv),
    right: makeGeo(rightPos, rightNorm, rightUv),
  };
}

/**
 * Sets up the real palace doorway inside the columned porch (z = -125.97)
 * as hinged left/right double doors, plus a warm golden interior backdrop
 * revealed when the doors open. Also returns deterministic control over
 * the front courtyard iron gate leaves.
 */
export function setupCourtyardDoors(courtyardRoot) {
  courtyardRoot.updateMatrixWorld(true);

  const doorZ = -125.97;
  const hingeLeftX = -1.96;
  const hingeRightX = 1.94;

  const leftPivot = new THREE.Group();
  leftPivot.name = 'PalaceDoor_LeftPivot';
  leftPivot.position.set(hingeLeftX, 0, doorZ);

  const rightPivot = new THREE.Group();
  rightPivot.name = 'PalaceDoor_RightPivot';
  rightPivot.position.set(hingeRightX, 0, doorZ);

  // Split the real doorway meshes (Object_172 main panel + Object_176 ornament)
  const targetNames = ['Object_172', 'Object_176'];
  let splitCount = 0;

  for (const name of targetNames) {
    const obj = courtyardRoot.getObjectByName(name);
    if (!obj || !obj.isMesh || !obj.geometry?.attributes?.position) continue;

    // Work in world space of courtyardRoot
    const geom = obj.geometry.clone();
    obj.updateMatrixWorld(true);
    geom.applyMatrix4(obj.matrixWorld);

    const { left, right } = splitGeometryByX(geom, 0);
    const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
    const leafMat = mat ? mat.clone() : new THREE.MeshStandardMaterial({ color: 0x5c422c });
    leafMat.side = THREE.DoubleSide;
    leafMat.transparent = false;
    leafMat.opacity = 1;
    leafMat.depthWrite = true;

    if (left) {
      left.translate(-hingeLeftX, 0, -doorZ);
      const meshL = new THREE.Mesh(left, leafMat);
      meshL.name = `${name}_DoorLeft`;
      meshL.castShadow = true;
      meshL.receiveShadow = true;
      leftPivot.add(meshL);
    }
    if (right) {
      right.translate(-hingeRightX, 0, -doorZ);
      const meshR = new THREE.Mesh(right, leafMat);
      meshR.name = `${name}_DoorRight`;
      meshR.castShadow = true;
      meshR.receiveShadow = true;
      rightPivot.add(meshR);
    }

    obj.visible = false;
    splitCount += 1;
  }

  // Fallback solid tall double doors right at z = -125.97 if the GLB leaves were empty
  if (splitCount === 0) {
    const fallbackMat = new THREE.MeshStandardMaterial({
      color: 0x4f3524,
      roughness: 0.55,
      metalness: 0.15,
      side: THREE.DoubleSide,
    });
    const w = (hingeRightX - hingeLeftX) * 0.5;
    const h = 8.4;
    const geoL = new THREE.BoxGeometry(w, h, 0.25);
    geoL.translate(w * 0.5, 10.86 + h * 0.5, 0);
    const geoR = new THREE.BoxGeometry(w, h, 0.25);
    geoR.translate(-w * 0.5, 10.86 + h * 0.5, 0);
    leftPivot.add(new THREE.Mesh(geoL, fallbackMat));
    rightPivot.add(new THREE.Mesh(geoR, fallbackMat));
  }

  // Warm illuminated ballroom interior backdrop behind the real doorway
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffd591,
    side: THREE.DoubleSide,
  });
  const glowPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 10.4), glowMat);
  glowPlane.position.set(0, 15.2, doorZ - 0.35);
  glowPlane.name = 'PalaceDoor_InteriorGlow';

  courtyardRoot.parent?.add(leftPivot, rightPivot, glowPlane);
  // If courtyardRoot isn't in scene yet, attach directly to courtyardRoot
  if (!courtyardRoot.parent) {
    courtyardRoot.add(leftPivot, rightPivot, glowPlane);
  }

  // Iron courtyard gates (already hinged at ±4.55, 0, 9.60)
  const gateLeft = courtyardRoot.getObjectByName('Gate_Left');
  const gateRight = courtyardRoot.getObjectByName('Gate_Right');

  function setCastleDoorsOpen(amount) {
    const a = Math.max(0, Math.min(1, amount));
    // Swing inward toward the ballroom (-Z) so leaves never block the porch path
    const angle = a * (Math.PI * 0.56);
    leftPivot.rotation.y = angle;
    rightPivot.rotation.y = -angle;
    // Warm glow brightens as doors open
    glowMat.color.setHex(0xffe1aa).multiplyScalar(0.18 + a * 0.82);
  }

  function setIronGateOpen(amount) {
    const a = Math.max(0, Math.min(1, amount));
    // In GLB rest pose (rot.y = 0) gates extend along +Z (open); rotating ±PI/2 closes them
    const closedAngle = (1 - a) * (Math.PI * 0.5);
    if (gateLeft) gateLeft.rotation.y = closedAngle;
    if (gateRight) gateRight.rotation.y = -closedAngle;
  }

  // Start closed for Panel 1, iron gates open so Panel 1 sees straight through to the fountain
  setCastleDoorsOpen(0);
  setIronGateOpen(1);

  return {
    doorZ,
    splitCount,
    leftPivot,
    rightPivot,
    setCastleDoorsOpen,
    setIronGateOpen,
  };
}
