/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Scene3DObject, SceneGroup, PrimitiveType } from '../types.ts';
import { generateMeshTriangles } from './softwareRenderer.ts';

/**
 * Converts Euler degrees [X, Y, Z] to Quaternion [x, y, z, w]
 */
function eulerDegToQuaternion(rx: number, ry: number, rz: number): [number, number, number, number] {
  const radX = (rx * Math.PI) / 360;
  const radY = (ry * Math.PI) / 360;
  const radZ = (rz * Math.PI) / 360;

  const c1 = Math.cos(radX), s1 = Math.sin(radX);
  const c2 = Math.cos(radY), s2 = Math.sin(radY);
  const c3 = Math.cos(radZ), s3 = Math.sin(radZ);

  const x = s1 * c2 * c3 + c1 * s2 * s3;
  const y = c1 * s2 * c3 - s1 * c2 * s3;
  const z = c1 * c2 * s3 + s1 * s2 * c3;
  const w = c1 * c2 * c3 - s1 * s2 * s3;

  return [Math.round(x * 10000) / 10000, Math.round(y * 10000) / 10000, Math.round(z * 10000) / 10000, Math.round(w * 10000) / 10000];
}

/**
 * Converts Quaternion [x, y, z, w] to Euler degrees [X, Y, Z]
 */
function quaternionToEulerDeg(x: number, y: number, z: number, w: number): [number, number, number] {
  const sinr_cosp = 2 * (w * x + y * z);
  const cosr_cosp = 1 - 2 * (x * x + y * y);
  const roll = Math.atan2(sinr_cosp, cosr_cosp);

  const sinp = 2 * (w * y - z * x);
  let pitch = 0;
  if (Math.abs(sinp) >= 1) {
    pitch = Math.sign(sinp) * (Math.PI / 2);
  } else {
    pitch = Math.asin(sinp);
  }

  const siny_cosp = 2 * (w * z + x * y);
  const cosy_cosp = 1 - 2 * (y * y + z * z);
  const yaw = Math.atan2(siny_cosp, cosy_cosp);

  const round = (val: number) => Math.round((val * 180 / Math.PI) * 100) / 100;
  return [round(roll), round(pitch), round(yaw)];
}

function hexToRgb01(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  let r = 99, g = 102, b = 241;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length >= 6) {
    r = parseInt(clean.substring(0, 2), 16);
    g = parseInt(clean.substring(2, 4), 16);
    b = parseInt(clean.substring(4, 6), 16);
  }
  return [Math.round((r / 255) * 1000) / 1000, Math.round((g / 255) * 1000) / 1000, Math.round((b / 255) * 1000) / 1000];
}

function rgb01ToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) => {
    const clamped = Math.max(0, Math.min(255, Math.round(n * 255)));
    return clamped.toString(16).padStart(2, '0');
  };
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function safeSlug(raw: string, fallback = 'item'): string {
  const s = String(raw || '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return s || fallback;
}

function parseDataUrlMeta(dataUrl?: string): { mimeType: string; ext: string } | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const match = dataUrl.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,/i);
  if (!match) return null;
  const rawMime = match[1].toLowerCase();
  const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = mimeType === 'image/jpeg' ? 'jpg' : mimeType === 'image/webp' ? 'webp' : 'png';
  return { mimeType, ext };
}

export interface ExportedTextureFile {
  filename: string;
  mimeType: string;
  dataUrl: string;
}

/**
 * Generates companion Wavefront MTL material library with PBR factors and texture maps
 */
