import * as THREE from 'three';
import { resolveActorXZ } from '../camera/colliders.js';
import { PASSAGE_OFFSET, resolvePassageXZ } from '../lighting/passageScene.js';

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
  soldier,
  soldierClips,
  carriageRoot,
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
  const soldierEntry = makeMixerEntry(soldier, soldierClips);

  const cindToeL = cinderella.getObjectByName('ball_l');
  const cindToeR = cinderella.getObjectByName('ball_r');
  const cindRestToeOffset = 1.48 * cinderella.scale.y; // ~0.016 m

  const princeToeL = prince?.getObjectByName('mixamorigLeftToeBase') ?? null;
  const princeToeR = prince?.getObjectByName('mixamorigRightToeBase') ?? null;
  const princeRestToeOffset = prince ? 1.50 * prince.scale.y : 0.016;

  // Dynamically measure Prince standard_run stride speed & cycle length (works for ANY treadmill clip!)
  const princeRunClip = princeEntry?.clipsByName.get('standard_run') ?? null;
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

  // --- Panel 4 timing constants (castle_passage.glb: 29.2–35.2s, 6.0s) ---
  const p4Start = 29.2;             // Panel 3 hard-cuts mid-air at bounce1 peak (+0.21 m)
  const p4TurnStart = 1.30;         // 0.00 → 1.30s: standard_run north along West Leg
  const p4TurnDur = 0.767;          // 1.30 → 2.067s: running_right_turn around corner onto carpet
  const p4RunStart = p4TurnStart + p4TurnDur; // 2.067 → 6.00s: standard_run east down red carpet
  const p4End = 35.2;

  // Exact quarter-turn curve around the corner onto center of red carpet (Z = -0.85)
  const p4TurnCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0.76, 0, 1.05),
    new THREE.Vector3(0.76, 0, -0.85),
    new THREE.Vector3(3.55, 0, -0.85)
  );

  // --- Panel 5 & 6 timing constants (shifted +1.2s; exact same content!) ---
  const p5Start = p4End;            // 35.2s
  const p5SlipperSettleDur = 1.25;  // 35.2 → 36.45s: picks up mid-air tumble & lands flat on Landing_2
  const p5CloseUpEnd = p5Start + 6.0;    // 41.2s
  const p5GlanceStart = p5CloseUpEnd;    // 41.2s
  const p5GlanceTrim = 0.32;
  const p5GlanceDur = 2.0;
  const p5GlanceEnd = p5GlanceStart + p5GlanceDur; // 43.2s
  const p5PovStart = p5GlanceEnd;        // 43.2s
  const p5PovRunEnd = p5PovStart + 1.4;  // 44.6s
  const p5End = p5PovStart + 2.8;        // 46.0s

  const p6Start = p5End;                 // 46.0s
  const p6EdgeSlipTrimStart = 0.38; // cut dead standing lead-in so she's already lunging/tripping
  const p6EdgeSlipTrimEnd = 1.88;   // cut slow trailing rise so turn follows immediately
  const p6EdgeSlipDur = p6EdgeSlipTrimEnd - p6EdgeSlipTrimStart; // 1.50s
  const p6TurnStart = p6Start + p6EdgeSlipDur; // 47.50s
  const p6TurnDur = 0.733;          // 47.50 → 48.233s: walking_turn_180
  const p6RunStart = p6TurnStart + p6TurnDur;  // 48.233s
  const p6FrontEnd = p6Start + 2.8; // 48.80s: cut to Prince descending + 180° swing to OTS
  const p6End = p6FrontEnd + 5.2;   // 54.0s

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

  //  - Panels 5–6: picks up Panel 3's mid-air bounce (+0.21 m) & lands flat on its side on Landing_2 (z=-49.75..-45.25, y=5.015)
  const p5SlipFrom = new THREE.Vector3(0.05, colliders.sampleStairY(0.05, -50.20, 14) + 0.21, -50.20);
  const p5SlipTo = new THREE.Vector3(0.12, colliders.sampleStairY(0.12, -48.10, 14), -48.10);
  const p5SlipperCfg = {
    from: p5SlipFrom,
    to: p5SlipTo,
    opts: {
      duration: p5SlipperSettleDur,
      startQuat: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI * 0.28, 0.65, 0.45)),
      restEuler: new THREE.Euler(Math.PI * 0.5, 0.55, 0), // narrow Z axis upright => flat on its side!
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
    princeLocalPos: new THREE.Vector3(0.76, 0, 5.2),
    princeYaw: 0,
    princeVisible: false,
    inPassage: false,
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
  const CIND_REACH_END_Z = -46.95; // stretches toward slipper at -48.10 without reaching it!

  const runToTurnClip = cindEntry.clipsByName.get('running_to_turn');
  const runToTurnEndT = Math.max(0, (runToTurnClip?.duration ?? 2.267) - 1e-3);
  const edgeSlipEndT = p6EdgeSlipTrimEnd;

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
    const inPassage = t >= p4Start && t < p4End;
    state.inPassage = inPassage;
    let slipperIntensity = 6.5;
    if (inPassage) {
      slipperFall.setVisible(false);
      state.slipperActive = false;
      state.slipperLocalTime = 0;
      state.p5SlipperSettled = false;
    } else if (t >= p5Start) {
      ensureSlipperConfig('p5');
      const localSlipperT = Math.min(p5SlipperSettleDur, t - p5Start);
      slipperFall.setVisible(true);
      slipperFall.setTime(localSlipperT);
      state.slipperActive = true;
      state.slipperLocalTime = localSlipperT;
      state.p5SlipperSettled = t >= p5Start + p5SlipperSettleDur;
      state.slipperPos.copy(slipperFall.object.position);
      slipperIntensity = t < p5CloseUpEnd ? 9.5 : 5.5;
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

    // Subtle arch key light for Prince when arriving at top of stairs in Panels 5–6
    let princeArchKey = 0;
    if (t >= p5PovStart && t < p6FrontEnd) {
      princeArchKey = 28;
    } else if (t >= p6FrontEnd) {
      princeArchKey = THREE.MathUtils.lerp(28, 6, smoothstep(p6FrontEnd, p6FrontEnd + 2.5, t));
    }

    lighting?.updateAtTime(t, {
      doorOpen,
      clockPulse,
      slipperActive: state.slipperActive,
      slipperPos: state.slipperPos,
      slipperIntensity,
      princeArchKey,
    });

    if (seatedTestOverride) return state;

    // 4a. Panel 4 inside castle_passage.glb (29.2–35.2s): Prince runs & turns right onto the carpet!
    if (inPassage) {
      cinderella.visible = false;
      if (prince && princeEntry) {
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p4Start; // 0..6.0s
        let lx = 0.76;
        let lz = 5.20;
        let pYaw = Math.PI; // running north (-Z) in West Leg

        if (local < p4TurnStart) {
          const u = Math.max(0, local / p4TurnStart);
          lx = 0.76;
          lz = THREE.MathUtils.lerp(5.20, 1.05, u);
          pYaw = Math.PI;
          const dist = 5.20 - lz;
          const pAnimT = (dist / princeStrideLength) * Math.max(0.1, princeRunCycleDur - 0.10);
          setMixerSmoothLoop(princeEntry, 'standard_run', pAnimT, 0.10);
        } else if (local < p4RunStart) {
          const tTurn = local - p4TurnStart;
          const u = Math.min(1, tTurn / p4TurnDur);
          p4TurnCurve.getPoint(u, pTmp);
          lx = pTmp.x;
          lz = pTmp.z;
          // running_right_turn pelvis turns +1.1° -> -34.6° inside the clip:
          // lerp root yaw so world facing rotates smoothly 180° (-Z) -> 90° (+X)!
          pYaw = THREE.MathUtils.lerp(
            THREE.MathUtils.degToRad(180 - 1.1),
            THREE.MathUtils.degToRad(90 + 34.6),
            smoothstep(0, 1, u)
          );
          if (tTurn < 0.12) {
            const dPrev = 4.15 + (tTurn / p4TurnDur) * 1.8;
            setMixerBlend(
              princeEntry,
              'standard_run',
              (dPrev / princeStrideLength) * Math.max(0.1, princeRunCycleDur - 0.10),
              'running_right_turn',
              tTurn,
              tTurn / 0.12,
              { loopA: true, loopB: false }
            );
          } else {
            setMixerClipTime(princeEntry, 'running_right_turn', tTurn, { loop: false });
          }
        } else {
          const tRun = local - p4RunStart;
          const u = Math.min(1, tRun / (6.0 - p4RunStart));
          lx = THREE.MathUtils.lerp(3.55, 19.65, u);
          lz = -0.85; // dead-center on red carpet (Z: -2.63 .. +0.94)
          pYaw = Math.PI * 0.5;
          const dist = 4.15 + 3.4 + (lx - 3.55);
          const pAnimT = (dist / princeStrideLength) * Math.max(0.1, princeRunCycleDur - 0.10);
          setMixerSmoothLoop(princeEntry, 'standard_run', pAnimT, 0.10);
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
      // Panel 5 Beat 1 (34.0–40.0s): Cinderella paused on flat Landing_2 just ahead of slipper
      cinderella.visible = true;
      cx = 0;
      cz = CIND_LANDING_Z;
      yaw = 0;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerClipTime(cindEntry, 'running_to_turn', p5GlanceTrim, { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p5GlanceEnd) {
      // Panel 5 Beat 2 (40.0–42.0s): running_to_turn with starting frames trimmed
      cinderella.visible = true;
      const u = (t - p5GlanceStart) / p5GlanceDur;
      const clipT = THREE.MathUtils.lerp(p5GlanceTrim, runToTurnEndT, u);
      cx = 0;
      cz = CIND_LANDING_Z;
      yaw = 0;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerClipTime(cindEntry, 'running_to_turn', clipT, { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p6Start) {
      // Panel 5 Beat 3 (42.0–44.8s): holds exact end pose of running_to_turn behind POV camera
      cinderella.visible = true;
      cx = 0;
      cz = CIND_LANDING_Z;
      yaw = 0;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      setMixerClipTime(cindEntry, 'running_to_turn', runToTurnEndT, { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p6TurnStart) {
      // Panel 6 Beat 4a (44.8–46.3s): front view trimmed edge_slip (mid-trip/reach toward slipper, misses!)
      cinderella.visible = true;
      const local = t - p6Start;
      const u = Math.min(1, local / p6EdgeSlipDur);
      const clipT = p6EdgeSlipTrimStart + local;
      cx = 0;
      cz = THREE.MathUtils.lerp(CIND_LANDING_Z, CIND_REACH_END_Z, smoothstep(0.0, 0.55, u));
      yaw = EDGE_SLIP_ROOT_YAW;
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      // Hard cut from Prince POV into front view: already mid-trip with matching world facing (+165.9°).
      setMixerClipTime(cindEntry, 'edge_slip', clipT, { loop: false });
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else if (t < p6RunStart) {
      // Panel 6 Beat 4b (47.633–48.366s): walking_turn_180 immediately following edge_slip (no snap!)
      cinderella.visible = true;
      const local = t - p6TurnStart;
      const u = Math.min(1, local / p6TurnDur);
      cx = 0;
      cz = CIND_REACH_END_Z;
      // Start at exact end facing of edge_slip (156.6°), align smoothly to square +Z (0°) by end of turn
      yaw = THREE.MathUtils.lerp(W180_START_ROOT_YAW, W180_END_ROOT_YAW, smoothstep(0, 1, u));
      const gy = colliders.sampleStairY(cx, cz, 12);
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      if (local < 0.12) {
        setMixerBlend(cindEntry, 'edge_slip', edgeSlipEndT, 'walking_turn_180', local, local / 0.12);
      } else {
        setMixerClipTime(cindEntry, 'walking_turn_180', local, { loop: false });
      }
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset);
    } else {
      // Panel 6 Beat 4c & 5 (48.366–54.0s): runs away down the stairs toward the golden carriage!
      cinderella.visible = true;
      const local = t - p6RunStart;
      const runSpeed = 3.0;
      cx = 0;
      cz = Math.min(-26.5, CIND_REACH_END_Z + local * runSpeed);
      yaw = 0;
      const gy = colliders.sampleStairY(cx, cz, 12);
      const runPeriod = Math.max(0.1, strideInfo.duration - 0.08);
      const animTime = ((local * runSpeed) / strideInfo.strideLength) * runPeriod;
      cinderella.rotation.y = yaw;
      cinderella.position.set(cx, gy, cz);
      // Seamless world facing: walking_turn_180 ends at 0° (+Z), pelvis/foot heights match slow_run start.
      // Avoid blending -177.8° pelvis against 0° pelvis (would flip 180° during the fade).
      setMixerSmoothLoop(cindEntry, 'slow_run', animTime, 0.08);
      groundByToes(cinderella, cindToeL, cindToeR, gy, cindRestToeOffset, { preventFloat: false });
    }

    state.cindPos.copy(cinderella.position);
    state.cindYaw = yaw;
    state.slipFactor = slipFactor;

    // 5. Prince Charming (Panels 5–6; hidden earlier)
    if (prince && princeEntry) {
      if (t < p5PovStart) {
        prince.visible = false;
        state.princeVisible = false;
      } else if (t < p5PovRunEnd) {
        // Beat 3a (42.0–43.4s): emerges through the arch running to top of Stairs_Flight4
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p5PovStart;
        const u = local / (p5PovRunEnd - p5PovStart);
        const pz = THREE.MathUtils.lerp(-74.6, -69.5, u);
        const dist = pz - (-74.6);
        const py = colliders.sampleGroundY(0, pz, 16);
        const pAnimT = (dist / princeStrideLength) * Math.max(0.1, princeRunCycleDur - 0.10);
        prince.rotation.y = 0;
        prince.position.set(0, py, pz);
        setMixerSmoothLoop(princeEntry, 'standard_run', pAnimT, 0.10);
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset, { preventFloat: false });
        state.princePos.copy(prince.position);
        state.princeYaw = 0;
      } else if (t < p6FrontEnd) {
        // Beat 3b & Beat 4 (43.4–48.8s): decelerates & stops at top lip of Stairs_Flight4
        prince.visible = true;
        state.princeVisible = true;
        const local = Math.min(1.55, t - p5PovRunEnd);
        const uStop = Math.min(1, local / 1.4);
        const pz = THREE.MathUtils.lerp(-69.5, -68.6, 1 - Math.pow(1 - uStop, 2));
        const py = colliders.sampleGroundY(0, pz, 16);
        prince.rotation.y = 0;
        prince.position.set(0, py, pz);
        if (local < 0.16) {
          setMixerBlend(
            princeEntry,
            'standard_run',
            (5.1 / princeStrideLength) * Math.max(0.1, princeRunCycleDur - 0.10),
            'walk_to_stop',
            local,
            local / 0.16,
            { loopA: true, loopB: false }
          );
        } else {
          setMixerClipTime(princeEntry, 'walk_to_stop', local, { loop: false });
        }
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset);
        state.princePos.copy(prince.position);
        state.princeYaw = 0;
      } else {
        // Beat 5 (47.6–52.8s): runs down Stairs_Flight4 -> Landing_3 -> Stairs_Flight3
        // Uses standard_run (treadmill, dynamically measured stride!) — zero speed mismatch!
        prince.visible = true;
        state.princeVisible = true;
        const local = t - p6FrontEnd;
        const pSpeed = 3.20;
        const pz = -68.6 + local * pSpeed;
        const py = colliders.sampleStairY(0, pz, 16);
        const pAnimT = ((local * pSpeed) / princeStrideLength) * Math.max(0.1, princeRunCycleDur - 0.10);
        prince.rotation.y = 0;
        prince.position.set(0, py, pz);
        if (local < 0.15) {
          setMixerBlend(princeEntry, 'walk_to_stop', 1.55, 'standard_run', pAnimT, local / 0.15, { loopB: true });
        } else {
          setMixerSmoothLoop(princeEntry, 'standard_run', pAnimT, 0.10);
        }
        groundByToes(prince, princeToeL, princeToeR, py, princeRestToeOffset, { preventFloat: false });
        state.princePos.copy(prince.position);
        state.princeYaw = 0;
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
      p5CloseUpEnd,
      p5GlanceStart,
      p5GlanceEnd,
      p5PovStart,
      p5End,
      p6Start,
      p6TurnStart,
      p6RunStart,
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
