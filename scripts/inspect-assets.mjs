import fs from 'node:fs';
import path from 'node:path';

const MODELS_DIR = path.resolve('public/models');

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (!entry.name.startsWith('.')) out.push(full);
  }
  return out.sort();
}

function getImageDimensions(buf, mimeType) {
  try {
    if (mimeType === 'image/png' && buf.length >= 24) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    if (mimeType === 'image/jpeg' && buf.length >= 4) {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) break;
        const marker = buf[i + 1];
        if (marker === 0xd8 || marker === 0xd9) {
          i += 2;
          continue;
        }
        const len = buf.readUInt16BE(i + 2);
        if (
          marker >= 0xc0 &&
          marker <= 0xcf &&
          marker !== 0xc4 &&
          marker !== 0xc8 &&
          marker !== 0xcc
        ) {
          return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
        }
        i += 2 + len;
      }
    }
    if (mimeType === 'image/webp' && buf.length >= 30) {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X') {
        return {
          width: 1 + buf.readUIntLE(24, 3),
          height: 1 + buf.readUIntLE(27, 3),
        };
      }
      if (chunk === 'VP8 ' && buf.length >= 30) {
        return {
          width: buf.readUInt16LE(26) & 0x3fff,
          height: buf.readUInt16LE(28) & 0x3fff,
        };
      }
      if (chunk === 'VP8L' && buf.length >= 25) {
        const b = buf.readUInt32LE(21);
        return {
          width: (b & 0x3fff) + 1,
          height: ((b >> 14) & 0x3fff) + 1,
        };
      }
    }
  } catch {
    return null;
  }
  return null;
}

function getTriangleCount(primitive, accessors) {
  if (primitive.mode !== undefined && primitive.mode !== 4) return 0;
  if (primitive.indices !== undefined) {
    return Math.floor((accessors[primitive.indices]?.count ?? 0) / 3);
  }
  const posIdx = primitive.attributes?.POSITION;
  if (posIdx !== undefined) {
    return Math.floor((accessors[posIdx]?.count ?? 0) / 3);
  }
  return 0;
}

function parseGlb(filePath) {
  const buf = fs.readFileSync(filePath);
  const magic = buf.readUInt32LE(0);
  if (magic !== 0x46546c67) {
    return { error: 'Not a valid GLB magic header' };
  }
  const version = buf.readUInt32LE(4);
  const length = buf.readUInt32LE(8);
  const jsonChunkLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  if (jsonChunkType !== 0x4e4f534a) {
    return { error: 'First chunk is not JSON' };
  }
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonChunkLen));
  const binHeaderOffset = 20 + jsonChunkLen;
  let binBuf = null;
  if (binHeaderOffset + 8 <= buf.length) {
    const binLen = buf.readUInt32LE(binHeaderOffset);
    const binType = buf.readUInt32LE(binHeaderOffset + 4);
    if (binType === 0x004e4942) {
      binBuf = buf.subarray(binHeaderOffset + 8, binHeaderOffset + 8 + binLen);
    }
  }

  const accessors = json.accessors ?? [];
  const meshes = json.meshes ?? [];
  const materials = json.materials ?? [];
  const images = json.images ?? [];
  const bufferViews = json.bufferViews ?? [];
  const nodes = json.nodes ?? [];
  const skins = json.skins ?? [];
  const animations = json.animations ?? [];

  let primitiveCount = 0;
  let vertexCount = 0;
  let triangleCount = 0;
  const usedExtensions = new Set(json.extensionsUsed ?? []);
  const requiredExtensions = new Set(json.extensionsRequired ?? []);

  for (const mesh of meshes) {
    for (const prim of mesh.primitives ?? []) {
      primitiveCount += 1;
      const posIdx = prim.attributes?.POSITION;
      if (posIdx !== undefined) vertexCount += accessors[posIdx]?.count ?? 0;
      triangleCount += getTriangleCount(prim, accessors);
    }
  }

  const imageDetails = images.map((img, i) => {
    let bytes = 0;
    let dims = null;
    if (img.bufferView !== undefined && binBuf) {
      const bv = bufferViews[img.bufferView];
      const start = bv.byteOffset ?? 0;
      bytes = bv.byteLength ?? 0;
      dims = getImageDimensions(binBuf.subarray(start, start + bytes), img.mimeType);
    }
    return {
      index: i,
      name: img.name ?? null,
      uri: img.uri ?? null,
      mimeType: img.mimeType ?? 'unknown',
      bytes,
      width: dims?.width ?? null,
      height: dims?.height ?? null,
    };
  });

  const materialSummary = materials.map((m, i) => ({
    index: i,
    name: m.name ?? `(unnamed ${i})`,
    alphaMode: m.alphaMode ?? 'OPAQUE',
    doubleSided: Boolean(m.doubleSided),
    hasTransmission: Boolean(m.extensions?.KHR_materials_transmission),
    hasIridescence: Boolean(m.extensions?.KHR_materials_iridescence),
    hasBaseColorTex: m.pbrMetallicRoughness?.baseColorTexture !== undefined,
    hasNormalTex: m.normalTexture !== undefined,
    metallic: m.pbrMetallicRoughness?.metallicFactor ?? 1,
    roughness: m.pbrMetallicRoughness?.roughnessFactor ?? 1,
  }));

  const skinSummary = skins.map((s, i) => {
    const joints = s.joints ?? [];
    const jointNames = joints.map((j) => nodes[j]?.name ?? `node_${j}`);
    return {
      index: i,
      name: s.name ?? `(unnamed ${i})`,
      jointCount: joints.length,
      rootNode: s.skeleton !== undefined ? (nodes[s.skeleton]?.name ?? `node_${s.skeleton}`) : jointNames[0] ?? null,
      sampleJoints: jointNames.slice(0, 12),
    };
  });

  const animationSummary = animations.map((a, i) => {
    let maxTime = 0;
    for (const s of a.samplers ?? []) {
      const inp = accessors[s.input];
      if (inp?.max && inp.max[0] > maxTime) maxTime = inp.max[0];
    }
    const targetPaths = [...new Set((a.channels ?? []).map((c) => c.target?.path).filter(Boolean))];
    return {
      index: i,
      name: a.name ?? `(unnamed ${i})`,
      duration: Number(maxTime.toFixed(4)),
      channelCount: (a.channels ?? []).length,
      samplerCount: (a.samplers ?? []).length,
      targetPaths,
    };
  });

  const keywordRegex = /door|wheel|fountain|stair|step|gate|carpet|arch|window|wall|floor|ground|lamp|torch|horse|carriage|pumpkin|slipper|shoe|water|glass|rider|soldier|seat|cabin/i;
  const interestingNodes = nodes
    .map((n, idx) => ({ idx, name: n.name }))
    .filter((n) => n.name && keywordRegex.test(n.name))
    .slice(0, 80);

  return {
    format: 'GLB',
    version,
    byteLength: buf.length,
    declaredLength: length,
    generator: json.asset?.generator ?? null,
    extensionsUsed: [...usedExtensions],
    extensionsRequired: [...requiredExtensions],
    meshCount: meshes.length,
    primitiveCount,
    nodeCount: nodes.length,
    vertexCount,
    triangleCount,
    materialCount: materials.length,
    textureCount: (json.textures ?? []).length,
    imageCount: images.length,
    externalImageRefs: imageDetails.filter((img) => img.uri && !img.uri.startsWith('data:')),
    imageDetails,
    materialSummary,
    skinSummary,
    animationSummary,
    interestingNodes,
    topLevelNodes: (json.scenes?.[json.scene ?? 0]?.nodes ?? []).map((i) => nodes[i]?.name ?? `node_${i}`),
  };
}