export function exportSceneToMtl(objects: Scene3DObject[]): {
  mtl: string;
  textures: ExportedTextureFile[];
} {
  const lines: string[] = [
    '# Wavefront MTL Material Library',
    '# Exported by MCP 3D Scene Server',
    '',
  ];

  const textures: ExportedTextureFile[] = [];
  const dataUrlToFilename = new Map<string, string>();

  const registerTexture = (dataUrl: string, baseLabel: string): string | null => {
    const info = parseDataUrlMeta(dataUrl);
    if (!info) return null;
    const existing = dataUrlToFilename.get(dataUrl);
    if (existing) return existing;
    const filename = `${safeSlug(baseLabel, 'texture')}_${textures.length + 1}.${info.ext}`;
    dataUrlToFilename.set(dataUrl, filename);
    textures.push({ filename, mimeType: info.mimeType, dataUrl });
    return filename;
  };

  for (const obj of objects) {
    const matName = `mat_${safeSlug(obj.id, 'obj')}`;
    const [r, g, b] = hexToRgb01(obj.color || '#6366f1');
    const roughness = Math.max(0, Math.min(1, Number(obj.roughness ?? 0.3)));
    const metalness = Math.max(0, Math.min(1, Number(obj.metalness ?? 0.2)));
    const ns = Math.round((1 - roughness) * (1 - roughness) * 900) + 1;
    const spec = Math.round((0.04 + 0.96 * metalness * (1 - roughness * 0.5)) * 1000) / 1000;
    const [repU, repV] = Array.isArray(obj.textureRepeat) && obj.textureRepeat.length === 2
      ? [Number(obj.textureRepeat[0]) || 1, Number(obj.textureRepeat[1]) || 1]
      : [1, 1];

    lines.push(`newmtl ${matName}`);
    lines.push(`# Object: ${obj.name}`);
    lines.push(`Ka 0.1000 0.1000 0.1000`);
    lines.push(`Kd ${r.toFixed(4)} ${g.toFixed(4)} ${b.toFixed(4)}`);
    lines.push(`Ks ${spec.toFixed(4)} ${spec.toFixed(4)} ${spec.toFixed(4)}`);
    lines.push(`Ns ${ns}`);
    lines.push(`Pr ${roughness.toFixed(4)}`);
    lines.push(`Pm ${metalness.toFixed(4)}`);
    lines.push(`d 1.0`);
    lines.push(`illum 2`);

    if (obj.textureDataUrl) {
      const texFile = registerTexture(obj.textureDataUrl, obj.textureName || `${obj.name}_albedo`);
      if (texFile) {
        const scalePrefix = (repU !== 1 || repV !== 1) ? `-s ${repU.toFixed(3)} ${repV.toFixed(3)} 1 ` : '';
        lines.push(`map_Kd ${scalePrefix}${texFile}`);
      }
    }
    if (obj.bumpMapDataUrl) {
      const bumpFile = registerTexture(obj.bumpMapDataUrl, `${obj.textureName || obj.name}_bump`);
      if (bumpFile) {
        const bumpAmt = Math.max(0, Math.min(1, Number(obj.bumpScale ?? 0.05)));
        const scalePrefix = (repU !== 1 || repV !== 1) ? `-s ${repU.toFixed(3)} ${repV.toFixed(3)} 1 ` : '';
        lines.push(`bump -bm ${bumpAmt.toFixed(4)} ${scalePrefix}${bumpFile}`);
      }
    }

    lines.push('');
  }

  return { mtl: lines.join('\n'), textures };
}

/**
 * Exports current scene objects to Wavefront OBJ format with UVs, normals, and MTL references
 */
