import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ASSET_MAP } from './core/assetManifest.js';
import { loadModel } from './core/loaders.js';
import { MODEL_SCALES } from './core/scales.js';
import {
  upgradeCourtyardMaterials,
  setupCourtyardLighting,
  tuneWhiteHorseMaterials,
} from './lighting/courtyardLighting.js';
import { setupCastlePassage } from './lighting/passageScene.js';
import {
  buildCourtyardColliders,
  createColliderDebugGroup,
} from './camera/colliders.js';
import { createShotCameraController } from './camera/shots.js';
import { loadUnifiedCarriage } from './actors/carriage.js';
import { createCabinClip } from './actors/cabinClip.js';
import { addSkirtTuckMorph, setSkirtTuck } from './actors/cinderellaDress.js';
import { setupCourtyardDoors } from './actors/doors.js';
import { createTimelineDirector } from './actors/timelineActors.js';
import { SlipperFall } from './effects/slipper.js';
import {
  PANELS,
  ACTIVE_DURATION,
  TOTAL_DURATION,
  formatTime,
} from './timeline/panels.js';
import { TimelineEngine } from './timeline/engine.js';

const canvas = document.getElementById('canvas');
const loadingEl = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const fadeOverlay = document.getElementById('fade-overlay');
const statsEl = document.getElementById('stats');
const btnPlay = document.getElementById('btn-play');
const btnRestart = document.getElementById('btn-restart');
const btnFF = document.getElementById('btn-ff');
const btnToggleUi = document.getElementById('btn-toggle-ui');
const debugHud = document.getElementById('debug-hud');
const btnDebugCollapse = document.getElementById('btn-debug-collapse');
const btnCamStory = document.getElementById('btn-cam-story');
const btnCamFree = document.getElementById('btn-cam-free');
const btnNight = document.getElementById('btn-night');
const btnStudio = document.getElementById('btn-studio');
const chkColliders = document.getElementById('chk-colliders');
const carScaleSlider = document.getElementById('car-scale');
const carScaleVal = document.getElementById('car-scale-val');
const seekBar = document.getElementById('seek-bar');
const seekSegments = document.getElementById('seek-segments');
const seekPanels = document.getElementById('seek-panels');
const pbTime = document.getElementById('pb-time');
const pbPanelLabel = document.getElementById('pb-panel-label');
const timingHint = document.getElementById('timing-hint');

// ---------- Renderer / Scene / Camera ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.localClippingEnabled = true; // needed by cabinClip.js
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

const scene = new THREE.Scene();
// Exact project camera spec from AGENTS.md (1 unit = 1 m)
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 700);
camera.position.set(0, 20.5, 48);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 10, -28);
controls.enabled = false; // starts on storyboard camera; toggleable in Debug mode
controls.update();

const clock = new THREE.Clock();
const timeline = new TimelineEngine({
  maxPlayTime: ACTIVE_DURATION,
  totalDuration: TOTAL_DURATION,
});

const SPEEDS = [1, 2, 4];
let speedIdx = 0;

let lighting = null;
let passage = null;
let courtyardObj = null;
let activeMood = 'night';
let lastInPassage = false;
let colliderGroup = null;
let carriageRoot = null;
let colliders = null;
let cabinClip = null;
let toggleSeated = null;
let director = null;
let shotCam = null;
let isScrubbing = false;
let panelButtons = new Map();

function groundObject(obj, groundY) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (!box.isEmpty()) {
    obj.position.y += groundY - box.min.y;
  }
}

function enableShadows(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}

function setFreeCameraMode(free) {
  timeline.setFreeCamera(free);
  controls.enabled = free;
  btnCamStory.classList.toggle('active', !free);
  btnCamFree.classList.toggle('active', free);
  if (free) {
    // Keep OrbitControls target directly in front of current camera view
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    controls.target.copy(camera.position).addScaledVector(dir, 14);
    camera.near = 1;
    camera.fov = 50;
    camera.updateProjectionMatrix();
    controls.update();
  }
}

function setCameraPreset(pos, target) {
  setFreeCameraMode(true);
  camera.position.set(pos[0], pos[1], pos[2]);
  controls.target.set(target[0], target[1], target[2]);
  controls.update();
}

