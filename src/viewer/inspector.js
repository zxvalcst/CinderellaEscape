import * as THREE from 'three';

function round(n, d = 3) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return 'unknown';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Computes a world-space Box3 that accurately reflects the *current posed* vertices
 * of SkinnedMesh objects as well as regular Mesh objects.
 */
export function computePosedBox(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  let hasGeometry = false;

  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry?.attributes?.position) return;
    const pos = obj.geometry.attributes.position;
    if (obj.isSkinnedMesh && obj.skeleton) {
      obj.skeleton.update();
      const step = pos.count > 6000 ? Math.ceil(pos.count / 4000) : 1;
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i);
        obj.applyBoneTransform(i, v);
        v.applyMatrix4(obj.matrixWorld);
        box.expandByPoint(v);
        hasGeometry = true;
      }
    } else {
      obj.geometry.computeBoundingBox();
      if (obj.geometry.boundingBox) {
        const b = obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld);
        box.union(b);
        hasGeometry = true;
      }
    }
  });

  if (!hasGeometry) {
    box.makeEmpty();
  }
  return box;
}

function summarizeBox(box) {
  if (box.isEmpty()) return null;
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  return {
    min: [round(box.min.x), round(box.min.y), round(box.min.z)],
    max: [round(box.max.x), round(box.max.y), round(box.max.z)],
    size: [round(size.x), round(size.y), round(size.z)],
    center: [round(center.x), round(center.y), round(center.z)],
    groundOffsetY: round(box.min.y),
  };
}

export function inspectLoadedModel(loaded) {
  const { root, animations, entry, format, fileSize, warnings, animErrors } = loaded;
  root.updateMatrixWorld(true);

  const box = computePosedBox(root);
  const rawBox = new THREE.Box3().setFromObject(root);
  const nodesByName = new Map();
  const nodeNames = [];
  const allBones = [];
  const skinnedMeshes = [];
  const materials = new Set();
  const materialTypes = new Map();
  const textures = new Set();
  const brokenTextures = [];
  const unlitMaterials = [];
  const transparentMaterials = [];
  const zeroScaleNodes = [];

  let meshCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;

  root.traverse((obj) => {
    if (obj.name) {
      nodeNames.push(obj.name);
      if (!nodesByName.has(obj.name)) nodesByName.set(obj.name, []);
      nodesByName.get(obj.name).push(obj);
    }
    if (obj.scale.x === 0 || obj.scale.y === 0 || obj.scale.z === 0) {
      zeroScaleNodes.push(obj.name || obj.type);
    }
    if (obj.isBone) {
      allBones.push(obj);
    }
    if (obj.isMesh) {
      meshCount += 1;
      if (obj.isSkinnedMesh) skinnedMeshes.push(obj);
      const geom = obj.geometry;
      if (geom?.attributes?.position) {
        vertexCount += geom.attributes.position.count;
        triangleCount += geom.index
          ? Math.floor(geom.index.count / 3)
          : Math.floor(geom.attributes.position.count / 3);
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (!m || materials.has(m)) continue;
        materials.add(m);
        materialTypes.set(m.type, (materialTypes.get(m.type) ?? 0) + 1);
        if (m.type === 'MeshBasicMaterial') {
          unlitMaterials.push(m.name || '(unnamed)');
        }
        if (m.transparent || m.transmission > 0 || m.opacity < 1 || m.alphaTest > 0) {
          transparentMaterials.push({
            name: m.name || '(unnamed)',
            type: m.type,
            transparent: Boolean(m.transparent),
            opacity: m.opacity,
            alphaTest: m.alphaTest,
            transmission: m.transmission ?? 0,
          });
        }
        const texKeys = [
          'map',
          'normalMap',
          'roughnessMap',
          'metalnessMap',
          'emissiveMap',
          'aoMap',
          'alphaMap',
          'bumpMap',
          'specularMap',
        ];
        for (const k of texKeys) {
          const tex = m[k];
          if (tex?.isTexture && !textures.has(tex)) {
            textures.add(tex);
            const img = tex.image;
            if (!img || (img.width === 0 && img.height === 0)) {
              brokenTextures.push({
                material: m.name || '(unnamed)',
                slot: k,
                name: tex.name || '(unnamed)',
              });
            }
          }
        }
      }
    }
  });

  const textureList = [...textures].map((t) => ({
    name: t.name || '(unnamed)',
    width: t.image?.width ?? null,
    height: t.image?.height ?? null,
    colorSpace: t.colorSpace ?? null,
  }));
  const maxTexSize = textureList.reduce(
    (acc, t) => Math.max(acc, t.width ?? 0, t.height ?? 0),
    0
  );

  // Skeleton summary
  const uniqueBoneNames = [...new Set(allBones.map((b) => b.name))];
  const mixamoColonCount = uniqueBoneNames.filter((n) => n.startsWith('mixamorig:')).length;
  const mixamoPlainCount = uniqueBoneNames.filter(
    (n) => n.startsWith('mixamorig') && !n.startsWith('mixamorig:')
  ).length;
  const skeletonPrefix =
    mixamoColonCount > 0
      ? 'mixamorig:'
      : mixamoPlainCount > 0
        ? 'mixamorig'
        : uniqueBoneNames.length > 0
          ? 'custom'
          : 'none';

  const rootBones = allBones
    .filter((b) => !b.parent || !b.parent.isBone)
    .map((b) => b.name || '(unnamed)');

  // Check track binding & root motion for each animation clip
  const animationAudits = animations.map((clip) => auditClipBinding(root, clip));

  return {
    id: entry.id,
    label: entry.label,
    category: entry.category,
    url: entry.url,
    format,
    fileSize,
    fileSizeLabel: formatBytes(fileSize),
    rootScale: [round(root.scale.x, 4), round(root.scale.y, 4), round(root.scale.z, 4)],
    posedBounds: summarizeBox(box),
    rawBounds: summarizeBox(rawBox),
    meshCount,
    skinnedMeshCount: skinnedMeshes.length,
    vertexCount,
    triangleCount,
    materialCount: materials.size,
    materialTypes: Object.fromEntries(materialTypes),
    unlitMaterialCount: unlitMaterials.length,
    unlitMaterials: unlitMaterials.slice(0, 20),
    transparentMaterials: transparentMaterials.slice(0, 20),
    textureCount: textureList.length,
    maxTextureSize: maxTexSize,
    brokenTextures,
    boneCount: allBones.length,
    uniqueBoneCount: uniqueBoneNames.length,
    skeletonPrefix,
    rootBones,
    boneNames: uniqueBoneNames,
    zeroScaleNodes,
    animationCount: animations.length,
    animations: animationAudits,
    animErrors: animErrors ?? [],
    warnings: warnings ?? [],
    nodeCount: nodeNames.length,
  };
}

