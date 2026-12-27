import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ASSET_MANIFEST, ASSET_MAP } from '../core/assetManifest.js';
import { loadModel } from '../core/loaders.js';
import { MODEL_SCALES } from '../core/scales.js';
import { loadUnifiedCarriage } from '../actors/carriage.js';
import {
  addSkirtTuckMorph,
  setSkirtTuck,
  setSkirtVisible,
} from '../actors/cinderellaDress.js';
import {
  computePosedBox,
  inspectLoadedModel,
  sampleClipBounds,
} from './inspector.js';

// ---------- DOM ----------
const el = (id) => document.getElementById(id);
const canvas = el('canvas');
const modelSelect = el('model-select');
const modelNotes = el('model-notes');
const animCount = el('anim-count');
const animList = el('anim-list');
const btnPlay = el('btn-play');
const btnRestart = el('btn-restart');
const btnBindPose = el('btn-bind-pose');
const scrubSlider = el('scrub-slider');
const timeReadout = el('time-readout');
const chkLoop = el('chk-loop');
const chkGrid = el('chk-grid');
const chkAxes = el('chk-axes');
const chkBbox = el('chk-bbox');
const chkSkeleton = el('chk-skeleton');
const chkWireframe = el('chk-wireframe');
const chkDouble = el('chk-double');
const btnLightStudio = el('btn-light-studio');
const btnLightNight = el('btn-light-night');
const btnFrame = el('btn-frame');
const btnNear = el('btn-near');
const loadingOverlay = el('loading-overlay');
const loadingText = el('loading-text');
const statusBanner = el('status-banner');
const hudCamera = el('hud-camera');
const hudModel = el('hud-model');
const inspectorContent = el('inspector-content');
const btnRunAudit = el('btn-run-audit');
const auditActions = el('audit-actions');
const btnDownloadJson = el('btn-download-json');
const btnDownloadMd = el('btn-download-md');

// Fit-check DOM
const chkFitMode = el('chk-fit-mode');
const fitCarriageSelect = el('fit-carriage-select');
const fitAnimSelect = el('fit-anim-select');
const fitCarScale = el('fit-car-scale');
const fitCarScaleVal = el('fit-car-scale-val');
const fitTuck = el('fit-tuck');
const fitTuckVal = el('fit-tuck-val');
const chkFitHideSkirt = el('chk-fit-hide-skirt');
const fitY = el('fit-y');
const fitYVal = el('fit-y-val');
const fitX = el('fit-x');
const fitXVal = el('fit-x-val');
const fitZ = el('fit-z');
const fitZVal = el('fit-z-val');
const chkFitOpenDoor = el('chk-fit-open-door');
const chkFitXray = el('chk-fit-xray');
const btnFitFront = el('btn-fit-front');
const btnFitSide = el('btn-fit-side');
const btnFitBack = el('btn-fit-back');
const btnFit34 = el('btn-fit-34');

// ---------- Scene / Renderer / Camera ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d1426);

// Match AGENTS.md default camera spec
const camera = new THREE.PerspectiveCamera(50, 1, 1, 700);
camera.position.set(6, 4, 8);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;

// Helpers
const grid = new THREE.GridHelper(60, 60, 0x3b5998, 0x1d2a4a);
scene.add(grid);

const axes = new THREE.AxesHelper(5);
scene.add(axes);

// Lights
const studioGroup = new THREE.Group();
studioGroup.add(new THREE.HemisphereLight(0xdce8ff, 0x2d3548, 1.35));
const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
keyLight.position.set(12, 22, 16);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
studioGroup.add(keyLight);
const fillLight = new THREE.DirectionalLight(0x9ec0ff, 0.75);
fillLight.position.set(-14, 10, -10);
studioGroup.add(fillLight);
scene.add(studioGroup);

const nightGroup = new THREE.Group();
nightGroup.visible = false;
nightGroup.add(new THREE.AmbientLight(0x22386b, 0.45));
const moonLight = new THREE.DirectionalLight(0x7aa4ff, 1.15);
moonLight.position.set(-18, 28, -12);
moonLight.castShadow = true;
nightGroup.add(moonLight);
const warmLamp = new THREE.PointLight(0xffb562, 14, 40, 1.6);
warmLamp.position.set(4, 5, 4);
nightGroup.add(warmLamp);
scene.add(nightGroup);

// ---------- State ----------
let currentLoaded = null;
let currentAudit = null;
let currentMixer = null;
let currentAction = null;
let currentClip = null;
let isPlaying = false;
let playbackSpeed = 1;
let lastNearIsClose = false;
let modelGroup = new THREE.Group();
scene.add(modelGroup);

let bboxHelper = null;
let skelHelper = null;
let lastAuditReport = null;

// Fit check state
const fitGroup = new THREE.Group();
fitGroup.visible = false;
scene.add(fitGroup);
let fitCarriageData = null;
let fitCindData = null;
let fitCarriageMixer = null;
let fitCindMixer = null;
let fitCarriageMatBackup = [];

const clock = new THREE.Clock();

