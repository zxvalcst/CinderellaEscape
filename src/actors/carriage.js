import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MODEL_SCALES } from '../core/scales.js';

const loader = new GLTFLoader();

const DOOR_URL = './models/props/carriage/carriage_door.glb';
const DRIVING_URL = './models/props/carriage/carriage_driving.glb';

/**
 * Loads carriage_door.glb as the single runtime carriage model and grafts the
 * non-Sparkle wheel/suspension tracks from carriage_driving.glb's `Drive` clip
 * onto it, giving one carriage with DoorsOpen, DoorsClose, DoorsOpenAndClose, and Drive.
 */
export async function loadUnifiedCarriage({ scale = MODEL_SCALES.carriage_door } = {}) {
  const [doorGltf, driveGltf] = await Promise.all([
    loader.loadAsync(DOOR_URL),
    loader.loadAsync(DRIVING_URL),
  ]);

  const root = doorGltf.scene;
  root.scale.setScalar(scale);

  const clips = [];
  for (const clip of doorGltf.animations ?? []) {
    const c = clip.clone();
    c.userData = { ...(c.userData ?? {}), originalName: clip.name, sourceUrl: DOOR_URL };
    clips.push(c);
  }

  const rawDrive = (driveGltf.animations ?? []).find((c) => c.name === 'Drive');
  if (rawDrive) {
    // Keep only Suspension + Wheel_* tracks; drop the 84 Sparkle_* tracks (nodes absent on carriage_door.glb)
    const bodyTracks = rawDrive.tracks.filter((t) => !t.name.startsWith('Sparkle'));
    const driveClip = rawDrive.clone();
    driveClip.tracks = bodyTracks;
    driveClip.userData = {
      ...(rawDrive.userData ?? {}),
      originalName: rawDrive.name,
      sourceUrl: DRIVING_URL,
      filteredSparkleTracks: rawDrive.tracks.length - bodyTracks.length,
    };
    clips.push(driveClip);
  }

  // Enable shadow casting & receiving across carriage meshes
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  // Dispose unused geometry/textures from driveGltf to save VRAM
  driveGltf.scene.traverse((o) => {
    if (o.isMesh) {
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (!m) continue;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
          m[k]?.dispose?.();
        }
        m.dispose?.();
      }
    }
  });

  return { root, clips, scale, doorGltf };
}
