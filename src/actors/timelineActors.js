import * as THREE from 'three';
import { resolveActorXZ } from '../camera/colliders.js';
import { PASSAGE_BOUNDS, PASSAGE_OFFSET, resolvePassageXZ } from '../lighting/passageScene.js';
import { getPanelById } from '../timeline/panels.js';

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Measures the natural forward ground-contact stride speed (m/s) of a running
 * clip on a rigged character by sampling foot/toe bone backward travel while
 * near the ground. Restores the character's rest pose afterward.
 */
export function measureClipStrideSpeed(
  root,
  clip,
  { samples = 64, toeNames = ['ball_l', 'ball_r', 'foot_l', 'foot_r'], minSpeed = 1.85, maxSpeed = 5.5 } = {}
) {
  if (!clip) return { strideSpeed: 2.2, strideLength: 1.6, duration: 0.73 };

  const footL = root.getObjectByName(toeNames[0]) ?? root.getObjectByName(toeNames[2]);
  const footR = root.getObjectByName(toeNames[1]) ?? root.getObjectByName(toeNames[3]);
  if (!footL && !footR) {
    return { strideSpeed: 2.2, strideLength: 1.6, duration: clip.duration };
  }

  const prevPos = root.position.clone();
  const prevRot = root.rotation.clone();
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.updateMatrixWorld(true);

  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();

  const dur = Math.max(1e-3, clip.duration);
  const feet = [footL, footR].filter(Boolean);
  const tmp = new THREE.Vector3();
  const tracks = feet.map(() => []);

  for (let i = 0; i < samples; i++) {
    const t = (i / samples) * dur;
    mixer.setTime(t);
    root.updateMatrixWorld(true);
    feet.forEach((f, idx) => {
      f.getWorldPosition(tmp);
      tracks[idx].push({ y: tmp.y, z: tmp.z });
    });
  }

  const dt = dur / samples;
  let speedSum = 0;
  let speedCount = 0;

  for (const pts of tracks) {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const thresh = minY + (maxY - minY) * 0.35;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if (a.y <= thresh && b.y <= thresh) {
        const dz = a.z - b.z;
        if (dz > 0 && dz < 1.2) {
          speedSum += dz / dt;
          speedCount += 1;
        }
      }
    }
  }

  mixer.stopAllAction();
  root.position.copy(prevPos);
  root.rotation.copy(prevRot);
  root.updateMatrixWorld(true);

  const rawSpeed = speedCount > 0 ? speedSum / speedCount : 2.1;
  // Plausible run speed at character scale (avoids tiny-delta distortion)
  const strideSpeed = Math.max(minSpeed, Math.min(maxSpeed, rawSpeed));
  return {
    strideSpeed,
    strideLength: strideSpeed * dur,
    duration: dur,
    measuredRaw: +rawSpeed.toFixed(3),
    sampleCount: speedCount,
  };
}

/**
 * Pure-time single-clip playback (zero delta accumulation, safe for seeking).
 */
function setMixerClipTime(entry, clipName, localTime, { loop = true } = {}) {
  const clip = entry.clipsByName.get(clipName);
  if (!clip) return;

  if (entry.activeName !== clipName) {
    entry.mixer.stopAllAction();
    const action = entry.mixer.clipAction(clip);
    action.reset();
    action.setEffectiveWeight(1);
    action.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
    action.clampWhenFinished = !loop;
    action.play();
    entry.activeAction = action;
    entry.activeName = clipName;
  }

  const t = loop
    ? ((localTime % clip.duration) + clip.duration) % clip.duration
    : Math.max(0, Math.min(clip.duration - 1e-4, localTime));
  entry.mixer.setTime(t);
}

/**
 * Pure-time seamless looping using two cloned AnimationActions crossfaded over
 * the wrap window (`fadeSec`). Effective cycle period is `duration - fade`, so
 * both wrap boundaries (`P - ε -> 0` and `fade - ε -> fade`) are C¹-continuous
 * with zero pop or jump.
 */
function setMixerSmoothLoop(entry, clipName, localTime, fadeSec = 0.12) {
  const pair = entry.smoothLoops.get(clipName);
  if (!pair) {
    setMixerClipTime(entry, clipName, localTime, { loop: true });
    return;
  }

  const { actionA, actionB, duration } = pair;
  const tag = `__smooth_${clipName}`;
  if (entry.activeName !== tag) {
    entry.mixer.stopAllAction();
    actionA.reset().play();
    actionB.reset().play();
    entry.activeName = tag;
    entry.activeAction = actionA;
  }

  const fade = Math.min(fadeSec, duration * 0.25);
  const period = Math.max(0.1, duration - fade);
  const t = ((localTime % period) + period) % period;

  if (t < fade) {
    // Smoothly blend tail of clip [duration-fade..duration] into head [0..fade]
    const w = smoothstep(0, fade, t);
    actionB.setEffectiveWeight(1 - w);
    actionA.setEffectiveWeight(w);
    actionB.time = duration - fade + t;
    actionA.time = t;
  } else {
    // Main body of clip [fade..duration-fade]
    actionA.setEffectiveWeight(1);
    actionB.setEffectiveWeight(0);
    actionA.time = t;
    actionB.time = duration - fade;
  }
  entry.mixer.update(0);
}

function makeMixerEntry(root, clips, smoothLoopNames = []) {
  const mixer = new THREE.AnimationMixer(root);
  const clipsByName = new Map();
  const smoothLoops = new Map();
  for (const c of clips) {
    clipsByName.set(c.name, c);
    if (smoothLoopNames.includes(c.name)) {
      const cloneB = c.clone();
      cloneB.name = `${c.name}__loopB`;
      const actionA = mixer.clipAction(c);
      const actionB = mixer.clipAction(cloneB);
      actionA.setLoop(THREE.LoopRepeat, Infinity);
      actionB.setLoop(THREE.LoopRepeat, Infinity);
      smoothLoops.set(c.name, { actionA, actionB, duration: c.duration });
    }
  }
  return { root, mixer, clipsByName, smoothLoops, activeName: null, activeAction: null };
}

/**
 * Cinderella's escape route (matches extended Panel 2: 7–25s and Panel 3: 25–35s):
 *   - Panel 2 (7–25s): edge of circular forecourt (z = -110) in a gentle curve
 *     across the lit circle -> dead center of big Arch (x = 0, z = -70.6).
 *   - Panel 3 (25–35s): runs straight down Stairs_Flight4 -> Landing_3 -> Stairs_Flight3.
 *     Stumbles ON Stairs_Flight3 (z ≈ -52.8); left slipper slips off BEHIND her heel
 *     and tumbles on the stairs behind her as she keeps running forward out of frame.
 *     Hard cut at t = 35.0s while the slipper is still mid-tumble before landing!
 */
export function buildCinderellaPath() {
  const panel2Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0, -110.0), // clear between LampPost_forecourt14/15 (±2.55)
    new THREE.Vector3(2.0, 0, -101.8), // gentle curve inside circle
    new THREE.Vector3(3.2, 0, -93.5),  // peak curve (well inside 9.3m ring & 16.3m lamps)
    new THREE.Vector3(2.0, 0, -84.8),  // curving smoothly back to center
    new THREE.Vector3(0.0, 0, -77.4),  // clear between LampPost_forecourt4/5 (±2.55)
    new THREE.Vector3(0.0, 0, -70.6),  // dead center of Arch opening (±5.10)
  ], false, 'centripetal', 0.5);

  const panel2Length = panel2Curve.getLength(); // ~39.9 m

  const p2RunStart = 7.0;  // starts running immediately when revealed at Panel 2 cut (zero idle)
  const p2RunEnd = 20.0;   // 13.0 s window -> ~3.07 m/s (matches stairs running pace!)

  const p3Start = 20.0;
  const p3RunEndZ = -51.6; // on Stairs_Flight3 (-57.63 .. -49.75)
  const p3RunStartZ = -70.6;
  const p3RunLength = p3RunEndZ - p3RunStartZ; // 19.0 m
  const p3RunEnd = 25.8;   // 5.8 s -> ~3.28 m/s brisk downhill run

  const slipStart = 25.8;
  const slipEnd = 28.63;   // edge_slip duration = 2.83 s
  const slipperDetachT = 26.65;
  const slipperDuration = 3.85; // still mid-tumble at t=30.0s (hard cut before landing!)

  return {
    panel2Curve,
    panel2Length,
    p2RunStart,
    p2RunEnd,
    p3Start,
    p3RunStartZ,
    p3RunEndZ,
    p3RunLength,
    p3RunEnd,
    slipStart,
    slipEnd,
    slipperDetachT,
    slipperDuration,
  };
}

/**
 * Strips horizontal X/Z translation from a hips position track so Mixamo clips
 * that carry baked forward travel (`standard_run`, `walk_to_stop`) loop cleanly
 * in-place while preserving vertical bounce.
 */
function stripHipsXZ(clip, hipsName = 'mixamorigHips') {
  if (!clip) return null;
  const clone = clip.clone();
  const pattern = new RegExp(`(^|\\.)${hipsName}\\.position$`, 'i');
  for (const track of clone.tracks) {
    if (!pattern.test(track.name)) continue;
    const vals = track.values;
    if (vals.length < 3) continue;
    const x0 = vals[0];
    const z0 = vals[2];
    for (let i = 0; i < vals.length; i += 3) {
      vals[i] = x0;
      if (clip.name === 'running_right_turn') vals[i + 1] = vals[1]; // remove the turn's built-in travel
      vals[i + 2] = z0;
    }
  }
  return clone;
}

/**
 * Pure-time blend between two clips (safe for forward/backward scrubbing).
 * `alpha = 0` shows clipA fully; `alpha = 1` shows clipB fully.
 */
function setMixerBlend(entry, nameA, timeA, nameB, timeB, alpha, { loopA = false, loopB = false } = {}) {
  const clipA = entry.clipsByName.get(nameA);
  const clipB = entry.clipsByName.get(nameB);
  if (!clipA && !clipB) return;
  if (!clipB || alpha <= 1e-4) {
    setMixerClipTime(entry, nameA, timeA, { loop: loopA });
    return;
  }
  if (!clipA || alpha >= 1 - 1e-4) {
    setMixerClipTime(entry, nameB, timeB, { loop: loopB });
    return;
  }

  const tag = `__blend_${nameA}__${nameB}`;
  if (entry.activeName !== tag) {
    entry.mixer.stopAllAction();
    const actA = entry.mixer.clipAction(clipA);
    const actB = entry.mixer.clipAction(clipB);
    actA.reset().setLoop(loopA ? THREE.LoopRepeat : THREE.LoopOnce, loopA ? Infinity : 1);
    actB.reset().setLoop(loopB ? THREE.LoopRepeat : THREE.LoopOnce, loopB ? Infinity : 1);
    actA.clampWhenFinished = !loopA;
    actB.clampWhenFinished = !loopB;
    actA.play();
    actB.play();
    entry.activeName = tag;
    entry.blendA = actA;
    entry.blendB = actB;
  }

  const tA = loopA
    ? ((timeA % clipA.duration) + clipA.duration) % clipA.duration
    : Math.max(0, Math.min(clipA.duration - 1e-4, timeA));
  const tB = loopB
    ? ((timeB % clipB.duration) + clipB.duration) % clipB.duration
    : Math.max(0, Math.min(clipB.duration - 1e-4, timeB));

  const w = smoothstep(0, 1, alpha);
  entry.blendA.setEffectiveWeight(1 - w);
  entry.blendB.setEffectiveWeight(w);
  entry.blendA.time = tA;
  entry.blendB.time = tB;
  entry.mixer.update(0);
}

