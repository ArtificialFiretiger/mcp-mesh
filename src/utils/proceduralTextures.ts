/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type ProceduralPattern =
  | 'brick'
  | 'wood'
  | 'marble'
  | 'stone'
  | 'checker'
  | 'grid'
  | 'metal'
  | 'fabric'
  | 'camo'
  | 'bark'
  | 'water'
  | 'noise';

export interface TextureGenConfig {
  pattern: ProceduralPattern;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  scale: number;     // 1 to 12
  grain: number;     // 0 to 1
  seed: number;      // integer
  size?: number;     // 256 or 512
}

export interface GeneratedTextureResult {
  colorDataUrl: string;
  bumpDataUrl: string;
}

export interface SavedTextureItem {
  id: string;
  name: string;
  colorDataUrl: string;
  bumpDataUrl?: string | null;
  source: 'procedural' | 'upload';
  createdAt: string;
}

export const PATTERN_PRESETS: {
  id: ProceduralPattern;
  label: string;
  primary: string;
  secondary: string;
  accent: string;
  scale: number;
  grain: number;
  roughness: number;
  metalness: number;
  bumpScale: number;
}[] = [
  { id: 'brick', label: 'Brick', primary: '#9f4a3c', secondary: '#c9c2b8', accent: '#6e2e24', scale: 4, grain: 0.35, roughness: 0.85, metalness: 0.05, bumpScale: 0.08 },
  { id: 'wood', label: 'Wood', primary: '#8b5a2b', secondary: '#5c3818', accent: '#b8844c', scale: 5, grain: 0.3, roughness: 0.65, metalness: 0.05, bumpScale: 0.04 },
  { id: 'marble', label: 'Marble', primary: '#e2e8f0', secondary: '#94a3b8', accent: '#334155', scale: 3, grain: 0.15, roughness: 0.18, metalness: 0.1, bumpScale: 0.015 },
  { id: 'stone', label: 'Stone', primary: '#78716c', secondary: '#44403c', accent: '#a8a29e', scale: 5, grain: 0.5, roughness: 0.9, metalness: 0.05, bumpScale: 0.1 },
  { id: 'checker', label: 'Checker', primary: '#f8fafc', secondary: '#1e293b', accent: '#64748b', scale: 4, grain: 0.1, roughness: 0.3, metalness: 0.15, bumpScale: 0.03 },
  { id: 'grid', label: 'Tech Grid', primary: '#0f172a', secondary: '#38bdf8', accent: '#1e293b', scale: 6, grain: 0.08, roughness: 0.35, metalness: 0.4, bumpScale: 0.04 },
  { id: 'metal', label: 'Brushed Metal', primary: '#94a3b8', secondary: '#64748b', accent: '#e2e8f0', scale: 6, grain: 0.45, roughness: 0.25, metalness: 0.9, bumpScale: 0.03 },
  { id: 'fabric', label: 'Fabric', primary: '#4f46e5', secondary: '#312e81', accent: '#818cf8', scale: 8, grain: 0.25, roughness: 0.92, metalness: 0.0, bumpScale: 0.06 },
  { id: 'camo', label: 'Camo', primary: '#4d5d36', secondary: '#2d3720', accent: '#8b7355', scale: 4, grain: 0.2, roughness: 0.85, metalness: 0.0, bumpScale: 0.025 },
  { id: 'bark', label: 'Bark / Fur', primary: '#5c4033', secondary: '#3b2820', accent: '#8a624a', scale: 6, grain: 0.45, roughness: 0.95, metalness: 0.0, bumpScale: 0.09 },
  { id: 'water', label: 'Water', primary: '#0284c7', secondary: '#0369a1', accent: '#7dd3fc', scale: 5, grain: 0.08, roughness: 0.12, metalness: 0.15, bumpScale: 0.05 },
  { id: 'noise', label: 'Cloud Noise', primary: '#6366f1', secondary: '#0f172a', accent: '#a855f7', scale: 4, grain: 0.2, roughness: 0.5, metalness: 0.1, bumpScale: 0.04 },
];

function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#808080').replace('#', '').trim();
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || 0,
      parseInt(clean[1] + clean[1], 16) || 0,
      parseInt(clean[2] + clean[2], 16) || 0,
    ];
  }
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function clamp255(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(c1: [number, number, number], c2: [number, number, number], t: number): [number, number, number] {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  return [lerp(c1[0], c2[0], k), lerp(c1[1], c2[1], k), lerp(c1[2], c2[2], k)];
}

// Tileable deterministic integer hash in [0, 1)
function tileHash(x: number, y: number, period: number, seed: number): number {
  const px = ((x % period) + period) % period;
  const py = ((y % period) + period) % period;
  let h = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >> 13)) * 1274126177) | 0;
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}