// ---------- Populate Model Select ----------
const categories = [...new Set(ASSET_MANIFEST.map((a) => a.category))];
for (const cat of categories) {
  const og = document.createElement('optgroup');
  og.label = cat;
  for (const asset of ASSET_MANIFEST.filter((a) => a.category === cat)) {
    const opt = document.createElement('option');
    opt.value = asset.id;
    opt.textContent = `${asset.label} (${asset.format.toUpperCase()})`;
    og.appendChild(opt);
  }
  modelSelect.appendChild(og);
}

// ---------- Utilities ----------
function setLoading(show, text = 'Loading…') {
  loadingText.textContent = text;
  loadingOverlay.classList.toggle('hidden', !show);
}

function showBanner(msg, isWarn = false) {
  if (!msg) {
    statusBanner.classList.add('hidden');
    statusBanner.textContent = '';
    return;
  }
  statusBanner.textContent = msg;
  statusBanner.classList.toggle('warn', isWarn);
  statusBanner.classList.remove('hidden');
}

function clearGroup(group) {
  while (group.children.length > 0) {
    group.remove(group.children[0]);
  }
}

function disposeHelpers() {
  if (bboxHelper) {
    scene.remove(bboxHelper);
    bboxHelper.geometry?.dispose();
    bboxHelper = null;
  }
  if (skelHelper) {
    scene.remove(skelHelper);
    skelHelper.geometry?.dispose();
    skelHelper = null;
  }
}

function applyMaterialFlags(root) {
  const wireframe = chkWireframe.checked;
  const forceDouble = chkDouble.checked;
  root.traverse((obj) => {
    if (!obj.isMesh) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (!m) continue;
      if (m.userData._origSide === undefined) {
        m.userData._origSide = m.side;
      }
      m.wireframe = wireframe;
      m.side = forceDouble ? THREE.DoubleSide : m.userData._origSide;
      m.needsUpdate = true;
    }
  });
}

function rebuildHelpers(root) {
  disposeHelpers();
  if (chkBbox.checked) {
    const box = computePosedBox(root);
    if (!box.isEmpty()) {
      bboxHelper = new THREE.Box3Helper(box, 0x5b98ff);
      scene.add(bboxHelper);
    }
  }
  if (chkSkeleton.checked) {
    let hasBone = false;
    root.traverse((o) => {
      if (o.isBone) hasBone = true;
    });
    if (hasBone) {
      skelHelper = new THREE.SkeletonHelper(root);
      scene.add(skelHelper);
    }
  }
}

function frameObject(root) {
  const box = computePosedBox(root);
  if (box.isEmpty()) return;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const maxDim = Math.max(size.x, size.y, size.z, 0.01);

  const fovRad = THREE.MathUtils.degToRad(camera.fov);
  let dist = (maxDim / (2 * Math.tan(fovRad / 2))) * 1.45;
  dist = Math.max(dist, lastNearIsClose ? 0.05 : 2.2);

  // Dynamically expand far if model is huge so courtyard doesn't clip in viewer
  const neededFar = Math.max(700, dist * 4 + maxDim * 2);
  camera.far = neededFar;
  camera.near = lastNearIsClose ? 0.01 : 1;
  camera.updateProjectionMatrix();

  controls.target.copy(center);
  camera.position.set(center.x + dist * 0.65, center.y + dist * 0.4, center.z + dist * 0.8);
  controls.maxDistance = Math.max(100, dist * 6);
  controls.minDistance = lastNearIsClose ? 0.02 : 0.25;
  controls.update();

  // Rescale grid to fit comfortably
  const gridScale = Math.max(0.1, Math.min(20, maxDim / 15));
  grid.scale.setScalar(gridScale);
  axes.scale.setScalar(Math.max(0.2, maxDim * 0.35));

  if (maxDim < 2 && !lastNearIsClose) {
    showBanner(
      `Small model (max dim ${maxDim.toFixed(3)} units). Switch to "near: 0.01" if close-up clips.`,
      true
    );
  }
}

function updatePlaybackUI() {
  btnPlay.textContent = isPlaying ? 'Pause' : 'Play';
  const dur = currentClip?.duration ?? 0;
  const t = currentAction ? currentAction.time : 0;
  scrubSlider.max = dur > 0 ? String(dur) : '1';
  scrubSlider.value = String(Math.min(t, dur || 1));
  timeReadout.textContent = `${t.toFixed(2)}s / ${dur.toFixed(2)}s`;
}

function stopCurrentAnimation() {
  if (currentMixer && currentLoaded) {
    currentMixer.stopAllAction();
    currentMixer.uncacheRoot(currentLoaded.root);
  }
  currentMixer = null;
  currentAction = null;
  currentClip = null;
  isPlaying = false;
  if (currentLoaded?.root) {
    // Reset skeleton pose if available
    currentLoaded.root.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton) {
        o.skeleton.pose();
      }
    });
    rebuildHelpers(currentLoaded.root);
  }
  for (const b of animList.querySelectorAll('.anim-item')) {
    b.classList.remove('active');
  }
  updatePlaybackUI();
}

