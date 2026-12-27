import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ASSET_MAP } from './core/assetManifest.js';
import { loadModel } from './core/loaders.js';
import { MODEL_SCALES } from './core/scales.js';
import {
  upgradeCourtyardMaterials,
  setupCourtyardLighting,
} from './lighting/courtyardLighting.js';
import {
  buildCourtyardColliders,
  createColliderDebugGroup,
} from './camera/colliders.js';
import { loadUnifiedCarriage } from './actors/carriage.js';
import { createCabinClip } from './actors/cabinClip.js';
import { addSkirtTuckMorph, setSkirtTuck } from './actors/cinderellaDress.js';
import { glassMaterial } from './effects/slipper.js';

const canvas = document.getElementById('canvas');
const loadingEl = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
const statsEl = document.getElementById('stats');
const btnNight = document.getElementById('btn-night');
const btnStudio = document.getElementById('btn-studio');
const chkColliders = document.getElementById('chk-colliders');
const carScaleSlider = document.getElementById('car-scale');
const carScaleVal = document.getElementById('car-scale-val');

// ---------- Renderer / Scene / Camera ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.localClippingEnabled = true; // needed by cabinClip.js
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
// Exact project camera spec from AGENTS.md (1 unit = 1 m)
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 1, 700);
camera.position.set(18, 12, 16);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.target.set(0, 3, -18);
controls.update();

const mixers = [];
const clock = new THREE.Clock();

let lighting = null;
let colliderGroup = null;
let carriageRoot = null;
let colliders = null;
let cabinClip = null;
let toggleSeated = null;

function setCameraPreset(pos, target) {
  camera.position.set(pos[0], pos[1], pos[2]);
  controls.target.set(target[0], target[1], target[2]);
  controls.update();
}

function groundObject(obj, groundY) {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (!box.isEmpty()) {
    obj.position.y += groundY - box.min.y;
  }
}

function playIdleClip(root, clips, preferredNames) {
  let clip = null;
  for (const name of preferredNames) {
    clip = clips.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (clip) break;
  }
  if (!clip) clip = clips[0];
  if (!clip) return null;
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  mixers.push(mixer);
  return clip.name;
}

function enableShadows(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}