export function exportSceneToObj(objects: Scene3DObject[], mtlFilename = 'scene.mtl'): string {
  const lines: string[] = [
    '# Wavefront OBJ File',
    '# Exported by MCP 3D Scene Server',
    `# Object count: ${objects.length}`,
    `# Units: Y-Up, X-Right, Z-Forward`,
    `mtllib ${mtlFilename}`,
    '',
  ];

  let vertexOffset = 1;
  let uvOffset = 1;
  let normalOffset = 1;

  for (const obj of objects) {
    const matName = `mat_${safeSlug(obj.id, 'obj')}`;
    const [repU, repV] = Array.isArray(obj.textureRepeat) && obj.textureRepeat.length === 2
      ? [Number(obj.textureRepeat[0]) || 1, Number(obj.textureRepeat[1]) || 1]
      : [1, 1];

    lines.push(`o ${safeSlug(obj.name, obj.id)}`);
    lines.push(`# ID: ${obj.id}`);
    lines.push(`# Type: ${obj.type}`);
    lines.push(`# Color: ${obj.color}`);
    lines.push(`# Roughness: ${obj.roughness}, Metalness: ${obj.metalness}`);
    if (obj.textureName) lines.push(`# Texture: ${obj.textureName}`);
    if (obj.textureDataUrl) lines.push(`# TextureRepeat: [${repU}, ${repV}]`);
    lines.push(`usemtl ${matName}`);

    const triangles = generateMeshTriangles(obj);
    const vLines: string[] = [];
    const vtLines: string[] = [];
    const vnLines: string[] = [];
    const fLines: string[] = [];

    let localVCount = 0;

    for (const tri of triangles) {
      const p1 = tri.p1, p2 = tri.p2, p3 = tri.p3;
      const uv1 = tri.uv1 || { u: 0, v: 0 };
      const uv2 = tri.uv2 || { u: 1, v: 0 };
      const uv3 = tri.uv3 || { u: 0.5, v: 1 };

      vLines.push(`v ${p1.x.toFixed(4)} ${p1.y.toFixed(4)} ${p1.z.toFixed(4)}`);
      vLines.push(`v ${p2.x.toFixed(4)} ${p2.y.toFixed(4)} ${p2.z.toFixed(4)}`);
      vLines.push(`v ${p3.x.toFixed(4)} ${p3.y.toFixed(4)} ${p3.z.toFixed(4)}`);

      vtLines.push(`vt ${(uv1.u * repU).toFixed(4)} ${(uv1.v * repV).toFixed(4)}`);
      vtLines.push(`vt ${(uv2.u * repU).toFixed(4)} ${(uv2.v * repV).toFixed(4)}`);
      vtLines.push(`vt ${(uv3.u * repU).toFixed(4)} ${(uv3.v * repV).toFixed(4)}`);

      const ax = p2.x - p1.x, ay = p2.y - p1.y, az = p2.z - p1.z;
      const bx = p3.x - p1.x, by = p3.y - p1.y, bz = p3.z - p1.z;
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const nlen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nlen; ny /= nlen; nz /= nlen;

      vnLines.push(`vn ${nx.toFixed(4)} ${ny.toFixed(4)} ${nz.toFixed(4)}`);

      const i1 = vertexOffset + localVCount;
      const i2 = vertexOffset + localVCount + 1;
      const i3 = vertexOffset + localVCount + 2;
      const t1 = uvOffset + localVCount;
      const t2 = uvOffset + localVCount + 1;
      const t3 = uvOffset + localVCount + 2;
      const normIdx = normalOffset + Math.floor(localVCount / 3);

      fLines.push(`f ${i1}/${t1}/${normIdx} ${i2}/${t2}/${normIdx} ${i3}/${t3}/${normIdx}`);
      localVCount += 3;
    }

    lines.push(...vLines);
    lines.push(...vtLines);
    lines.push(...vnLines);
    lines.push(...fLines);
    lines.push('');

    vertexOffset += localVCount;
    uvOffset += localVCount;
    normalOffset += triangles.length;
  }

  return lines.join('\n');
}

/**
 * Exports current scene objects to glTF 2.0 JSON format with real meshes, UVs, normals, and embedded textures
 */
