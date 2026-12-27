import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { clipNameFromUrl } from './assetManifest.js';
import { needsRetarget, retargetClip } from '../actors/retarget.js';

const gltfLoader = new GLTFLoader();
const fbxLoader = new FBXLoader();

async function fetchFileSize(url) {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    const len = res.headers.get('content-length');
    return len ? Number(len) : null;
  } catch {
    return null;
  }
}

export function loadMixamoClip(url) {
  const clipName = clipNameFromUrl(url);
  return new Promise((resolve, reject) => {
    fbxLoader.load(
      url,
      (fbx) => {
        const rawClips = fbx.animations ?? [];
        if (rawClips.length === 0) {
          reject(new Error(`No animation clips found in ${url}`));
          return;
        }
        const clip = rawClips[0].clone();
        clip.userData = {
          ...(clip.userData ?? {}),
          originalName: clip.name || '(unnamed)',
          sourceUrl: url,
          sourceClipCount: rawClips.length,
        };
        clip.name = clipName;
        resolve({ clip, fbx });
      },
      undefined,
      (err) => reject(err)
    );
  });
}

export async function loadModel(entry, { onProgress, loadExternalAnims = true } = {}) {
  const warnings = [];
  const fileSize = await fetchFileSize(entry.url);

  if (entry.format === 'glb') {
    const gltf = await new Promise((resolve, reject) => {
      gltfLoader.load(entry.url, resolve, onProgress, reject);
    });
    const animations = (gltf.animations ?? []).map((clip) => {
      const c = clip.clone();
      c.userData = {
        ...(c.userData ?? {}),
        originalName: clip.name || '(unnamed)',
        sourceUrl: entry.url,
      };
      return c;
    });
    return {
      entry,
      root: gltf.scene,
      animations,
      format: 'glb',
      fileSize,
      warnings,
      animErrors: [],
      raw: gltf,
    };
  }

  if (entry.format === 'fbx') {
    const root = await new Promise((resolve, reject) => {
      fbxLoader.load(entry.url, resolve, onProgress, reject);
    });

    const animations = [];
    const animErrors = [];

    // Capture embedded clips if any (usually T-pose / Take 001 on Mixamo models)
    for (const embedded of root.animations ?? []) {
      const c = embedded.clone();
      c.userData = {
        ...(c.userData ?? {}),
        originalName: embedded.name || '(unnamed)',
        sourceUrl: entry.url,
        embedded: true,
      };
      c.name = `embedded_${(embedded.name || 'clip').replace(/[^a-zA-Z0-9_-]+/g, '_')}`;
      animations.push(c);
    }

    if (loadExternalAnims && entry.animationUrls?.length) {
      for (const animUrl of entry.animationUrls) {
        try {
          const { clip, fbx } = await loadMixamoClip(animUrl);
          animations.push(needsRetarget(root, fbx) ? retargetClip(root, fbx, clip) : clip);
        } catch (err) {
          animErrors.push({ url: animUrl, message: String(err?.message ?? err) });
          warnings.push(`Failed to load animation ${animUrl}: ${err?.message ?? err}`);
        }
      }
    }

    return {
      entry,
      root,
      animations,
      format: 'fbx',
      fileSize,
      warnings,
      animErrors,
      raw: root,
    };
  }

  throw new Error(`Unsupported format: ${entry.format}`);
}