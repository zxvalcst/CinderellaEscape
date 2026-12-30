import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MODEL_SCALES } from '../core/scales.js';

const loader = new GLTFLoader();

const DOOR_URL = './models/props/carriage/gold_pumpkin.glb';
const DRIVING_URL = './models/props/carriage/carriage_driving.glb';

/**
 * Loads gold_pumpkin.glb (which has BOTH Door_Left_* and Door_Right_* animated!)
 * and grafts the 4 real spinning Wheel_* meshes + Drive wheel tracks from
 * carriage_driving.glb onto it.
 *
 * Filters DoorsOpen/DoorsClose to Door_Left_* ONLY so the stair-facing side
 * (-Z when carriage faces -X) swings open for Cinderella's direct entry from
 * the stairs, while the fountain-facing side (+Z) stays closed to give a
 * clean golden oval window frame (matching reference shot 1:35).
 */
export async function loadUnifiedCarriage({ scale = MODEL_SCALES.carriage_door } = {}) {
  const [doorGltf, driveGltf] = await Promise.all([
    loader.loadAsync(DOOR_URL),
    loader.loadAsync(DRIVING_URL),
  ]);

  const root = doorGltf.scene;
  root.scale.setScalar(scale);

  // Attach the 4 real wheel meshes from carriage_driving.glb at exact matching local offsets
  const carriageNode = root.getObjectByName('Carriage') ?? root;
  const wheelNames = ['Wheel_Front_Left', 'Wheel_Front_Right', 'Wheel_Rear_Left', 'Wheel_Rear_Right'];
  const keptWheelObjs = [];
  for (const name of wheelNames) {
    const wheel = driveGltf.scene.getObjectByName(name);
    if (wheel) {
      carriageNode.add(wheel); // reparents preserving exact local translation/rotation/scale
      keptWheelObjs.push(wheel);
    }
  }

  const clips = [];
  for (const clip of doorGltf.animations ?? []) {
    const c = clip.clone();
    // Keep only Door_Left_* tracks so stairs-side doors open while fountain-side oval window stays closed
    if (/^Doors(Open|Close)$/i.test(c.name)) {
      const leftTracks = c.tracks.filter((t) => /^Door_Left_/i.test(t.name));
      if (leftTracks.length > 0) c.tracks = leftTracks;
    }
    c.userData = { ...(c.userData ?? {}), originalName: clip.name, sourceUrl: DOOR_URL };
    clips.push(c);
  }

  const rawDrive = (driveGltf.animations ?? []).find((c) => c.name === 'Drive');
  if (rawDrive) {
    // Keep only Wheel_* tracks (Sparkle_* & Suspension absent on gold_pumpkin.glb)
    const wheelTracks = rawDrive.tracks.filter((t) => /^Wheel_/i.test(t.name));
    const driveClip = rawDrive.clone();
    driveClip.tracks = wheelTracks;
    driveClip.userData = {
      ...(rawDrive.userData ?? {}),
      originalName: rawDrive.name,
      sourceUrl: DRIVING_URL,
      filteredTracks: rawDrive.tracks.length - wheelTracks.length,
    };
    clips.push(driveClip);
  }

  // Enable shadow casting & receiving across carriage + wheel meshes
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  // Dispose unused geometry/textures from driveGltf (skip reparented wheels!)
  const wheelSet = new Set(keptWheelObjs);
  driveGltf.scene.traverse((o) => {
    if (wheelSet.has(o)) return;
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
