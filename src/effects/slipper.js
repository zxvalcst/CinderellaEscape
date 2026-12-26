import * as THREE from 'three';

const DOWN = new THREE.Vector3(0, -1, 0);

export function glassMaterial(old) {
  return new THREE.MeshPhysicalMaterial({
    color: 0xeaf6ff, roughness: 0.05, metalness: 0,
    transmission: 1, ior: 1.5, thickness: 0.05,
    iridescence: 0.3, side: THREE.DoubleSide,
    normalMap: old?.normalMap ?? null,
  });
}

export class SlipperFall {
  // model = gltf.scene, stairs = stair object (for raycasting), length = shoe length in scene units
  constructor(scene, model, stairs, length = 0.3) {
    this.stairs = stairs;
    this.ray = new THREE.Raycaster();
    this.box = new THREE.Box3();
    this.playing = false;

    model.traverse(o => {
      if (o.isMesh) { o.material = glassMaterial(o.material); o.castShadow = true; }
    });
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const s = length / Math.max(size.x, size.y, size.z);
    model.scale.multiplyScalar(s);
    model.position.sub(box.getCenter(new THREE.Vector3()).multiplyScalar(s));
    this.object = new THREE.Group();   // pivot at the shoe's center
    this.object.add(model);
    scene.add(this.object);
    this.length = length;
  }

  groundY(x, z, fromY) {
    this.ray.set(new THREE.Vector3(x, fromY, z), DOWN);
    const hit = this.ray.intersectObject(this.stairs, true)[0];
    return hit ? hit.point.y : -Infinity;
  }

  // from = where it leaves the foot, to = a point on the flat landing
  play(from, to, {
    duration = 1.8, restEuler = new THREE.Euler(0, 0.6, 0),
    startQuat = this.object.quaternion, spins = 2,
  } = {}) {
    this.stairs.updateMatrixWorld(true);
    this.from = from.clone();
    this.to = to.clone();
    this.duration = duration;
    this.spins = spins;
    this.q0 = startQuat.clone();
    this.q1 = new THREE.Quaternion().setFromEuler(restEuler);
    // tumble forward, around the axis across the direction of travel
    this.axis = new THREE.Vector3(to.z - from.z, 0, from.x - to.x).normalize();

    // 3 arcs: big drop, small bounce, tiny bounce
    const L = this.length;
    this.arcs = [
      { t0: 0,    t1: 0.55, p0: 0,    p1: 0.7,  lift: L * 1.2 },
      { t0: 0.55, t1: 0.8,  p0: 0.7,  p1: 0.92, lift: L * 0.7 },
      { t0: 0.8,  t1: 0.92, p0: 0.92, p1: 1,    lift: L * 0.2 },
    ];
    const top = Math.max(from.y, to.y) + L * 3;
    this.points = [0, 0.7, 0.92, 1].map((p, i) => {
      const v = from.clone().lerp(to, p);
      if (i > 0) v.y = this.groundY(v.x, v.z, top);
      return v;
    });
    this.time = 0;
    this.playing = true;
    this.update(0);
  }

  update(delta) {
    if (!this.playing) return;
    this.time += delta;
    const t = Math.min(this.time / this.duration, 1);
    const i = t < 0.55 ? 0 : t < 0.8 ? 1 : 2;
    const a = this.arcs[i];
    const u = Math.min((t - a.t0) / (a.t1 - a.t0), 1);
    const p = this.points[i].clone().lerp(this.points[i + 1], u);
    p.y += 4 * a.lift * u * (1 - u);

    // rotation: blend to the resting pose while the extra spin dies out
    const k = Math.min(t / 0.92, 1);
    const left = 1 - (1 - k) * (1 - k);
    const turns = Math.round(this.spins) * Math.PI * 2;  // whole turns end in the resting pose
    const spin = new THREE.Quaternion().setFromAxisAngle(this.axis, turns * left);
    this.object.quaternion.copy(spin.multiply(this.q0.clone().slerp(this.q1, left)));

    // keep the lowest point of the shoe on or above the step under it
    this.object.position.copy(p);
    this.object.updateMatrixWorld(true);
    this.box.setFromObject(this.object, true);
    const bottom = p.y - this.box.min.y;
    const floor = this.groundY(p.x, p.z, p.y + this.length);
    p.y += bottom * (i === 0 ? u : 1);   // contact points are on the floor
    if (p.y - bottom < floor) p.y = floor + bottom;
    this.object.position.copy(p);

    if (t >= 1) this.playing = false;
  }
}