async function init() {
  try {
    loadingText.textContent = 'Loading castle_courtyard.glb…';
    const courtyardData = await loadModel(ASSET_MAP.get('castle_courtyard'));
    const courtyard = courtyardData.root;
    courtyard.scale.setScalar(MODEL_SCALES.castle_courtyard);
    scene.add(courtyard);

    // Upgrade unlit MeshBasicMaterials → lit MeshStandardMaterials & shadows
    const { convertedCount } = upgradeCourtyardMaterials(courtyard);
    lighting = setupCourtyardLighting(scene, courtyard);

    // Build real colliders + toggleable debug wireframe
    colliders = buildCourtyardColliders(courtyard);
    colliderGroup = createColliderDebugGroup(colliders);
    colliderGroup.visible = chkColliders.checked;
    scene.add(colliderGroup);

    // Load unified carriage (DoorsOpen/DoorsClose/DoorsOpenAndClose + merged Drive)
    loadingText.textContent = 'Loading unified carriage…';
    const carriage = await loadUnifiedCarriage({ scale: MODEL_SCALES.carriage_door });
    carriageRoot = carriage.root;
    const carX = 11.2;
    const carZ = -11.45;
    carriageRoot.position.set(carX, 0, carZ);
    carriageRoot.rotation.y = Math.PI * 0.08;
    groundObject(carriageRoot, colliders.sampleGroundY(carX, carZ));
    scene.add(carriageRoot);

    // Two white horses at 1× scale hitched in front of the carriage (facing +Z toward gate)
    loadingText.textContent = 'Loading white horses (1×)…';
    const horseData = await loadModel(ASSET_MAP.get('horse_white'));
    const horseA = horseData.root;
    horseA.scale.setScalar(MODEL_SCALES.horse_white);
    enableShadows(horseA);
    horseA.position.set(carX - 0.85, 0, carZ + 3.85);
    horseA.rotation.y = 0.08;
    groundObject(horseA, colliders.sampleGroundY(horseA.position.x, horseA.position.z));
    scene.add(horseA);
    playIdleClip(horseA, horseData.animations, ['Idle']);

    // Load a second independent instance for pair hitching (clean clone of skeleton)
    const horseDataB = await loadModel(ASSET_MAP.get('horse_white'));
    const horseB = horseDataB.root;
    horseB.scale.setScalar(MODEL_SCALES.horse_white);
    enableShadows(horseB);
    horseB.position.set(carX + 0.95, 0, carZ + 3.85);
    horseB.rotation.y = 0.08;
    groundObject(horseB, colliders.sampleGroundY(horseB.position.x, horseB.position.z));
    scene.add(horseB);
    playIdleClip(horseB, horseDataB.animations, ['Idle']);

    // Soldier + horse at 1× scale near fountain/gate
    loadingText.textContent = 'Loading mounted soldier (1×)…';
    const soldierData = await loadModel(ASSET_MAP.get('soldier_horse'));
    const soldier = soldierData.root;
    soldier.scale.setScalar(MODEL_SCALES.soldier_horse);
    enableShadows(soldier);
    soldier.position.set(-10.5, 0, -10.5);
    soldier.rotation.y = Math.PI * 0.2;
    groundObject(soldier, colliders.sampleGroundY(soldier.position.x, soldier.position.z));
    scene.add(soldier);
    playIdleClip(soldier, soldierData.animations, ['Idle']);

    // Cinderella normalized to 1.65 m (standing on Landing_1 preview; NOT placed in carriage yet)
    loadingText.textContent = 'Loading Cinderella (1.65 m) & retargeted clips…';
    const cindData = await loadModel(ASSET_MAP.get('cinderella'));
    const cind = cindData.root;
    cind.scale.setScalar(MODEL_SCALES.cinderella);
    enableShadows(cind);
    cind.position.set(0.4, 0, -34.8);
    groundObject(cind, colliders.sampleGroundY(cind.position.x, cind.position.z));
    scene.add(cind);
    addSkirtTuckMorph(cind);
    playIdleClip(cind, cindData.animations, ['holding_idle']);

    // TEST ONLY: K seats her in the carriage, B shows the cabin outline
    const cindMixer = mixers[mixers.length - 1];
    const standing = { pos: cind.position.clone(), rot: cind.rotation.y };
    cabinClip = createCabinClip(carriageRoot, cind);
    let seated = false;
    toggleSeated = () => {
      seated = !seated;
      const name = seated ? 'sitting' : 'holding_idle';
      cindMixer.stopAllAction();
      cindMixer.clipAction(cindData.animations.find((c) => c.name === name)).play();
      if (seated) {
        carriageRoot.updateMatrixWorld(true);
        // seat position in carriage units (from the Fit Check offsets)
        cind.position.copy(carriageRoot.localToWorld(new THREE.Vector3(0, 0.274, -0.071)));
        cind.rotation.y = carriageRoot.rotation.y;
        setCameraPreset([18, 4.2, -4], [carX, 1.8, carZ]);
      } else {
        cind.position.copy(standing.pos);
        cind.rotation.y = standing.rot;
      }
      setSkirtTuck(cind, seated ? 1 : 0);
      cabinClip.setEnabled(seated);
    };

    // Prince Charming normalized to 1.80 m (at top of stairs / Path_To_Stairs)
    loadingText.textContent = 'Loading Prince Charming (1.80 m)…';
    const princeData = await loadModel(ASSET_MAP.get('prince'));
    const prince = princeData.root;
    prince.scale.setScalar(MODEL_SCALES.prince);
    enableShadows(prince);
    prince.position.set(0, 0, -70.6);
    groundObject(prince, colliders.sampleGroundY(prince.position.x, prince.position.z));
    scene.add(prince);
    playIdleClip(prince, princeData.animations, ['goalkeeper_idle']);

    // Glass slipper normalized to 0.28 m resting on Landing_1
    loadingText.textContent = 'Loading glass slipper (0.28 m)…';
    const slipperData = await loadModel(ASSET_MAP.get('glass_slipper'));
    const slipper = slipperData.root;
    slipper.traverse((o) => {
      if (o.isMesh) {
        o.material = glassMaterial(o.material);
        o.castShadow = true;
      }
    });
    slipper.scale.setScalar(MODEL_SCALES.glass_slipper);
    slipper.position.set(-0.9, 0, -34.5);
    slipper.rotation.set(0, 0.7, 0);
    groundObject(slipper, colliders.sampleGroundY(slipper.position.x, slipper.position.z));
    scene.add(slipper);

    const clipNames = carriage.clips.map((c) => c.name).join(', ');
    statsEl.textContent =
      `1u=1m | converted ${convertedCount} unlit mats | ${lighting.lampCount} torch lights | ` +
      `colliders: ${colliders.cylinders.length} cyl + ${colliders.boxes.length} box | ` +
      `carriage clips: [${clipNames}]`;
    window.__sceneReady = {
      convertedCount,
      lampCount: lighting.lampCount,
      colliderCylinders: colliders.cylinders.length,
      colliderBoxes: colliders.boxes.length,
      carriageClips: carriage.clips.map((c) => c.name),
      cinderellaClips: cindData.animations.map((c) => ({
        name: c.name,
        retargeted: Boolean(c.userData?.retargeted),
      })),
    };
  } catch (err) {
    console.error('Courtyard assembly error:', err);
    statsEl.textContent = `Error: ${err?.message ?? err}`;
  } finally {
    loadingEl.classList.add('hidden');
  }
}

// ---------- UI Events ----------
btnNight.addEventListener('click', () => {
  lighting?.setMood('night');
  btnNight.classList.add('active');
  btnStudio.classList.remove('active');
});

btnStudio.addEventListener('click', () => {
  lighting?.setMood('studio');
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
  setCameraPreset([18, 4.2, -4], [9, 1.8, -11.45])
);
document.getElementById('btn-v-stairs').addEventListener('click', () =>
  setCameraPreset([9, 8.5, -24], [0, 4.5, -45])
);
document.getElementById('btn-v-gate').addEventListener('click', () =>
  setCameraPreset([14, 5, 22], [0, 2.5, -8])
);

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyK') toggleSeated?.();
  if (e.code === 'KeyB' && cabinClip) cabinClip.outline.visible = !cabinClip.outline.visible;
});

window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

window.__courtyard = {
  setCameraPreset,
  setMood: (m) => (m === 'studio' ? btnStudio.click() : btnNight.click()),
  setColliders: (v) => {
    chkColliders.checked = v;
    if (colliderGroup) colliderGroup.visible = v;
  },
};

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  for (const m of mixers) m.update(dt);
  lighting?.updateFlicker(clock.elapsedTime);
  cabinClip?.update();
  controls.update();
  renderer.render(scene, camera);
}
animate();
init();