/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import zlib from 'zlib';
import { Scene3DObject, computeBoundingBox } from '../types.ts';

interface RenderOptions {
  cameraAngle?: 'isometric' | 'front' | 'side' | 'top' | 'three-quarters' | 'back';
  cameraPosition?: [number, number, number];
  cameraTarget?: [number, number, number];
  width?: number;
  height?: number;
}

// Minimal PNG encoder using built-in Node.js zlib
function encodePng(width: number, height: number, pixels: Uint8Array): Buffer {
  const rowSize = width * 3 + 1;
  const raw = Buffer.alloc(rowSize * height);

  for (let y = 0; y < height; y++) {
    const rowOffset = y * rowSize;
    raw[rowOffset] = 0; // Filter: None
    const srcOffset = y * width * 3;
    for (let x = 0; x < width * 3; x++) {
      raw[rowOffset + 1 + x] = pixels[srcOffset + x];
    }
  }

  const compressed = zlib.deflateSync(raw);

  function createChunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type);
    const crc = crc32(Buffer.concat([typeBuf, data]));
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc, 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  function crc32(buf: Buffer): number {
    let c = ~0;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let j = 0; j < 8; j++) {
        c = (c >>> 1) ^ (-(c & 1) & 0xedb88320);
      }
    }
    return ~c >>> 0;
  }

  const header = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // 8 bits per channel
  ihdr[9] = 2;  // RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  return Buffer.concat([
    header,
    createChunk('IHDR', ihdr),
    createChunk('IDAT', compressed),
    createChunk('IEND', Buffer.alloc(0)),
  ]);
}

interface Vec2 { u: number; v: number }
interface Vec3 { x: number; y: number; z: number }
interface Triangle3D {
  p1: Vec3;
  p2: Vec3;
  p3: Vec3;
  uv1?: Vec2;
  uv2?: Vec2;
  uv3?: Vec2;
  color: [number, number, number];
  wireframe: boolean;
  depth: number;
}

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.substring(0, 2), 16),
      parseInt(clean.substring(2, 4), 16),
      parseInt(clean.substring(4, 6), 16),
    ];
  }
  return [99, 102, 241];
}