function parseFbxHeader(filePath) {
  const buf = fs.readFileSync(filePath);
  const sig = buf.toString('ascii', 0, 21);
  const isBinary = sig.startsWith('Kaydara FBX Binary');
  const version = isBinary ? buf.readUInt32LE(23) : null;
  const textSample = isBinary ? buf.toString('latin1') : buf.toString('utf8');
  const hasTake001 = textSample.includes('mixamo.com') || textSample.includes('Take 001');
  const hasMixamoRig = textSample.includes('mixamorig');
  const hasMixamoColon = textSample.includes('mixamorig:');
  const hasEmbeddedMedia = textSample.includes('Embedded') || textSample.includes('Video');
  const texturePaths = [];
  const texRe = /[A-Za-z0-9_\-./\\ ]+\.(?:png|jpe?g|tga|bmp|tiff?)/gi;
  const matches = new Set();
  let m;
  while ((m = texRe.exec(textSample)) !== null && matches.size < 20) {
    matches.add(m[0].trim());
  }
  texturePaths.push(...matches);

  return {
    format: isBinary ? 'FBX-Binary' : 'FBX-ASCII',
    version,
    byteLength: buf.length,
    hasTake001,
    hasMixamoRig,
    hasMixamoColon,
    hasEmbeddedMedia,
    texturePathHints: texturePaths,
  };
}

const files = walk(MODELS_DIR);
const report = {
  generatedAt: new Date().toISOString(),
  totalFiles: files.length,
  totalBytes: 0,
  assets: [],
};

for (const file of files) {
  const rel = path.relative(path.resolve('public'), file).replace(/\\/g, '/');
  const stat = fs.statSync(file);
  report.totalBytes += stat.size;
  const ext = path.extname(file).toLowerCase();
  if (ext === '.glb') {
    report.assets.push({ file: rel, sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)), ...parseGlb(file) });
  } else if (ext === '.fbx') {
    report.assets.push({ file: rel, sizeMB: Number((stat.size / (1024 * 1024)).toFixed(2)), ...parseFbxHeader(file) });
  }
}

const outPath = path.resolve('scripts/static-asset-report.json');
fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

console.log(`Inspected ${report.totalFiles} files (${(report.totalBytes / (1024 * 1024)).toFixed(2)} MB)`);
console.log(`Saved full JSON to ${path.relative(process.cwd(), outPath)}\n`);

for (const a of report.assets) {
  if (a.format === 'GLB') {
    const extReq = a.extensionsRequired.length ? ` | REQ_EXT: ${a.extensionsRequired.join(', ')}` : '';
    const extImg = a.externalImageRefs.length ? ` | EXT_IMGS: ${a.externalImageRefs.length}` : '';
    const anims = a.animationSummary.map((x) => `${x.name} (${x.duration}s)`).join(', ') || 'none';
    const maxTex = a.imageDetails.reduce((acc, x) => Math.max(acc, x.width ?? 0, x.height ?? 0), 0);
    console.log(
      `[GLB] ${a.file} | ${a.sizeMB} MB | meshes=${a.meshCount} tris=${a.triangleCount.toLocaleString()} verts=${a.vertexCount.toLocaleString()} | imgs=${a.imageCount} (max ${maxTex}px) | skins=${a.skinSummary.length} | anims=[${anims}]${extReq}${extImg}`
    );
  } else {
    console.log(
      `[${a.format} v${a.version}] ${a.file} | ${a.sizeMB} MB | mixamo=${a.hasMixamoRig} colon=${a.hasMixamoColon} | texHints=${a.texturePathHints.length}`
    );
  }
}