export function auditClipBinding(root, clip) {
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  mixer.update(0);

  const bindings = action._propertyBindings ?? [];
  const totalTracks = clip.tracks.length;
  let boundTracks = 0;
  const unmatchedTracks = [];

  for (let i = 0; i < clip.tracks.length; i++) {
    const track = clip.tracks[i];
    const binding = bindings[i];
    const resolved = binding?.binding;
    if (resolved && resolved.targetObject && resolved.resolvedProperty !== null) {
      boundTracks += 1;
    } else {
      const targetName = track.name.split('.')[0];
      // Check if node exists with sanitized name (Three.js PropertyBinding strips colons!)
      const sanitized = THREE.PropertyBinding.sanitizeNodeName(targetName);
      if (root.getObjectByName(targetName) || root.getObjectByName(sanitized)) {
        boundTracks += 1;
      } else {
        unmatchedTracks.push(track.name);
      }
    }
  }

  // Root motion check on hips / root position track
  let rootMotion = null;
  const posTrack = clip.tracks.find(
    (t) =>
      t.name.endsWith('.position') &&
      /hips|root|pelvis/i.test(t.name.split('.')[0])
  );
  if (posTrack && posTrack.values.length >= 6) {
    const v = posTrack.values;
    const n = v.length;
    const dx = v[n - 3] - v[0];
    const dy = v[n - 2] - v[1];
    const dz = v[n - 1] - v[2];
    const horizDist = Math.hypot(dx, dz);
    rootMotion = {
      track: posTrack.name,
      start: [round(v[0], 2), round(v[1], 2), round(v[2], 2)],
      end: [round(v[n - 3], 2), round(v[n - 2], 2), round(v[n - 1], 2)],
      delta: [round(dx, 2), round(dy, 2), round(dz, 2)],
      horizontalDistance: round(horizDist, 2),
      hasSignificantMotion: horizDist > 1.0,
    };
  }

  // Sample posed bbox at start/mid/end? Leave that for dedicated pose audit (faster).
  action.stop();
  mixer.uncacheRoot(root);

  return {
    name: clip.name,
    originalName: clip.userData?.originalName ?? clip.name,
    embedded: Boolean(clip.userData?.embedded),
    retargeted: Boolean(clip.userData?.retargeted),
    sourceUrl: clip.userData?.sourceUrl ?? null,
    duration: round(clip.duration, 4),
    totalTracks,
    boundTracks,
    unmatchedCount: unmatchedTracks.length,
    unmatchedTracks: unmatchedTracks.slice(0, 20),
    sampleTracks: clip.tracks.slice(0, 6).map((t) => t.name),
    rootMotion,
  };
}

/**
 * Sample a model's posed bounding box at several fractions of an animation clip.
 */
export function sampleClipBounds(root, clip, fractions = [0, 0.25, 0.5, 0.75, 1]) {
  const mixer = new THREE.AnimationMixer(root);
  const action = mixer.clipAction(clip);
  action.play();
  const samples = [];
  for (const f of fractions) {
    const t = Math.min(clip.duration * f, Math.max(0, clip.duration - 0.0001));
    mixer.setTime(t);
    root.updateMatrixWorld(true);
    samples.push({
      fraction: f,
      time: round(t, 3),
      bounds: summarizeBox(computePosedBox(root)),
    });
  }
  action.stop();
  mixer.uncacheRoot(root);
  return samples;
}