// Seamless value noise on [0, 1) x [0, 1)
function tileNoise(u: number, v: number, period: number, seed: number): number {
  const p = Math.max(1, Math.round(period));
  const x = u * p;
  const y = v * p;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const n00 = tileHash(x0, y0, p, seed);
  const n10 = tileHash(x0 + 1, y0, p, seed);
  const n01 = tileHash(x0, y0 + 1, p, seed);
  const n11 = tileHash(x0 + 1, y0 + 1, p, seed);

  return lerp(lerp(n00, n10, sx), lerp(n01, n11, sx), sy);
}

// Tileable fractional Brownian motion
function tileFbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = Math.max(1, Math.round(baseFreq));
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u, v, freq, seed + i * 31);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return norm > 0 ? sum / norm : 0;
}

export function generateProceduralTexture(config: TextureGenConfig): GeneratedTextureResult {
  const size = config.size || 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const colorCtx = colorCanvas.getContext('2d')!;
  const colorImg = colorCtx.createImageData(size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bumpCtx = bumpCanvas.getContext('2d')!;
  const bumpImg = bumpCtx.createImageData(size, size);

  const c1 = hexToRgb(config.primaryColor);
  const c2 = hexToRgb(config.secondaryColor);
  const c3 = hexToRgb(config.accentColor);
  const scale = Math.max(1, Math.round(config.scale));
  const grain = Math.max(0, Math.min(1, config.grain));
  const seed = Math.floor(config.seed || 1);

  const cd = colorImg.data;
  const bd = bumpImg.data;

  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;
      const idx = (py * size + px) * 4;

      const micro = (tileHash(px, py, size, seed + 999) - 0.5) * 2; // [-1, 1]
      let rgb: [number, number, number] = c1;
      let h = 0.5;

      switch (config.pattern) {
        case 'brick': {
          const rows = scale * 2;
          const cols = scale;
          const row = Math.floor(v * rows);
          const uOff = (row % 2) * 0.5;
          const bu = ((u * cols + uOff) % 1 + 1) % 1;
          const bv = ((v * rows) % 1 + 1) % 1;
          const col = Math.floor(u * cols + uOff);
          const mortar = bu < 0.055 || bu > 0.945 || bv < 0.095 || bv > 0.905;
          const n = tileFbm(u, v, scale * 3, 3, seed);

          if (mortar) {
            rgb = lerpRgb(c2, c1, n * 0.15);
            h = 0.15 + n * 0.12;
          } else {
            const brickVar = tileHash(col, row, cols * 2, seed + 17);
            const base = brickVar > 0.65 ? lerpRgb(c1, c3, (brickVar - 0.65) * 2.2) : lerpRgb(c1, c3, brickVar * 0.25);
            rgb = lerpRgb(base, c3, (n - 0.35) * 0.45);
            const edgeDist = Math.min(bu - 0.055, 0.945 - bu, (bv - 0.095) * 0.6, (0.905 - bv) * 0.6);
            const bevel = Math.min(1, Math.max(0, edgeDist * 14));
            h = 0.55 + bevel * 0.3 + (n - 0.5) * 0.15;
          }
          break;
        }
        case 'wood': {
          const planks = Math.max(1, scale);
          const pRow = Math.floor(v * planks);
          const pv = (v * planks) % 1;
          const seam = pv < 0.025 || pv > 0.975;
          const warp = tileFbm(u, v, scale, 4, seed + pRow * 7) * 0.45;
          const ring = Math.sin((v * scale * 6 + warp * 10 + pRow * 1.7) * Math.PI * 2) * 0.5 + 0.5;
          const fine = tileNoise(u, v * 4, scale * 6, seed + 13);
          const mix = ring * 0.72 + fine * 0.28;
          if (seam) {
            rgb = lerpRgb(c2, [15, 10, 5], 0.55);
            h = 0.1;
          } else {
            rgb = mix < 0.5
              ? lerpRgb(c2, c1, mix * 2)
              : lerpRgb(c1, c3, (mix - 0.5) * 2);
            h = 0.4 + mix * 0.4;
          }
          break;
        }
        case 'marble': {
          const turb = tileFbm(u, v, scale, 5, seed);
          const veinWave = Math.sin((u * scale + v * scale * 0.5 + turb * 2.8) * Math.PI * 2);
          const vein = Math.pow(1 - Math.abs(veinWave), 6);
          const cloud = tileFbm(u, v, scale * 2, 4, seed + 51);
          const base = lerpRgb(c1, c2, cloud * 0.65);
          rgb = lerpRgb(base, c3, vein * 0.85);
          h = 0.65 - vein * 0.25 + cloud * 0.1;
          break;
        }
        case 'stone': {
          const n1 = tileFbm(u, v, scale, 5, seed);
          const n2 = tileFbm(u, v, scale * 3, 3, seed + 77);
          const cellX = u * scale;
          const cellY = v * scale;
          const ix = Math.floor(cellX);
          const iy = Math.floor(cellY);
          let minD = 9;
          let secondD = 9;
          let cellTint = 0.5;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const cx = ix + dx + tileHash(ix + dx, iy + dy, scale, seed + 3) * 0.8 + 0.1;
              const cy = iy + dy + tileHash(ix + dx, iy + dy, scale, seed + 9) * 0.8 + 0.1;
              const dist = Math.hypot(cellX - cx, cellY - cy);
              if (dist < minD) {
                secondD = minD;
                minD = dist;
                cellTint = tileHash(ix + dx, iy + dy, scale, seed + 23);
              } else if (dist < secondD) {
                secondD = dist;
              }
            }
          }
          const edge = Math.min(1, (secondD - minD) * 4.5);
          const stoneCol = lerpRgb(c1, c3, cellTint * 0.7 + n2 * 0.3);
          rgb = lerpRgb(c2, stoneCol, edge);
          h = edge * (0.55 + n1 * 0.35);
          break;
        }
        case 'checker': {
          const tiles = scale * 2;
          const cu = (u * tiles) % 1;
          const cv = (v * tiles) % 1;
          const isA = (Math.floor(u * tiles) + Math.floor(v * tiles)) % 2 === 0;
          const grout = cu < 0.04 || cu > 0.96 || cv < 0.04 || cv > 0.96;
          if (grout) {
            rgb = c3;
            h = 0.2;
          } else {
            rgb = isA ? c1 : c2;
            h = isA ? 0.78 : 0.72;
          }
          break;
        }
        case 'grid': {
          const gu = (u * scale) % 1;
          const gv = (v * scale) % 1;
          const subU = (u * scale * 4) % 1;
          const subV = (v * scale * 4) % 1;
          const major = gu < 0.04 || gu > 0.96 || gv < 0.04 || gv > 0.96;
          const minor = subU < 0.035 || subU > 0.965 || subV < 0.035 || subV > 0.965;
          if (major) {
            rgb = c2;
            h = 0.92;
          } else if (minor) {
            rgb = lerpRgb(c1, c3, 0.75);
            h = 0.62;
          } else {
            const n = tileFbm(u, v, scale, 2, seed);
            rgb = lerpRgb(c1, c3, n * 0.25);
            h = 0.35;
          }
          break;
        }
        case 'metal': {
          const streak = tileFbm(u * 0.25, v * 4, scale * 2, 3, seed);
          const sheen = Math.sin((u + v * 0.3) * Math.PI * 2) * 0.5 + 0.5;
          const brush = tileNoise(u, v * 12, scale * 3, seed + 29);
          const m = streak * 0.5 + brush * 0.35 + sheen * 0.15;
          rgb = m < 0.5
            ? lerpRgb(c2, c1, m * 2)
            : lerpRgb(c1, c3, (m - 0.5) * 2);
          h = 0.35 + brush * 0.4;
          break;
        }
        case 'fabric': {
          const threads = scale * 4;
          const fu = (u * threads) % 1;
          const fv = (v * threads) % 1;
          const iu = Math.floor(u * threads);
          const iv = Math.floor(v * threads);
          const over = (iu + iv) % 2 === 0;
          const warpThread = Math.sin(fu * Math.PI);
          const weftThread = Math.sin(fv * Math.PI);
          const weave = over ? Math.max(warpThread * 0.9, weftThread * 0.35) : Math.max(weftThread * 0.9, warpThread * 0.35);
          rgb = over ? lerpRgb(c2, c1, weave) : lerpRgb(c2, c3, weave * 0.85);
          h = weave;
          break;
        }
        case 'camo': {
          const n1 = tileFbm(u, v, scale, 4, seed);
          const n2 = tileFbm(u, v, scale, 4, seed + 111);
          if (n1 < 0.42) {
            rgb = c2;
            h = 0.42;
          } else if (n2 > 0.58) {
            rgb = c3;
            h = 0.58;
          } else {
            rgb = c1;
            h = 0.5;
          }
          break;
        }
        case 'bark': {
          const ridge = tileFbm(u * 2, v * 0.5, scale, 5, seed);
          const crack = Math.pow(Math.abs(Math.sin((u * scale * 2.5 + ridge * 2.2) * Math.PI)), 0.45);
          const fiber = tileNoise(u * 4, v, scale * 4, seed + 43);
          const m = crack * 0.72 + fiber * 0.28;
          rgb = m < 0.45
            ? lerpRgb(c2, c1, m / 0.45)
            : lerpRgb(c1, c3, (m - 0.45) / 0.55);
          h = m;
          break;
        }
        case 'water': {
          const n1 = tileFbm(u, v, scale, 4, seed);
          const n2 = tileFbm(u + 0.15, v - 0.1, scale, 4, seed + 61);
          const caustic = Math.pow(1 - Math.abs(Math.sin((u * scale + n1 * 2.5) * Math.PI) * Math.cos((v * scale + n2 * 2.5) * Math.PI)), 2.5);
          const base = lerpRgb(c2, c1, n1);
          rgb = lerpRgb(base, c3, Math.max(0, caustic - 0.45) * 1.4);
          h = 0.35 + caustic * 0.6;
          break;
        }
        case 'noise':
        default: {
          const n = tileFbm(u, v, scale, 5, seed);
          rgb = n < 0.5
            ? lerpRgb(c2, c1, n * 2)
            : lerpRgb(c1, c3, (n - 0.5) * 2);
          h = n;
          break;
        }
      }

      const noiseDelta = micro * grain * 42;
      cd[idx] = clamp255(rgb[0] + noiseDelta);
      cd[idx + 1] = clamp255(rgb[1] + noiseDelta);
      cd[idx + 2] = clamp255(rgb[2] + noiseDelta);
      cd[idx + 3] = 255;

      const bh = clamp255((h + micro * grain * 0.15) * 255);
      bd[idx] = bh;
      bd[idx + 1] = bh;
      bd[idx + 2] = bh;
      bd[idx + 3] = 255;
    }
  }

  colorCtx.putImageData(colorImg, 0, 0);
  bumpCtx.putImageData(bumpImg, 0, 0);

  return {
    colorDataUrl: colorCanvas.toDataURL('image/png'),
    bumpDataUrl: bumpCanvas.toDataURL('image/png'),
  };
}