export function exportSceneToGltf(objects: Scene3DObject[], groups: SceneGroup[] = []): object {
  const nodes: any[] = [];
  const meshes: any[] = [];
  const materials: any[] = [];
  const accessors: any[] = [];
  const bufferViews: any[] = [];
  const buffers: any[] = [];
  const images: any[] = [];
  const textures: any[] = [];
  const dataUrlToTexIndex = new Map<string, number>();

  const getOrAddTexture = (dataUrl: string, texName: string): number | null => {
    const info = parseDataUrlMeta(dataUrl);
    if (!info) return null;
    const existing = dataUrlToTexIndex.get(dataUrl);
    if (existing !== undefined) return existing;

    const imageIdx = images.length;
    images.push({
      name: texName,
      mimeType: info.mimeType,
      uri: dataUrl,
    });
    const texIdx = textures.length;
    textures.push({
      name: texName,
      sampler: 0,
      source: imageIdx,
    });
    dataUrlToTexIndex.set(dataUrl, texIdx);
    return texIdx;
  };

  // Binary buffer aggregation
  const bufferParts: Buffer[] = [];
  let currentByteOffset = 0;

  function appendBufferData(data: Buffer): { byteOffset: number; byteLength: number } {
    const padding = (4 - (data.length % 4)) % 4;
    const padded = padding > 0 ? Buffer.concat([data, Buffer.alloc(padding)]) : data;
    const offset = currentByteOffset;
    bufferParts.push(padded);
    currentByteOffset += padded.length;
    return { byteOffset: offset, byteLength: data.length };
  }

  objects.forEach((obj, idx) => {
    const rgb = hexToRgb01(obj.color || '#6366f1');
    const [repU, repV] = Array.isArray(obj.textureRepeat) && obj.textureRepeat.length === 2
      ? [Number(obj.textureRepeat[0]) || 1, Number(obj.textureRepeat[1]) || 1]
      : [1, 1];

    const pbr: any = {
      baseColorFactor: [rgb[0], rgb[1], rgb[2], 1.0],
      metallicFactor: Math.max(0, Math.min(1, Number(obj.metalness ?? 0.2))),
      roughnessFactor: Math.max(0, Math.min(1, Number(obj.roughness ?? 0.3))),
    };

    const matExtras: any = {};
    if (obj.textureDataUrl) {
      const texIdx = getOrAddTexture(obj.textureDataUrl, obj.textureName || `${obj.name}_albedo`);
      if (texIdx !== null) {
        pbr.baseColorTexture = { index: texIdx, texCoord: 0 };
        matExtras.textureName = obj.textureName || undefined;
        matExtras.textureRepeat = [repU, repV];
      }
    }
    if (obj.bumpMapDataUrl) {
      const bumpIdx = getOrAddTexture(obj.bumpMapDataUrl, `${obj.textureName || obj.name}_bump`);
      if (bumpIdx !== null) {
        matExtras.bumpTextureIndex = bumpIdx;
        matExtras.bumpScale = Math.max(0, Math.min(1, Number(obj.bumpScale ?? 0.05)));
      }
    }

    const materialEntry: any = {
      name: `mat_${obj.name}`,
      pbrMetallicRoughness: pbr,
      doubleSided: true,
    };
    if (Object.keys(matExtras).length > 0) materialEntry.extras = matExtras;
    materials.push(materialEntry);

    const triangles = generateMeshTriangles(obj);
    const vertCount = triangles.length * 3;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const useUint32 = vertCount > 65535;
    const indices = useUint32 ? new Uint32Array(vertCount) : new Uint16Array(vertCount);

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    triangles.forEach((tri, tIdx) => {
      const pts = [tri.p1, tri.p2, tri.p3];
      const triUvs = [
        tri.uv1 || { u: 0, v: 0 },
        tri.uv2 || { u: 1, v: 0 },
        tri.uv3 || { u: 0.5, v: 1 },
      ];
      const ax = tri.p2.x - tri.p1.x, ay = tri.p2.y - tri.p1.y, az = tri.p2.z - tri.p1.z;
      const bx = tri.p3.x - tri.p1.x, by = tri.p3.y - tri.p1.y, bz = tri.p3.z - tri.p1.z;
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const nlen = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      nx /= nlen; ny /= nlen; nz /= nlen;

      for (let p = 0; p < 3; p++) {
        const vIdx = tIdx * 3 + p;
        const pt = pts[p];
        const uv = triUvs[p];

        positions[vIdx * 3] = pt.x;
        positions[vIdx * 3 + 1] = pt.y;
        positions[vIdx * 3 + 2] = pt.z;

        normals[vIdx * 3] = nx;
        normals[vIdx * 3 + 1] = ny;
        normals[vIdx * 3 + 2] = nz;

        // glTF UV origin is top-left, so invert V relative to bottom-left OBJ UVs
        uvs[vIdx * 2] = uv.u * repU;
        uvs[vIdx * 2 + 1] = (1 - uv.v) * repV;

        indices[vIdx] = vIdx;

        if (pt.x < minX) minX = pt.x; if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y; if (pt.y > maxY) maxY = pt.y;
        if (pt.z < minZ) minZ = pt.z; if (pt.z > maxZ) maxZ = pt.z;
      }
    });

    if (!Number.isFinite(minX)) { minX = minY = minZ = 0; maxX = maxY = maxZ = 0; }

    // 1. Position BufferView & Accessor
    const posBuf = Buffer.from(positions.buffer);
    const posLocation = appendBufferData(posBuf);
    const posViewIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: posLocation.byteOffset,
      byteLength: posLocation.byteLength,
      target: 34962,
    });
    const posAccessorIdx = accessors.length;
    accessors.push({
      bufferView: posViewIdx,
      byteOffset: 0,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
      min: [minX, minY, minZ],
      max: [maxX, maxY, maxZ],
    });

    // 2. Normal BufferView & Accessor
    const normBuf = Buffer.from(normals.buffer);
    const normLocation = appendBufferData(normBuf);
    const normViewIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: normLocation.byteOffset,
      byteLength: normLocation.byteLength,
      target: 34962,
    });
    const normAccessorIdx = accessors.length;
    accessors.push({
      bufferView: normViewIdx,
      byteOffset: 0,
      componentType: 5126,
      count: vertCount,
      type: 'VEC3',
      min: [-1, -1, -1],
      max: [1, 1, 1],
    });

    // 3. UV (TEXCOORD_0) BufferView & Accessor
    const uvBuf = Buffer.from(uvs.buffer);
    const uvLocation = appendBufferData(uvBuf);
    const uvViewIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: uvLocation.byteOffset,
      byteLength: uvLocation.byteLength,
      target: 34962,
    });
    const uvAccessorIdx = accessors.length;
    accessors.push({
      bufferView: uvViewIdx,
      byteOffset: 0,
      componentType: 5126,
      count: vertCount,
      type: 'VEC2',
    });

    // 4. Index BufferView & Accessor
    const indBuf = Buffer.from(indices.buffer);
    const indLocation = appendBufferData(indBuf);
    const indViewIdx = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: indLocation.byteOffset,
      byteLength: indLocation.byteLength,
      target: 34963,
    });
    const indAccessorIdx = accessors.length;
    accessors.push({
      bufferView: indViewIdx,
      byteOffset: 0,
      componentType: useUint32 ? 5125 : 5123,
      count: vertCount,
      type: 'SCALAR',
      min: [0],
      max: [Math.max(0, vertCount - 1)],
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: obj.name,
      primitives: [
        {
          attributes: {
            POSITION: posAccessorIdx,
            NORMAL: normAccessorIdx,
            TEXCOORD_0: uvAccessorIdx,
          },
          indices: indAccessorIdx,
          material: idx,
          mode: 4,
        },
      ],
    });

    nodes.push({
      name: obj.name,
      mesh: meshIdx,
      extras: {
        id: obj.id,
        type: obj.type,
        color: obj.color,
        wireframe: obj.wireframe,
        groupId: obj.groupId,
        originalPosition: obj.position,
        originalRotation: obj.rotation,
        originalScale: obj.scale,
      },
    });
  });

  const fullBuffer = Buffer.concat(bufferParts);
  const base64Uri = `data:application/octet-stream;base64,${fullBuffer.toString('base64')}`;
  buffers.push({
    byteLength: fullBuffer.length,
    uri: base64Uri,
  });

  const gltf: any = {
    asset: {
      version: '2.0',
      generator: 'MCP 3D Scene Server',
    },
    scene: 0,
    scenes: [
      {
        name: 'Scene',
        nodes: nodes.map((_, i) => i),
      },
    ],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers,
    extras: {
      mcpSceneVersion: '2.0',
      objects,
      groups,
    },
  };

  if (textures.length > 0) {
    gltf.samplers = [
      {
        magFilter: 9729, // LINEAR
        minFilter: 9987, // LINEAR_MIPMAP_LINEAR
        wrapS: 10497, // REPEAT
        wrapT: 10497, // REPEAT
      },
    ];
    gltf.images = images;
    gltf.textures = textures;
  }

  return gltf;
}