// Generates primitive 3D triangle meshes
export function generateMeshTriangles(obj: Scene3DObject): Triangle3D[] {
  const [px, py, pz] = Array.isArray(obj.position) ? obj.position : [0, 0, 0];
  const [rx, ry, rz] = (Array.isArray(obj.rotation) ? obj.rotation : [0, 0, 0]).map(deg => ((Number(deg) || 0) * Math.PI) / 180);
  const [sx, sy, sz] = Array.isArray(obj.scale) ? obj.scale : [1, 1, 1];
  const baseColor = parseHexColor(obj.color || '#6366f1');

  // Rotation matrices
  const cosX = Math.cos(rx), sinX = Math.sin(rx);
  const cosY = Math.cos(ry), sinY = Math.sin(ry);
  const cosZ = Math.cos(rz), sinZ = Math.sin(rz);

  function transform(lx: number, ly: number, lz: number): Vec3 {
    // 1. Scale
    let x = lx * sx;
    let y = ly * sy;
    let z = lz * sz;

    // 2. Rotate X
    let y1 = y * cosX - z * sinX;
    let z1 = y * sinX + z * cosX;
    let x1 = x;

    // 3. Rotate Y
    let x2 = x1 * cosY + z1 * sinY;
    let z2 = -x1 * sinY + z1 * cosY;
    let y2 = y1;

    // 4. Rotate Z
    let x3 = x2 * cosZ - y2 * sinZ;
    let y3 = x2 * sinZ + y2 * cosZ;
    let z3 = z2;

    // 5. Translate
    return { x: x3 + px, y: y3 + py, z: z3 + pz };
  }

  const rawTriangles: { p1: Vec3; p2: Vec3; p3: Vec3; uv1?: Vec2; uv2?: Vec2; uv3?: Vec2 }[] = [];

  const uv00: Vec2 = { u: 0, v: 0 };
  const uv10: Vec2 = { u: 1, v: 0 };
  const uv11: Vec2 = { u: 1, v: 1 };
  const uv01: Vec2 = { u: 0, v: 1 };

  if (obj.type === 'box') {
    const s = 0.5;
    const v = [
      transform(-s, -s, -s), transform(s, -s, -s), transform(s, s, -s), transform(-s, s, -s),
      transform(-s, -s, s), transform(s, -s, s), transform(s, s, s), transform(-s, s, s),
    ];
    // Front (+Z), Back (-Z), Top (+Y), Bottom (-Y), Left (-X), Right (+X) - outward CCW with per-face [0..1] UVs
    rawTriangles.push(
      { p1: v[4], p2: v[5], p3: v[6], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[4], p2: v[6], p3: v[7], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[1], p2: v[0], p3: v[3], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[1], p2: v[3], p3: v[2], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[3], p2: v[7], p3: v[6], uv1: uv01, uv2: uv00, uv3: uv10 }, { p1: v[3], p2: v[6], p3: v[2], uv1: uv01, uv2: uv10, uv3: uv11 },
      { p1: v[0], p2: v[1], p3: v[5], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[0], p2: v[5], p3: v[4], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[0], p2: v[4], p3: v[7], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[0], p2: v[7], p3: v[3], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[5], p2: v[1], p3: v[2], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[5], p2: v[2], p3: v[6], uv1: uv00, uv2: uv11, uv3: uv01 },
    );
  } else if (obj.type === 'pyramid') {
    const s = 0.6;
    const h = 0.7;
    const tip = transform(0, h, 0);
    const b0 = transform(-s, -h, -s);
    const b1 = transform(s, -h, -s);
    const b2 = transform(s, -h, s);
    const b3 = transform(-s, -h, s);
    const uvTip: Vec2 = { u: 0.5, v: 1 };
    rawTriangles.push(
      { p1: b0, p2: b3, p3: tip, uv1: uv00, uv2: uv10, uv3: uvTip },
      { p1: b3, p2: b2, p3: tip, uv1: uv00, uv2: uv10, uv3: uvTip },
      { p1: b2, p2: b1, p3: tip, uv1: uv00, uv2: uv10, uv3: uvTip },
      { p1: b1, p2: b0, p3: tip, uv1: uv00, uv2: uv10, uv3: uvTip },
      { p1: b0, p2: b1, p3: b2, uv1: uv00, uv2: uv10, uv3: uv11 },
      { p1: b0, p2: b2, p3: b3, uv1: uv00, uv2: uv11, uv3: uv01 },
    );
  } else if (obj.type === 'plane') {
    const s = 0.8;
    const v0 = transform(-s, 0, -s);
    const v1 = transform(s, 0, -s);
    const v2 = transform(s, 0, s);
    const v3 = transform(-s, 0, s);
    rawTriangles.push(
      { p1: v0, p2: v3, p3: v2, uv1: uv01, uv2: uv00, uv3: uv10 },
      { p1: v0, p2: v2, p3: v1, uv1: uv01, uv2: uv10, uv3: uv11 },
    );
  } else if (obj.type === 'sphere') {
    const rings = 12;
    const segments = 18;
    const r = 0.75;
    const grid: Vec3[][] = [];
    const uvGrid: Vec2[][] = [];
    for (let i = 0; i <= rings; i++) {
      const phi = (i * Math.PI) / rings;
      grid[i] = [];
      uvGrid[i] = [];
      for (let j = 0; j <= segments; j++) {
        const theta = (j * 2 * Math.PI) / segments;
        grid[i][j] = transform(
          r * Math.sin(phi) * Math.cos(theta),
          r * Math.cos(phi),
          r * Math.sin(phi) * Math.sin(theta)
        );
        uvGrid[i][j] = { u: j / segments, v: 1 - i / rings };
      }
    }
    for (let i = 0; i < rings; i++) {
      for (let j = 0; j < segments; j++) {
        rawTriangles.push(
          { p1: grid[i][j], p2: grid[i + 1][j + 1], p3: grid[i + 1][j], uv1: uvGrid[i][j], uv2: uvGrid[i + 1][j + 1], uv3: uvGrid[i + 1][j] },
          { p1: grid[i][j], p2: grid[i][j + 1], p3: grid[i + 1][j + 1], uv1: uvGrid[i][j], uv2: uvGrid[i][j + 1], uv3: uvGrid[i + 1][j + 1] }
        );
      }
    }
  } else if (obj.type === 'capsule') {
    const segments = 16;
    const capRings = 5;
    const r = 0.4;
    const halfH = 0.4;
    // Build latitude rings from top pole (+Y) to bottom pole (-Y)
    const profile: { y: number; rad: number; v: number }[] = [];
    for (let i = 0; i <= capRings; i++) {
      const phi = (i / capRings) * (Math.PI / 2); // 0 = top pole, pi/2 = top equator
      const y = halfH + r * Math.cos(phi);
      const rad = r * Math.sin(phi);
      profile.push({ y, rad, v: (y + halfH + r) / (2 * (halfH + r)) });
    }
    for (let i = 0; i <= capRings; i++) {
      const phi = Math.PI / 2 + (i / capRings) * (Math.PI / 2); // pi/2 = bot equator, pi = bot pole
      const y = -halfH + r * Math.cos(phi);
      const rad = r * Math.sin(phi);
      profile.push({ y, rad, v: (y + halfH + r) / (2 * (halfH + r)) });
    }
    const grid: Vec3[][] = [];
    const uvGrid: Vec2[][] = [];
    for (let i = 0; i < profile.length; i++) {
      const p = profile[i];
      grid[i] = [];
      uvGrid[i] = [];
      for (let j = 0; j <= segments; j++) {
        const th = (j * 2 * Math.PI) / segments;
        grid[i][j] = transform(p.rad * Math.cos(th), p.y, p.rad * Math.sin(th));
        uvGrid[i][j] = { u: j / segments, v: p.v };
      }
    }
    for (let i = 0; i < profile.length - 1; i++) {
      for (let j = 0; j < segments; j++) {
        rawTriangles.push(
          { p1: grid[i][j], p2: grid[i + 1][j + 1], p3: grid[i + 1][j], uv1: uvGrid[i][j], uv2: uvGrid[i + 1][j + 1], uv3: uvGrid[i + 1][j] },
          { p1: grid[i][j], p2: grid[i][j + 1], p3: grid[i + 1][j + 1], uv1: uvGrid[i][j], uv2: uvGrid[i][j + 1], uv3: uvGrid[i + 1][j + 1] }
        );
      }
    }
  } else if (obj.type === 'cylinder') {
    const segments = 16;
    const r = 0.6;
    const halfH = 0.6;
    const topCap = transform(0, halfH, 0);
    const botCap = transform(0, -halfH, 0);
    const uvCenter: Vec2 = { u: 0.5, v: 0.5 };

    const topRing: Vec3[] = [];
    const botRing: Vec3[] = [];
    const capUv: Vec2[] = [];
    for (let j = 0; j <= segments; j++) {
      const th = (j * 2 * Math.PI) / segments;
      const c = Math.cos(th), s = Math.sin(th);
      topRing[j] = transform(r * c, halfH, r * s);
      botRing[j] = transform(r * c, -halfH, r * s);
      capUv[j] = { u: 0.5 + 0.5 * c, v: 0.5 + 0.5 * s };
    }
    for (let j = 0; j < segments; j++) {
      const u0 = j / segments;
      const u1 = (j + 1) / segments;
      rawTriangles.push(
        { p1: topRing[j], p2: botRing[j + 1], p3: botRing[j], uv1: { u: u0, v: 1 }, uv2: { u: u1, v: 0 }, uv3: { u: u0, v: 0 } },
        { p1: topRing[j], p2: topRing[j + 1], p3: botRing[j + 1], uv1: { u: u0, v: 1 }, uv2: { u: u1, v: 1 }, uv3: { u: u1, v: 0 } },
        { p1: topCap, p2: topRing[j + 1], p3: topRing[j], uv1: uvCenter, uv2: capUv[j + 1], uv3: capUv[j] },
        { p1: botCap, p2: botRing[j], p3: botRing[j + 1], uv1: uvCenter, uv2: capUv[j], uv3: capUv[j + 1] }
      );
    }
  } else if (obj.type === 'cone') {
    const segments = 18;
    const r = 0.7;
    const h = 0.7;
    const tip = transform(0, h, 0);
    const botCenter = transform(0, -h, 0);
    const uvCenter: Vec2 = { u: 0.5, v: 0.5 };
    const ring: Vec3[] = [];
    const capUv: Vec2[] = [];
    for (let j = 0; j <= segments; j++) {
      const th = (j * 2 * Math.PI) / segments;
      const c = Math.cos(th), s = Math.sin(th);
      ring[j] = transform(r * c, -h, r * s);
      capUv[j] = { u: 0.5 + 0.5 * c, v: 0.5 + 0.5 * s };
    }
    for (let j = 0; j < segments; j++) {
      const u0 = j / segments;
      const u1 = (j + 1) / segments;
      rawTriangles.push(
        { p1: tip, p2: ring[j + 1], p3: ring[j], uv1: { u: (u0 + u1) / 2, v: 1 }, uv2: { u: u1, v: 0 }, uv3: { u: u0, v: 0 } },
        { p1: botCenter, p2: ring[j], p3: ring[j + 1], uv1: uvCenter, uv2: capUv[j], uv3: capUv[j + 1] }
      );
    }
  } else if (obj.type === 'torus') {
    const radialSeg = 18;
    const tubularSeg = 12;
    const R = 0.6;
    const tubeR = 0.22;
    const grid: Vec3[][] = [];
    const uvGrid: Vec2[][] = [];
    for (let i = 0; i <= radialSeg; i++) {
      const u = (i * 2 * Math.PI) / radialSeg;
      grid[i] = [];
      uvGrid[i] = [];
      for (let j = 0; j <= tubularSeg; j++) {
        const v = (j * 2 * Math.PI) / tubularSeg;
        const x = (R + tubeR * Math.cos(v)) * Math.cos(u);
        const y = (R + tubeR * Math.cos(v)) * Math.sin(u);
        const z = tubeR * Math.sin(v);
        grid[i][j] = transform(x, y, z);
        uvGrid[i][j] = { u: i / radialSeg, v: j / tubularSeg };
      }
    }
    for (let i = 0; i < radialSeg; i++) {
      for (let j = 0; j < tubularSeg; j++) {
        rawTriangles.push(
          { p1: grid[i][j], p2: grid[i + 1][j], p3: grid[i + 1][j + 1], uv1: uvGrid[i][j], uv2: uvGrid[i + 1][j], uv3: uvGrid[i + 1][j + 1] },
          { p1: grid[i][j], p2: grid[i + 1][j + 1], p3: grid[i][j + 1], uv1: uvGrid[i][j], uv2: uvGrid[i + 1][j + 1], uv3: uvGrid[i][j + 1] }
        );
      }
    }
  } else if (obj.type === 'curved_tube') {
    const pts = (obj.points && obj.points.length >= 2)
      ? obj.points
      : [[0, 0, 0], [0.2, 0.6, 0.1], [-0.1, 1.2, 0.3], [0.4, 1.7, 0.5]];
    const r = 0.15;
    const segs = 10;
    const rings: Vec3[][] = [];
    const uvGrid: Vec2[][] = [];

    for (let i = 0; i < pts.length; i++) {
      const curr = pts[i];
      const next = pts[Math.min(i + 1, pts.length - 1)];
      const prev = pts[Math.max(i - 1, 0)];
      let tx = next[0] - prev[0], ty = next[1] - prev[1], tz = next[2] - prev[2];
      const tlen = Math.hypot(tx, ty, tz) || 1;
      tx /= tlen; ty /= tlen; tz /= tlen;

      const refX = Math.abs(tx) < 0.9 ? 1 : 0;
      const refY = Math.abs(tx) < 0.9 ? 0 : 1;
      let bx = ty * 0 - tz * refY;
      let by = tz * refX - tx * 0;
      let bz = tx * refY - ty * refX;
      const blen = Math.hypot(bx, by, bz) || 1;
      bx /= blen; by /= blen; bz /= blen;

      const nx = by * tz - bz * ty;
      const ny = bz * tx - bx * tz;
      const nz = bx * ty - by * tx;

      rings[i] = [];
      uvGrid[i] = [];
      const vCoord = pts.length > 1 ? i / (pts.length - 1) : 0;
      for (let j = 0; j <= segs; j++) {
        const th = (j * 2 * Math.PI) / segs;
        const cosT = Math.cos(th) * r;
        const sinT = Math.sin(th) * r;
        rings[i][j] = transform(
          curr[0] + bx * cosT + nx * sinT,
          curr[1] + by * cosT + ny * sinT,
          curr[2] + bz * cosT + nz * sinT
        );
        uvGrid[i][j] = { u: j / segs, v: vCoord };
      }
    }

    for (let i = 0; i < rings.length - 1; i++) {
      for (let j = 0; j < segs; j++) {
        rawTriangles.push(
          { p1: rings[i][j], p2: rings[i + 1][j], p3: rings[i + 1][j + 1], uv1: uvGrid[i][j], uv2: uvGrid[i + 1][j], uv3: uvGrid[i + 1][j + 1] },
          { p1: rings[i][j], p2: rings[i + 1][j + 1], p3: rings[i][j + 1], uv1: uvGrid[i][j], uv2: uvGrid[i + 1][j + 1], uv3: uvGrid[i][j + 1] }
        );
      }
    }
  } else {
    const s = 0.5;
    const v = [
      transform(-s, -s, -s), transform(s, -s, -s), transform(s, s, -s), transform(-s, s, -s),
      transform(-s, -s, s), transform(s, -s, s), transform(s, s, s), transform(-s, s, s),
    ];
    rawTriangles.push(
      { p1: v[4], p2: v[5], p3: v[6], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[4], p2: v[6], p3: v[7], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[1], p2: v[0], p3: v[3], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[1], p2: v[3], p3: v[2], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[3], p2: v[7], p3: v[6], uv1: uv01, uv2: uv00, uv3: uv10 }, { p1: v[3], p2: v[6], p3: v[2], uv1: uv01, uv2: uv10, uv3: uv11 },
      { p1: v[0], p2: v[1], p3: v[5], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[0], p2: v[5], p3: v[4], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[0], p2: v[4], p3: v[7], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[0], p2: v[7], p3: v[3], uv1: uv00, uv2: uv11, uv3: uv01 },
      { p1: v[5], p2: v[1], p3: v[2], uv1: uv00, uv2: uv10, uv3: uv11 }, { p1: v[5], p2: v[2], p3: v[6], uv1: uv00, uv2: uv11, uv3: uv01 },
    );
  }

  // Directional Light from [0.577, 0.707, 0.408]
  const lightDir = { x: 0.5, y: 0.8, z: 0.3 };
  const lightLen = Math.sqrt(lightDir.x * lightDir.x + lightDir.y * lightDir.y + lightDir.z * lightDir.z);
  lightDir.x /= lightLen; lightDir.y /= lightLen; lightDir.z /= lightLen;

  return rawTriangles.map(tri => {
    // Normal calculation
    const ax = tri.p2.x - tri.p1.x;
    const ay = tri.p2.y - tri.p1.y;
    const az = tri.p2.z - tri.p1.z;
    const bx = tri.p3.x - tri.p1.x;
    const by = tri.p3.y - tri.p1.y;
    const bz = tri.p3.z - tri.p1.z;

    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= len; ny /= len; nz /= len;

    // Lambertian lighting: ambient 0.35 + directional 0.65
    const dot = Math.max(0, nx * lightDir.x + ny * lightDir.y + nz * lightDir.z);
    const shade = 0.35 + 0.65 * dot;

    const litColor: [number, number, number] = [
      Math.min(255, Math.round(baseColor[0] * shade)),
      Math.min(255, Math.round(baseColor[1] * shade)),
      Math.min(255, Math.round(baseColor[2] * shade)),
    ];

    const avgDepth = (tri.p1.z + tri.p2.z + tri.p3.z) / 3;

    return {
      p1: tri.p1,
      p2: tri.p2,
      p3: tri.p3,
      uv1: tri.uv1,
      uv2: tri.uv2,
      uv3: tri.uv3,
      color: litColor,
      wireframe: obj.wireframe,
      depth: avgDepth,
    };
  });
}