function playClip(clip, btnEl = null) {
  if (!currentLoaded || !clip) return;
  if (currentMixer) {
    currentMixer.stopAllAction();
    currentMixer.uncacheRoot(currentLoaded.root);
  }
  currentClip = clip;
  currentMixer = new THREE.AnimationMixer(currentLoaded.root);
  currentAction = currentMixer.clipAction(clip);
  currentAction.setLoop(chkLoop.checked ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
  currentAction.clampWhenFinished = true;
  currentAction.reset().play();
  currentMixer.update(0);
  isPlaying = true;
  for (const b of animList.querySelectorAll('.anim-item')) {
    b.classList.toggle('active', b === btnEl);
  }
  rebuildHelpers(currentLoaded.root);
  updatePlaybackUI();
}

// ---------- Render Inspector ----------
function renderInspector(audit) {
  const b = audit.posedBounds;
  const sizeStr = b ? `${b.size[0]} × ${b.size[1]} × ${b.size[2]}` : 'empty';
  const minYClass = b && Math.abs(b.groundOffsetY) > 0.2 ? 'warn' : '';
  const texWarn = audit.brokenTextures.length > 0;
  const unlitWarn = audit.unlitMaterialCount > 0;
  const maxTexClass = audit.maxTextureSize >= 4096 ? 'warn' : '';
  const skelClass =
    audit.skeletonPrefix === 'mixamorig:' || audit.skeletonPrefix === 'mixamorig'
      ? 'ok'
      : audit.boneCount > 0
        ? ''
        : '';

  const clipsHtml = audit.animations.length
    ? audit.animations
        .map((c) => {
          const hasUnmatched = c.unmatchedCount > 0;
          const rm = c.rootMotion
            ? ` | root Δ(${c.rootMotion.delta.join(', ')}) ${c.rootMotion.hasSignificantMotion ? 'MOVING' : 'in-place'}`
            : '';
          const origInfo =
            c.originalName !== c.name ? ` · orig: ${c.originalName}` : '';
          const retargetBadge = c.retargeted ? ' · retargeted' : '';
          return `
            <div class="clip-audit-card ${hasUnmatched ? 'has-warn' : ''}">
              <div class="clip-head">
                <span>${c.name}${c.embedded ? ' (emb)' : ''}${c.retargeted ? ' ⇄' : ''}</span>
                <span class="${hasUnmatched ? 'warn' : 'ok'}">${c.boundTracks}/${c.totalTracks}</span>
              </div>
              <div class="clip-sub">${c.duration.toFixed(2)}s${retargetBadge}${origInfo}${rm}</div>
              ${
                hasUnmatched
                  ? `<details><summary>${c.unmatchedCount} unmatched tracks</summary><div class="bone-list">${c.unmatchedTracks.join('<br>')}</div></details>`
                  : ''
              }
            </div>
          `;
        })
        .join('')
    : '<p class="muted">No animations.</p>';

  const matTypesStr = Object.entries(audit.materialTypes)
    .map(([k, v]) => `${k.replace('Mesh', '')}:${v}`)
    .join(', ');

  const bonesDetails = audit.boneNames.length
    ? `<details><summary>Show ${audit.uniqueBoneCount} unique bones</summary><div class="bone-list">${audit.boneNames.join('<br>')}</div></details>`
    : '';

  const warnList = [
    ...audit.warnings,
    ...(audit.animErrors ?? []).map((e) => `${e.url}: ${e.message}`),
    ...(texWarn ? [`${audit.brokenTextures.length} broken/empty texture(s)`] : []),
    ...(unlitWarn ? [`${audit.unlitMaterialCount} unlit MeshBasicMaterial(s) — won't receive lights/shadows!`] : []),
    ...(audit.zeroScaleNodes.length ? [`Zero-scale nodes: ${audit.zeroScaleNodes.join(', ')}`] : []),
  ];

  const warnHtml = warnList.length
    ? `<div class="kv-card" style="border-color:rgba(245,185,66,.55)"><h3>Warnings (${warnList.length})</h3><div class="muted" style="color:#ffe4a8">${warnList.map((w) => `• ${w}`).join('<br>')}</div></div>`
    : '';

  inspectorContent.innerHTML = `
    ${warnHtml}
    <div class="kv-card">
      <h3>File &amp; Transform</h3>
      <div class="kv-grid">
        <span class="k">Format</span><span class="v">${audit.format.toUpperCase()}</span>
        <span class="k">File Size</span><span class="v ${audit.fileSize > 15 * 1024 * 1024 ? 'warn' : ''}">${audit.fileSizeLabel}</span>
        <span class="k">Root Scale</span><span class="v">[${audit.rootScale.join(', ')}]</span>
        <span class="k">Size (W×H×D)</span><span class="v">${sizeStr}</span>
        <span class="k">Ground min.y</span><span class="v ${minYClass}">${b ? b.groundOffsetY : '—'}</span>
        <span class="k">Center</span><span class="v">${b ? `[${b.center.join(', ')}]` : '—'}</span>
      </div>
    </div>

    <div class="kv-card">
      <h3>Geometry &amp; Materials</h3>
      <div class="kv-grid">
        <span class="k">Meshes</span><span class="v">${audit.meshCount} (${audit.skinnedMeshCount} skinned)</span>
        <span class="k">Triangles</span><span class="v ${audit.triangleCount > 200000 ? 'warn' : ''}">${audit.triangleCount.toLocaleString()}</span>
        <span class="k">Vertices</span><span class="v">${audit.vertexCount.toLocaleString()}</span>
        <span class="k">Materials</span><span class="v">${audit.materialCount} (${matTypesStr || 'none'})</span>
        <span class="k">Unlit Mats</span><span class="v ${unlitWarn ? 'warn' : 'ok'}">${audit.unlitMaterialCount}</span>
        <span class="k">Transparent</span><span class="v">${audit.transparentMaterials.length}</span>
        <span class="k">Textures</span><span class="v ${texWarn ? 'err' : ''}">${audit.textureCount}</span>
        <span class="k">Max Tex px</span><span class="v ${maxTexClass}">${audit.maxTextureSize || '—'}</span>
      </div>
    </div>

    <div class="kv-card">
      <h3>Skeleton</h3>
      <div class="kv-grid">
        <span class="k">Bones</span><span class="v">${audit.boneCount} (${audit.uniqueBoneCount} unique)</span>
        <span class="k">Prefix</span><span class="v ${skelClass}">${audit.skeletonPrefix}</span>
        <span class="k">Root Bone(s)</span><span class="v">${audit.rootBones.join(', ') || 'none'}</span>
      </div>
      ${bonesDetails}
    </div>

    <div class="kv-card">
      <h3>Animations (${audit.animationCount})</h3>
      ${clipsHtml}
    </div>
  `;
}

// ---------- Load Model ----------
async function selectModel(id) {
  const entry = ASSET_MAP.get(id);
  if (!entry) return;
  chkFitMode.checked = false;
  fitGroup.visible = false;
  modelGroup.visible = true;

  showBanner(null);
  setLoading(true, `Loading ${entry.label}…`);
  modelNotes.textContent = entry.notes ?? '';
  stopCurrentAnimation();
  clearGroup(modelGroup);
  disposeHelpers();

  try {
    const loaded = await loadModel(entry);
    currentLoaded = loaded;
    modelGroup.add(loaded.root);
    applyMaterialFlags(loaded.root);

    const audit = inspectLoadedModel(loaded);
    currentAudit = audit;
    hudModel.textContent = `model: ${entry.id} (${audit.fileSizeLabel}, ${audit.triangleCount.toLocaleString()} tris)`;

    // Populate animation buttons
    animList.innerHTML = '';
    animCount.textContent = String(loaded.animations.length);
    if (loaded.animations.length === 0) {
      animList.innerHTML = '<span class="muted">No animations embedded or linked.</span>';
    } else {
      loaded.animations.forEach((clip, idx) => {
        const ca = audit.animations[idx];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `anim-item${ca?.unmatchedCount ? ' warn-border' : ''}`;
        btn.title =
          ca?.originalName !== clip.name
            ? `Original embedded name: ${ca.originalName}`
            : clip.name;
        btn.innerHTML = `
          <span class="name">${clip.name}</span>
          <span class="meta">${clip.duration.toFixed(2)}s · ${ca ? `${ca.boundTracks}/${ca.totalTracks}` : ''}</span>
        `;
        btn.addEventListener('click', () => playClip(clip, btn));
        animList.appendChild(btn);
      });
    }

    renderInspector(audit);
    frameObject(loaded.root);
    rebuildHelpers(loaded.root);

    if (loaded.warnings.length || audit.animErrors.length) {
      showBanner(`Loaded with ${loaded.warnings.length + audit.animErrors.length} warning(s). Check Inspector.`, true);
    }
  } catch (err) {
    console.error('Failed to load model:', entry.url, err);
    showBanner(`Failed to load ${entry.label}: ${err?.message ?? err}`);
    inspectorContent.innerHTML = `<div class="kv-card" style="border-color:rgba(255,107,107,.5)"><h3>Load Error</h3><div class="muted" style="color:#ffd0d0">${err?.stack ?? err}</div></div>`;
  } finally {
    setLoading(false);
  }
}

// ---------- Fit Check Mode (1 unit = 1 m) ----------
function updateFitBanner() {
  if (!fitCarriageData || !fitCindData) return;
  const cs = Number(fitCarScale.value);
  const carBox = computePosedBox(fitCarriageData.root);
  const cinBox = computePosedBox(fitCindData.root);
  const carSz = carBox.getSize(new THREE.Vector3());
  const cinSz = cinBox.getSize(new THREE.Vector3());
  const tuck = Number(fitTuck.value);
  const skirtState = chkFitHideSkirt.checked ? 'HIDDEN' : `tuck=${tuck.toFixed(2)}`;
  showBanner(
    `Fit check (1u=1m): carriage@${cs.toFixed(2)}×=${carSz.x.toFixed(2)}×${carSz.y.toFixed(2)}×${carSz.z.toFixed(2)} m | Cinderella(1.65m)=${cinSz.x.toFixed(2)}×${cinSz.y.toFixed(2)}×${cinSz.z.toFixed(2)} m | Skirt: ${skirtState}`,
    true
  );
}

function updateFitTransform() {
  if (!fitCindData || !fitCarriageData) return;
  const cs = Number(fitCarScale.value);
  const x = Number(fitX.value);
  const y = Number(fitY.value);
  const z = Number(fitZ.value);
  const tuck = Number(fitTuck.value);
  fitCarScaleVal.textContent = `${cs.toFixed(2)}×`;
  fitTuckVal.textContent = tuck.toFixed(2);
  fitXVal.textContent = x.toFixed(2);
  fitYVal.textContent = y.toFixed(2);
  fitZVal.textContent = z.toFixed(2);
  fitCarriageData.root.scale.setScalar(cs);
  fitCindData.root.scale.setScalar(MODEL_SCALES.cinderella);
  fitCindData.root.position.set(x, y, z);
  setSkirtTuck(fitCindData.root, tuck);
  setSkirtVisible(fitCindData.root, !chkFitHideSkirt.checked);
  fitCarriageData.root.updateMatrixWorld(true);
  fitCindData.root.updateMatrixWorld(true);
  updateFitBanner();
}

function setFitCameraView(view = '34') {
  if (!fitCarriageData) return;
  const box = computePosedBox(fitCarriageData.root);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const dist = Math.max(size.x, size.y, size.z) * 1.45;
  controls.target.set(center.x, center.y * 0.95, center.z);
  camera.near = 0.05;
  camera.far = 700;
  camera.updateProjectionMatrix();
  if (view === 'front') {
    camera.position.set(center.x, center.y, center.z + dist);
  } else if (view === 'back') {
    camera.position.set(center.x, center.y, center.z - dist);
  } else if (view === 'side') {
    // +X side faces the right-side carriage door
    camera.position.set(center.x + dist, center.y, center.z);
  } else {
    camera.position.set(center.x + dist * 0.72, center.y + dist * 0.3, center.z + dist * 0.72);
  }
  controls.update();
}

function applyFitCarriageXray() {
  if (!fitCarriageData) return;
  const xray = chkFitXray.checked;
  for (const rec of fitCarriageMatBackup) {
    rec.mat.transparent = xray ? true : rec.transparent;
    rec.mat.opacity = xray ? 0.32 : rec.opacity;
    rec.mat.depthWrite = xray ? false : rec.depthWrite;
    rec.mat.needsUpdate = true;
  }
}

function applyFitCarriageDoor() {
  if (!fitCarriageData) return;
  if (fitCarriageMixer) {
    fitCarriageMixer.stopAllAction();
    fitCarriageMixer.uncacheRoot(fitCarriageData.root);
    fitCarriageMixer = null;
  }
  const openClip = fitCarriageData.animations.find((c) => c.name === 'DoorsOpen');
  if (openClip && chkFitOpenDoor.checked) {
    fitCarriageMixer = new THREE.AnimationMixer(fitCarriageData.root);
    const act = fitCarriageMixer.clipAction(openClip);
    act.setLoop(THREE.LoopOnce, 1);
    act.clampWhenFinished = true;
    act.play();
    fitCarriageMixer.setTime(openClip.duration);
  }
}

function applyFitCindPose() {
  if (!fitCindData) return;
  if (fitCindMixer) {
    fitCindMixer.stopAllAction();
    fitCindMixer.uncacheRoot(fitCindData.root);
    fitCindMixer = null;
  }
  const animName = fitAnimSelect.value;
  if (animName === 'bind') {
    fitCindData.root.traverse((o) => {
      if (o.isSkinnedMesh && o.skeleton) o.skeleton.pose();
    });
    fitCindData.root.updateMatrixWorld(true);
    updateFitBanner();
    return;
  }
  const clip = fitCindData.animations.find((c) => c.name === animName);
  if (clip) {
    fitCindMixer = new THREE.AnimationMixer(fitCindData.root);
    const act = fitCindMixer.clipAction(clip);
    act.play();
    fitCindMixer.setTime(clip.duration * 0.5);
    fitCindData.root.updateMatrixWorld(true);
  }
  updateFitBanner();
}

async function enableFitCheck() {
  if (!chkFitMode.checked) {
    fitGroup.visible = false;
    modelGroup.visible = true;
    if (currentLoaded?.root) frameObject(currentLoaded.root);
    return;
  }

  modelGroup.visible = false;
  fitGroup.visible = true;
  clearGroup(fitGroup);
  setLoading(true, 'Loading normalized Carriage + Cinderella (1u = 1m)…');

  try {
    const carriageId = fitCarriageSelect.value;
    const cindEntry = ASSET_MAP.get('cinderella');
    if (carriageId === 'carriage_door') {
      const unified = await loadUnifiedCarriage({ scale: Number(fitCarScale.value) });
      fitCarriageData = { root: unified.root, animations: unified.clips };
    } else {
      const carriageEntry = ASSET_MAP.get(carriageId);
      fitCarriageData = await loadModel(carriageEntry);
      fitCarriageData.root.scale.setScalar(Number(fitCarScale.value));
    }
    fitCindData = await loadModel(cindEntry);
    fitCindData.root.scale.setScalar(MODEL_SCALES.cinderella);

    // Attach runtime tuck morph target to Skirt_Dress
    const { info: tuckInfo } = addSkirtTuckMorph(fitCindData.root);
    console.log('Skirt_Dress tuck morph initialized:', tuckInfo);

    fitCarriageMatBackup = [];
    const seen = new Set();
    fitCarriageData.root.traverse((o) => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m || seen.has(m)) continue;
        seen.add(m);
        fitCarriageMatBackup.push({
          mat: m,
          transparent: m.transparent,
          opacity: m.opacity,
          depthWrite: m.depthWrite,
        });
      }
    });

    fitGroup.add(fitCarriageData.root);
    fitGroup.add(fitCindData.root);

    // Place Cinderella's feet/seat roughly inside the carriage cabin floor (~0.25 * carriage height)
    const carBox = computePosedBox(fitCarriageData.root);
    const carH = carBox.getSize(new THREE.Vector3()).y;
    fitY.value = String((carBox.min.y + carH * 0.27).toFixed(2));
    fitX.value = '0';
    fitZ.value = '0';

    applyFitCarriageDoor();
    applyFitCarriageXray();
    applyFitCindPose();
    updateFitTransform();
    setFitCameraView('34');
  } catch (err) {
    showBanner(`Fit check failed: ${err?.message ?? err}`);
  } finally {
    setLoading(false);
  }
}