/**
 * Imports Wavefront OBJ text and converts objects into Scene3DObjects
 */
export function importObjToScene(objContent: string): {
  objects: Scene3DObject[];
  stats: { objectCount: number; vertexCount: number; faceCount: number };
} {
  const lines = objContent.split(/\r?\n/);
  const rawVertices: [number, number, number][] = [];

  interface ParsedObjGroup {
    name: string;
    vertexIndices: number[];
    faceCount: number;
    color?: string;
  }

  const parsedGroups: ParsedObjGroup[] = [];
  let currentGroup: ParsedObjGroup = {
    name: 'Imported Mesh',
    vertexIndices: [],
    faceCount: 0,
  };

  const palette = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#e11d48', '#84cc16'];
  let paletteIdx = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      // Check for color metadata in comments
      const colorMatch = trimmed.match(/color[:=]\s*(#[0-9a-fA-F]{3,6})/i);
      if (colorMatch) {
        currentGroup.color = colorMatch[1];
      }
      continue;
    }

    const parts = trimmed.split(/\s+/);
    const cmd = parts[0];

    if (cmd === 'o' || cmd === 'g') {
      const name = parts.slice(1).join(' ').trim() || `Mesh_${parsedGroups.length + 1}`;
      if (currentGroup.vertexIndices.length > 0) {
        parsedGroups.push(currentGroup);
      }
      currentGroup = {
        name,
        vertexIndices: [],
        faceCount: 0,
        color: palette[paletteIdx++ % palette.length],
      };
    } else if (cmd === 'v') {
      const x = parseFloat(parts[1]) || 0;
      const y = parseFloat(parts[2]) || 0;
      const z = parseFloat(parts[3]) || 0;
      rawVertices.push([x, y, z]);
    } else if (cmd === 'f') {
      currentGroup.faceCount++;
      for (let i = 1; i < parts.length; i++) {
        const seg = parts[i].split('/')[0];
        const vIdx = parseInt(seg, 10);
        if (!isNaN(vIdx)) {
          // OBJ indices are 1-based; negative indices are relative
          const absIdx = vIdx > 0 ? vIdx - 1 : rawVertices.length + vIdx;
          if (absIdx >= 0 && absIdx < rawVertices.length) {
            currentGroup.vertexIndices.push(absIdx);
          }
        }
      }
    }
  }

  if (currentGroup.vertexIndices.length > 0 || parsedGroups.length === 0) {
    parsedGroups.push(currentGroup);
  }

  const createdObjects: Scene3DObject[] = [];

  for (const grp of parsedGroups) {
    if (grp.vertexIndices.length === 0) continue;

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (const vIdx of grp.vertexIndices) {
      const [x, y, z] = rawVertices[vIdx];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const sizeX = Math.max(0.2, maxX - minX);
    const sizeY = Math.max(0.2, maxY - minY);
    const sizeZ = Math.max(0.2, maxZ - minZ);

    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;
    const centerZ = (minZ + maxZ) / 2;

    // Detect primitive shape type heuristics
    let primitiveType: PrimitiveType = 'box';
    const lowerName = grp.name.toLowerCase();
    if (lowerName.includes('sphere') || lowerName.includes('ball')) primitiveType = 'sphere';
    else if (lowerName.includes('capsule')) primitiveType = 'capsule';
    else if (lowerName.includes('cylinder') || lowerName.includes('pole')) primitiveType = 'cylinder';
    else if (lowerName.includes('cone')) primitiveType = 'cone';
    else if (lowerName.includes('pyramid')) primitiveType = 'pyramid';
    else if (lowerName.includes('torus') || lowerName.includes('ring')) primitiveType = 'torus';
    else if (lowerName.includes('plane') || lowerName.includes('floor')) primitiveType = 'plane';
    else if (lowerName.includes('tube') || lowerName.includes('curve') || lowerName.includes('antler')) primitiveType = 'curved_tube';

    const round = (n: number) => Math.round(n * 100) / 100;

    const newObj: Scene3DObject = {
      id: 'obj-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
      name: grp.name.replace(/_/g, ' '),
      type: primitiveType,
      position: [round(centerX), round(centerY), round(centerZ)],
      rotation: [0, 0, 0],
      scale: [round(sizeX), round(sizeY), round(sizeZ)],
      color: grp.color || palette[paletteIdx++ % palette.length],
      wireframe: false,
      roughness: 0.3,
      metalness: 0.2,
    };

    createdObjects.push(newObj);
  }

  const totalFaces = parsedGroups.reduce((acc, g) => acc + g.faceCount, 0);

  return {
    objects: createdObjects,
    stats: {
      objectCount: createdObjects.length,
      vertexCount: rawVertices.length,
      faceCount: totalFaces,
    },
  };
}

/**
 * Imports glTF 2.0 JSON or text and extracts Scene3DObjects and groups
 */
export function importGltfToScene(gltfInput: string | object): {
  objects: Scene3DObject[];
  groups: SceneGroup[];
  stats: { objectCount: number };
} {
  const gltf = typeof gltfInput === 'string' ? JSON.parse(gltfInput) : gltfInput;

  // 1. Direct restore from MCP extras if available
  if (gltf.extras && Array.isArray(gltf.extras.objects) && gltf.extras.objects.length > 0) {
    return {
      objects: gltf.extras.objects,
      groups: Array.isArray(gltf.extras.groups) ? gltf.extras.groups : [],
      stats: { objectCount: gltf.extras.objects.length },
    };
  }

  // 2. Generic glTF nodes parser
  const objects: Scene3DObject[] = [];
  const palette = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#06b6d4', '#e11d48'];
  let palIdx = 0;

  const nodes = Array.isArray(gltf.nodes) ? gltf.nodes : [];
  const materials = Array.isArray(gltf.materials) ? gltf.materials : [];

  nodes.forEach((node: any, idx: number) => {
    const name = node.name || `Object_${idx + 1}`;
    const extras = node.extras || {};

    let position: [number, number, number] = extras.originalPosition || [0, 1, 0];
    if (Array.isArray(node.translation) && node.translation.length >= 3) {
      position = [Number(node.translation[0]), Number(node.translation[1]), Number(node.translation[2])];
    }

    let scale: [number, number, number] = extras.originalScale || [1, 1, 1];
    if (Array.isArray(node.scale) && node.scale.length >= 3) {
      scale = [Number(node.scale[0]), Number(node.scale[1]), Number(node.scale[2])];
    }

    let rotation: [number, number, number] = extras.originalRotation || [0, 0, 0];
    if (Array.isArray(node.rotation) && node.rotation.length === 4) {
      rotation = quaternionToEulerDeg(node.rotation[0], node.rotation[1], node.rotation[2], node.rotation[3]);
    }

    let color = extras.color || palette[palIdx++ % palette.length];
    let roughness = 0.3;
    let metalness = 0.2;

    if (typeof node.mesh === 'number' && gltf.meshes && gltf.meshes[node.mesh]) {
      const mesh = gltf.meshes[node.mesh];
      const prim = mesh.primitives && mesh.primitives[0];
      if (prim && typeof prim.material === 'number' && materials[prim.material]) {
        const mat = materials[prim.material];
        const pbr = mat.pbrMetallicRoughness;
        if (pbr && Array.isArray(pbr.baseColorFactor)) {
          color = rgb01ToHex(pbr.baseColorFactor[0], pbr.baseColorFactor[1], pbr.baseColorFactor[2]);
        }
        if (pbr && typeof pbr.roughnessFactor === 'number') roughness = pbr.roughnessFactor;
        if (pbr && typeof pbr.metallicFactor === 'number') metalness = pbr.metallicFactor;
      }
    }

    const type: PrimitiveType = extras.type || 'box';

    objects.push({
      id: extras.id || ('obj-' + Date.now().toString(36) + '-' + idx),
      name,
      type,
      position,
      rotation,
      scale,
      color,
      wireframe: Boolean(extras.wireframe),
      roughness,
      metalness,
      groupId: extras.groupId,
    });
  });

  return {
    objects,
    groups: [],
    stats: { objectCount: objects.length },
  };
}