/**
 * Computes lowest toe world Y after mixer pose evaluation and adjusts root Y so
 * the lowest toe touches `groundY + restToeLocalY` (or clamps only downward if
 * `preventFloat` is false). Eliminates clip-authored floating (e.g. edge_slip).
 */
const _toeTmpL = new THREE.Vector3();
const _toeTmpR = new THREE.Vector3();
function groundByToes(actor, toeL, toeR, groundY, restToeWorldOffset, { preventFloat = true } = {}) {
  actor.updateMatrixWorld(true);
  if (!toeL && !toeR) {
    actor.position.y = groundY;
    actor.updateMatrixWorld(true);
    return;
  }
  let minY = Infinity;
  if (toeL) {
    toeL.getWorldPosition(_toeTmpL);
    if (_toeTmpL.y < minY) minY = _toeTmpL.y;
  }
  if (toeR) {
    toeR.getWorldPosition(_toeTmpR);
    if (_toeTmpR.y < minY) minY = _toeTmpR.y;
  }
  const desired = groundY + restToeWorldOffset;
  const delta = desired - minY;
  if (preventFloat || delta > 0) {
    actor.position.y += THREE.MathUtils.clamp(delta, -0.22, 0.22);
    actor.updateMatrixWorld(true);
  }
}

export function createTimelineDirector({
  cinderella,
  cinderellaClips,
  prince = null,
  princeClips = [],
  horseA,
  horseAClips,
  horseB,
  horseBClips,
  soldier = null,
  soldiers = null,
  soldierClips = [],
  carriageBlueGlow = null,
  carriageBlueLight = null,
  carriageRoot,
  carriageClips = [],
  cabinClip = null,
  setSkirtTuck = null,
  doors,
  slipperFall,
  colliders,
  lighting,
  passage = null,
}) {
  const cindEntry = makeMixerEntry(cinderella, cinderellaClips, ['slow_run']);
  // Strip baked horizontal travel from Prince's run/turn/stop clips so loops and curves stay cleanly in-place.
  // (Measured descending_stairs slope is ~47° vs Stairs_Flight4 17.66°, so standard_run avoids clipping/sliding.)
  const princeProcessedClips = princeClips.map((c) => {
    if (c.name === 'standard_run' || c.name === 'walk_to_stop' || c.name === 'running_right_turn') {
      return stripHipsXZ(c, 'mixamorigHips') ?? c;
    }
    return c;
  });
  const princeEntry = prince ? makeMixerEntry(prince, princeProcessedClips, ['standard_run']) : null;
  const horseAEntry = makeMixerEntry(horseA, horseAClips);
  const horseBEntry = makeMixerEntry(horseB, horseBClips);
  const soldierList = Array.isArray(soldiers) && soldiers.length > 0
    ? soldiers
    : (soldier ? [soldier] : []);
  const soldierEntries = soldierList.map((s) => ({
    entry: makeMixerEntry(s, soldierClips),
    root: s,
    hooves: [
      s.getObjectByName('front_leg_leaf_l'),
      s.getObjectByName('front_leg_leaf_r'),
      s.getObjectByName('back_leg_leaf_l'),
      s.getObjectByName('back_leg_leaf_r'),
    ].filter(Boolean),
  }));
  // V-wedge cavalry formation matching docs/refs/panel11_soldiers_chasing.png:
  //   - Used as (lat = lateral offset, dz = longitudinal offset behind lead rider)
  //   - Narrows slightly around the fountain curve (latScale) so inner riders clear
  //     LampPost_fountain* (r <= 7.57 m) with generous room, then opens cleanly into
  //     the full V-wedge fitting comfortably through Gate_Left/Right (±4.39 m)!
  const SOLDIER_FORMATION = [
    { x: 0.00,  dz: 0.00,  phase: 0.00 }, // 0: lead center
    { x: -1.55, dz: -1.65, phase: 0.17 }, // 1: front inner left
    { x: 1.55,  dz: -1.70, phase: 0.31 }, // 2: front inner right
    { x: -2.95, dz: -3.20, phase: 0.09 }, // 3: front outer left
    { x: 2.95,  dz: -3.30, phase: 0.24 }, // 4: front outer right
    { x: -2.20, dz: -5.85, phase: 0.36 }, // 5: rear left
    { x: -0.86, dz: -6.10, phase: 0.12 }, // 6: rear mid-left
    { x: 0.86,  dz: -6.05, phase: 0.29 }, // 7: rear mid-right
    { x: 2.20,  dz: -5.90, phase: 0.05 }, // 8: rear right
  ];
  const _hoofTmp = new THREE.Vector3();
  function groundHorseByHooves(root, hooves, groundY) {
    root.position.y = groundY;
    root.updateMatrixWorld(true);
    if (!hooves || hooves.length === 0) return;
    let minY = Infinity;
    for (const h of hooves) {
      h.getWorldPosition(_hoofTmp);
      if (_hoofTmp.y < minY) minY = _hoofTmp.y;
    }
    if (!Number.isFinite(minY)) return;
    const delta = groundY - minY;
    // Never let any hoof sink below ground; softly clamp mid-air gallop suspension so nobody floats
    if (delta > 0) {
      root.position.y += Math.min(0.45, delta);
      root.updateMatrixWorld(true);
    } else if (delta < -0.18) {
      root.position.y += Math.max(-0.22, delta + 0.10);
      root.updateMatrixWorld(true);
    }
  }
  const carriageEntry = carriageRoot && carriageClips.length > 0
    ? makeMixerEntry(carriageRoot, carriageClips.filter((c) => c.name !== 'Drive'))
    : null;
  const carriageDriveClip = carriageClips.find((c) => c.name === 'Drive') ?? null;
  const carriageDriveMixer = carriageRoot && carriageDriveClip
    ? new THREE.AnimationMixer(carriageRoot)
    : null;
  const carriageDriveAction = carriageDriveMixer && carriageDriveClip
    ? (() => {
        const a = carriageDriveMixer.clipAction(carriageDriveClip);
        a.setLoop(THREE.LoopRepeat, Infinity);
        a.play();
        return a;
      })()
    : null;
  const carriageHomePos = carriageRoot ? carriageRoot.position.clone() : new THREE.Vector3(0, 0, -21.7);
  const carriageHomeYaw = carriageRoot ? carriageRoot.rotation.y : -Math.PI * 0.5;
  const horseHomeOffset = 3.8; // horses sit 3.8 m ahead of carriage along -X / curve tangent
  const horseLatOffset = 0.85;

  // Measure Cinderella's pelvis local XZ offset in `sitting` vs `holding_idle`
  // so lowering onto the seat stays dead-center in the oval window with zero shift.
  const cindPelvis = cinderella.getObjectByName('pelvis') ?? cinderella.getObjectByName('root');
  const sitRefPelvisLocal = new THREE.Vector3();
  const sitSamplePelvisLocal = new THREE.Vector3();
  const idleClipRef = cindEntry.clipsByName.get('holding_idle') ?? null;
  const sitClipRef = cindEntry.clipsByName.get('sitting') ?? null;
  function samplePelvisLocal(clip, clipT, out) {
    if (!clip || !cindPelvis) {
      out.set(0, 0, 0);
      return out;
    }
    const prevPos = cinderella.position.clone();
    const prevRot = cinderella.rotation.clone();
    cinderella.position.set(0, 0, 0);
    cinderella.rotation.set(0, 0, 0);
    const m = new THREE.AnimationMixer(cinderella);
    const a = m.clipAction(clip);
    a.play();
    m.setTime(Math.max(0, Math.min(clip.duration - 1e-4, clipT)));
    cinderella.updateMatrixWorld(true);
    cindPelvis.getWorldPosition(out);
    m.stopAllAction();
    cinderella.position.copy(prevPos);
    cinderella.rotation.copy(prevRot);
    cinderella.updateMatrixWorld(true);
    return out;
  }
  samplePelvisLocal(sitClipRef, 0.55, sitRefPelvisLocal);
  samplePelvisLocal(idleClipRef, 0.0, sitSamplePelvisLocal);
  let lastCabinClipEnabled = false;
  let lastSkirtTuckVal = -1;
  function applyCabinState(clipOn, tuckVal) {
    const clampedTuck = Math.max(0, Math.min(1, tuckVal));
    if (setSkirtTuck && Math.abs(clampedTuck - lastSkirtTuckVal) > 1e-3) {
      setSkirtTuck(clampedTuck);
      lastSkirtTuckVal = clampedTuck;
    }
    if (cabinClip && clipOn !== lastCabinClipEnabled) {
      cabinClip.setEnabled(clipOn);
      lastCabinClipEnabled = clipOn;
    }
  }

  const cindToeL = cinderella.getObjectByName('ball_l');
  const cindToeR = cinderella.getObjectByName('ball_r');
  const cindRestToeOffset = 1.48 * cinderella.scale.y; // ~0.016 m

  const princeToeL = prince?.getObjectByName('mixamorigLeftToeBase') ?? null;
  const princeToeR = prince?.getObjectByName('mixamorigRightToeBase') ?? null;
  const princeHandL = prince?.getObjectByName('mixamorigLeftHand') ?? null;
  const princeHandR = prince?.getObjectByName('mixamorigRightHand') ?? null;
  const princeHeadBone = prince?.getObjectByName('mixamorigHead') ?? null;
  const princeHipsBone = prince?.getObjectByName('mixamorigHips') ?? null;
  const princeRestToeOffset = prince ? 1.50 * prince.scale.y : 0.016;

  // Measure Prince hips local Z offset per clip (rotY=0, root at origin) so placing
  // Prince's real body at any world Z (edge of stairs, behind slipper) is exact with
  // zero baked-offset overshoot or teleport between run / stop / picking_up!
  function samplePrinceBoneAt(bone, clip, clipT, out) {
    if (!prince || !bone || !clip) {
      out.set(0, 0, 0);
      return out;
    }
    const prevPos = prince.position.clone();
    const prevRot = prince.rotation.clone();
    prince.position.set(0, 0, 0);
    prince.rotation.set(0, 0, 0);
    const m = new THREE.AnimationMixer(prince);
    const a = m.clipAction(clip);
    a.play();
    m.setTime(Math.max(0, Math.min(clip.duration - 1e-4, clipT)));
    prince.updateMatrixWorld(true);
    bone.getWorldPosition(out);
    m.stopAllAction();
    prince.position.copy(prevPos);
    prince.rotation.copy(prevRot);
    prince.updateMatrixWorld(true);
    return out;
  }

  const princeRunClip = princeEntry?.clipsByName.get('standard_run') ?? null;
  const princeStopClip = princeEntry?.clipsByName.get('walk_to_stop') ?? null;
  const princePickClip = princeEntry?.clipsByName.get('picking_up') ?? null;
  const princeKneelClip = princeEntry?.clipsByName.get('kneel') ?? null;
  const princeIdleClip = princeEntry?.clipsByName.get('goalkeeper_idle') ?? null;
  const _pSample = new THREE.Vector3();
  const princeRunHipsZ = samplePrinceBoneAt(princeHipsBone, princeRunClip, 0.25, _pSample).z;
  const princeStopHipsZ = samplePrinceBoneAt(princeHipsBone, princeStopClip, 1.55, _pSample).z;
  const princePickStartHipsZ = samplePrinceBoneAt(princeHipsBone, princePickClip, 0.35, _pSample).z;
  const princeIdleHipsZ = samplePrinceBoneAt(princeHipsBone, princeIdleClip, 0.4, _pSample).z;

  // Find a natural kneeling frame inside `kneel.fbx` (lowest hips point) and measure its hips Z
  // so Prince rises seamlessly from a slight kneel -> standing upright in Panel 10 without jumping!
  let princeKneelPoseT = 1.0;
  let princeKneelHipsZ = 0;
  if (prince && princeKneelClip && princeHipsBone) {
    let minHipsY = Infinity;
    const scanDur = Math.max(0.2, princeKneelClip.duration - 0.05);
    for (let i = 0; i <= 24; i++) {
      const ct = (i / 24) * scanDur;
      samplePrinceBoneAt(princeHipsBone, princeKneelClip, ct, _pSample);
      if (_pSample.y < minHipsY) {
        minHipsY = _pSample.y;
        princeKneelPoseT = ct;
        princeKneelHipsZ = _pSample.z;
      }
    }
  }

  // Also measure exact timestamp inside `picking_up` when his lowest hand reaches the floor/slipper
  let princePickTouchT = 1.33;
  if (prince && princePickClip && (princeHandL || princeHandR)) {
    const prevPos = prince.position.clone();
    const prevRot = prince.rotation.clone();
    prince.position.set(0, 0, 0);
    prince.rotation.set(0, 0, 0);
    const m = new THREE.AnimationMixer(prince);
    const a = m.clipAction(princePickClip);
    a.play();
    const _hl = new THREE.Vector3();
    const _hr = new THREE.Vector3();
    let bestY = Infinity;
    const scanDur = Math.min(princePickClip.duration - 1e-3, 2.8);
    for (let i = 0; i <= 56; i++) {
      const ct = 0.2 + (i / 56) * (scanDur - 0.2);
      m.setTime(ct);
      prince.updateMatrixWorld(true);
      let minHandY = Infinity;
      if (princeHandL) { princeHandL.getWorldPosition(_hl); minHandY = Math.min(minHandY, _hl.y); }
      if (princeHandR) { princeHandR.getWorldPosition(_hr); minHandY = Math.min(minHandY, _hr.y); }
      if (minHandY < bestY) {
        bestY = minHandY;
        princePickTouchT = ct;
      }
    }
    m.stopAllAction();
    prince.position.copy(prevPos);
    prince.rotation.copy(prevRot);
    prince.updateMatrixWorld(true);
  }
  console.info('[CinderellaEscape] Prince offsets:', {
    princeRunHipsZ: +princeRunHipsZ.toFixed(3),
    princeStopHipsZ: +princeStopHipsZ.toFixed(3),
    princePickStartHipsZ: +princePickStartHipsZ.toFixed(3),
    princePickTouchT: +princePickTouchT.toFixed(3),
  });

  // Dynamically measure Prince standard_run stride speed & cycle length (works for ANY treadmill clip!)
  const princeStrideInfo = prince
    ? measureClipStrideSpeed(prince, princeRunClip, {
        toeNames: ['mixamorigLeftToeBase', 'mixamorigRightToeBase', 'mixamorigLeftFoot', 'mixamorigRightFoot'],
        minSpeed: 2.5,
        maxSpeed: 5.5,
      })
    : { strideSpeed: 4.23, strideLength: 8.46, duration: 2.0 };
  const princeRunCycleDur = princeStrideInfo.duration;
  const princeStrideLength = princeStrideInfo.strideLength;

  const path = buildCinderellaPath();
  const slowRunClip = cindEntry.clipsByName.get('slow_run');
  const strideInfo = measureClipStrideSpeed(cinderella, slowRunClip);

  const p2Duration = path.p2RunEnd - path.p2RunStart;
  const p2WorldSpeed = path.panel2Length / p2Duration;
  const p2TimeScale = p2WorldSpeed / strideInfo.strideSpeed;

  const p3Duration = path.p3RunEnd - path.p3Start;
  const p3WorldSpeed = path.p3RunLength / p3Duration;
  const p3TimeScale = p3WorldSpeed / strideInfo.strideSpeed;

  // --- Panel 4 timing constants (from src/timeline/panels.js) ---
  const p4Panel = getPanelById(4);
  const p4Start = p4Panel.start;
  const p4End = p4Panel.end;
  const p4Dur = p4End - p4Start;
  const p4Speed = princeStrideInfo.strideSpeed; // match measured standard_run stride speed (no sliding)
  const p4StartX = 0.76;
  const p4StartZ = 2.65; // leaves >= 2.95 m behind inside westLeg.maxZ - 0.45 = 5.66
  const p4TurnEntryZ = 1.05; // start running_right_turn earlier into the corner
  const p4TurnExitX = 3.55;
  const p4TurnDur = princeEntry?.clipsByName.get('running_right_turn')?.duration ?? 0.767;
  const p4Leg1Len = Math.max(0.4, p4StartZ - p4TurnEntryZ);
  const p4TurnStart = p4Leg1Len / p4Speed; // ~0.38s into Panel 4
  const p4RunStart = p4TurnStart + p4TurnDur;
  const p4RunDur = Math.max(0.1, p4Dur - p4RunStart);
  const p4EndX = Math.min(PASSAGE_BOUNDS.longHall.maxX - 4.2, p4TurnExitX + p4RunDur * p4Speed);

  // Exact quarter-turn curve around the corner onto center of red carpet (Z = -0.85)
  const p4TurnCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(p4StartX, 0, p4TurnEntryZ),
    new THREE.Vector3(p4StartX, 0, PASSAGE_BOUNDS.carpetCenterZ),
    new THREE.Vector3(p4TurnExitX, 0, PASSAGE_BOUNDS.carpetCenterZ)
  );
  const p4TurnLen = p4TurnCurve.getLength();

  // --- Panel 5 & 6 timing constants (from src/timeline/panels.js) ---
  const p5Panel = getPanelById(5);
  const p6Panel = getPanelById(6);
  const p5Start = p5Panel.start;                // 35.2s
  const p5End = p5Panel.end;                    // 46.0s
  const p5SlipperSettleDur = 1.25;              // 35.2 -> 36.45s: mid-air tumble settles flat on Landing_2
  const p5ZoomInStart = p5Start + 0.8;          // 36.0s
  const p5ZoomInEnd = p5Start + 2.6;            // 37.8s (FOV 50 -> 20)
  const p5HoldEnd = p5ZoomInEnd + 2.0;          // 39.8s (hold 2.0 s)
  const p5PullbackEnd = p5Start + 8.0;          // 43.2s (zoom out + pull back & up; Cinderella glances & starts back)
  const p5GlanceStart = p5HoldEnd;              // 39.8s: notices missing slipper & starts running_to_turn
  const p5GlanceTrim = 0.32;
  const p5GlanceDur = 2.0;                      // 39.8 -> 41.8s: running_to_turn
  const p5GlanceEnd = p5GlanceStart + p5GlanceDur; // 41.8s
  const p5PovStart = p5GlanceEnd;               // 41.8s: CUT directly to Prince already arriving (no empty wait!)

  const p6Start = p6Panel.start;                // 46.0s
  const p6End = p6Panel.end;                    // 51.5s
  // Panel 6 cuts directly to Cinderella reaching for the slipper (removed 2.5s Prince OTS swing):
  //   1) 46.0 -> 47.5s: Cinderella front view (carriage behind), about to pick up slipper & almost slips
  //   2) 47.5 -> 48.233s: turns 180° (walking_turn_180)
  //   3) 48.233 -> 51.5s: runs down toward carriage (original carriage-crown POV!)
  //   4) From 50.3s: Prince follows 1.2 s before p6End (reaches z ≈ -65.3 at 51.5s, matching P7)
  const p6PrinceOtsEnd = p6Start;               // 46.0s (no Prince OTS shot)
  const p6EdgeSlipTrimStart = 0.38;
  const p6EdgeSlipTrimEnd = 1.88;
  const p6EdgeSlipDur = p6EdgeSlipTrimEnd - p6EdgeSlipTrimStart; // 1.50s (46.0 -> 47.5s)
  const p6TurnStart = p6PrinceOtsEnd + p6EdgeSlipDur; // 47.5s
  const p6TurnDur = cindEntry.clipsByName.get('walking_turn_180')?.duration ?? 0.733; // 47.5 -> 48.233s
  const p6RunStart = p6TurnStart + p6TurnDur;   // 48.233s
  const p6PrinceFollowStart = p6End - 1.2;      // 50.3s: launches down stairs so he sprints through P7 cut!
  const p6PrinceStopBodyZ = -70.25;             // exact flat edge right before Stairs_Flight4 (-70.00)!
  const p7PrinceStopBodyZ = -49.55;             // stops cleanly 1.45 m BEHIND the slipper (completely outside 3/4 orbit!)
  const p6PrinceRunSpeed = 2.80;                // reaches -49.55 cleanly by slowStopEnd (58.4s)!
  const p6FrontEnd = p6TurnStart;               // alias for arch key fade compatibility

  // --- Panel 7 timing constants (from src/timeline/panels.js, 54.0–64.0s) ---
  // Note: loadUnifiedCarriage now loads gold_pumpkin.glb and filters DoorsOpen/DoorsClose to
  // Door_Left_* ONLY (local -X = world -Z side facing the STAIRS when carriage rotation.y = -Math.PI/2).
  // Cinderella runs straight off the stairs into the open -Z door, while the +Z side stays closed
  // with its clean golden oval window framing her entry (matching reference shots 1:28–1:35!).
  const p7Panel = getPanelById(7);
  const p7Start = p7Panel.start;                // 54.0s
  const p7End = p7Panel.end;                    // 64.0s
  const p7CindSpeed = strideInfo.strideSpeed;   // ~3.18 m/s (matched to slow_run!)
  const p7DoorEntryZ = -23.05;                  // right at the stair-facing Door_Left_* step (-Z side!)
  const p7AtDoorT = p6RunStart + (p7DoorEntryZ - (-47.05)) / p7CindSpeed; // ~58.28s direct straight run!
  const p7ClimbDur = 1.35;                      // ~58.28 -> ~59.63s: visibly climbing IN during 59.1s window cut!
  const p7ClimbEndT = p7AtDoorT + p7ClimbDur;
  const p7CrouchDur = 0.70;                     // ~59.63 -> ~60.33s: standing_to_crouch inside cabin
  const p7CrouchEndT = p7ClimbEndT + p7CrouchDur;
  const p7DoorOpenDur = carriageEntry?.clipsByName.get('DoorsOpen')?.duration ?? 1.20;
  const p7DoorCloseDur = carriageEntry?.clipsByName.get('DoorsClose')?.duration ?? 1.20;
  const p7DoorOpenStart = Math.max(p7Start + 1.5, p7AtDoorT - 1.15); // opens cleanly right before she reaches -23.05
  const p7DoorCloseStart = p7CrouchEndT + 0.25; // closes right after she settles inside!
  const p7PrinceEndAt54 = p6PrinceStopBodyZ + (p7Start - p6PrinceFollowStart) * p6PrinceRunSpeed; // -66.83
  const p7PrinceStopT = p7Start + 5.7;          // 57.2s: still sprinting across stairs cut (55.4–56.6s), then slows to -49.25 behind slipper!
  const p7PrinceCutStart = p7Start + 3.9;       // 55.4s: CUT to Prince chasing her down the stairs
  const p7PrinceCutEnd = p7Start + 5.1;         // 56.6s: CUT to oval window POV as she sits

  // --- Panel 8 timing & path constants (61.5–71.5s, 10.0s) ---
  // Starts EXACTLY at carriage home (0, 0, -21.7) facing -X, horses 3.8 m ahead at (-3.8, -21.7 ± 0.85).
  // Sweeps cleanly counter-clockwise around the WEST side of Fountain_Basin (0, -11.45, r=6.9;
  // rim lamps reach r=7.57) staying at r >= 10.6 m, then exits dead-center through the open
  // iron gate (Gate_Left/Right inner edges at x=±4.39, z=9.46..14.1) onto Long_Road (+Z)!
  const p8Panel = getPanelById(8);
  const p9Panel = getPanelById(9);
  const p10Panel = getPanelById(10);
  const p11Panel = getPanelById(11);
  const p12Panel = getPanelById(12);
  const p11Start = p11Panel.start;              // 85.2s
  const p11End = p11Panel.end;                  // 95.2s
  const p12Start = p12Panel.start;              // 95.2s
  const p12End = p12Panel.end;                  // 102.2s
  // Panel 11 cavalry path matching docs/refs/panel11-12.mp4:
  //   1) Sweeps cleanly around the EAST (+X) side of Fountain_Basin (0, -11.45, r=6.9; lamps r<=7.57)
  //      so a camera on the outer +X side sees riders moving RIGHT->LEFT with glowing fountain behind!
  //   2) Straightens onto x=0 well before Gate_Left/Right (z=9.46..14.1, x=±4.39)
  //   3) Charges straight south (+Z) down Long_Road (maxZ=165) toward Cinderella's carriage glow.
  const p11FountainCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.8, 0, -24.2),   // behind fountain near stairs foot
    new THREE.Vector3(7.4, 0, -21.8),   // north-east sweep entering frame right
    new THREE.Vector3(11.3, 0, -16.8),  // clearing LampPost_fountain5 (3.62,-17.73)
    new THREE.Vector3(12.2, 0, -11.45), // broadside east of glowing fountain (4.6m clear of lamp0)
    new THREE.Vector3(10.6, 0, -5.6),   // clearing LampPost_fountain1 (3.62,-5.17)
    new THREE.Vector3(6.2, 0, -0.6),    // turning toward the gate axis
    new THREE.Vector3(2.2, 0, 3.0),     // aligning cleanly onto center line
    new THREE.Vector3(0.0, 0, 7.0),     // dead-center before open gate
  ], false, 'centripetal', 0.5);
  const p11CurveLen = p11FountainCurve.getLength();
  const p11CurveEndZ = 7.0;
  const p11LeadStartDist = 6.5;                 // lead rider begins already visible NE of fountain
  const p11SoldierSpeed = 6.5;                  // m/s: smooth energetic gallop, clears gate & camera cleanly
  const p11GateCutTime = p11Start + 3.6;        // 88.8s: CUT to low front-on gate charge
  const p11RearCutTime = p11Start + 6.8;        // 92.0s: CUT behind soldiers looking down Long_Road
  function sampleSoldierPath(s, outPos, outTan) {
    if (s <= p11CurveLen) {
      const u = Math.max(0, Math.min(1, s / p11CurveLen));
      p11FountainCurve.getPointAt(u, outPos);
      p11FountainCurve.getTangentAt(u, outTan);
      return u;
    }
    const extra = s - p11CurveLen;
    outPos.set(0.0, 0.0, p11CurveEndZ + extra);
    outTan.set(0.0, 0.0, 1.0);
    return 1.0;
  }
  const p11StartCenterPos = new THREE.Vector3();
  const p11StartLeadPos = new THREE.Vector3();
  const _sInitTan = new THREE.Vector3();
  sampleSoldierPath(p11LeadStartDist, p11StartLeadPos, _sInitTan);
  sampleSoldierPath(Math.max(0, p11LeadStartDist - 1.9), p11StartCenterPos, _sInitTan);
  const p8Start = p8Panel.start;                // 61.5s
  const p9Start = p9Panel.start;                // 71.5s
  const p9End = p9Panel.end;                    // 77.2s
  const p9OrbitDur = 4.0;                       // 4.0s 360° orbit (3/4 slipper only, 1/4 Prince boots appear!)
  const p9OrbitEnd = p9Start + p9OrbitDur;      // 75.5s
  const p9FootRevealStart = p9Start + p9OrbitDur * 0.75; // 74.5s (last 1/4 of the 4s orbit)
  const p10Start = p10Panel.start;              // 77.2s
  const p10End = p10Panel.end;                  // 85.2s
  const p10RiseDur = 1.45;                      // 77.2 -> 78.65s: smooth rise from slight kneel to standing!
  const p10SlipperZoomEnd = p10Start + 4.0;     // 81.2s: slow zoom onto held slipper -> tilt up to face
  const p8End = p8Panel.end;                    // 71.5s
  const p8Dur = p8End - p8Start;                // 10.0s
  const p8WindowCutEnd = p8Start + 2.4;         // 63.9s: carriage pulls away from oval window camera
  const p8WideCutEnd = p8Start + 6.7;           // 68.2s: elevated wide fountain-circle shot (panel08 ref)
  const panel8Curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.0, 0, -21.7),           // exact P7 home position
    new THREE.Vector3(-4.2, 0, -21.7),          // straight -X pull-away past stairs edge
    new THREE.Vector3(-8.4, 0, -19.6),          // curving wide around LampPost_fountain4 (-3.63,-17.73)
    new THREE.Vector3(-11.0, 0, -14.2),         // west-NW of fountain
    new THREE.Vector3(-11.2, 0, -9.6),          // west-SW of fountain (3.6m clear of lamp3 at -7.25)
    new THREE.Vector3(-8.2, 0, -3.4),           // sweeping south-west toward gate axis
    new THREE.Vector3(-3.0, 0, 2.2),            // aligning cleanly onto center road
    new THREE.Vector3(0.0, 0, 7.6),             // lined up straight into iron gate
    new THREE.Vector3(0.0, 0, 14.5),            // passing cleanly between Gate_Left/Right (±4.39)
    new THREE.Vector3(0.0, 0, 26.0),            // accelerating down Long_Road
    new THREE.Vector3(0.0, 0, 42.0),            // far road exit
  ], false, 'centripetal', 0.5);
  const panel8CurveLen = panel8Curve.getLength();
  const p8MaxCarDist = Math.max(10, panel8CurveLen - horseHomeOffset - 0.5);

  // Slipper configs:
  //  - Panel 3 (untouched!): tumbles behind her on Stairs_Flight3, hard-cuts mid-tumble at 30s
  const slipFrom = new THREE.Vector3(-0.18, colliders.sampleStairY(-0.18, -53.4, 14) + 0.36, -53.4);
  const slipTo = new THREE.Vector3(0.14, colliders.sampleStairY(0.14, -51.4, 14), -51.4);
  const p3SlipperCfg = {
    from: slipFrom,
    to: slipTo,
    opts: {
      duration: path.slipperDuration,
      restEuler: new THREE.Euler(0, 0.72, 0),
      spins: 3,
    },
  };

  //  - Panels 5–6 & 9: picks up Panel 3's mid-air bounce (+0.21 m) & lands completely FLAT on its side
  //    on Landing_2 (z=-49.75..-45.25, y=5.015). Composed cleanly in world space (not XYZ Euler!) so
  //    ball (0.00cm), heel cup (0.07cm), and heel tip (0.16cm) all rest flush on the stone floor.
  const p5SlipFrom = new THREE.Vector3(0.05, colliders.sampleStairY(0.05, -50.20, 14) + 0.21, -50.20);
  const p5SlipTo = new THREE.Vector3(0.12, colliders.sampleStairY(0.12, -48.10, 14), -48.10);
  const p5SideQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI * 0.5);
  const p5TiltQ = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(THREE.MathUtils.degToRad(-6), 0, THREE.MathUtils.degToRad(-12), 'XYZ')
  );
  const p5YawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.55);
  const p5RestQuat = p5YawQ.multiply(p5TiltQ).multiply(p5SideQ);
  const p5SlipperCfg = {
    from: p5SlipFrom,
    to: p5SlipTo,
    opts: {
      duration: p5SlipperSettleDur,
      startQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.28, 0.65, 0.45)),
      restQuat: p5RestQuat,
      spins: 1,
    },
  };

  let activeSlipperMode = null;
  function ensureSlipperConfig(mode) {
    if (activeSlipperMode === mode) return;
    const cfg = mode === 'p5' ? p5SlipperCfg : p3SlipperCfg;
    slipperFall.configure(cfg.from, cfg.to, cfg.opts);
    activeSlipperMode = mode;
  }
  ensureSlipperConfig('p3');

  function groundCinderella(x, z, fromY = 20) {
    const gy = colliders.sampleGroundY(x, z, fromY);
    cinderella.position.set(x, gy, z);
    cinderella.updateMatrixWorld(true);
  }

  const state = {
    cindPos: new THREE.Vector3(0, 10.13, -110.0),
    cindYaw: 0,
    princePos: new THREE.Vector3(0, 10.03, -74.6),
    princeLocalPos: new THREE.Vector3(p4StartX, 0, p4StartZ),
    princeYaw: 0,
    princeVisible: false,
    inPassage: false,
    p4TurnStart,
    p4TurnDur,
    p4RunStart,
    p5ZoomInStart,
    p5ZoomInEnd,
    p5HoldEnd,
    p5PullbackEnd,
    p5GlanceStart,
    p5GlanceEnd,
    p5PovStart,
    p6PrinceOtsEnd,
    p6TurnStart,
    p6RunStart,
    p6PrinceFollowStart,
    p7AtDoorT,
    p7ClimbEndT,
    p7CrouchEndT,
    p7PrinceCutStart,
    p7PrinceCutEnd,
    p8Start,
    p8End,
    p8WindowCutEnd,
    p8WideCutEnd,
    p9Start,
    p9FootRevealStart,
    p9OrbitEnd,
    p9End,
    p10Start,
    p10SlipperZoomEnd,
    p10End,
    p11Start,
    p11End,
    p11GateCutTime,
    p11RearCutTime,
    p11SoldierSpeed,
    p11CurveLen,
    p11LeadStartDist,
    p12Start,
    p12End,
    soldierLeadPos: p11StartLeadPos.clone(),
    soldierCenterPos: p11StartCenterPos.clone(),
    carriageBlueGlow: 0,
    fadeOpacity: 0,
    princeHeadPos: new THREE.Vector3(0, 6.65, -48.95),
    princeHoldSlipperPos: new THREE.Vector3(0, 6.2, -48.55),
    carriagePos: carriageHomePos.clone(),
    carriageYaw: carriageHomeYaw,
    doorOpen: 0,
    clockPulse: 0,
    slipFactor: 0,
    slipperPos: slipFrom.clone(),
    slipperActive: false,
    slipperLocalTime: 0,
    p5SlipperSettled: false,
  };

  const pTmp = new THREE.Vector3();
  const tanTmp = new THREE.Vector3();
  const handLTmp = new THREE.Vector3();
  const handRTmp = new THREE.Vector3();
  const heldQuatTmp = new THREE.Quaternion();
  // Compose in world space from the verified upright pose (opening +Z, heel +Y, toe -Y):
  //   1) rotate +90° around world Y so the iconic side profile faces the camera (+Z)
  //   2) tilt +0.68π (~122°) CCW around world Z so heel sits left (9 o'clock) & toe right (3 o'clock),
  //      resting horizontally across both gloved hands!
  const heldQuatBase = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.18, Math.PI * 0.48, Math.PI * 0.44));
  const heldQuatSide = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.5);
  const heldQuatTilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI * 0.68);
  const heldQuatFinal = heldQuatTilt.clone().multiply(heldQuatSide).multiply(heldQuatBase);
  const slipperLightOffsetTmp = new THREE.Vector3();

  // Exact world-facing offsets measured from retargeted FBX pelvis quaternions:
  //   running_to_turn ends at yaw +165.9°
  //   edge_slip (trimmed 0.38..1.88s) starts at -3.8°, ends at -4.0°
  //   walking_turn_180 starts at +2.1°, ends at -177.8°
  const TURN_END_WORLD_YAW = 165.9;
  const EDGE_SLIP_ROOT_YAW = THREE.MathUtils.degToRad(TURN_END_WORLD_YAW - (-3.8)); // 169.7°
  const EDGE_SLIP_END_WORLD_YAW = (TURN_END_WORLD_YAW + 3.8) - 4.0; // 165.7°
  const W180_START_ROOT_YAW = THREE.MathUtils.degToRad(EDGE_SLIP_END_WORLD_YAW - 2.1); // 163.6°
  const W180_END_ROOT_YAW = THREE.MathUtils.degToRad(177.8); // +177.8° - 177.8° = 0° (+Z down stairs)

  const CIND_LANDING_Z = -46.20;   // flat Landing_2 (-49.75 .. -45.25), 1.90 m in front of slipper
  const CIND_GLANCE_START_Z = -46.85; // eases forward into landing while noticing missing shoe
  const CIND_STEPBACK_Z = -46.55;  // steps slightly back toward slipper during P5 glance->return
  const CIND_REACH_END_Z = -47.05; // reaches toward slipper at -48.10 without picking it up!

  const runToTurnClip = cindEntry.clipsByName.get('running_to_turn');
  const runToTurnEndT = Math.max(0, (runToTurnClip?.duration ?? 2.267) - 1e-3);
  const edgeSlipEndT = p6EdgeSlipTrimEnd;

  let seatedTestOverride = false;
  function setSeatedTestOverride(v) {
    seatedTestOverride = Boolean(v);
  }

  function update(ctx) {
    const t = ctx.time;

    // 1. Carriage & horses position:
    //    - P1–P7: stationary at home in front of stairs
    //    - P8–P10: sweeps counter-clockwise around fountain & exits gate onto Long_Road
    //    - P11–P12: continues far down Long_Road (z = 112 -> 156 m) ahead of chasing soldiers,
    //      glowing as a small pale-blue point of light in Panel 12!
    let carriageDist = 0;
    let horsesGalloping = false;
    const inChaseEnding = t >= p11Start;
    if (inChaseEnding) {
      horsesGalloping = true;
    } else if (t >= p8Start) {
      const localP8 = Math.min(p8Dur, t - p8Start);
      const u = Math.max(0, Math.min(1, localP8 / p8Dur));
      const travelU = Math.min(1, Math.pow(u, 1.32));
      carriageDist = travelU * p8MaxCarDist;
      horsesGalloping = localP8 > 0.05;
    }

    if (carriageRoot) {
      if (inChaseEnding) {
        const chaseU = Math.max(0, Math.min(1, (t - p11Start) / Math.max(0.1, p12End - p11Start)));
        const farZ = THREE.MathUtils.lerp(112.0, 156.0, chaseU); // white horses 3.8m ahead <= 159.8 < 165!
        const carY = colliders.sampleGroundY(0.0, farZ, 12);
        carriageRoot.position.set(0.0, carY, farZ);
        carriageRoot.rotation.y = 0.0; // straight south (+Z) down Long_Road
        carriageDist = panel8CurveLen + (farZ - 42.0);
      } else if (t >= p8Start) {
        const sCar = Math.max(0, Math.min(0.999, carriageDist / panel8CurveLen));
        panel8Curve.getPointAt(sCar, pTmp);
        panel8Curve.getTangentAt(sCar, tanTmp);
        const carY = colliders.sampleGroundY(pTmp.x, pTmp.z, 12);
        carriageRoot.position.set(pTmp.x, carY, pTmp.z);
        carriageRoot.rotation.y = Math.atan2(tanTmp.x, tanTmp.z);
      } else {
        carriageRoot.position.copy(carriageHomePos);
        carriageRoot.position.y = colliders.sampleGroundY(carriageHomePos.x, carriageHomePos.z, 12);
        carriageRoot.rotation.y = carriageHomeYaw;
      }
      carriageRoot.updateMatrixWorld(true);
      state.carriagePos.copy(carriageRoot.position);
      state.carriageYaw = carriageRoot.rotation.y;
    }

    // Spin carriage wheels proportionally to travel distance (parallel mixer keeps doors shut!)
    if (carriageDriveMixer && carriageDriveClip) {
      const wheelTime = carriageDist > 1e-4 ? (carriageDist / 3.8) % carriageDriveClip.duration : 0;
      carriageDriveMixer.setTime(wheelTime);
    }

    // Horses: idle beside carriage in P1–P7; galloping 3.8 m ahead along spline in P8+;
    // straight ahead on Long_Road in P11–P12 (exact 1.0x native Run_Gallop speed!)
    if (inChaseEnding) {
      const horseZ = state.carriagePos.z + horseHomeOffset;
      const ax = -horseLatOffset;
      const bx = horseLatOffset;
      horseA.position.set(ax, colliders.sampleGroundY(ax, horseZ, 12), horseZ);
      horseA.rotation.y = 0.0;
      horseB.position.set(bx, colliders.sampleGroundY(bx, horseZ, 12), horseZ);
      horseB.rotation.y = 0.0;
      const gallopT = Math.max(0, t - p8Start);
      setMixerClipTime(horseAEntry, 'Run_Gallop', gallopT, { loop: true });
      setMixerClipTime(horseBEntry, 'Run_Gallop', gallopT + 0.35, { loop: true });
    } else if (t >= p8Start && horsesGalloping) {
      const sHorse = Math.max(0, Math.min(0.999, (carriageDist + horseHomeOffset) / panel8CurveLen));
      panel8Curve.getPointAt(sHorse, pTmp);
      panel8Curve.getTangentAt(sHorse, tanTmp);
      const hYaw = Math.atan2(tanTmp.x, tanTmp.z);
      // Right-hand perpendicular vector in XZ plane: (tz, -tx)
      const px = tanTmp.z;
      const pz = -tanTmp.x;

      const ax = pTmp.x - px * horseLatOffset;
      const az = pTmp.z - pz * horseLatOffset;
      horseA.position.set(ax, colliders.sampleGroundY(ax, az, 12), az);
      horseA.rotation.y = hYaw;

      const bx = pTmp.x + px * horseLatOffset;
      const bz = pTmp.z + pz * horseLatOffset;
      horseB.position.set(bx, colliders.sampleGroundY(bx, bz, 12), bz);
      horseB.rotation.y = hYaw;

      const gallopT = Math.max(0, t - p8Start); // exact 1.0x original Run_Gallop clip speed
      setMixerClipTime(horseAEntry, 'Run_Gallop', gallopT, { loop: true });
      setMixerClipTime(horseBEntry, 'Run_Gallop', gallopT + 0.35, { loop: true });
    } else {
      horseA.position.set(carriageHomePos.x - horseHomeOffset, 0, carriageHomePos.z - horseLatOffset);
      horseA.position.y = colliders.sampleGroundY(horseA.position.x, horseA.position.z, 12);
      horseA.rotation.y = carriageHomeYaw;

      horseB.position.set(carriageHomePos.x - horseHomeOffset, 0, carriageHomePos.z + horseLatOffset);
      horseB.position.y = colliders.sampleGroundY(horseB.position.x, horseB.position.z, 12);
      horseB.rotation.y = carriageHomeYaw;

      setMixerClipTime(horseAEntry, 'Idle', t, { loop: true });
      setMixerClipTime(horseBEntry, 'Idle', t + 1.15, { loop: true });
    }

    // Mounted soldiers (Panels 11–12): exact 1.0x native `Run` clip speed (0.433s loop)
    // Curve smoothly around the EAST (+X) side of Fountain_Basin, straighten onto x=0,
    // then charge south (+Z) through the open iron gate down Long_Road.
    if (inChaseEnding) {
      const localChase = Math.max(0, t - p11Start);
      const leadS = p11LeadStartDist + localChase * p11SoldierSpeed;
      for (let i = 0; i < soldierEntries.length; i++) {
        const sObj = soldierEntries[i];
        const cfg = SOLDIER_FORMATION[i % SOLDIER_FORMATION.length];
        const sHorse = Math.max(0, leadS + cfg.dz);
        const curveU = sampleSoldierPath(sHorse, pTmp, tanTmp);
        // Slightly tighter column around fountain curve (0.78×), opening into full V-wedge for gate
        const latScale = THREE.MathUtils.lerp(0.78, 1.0, smoothstep(0.60, 0.96, curveU));
        const lat = cfg.x * latScale;
        // Right-hand perpendicular vector in XZ plane: (tz, -tx) -> positive lat = right of motion
        const sx = pTmp.x - tanTmp.z * lat;
        const sz = pTmp.z + tanTmp.x * lat;
        const gy = colliders.sampleGroundY(sx, sz, 12);
        sObj.root.position.set(sx, gy, sz);
        sObj.root.rotation.y = Math.atan2(tanTmp.x, tanTmp.z); // verified +Z forward axis in soldier_horse.glb
        setMixerClipTime(sObj.entry, 'Run', localChase + cfg.phase, { loop: true });
        groundHorseByHooves(sObj.root, sObj.hooves, gy);
      }
      // Smooth ground-level tracking positions (never follow horse gallop bounce!)
      sampleSoldierPath(leadS, pTmp, tanTmp);
      state.soldierLeadPos.set(pTmp.x, colliders.sampleGroundY(pTmp.x, pTmp.z, 12), pTmp.z);
      sampleSoldierPath(Math.max(0, leadS - 1.9), pTmp, tanTmp);
      state.soldierCenterPos.set(pTmp.x, colliders.sampleGroundY(pTmp.x, pTmp.z, 12), pTmp.z);
    }

    // Distant blue carriage point-of-light glow (visible down Long_Road from Beat 11c through Panel 12)
    // and pure-time ending fade-out
    const blueGlowStart = p11RearCutTime - 0.1;
    const blueGlow = t < blueGlowStart ? 0 : smoothstep(blueGlowStart, blueGlowStart + 1.0, t);
    state.carriageBlueGlow = blueGlow;
    if (carriageBlueGlow) {
      carriageBlueGlow.visible = blueGlow > 1e-3;
      carriageBlueGlow.position.set(state.carriagePos.x, state.carriagePos.y + 2.4, state.carriagePos.z);
      carriageBlueGlow.material.opacity = blueGlow * 0.95;
      const pulse = 1 + 0.08 * Math.sin(t * 4.5);
      carriageBlueGlow.scale.set(10.5 * pulse, 10.5 * pulse, 1);
    }
    if (carriageBlueLight) {
      carriageBlueLight.visible = blueGlow > 1e-3;
      carriageBlueLight.position.set(state.carriagePos.x, state.carriagePos.y + 2.8, state.carriagePos.z);
      carriageBlueLight.intensity = blueGlow * 36;
    }
    state.fadeOpacity = t < p12End - 1.8 ? 0 : smoothstep(p12End - 1.8, p12End, t);

    // 2. Doors & clock strike pulse
    const clockPulse = t < 7 ? Math.pow(Math.max(0, Math.sin(t * Math.PI * 0.85)), 4) : 0;
    const doorOpen = t < 6.2 ? 0 : smoothstep(6.2, 8.4, t);
    doors.setCastleDoorsOpen(doorOpen);
    doors.setIronGateOpen(1);

    state.doorOpen = doorOpen;
    state.clockPulse = clockPulse;

    // 3. Slipper state (evaluated before lighting so sparkle light tracks it accurately)
    const inPassage = t >= p4Start && t < p4End;
    state.inPassage = inPassage;
    let slipperIntensity = 6.5;
    let slipperLightOffset = null;
    if (inPassage) {
      slipperFall.setVisible(false);
      state.slipperActive = false;
      state.slipperLocalTime = 0;
      state.p5SlipperSettled = false;
    } else if (t >= p5Start && t < p10Start) {
      ensureSlipperConfig('p5');
      const localSlipperT = Math.min(p5SlipperSettleDur, t - p5Start);
      slipperFall.setVisible(true);
      slipperFall.setTime(localSlipperT);
      state.slipperActive = true;
      state.slipperLocalTime = localSlipperT;
      state.p5SlipperSettled = t >= p5Start + p5SlipperSettleDur;
      state.slipperPos.copy(slipperFall.object.position);
      if (t >= p9Start) {
        if (t < p9OrbitEnd) {
          // Orbit a subtle specular highlight around the crystal slipper during the 360° orbit
          const uOrb = (t - p9Start) / Math.max(0.1, p9OrbitEnd - p9Start);
          const ang = Math.PI * 0.35 + uOrb * Math.PI * 2 + 0.65;
          slipperLightOffsetTmp.set(Math.cos(ang) * 0.55, 0.52, Math.sin(ang) * 0.55);
          slipperLightOffset = slipperLightOffsetTmp;
          slipperIntensity = 1.8; // crisp specular glints without bleaching the floor behind the glass
        } else {
          slipperIntensity = 2.2;
        }
      } else {
        slipperIntensity = t < p5HoldEnd ? 2.6 : t < p5PullbackEnd ? 3.2 : 4.5;
      }
    } else if (t >= p10Start) {
      // Positioned in world space directly between Prince's hands after mixer evaluation below
      slipperFall.setVisible(true);
      state.slipperActive = true;
      state.p5SlipperSettled = true;
      slipperLightOffsetTmp.set(0.28, 0.38, 0.58);
      slipperLightOffset = slipperLightOffsetTmp;
      slipperIntensity = 3.8;
    } else if (t >= path.slipperDetachT) {
      ensureSlipperConfig('p3');
      const localSlipperT = t - path.slipperDetachT;
      slipperFall.setVisible(true);
      slipperFall.setTime(localSlipperT);
      state.slipperActive = true;
      state.slipperLocalTime = localSlipperT;
      state.p5SlipperSettled = false;
      state.slipperPos.copy(slipperFall.object.position);
    } else {
      ensureSlipperConfig('p3');
      slipperFall.setVisible(false);
      state.slipperActive = false;
      state.slipperLocalTime = 0;
      state.p5SlipperSettled = false;
      state.slipperPos.copy(slipFrom);
    }

    // Subtle arch key light for Prince when arriving at top of stairs in Panels 5–7
    let princeArchKey = 0;
    if (t >= p5PovStart && t < p6PrinceFollowStart) {
      princeArchKey = 28;
    } else if (t >= p6PrinceFollowStart && t < p7Start) {
      princeArchKey = THREE.MathUtils.lerp(28, 10, smoothstep(p6PrinceFollowStart, p6PrinceFollowStart + 2.5, t));
    } else if (t >= p7Start) {
      princeArchKey = t >= p7PrinceCutStart && t < p7PrinceCutEnd ? 22 : 12;
    }

    // Carriage doors driven purely from timeline time (real animated Door_Right_* on +Z side!)
    if (carriageEntry) {
      if (t < p7DoorOpenStart) {
        setMixerClipTime(carriageEntry, 'DoorsOpen', 0, { loop: false });
      } else if (t < p7DoorCloseStart) {
        setMixerClipTime(carriageEntry, 'DoorsOpen', Math.min(p7DoorOpenDur, t - p7DoorOpenStart), { loop: false });
      } else {
        setMixerClipTime(carriageEntry, 'DoorsClose', Math.min(p7DoorCloseDur, t - p7DoorCloseStart), { loop: false });
      }
    }

    lighting?.updateAtTime(t, {
      doorOpen,
      clockPulse,
      slipperActive: state.slipperActive,
      slipperPos: state.slipperPos,
      slipperIntensity,
      slipperLightOffset,
      princeArchKey,
      carriagePos: state.carriagePos,
      gateChaseIntensity: inChaseEnding ? 32 : 0,
    });

    if (seatedTestOverride) return state;

    // 4a. Panel 4 inside castle_passage.glb: Prince runs full stride & turns right onto the carpet
    if (inPassage) {
      cinderella.visible = false;
      if (prince && princeEntry) {
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p4Start; // 0..p4Dur
        const runPeriod = Math.max(0.1, princeRunCycleDur - 0.10);
        // Start mid-stride so Prince is already running full speed on frame 0 and aligns into turn
        const startPhase = 0.36;
        const animAtDist = (dist) => startPhase + (dist / princeStrideLength) * runPeriod;
        let lx = p4StartX;
        let lz = p4StartZ;
        let pYaw = Math.PI; // running north (-Z) in West Leg

        if (local < p4TurnStart) {
          const dist = local * p4Speed;
          lx = p4StartX;
          lz = p4StartZ - dist;
          pYaw = Math.PI;
          setMixerSmoothLoop(princeEntry, 'standard_run', animAtDist(dist), 0.10);
        } else if (local < p4RunStart) {
          const tTurn = local - p4TurnStart;
          const u = Math.min(1, tTurn / p4TurnDur);
          p4TurnCurve.getPoint(u, pTmp);
          lx = pTmp.x;
          lz = pTmp.z;
          // running_right_turn pelvis turns +1.1° -> -34.6° inside the clip:
          // lerp root yaw so world facing rotates smoothly 180° (-Z) -> 90° (+X)
          pYaw = THREE.MathUtils.lerp(
            THREE.MathUtils.degToRad(180 - 1.1),
            THREE.MathUtils.degToRad(90 + 34.6),
            smoothstep(0, 1, u)
          );
          const blendIn = 0.18;
          const blendOut = 0.16;
          if (tTurn < blendIn) {
            const dNow = p4Leg1Len + u * p4TurnLen;
            setMixerBlend(
              princeEntry,
              'standard_run',
              animAtDist(dNow),
              'running_right_turn',
              tTurn,
              tTurn / blendIn,
              { loopA: true, loopB: false }
            );
          } else if (tTurn > p4TurnDur - blendOut) {
            const outU = (tTurn - (p4TurnDur - blendOut)) / blendOut;
            pYaw = THREE.MathUtils.lerp(pYaw, Math.PI * 0.5, smoothstep(0, 1, outU)); // ease to straight ahead
            const dNow = p4Leg1Len + u * p4TurnLen;
            setMixerBlend(
              princeEntry,
              'running_right_turn',
              tTurn,
              'standard_run',
              animAtDist(dNow),
              outU,
              { loopA: false, loopB: true }
            );
          } else {
            setMixerClipTime(princeEntry, 'running_right_turn', tTurn, { loop: false });
          }
        } else {
          const tRun = local - p4RunStart;
          const u = Math.min(1, tRun / p4RunDur);
          lx = THREE.MathUtils.lerp(p4TurnExitX, p4EndX, u);
          lz = PASSAGE_BOUNDS.carpetCenterZ; // dead-center on red carpet (Z = -0.85)
          pYaw = Math.PI * 0.5;
          const dist = p4Leg1Len + p4TurnLen + (lx - p4TurnExitX);
          setMixerSmoothLoop(princeEntry, 'standard_run', animAtDist(dist), 0.10);
        }

        const safe = resolvePassageXZ(lx, lz, 0.45);
        lx = safe.x;
        lz = safe.z;
        prince.rotation.y = pYaw;
        prince.position.set(PASSAGE_OFFSET.x + lx, PASSAGE_OFFSET.y, PASSAGE_OFFSET.z + lz);
        groundByToes(prince, princeToeL, princeToeR, PASSAGE_OFFSET.y, princeRestToeOffset, { preventFloat: false });
        state.princeLocalPos.set(lx, prince.position.y - PASSAGE_OFFSET.y, lz);
        state.princePos.copy(prince.position);
        state.princeYaw = pYaw;
        passage?.updateAtTime(t, state.princeLocalPos);
      }
      return state;
    }

    // 4. Cinderella (Panels 1–3 untouched; Panels 5–6 zero-snap chain!)
    let cx = 0;
    let cz = -110.0;
    let yaw = 0;
    let slipFactor = 0;

    if (t < path.p2RunStart) {
      cinderella.visible = false;
      cx = 0;
      cz = -110.0;
      yaw = 0;
      setMixerClipTime(cindEntry, 'slow_run', 0.25, { loop: true });
      groundCinderella(cx, cz, 18);
    } else if (t <= path.p2RunEnd) {
      // Panel 2: calm, graceful curved run across forecourt to center of big Arch
      cinderella.visible = true;
      const u = Math.max(0, Math.min(1, (t - path.p2RunStart) / p2Duration));
      path.panel2Curve.getPointAt(u, pTmp);
      path.panel2Curve.getTangentAt(u, tanTmp);
      cx = pTmp.x;
      cz = pTmp.z;
      yaw = Math.atan2(tanTmp.x, tanTmp.z);

      const distCovered = u * path.panel2Length;
      const gyEst = colliders.sampleGroundY(cx, cz, 18);
      const safe = resolveActorXZ(cx, cz, gyEst, 0.38, colliders);
      cx = safe.x;
      cz = safe.z;

      cinderella.rotation.y = yaw;
      // Start mid-stride (0.25s offset) so she is clearly running from frame 0, locked to distance traveled
      const animTime = 0.25 + (distCovered / strideInfo.strideLength) * Math.max(0.1, strideInfo.duration - 0.08);
      setMixerSmoothLoop(cindEntry, 'slow_run', animTime, 0.08);
      groundCinderella(cx, cz, gyEst + 4);
    } else if (t <= path.p3RunEnd) {
      // Panel 3a: straight run down Stairs_Flight4 -> Landing_3 -> Stairs_Flight3
      cinderella.visible = true;
      const u = (t - path.p3Start) / p3Duration;
      cx = 0;
      cz = path.p3RunStartZ + u * path.p3RunLength;
      yaw = 0;

      const distCovered = path.panel2Length + u * path.p3RunLength;
      const gyEst = colliders.sampleGroundY(cx, cz, 16);
      cinderella.rotation.y = yaw;
      const animTime = 0.25 + (distCovered / strideInfo.strideLength) * Math.max(0.1, strideInfo.duration - 0.08);
      setMixerSmoothLoop(cindEntry, 'slow_run', animTime, 0.08);
      groundCinderella(cx, cz, gyEst + 4);
    } else if (t <= path.slipEnd) {
      // Panel 3b: stumbles ON Stairs_Flight3, slipper slips off behind her heel, she pushes onward
      cinderella.visible = true;
      const localSlip = t - path.slipStart;
      const u = localSlip / (path.slipEnd - path.slipStart);
      cx = 0;
      cz = path.p3RunEndZ + smoothstep(0, 1, u) * 3.4; // crosses -51.6 -> -48.2 (past the slipper!)
      yaw = 0;
      slipFactor = Math.sin(Math.min(1, Math.max(0, (u - 0.08) / 0.72)) * Math.PI);

      const gyEst = colliders.sampleGroundY(cx, cz, 14);
      cinderella.rotation.y = yaw;
      setMixerClipTime(cindEntry, 'edge_slip', localSlip, { loop: false });
      groundCinderella(cx, cz, gyEst + 4);
    } else if (t < p5Start) {
      // Panel 3c (+ Panel 4 placeholder hold): sprints ahead off-frame down Landing_2 / Stairs_Flight2
      cinderella.visible = true;
      const localRec = t - path.slipEnd;
      const recSpeed = 3.1;
      cx = 0;
      cz = path.p3RunEndZ + 3.4 + localRec * recSpeed;
      yaw = 0;

      const distCovered = path.panel2Length + path.p3RunLength + 3.4 + localRec * recSpeed;
      const gyEst = colliders.sampleGroundY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      const animTime = (distCovered / strideInfo.strideLength) * Math.max(0.1, strideInfo.duration - 0.08);
      setMixerSmoothLoop(cindEntry, 'slow_run', animTime, 0.08);
      groundCinderella(cx, cz, gyEst + 4);
    } else if (t < p5GlanceStart) {
      // Panel 5 Beat 5a–5b (35.2–39.8s): decelerating slightly on Landing_2 while slipper settles
      cinderella.visible = true;
      const u = Math.min(1, (t - p5Start) / Math.max(0.1, p5GlanceStart - p5Start));
      cx = 0;
      cz = THREE.MathUtils.lerp(CIND_GLANCE_START_Z, CIND_LANDING_Z - 0.15, smoothstep(0, 1, u));
      yaw = 0;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerClipTime(cindEntry, 'running_to_turn', THREE.MathUtils.lerp(0.08, p5GlanceTrim, u), { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p5GlanceEnd) {
      // Panel 5 Beat 5c (39.8–41.8s): carries momentum forward while whipping head back (running_to_turn)
      cinderella.visible = true;
      const u = (t - p5GlanceStart) / p5GlanceDur;
      const clipT = THREE.MathUtils.lerp(p5GlanceTrim, runToTurnEndT, u);
      cx = 0;
      cz = THREE.MathUtils.lerp(CIND_LANDING_Z - 0.15, CIND_LANDING_Z, smoothstep(0, 0.75, u));
      yaw = 0;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerClipTime(cindEntry, 'running_to_turn', clipT, { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p5PovStart) {
      // Panel 5 Beat 5c cont. (41.8–43.2s): starts turning/stepping back toward the slipper
      cinderella.visible = true;
      const local = t - p5GlanceEnd;
      const u = Math.min(1, local / Math.max(0.1, p5PovStart - p5GlanceEnd));
      cx = 0;
      cz = THREE.MathUtils.lerp(CIND_LANDING_Z, CIND_STEPBACK_Z, smoothstep(0, 1, u));
      const gy = colliders.sampleStairY(cx, cz, 12);
      const blendDur = 0.25;
      if (local < blendDur) {
        cinderella.rotation.y = THREE.MathUtils.lerp(0, EDGE_SLIP_ROOT_YAW, local / blendDur);
        cinderella.position.set(cx, gy, cz);
        setMixerBlend(cindEntry, 'running_to_turn', runToTurnEndT, 'edge_slip', p6EdgeSlipTrimStart * (local / blendDur), local / blendDur);
      } else {
        cinderella.rotation.y = EDGE_SLIP_ROOT_YAW;
        cinderella.position.set(cx, gy, cz);
        const holdSlipT = THREE.MathUtils.lerp(0, p6EdgeSlipTrimStart, (local - blendDur) / Math.max(0.1, (p5PovStart - p5GlanceEnd) - blendDur));
        setMixerClipTime(cindEntry, 'edge_slip', holdSlipT, { loop: false });
      }
      yaw = cinderella.rotation.y;
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p6PrinceOtsEnd) {
      // Panel 5 Beat 5d & Panel 6 Beat 1 (43.2–48.5s): holds at CIND_STEPBACK_Z facing Prince/slipper far below
      cinderella.visible = true;
      cx = 0;
      cz = CIND_STEPBACK_Z;
      yaw = EDGE_SLIP_ROOT_YAW;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerClipTime(cindEntry, 'edge_slip', p6EdgeSlipTrimStart, { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p6TurnStart) {
      // Panel 6 Beat 2 (48.5–50.0s): CUT to front view — reaches toward slipper, sees Prince, almost slips!
      cinderella.visible = true;
      const local = t - p6PrinceOtsEnd;
      const u = Math.min(1, local / p6EdgeSlipDur);
      const clipT = p6EdgeSlipTrimStart + local;
      cx = 0;
      cz = THREE.MathUtils.lerp(CIND_STEPBACK_Z, CIND_REACH_END_Z, smoothstep(0.0, 0.55, u));
      yaw = EDGE_SLIP_ROOT_YAW;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerClipTime(cindEntry, 'edge_slip', clipT, { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p6RunStart) {
      // Panel 6 Beat 3a (50.0–50.733s): walking_turn_180 seamlessly blended from edge_slip (no snap!)
      cinderella.visible = true;
      const local = t - p6TurnStart;
      const u = Math.min(1, local / p6TurnDur);
      cx = 0;
      cz = CIND_REACH_END_Z;
      yaw = THREE.MathUtils.lerp(W180_START_ROOT_YAW, W180_END_ROOT_YAW, smoothstep(0, 1, u));
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      if (local < 0.14) {
        setMixerBlend(cindEntry, 'edge_slip', edgeSlipEndT, 'walking_turn_180', local, local / 0.14);
      } else {
        setMixerClipTime(cindEntry, 'walking_turn_180', local, { loop: false });
      }
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p7Start) {
      // Panel 6 Beat 3b (50.733–54.0s): runs down stairs at matched stride speed (leaves slipper behind!)
      applyCabinState(false, 0);
      cinderella.visible = true;
      const local = t - p6RunStart;
      const runSpeed = strideInfo.strideSpeed; // matched to measured slow_run stride (no sliding!)
      cx = 0;
      cz = CIND_REACH_END_Z + local * runSpeed;
      yaw = 0;
      const gy = colliders.sampleStairY(cx, cz, 12);
      const runPeriod = Math.max(0.1, strideInfo.duration - 0.08);
      const animTime = ((local * runSpeed) / strideInfo.strideLength) * runPeriod;
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerSmoothLoop(cindEntry, 'slow_run', animTime, 0.08);
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset, { preventFloat: false });
    } else if (t < p7AtDoorT) {
      // Panel 7a–b (54.0 -> ~58.28s): runs straight off the bottom of the stairs right up to the
      // open STAIRS-FACING door (Door_Left_* on -Z side!) with zero detour around the carriage!
      applyCabinState(false, 0);
      cinderella.visible = true;
      const local = t - p6RunStart;
      const dist = local * p7CindSpeed;
      cx = 0;
      cz = CIND_REACH_END_Z + dist;
      yaw = 0;
      const gy = colliders.sampleGroundY(cx, cz, 12);
      const runPeriod = Math.max(0.1, strideInfo.duration - 0.08);
      const animTime = (dist / strideInfo.strideLength) * runPeriod;
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerSmoothLoop(cindEntry, 'slow_run', animTime, 0.08);
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset, { preventFloat: false });
    } else {
      // Panel 7c & Panel 8: smoothly lowers upright onto the exact seat center inside the oval window
      // (aligns pelvis XZ from start through end so there is zero back->front jump or head-bow clipping!)
      applyCabinState(true, 1.0);
      cinderella.visible = true;
      const sitStart = p7Start + 5.1; // same moment the camera cuts to the window
      const local = Math.max(0, t - sitStart);
      const u = smoothstep(0, 1, local / 1.15); // 1.15 s smooth sit-down

      carriageRoot?.updateMatrixWorld(true);
      yaw = carriageRoot ? carriageRoot.rotation.y : -Math.PI * 0.5;
      cinderella.rotation.y = yaw;

      // Exact XZ compensation from holding_idle pelvis -> sitting pelvis, fading cleanly to 0 at u=1
      const dxLocal = (sitRefPelvisLocal.x - sitSamplePelvisLocal.x) * (1 - u);
      const dzLocal = (sitRefPelvisLocal.z - sitSamplePelvisLocal.z) * (1 - u);
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const compWorldX = dxLocal * cosY + dzLocal * sinY;
      const compWorldZ = -dxLocal * sinY + dzLocal * cosY;

      const seatWorld = carriageRoot
        ? carriageRoot.localToWorld(new THREE.Vector3(0.06, 0.274, 0.0))
        : new THREE.Vector3(0.0, 1.04, -21.47);
      cx = seatWorld.x + compWorldX;
      cz = seatWorld.z + compWorldZ;
      cinderella.position.set(cx, seatWorld.y + 0.14 * (1 - u), cz);

      if (u < 1) {
        setMixerBlend(cindEntry, 'holding_idle', local * 0.4, 'sitting', 0.25 + local, u, { loopA: true, loopB: true });
      } else {
        setMixerClipTime(cindEntry, 'sitting', 0.25 + local, { loop: true });
      }
    }

    // Ensure cabinClip stays OFF during Panels 1–6
    if (t < p7AtDoorT) {
      applyCabinState(false, 0);
    }

    state.cindPos.copy(cinderella.position);
    state.cindYaw = yaw;
    state.slipFactor = slipFactor;

    // 5. Prince Charming (Panels 5–6; hidden earlier)
    if (prince && princeEntry) {
      const pRunPeriod = Math.max(0.1, princeRunCycleDur - 0.10);
      if (t < p5PovStart) {
        prince.visible = false;
        state.princeVisible = false;
      } else if (t < p6Start) {
        // Panel 5 Beat 5d (41.8–46.0s): Prince is ALREADY visible arriving inside the arch on the cut
        // (matching panels5-6.mp4 00:06.0–00:07.0), decelerating cleanly to stop right at the flat
        // edge before the first stair flight (bodyZ = -70.25, compensating hips offset!).
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p5PovStart;
        const runBurstDur = 0.85;
        const stopBlendDur = 0.25;
        const startBodyZ = -72.0; // right inside the visible archway mouth
        const brakeBodyZ = -70.85;
        const endBodyZ = p6PrinceStopBodyZ; // -70.25 (just behind Stairs_Flight4 lip -70.00!)
        let pz;
        if (local < runBurstDur) {
          const uRun = local / runBurstDur;
          const bodyZ = THREE.MathUtils.lerp(startBodyZ, brakeBodyZ, 1 - Math.pow(1 - uRun, 1.4));
          pz = bodyZ - princeRunHipsZ;
          const dist = bodyZ - startBodyZ;
          const pAnimT = 0.30 + (dist / princeStrideLength) * pRunPeriod;
          setMixerSmoothLoop(princeEntry, 'standard_run', pAnimT, 0.10);
        } else {
          const stopLocal = local - runBurstDur;
          const stopDur = 1.35;
          const uStop = Math.min(1, stopLocal / stopDur);
          const bodyZ = THREE.MathUtils.lerp(brakeBodyZ, endBodyZ, 1 - Math.pow(1 - uStop, 2));
          const clipT = Math.min(1.55, stopLocal);
          if (stopLocal < stopBlendDur) {
            const alpha = stopLocal / stopBlendDur;
            pz = bodyZ - THREE.MathUtils.lerp(princeRunHipsZ, princeStopHipsZ, smoothstep(0, 1, alpha));
            const prevDist = brakeBodyZ - startBodyZ;
            const pAnimT = 0.30 + (prevDist / princeStrideLength) * pRunPeriod;
            setMixerBlend(
              princeEntry,
              'standard_run',
              pAnimT,
              'walk_to_stop',
              clipT,
              alpha,
              { loopA: true, loopB: false }
            );
          } else {
            pz = bodyZ - princeStopHipsZ;
            setMixerClipTime(princeEntry, 'walk_to_stop', clipT, { loop: false });
          }
        }
        const py = colliders.sampleGroundY(0, p6PrinceStopBodyZ, 16);
        prince.rotation.y = 0;
        prince.position.set(0, py, pz);
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset, { preventFloat: false });
        state.princePos.set(0, py, Math.min(p6PrinceStopBodyZ, pz + princeStopHipsZ));
        state.princeYaw = 0;
      } else if (t < p6PrinceFollowStart) {
        // Panel 6 Beats 1 & 2 (46.0–50.3s): stands right at flat edge before Stairs_Flight4 (-70.25)
        prince.visible = true;
        state.princeVisible = true;
        const bodyZ = p6PrinceStopBodyZ;
        const pz = bodyZ - princeStopHipsZ;
        const py = colliders.sampleGroundY(0, bodyZ, 16);
        prince.rotation.y = 0;
        prince.position.set(0, py, pz);
        setMixerClipTime(princeEntry, 'walk_to_stop', 1.55, { loop: false });
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset);
        state.princePos.set(0, py, bodyZ);
        state.princeYaw = 0;
      } else if (t < p7Start) {
        // Panel 6 Beat 4 (50.3–51.5s): follows ~1.2 s before P7 cut!
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p6PrinceFollowStart;
        const dist = local * p6PrinceRunSpeed;
        const bodyZ = p6PrinceStopBodyZ + dist;
        const py = colliders.sampleStairY(0, bodyZ, 16);
        const pAnimT = (dist / princeStrideLength) * pRunPeriod;
        const blendIn = 0.18;
        const alpha = Math.min(1, local / blendIn);
        const pz = bodyZ - THREE.MathUtils.lerp(princeStopHipsZ, princeRunHipsZ, smoothstep(0, 1, alpha));
        prince.rotation.y = 0;
        prince.position.set(0, py, pz);
        if (local < blendIn) {
          setMixerBlend(princeEntry, 'walk_to_stop', 1.55, 'standard_run', pAnimT, alpha, { loopB: true });
        } else {
          setMixerSmoothLoop(princeEntry, 'standard_run', pAnimT, 0.10);
        }
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset, { preventFloat: false });
        state.princePos.set(0, py, bodyZ);
        state.princeYaw = 0;
      } else if (t < p9Start) {
        // Panel 7–8 (51.5–71.5s): chases down the stairs and stops cleanly BEHIND the slipper (-49.25)!
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p7Start;
        const runDur = p7PrinceStopT - p7Start; // 5.7s
        const slowStopEnd = p7PrinceStopT + 1.2; // 58.4s
        let bodyZ;
        let py;
        if (t < p7PrinceStopT) {
          const runDist = local * p6PrinceRunSpeed;
          bodyZ = p7PrinceEndAt54 + runDist;
          const totalDist = (p7Start - p6PrinceFollowStart) * p6PrinceRunSpeed + runDist;
          py = colliders.sampleStairY(0, bodyZ, 16);
          prince.rotation.y = 0;
          prince.position.set(0, py, bodyZ - princeRunHipsZ);
          setMixerSmoothLoop(princeEntry, 'standard_run', (totalDist / princeStrideLength) * pRunPeriod, 0.10);
        } else {
          const stopLocal = t - p7PrinceStopT;
          const uStop = Math.min(1, stopLocal / (slowStopEnd - p7PrinceStopT));
          bodyZ = THREE.MathUtils.lerp(
            p7PrinceEndAt54 + runDur * p6PrinceRunSpeed,
            p7PrinceStopBodyZ,
            1 - Math.pow(1 - uStop, 2)
          );
          py = colliders.sampleStairY(0, bodyZ, 16);
          const totalDist = (p7Start - p6PrinceFollowStart) * p6PrinceRunSpeed + runDur * p6PrinceRunSpeed;
          const blendIn = 0.20;
          const alpha = Math.min(1, stopLocal / blendIn);
          const pz = bodyZ - THREE.MathUtils.lerp(princeRunHipsZ, princeStopHipsZ, smoothstep(0, 1, alpha));
          prince.rotation.y = 0;
          prince.position.set(0, py, pz);
          if (stopLocal < blendIn) {
            setMixerBlend(
              princeEntry,
              'standard_run',
              (totalDist / princeStrideLength) * pRunPeriod,
              'walk_to_stop',
              stopLocal,
              alpha,
              { loopA: true, loopB: false }
            );
          } else {
            setMixerClipTime(princeEntry, 'walk_to_stop', Math.min(1.6, stopLocal), { loop: false });
          }
        }
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset, { preventFloat: false });
        state.princePos.set(0, py, bodyZ);
        state.princeYaw = 0;
      } else if (t < p9OrbitEnd) {
        // Panel 9a (71.5–75.5s): ZERO teleport from Panel 8!
        // First ~3/4 (71.5–74.38s): stays at -49.55 (1.45 m behind slipper — completely outside camera frame!).
        // Final ~1/4 (74.38–75.5s): plays live `walk_to_stop` stepping forward one foot at a time
        // (`-49.55 -> -48.85`, 0.70 m) so his boots enter the frame one by one right before P9b picks it up!
        prince.visible = true;
        state.princeVisible = true;
        const stepStart = p9Start + p9OrbitDur * 0.72; // 74.38s
        const stepRaw = t < stepStart
          ? 0
          : Math.max(0, Math.min(1, (t - stepStart) / Math.max(0.1, p9OrbitEnd - stepStart)));
        const stepU = smoothstep(0, 1, stepRaw);
        const bodyZ = THREE.MathUtils.lerp(p7PrinceStopBodyZ, -48.85, stepU);
        const py = colliders.sampleStairY(0, bodyZ, 16);
        // Play walk_to_stop live during the final step so feet visibly step in one by one!
        // (stripHipsXZ keeps hips XZ constant, so princeStopHipsZ stays exact with zero per-frame allocation)
        const walkClipT = stepRaw <= 0 ? 1.6 : THREE.MathUtils.lerp(0.35, 1.6, stepRaw);
        prince.rotation.y = 0;
        prince.position.set(0, py, bodyZ - princeStopHipsZ);
        setMixerClipTime(princeEntry, 'walk_to_stop', walkClipT, { loop: false });
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset);
        state.princePos.set(0, py, bodyZ);
        state.princeYaw = 0;
      } else if (t < p10Start) {
        // Panel 9b (75.5–77.2s, 1.7s): unhurried `picking_up` reach from Prince's exact end position
        // behind the slipper (bodyZ = -48.85), easing gently into hand contact before cutting to P10!
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p9OrbitEnd;
        const dur = Math.max(0.1, p10Start - p9OrbitEnd);
        const uRaw = Math.min(1, local / dur);
        // Gentle ease-in-out so Prince bends down at natural weight rather than snapping fast
        const u = smoothstep(0, 1, uRaw * 0.85 + Math.pow(uRaw, 0.85) * 0.15);
        const bodyZ = THREE.MathUtils.lerp(-48.85, -48.72, smoothstep(0, 0.75, uRaw));
        const px = 0.06;
        const py = colliders.sampleStairY(px, bodyZ, 16);
        const blendIn = 0.30;
        const alpha = Math.min(1, local / blendIn);
        const pz = bodyZ - THREE.MathUtils.lerp(princeStopHipsZ, princePickStartHipsZ, smoothstep(0, 1, alpha));
        prince.rotation.y = 0;
        prince.position.set(px, py, pz);
        // Play picking_up up to exact hand-touches-slipper moment (no empty-handed follow-through!)
        const pickEndT = Math.max(0.9, Math.min(1.45, princePickTouchT));
        const pickTime = THREE.MathUtils.lerp(0.35, pickEndT, u);
        if (local < blendIn) {
          setMixerBlend(princeEntry, 'walk_to_stop', 1.6, 'picking_up', pickTime, alpha, { loopA: false, loopB: false });
        } else {
          setMixerClipTime(princeEntry, 'picking_up', pickTime, { loop: false });
        }
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset, { preventFloat: false });
        state.princePos.set(px, py, bodyZ);
        state.princeYaw = 0;
      } else {
        // Panel 10+ (77.2s+): Smooth reveal! Starts rising from a slight kneel/crouch (blending
        // `kneel` -> `goalkeeper_idle` over 1.45s while keeping the slipper cradled between both
        // hands), settling upright into gentle breathing motion for the close-up & portrait tilt!
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p10Start;
        const riseU = smoothstep(0, 1, Math.min(1, local / p10RiseDur));
        // Start at partial kneel-crouch blend (0.42 -> 1.0) so legs/torso visibly rise while hands
        // stay cleanly close together holding the glass slipper from the very first frame!
        const kneelBlend = princeKneelClip ? THREE.MathUtils.lerp(0.42, 1.0, riseU) : 1.0;
        const px = 0.0;
        const bodyZ = -48.55;
        const pz = bodyZ - THREE.MathUtils.lerp(princeKneelHipsZ, princeIdleHipsZ, kneelBlend);
        const py = colliders.sampleStairY(px, bodyZ, 16);
        prince.rotation.y = 0;
        prince.position.set(px, py, pz);

        const idleTime = 0.4 + local * 0.65;
        if (princeKneelClip && riseU < 1) {
          setMixerBlend(princeEntry, 'kneel', princeKneelPoseT, 'goalkeeper_idle', idleTime, kneelBlend, {
            loopA: false,
            loopB: true,
          });
        } else {
          setMixerClipTime(princeEntry, 'goalkeeper_idle', idleTime, { loop: true });
        }
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset);
        prince.updateMatrixWorld(true);

        if (princeHandL && princeHandR) {
          princeHandL.getWorldPosition(handLTmp);
          princeHandR.getWorldPosition(handRTmp);
          state.princeHoldSlipperPos.copy(handLTmp).add(handRTmp).multiplyScalar(0.5);
          state.princeHoldSlipperPos.x += 0.01;
          state.princeHoldSlipperPos.y += 0.045;
          state.princeHoldSlipperPos.z += 0.055;
        } else {
          state.princeHoldSlipperPos.set(px, py + 1.18, bodyZ + 0.38);
        }

        if (princeHeadBone) {
          princeHeadBone.getWorldPosition(state.princeHeadPos);
          state.princeHeadPos.y += 0.08;
        } else {
          state.princeHeadPos.set(px, py + 1.62, bodyZ);
        }

        slipperFall.object.position.copy(state.princeHoldSlipperPos);
        slipperFall.object.quaternion.copy(heldQuatFinal);
        slipperFall.object.updateMatrixWorld(true);

        state.slipperPos.copy(state.princeHoldSlipperPos);
        state.princePos.set(px, py, bodyZ);
        state.princeYaw = 0;

        // Refresh sparkle light immediately onto held slipper world position for this frame!
        lighting?.updateAtTime(t, {
          doorOpen,
          clockPulse,
          slipperActive: true,
          slipperPos: state.slipperPos,
          slipperIntensity,
          slipperLightOffset,
          princeArchKey: 18,
          carriagePos: state.carriagePos,
          gateChaseIntensity: inChaseEnding ? 32 : 0,
        });
      }
    }

    return state;
  }

  return {
    update,
    setSeatedTestOverride,
    path,
    strideInfo,
    timings: {
      p4Start,
      p4TurnStart,
      p4RunStart,
      p4End,
      p5Start,
      p5SlipperSettleDur,
      p5ZoomInStart,
      p5ZoomInEnd,
      p5HoldEnd,
      p5PullbackEnd,
      p5GlanceStart,
      p5GlanceEnd,
      p5PovStart,
      p5End,
      p6Start,
      p6PrinceOtsEnd,
      p6TurnStart,
      p6RunStart,
      p6PrinceFollowStart,
      p6FrontEnd,
      p6End,
    },
    timingReport: {
      panel2LengthMeters: +path.panel2Length.toFixed(2),
      panel2RunWindowSec: +p2Duration.toFixed(2),
      panel2WorldSpeedMps: +p2WorldSpeed.toFixed(2),
      panel2AnimTimeScale: +p2TimeScale.toFixed(2),
      panel3RunLengthMeters: +path.p3RunLength.toFixed(2),
      panel3WorldSpeedMps: +p3WorldSpeed.toFixed(2),
      panel3AnimTimeScale: +p3TimeScale.toFixed(2),
      naturalStrideSpeedMps: +strideInfo.strideSpeed.toFixed(2),
      measuredRawMps: strideInfo.measuredRaw,
      strideLengthMeters: +strideInfo.strideLength.toFixed(2),
      note:
        p2TimeScale > 1.35
          ? `Panel 2 speed: ${p2WorldSpeed.toFixed(2)} m/s (${p2TimeScale.toFixed(2)}× measured slow_run).`
          : `Panel 2 timing fits slow_run comfortably (${p2WorldSpeed.toFixed(2)} m/s, ${p2TimeScale.toFixed(2)}×).`,
    },
    state,
  };
}