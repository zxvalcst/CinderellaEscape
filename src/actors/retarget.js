// Retargets Mixamo clips onto Cinderella's skeleton (pelvis / spine_01 / thigh_l ...).
// Both rigs rest in a T-pose facing +Z, so each bone copies the source's
// world-space rotation change from its own rest pose.
import * as THREE from 'three';

const BONE_MAP = {
  pelvis: 'Hips', spine_01: 'Spine', spine_02: 'Spine1', spine_03: 'Spine2',
  neck_01: 'Neck', head: 'Head',
};
for (const [s, Side] of [['l', 'Left'], ['r', 'Right']]) {
  Object.assign(BONE_MAP, {
    [`clavicle_${s}`]: `${Side}Shoulder`, [`upperarm_${s}`]: `${Side}Arm`,
    [`lowerarm_${s}`]: `${Side}ForeArm`, [`hand_${s}`]: `${Side}Hand`,
    [`thigh_${s}`]: `${Side}UpLeg`, [`calf_${s}`]: `${Side}Leg`,
    [`foot_${s}`]: `${Side}Foot`, [`ball_${s}`]: `${Side}ToeBase`,
  });
  for (const finger of ['thumb', 'index', 'middle', 'ring', 'pinky']) {
    const Finger = finger[0].toUpperCase() + finger.slice(1);
    for (let i = 1; i <= 3; i++) BONE_MAP[`${finger}_0${i}_${s}`] = `${Side}Hand${Finger}${i}`;
  }
}

export function needsRetarget(model, source) {
  return !!model.getObjectByName('pelvis') && !!source.getObjectByName('mixamorigHips');
}

// model: freshly loaded Cinderella (still in rest pose)
// source: the loaded animation FBX, clip: its animation
// inPlace: remove the horizontal travel of the hips (you move the character in code)
export function retargetClip(model, source, clip, { inPlace = true, fps = 30 } = {}) {
  model.updateMatrixWorld(true);
  source.updateMatrixWorld(true);

  // pre-order traversal, so parents always come before children
  const pairs = [];
  const seen = new Set();
  model.traverse((bone) => {
    if (seen.has(bone.name) || !BONE_MAP[bone.name]) return;
    const src = source.getObjectByName(`mixamorig${BONE_MAP[bone.name]}`);
    if (!src) return;
    seen.add(bone.name);
    pairs.push({
      bone, src,
      srcRestInv: src.getWorldQuaternion(new THREE.Quaternion()).invert(),
      tgtRest: bone.getWorldQuaternion(new THREE.Quaternion()),
      startQuat: bone.quaternion.clone(),
      startPos: bone.position.clone(),
      values: [],
    });
  });

  const hips = pairs.find((p) => p.bone.name === 'pelvis');
  const srcRestPos = hips.src.getWorldPosition(new THREE.Vector3());
  const tgtRestPos = hips.bone.getWorldPosition(new THREE.Vector3());
  const ratio = tgtRestPos.y / srcRestPos.y;
  const toLocal = hips.bone.parent.matrixWorld.clone().invert();

  const toes = ['ball_l', 'ball_r'].map((n) => model.getObjectByName(n));
  const toeY = () => Math.min(...toes.map((b) => b.getWorldPosition(new THREE.Vector3()).y));
  const restToe = toeY();
  const restHip = tgtRestPos.y;
  let lowest = Infinity;

  const mixer = new THREE.AnimationMixer(source);
  mixer.clipAction(clip).play();

  const frames = Math.max(2, Math.ceil(clip.duration * fps) + 1);
  const times = [];
  const hipValues = [];
  const q = new THREE.Quaternion();
  const parentQ = new THREE.Quaternion();
  const pos = new THREE.Vector3();
  let first = null;

  for (let f = 0; f < frames; f++) {
    const t = (f / (frames - 1)) * clip.duration;
    times.push(t);
    // stay just short of the end so the looping action does not wrap to frame 0
    mixer.setTime(Math.min(t, clip.duration - 1e-4));
    source.updateMatrixWorld(true);

    for (const p of pairs) {
      p.src.getWorldQuaternion(q).multiply(p.srcRestInv).multiply(p.tgtRest);
      p.bone.parent.getWorldQuaternion(parentQ).invert();
      p.bone.quaternion.copy(parentQ.multiply(q));
      p.bone.updateMatrixWorld(true);
      p.values.push(...p.bone.quaternion.toArray());
    }

    hips.src.getWorldPosition(pos).sub(srcRestPos).multiplyScalar(ratio).add(tgtRestPos);
    first ??= pos.clone();
    if (inPlace) {
      pos.x = first.x;
      pos.z = first.z;
    }
    // measure the toes with the hips where this frame puts them
    lowest = Math.min(lowest, toeY() + (pos.y - restHip));
    hipValues.push(...pos.applyMatrix4(toLocal).toArray());
  }

  // some clips are authored above the floor (Edge Slip starts on a ledge): drop them down
  const floorGap = lowest - restToe;
  if (floorGap > restHip * 0.1) {
    const drop = new THREE.Vector3(0, -floorGap, 0).transformDirection(toLocal)
      .multiplyScalar(floorGap * new THREE.Vector3().setFromMatrixColumn(toLocal, 0).length());
    for (let i = 0; i < hipValues.length; i += 3) {
      hipValues[i] += drop.x;
      hipValues[i + 1] += drop.y;
      hipValues[i + 2] += drop.z;
    }
  }

  mixer.stopAllAction();
  for (const p of pairs) {
    p.bone.quaternion.copy(p.startQuat);
    p.bone.position.copy(p.startPos);
  }
  model.updateMatrixWorld(true);

  const tracks = pairs.map(
    (p) => new THREE.QuaternionKeyframeTrack(`${p.bone.name}.quaternion`, times, p.values)
  );
  tracks.push(new THREE.VectorKeyframeTrack('pelvis.position', times, hipValues));
  const result = new THREE.AnimationClip(clip.name, clip.duration, tracks);
  result.userData = { ...clip.userData, retargeted: true };
  return result;
}
