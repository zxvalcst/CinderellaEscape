import * as THREE from 'three';
import { resolveActorXZ } from '../camera/colliders.js';

function smoothstep(e0, e1, x) {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Measures the natural forward ground-contact stride speed (m/s) of a running
 * clip on a rigged character by sampling foot/toe bone backward travel while
 * near the ground. Restores the character's rest pose afterward.
 */
export function measureClipStrideSpeed(root, clip, { samples = 64 } = {}) {
  if (!clip) return { strideSpeed: 2.2, strideLength: 1.6, duration: 0.73 };

  const footL = root.getObjectByName('ball_l') ?? root.getObjectByName('foot_l');
  const footR = root.getObjectByName('ball_r') ?? root.getObjectByName('foot_r');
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
  // Plausible calm jog speed at 1.65 m scale (avoids tiny-delta distortion)
  const strideSpeed = Math.max(1.85, Math.min(4.8, rawSpeed));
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

  const p2RunStart = 7.4;  // door cracks open at 7.0s
  const p2RunEnd = 20.0;   // 12.6 s window -> ~3.17 m/s (matches stairs running pace!)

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

export function createTimelineDirector({
  cinderella,
  cinderellaClips,
  horseA,
  horseAClips,
  horseB,
  horseBClips,
  soldier,
  soldierClips,
  carriageRoot,
  doors,
  slipperFall,
  colliders,
  lighting,
}) {
  const cindEntry = makeMixerEntry(cinderella, cinderellaClips, ['slow_run']);
  const horseAEntry = makeMixerEntry(horseA, horseAClips);
  const horseBEntry = makeMixerEntry(horseB, horseBClips);
  const soldierEntry = makeMixerEntry(soldier, soldierClips);

  const path = buildCinderellaPath();
  const slowRunClip = cindEntry.clipsByName.get('slow_run');
  const strideInfo = measureClipStrideSpeed(cinderella, slowRunClip);

  const p2Duration = path.p2RunEnd - path.p2RunStart;
  const p2WorldSpeed = path.panel2Length / p2Duration;
  const p2TimeScale = p2WorldSpeed / strideInfo.strideSpeed;

  const p3Duration = path.p3RunEnd - path.p3Start;
  const p3WorldSpeed = path.p3RunLength / p3Duration;
  const p3TimeScale = p3WorldSpeed / strideInfo.strideSpeed;

  // Slipper slips off her LEFT heel ON Stairs_Flight3 BEHIND her (z ≈ -53.2)
  // and tumbles gently across 2–3 stair treads behind her while she runs forward (+Z)!
  const slipFrom = new THREE.Vector3(-0.18, colliders.sampleStairY(-0.18, -53.4, 14) + 0.36, -53.4);
  const slipTo = new THREE.Vector3(0.14, colliders.sampleStairY(0.14, -51.4, 14), -51.4);
  slipperFall.configure(slipFrom, slipTo, {
    duration: path.slipperDuration,
    restEuler: new THREE.Euler(0, 0.72, 0),
    spins: 3,
  });

  function groundCinderella(x, z, fromY = 20) {
    const gy = colliders.sampleGroundY(x, z, fromY);
    cinderella.position.set(x, gy, z);
    cinderella.updateMatrixWorld(true);
  }

  const state = {
    cindPos: new THREE.Vector3(0, 10.13, -110.0),
    cindYaw: 0,
    doorOpen: 0,
    clockPulse: 0,
    slipFactor: 0,
    slipperPos: slipFrom.clone(),
    slipperActive: false,
    slipperLocalTime: 0,
  };

  const pTmp = new THREE.Vector3();
  const tanTmp = new THREE.Vector3();

  let seatedTestOverride = false;
  function setSeatedTestOverride(v) {
    seatedTestOverride = Boolean(v);
  }

  function update(ctx) {
    const t = ctx.time;

    // 1. Ambient horses & soldier (pure timeline time)
    setMixerClipTime(horseAEntry, 'Idle', t, { loop: true });
    setMixerClipTime(horseBEntry, 'Idle', t + 1.15, { loop: true });
    setMixerClipTime(soldierEntry, 'Idle', t + 0.4, { loop: true });

    if (carriageRoot) {
      carriageRoot.position.y = colliders.sampleGroundY(carriageRoot.position.x, carriageRoot.position.z);
    }

    // 2. Doors & clock strike pulse
    const clockPulse = t < 7 ? Math.pow(Math.max(0, Math.sin(t * Math.PI * 0.85)), 4) : 0;
    const doorOpen = t < 7.0 ? 0 : smoothstep(7.0, 9.0, t);
    doors.setCastleDoorsOpen(doorOpen);
    doors.setIronGateOpen(1);

    state.doorOpen = doorOpen;
    state.clockPulse = clockPulse;

    // 3. Slipper state (evaluated before lighting so sparkle light tracks it accurately)
    if (t >= path.slipperDetachT) {
      const localSlipperT = t - path.slipperDetachT;
      slipperFall.setVisible(true);
      slipperFall.setTime(localSlipperT);
      state.slipperActive = true;
      state.slipperLocalTime = localSlipperT;
      state.slipperPos.copy(slipperFall.object.position);
    } else {
      slipperFall.setVisible(false);
      state.slipperActive = false;
      state.slipperLocalTime = 0;
      state.slipperPos.copy(slipFrom);
    }

    lighting?.updateAtTime(t, {
      doorOpen,
      clockPulse,
      slipperActive: state.slipperActive,
      slipperPos: state.slipperPos,
    });

    if (seatedTestOverride) return state;

    // 4. Cinderella (Panels 1–3)
    let cx = 0;
    let cz = -110.0;
    let yaw = 0;
    let slipFactor = 0;

    if (t < path.p2RunStart) {
      cinderella.visible = t >= 7.0;
      cx = 0;
      cz = -110.0;
      yaw = 0;
      setMixerClipTime(cindEntry, 'holding_idle', t, { loop: true });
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
      // Smooth crossfaded loop locked to distance traveled (zero foot sliding + zero hitch)
      const animTime = (distCovered / strideInfo.strideLength) * Math.max(0.1, strideInfo.duration - 0.08);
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
      const animTime = (distCovered / strideInfo.strideLength) * Math.max(0.1, strideInfo.duration - 0.08);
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
    } else {
      // Panel 3c: sprints ahead off-frame down Landing_2 / Stairs_Flight2 while close-up watches slipper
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
    }

    state.cindPos.copy(cinderella.position);
    state.cindYaw = yaw;
    state.slipFactor = slipFactor;

    return state;
  }

  return {
    update,
    setSeatedTestOverride,
    path,
    strideInfo,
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