// ---------- Full Audit ----------
async function runFullAudit({ showInPanel = true } = {}) {
  btnRunAudit.disabled = true;
  setLoading(true, 'Running full asset & collision audit…');
  const results = [];
  const errors = [];

  try {
    for (let i = 0; i < ASSET_MANIFEST.length; i++) {
      const entry = ASSET_MANIFEST[i];
      setLoading(true, `Auditing ${i + 1}/${ASSET_MANIFEST.length}: ${entry.label}…`);
      try {
        const loaded = await loadModel(entry);
        const audit = inspectLoadedModel(loaded);
        // Sample posed bounds for key Cinderella animations
        if (entry.id === 'cinderella') {
          audit.poseBoundsSamples = {};
          for (const target of ['sitting', 'standing_to_crouch', 'edge_slip', 'slow_run']) {
            const clip = loaded.animations.find((c) => c.name === target);
            if (clip) {
              audit.poseBoundsSamples[target] = sampleClipBounds(loaded.root, clip, [0, 0.5, 1]);
            }
          }
        }
        // Inspect carriage named sub-objects (doors, wheels, body)
        if (entry.group === 'carriage') {
          audit.partBounds = {};
          loaded.root.traverse((o) => {
            if (/Carriage_Body|Door_|Wheel_/i.test(o.name)) {
              const pb = computePosedBox(o);
              if (!pb.isEmpty()) {
                const sz = pb.getSize(new THREE.Vector3());
                const ctr = pb.getCenter(new THREE.Vector3());
                audit.partBounds[o.name] = {
                  size: [+sz.x.toFixed(3), +sz.y.toFixed(3), +sz.z.toFixed(3)],
                  center: [+ctr.x.toFixed(3), +ctr.y.toFixed(3), +ctr.z.toFixed(3)],
                  min: [+pb.min.x.toFixed(3), +pb.min.y.toFixed(3), +pb.min.z.toFixed(3)],
                  max: [+pb.max.x.toFixed(3), +pb.max.y.toFixed(3), +pb.max.z.toFixed(3)],
                };
              }
            }
          });
        }
        // Inspect courtyard landmark sub-objects
        if (entry.id === 'castle_courtyard') {
          audit.landmarkBounds = {};
          loaded.root.traverse((o) => {
            if (/^(Fountain_Basin|Fountain_Water|Stairs_Flight\d+|Landing_\d+|Arch|Gate|Road|Ground)/i.test(o.name)) {
              const pb = computePosedBox(o);
              if (!pb.isEmpty()) {
                const sz = pb.getSize(new THREE.Vector3());
                const ctr = pb.getCenter(new THREE.Vector3());
                audit.landmarkBounds[o.name] = {
                  size: [+sz.x.toFixed(3), +sz.y.toFixed(3), +sz.z.toFixed(3)],
                  center: [+ctr.x.toFixed(3), +ctr.y.toFixed(3), +ctr.z.toFixed(3)],
                  minY: +pb.min.y.toFixed(3),
                  maxY: +pb.max.y.toFixed(3),
                };
              }
            }
          });
        }
        results.push(audit);
      } catch (err) {
        errors.push({ id: entry.id, url: entry.url, message: String(err?.message ?? err) });
      }
    }

    const report = {
      generatedAt: new Date().toISOString(),
      modelCount: results.length,
      errorCount: errors.length,
      errors,
      models: results,
    };
    lastAuditReport = report;
    auditActions.classList.remove('hidden');

    if (showInPanel) {
      const rows = results
        .map((r) => {
          const badClips = r.animations.filter((a) => a.unmatchedCount > 0).length;
          const status = badClips || r.unlitMaterialCount || r.brokenTextures.length || r.animErrors.length ? 'warn' : 'ok';
          return `
            <div class="clip-audit-card ${status === 'warn' ? 'has-warn' : ''}">
              <div class="clip-head">
                <span>${r.label}</span>
                <span class="${status}">${r.fileSizeLabel}</span>
              </div>
              <div class="clip-sub">
                ${r.posedBounds ? `${r.posedBounds.size.join('×')}` : 'empty'} · ${r.triangleCount.toLocaleString()} tris · ${r.animationCount} clips
                ${badClips ? ` · ${badClips} clip(s) w/ unmatched tracks` : ''}
                ${r.unlitMaterialCount ? ` · ${r.unlitMaterialCount} unlit mats` : ''}
                ${r.brokenTextures.length ? ` · ${r.brokenTextures.length} broken tex` : ''}
              </div>
            </div>
          `;
        })
        .join('');
      inspectorContent.innerHTML = `<div class="kv-card"><h3>Full Audit Complete (${results.length} models, ${errors.length} load errors)</h3>${rows}</div>`;
    }
    return report;
  } finally {
    btnRunAudit.disabled = false;
    setLoading(false);
  }
}