/**
 * Renders the 3D scene from a given camera position to a PNG buffer
 */
export function renderSceneToPng(objects: Scene3DObject[], options: RenderOptions = {}): {
  buffer: Buffer;
  base64: string;
  dataUrl: string;
  cameraPosition: [number, number, number];
  cameraTarget: [number, number, number];
} {
  const width = options.width || 640;
  const height = options.height || 480;

  // Determine Camera Position based on preset or custom coords
  let camPos: [number, number, number] = options.cameraPosition || [7, 6, 8];
  let camTarget: [number, number, number] = options.cameraTarget || [0, 1.2, 0];

  if (options.cameraAngle) {
    switch (options.cameraAngle) {
      case 'front':
        camPos = [0, 2, 9];
        break;
      case 'side':
        camPos = [9, 2, 0];
        break;
      case 'top':
        camPos = [0, 12, 0.01];
        break;
      case 'three-quarters':
      case 'isometric':
        camPos = [7, 6, 8];
        break;
      case 'back':
        camPos = [0, 2, -9];
        break;
    }
  }

  // Camera lookAt math
  const cx = camPos[0], cy = camPos[1], cz = camPos[2];
  const tx = camTarget[0], ty = camTarget[1], tz = camTarget[2];

  // Forward vector: Target - Camera
  let fwdX = tx - cx, fwdY = ty - cy, fwdZ = tz - cz;
  const fwdLen = Math.sqrt(fwdX * fwdX + fwdY * fwdY + fwdZ * fwdZ) || 1;
  fwdX /= fwdLen; fwdY /= fwdLen; fwdZ /= fwdLen;

  // Gimbal-safe World Up (if looking directly along Y, use -Z as up)
  let worldUpX = 0, worldUpY = 1, worldUpZ = 0;
  if (Math.abs(fwdX) < 0.01 && Math.abs(fwdZ) < 0.01) {
    worldUpX = 0; worldUpY = 0; worldUpZ = fwdY < 0 ? -1 : 1;
  }

  // Right vector: Forward x WorldUp
  let rightX = fwdY * worldUpZ - fwdZ * worldUpY;
  let rightY = fwdZ * worldUpX - fwdX * worldUpZ;
  let rightZ = fwdX * worldUpY - fwdY * worldUpX;
  const rightLen = Math.sqrt(rightX * rightX + rightY * rightY + rightZ * rightZ) || 1;
  rightX /= rightLen; rightY /= rightLen; rightZ /= rightLen;

  // Up vector: Right x Forward
  let upX = rightY * fwdZ - rightZ * fwdY;
  let upY = rightZ * fwdX - rightX * fwdZ;
  let upZ = rightX * fwdY - rightY * fwdX;
  const upLen = Math.sqrt(upX * upX + upY * upY + upZ * upZ) || 1;
  upX /= upLen; upY /= upLen; upZ /= upLen;

  // Focal length / FOV (45 deg)
  const fov = 45 * (Math.PI / 180);
  const f = 1 / Math.tan(fov / 2);
  const aspect = width / height;

  function project(p: Vec3): { sx: number; sy: number; sz: number; visible: boolean } {
    // Camera-relative
    const relX = p.x - cx;
    const relY = p.y - cy;
    const relZ = p.z - cz;

    // View space coordinates
    const vx = relX * rightX + relY * rightY + relZ * rightZ;
    const vy = relX * upX + relY * upY + relZ * upZ;
    const vz = relX * fwdX + relY * fwdY + relZ * fwdZ;

    if (vz <= 0.1) {
      return { sx: 0, sy: 0, sz: vz, visible: false };
    }

    const nx = (vx / vz) * (f / aspect);
    const ny = (vy / vz) * f;

    const sx = Math.round(((nx + 1) * 0.5) * width);
    const sy = Math.round(((1 - ny) * 0.5) * height);

    return { sx, sy, sz: vz, visible: true };
  }

  // Frame buffer (RGB)
  const pixels = new Uint8Array(width * height * 3);

  // Initialize Slate-950 background with soft horizon gradient
  for (let y = 0; y < height; y++) {
    const t = y / height;
    const r = Math.round(2 + t * 6);
    const g = Math.round(6 + t * 10);
    const b = Math.round(23 + t * 15);
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      pixels[idx] = r;
      pixels[idx + 1] = g;
      pixels[idx + 2] = b;
    }
  }

  // Draw perspective ground grid lines
  const gridColor: [number, number, number] = [30, 41, 59];
  function drawScreenLine(x0: number, y0: number, x1: number, y1: number, col: [number, number, number]) {
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;

    while (true) {
      if (x0 >= 0 && x0 < width && y0 >= 0 && y0 < height) {
        const idx = (y0 * width + x0) * 3;
        pixels[idx] = col[0];
        pixels[idx + 1] = col[1];
        pixels[idx + 2] = col[2];
      }
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function drawLine(p1: Vec3, p2: Vec3, col: [number, number, number]) {
    const proj1 = project(p1);
    const proj2 = project(p2);
    if (!proj1.visible || !proj2.visible) return;
    drawScreenLine(proj1.sx, proj1.sy, proj2.sx, proj2.sy, col);
  }

  for (let i = -10; i <= 10; i += 2) {
    drawLine({ x: i, y: 0, z: -10 }, { x: i, y: 0, z: 10 }, i === 0 ? [99, 102, 241] : gridColor);
    drawLine({ x: -10, y: 0, z: i }, { x: 10, y: 0, z: i }, i === 0 ? [239, 68, 68] : gridColor);
  }

  // Collect all scene triangles
  const allTriangles: {
    proj1: { sx: number; sy: number; sz: number };
    proj2: { sx: number; sy: number; sz: number };
    proj3: { sx: number; sy: number; sz: number };
    color: [number, number, number];
    wireframe: boolean;
    depth: number;
  }[] = [];

  for (const obj of objects) {
    const tris = generateMeshTriangles(obj);
    for (const tri of tris) {
      const pr1 = project(tri.p1);
      const pr2 = project(tri.p2);
      const pr3 = project(tri.p3);
      if (pr1.visible && pr2.visible && pr3.visible) {
        const depth = (pr1.sz + pr2.sz + pr3.sz) / 3;
        allTriangles.push({
          proj1: pr1,
          proj2: pr2,
          proj3: pr3,
          color: tri.color,
          wireframe: tri.wireframe,
          depth,
        });
      }
    }
  }

  // Depth sort: Farthest first (Painter's algorithm)
  allTriangles.sort((a, b) => b.depth - a.depth);

  // Rasterize 2D triangles
  for (const tri of allTriangles) {
    const { proj1, proj2, proj3, color, wireframe } = tri;

    if (wireframe) {
      const wfColor: [number, number, number] = [148, 163, 184];
      drawScreenLine(tri.proj1.sx, tri.proj1.sy, tri.proj2.sx, tri.proj2.sy, wfColor);
      drawScreenLine(tri.proj2.sx, tri.proj2.sy, tri.proj3.sx, tri.proj3.sy, wfColor);
      drawScreenLine(tri.proj3.sx, tri.proj3.sy, tri.proj1.sx, tri.proj1.sy, wfColor);
      continue;
    }

    const minX = Math.max(0, Math.min(proj1.sx, proj2.sx, proj3.sx));
    const maxX = Math.min(width - 1, Math.max(proj1.sx, proj2.sx, proj3.sx));
    const minY = Math.max(0, Math.min(proj1.sy, proj2.sy, proj3.sy));
    const maxY = Math.min(height - 1, Math.max(proj1.sy, proj2.sy, proj3.sy));

    const x1 = proj1.sx, y1 = proj1.sy;
    const x2 = proj2.sx, y2 = proj2.sy;
    const x3 = proj3.sx, y3 = proj3.sy;

    const denom = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
    if (Math.abs(denom) < 0.001) continue;

    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const w1 = ((y2 - y3) * (px - x3) + (x3 - x2) * (py - y3)) / denom;
        const w2 = ((y3 - y1) * (px - x3) + (x1 - x3) * (py - y3)) / denom;
        const w3 = 1 - w1 - w2;

        if (w1 >= 0 && w2 >= 0 && w3 >= 0) {
          const idx = (py * width + px) * 3;
          pixels[idx] = color[0];
          pixels[idx + 1] = color[1];
          pixels[idx + 2] = color[2];
        }
      }
    }
  }

  const buffer = encodePng(width, height, pixels);
  const base64 = buffer.toString('base64');
  const dataUrl = `data:image/png;base64,${base64}`;

  return {
    buffer,
    base64,
    dataUrl,
    cameraPosition: camPos,
    cameraTarget: camTarget,
  };
}