/**
 * Resizes an uploaded image file to maxDim x maxDim preserving aspect or center-cropping to square,
 * and returns both a compressed color data URL and a grayscale luminance bump map.
 */
export function processUploadedImage(
  file: File,
  options: { maxSize?: number; cropSquare?: boolean } = {}
): Promise<{ colorDataUrl: string; bumpDataUrl: string; width: number; height: number }> {
  const maxSize = options.maxSize || 512;
  const cropSquare = options.cropSquare !== false;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image'));
      img.onload = () => {
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        let dw = maxSize, dh = maxSize;

        if (cropSquare) {
          const minSide = Math.min(img.width, img.height);
          sx = (img.width - minSide) / 2;
          sy = (img.height - minSide) / 2;
          sw = minSide;
          sh = minSide;
          dw = Math.min(maxSize, minSide);
          dh = dw;
        } else {
          const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
          dw = Math.max(1, Math.round(img.width * scale));
          dh = Math.max(1, Math.round(img.height * scale));
        }

        const colorCanvas = document.createElement('canvas');
        colorCanvas.width = dw;
        colorCanvas.height = dh;
        const cCtx = colorCanvas.getContext('2d')!;
        cCtx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);

        // Build linear grayscale bump map from luminance
        const imgData = cCtx.getImageData(0, 0, dw, dh);
        const bumpCanvas = document.createElement('canvas');
        bumpCanvas.width = dw;
        bumpCanvas.height = dh;
        const bCtx = bumpCanvas.getContext('2d')!;
        const bData = bCtx.createImageData(dw, dh);
        for (let i = 0; i < imgData.data.length; i += 4) {
          const lum = clamp255(
            0.299 * imgData.data[i] +
            0.587 * imgData.data[i + 1] +
            0.114 * imgData.data[i + 2]
          );
          bData.data[i] = lum;
          bData.data[i + 1] = lum;
          bData.data[i + 2] = lum;
          bData.data[i + 3] = 255;
        }
        bCtx.putImageData(bData, 0, 0);

        const isPng = file.type === 'image/png';
        const colorDataUrl = colorCanvas.toDataURL(isPng ? 'image/png' : 'image/jpeg', 0.88);
        const bumpDataUrl = bumpCanvas.toDataURL('image/jpeg', 0.8);

        resolve({ colorDataUrl, bumpDataUrl, width: dw, height: dh });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const LIBRARY_STORAGE_KEY = 'mcp_3d_texture_library_v1';

export function loadTextureLibrary(): SavedTextureItem[] {
  try {
    const raw = localStorage.getItem(LIBRARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTextureLibrary(items: SavedTextureItem[]): void {
  try {
    localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(items.slice(0, 24)));
  } catch {
    // Ignore storage quota errors
  }
}