// ---------- Build Panel Jump Buttons & Full 1:40 Segment Indicator ----------
function buildTimelineUI() {
  seekBar.max = String(ACTIVE_DURATION);
  seekSegments.innerHTML = '';
  seekPanels.innerHTML = '';
  panelButtons.clear();

  for (const p of PANELS) {
    const seg = document.createElement('div');
    seg.className = `seek-seg ${p.implemented ? 'active-range' : 'placeholder-range'}`;
    seg.style.width = `${((p.end - p.start) / TOTAL_DURATION) * 100}%`;
    seg.title = `P${p.id}: ${p.title} (${formatTime(p.start)}–${formatTime(p.end)})`;
    seekSegments.appendChild(seg);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = p.implemented ? `P${p.id}` : `P${p.id}*`;
    btn.title = p.implemented
      ? `Panel ${p.id}: ${p.title} (${p.start}s–${p.end}s)`
      : `Panel ${p.id}: ${p.title} (coming in later session)`;
    btn.disabled = !p.implemented;
    btn.addEventListener('click', () => {
      timeline.jumpToPanel(p.id);
    });
    seekPanels.appendChild(btn);
    panelButtons.set(p.id, btn);
  }
}

function syncUI(state) {
  btnPlay.textContent = state.playing ? 'Pause' : 'Play';
  btnFF.textContent = `${state.speed}×`;
  pbTime.textContent = `${formatTime(state.time)} / ${formatTime(state.maxPlayTime)}`;
  pbPanelLabel.textContent =
    `Panel ${state.panel.id} · ${state.panel.title}` +
    (state.panel.cutAtEnd && state.time >= state.panel.end - 0.05 ? ` [CUT → P${state.panel.id + 1}]` : '');

  if (!isScrubbing) {
    seekBar.value = String(state.time);
  }
  for (const [id, btn] of panelButtons.entries()) {
    btn.classList.toggle('active', state.panel.id === id);
  }
}

timeline.onChange(syncUI);
buildTimelineUI();