function buildMarkdownReport(report) {
  const lines = [
    '# Asset Audit Report',
    `Generated: ${report.generatedAt}`,
    '',
    '| Model | Format | Size | Scale | Bounds (W×H×D) | Tris | Mats (Unlit) | Textures (Max px) | Bones (Prefix) | Clips |',
    '| --- | --- | ---: | --- | --- | ---: | --- | --- | --- | --- |',
  ];
  for (const m of report.models) {
    lines.push(
      `| ${m.label} (\`${m.id}\`) | ${m.format.toUpperCase()} | ${m.fileSizeLabel} | [${m.rootScale.join(',')}] | ${m.posedBounds ? m.posedBounds.size.join(' × ') : 'empty'} | ${m.triangleCount.toLocaleString()} | ${m.materialCount} (${m.unlitMaterialCount}) | ${m.textureCount} (${m.maxTextureSize}) | ${m.uniqueBoneCount} (${m.skeletonPrefix}) | ${m.animationCount} |`
    );
  }
  return lines.join('\n');
}

function downloadText(filename, text, mime = 'text/plain') {
  const blob = new Blob([text], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

// ---------- Events ----------
modelSelect.addEventListener('change', () => selectModel(modelSelect.value));

btnPlay.addEventListener('click', () => {
  if (!currentAction) {
    if (currentLoaded?.animations?.length) {
      const firstBtn = animList.querySelector('.anim-item');
      playClip(currentLoaded.animations[0], firstBtn);
    }
    return;
  }
  isPlaying = !isPlaying;
  updatePlaybackUI();
});

btnRestart.addEventListener('click', () => {
  if (!currentAction) return;
  currentAction.reset().play();
  currentMixer.setTime(0);
  isPlaying = true;
  updatePlaybackUI();
});

btnBindPose.addEventListener('click', stopCurrentAnimation);

scrubSlider.addEventListener('input', () => {
  if (!currentMixer || !currentAction) return;
  const t = Number(scrubSlider.value);
  currentMixer.setTime(t);
  timeReadout.textContent = `${t.toFixed(2)}s / ${(currentClip?.duration ?? 0).toFixed(2)}s`;
  if (currentLoaded?.root) rebuildHelpers(currentLoaded.root);
});

chkLoop.addEventListener('change', () => {
  if (!currentAction) return;
  currentAction.setLoop(chkLoop.checked ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
});

document.querySelectorAll('.speed-btns button').forEach((btn) => {
  btn.addEventListener('click', () => {
    playbackSpeed = Number(btn.dataset.speed);
    document.querySelectorAll('.speed-btns button').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

chkGrid.addEventListener('change', () => (grid.visible = chkGrid.checked));
chkAxes.addEventListener('change', () => (axes.visible = chkAxes.checked));
chkBbox.addEventListener('change', () => currentLoaded && rebuildHelpers(currentLoaded.root));
chkSkeleton.addEventListener('change', () => currentLoaded && rebuildHelpers(currentLoaded.root));
chkWireframe.addEventListener('change', () => currentLoaded && applyMaterialFlags(currentLoaded.root));
chkDouble.addEventListener('change', () => currentLoaded && applyMaterialFlags(currentLoaded.root));

btnLightStudio.addEventListener('click', () => {
  studioGroup.visible = true;
  nightGroup.visible = false;
  scene.background.set(0x0d1426);
  btnLightStudio.classList.add('active');
  btnLightNight.classList.remove('active');
});

btnLightNight.addEventListener('click', () => {
  studioGroup.visible = false;
  nightGroup.visible = true;
  scene.background.set(0x050914);
  btnLightNight.classList.add('active');
  btnLightStudio.classList.remove('active');
});

btnFrame.addEventListener('click', () => {
  if (chkFitMode.checked && fitCarriageData) frameObject(fitCarriageData.root);
  else if (currentLoaded) frameObject(currentLoaded.root);
});

btnNear.addEventListener('click', () => {
  lastNearIsClose = !lastNearIsClose;
  camera.near = lastNearIsClose ? 0.01 : 1;
  camera.updateProjectionMatrix();
  btnNear.textContent = lastNearIsClose ? 'near: 0.01' : 'near: 1';
  btnNear.classList.toggle('active', lastNearIsClose);
  controls.minDistance = lastNearIsClose ? 0.02 : 0.25;
});

window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
    btnFrame.click();
  }
});

// Fit check events
chkFitMode.addEventListener('change', enableFitCheck);
fitCarriageSelect.addEventListener('change', () => chkFitMode.checked && enableFitCheck());
fitAnimSelect.addEventListener('change', applyFitCindPose);
fitCarScale.addEventListener('input', updateFitTransform);
fitTuck.addEventListener('input', updateFitTransform);
chkFitHideSkirt.addEventListener('change', updateFitTransform);
fitX.addEventListener('input', updateFitTransform);
fitY.addEventListener('input', updateFitTransform);
fitZ.addEventListener('input', updateFitTransform);
chkFitOpenDoor.addEventListener('change', applyFitCarriageDoor);
chkFitXray.addEventListener('change', applyFitCarriageXray);
btnFitFront.addEventListener('click', () => setFitCameraView('front'));
btnFitSide.addEventListener('click', () => setFitCameraView('side'));
btnFitBack.addEventListener('click', () => setFitCameraView('back'));
btnFit34.addEventListener('click', () => setFitCameraView('34'));

// Audit events
btnRunAudit.addEventListener('click', () => runFullAudit({ showInPanel: true }));
btnDownloadJson.addEventListener('click', () => {
  if (lastAuditReport) {
    downloadText('asset-audit.json', JSON.stringify(lastAuditReport, null, 2), 'application/json');
  }
});
btnDownloadMd.addEventListener('click', () => {
  if (lastAuditReport) {
    downloadText('asset-audit.md', buildMarkdownReport(lastAuditReport), 'text/markdown');
  }
});

// Resize
function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

// Animation Loop
function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(clock.getDelta(), 0.05);

  if (isPlaying && currentMixer) {
    currentMixer.update(dt * playbackSpeed);
    updatePlaybackUI();
    if (bboxHelper && currentLoaded) {
      bboxHelper.box.copy(computePosedBox(currentLoaded.root));
    }
  }

  controls.update();
  const p = camera.position;
  const dist = p.distanceTo(controls.target);
  hudCamera.textContent = `cam(${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}) d=${dist.toFixed(1)} near=${camera.near} far=${Math.round(camera.far)} fov=${camera.fov}`;

  renderer.render(scene, camera);
}
tick();

// Expose hook for automated browser inspection
window.__viewer = {
  selectModel,
  runFullAudit,
  playClipByName: (name) => {
    const clip = currentLoaded?.animations.find((c) => c.name === name);
    if (!clip) return false;
    const btn = [...animList.querySelectorAll('.anim-item')].find((b) =>
      b.querySelector('.name')?.textContent === name
    );
    playClip(clip, btn ?? null);
    return true;
  },
  getReport: () => lastAuditReport,
  getCurrentAudit: () => currentAudit,
  setNearClose: (close) => {
    if (lastNearIsClose !== close) btnNear.click();
  },
  setFitView: setFitCameraView,
  setFitState: ({ carriageScale, tuck, hideSkirt, openDoor, xray, y, x, z, anim } = {}) => {
    if (carriageScale !== undefined) fitCarScale.value = String(carriageScale);
    if (tuck !== undefined) fitTuck.value = String(tuck);
    if (hideSkirt !== undefined) chkFitHideSkirt.checked = Boolean(hideSkirt);
    if (openDoor !== undefined) {
      chkFitOpenDoor.checked = Boolean(openDoor);
      applyFitCarriageDoor();
    }
    if (xray !== undefined) {
      chkFitXray.checked = Boolean(xray);
      applyFitCarriageXray();
    }
    if (y !== undefined) fitY.value = String(y);
    if (x !== undefined) fitX.value = String(x);
    if (z !== undefined) fitZ.value = String(z);
    if (anim !== undefined) {
      fitAnimSelect.value = anim;
      applyFitCindPose();
    }
    updateFitTransform();
  },
};

// Initial load
const params = new URLSearchParams(window.location.search);
const initialModel = params.get('model') || 'cinderella';
modelSelect.value = ASSET_MAP.has(initialModel) ? initialModel : ASSET_MANIFEST[0].id;
selectModel(modelSelect.value);
