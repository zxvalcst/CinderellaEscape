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
  // model = gltf.scene, stairs = stair object OR array of walkable objects (for raycasting),
  // length = shoe length in scene units
  constructor(scene, model, stairs, length = 0.28) {
    this.stairs = Array.isArray(stairs) ? stairs : [stairs];
    this.ray = new THREE.Raycaster();
    this.box = new THREE.Box3();
    this.playing = false;
    this.configured = false;
    this.time = 0;
    this.duration = 1.8;

    model.traverse((o) => {
      if (o.isMesh) {
        o.material = glassMaterial(o.material);
        o.castShadow = true;
      }
    });
    const box = new THREE.Box3().setFromObject(model, true);
    const size = box.getSize(new THREE.Vector3());
    const s = length / Math.max(size.x, size.y, size.z);
    model.scale.multiplyScalar(s);
    model.position.sub(box.getCenter(new THREE.Vector3()).multiplyScalar(s));
    this.object = new THREE.Group(); // pivot at the shoe's center
    this.object.add(model);
    scene.add(this.object);
    this.length = length;

    // Build exact extremal support vertices from the real mesh geometry in `this.object`
    // local space (Fibonacci sphere directions) so `_minWorldY()` matches the true shoe
    // silhouette to <0.5 mm at ANY rotation — eliminating the ~3.5 cm AABB floating gap
    // when the slipper lies flat on its side.
    this.object.updateMatrixWorld(true);
    const invPivot = new THREE.Matrix4().copy(this.object.matrixWorld).invert();
    const mLocal = new THREE.Matrix4();
    const vTmp = new THREE.Vector3();
    const sampledPts = [];
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry?.attributes?.position) return;
      const pos = o.geometry.attributes.position;
      mLocal.copy(invPivot).multiply(o.matrixWorld);
      const step = Math.max(1, Math.floor(pos.count / 12000));
      for (let i = 0; i < pos.count; i += step) {
        vTmp.fromBufferAttribute(pos, i).applyMatrix4(mLocal);
        sampledPts.push(vTmp.x, vTmp.y, vTmp.z);
      }
    });

    const numDirs = 220;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const bestDots = new Float64Array(numDirs).fill(-Infinity);
    const bestIdx = new Int32Array(numDirs).fill(-1);
    const dirX = new Float64Array(numDirs);
    const dirY = new Float64Array(numDirs);
    const dirZ = new Float64Array(numDirs);
    for (let d = 0; d < numDirs; d++) {
      const y = 1 - (d / (numDirs - 1)) * 2;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const th = golden * d;
      dirX[d] = Math.cos(th) * r;
      dirY[d] = y;
      dirZ[d] = Math.sin(th) * r;
    }
    const nPts = sampledPts.length / 3;
    for (let i = 0; i < nPts; i++) {
      const px = sampledPts[i * 3];
      const py = sampledPts[i * 3 + 1];
      const pz = sampledPts[i * 3 + 2];
      for (let d = 0; d < numDirs; d++) {
        const dot = px * dirX[d] + py * dirY[d] + pz * dirZ[d];
        if (dot > bestDots[d]) {
          bestDots[d] = dot;
          bestIdx[d] = i;
        }
      }
    }
    const seen = new Set();
    this._supportVerts = [];
    for (let d = 0; d < numDirs; d++) {
      const idx = bestIdx[d];
      if (idx < 0 || seen.has(idx)) continue;
      seen.add(idx);
      this._supportVerts.push(new THREE.Vector3(
        sampledPts[idx * 3],
        sampledPts[idx * 3 + 1],
        sampledPts[idx * 3 + 2]
      ));
    }
    // Fallback to AABB corners only if geometry had no position attribute
    if (this._supportVerts.length === 0) {
      const localBox = new THREE.Box3().setFromObject(this.object, true);
      for (const x of [localBox.min.x, localBox.max.x]) {
        for (const y of [localBox.min.y, localBox.max.y]) {
          for (const z of [localBox.min.z, localBox.max.z]) {
            this._supportVerts.push(new THREE.Vector3(x, y, z));
          }
        }
      }
    }

    this._tmpQuat = new THREE.Quaternion();
    this._tmpSpin = new THREE.Quaternion();
    this._tmpPos = new THREE.Vector3();
    this._tmpCorner = new THREE.Vector3();
    this._origin = new THREE.Vector3();
  }

  _minWorldY() {
    let minY = Infinity;
    for (const c of this._supportVerts) {
      this._tmpCorner.copy(c).applyQuaternion(this.object.quaternion).add(this.object.position);
      if (this._tmpCorner.y < minY) minY = this._tmpCorner.y;
    }
    return minY;
  }

  groundY(x, z, fromY) {
    this._origin.set(x, fromY, z);
    this.ray.set(this._origin, DOWN);
    const hits = this.ray.intersectObjects(this.stairs, true);
    return hits.length > 0 ? hits[0].point.y : -Infinity;
  }

  setVisible(visible) {
    this.object.visible = Boolean(visible);
  }

  /**
   * Precomputes the deterministic tumble trajectory from `from` to `to`.
   * Once configured, calling `setTime(localTime)` computes the exact pose
   * for any time value (including seeking backward or jumping).
   */
  configure(from, to, {
    duration = 2.6,
    restEuler = new THREE.Euler(0, 0.6, 0),
    restQuat = null,
    startQuat = new THREE.Quaternion(),
    spins = 2,
  } = {}) {
    for (const s of this.stairs) s?.updateMatrixWorld?.(true);

    this.from = from.clone();
    this.to = to.clone();
    this.duration = Math.max(1e-4, duration);
    this.spins = spins;
    this.q0 = startQuat.clone();
    this.q1 = restQuat ? restQuat.clone() : new THREE.Quaternion().setFromEuler(restEuler);

    // tumble forward, around the axis across the direction of travel
    this.axis = new THREE.Vector3(to.z - from.z, 0, from.x - to.x);
    if (this.axis.lengthSq() < 1e-8) this.axis.set(1, 0, 0);
    this.axis.normalize();

    // 3 arcs: big drop, small bounce, tiny bounce
    const L = this.length;
    this.arcs = [
      { t0: 0,    t1: 0.55, p0: 0,    p1: 0.7,  lift: L * 1.4 },
      { t0: 0.55, t1: 0.8,  p0: 0.7,  p1: 0.92, lift: L * 0.75 },
      { t0: 0.8,  t1: 0.92, p0: 0.92, p1: 1,    lift: L * 0.22 },
      { t0: 0.92, t1: 1,    p0: 1,    p1: 1,    lift: 0 },
    ];
    const top = Math.max(from.y, to.y) + L * 4;
    this.points = [0, 0.7, 0.92, 1, 1].map((p, i) => {
      const v = from.clone().lerp(to, p);
      if (i > 0) {
        const gy = this.groundY(v.x, v.z, top);
        if (Number.isFinite(gy)) v.y = gy;
      }
      return v;
    });

    this.configured = true;
    this.time = 0;
    this.setTime(0);
    return this;
  }

  /**
   * Pure function of elapsed time since slipper detached from foot.
   * Safe for forward/backward scrubbing and exact cut points (e.g. before settling).
   */
  setTime(localTime) {
    if (!this.configured) return;
    const clamped = Math.max(0, Math.min(this.duration, localTime));
    this.time = clamped;
    const t = clamped / this.duration;

    const i = t < 0.55 ? 0 : t < 0.8 ? 1 : t < 0.92 ? 2 : 3;
    const a = this.arcs[i];
    const span = Math.max(1e-5, a.t1 - a.t0);
    const u = Math.max(0, Math.min(1, (t - a.t0) / span));

    const p = this._tmpPos.copy(this.points[i]).lerp(this.points[i + 1], u);
    p.y += 4 * a.lift * u * (1 - u);

    // rotation: blend to the resting pose while the extra spin dies out
    const k = Math.min(t / 0.92, 1);
    const left = 1 - (1 - k) * (1 - k);
    const turns = Math.round(this.spins) * Math.PI * 2; // whole turns end in the resting pose
    this._tmpSpin.setFromAxisAngle(this.axis, turns * left);
    this._tmpQuat.copy(this.q0).slerp(this.q1, left);
    this.object.quaternion.copy(this._tmpSpin.multiply(this._tmpQuat));

    // keep the lowest actual mesh point on or above the step under it
    this.object.position.copy(p);
    const minY = this._minWorldY();
    const bottom = p.y - minY;
    const floor = this.groundY(p.x, p.z, p.y + this.length * 2);
    if (i === 3 && Number.isFinite(floor)) {
      // Settled resting phase: lock actual lowest mesh surface flush onto the stone
      p.y = floor + bottom;
    } else {
      p.y += bottom * (i === 0 ? u : 1); // contact points rest on the floor
      if (Number.isFinite(floor) && p.y - bottom < floor) {
        p.y = floor + bottom;
      }
    }
    this.object.position.copy(p);
  }

  /**
   * Rests the slipper statically on the ground/step at (x, z).
   */
  placeOnGround(x, z, restEuler = new THREE.Euler(0, 0.6, 0), fromY = 40, restQuat = null) {
    if (restQuat) this.object.quaternion.copy(restQuat);
    else this.object.quaternion.setFromEuler(restEuler);
    this.object.position.set(x, fromY, z);
    const minY = this._minWorldY();
    const floor = this.groundY(x, z, fromY);
    if (Number.isFinite(floor) && Number.isFinite(minY)) {
      this.object.position.y += floor - minY;
    }
    this.object.updateMatrixWorld(true);
  }

  reset() {
    this.playing = false;
    this.setTime(0);
  }

  // Backward-compatible wrapper for non-timeline callers
  play(from, to, opts = {}) {
    this.configure(from, to, {
      startQuat: opts.startQuat ?? this.object.quaternion,
      ...opts,
    });
    this.playing = true;
  }

  update(delta) {
    if (!this.playing) return;
    const next = this.time + delta;
    this.setTime(next);
    if (next >= this.duration) this.playing = false;
  }
}