async function init() {
  try {
    loadingText.textContent = 'Loading castle_courtyard.glb…';
    const courtyardData = await loadModel(ASSET_MAP.get('castle_courtyard'));
    const courtyard = courtyardData.root;
    courtyardObj = courtyard;
    courtyard.scale.setScalar(MODEL_SCALES.castle_courtyard);
    scene.add(courtyard);

    // Upgrade unlit MeshBasicMaterials → lit MeshStandardMaterials & shadows
    const { convertedCount } = upgradeCourtyardMaterials(courtyard);
    lighting = setupCourtyardLighting(scene, courtyard);

    // Load castle_passage.glb (Panel 4 interior, isolated & lit with warm candlelight)
    loadingText.textContent = 'Loading castle_passage.glb…';
    const passageData = await loadModel(ASSET_MAP.get('castle_passage'));
    passageData.root.scale.setScalar(MODEL_SCALES.castle_passage);
    passage = setupCastlePassage(scene, passageData.root);

    // Hinge real palace double doors (z = -125.97) + iron gate helper
    const doors = setupCourtyardDoors(courtyard);

    // Build split colliders (open arch/stairs, solid walls/piers/lamps/fountain) + debug wireframe
    colliders = buildCourtyardColliders(courtyard);
    colliderGroup = createColliderDebugGroup(colliders);
    colliderGroup.visible = chkColliders.checked;
    scene.add(colliderGroup);

    // Load unified carriage right in front of the staircase (matching docs/refs/panel01_stairs_carriage_horse_idle.png)
    // Positioned in the 6.65m strip between Stairs_Flight1 (z=-25.0) and Fountain_Basin (z=-18.35), facing -X
    loadingText.textContent = 'Loading unified carriage…';
    const carriage = await loadUnifiedCarriage({ scale: MODEL_SCALES.carriage_door });
    carriageRoot = carriage.root;
    const carX = 0.0;
    const carZ = -21.7;
    carriageRoot.position.set(carX, 0, carZ);
    carriageRoot.rotation.y = -Math.PI * 0.5;
    groundObject(carriageRoot, colliders.sampleGroundY(carX, carZ));
    scene.add(carriageRoot);

    // Two white horses at 1× scale hitched right in front of the carriage (facing -X along foot of stairs)
    loadingText.textContent = 'Loading white horses (1×)…';
    const horseData = await loadModel(ASSET_MAP.get('horse_white'));
    const horseA = horseData.root;
    horseA.scale.setScalar(MODEL_SCALES.horse_white);
    enableShadows(horseA);
    tuneWhiteHorseMaterials(horseA);
    horseA.position.set(carX - 3.8, 0, carZ - 0.85);
    horseA.rotation.y = -Math.PI * 0.5;
    groundObject(horseA, colliders.sampleGroundY(horseA.position.x, horseA.position.z));
    scene.add(horseA);

    const horseDataB = await loadModel(ASSET_MAP.get('horse_white'));
    const horseB = horseDataB.root;
    horseB.scale.setScalar(MODEL_SCALES.horse_white);
    enableShadows(horseB);
    tuneWhiteHorseMaterials(horseB);
    horseB.position.set(carX - 3.8, 0, carZ + 0.85);
    horseB.rotation.y = -Math.PI * 0.5;
    groundObject(horseB, colliders.sampleGroundY(horseB.position.x, horseB.position.z));
    scene.add(horseB);

    // Mounted soldiers (9 SkeletonUtils clones matching panel11_soldiers_chasing.png; hidden until P11!)
    loadingText.textContent = 'Loading mounted soldiers (1.85×, 9 riders)…';
    const soldierData = await loadModel(ASSET_MAP.get('soldier_horse'));
    const SOLDIER_COUNT = 9;
    const soldiers = [];
    for (let i = 0; i < SOLDIER_COUNT; i++) {
      const clone = i === 0 ? soldierData.root : SkeletonUtils.clone(soldierData.root);
      clone.scale.setScalar(MODEL_SCALES.soldier_horse);
      enableShadows(clone);
      clone.visible = false;
      scene.add(clone);
      soldiers.push(clone);
    }

    // Soft pale-blue glow sprite + subtle point light marking the fleeing carriage in Panel 12
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 128;
    glowCanvas.height = 128;
    const gctx = glowCanvas.getContext('2d');
    const grad = gctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(220, 242, 255, 1.0)');
    grad.addColorStop(0.28, 'rgba(116, 185, 255, 0.85)');
    grad.addColorStop(0.65, 'rgba(64, 138, 255, 0.25)');
    grad.addColorStop(1.0, 'rgba(32, 90, 255, 0.0)');
    gctx.fillStyle = grad;
    gctx.fillRect(0, 0, 128, 128);
    const blueGlowTex = new THREE.CanvasTexture(glowCanvas);
    const blueGlowMat = new THREE.SpriteMaterial({
      map: blueGlowTex,
      color: 0xa8d8ff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const carriageBlueGlow = new THREE.Sprite(blueGlowMat);
    carriageBlueGlow.scale.set(9.5, 9.5, 1);
    carriageBlueGlow.visible = false;
    scene.add(carriageBlueGlow);

    const carriageBlueLight = new THREE.PointLight(0x74b9ff, 0, 32, 1.2);
    carriageBlueLight.visible = false;
    scene.add(carriageBlueLight);

    // Cinderella normalized to 1.65 m
    loadingText.textContent = 'Loading Cinderella (1.65 m) & retargeted clips…';
    const cindData = await loadModel(ASSET_MAP.get('cinderella'));
    const cind = cindData.root;
    cind.scale.setScalar(MODEL_SCALES.cinderella);
    enableShadows(cind);
    scene.add(cind);
    addSkirtTuckMorph(cind);

    // Prince Charming normalized to 1.80 m (Panels 5–6)
    loadingText.textContent = 'Loading Prince Charming (1.80 m)…';
    const princeData = await loadModel(ASSET_MAP.get('prince'));
    const prince = princeData.root;
    prince.scale.setScalar(MODEL_SCALES.prince);
    prince.visible = false;
    enableShadows(prince);
    scene.add(prince);

    // Glass slipper (0.28 m) managed deterministically via SlipperFall
    loadingText.textContent = 'Loading glass slipper (0.28 m)…';
    const slipperData = await loadModel(ASSET_MAP.get('glass_slipper'));
    const slipperFall = new SlipperFall(
      scene,
      slipperData.root,
      colliders.stairMeshes,
      MODEL_SCALES.glass_slipper * 1.903 // 0.28 m
    );

    // Keep cabinClip.js ready before building director so Panel 7 can drive it from timeline time
    const testMixer = new THREE.AnimationMixer(cind);
    cabinClip = createCabinClip(carriageRoot, cind);

    // Pure-time director for Panels 1–7
    director = createTimelineDirector({
      cinderella: cind,
      cinderellaClips: cindData.animations,
      prince,
      princeClips: princeData.animations,
      horseA,
      horseAClips: horseData.animations,
      horseB,
      horseBClips: horseDataB.animations,
      soldiers,
      soldierClips: soldierData.animations,
      carriageBlueGlow,
      carriageBlueLight,
      carriageRoot,
      carriageClips: carriage.clips,
      cabinClip,
      setSkirtTuck: (v) => setSkirtTuck(cind, v),
      doors,
      slipperFall,
      colliders,
      lighting,
      passage,
    });

    // Camera choreography controller for Panels 1–7
    shotCam = createShotCameraController(camera, colliders);

    const nightLightsObj = scene.getObjectByName('NightLights');
    const studioLightsObj = scene.getObjectByName('StudioLights');

    timeline.addEvaluator((ctx) => {
      const inPassage = ctx.panel.id === 4;
      const showSoldiers = !inPassage && ctx.panel.id >= 11;
      for (const s of soldiers) s.visible = showSoldiers;
      if (inPassage !== lastInPassage) {
        lastInPassage = inPassage;
        passage?.setVisible(inPassage);
        if (courtyardObj) courtyardObj.visible = !inPassage;
        if (carriageRoot) carriageRoot.visible = !inPassage;
        horseA.visible = !inPassage;
        horseB.visible = !inPassage;
        if (inPassage) {
          if (nightLightsObj) nightLightsObj.visible = false;
          if (studioLightsObj) studioLightsObj.visible = false;
          scene.background = passage.passageBg;
          scene.fog = passage.passageFog;
        } else {
          lighting?.setMood(activeMood);
        }
      }
      const actorState = director.update(ctx);
      shotCam.update(ctx, actorState);
      if (fadeOverlay) {
        fadeOverlay.style.opacity = String(actorState.fadeOpacity ?? 0);
      }
    });

    // Keep cabinClip.js manual test working via K (seat/unseat) and B (outline)
    let seated = false;
    toggleSeated = () => {
      seated = !seated;
      director.setSeatedTestOverride(seated);
      testMixer.stopAllAction();
      if (seated) {
        cind.visible = true;
        const sitClip = cindData.animations.find((c) => c.name === 'sitting');
        if (sitClip) {
          testMixer.clipAction(sitClip).play();
          testMixer.setTime(0.5);
        }
        carriageRoot.updateMatrixWorld(true);
        cind.position.copy(carriageRoot.localToWorld(new THREE.Vector3(0, 0.274, -0.071)));
        cind.rotation.y = carriageRoot.rotation.y;
        setSkirtTuck(cind, 1);
        cabinClip.setEnabled(true);
        setCameraPreset([8.5, 4.0, -14.5], [carX - 1.5, 1.8, carZ]);
      } else {
        timeline.evaluate(timeline.time);
      }
    };

    // Evaluate initial frame at t = 0:00
    timeline.seek(0);

    const tr = director.timingReport;
    timingHint.textContent =
      `Stride: ${tr.naturalStrideSpeedMps} m/s · P2: ${tr.panel2LengthMeters}m in ${tr.panel2RunWindowSec}s ` +
      `(${tr.panel2WorldSpeedMps} m/s, ${tr.panel2AnimTimeScale}×) · P3 run: ${tr.panel3AnimTimeScale}×`;

    statsEl.textContent =
      `1u=1m | converted ${convertedCount} mats | ${lighting.lampCount} lights | ` +
      `colliders: ${colliders.cylinders.length} cyl + ${colliders.boxes.length} box | ` +
      `door leaves split: ${doors.splitCount} | ${tr.note}`;

    console.info('[CinderellaEscape] Timing report:', tr);
    window.__sceneReady = {
      convertedCount,
      lampCount: lighting.lampCount,
      colliderCylinders: colliders.cylinders.length,
      colliderBoxes: colliders.boxes.length,
      doorSplitCount: doors.splitCount,
      carriageClips: carriage.clips.map((c) => c.name),
      timingReport: tr,
    };
  } catch (err) {
    console.error('Courtyard assembly error:', err);
    statsEl.textContent = `Error: ${err?.message ?? err}`;
  } finally {
    loadingEl.classList.add('hidden');
  }
}

// ---------- UI Events ----------
btnPlay.addEventListener('click', () => {
  timeline.togglePlay();
});

btnRestart.addEventListener('click', () => {
  timeline.seek(0);
  timeline.play();
});

btnFF.addEventListener('click', () => {
  speedIdx = (speedIdx + 1) % SPEEDS.length;
  timeline.setSpeed(SPEEDS[speedIdx]);
});

function toggleUiHidden() {
  const hidden = document.body.classList.toggle('ui-hidden');
  btnToggleUi.textContent = hidden ? 'Show UI' : 'Hide UI';
}
btnToggleUi.addEventListener('click', toggleUiHidden);

btnDebugCollapse.addEventListener('click', () => {
  debugHud.classList.toggle('collapsed');
});

btnCamStory.addEventListener('click', () => setFreeCameraMode(false));
btnCamFree.addEventListener('click', () => setFreeCameraMode(true));

seekBar.addEventListener('pointerdown', () => { isScrubbing = true; });
seekBar.addEventListener('pointerup', () => { isScrubbing = false; });
seekBar.addEventListener('input', () => {
  timeline.seek(Number(seekBar.value));
});
seekBar.addEventListener('change', () => {
  isScrubbing = false;
  timeline.seek(Number(seekBar.value));
});

btnNight.addEventListener('click', () => {
  activeMood = 'night';
  if (!lastInPassage) lighting?.setMood('night');
  btnNight.classList.add('active');
  btnStudio.classList.remove('active');
  timeline.evaluate(timeline.time);
});

btnStudio.addEventListener('click', () => {
  activeMood = 'studio';
  if (!lastInPassage) lighting?.setMood('studio');
  btnStudio.classList.add('active');
  btnNight.classList.remove('active');
});

chkColliders.addEventListener('change', () => {
  if (colliderGroup) colliderGroup.visible = chkColliders.checked;
});

carScaleSlider.addEventListener('input', () => {
  const s = Number(carScaleSlider.value);
  carScaleVal.textContent = `${s.toFixed(2)}×`;
  if (carriageRoot && colliders) {
    carriageRoot.scale.setScalar(s);
    groundObject(carriageRoot, colliders.sampleGroundY(carriageRoot.position.x, carriageRoot.position.z));
  }
});

document.getElementById('btn-v-overview').addEventListener('click', () =>
  setCameraPreset([26, 20, 22], [0, 3, -24])
);
document.getElementById('btn-v-fountain').addEventListener('click', () =>
  setCameraPreset([0, 4.2, -13.0], [2.8, 1.8, -21.7])
);
document.getElementById('btn-v-stairs').addEventListener('click', () =>
  setCameraPreset([9, 8.5, -24], [0, 4.5, -45])
);
document.getElementById('btn-v-gate').addEventListener('click', () =>
  setCameraPreset([14, 5, 22], [0, 2.5, -8])
);

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    timeline.togglePlay();
  } else if (e.code === 'KeyH') {
    toggleUiHidden();
  } else if (e.code === 'KeyK') {
    toggleSeated?.();
  } else if (e.code === 'KeyB' && cabinClip) {
    cabinClip.outline.visible = !cabinClip.outline.visible;
  }
});

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

window.__courtyard = {
  timeline,
  setCameraPreset,
  setFreeCamera: setFreeCameraMode,
  seek: (t) => timeline.seek(t),
  start: () => timeline.start(),
  setMood: (m) => (m === 'studio' ? btnStudio.click() : btnNight.click()),
  setColliders: (v) => {
    chkColliders.checked = v;
    if (colliderGroup) colliderGroup.visible = v;
  },
};

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  timeline.tick(dt);
  cabinClip?.update();
  if (controls.enabled) controls.update();
  renderer.render(scene, camera);
}
animate();
init();
