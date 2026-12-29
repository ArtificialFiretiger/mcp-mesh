import express from 'express';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import crypto from 'crypto';
import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import {
  Scene3DObject,
  SceneGroup,
  SceneSnapshot,
  computeBoundingBox,
  AttachmentPoint,
  SCENE_CONVENTIONS,
} from './src/types.ts';
import { renderSceneToPng } from './src/utils/softwareRenderer.ts';
import {
  exportSceneToObj,
  exportSceneToMtl,
  exportSceneToGltf,
  importObjToScene,
  importGltfToScene,
} from './src/utils/sceneIO.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;

// In-memory 3D Scene State
let sceneObjects: Scene3DObject[] = [
  {
    id: 'obj-cube-1',
    name: 'Neon Cube',
    type: 'box',
    position: [-2, 0.75, 0],
    rotation: [0, 25, 0],
    scale: [1.5, 1.5, 1.5],
    color: '#6366f1',
    wireframe: false,
    roughness: 0.3,
    metalness: 0.2,
  },
  {
    id: 'obj-sphere-1',
    name: 'Gold Sphere',
    type: 'sphere',
    position: [0.5, 1, 0],
    rotation: [0, 0, 0],
    scale: [1.8, 1.8, 1.8],
    color: '#f59e0b',
    wireframe: false,
    roughness: 0.2,
    metalness: 0.8,
  },
  {
    id: 'obj-capsule-1',
    name: 'Emerald Capsule',
    type: 'capsule',
    position: [2.5, 1, 0],
    rotation: [0, 45, 0],
    scale: [1.4, 1.4, 1.4],
    color: '#10b981',
    wireframe: false,
    roughness: 0.4,
    metalness: 0.1,
  },
];

let sceneGroups: SceneGroup[] = [];
let savedSnapshots: SceneSnapshot[] = [];
let undoHistory: { objects: Scene3DObject[]; groups: SceneGroup[] }[] = [];

interface UploadedTexture {
  id: string;
  name: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  dataUrl: string;
  sizeBytes: number;
  source: 'upload' | 'url';
  createdAt: string;
}

const MAX_TEXTURE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_STORED_TEXTURES = 50;
const REMOTE_FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 3;

let uploadedTextures: UploadedTexture[] = [];

// Cache for high-res WebGL screenshot if browser sends one
let latestWebGlScreenshot: string | null = null;

function pushUndoState() {
  undoHistory.push({
    objects: JSON.parse(JSON.stringify(sceneObjects)),
    groups: JSON.parse(JSON.stringify(sceneGroups)),
  });
  if (undoHistory.length > 30) undoHistory.shift();
}

function sanitizeTextureName(raw: unknown, fallback = 'Imported Texture'): string {
  const s = String(raw ?? '')
    .replace(/[\x00-\x1f\x7f<>:"/\\|?*]+/g, ' ')
    .trim()
    .slice(0, 80);
  return s || fallback;
}

function sniffImageMime(buf: Buffer): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (!buf || buf.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WEBP: RIFF....WEBP
  if (
    buf.slice(0, 4).toString('ascii') === 'RIFF' &&
    buf.slice(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split('.').map(n => Number(n));
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // 192.0.0.0/24, 192.0.2.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a === 198 && b === 51 && c === 100) return true; // 198.51.100.0/24
  if (a === 203 && b === 0 && c === 113) return true; // 203.0.113.0/24
  if (a >= 224) return true; // multicast & reserved
  return false;
}

function isBlockedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (net.isIPv4(ip)) return isBlockedIpv4(ip);
  if (!net.isIPv6(ip)) return true;

  if (ip === '::' || ip === '::1' || ip === '0:0:0:0:0:0:0:0' || ip === '0:0:0:0:0:0:0:1') return true;
  if (ip.startsWith('fc') || ip.startsWith('fd')) return true; // fc00::/7 ULA
  if (ip.startsWith('fe8') || ip.startsWith('fe9') || ip.startsWith('fea') || ip.startsWith('feb')) return true; // fe80::/10
  if (ip.startsWith('ff')) return true; // multicast
  if (ip.startsWith('2001:db8:')) return true; // documentation

  // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  const v4MappedMatch = ip.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (v4MappedMatch) return isBlockedIpv4(v4MappedMatch[1]);
  if (ip.startsWith('::ffff:')) return true;

  return false;
}

async function resolveAndValidateHost(hostname: string): Promise<{ address: string; family: number }> {
  const cleaned = hostname.replace(/^\[|\]$/g, '').trim();
  if (!cleaned) throw new Error('Invalid image URL hostname');

  if (net.isIP(cleaned)) {
    if (isBlockedIp(cleaned)) {
      throw new Error('Blocked image URL: private, loopback, or reserved addresses are not allowed');
    }
    return { address: cleaned, family: net.isIP(cleaned) };
  }

  const results = await dns.promises.lookup(cleaned, { all: true, verbatim: true });
  if (!results || results.length === 0) {
    throw new Error(`Could not resolve image host: ${cleaned}`);
  }
  for (const r of results) {
    if (isBlockedIp(r.address)) {
      throw new Error('Blocked image URL: hostname resolves to a private, loopback, or reserved address');
    }
  }
  return { address: results[0].address, family: results[0].family };
}

function fetchSafeRemoteImage(rawUrl: string, redirectDepth = 0): Promise<{ buffer: Buffer; mimeType: 'image/png' | 'image/jpeg' | 'image/webp' }> {
  return new Promise((resolve, reject) => {
    if (redirectDepth > MAX_REDIRECTS) {
      return reject(new Error('Too many redirects while fetching image URL'));
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return reject(new Error('Invalid image URL'));
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return reject(new Error('Only http:// and https:// image URLs are allowed'));
    }
    if (parsed.username || parsed.password) {
      return reject(new Error('Image URLs with embedded credentials are not allowed'));
    }

    resolveAndValidateHost(parsed.hostname)
      .then((resolved) => {
        const client = parsed.protocol === 'https:' ? https : http;
        const defaultPort = parsed.protocol === 'https:' ? 443 : 80;
        const port = parsed.port ? Number(parsed.port) : defaultPort;
        if (!Number.isInteger(port) || port <= 0 || port > 65535) {
          return reject(new Error('Invalid URL port'));
        }

        const req = client.request(
          {
            protocol: parsed.protocol,
            hostname: parsed.hostname,
            port,
            path: parsed.pathname + parsed.search,
            method: 'GET',
            headers: {
              Accept: 'image/png,image/jpeg,image/webp,*/*;q=0.1',
              'User-Agent': 'MCP-3D-Scene-Studio/2.0',
            },
            servername: net.isIP(parsed.hostname) ? undefined : parsed.hostname,
            // Pin lookup to the validated IP to prevent DNS rebinding
            lookup: (_hostname, _opts, cb) => {
              cb(null, resolved.address, resolved.family);
            },
            timeout: REMOTE_FETCH_TIMEOUT_MS,
          },
          (res) => {
            const status = res.statusCode || 0;
            if (status >= 300 && status < 400 && res.headers.location) {
              res.resume();
              let nextUrl: string;
              try {
                nextUrl = new URL(res.headers.location, parsed).toString();
              } catch {
                return reject(new Error('Invalid redirect URL'));
              }
              fetchSafeRemoteImage(nextUrl, redirectDepth + 1).then(resolve, reject);
              return;
            }

            if (status < 200 || status >= 300) {
              res.resume();
              return reject(new Error(`Failed to fetch image URL (HTTP ${status})`));
            }

            const declaredType = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
            if (declaredType && !['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream'].includes(declaredType)) {
              res.resume();
              return reject(new Error(`Unsupported remote content type '${declaredType}'. Only PNG, JPEG, and WebP images are allowed.`));
            }

            const contentLen = Number(res.headers['content-length'] || 0);
            if (contentLen > MAX_TEXTURE_BYTES) {
              res.resume();
              return reject(new Error(`Image exceeds maximum allowed size of ${MAX_TEXTURE_BYTES / (1024 * 1024)} MB`));
            }

            const chunks: Buffer[] = [];
            let total = 0;
            res.on('data', (chunk: Buffer) => {
              total += chunk.length;
              if (total > MAX_TEXTURE_BYTES) {
                req.destroy(new Error(`Image exceeds maximum allowed size of ${MAX_TEXTURE_BYTES / (1024 * 1024)} MB`));
                return;
              }
              chunks.push(chunk);
            });
            res.on('end', () => {
              const buffer = Buffer.concat(chunks);
              const sniffed = sniffImageMime(buffer);
              if (!sniffed) {
                return reject(new Error('Remote file is not a valid PNG, JPEG, or WebP image (file signature check failed)'));
              }
              resolve({ buffer, mimeType: sniffed });
            });
            res.on('error', reject);
          }
        );

        req.on('timeout', () => {
          req.destroy(new Error(`Image URL fetch timed out after ${REMOTE_FETCH_TIMEOUT_MS / 1000}s`));
        });
        req.on('error', reject);
        req.end();
      })
      .catch(reject);
  });
}

function formatTextureMeta(tex: UploadedTexture) {
  return {
    id: tex.id,
    name: tex.name,
    mimeType: tex.mimeType,
    sizeBytes: tex.sizeBytes,
    sizeKb: Number((tex.sizeBytes / 1024).toFixed(1)),
    source: tex.source,
    createdAt: tex.createdAt,
    previewUrl: `/api/textures/${tex.id}`,
  };
}

function storeTextureBuffer(buf: Buffer, name: string, source: 'upload' | 'url'): UploadedTexture {
  if (!buf || buf.length === 0) {
    throw new Error('Image data is empty');
  }
  if (buf.length > MAX_TEXTURE_BYTES) {
    throw new Error(`Image exceeds maximum allowed size of ${MAX_TEXTURE_BYTES / (1024 * 1024)} MB`);
  }
  const mimeType = sniffImageMime(buf);
  if (!mimeType) {
    throw new Error('Unsupported or invalid image file. Only PNG, JPEG, and WebP images are allowed (SVG/HTML/scripts are rejected).');
  }
  const tex: UploadedTexture = {
    id: `tex-${crypto.randomBytes(6).toString('hex')}`,
    name: sanitizeTextureName(name),
    mimeType,
    dataUrl: `data:${mimeType};base64,${buf.toString('base64')}`,
    sizeBytes: buf.length,
    source,
    createdAt: new Date().toISOString(),
  };
  uploadedTextures.push(tex);
  if (uploadedTextures.length > MAX_STORED_TEXTURES) {
    uploadedTextures.shift();
  }
  return tex;
}

function decodeBase64TextureInput(rawDataUrl?: unknown, rawBase64?: unknown, claimedMime?: unknown): Buffer {
  let b64 = '';
  let mimeFromPrefix = '';

  if (typeof rawDataUrl === 'string' && rawDataUrl.trim()) {
    const trimmed = rawDataUrl.trim();
    const match = trimmed.match(/^data:([^;,\s]+);base64,(.+)$/is);
    if (!match) {
      throw new Error('Invalid data_url format. Expected data:image/(png|jpeg|webp);base64,...');
    }
    mimeFromPrefix = match[1].toLowerCase().trim();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mimeFromPrefix)) {
      throw new Error(`Unsupported MIME type '${mimeFromPrefix}'. Only image/png, image/jpeg, and image/webp are allowed.`);
    }
    b64 = match[2].replace(/\s+/g, '');
  } else if (typeof rawBase64 === 'string' && rawBase64.trim()) {
    const mimeCheck = typeof claimedMime === 'string' ? claimedMime.toLowerCase().trim() : '';
    if (mimeCheck && !['image/png', 'image/jpeg', 'image/webp'].includes(mimeCheck)) {
      throw new Error(`Unsupported MIME type '${mimeCheck}'. Only image/png, image/jpeg, and image/webp are allowed.`);
    }
    b64 = rawBase64.trim().replace(/\s+/g, '');
  } else {
    throw new Error('Provide one of: data_url, base64, or image_url');
  }

  // Reject oversized base64 before allocating full buffer
  const approxBytes = Math.ceil((b64.length * 3) / 4);
  if (approxBytes > MAX_TEXTURE_BYTES + 1024) {
    throw new Error(`Image exceeds maximum allowed size of ${MAX_TEXTURE_BYTES / (1024 * 1024)} MB`);
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) {
    throw new Error('Invalid base64 image payload');
  }
  return Buffer.from(b64, 'base64');
}

function parseMultipartSingleFile(rawBody: Buffer, contentTypeHeader: string): { fileBuffer: Buffer; filename?: string; fields: Record<string, string> } {
  const bMatch = contentTypeHeader.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!bMatch) throw new Error('Missing multipart boundary');
  const boundary = Buffer.from(`--${bMatch[1] || bMatch[2]}`);
  const parts: Buffer[] = [];
  let start = rawBody.indexOf(boundary);
  while (start !== -1) {
    const next = rawBody.indexOf(boundary, start + boundary.length);
    if (next === -1) break;
    const part = rawBody.slice(start + boundary.length, next);
    parts.push(part);
    start = next;
  }

  let fileBuffer: Buffer | null = null;
  let filename: string | undefined;
  const fields: Record<string, string> = {};

  for (const part of parts) {
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd === -1) continue;
    const headerText = part.slice(0, headerEnd).toString('utf8');
    let body = part.slice(headerEnd + 4);
    if (body.length >= 2 && body[body.length - 2] === 13 && body[body.length - 1] === 10) {
      body = body.slice(0, body.length - 2);
    }
    const nameMatch = headerText.match(/name="([^"]+)"/i);
    if (!nameMatch) continue;
    const fieldName = nameMatch[1];
    const fnMatch = headerText.match(/filename="([^"]*)"/i);
    if (fnMatch) {
      if (!fileBuffer && body.length > 0) {
        fileBuffer = body;
        filename = path.basename(fnMatch[1] || 'upload.png');
      }
    } else {
      fields[fieldName] = body.toString('utf8').trim();
    }
  }

  if (!fileBuffer) throw new Error('No file found in multipart/form-data upload');
  return { fileBuffer, filename, fields };
}

function applyTextureToObject(
  tex: UploadedTexture,
  targetRef: string,
  options?: { texture_repeat?: any; bump_scale?: any; roughness?: any; metalness?: any }
): Scene3DObject {
  const needle = targetRef.trim().toLowerCase();
  const target = sceneObjects.find(
    o => o.id.toLowerCase() === needle || o.name.trim().toLowerCase() === needle
  );
  if (!target) {
    throw new Error(`Object not found for apply_to/object_id: ${targetRef}`);
  }
  pushUndoState();
  target.textureDataUrl = tex.dataUrl;
  target.textureName = tex.name;
  if (Array.isArray(options?.texture_repeat) && options.texture_repeat.length === 2) {
    const u = Math.min(100, Math.max(0.01, Number(options.texture_repeat[0]) || 1));
    const v = Math.min(100, Math.max(0.01, Number(options.texture_repeat[1]) || 1));
    target.textureRepeat = [u, v];
  } else if (!target.textureRepeat) {
    target.textureRepeat = [1, 1];
  }
  if (options?.bump_scale !== undefined && options?.bump_scale !== null && options?.bump_scale !== '') {
    target.bumpScale = Math.min(1, Math.max(0, Number(options.bump_scale) || 0));
  }
  if (options?.roughness !== undefined && options?.roughness !== null && options?.roughness !== '') {
    target.roughness = Math.min(1, Math.max(0, Number(options.roughness)));
  }
  if (options?.metalness !== undefined && options?.metalness !== null && options?.metalness !== '') {
    target.metalness = Math.min(1, Math.max(0, Number(options.metalness)));
  }
  return target;
}

function findStoredTexture(idOrName: string): UploadedTexture | undefined {
  const needle = idOrName.trim().toLowerCase();
  if (!needle) return undefined;
  return (
    uploadedTextures.find(t => t.id.toLowerCase() === needle) ||
    [...uploadedTextures].reverse().find(t => t.name.trim().toLowerCase() === needle)
  );
}

interface LogEntry {
  id: string;
  timestamp: string;
  type: 'connection' | 'disconnection' | 'tool_call' | 'request' | 'error';
  details: any;
}

const requestLogs: LogEntry[] = [];
function addLog(type: LogEntry['type'], details: any) {
  const entry: LogEntry = {
    id: Math.random().toString(36).substring(2, 9),
    timestamp: new Date().toISOString(),
    type,
    details,
  };
  requestLogs.unshift(entry);
  if (requestLogs.length > 50) requestLogs.pop();
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // Global CORS headers
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, Accept');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  // Create MCP Server instance
  const mcpServer = new Server(
    {
      name: "mcp-3d-scene-server",
      version: "2.0.0",
    },
    {
      capabilities: {
        tools: {},
      },
    }
  );

  // Documented conventions banner to prepend to tool descriptions
  const CONVENTIONS_DOC = `[3D Conventions: Y-Up, X-Right, Z-Forward. Rotation in Degrees [0-360]. Pivot at center [0,0,0]. Dimensions at scale 1: Box 1x1x1, Sphere d=1.5, Cylinder h=1.2 r=0.6, Capsule h=1.6 r=0.4, Cone h=1.4 r=0.7, Torus R=0.6 r=0.22, Pyramid h=1.4 base=1.2, Plane 1.6x1.6, Curved Tube along points.]`;

  const toolsList = [
    {
      name: "render_scene",
      description: `Render and return a PNG screenshot image of the 3D scene from a specified camera angle. Essential for visually verifying model alignment, spotting floating ears, detached necks, or checking proportions. ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {
          camera_angle: {
            type: "string",
            enum: ["isometric", "front", "side", "top", "three-quarters", "back"],
            description: "Camera preset view angle (default: 'isometric')",
          },
          camera_position: {
            type: "array",
            items: { type: "number" },
            description: "Optional custom [x, y, z] camera coordinate override",
          },
          camera_target: {
            type: "array",
            items: { type: "number" },
            description: "Optional [x, y, z] lookAt target (default: [0, 1.2, 0])",
          },
          width: {
            type: "number",
            description: "Render width in pixels (default: 640)",
          },
          height: {
            type: "number",
            description: "Render height in pixels (default: 480)",
          },
        },
      },
    },
    {
      name: "batch_add_objects",
      description: `Add multiple 3D objects in a single call (e.g. entire animals, reindeer, characters with body, legs, neck, head, antlers). Optionally auto-assigns all created shapes to a named group. ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {
          group_name: {
            type: "string",
            description: "Optional group name to bundle all created objects into (e.g. 'Reindeer')",
          },
          objects: {
            type: "array",
            description: "Array of object definitions to create",
            items: {
              type: "object",
              properties: {
                type: {
                  type: "string",
                  enum: ["box", "sphere", "cylinder", "cone", "capsule", "torus", "plane", "pyramid", "curved_tube"],
                  description: "Primitive shape type",
                },
                name: { type: "string", description: "Name (e.g. 'Antler Left', 'Leg FL')" },
                color: { type: "string", description: "Hex color code, e.g. '#78350f'" },
                position: { type: "array", items: { type: "number" }, description: "[x, y, z] position coordinates" },
                rotation: { type: "array", items: { type: "number" }, description: "[rx, ry, rz] in DEGREES" },
                scale: { type: "array", items: { type: "number" }, description: "[sx, sy, sz] scale factor" },
                wireframe: { type: "boolean", description: "Whether to render wireframe polygon edges" },
                points: {
                  type: "array",
                  items: { type: "array", items: { type: "number" } },
                  description: "For curved_tube: list of 3D control points [[x,y,z], ...]",
                },
              },
              required: ["type"],
            },
          },
        },
        required: ["objects"],
      },
    },
    {
      name: "attach_object",
      description: `Automatically align and attach an object to another object using connection points (e.g. attach bottom of antler to top of head). Removes coordinate guesswork. ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {
          source_id: {
            type: "string",
            description: "ID or name of the object to move (e.g. antler)",
          },
          target_id: {
            type: "string",
            description: "ID or name of the reference object (e.g. head)",
          },
          source_point: {
            type: "string",
            enum: ["top", "bottom", "center", "left", "right", "front", "back"],
            description: "Attachment point on the source object (e.g. 'bottom')",
          },
          target_point: {
            type: "string",
            enum: ["top", "bottom", "center", "left", "right", "front", "back"],
            description: "Attachment point on the target object (e.g. 'top')",
          },
          offset: {
            type: "array",
            items: { type: "number" },
            description: "Optional [dx, dy, dz] fine-tuning adjustment offset",
          },
        },
        required: ["source_id", "target_id", "source_point", "target_point"],
      },
    },
    {
      name: "list_objects",
      description: `List all 3D objects currently in the scene with full transforms (position, rotation in degrees, scale), colors, parent group, and calculated 3D bounding boxes and connection points. ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "add_object",
      description: `Add a single 3D primitive polygon object. Supports box, sphere, cylinder, cone, capsule, torus, plane, pyramid, and curved_tube. ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["box", "sphere", "cylinder", "cone", "capsule", "torus", "plane", "pyramid", "curved_tube"],
            description: "Primitive shape type",
          },
          name: { type: "string", description: "Label or title" },
          color: { type: "string", description: "Hex color code, e.g. '#6366f1'" },
          position: { type: "array", items: { type: "number" }, description: "[x, y, z] coordinates" },
          rotation: { type: "array", items: { type: "number" }, description: "[rx, ry, rz] in DEGREES" },
          scale: { type: "array", items: { type: "number" }, description: "[sx, sy, sz] scale factor" },
          wireframe: { type: "boolean", description: "Toggle wireframe display" },
          group_id: { type: "string", description: "Optional group ID or name" },
          points: {
            type: "array",
            items: { type: "array", items: { type: "number" } },
            description: "For curved_tube: list of 3D control points [[x,y,z], ...]",
          },
        },
        required: ["type"],
      },
    },
    {
      name: "modify_object",
      description: `Edit position, rotation (in degrees), scale, color, wireframe, roughness, metalness, or texture maps of an existing 3D object by ID or name. ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Object ID or name" },
          name: { type: "string", description: "New name" },
          position: { type: "array", items: { type: "number" }, description: "New [x, y, z] position" },
          rotation: { type: "array", items: { type: "number" }, description: "New [rx, ry, rz] in DEGREES" },
          scale: { type: "array", items: { type: "number" }, description: "New [sx, sy, sz] scale" },
          color: { type: "string", description: "New hex color" },
          wireframe: { type: "boolean", description: "Toggle wireframe" },
          roughness: { type: "number", description: "PBR roughness (0 to 1)" },
          metalness: { type: "number", description: "PBR metalness (0 to 1)" },
          textureDataUrl: { type: ["string", "null"], description: "Base64 image data URL for diffuse texture (null to clear)" },
          bumpMapDataUrl: { type: ["string", "null"], description: "Base64 grayscale data URL for bump map (null to clear)" },
          textureName: { type: ["string", "null"], description: "Friendly label for the texture" },
          textureRepeat: { type: "array", items: { type: "number" }, description: "[repeatX, repeatY] UV tiling" },
          bumpScale: { type: "number", description: "Bump map depth strength (0 to 0.3)" },
        },
        required: ["id"],
      },
    },
    {
      name: "delete_object",
      description: `Delete an object from the scene by its ID or name.`,
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "Object ID or name" },
        },
        required: ["id"],
      },
    },
    {
      name: "create_group",
      description: `Group multiple objects together (e.g. 'Reindeer', 'Antlers') so they can be transformed, duplicated, or deleted as a unit.`,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Group name (e.g. 'Reindeer')" },
          object_ids: {
            type: "array",
            items: { type: "string" },
            description: "List of object IDs or names to include in the group",
          },
        },
        required: ["name", "object_ids"],
      },
    },
    {
      name: "transform_group",
      description: `Move, rotate, or scale an entire group and all its child objects together (e.g. move the whole animal).`,
      inputSchema: {
        type: "object",
        properties: {
          group_id_or_name: { type: "string", description: "Group ID or name" },
          offset_position: { type: "array", items: { type: "number" }, description: "[dx, dy, dz] delta translation" },
          offset_rotation: { type: "array", items: { type: "number" }, description: "[drx, dry, drz] delta rotation in DEGREES" },
          scale_multiplier: { type: "number", description: "Uniform scale multiplier" },
        },
        required: ["group_id_or_name"],
      },
    },
    {
      name: "duplicate_group",
      description: `Duplicate an entire group and all its children with a position offset (e.g. clone a reindeer to create a herd).`,
      inputSchema: {
        type: "object",
        properties: {
          group_id_or_name: { type: "string", description: "Group ID or name to clone" },
          new_group_name: { type: "string", description: "Name for the duplicated group" },
          offset: { type: "array", items: { type: "number" }, description: "[dx, dy, dz] offset to place the copy" },
        },
        required: ["group_id_or_name"],
      },
    },
    {
      name: "delete_group",
      description: `Delete a group and all its member objects.`,
      inputSchema: {
        type: "object",
        properties: {
          group_id_or_name: { type: "string", description: "Group ID or name to delete" },
        },
        required: ["group_id_or_name"],
      },
    },
    {
      name: "list_groups",
      description: `List all groups and their member objects.`,
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "save_snapshot",
      description: `Save a named snapshot of the current 3D scene (e.g. 'before_antlers') to safely try experimental changes. If a snapshot with the same name already exists, it updates that snapshot.`,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Snapshot label or title" },
        },
        required: ["name"],
      },
    },
    {
      name: "restore_snapshot",
      description: `Restore the 3D scene (objects and groups) from a previously saved snapshot by name or ID.`,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Snapshot label or ID to restore" },
          id: { type: "string", description: "Optional snapshot ID (e.g. 'snap-...')" },
        },
      },
    },
    {
      name: "undo",
      description: `Revert the 3D scene to the state before the last modifying operation.`,
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "list_snapshots",
      description: `List all saved scene snapshots.`,
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "clear_scene",
      description: `Clear all 3D objects and groups from the scene.`,
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "export_scene",
      description: `Export the current 3D scene objects with real triangulated meshes, normals, UVs, and textures to Wavefront OBJ (.obj), companion MTL (.mtl), or glTF 2.0 (.gltf with embedded textures). ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {
          format: {
            type: "string",
            enum: ["obj", "mtl", "gltf"],
            description: "Target format: 'obj', 'mtl', or 'gltf' (default: 'obj')",
          },
        },
      },
    },
    {
      name: "import_scene",
      description: `Import 3D models into the scene from Wavefront OBJ (.obj) or glTF 2.0 (.gltf) text. Parses objects, vertices, transforms, and colors. ${CONVENTIONS_DOC}`,
      inputSchema: {
        type: "object",
        properties: {
          format: {
            type: "string",
            enum: ["obj", "gltf"],
            description: "Format of the input model data: 'obj' or 'gltf'",
          },
          content: {
            type: "string",
            description: "Raw Wavefront OBJ text or glTF 2.0 JSON string",
          },
          merge: {
            type: "boolean",
            description: "Whether to append to the existing scene (true) or replace all objects (false). Default: true",
          },
        },
        required: ["content"],
      },
    },
    {
      name: "import_texture",
      description: `Upload or import a texture image (PNG, JPEG, or WebP, max 5 MB) into the server texture library and optionally apply it directly to a 3D object. Accepts a base64 data URL (data_url), raw base64 string (base64), a same-site relative site_path (e.g. '/imageblocks/gallery/photo.jpg' on PHP/Apache hosting — reads directly from disk without an external fetch), or a public http/https image URL (image_url). SVG/HTML and private/local URLs are rejected. For raw binary or multipart file uploads, POST directly to /api/textures/upload.`,
      inputSchema: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description: "Human-readable texture name (e.g. 'Brick Wall', 'Wood Grain')",
          },
          site_path: {
            type: "string",
            description: "Relative public path on this same website (e.g. '/imageblocks/gallery/img.jpg'). Reads directly from disk on the deployed PHP host with no external HTTP fetch.",
          },
          data_url: {
            type: "string",
            description: "Data URL string (data:image/png;base64,... or image/jpeg or image/webp)",
          },
          base64: {
            type: "string",
            description: "Raw base64-encoded PNG, JPEG, or WebP image bytes (alternative to data_url)",
          },
          mime_type: {
            type: "string",
            enum: ["image/png", "image/jpeg", "image/webp"],
            description: "Optional MIME type hint when using 'base64' (verified against file signature bytes)",
          },
          image_url: {
            type: "string",
            description: "Public http:// or https:// URL pointing to a PNG, JPEG, or WebP image (alternative to data_url/base64/site_path)",
          },
          apply_to: {
            type: "string",
            description: "Optional object ID or exact object name to immediately apply the imported texture to",
          },
          texture_repeat: {
            type: "array",
            items: { type: "number" },
            description: "Optional UV tiling repeat [u, v] when applying to an object (default: [1, 1])",
          },
          bump_scale: {
            type: "number",
            description: "Optional bump map strength (0 to 1)",
          },
          roughness: {
            type: "number",
            description: "Optional PBR roughness (0 to 1)",
          },
          metalness: {
            type: "number",
            description: "Optional PBR metalness (0 to 1)",
          },
        },
      },
    },
    {
      name: "list_textures",
      description: "List all uploaded and imported textures stored in the server texture library (metadata only: ID, name, MIME type, size, source, preview URL).",
      inputSchema: {
        type: "object",
        properties: {},
      },
    },
    {
      name: "apply_texture",
      description: "Apply a previously imported texture from the server library to a 3D scene object by texture ID/name and object ID/name.",
      inputSchema: {
        type: "object",
        properties: {
          texture_id: {
            type: "string",
            description: "ID (e.g. 'tex-...') or exact name of the stored texture",
          },
          texture_name: {
            type: "string",
            description: "Alternative to texture_id: exact name of the stored texture",
          },
          object_id: {
            type: "string",
            description: "ID or exact name of the target 3D object",
          },
          texture_repeat: {
            type: "array",
            items: { type: "number" },
            description: "Optional UV tiling repeat [u, v]",
          },
          bump_scale: {
            type: "number",
            description: "Optional bump strength (0 to 1)",
          },
          roughness: {
            type: "number",
            description: "Optional PBR roughness (0 to 1)",
          },
          metalness: {
            type: "number",
            description: "Optional PBR metalness (0 to 1)",
          },
        },
        required: ["object_id"],
      },
    },
    {
      name: "delete_texture",
      description: "Delete a texture from the server texture library by ID or exact name.",
      inputSchema: {
        type: "object",
        properties: {
          texture_id: {
            type: "string",
            description: "ID (e.g. 'tex-...') or exact name of the stored texture",
          },
          texture_name: {
            type: "string",
            description: "Alternative to texture_id: exact name of the stored texture",
          },
        },
      },
    },
    {
      name: "hello",
      description: `Returns a friendly hello response.`,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Optional name" },
        },
      },
    },
  ];

  mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
    addLog('request', { method: 'tools/list' });
    return { tools: toolsList };
  });

  // Central Tool Executor (async to support safe remote image fetching)
  const executeToolCall = async (name: string, args: any) => {
    if (name === "hello" || name === "say_hello") {
      const rawName = args?.name ? String(args.name).trim() : '';
      const text = rawName ? `hello, ${rawName}!` : `hello`;
      return { content: [{ type: "text", text }] };
    }

    if (name === "render_scene") {
      const angle = args?.camera_angle || 'isometric';
      const w = Number(args?.width) || 640;
      const h = Number(args?.height) || 480;

      const render = renderSceneToPng(sceneObjects, {
        cameraAngle: angle,
        cameraPosition: args?.camera_position,
        cameraTarget: args?.camera_target,
        width: w,
        height: h,
      });

      return {
        content: [
          {
            type: "image",
            data: render.base64,
            mimeType: "image/png",
          },
          {
            type: "text",
            text: `Rendered 3D Scene (${sceneObjects.length} objects) from '${angle}' angle at [${render.cameraPosition.join(', ')}] looking at [${render.cameraTarget.join(', ')}].\n\n![3D Scene Render](${render.dataUrl})`,
          },
        ],
      };
    }

    if (name === "batch_add_objects") {
      pushUndoState();
      const rawList = Array.isArray(args?.objects) ? args.objects : [];
      if (rawList.length === 0) {
        throw new Error("No objects provided in 'objects' array");
      }

      let group: SceneGroup | null = null;
      if (args?.group_name) {
        group = {
          id: 'grp-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
          name: String(args.group_name),
          objectIds: [],
        };
        sceneGroups.push(group);
      }

      const created: Scene3DObject[] = [];
      rawList.forEach((spec: any, idx: number) => {
        const type = (spec.type || 'box').toLowerCase();
        const id = 'obj-' + Date.now().toString(36) + '-' + idx + '-' + Math.random().toString(36).substring(2, 5);
        const objName = spec.name || `${type.charAt(0).toUpperCase() + type.slice(1)} ${sceneObjects.length + 1}`;
        const color = spec.color || '#6366f1';
        const position = Array.isArray(spec.position) ? [Number(spec.position[0]), Number(spec.position[1]), Number(spec.position[2])] : [0, 1, 0];
        const rotation = Array.isArray(spec.rotation) ? [Number(spec.rotation[0]), Number(spec.rotation[1]), Number(spec.rotation[2])] : [0, 0, 0];
        const scale = Array.isArray(spec.scale) ? [Number(spec.scale[0]), Number(spec.scale[1]), Number(spec.scale[2])] : [1, 1, 1];

        const newObj: Scene3DObject = {
          id,
          name: objName,
          type: type as any,
          position: position as any,
          rotation: rotation as any,
          scale: scale as any,
          color,
          wireframe: Boolean(spec.wireframe),
          roughness: 0.3,
          metalness: 0.2,
          groupId: group?.id,
          points: spec.points,
        };

        sceneObjects.push(newObj);
        created.push(newObj);
        if (group) group.objectIds.push(newObj.id);
      });

      const summary = created.map(o => `'${o.name}' [${o.id}]`).join(', ');
      return {
        content: [{
          type: "text",
          text: `Batch added ${created.length} objects successfully${group ? ` into group '${group.name}' [${group.id}]` : ''}: ${summary}. Total scene objects: ${sceneObjects.length}.`,
        }],
      };
    }

    if (name === "attach_object") {
      pushUndoState();
      const sourceId = String(args?.source_id || '').toLowerCase();
      const targetId = String(args?.target_id || '').toLowerCase();

      const sourceObj = sceneObjects.find(o => o.id.toLowerCase() === sourceId || o.name.toLowerCase() === sourceId);
      const targetObj = sceneObjects.find(o => o.id.toLowerCase() === targetId || o.name.toLowerCase() === targetId);

      if (!sourceObj) throw new Error(`Source object not found: '${args?.source_id}'`);
      if (!targetObj) throw new Error(`Target object not found: '${args?.target_id}'`);

      const sourcePoint = (args?.source_point || 'bottom').toLowerCase() as AttachmentPoint;
      const targetPoint = (args?.target_point || 'top').toLowerCase() as AttachmentPoint;
      const offset = Array.isArray(args?.offset) ? [Number(args.offset[0]), Number(args.offset[1]), Number(args.offset[2])] : [0, 0, 0];

      const srcBBox = computeBoundingBox(sourceObj);
      const tgtBBox = computeBoundingBox(targetObj);

      const srcPt = srcBBox.attachmentPoints[sourcePoint] || srcBBox.center;
      const tgtPt = tgtBBox.attachmentPoints[targetPoint] || tgtBBox.center;

      // Delta: how far source pivot must move so that srcPt equals tgtPt
      const deltaX = tgtPt[0] - srcPt[0] + offset[0];
      const deltaY = tgtPt[1] - srcPt[1] + offset[1];
      const deltaZ = tgtPt[2] - srcPt[2] + offset[2];

      sourceObj.position = [
        Math.round((sourceObj.position[0] + deltaX) * 100) / 100,
        Math.round((sourceObj.position[1] + deltaY) * 100) / 100,
        Math.round((sourceObj.position[2] + deltaZ) * 100) / 100,
      ];

      return {
        content: [{
          type: "text",
          text: `Attached '${sourceObj.name}' (${sourcePoint}) to '${targetObj.name}' (${targetPoint}). New position for '${sourceObj.name}': [${sourceObj.position.join(', ')}].`,
        }],
      };
    }

    if (name === "create_group") {
      pushUndoState();
      const grpName = String(args?.name || 'New Group');
      const objIds = (args?.object_ids || []).map((s: string) => String(s).toLowerCase());
      const matched = sceneObjects.filter(o => objIds.includes(o.id.toLowerCase()) || objIds.includes(o.name.toLowerCase()));

      const newGroup: SceneGroup = {
        id: 'grp-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
        name: grpName,
        objectIds: matched.map(o => o.id),
      };

      matched.forEach(o => { o.groupId = newGroup.id; });
      sceneGroups.push(newGroup);

      return {
        content: [{
          type: "text",
          text: `Created group '${newGroup.name}' (ID: ${newGroup.id}) containing ${matched.length} objects: ${matched.map(o => o.name).join(', ')}.`,
        }],
      };
    }

    if (name === "transform_group") {
      pushUndoState();
      const target = String(args?.group_id_or_name || '').toLowerCase();
      const group = sceneGroups.find(g => g.id.toLowerCase() === target || g.name.toLowerCase() === target);
      if (!group) throw new Error(`Group not found: '${args?.group_id_or_name}'`);

      const dx = args?.offset_position?.[0] || 0;
      const dy = args?.offset_position?.[1] || 0;
      const dz = args?.offset_position?.[2] || 0;
      const drx = args?.offset_rotation?.[0] || 0;
      const dry = args?.offset_rotation?.[1] || 0;
      const drz = args?.offset_rotation?.[2] || 0;
      const sm = Number(args?.scale_multiplier) || 1;

      const members = sceneObjects.filter(o => group.objectIds.includes(o.id));
      members.forEach(o => {
        o.position = [o.position[0] + dx, o.position[1] + dy, o.position[2] + dz];
        o.rotation = [(o.rotation[0] + drx) % 360, (o.rotation[1] + dry) % 360, (o.rotation[2] + drz) % 360];
        if (sm !== 1) {
          o.scale = [o.scale[0] * sm, o.scale[1] * sm, o.scale[2] * sm];
        }
      });

      return {
        content: [{
          type: "text",
          text: `Transformed group '${group.name}' (${members.length} objects). Position offset: [${dx}, ${dy}, ${dz}], Rotation offset: [${drx}, ${dry}, ${drz}] deg, Scale multiplier: ${sm}.`,
        }],
      };
    }

    if (name === "duplicate_group") {
      pushUndoState();
      const target = String(args?.group_id_or_name || '').toLowerCase();
      const group = sceneGroups.find(g => g.id.toLowerCase() === target || g.name.toLowerCase() === target);
      if (!group) throw new Error(`Group not found: '${args?.group_id_or_name}'`);

      const offset = Array.isArray(args?.offset) ? [Number(args.offset[0]), Number(args.offset[1]), Number(args.offset[2])] : [5, 0, 0];
      const newName = args?.new_group_name || `${group.name} (Copy)`;

      const newGroup: SceneGroup = {
        id: 'grp-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6),
        name: newName,
        objectIds: [],
      };

      const members = sceneObjects.filter(o => group.objectIds.includes(o.id));
      const clonedMembers: Scene3DObject[] = [];

      members.forEach(orig => {
        const cloneId = 'obj-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
        const cloneObj: Scene3DObject = {
          ...JSON.parse(JSON.stringify(orig)),
          id: cloneId,
          name: `${orig.name} (Copy)`,
          groupId: newGroup.id,
          position: [orig.position[0] + offset[0], orig.position[1] + offset[1], orig.position[2] + offset[2]],
        };
        sceneObjects.push(cloneObj);
        newGroup.objectIds.push(cloneId);
        clonedMembers.push(cloneObj);
      });

      sceneGroups.push(newGroup);

      return {
        content: [{
          type: "text",
          text: `Duplicated group '${group.name}' to '${newGroup.name}' (ID: ${newGroup.id}) with offset [${offset.join(', ')}]. Cloned ${clonedMembers.length} objects.`,
        }],
      };
    }

    if (name === "delete_group") {
      pushUndoState();
      const target = String(args?.group_id_or_name || '').toLowerCase();
      const gIndex = sceneGroups.findIndex(g => g.id.toLowerCase() === target || g.name.toLowerCase() === target);
      if (gIndex === -1) throw new Error(`Group not found: '${args?.group_id_or_name}'`);

      const group = sceneGroups.splice(gIndex, 1)[0];
      const countBefore = sceneObjects.length;
      sceneObjects = sceneObjects.filter(o => !group.objectIds.includes(o.id));
      const removedCount = countBefore - sceneObjects.length;

      return {
        content: [{
          type: "text",
          text: `Deleted group '${group.name}' and its ${removedCount} member objects.`,
        }],
      };
    }

    if (name === "list_groups") {
      if (sceneGroups.length === 0) {
        return { content: [{ type: "text", text: `No groups created yet. Use 'create_group' or 'batch_add_objects' with group_name.` }] };
      }
      const summary = sceneGroups.map(g => `- [${g.id}] '${g.name}': ${g.objectIds.length} objects`).join('\n');
      return { content: [{ type: "text", text: `Scene Groups (${sceneGroups.length}):\n${summary}` }] };
    }

    if (name === "save_snapshot") {
      const snapName = String(args?.name || `Snapshot ${savedSnapshots.length + 1}`).trim() || `Snapshot ${savedSnapshots.length + 1}`;
      const existingIdx = savedSnapshots.findIndex(s => s.name.toLowerCase() === snapName.toLowerCase());
      const snap: SceneSnapshot = {
        id: existingIdx >= 0
          ? savedSnapshots[existingIdx].id
          : 'snap-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 5),
        name: snapName,
        timestamp: new Date().toISOString(),
        objects: JSON.parse(JSON.stringify(sceneObjects)),
        groups: JSON.parse(JSON.stringify(sceneGroups)),
      };
      if (existingIdx >= 0) {
        savedSnapshots[existingIdx] = snap;
      } else {
        savedSnapshots.push(snap);
      }
      return {
        content: [{
          type: "text",
          text: `${existingIdx >= 0 ? 'Updated' : 'Saved'} snapshot '${snap.name}' (ID: ${snap.id}) containing ${snap.objects.length} objects and ${snap.groups.length} groups.`,
        }],
      };
    }

    if (name === "restore_snapshot") {
      const rawLookup = args?.id ?? args?.snapshot_id ?? args?.name ?? args?.snapshot_name ?? args?.snapshot ?? '';
      const target = String(rawLookup).trim().replace(/^['"]+|['"]+$/g, '').toLowerCase();
      if (!target) {
        throw new Error("Missing snapshot 'name' or 'id' to restore.");
      }

      // Search newest to oldest: exact ID first, then exact name
      const reversed = [...savedSnapshots].reverse();
      const snap =
        reversed.find(s => s.id.toLowerCase() === target) ||
        reversed.find(s => s.name.trim().toLowerCase() === target);

      if (!snap) {
        const available = savedSnapshots.map(s => `'${s.name}' [${s.id}]`).join(', ');
        throw new Error(`Snapshot not found: '${rawLookup}'.${available ? ` Available snapshots: ${available}` : ' No snapshots saved.'}`);
      }

      pushUndoState();
      sceneObjects = JSON.parse(JSON.stringify(snap.objects || []));
      sceneGroups = JSON.parse(JSON.stringify(snap.groups || []));

      return {
        content: [{
          type: "text",
          text: `Restored scene from snapshot '${snap.name}' [${snap.id}] (${sceneObjects.length} objects, ${sceneGroups.length} groups).`,
        }],
      };
    }

    if (name === "undo") {
      if (undoHistory.length === 0) {
        throw new Error("No undo history available.");
      }
      const previous = undoHistory.pop()!;
      sceneObjects = previous.objects;
      sceneGroups = previous.groups;
      return {
        content: [{
          type: "text",
          text: `Reverted to previous state. Scene now has ${sceneObjects.length} objects.`,
        }],
      };
    }

    if (name === "list_snapshots") {
      if (savedSnapshots.length === 0) {
        return { content: [{ type: "text", text: `No snapshots saved yet. Use 'save_snapshot' to bookmark scene states.` }] };
      }
      const summary = savedSnapshots.map(s => `- '${s.name}' [${s.id}] saved at ${new Date(s.timestamp).toLocaleTimeString()} (${s.objects.length} objects)`).join('\n');
      return { content: [{ type: "text", text: `Saved Snapshots (${savedSnapshots.length}):\n${summary}` }] };
    }

    if (name === "list_objects") {
      if (sceneObjects.length === 0) {
        return {
          content: [{
            type: "text",
            text: `Scene is currently empty. Use 'add_object' or 'batch_add_objects' to add 3D primitive polygon meshes.`,
          }],
        };
      }

      const summary = sceneObjects.map(o => {
        const bbox = computeBoundingBox(o);
        const grp = sceneGroups.find(g => g.id === o.groupId);
        return [
          `- [${o.id}] '${o.name}' (${o.type})${grp ? ` in Group '${grp.name}'` : ''}`,
          `  Transform: Pos [${o.position.join(', ')}] | Rot [${o.rotation.join(', ')}] deg | Scale [${o.scale.join(', ')}]`,
          `  Color: ${o.color} | Wireframe: ${o.wireframe} | Roughness: ${o.roughness ?? 0.35} | Metalness: ${o.metalness ?? 0.2}${o.textureDataUrl ? ` | Texture: '${o.textureName || 'Custom'}'` : ''}`,
          `  BoundingBox: Min [${bbox.min.join(', ')}] | Max [${bbox.max.join(', ')}] | Size [${bbox.size.join(', ')}]`,
          `  Attachment Points: Top [${bbox.attachmentPoints.top.join(', ')}] | Bottom [${bbox.attachmentPoints.bottom.join(', ')}] | Center [${bbox.attachmentPoints.center.join(', ')}]`,
        ].join('\n');
      }).join('\n\n');

      return {
        content: [{
          type: "text",
          text: `3D Scene Objects (${sceneObjects.length}):\n${summary}`,
        }],
      };
    }

    if (name === "add_object") {
      pushUndoState();
      const type = (args?.type || 'box').toLowerCase();
      const id = 'obj-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
      const objName = args?.name || `${type.charAt(0).toUpperCase() + type.slice(1)} ${sceneObjects.length + 1}`;
      const color = args?.color || '#6366f1';
      const pos = Array.isArray(args?.position) ? [Number(args.position[0]), Number(args.position[1]), Number(args.position[2])] : [(Math.random() - 0.5) * 4, 1, (Math.random() - 0.5) * 2];
      const rot = Array.isArray(args?.rotation) ? [Number(args.rotation[0]), Number(args.rotation[1]), Number(args.rotation[2])] : [0, 0, 0];
      const scale = Array.isArray(args?.scale) ? [Number(args.scale[0]), Number(args.scale[1]), Number(args.scale[2])] : [1, 1, 1];

      let groupId: string | undefined = undefined;
      if (args?.group_id) {
        const g = sceneGroups.find(grp => grp.id.toLowerCase() === String(args.group_id).toLowerCase() || grp.name.toLowerCase() === String(args.group_id).toLowerCase());
        if (g) {
          groupId = g.id;
          g.objectIds.push(id);
        }
      }

      const newObj: Scene3DObject = {
        id,
        name: objName,
        type: type as any,
        position: pos as any,
        rotation: rot as any,
        scale: scale as any,
        color,
        wireframe: Boolean(args?.wireframe),
        roughness: typeof args?.roughness === 'number' ? Math.max(0, Math.min(1, args.roughness)) : 0.3,
        metalness: typeof args?.metalness === 'number' ? Math.max(0, Math.min(1, args.metalness)) : 0.2,
        groupId,
        points: args?.points,
        textureDataUrl: typeof args?.textureDataUrl === 'string' ? args.textureDataUrl : undefined,
        bumpMapDataUrl: typeof args?.bumpMapDataUrl === 'string' ? args.bumpMapDataUrl : undefined,
        textureName: typeof args?.textureName === 'string' ? args.textureName : undefined,
        textureRepeat: Array.isArray(args?.textureRepeat) && args.textureRepeat.length === 2
          ? [Number(args.textureRepeat[0]) || 1, Number(args.textureRepeat[1]) || 1]
          : undefined,
        bumpScale: typeof args?.bumpScale === 'number' ? args.bumpScale : undefined,
      };

      sceneObjects.push(newObj);
      const bbox = computeBoundingBox(newObj);
      return {
        content: [{
          type: "text",
          text: `Added 3D object '${newObj.name}' (${newObj.type}) [${newObj.id}]. Position: [${pos.join(', ')}], BoundingBox Size: [${bbox.size.join(', ')}].`,
        }],
      };
    }

    if (name === "modify_object") {
      pushUndoState();
      const targetId = String(args?.id || '').toLowerCase();
      const obj = sceneObjects.find(o => o.id.toLowerCase() === targetId || o.name.toLowerCase() === targetId);
      if (!obj) throw new Error(`Object not found with id or name '${args?.id}'`);

      if (Array.isArray(args?.position)) obj.position = [Number(args.position[0]), Number(args.position[1]), Number(args.position[2])];
      if (Array.isArray(args?.rotation)) obj.rotation = [Number(args.rotation[0]), Number(args.rotation[1]), Number(args.rotation[2])];
      if (Array.isArray(args?.scale)) obj.scale = [Number(args.scale[0]), Number(args.scale[1]), Number(args.scale[2])];
      if (args?.color) obj.color = String(args.color);
      if (typeof args?.wireframe === 'boolean') obj.wireframe = args.wireframe;
      if (args?.name) obj.name = String(args.name);
      if (typeof args?.roughness === 'number') obj.roughness = Math.max(0, Math.min(1, args.roughness));
      if (typeof args?.metalness === 'number') obj.metalness = Math.max(0, Math.min(1, args.metalness));
      if ('textureDataUrl' in (args || {})) obj.textureDataUrl = args.textureDataUrl ? String(args.textureDataUrl) : null;
      if ('bumpMapDataUrl' in (args || {})) obj.bumpMapDataUrl = args.bumpMapDataUrl ? String(args.bumpMapDataUrl) : null;
      if ('textureName' in (args || {})) obj.textureName = args.textureName ? String(args.textureName) : null;
      if (Array.isArray(args?.textureRepeat) && args.textureRepeat.length === 2) {
        obj.textureRepeat = [Math.max(0.1, Number(args.textureRepeat[0]) || 1), Math.max(0.1, Number(args.textureRepeat[1]) || 1)];
      }
      if (typeof args?.bumpScale === 'number') obj.bumpScale = Math.max(0, Math.min(0.3, args.bumpScale));

      const bbox = computeBoundingBox(obj);
      return {
        content: [{
          type: "text",
          text: `Updated 3D object '${obj.name}' [${obj.id}]. Position: [${obj.position.join(', ')}], Rotation: [${obj.rotation.join(', ')}] deg, Scale: [${obj.scale.join(', ')}], BoundingBox: Min [${bbox.min.join(', ')}] Max [${bbox.max.join(', ')}].`,
        }],
      };
    }

    if (name === "delete_object") {
      pushUndoState();
      const targetId = String(args?.id || '').toLowerCase();
      const index = sceneObjects.findIndex(o => o.id.toLowerCase() === targetId || o.name.toLowerCase() === targetId);
      if (index === -1) throw new Error(`Object not found with id '${args?.id}'`);

      const removed = sceneObjects.splice(index, 1)[0];
      sceneGroups.forEach(g => {
        g.objectIds = g.objectIds.filter(id => id !== removed.id);
      });

      return {
        content: [{
          type: "text",
          text: `Deleted 3D object '${removed.name}' [${removed.id}] from scene. Remaining objects: ${sceneObjects.length}.`,
        }],
      };
    }

    if (name === "clear_scene") {
      pushUndoState();
      const count = sceneObjects.length;
      sceneObjects = [];
      sceneGroups = [];
      return {
        content: [{
          type: "text",
          text: `Cleared scene. Removed ${count} objects and all groups.`,
        }],
      };
    }

    if (name === "export_scene") {
      const fmt = String(args?.format || 'obj').toLowerCase();
      if (fmt === 'gltf') {
        const gltf = exportSceneToGltf(sceneObjects, sceneGroups) as any;
        const gltfStr = JSON.stringify(gltf, null, 2);
        const texCount = Array.isArray(gltf.textures) ? gltf.textures.length : 0;
        return {
          content: [
            {
              type: "text",
              text: `Exported 3D Scene to glTF 2.0 (${sceneObjects.length} objects, ${texCount} embedded textures, UVs & normals included, ${gltfStr.length} bytes):\n\n\`\`\`json\n${gltfStr.substring(0, 1500)}${gltfStr.length > 1500 ? '\n... (truncated for chat; download full glTF via UI or /api/scene/export?format=gltf&download=true)' : ''}\n\`\`\``,
            },
          ],
        };
      } else if (fmt === 'mtl') {
        const { mtl, textures } = exportSceneToMtl(sceneObjects);
        return {
          content: [
            {
              type: "text",
              text: `Exported companion Wavefront MTL (${sceneObjects.length} materials, ${textures.length} texture maps):\n\n\`\`\`mtl\n${mtl}\n\`\`\``,
            },
          ],
        };
      } else {
        const objText = exportSceneToObj(sceneObjects);
        const { textures } = exportSceneToMtl(sceneObjects);
        return {
          content: [
            {
              type: "text",
              text: `Exported 3D Scene to Wavefront OBJ (${sceneObjects.length} objects with real meshes, UVs & normals, ${textures.length} texture maps in scene.mtl, ${objText.length} bytes). Download via UI or /api/scene/export?format=obj&download=true and /api/scene/export?format=mtl&download=true\n\n\`\`\`obj\n${objText.substring(0, 1500)}${objText.length > 1500 ? '\n... (truncated for chat)' : ''}\n\`\`\``,
            },
          ],
        };
      }
    }

    if (name === "import_scene") {
      pushUndoState();
      const rawContent = String(args?.content || '').trim();
      if (!rawContent) {
        throw new Error("Missing 'content' parameter containing OBJ text or glTF JSON");
      }

      const isJson = rawContent.startsWith('{') || rawContent.startsWith('[');
      const fmt = String(args?.format || (isJson ? 'gltf' : 'obj')).toLowerCase();
      const merge = args?.merge !== false;

      let importedCount = 0;
      let summary = '';

      if (fmt === 'gltf' || isJson) {
        const res = importGltfToScene(rawContent);
        if (!merge) {
          sceneObjects = [];
          sceneGroups = [];
        }
        sceneObjects.push(...res.objects);
        if (res.groups.length > 0) sceneGroups.push(...res.groups);
        importedCount = res.objects.length;
        summary = `glTF: imported ${importedCount} objects (Total in scene: ${sceneObjects.length}).`;
      } else {
        const res = importObjToScene(rawContent);
        if (!merge) {
          sceneObjects = [];
          sceneGroups = [];
        }
        sceneObjects.push(...res.objects);
        importedCount = res.objects.length;
        summary = `OBJ: imported ${importedCount} objects, ${res.stats.vertexCount} vertices, ${res.stats.faceCount} faces (Total in scene: ${sceneObjects.length}).`;
      }

      return {
        content: [{
          type: "text",
          text: `Successfully imported 3D scene from ${summary}`,
        }],
      };
    }

    if (name === "import_texture") {
      const hasDataUrl = typeof args?.data_url === 'string' && args.data_url.trim().length > 0;
      const hasBase64 = typeof args?.base64 === 'string' && args.base64.trim().length > 0;
      const hasSitePath = typeof args?.site_path === 'string' && args.site_path.trim().length > 0;
      const hasUrl = typeof args?.image_url === 'string' && args.image_url.trim().length > 0;

      let tex: UploadedTexture;
      if (hasDataUrl || hasBase64) {
        const buf = decodeBase64TextureInput(args?.data_url, args?.base64, args?.mime_type);
        tex = storeTextureBuffer(buf, String(args?.name || 'Uploaded Texture'), 'upload');
      } else if (hasSitePath) {
        throw new Error("site_path reads local files from the deployed PHP web host's document root. On the Node dev server, pass image_url, data_url, base64, or POST to /api/textures/upload.");
      } else if (hasUrl) {
        const fetched = await fetchSafeRemoteImage(args.image_url.trim());
        let fallbackName = 'Imported Texture';
        try {
          const urlPath = new URL(args.image_url.trim()).pathname;
          const base = path.basename(urlPath);
          if (base && base !== '/') fallbackName = base.replace(/\.[^.]+$/, '');
        } catch { /* ignore */ }
        tex = storeTextureBuffer(fetched.buffer, String(args?.name || fallbackName), 'url');
      } else {
        throw new Error("Missing image source. Provide one of 'site_path', 'data_url', 'base64', or 'image_url' (or POST binary/multipart to /api/textures/upload).");
      }

      let appliedObj: Scene3DObject | null = null;
      const applyRef = args?.apply_to ? String(args.apply_to).trim() : '';
      if (applyRef) {
        appliedObj = applyTextureToObject(tex, applyRef, {
          texture_repeat: args?.texture_repeat,
          bump_scale: args?.bump_scale,
          roughness: args?.roughness,
          metalness: args?.metalness,
        });
      }

      const meta = formatTextureMeta(tex);
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            success: true,
            message: appliedObj
              ? `Imported texture '${tex.name}' (${meta.id}) and applied to '${appliedObj.name}' (${appliedObj.id}).`
              : `Imported texture '${tex.name}' (${meta.id}). Use apply_texture to assign it to a 3D object.`,
            texture: meta,
            appliedTo: appliedObj ? { id: appliedObj.id, name: appliedObj.name } : null,
          }, null, 2),
        }],
      };
    }

    if (name === "list_textures") {
      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            count: uploadedTextures.length,
            textures: uploadedTextures.map(formatTextureMeta),
          }, null, 2),
        }],
      };
    }

    if (name === "apply_texture") {
      const texRef = String(args?.texture_id ?? args?.texture_name ?? args?.id ?? args?.name ?? '').trim();
      if (!texRef) throw new Error("Missing 'texture_id' or 'texture_name'");
      const tex = findStoredTexture(texRef);
      if (!tex) throw new Error(`Texture not found: ${texRef}`);

      const objRef = String(args?.object_id ?? args?.target_id ?? args?.target ?? '').trim();
      if (!objRef) throw new Error("Missing 'object_id'");
      const updated = applyTextureToObject(tex, objRef, {
        texture_repeat: args?.texture_repeat,
        bump_scale: args?.bump_scale,
        roughness: args?.roughness,
        metalness: args?.metalness,
      });

      return {
        content: [{
          type: "text",
          text: JSON.stringify({
            success: true,
            message: `Applied texture '${tex.name}' (${tex.id}) to '${updated.name}' (${updated.id}).`,
            texture: formatTextureMeta(tex),
            object: { id: updated.id, name: updated.name, textureRepeat: updated.textureRepeat },
          }, null, 2),
        }],
      };
    }

    if (name === "delete_texture") {
      const texRef = String(args?.texture_id ?? args?.texture_name ?? args?.id ?? args?.name ?? '').trim();
      if (!texRef) throw new Error("Missing 'texture_id' or 'texture_name'");
      const tex = findStoredTexture(texRef);
      if (!tex) throw new Error(`Texture not found: ${texRef}`);
      uploadedTextures = uploadedTextures.filter(t => t.id !== tex.id);
      return {
        content: [{
          type: "text",
          text: `Deleted texture '${tex.name}' (${tex.id}). Remaining textures: ${uploadedTextures.length}.`,
        }],
      };
    }

    throw new Error(`Tool not found: ${name}`);
  };

  mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: rawArgs } = request.params;
    let args: any = rawArgs || {};
    if (typeof args === 'string') {
      try { args = JSON.parse(args); } catch { args = {}; }
    }
    addLog('tool_call', { name, args: name === 'import_texture' ? { ...args, data_url: args?.data_url ? '[omitted]' : undefined, base64: args?.base64 ? '[omitted]' : undefined } : args });
    return await executeToolCall(name, args);
  });

  // SSE Transport
  const sseTransports = new Map<string, SSEServerTransport>();

  const handleSseConnection = async (req: express.Request, res: express.Response) => {
    addLog('connection', { ip: req.ip, originalUrl: req.originalUrl, userAgent: req.headers['user-agent'] });

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const protocol = req.headers['x-forwarded-proto'] || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.get('host') || `localhost:${PORT}`;

    const isSubdir = req.originalUrl.includes('/mcp-server') || req.baseUrl.includes('/mcp-server');
    const basePath = isSubdir ? '/mcp-server' : '';
    const absoluteMessagesUrl = `${protocol}://${host}${basePath}/messages`;

    const transport = new SSEServerTransport(absoluteMessagesUrl, res);
    sseTransports.set(transport.sessionId, transport);

    const pingInterval = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(pingInterval);
      }
    }, 10000);

    transport.onclose = () => {
      clearInterval(pingInterval);
      sseTransports.delete(transport.sessionId);
      addLog('disconnection', { sessionId: transport.sessionId });
    };

    await mcpServer.connect(transport);
  };

  const handleSseMessages = async (req: express.Request, res: express.Response) => {
    const sessionId = req.query.sessionId as string;
    const transport = sseTransports.get(sessionId);
    if (transport) {
      await transport.handlePostMessage(req, res);
    } else {
      res.status(404).json({ error: "Session not found" });
    }
  };

  // Stateless Direct HTTP JSON-RPC
  const handleJsonRpc = async (req: express.Request, res: express.Response) => {
    const body = req.body;
    addLog('request', { transport: 'json_rpc', path: req.originalUrl, body });

    const processSingleRpc = async (rpcReq: any) => {
      const { jsonrpc, id, method, params } = rpcReq || {};

      if (method === "initialize") {
        return {
          jsonrpc: "2.0",
          id: id ?? 1,
          result: {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "mcp-3d-scene-server", version: "2.0.0" },
          },
        };
      }

      if (method === "notifications/initialized" || method === "initialized") return null;
      if (method === "ping") return { jsonrpc: "2.0", id: id ?? 1, result: {} };
      if (method === "tools/list") return { jsonrpc: "2.0", id: id ?? 1, result: { tools: toolsList } };

      if (method === "tools/call") {
        const toolName = params?.name;
        let toolArgs = params?.arguments || {};
        if (typeof toolArgs === 'string') {
          try { toolArgs = JSON.parse(toolArgs); } catch { toolArgs = {}; }
        }
        try {
          const result = await executeToolCall(toolName, toolArgs);
          return { jsonrpc: "2.0", id: id ?? 1, result };
        } catch (err: any) {
          return { jsonrpc: "2.0", id: id ?? 1, error: { code: -32603, message: err.message } };
        }
      }

      return { jsonrpc: "2.0", id: id ?? 1, error: { code: -32601, message: `Method not found: ${method}` } };
    };

    if (Array.isArray(body)) {
      const resolved = await Promise.all(body.map(processSingleRpc));
      const responses = resolved.filter(Boolean);
      return res.json(responses);
    } else {
      const resp = await processSingleRpc(body);
      if (!resp) return res.status(200).send();
      return res.json(resp);
    }
  };

  const handleHelloRest = (req: express.Request, res: express.Response) => {
    const name = (req.query.name || req.body?.name) ? String(req.query.name || req.body?.name).trim() : '';
    const text = name ? `hello, ${name}!` : `hello`;
    res.json({ message: text, response: text });
  };

  const apiRouter = express.Router();

  // SSE endpoints
  apiRouter.get("/sse", handleSseConnection);
  apiRouter.get("/api/mcp/sse", handleSseConnection);
  apiRouter.post("/messages", handleSseMessages);
  apiRouter.post("/api/mcp/messages", handleSseMessages);

  // JSON-RPC endpoints
  apiRouter.post("/mcp", handleJsonRpc);
  apiRouter.post("/api/mcp", handleJsonRpc);
  apiRouter.post("/", handleJsonRpc);

  // Direct REST endpoints
  apiRouter.get("/hello", handleHelloRest);
  apiRouter.post("/hello", handleHelloRest);
  apiRouter.get("/api/hello", handleHelloRest);
  apiRouter.post("/api/hello", handleHelloRest);

  // Scene REST APIs
  apiRouter.get("/api/scene", (req, res) => {
    res.json({
      objects: sceneObjects,
      groups: sceneGroups,
      snapshots: savedSnapshots.map(s => ({ id: s.id, name: s.name, timestamp: s.timestamp, count: s.objects.length })),
      canUndo: undoHistory.length > 0,
    });
  });

  apiRouter.post("/api/scene/add", async (req, res) => {
    try {
      const resMsg = await executeToolCall("add_object", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects, groups: sceneGroups });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/batch", async (req, res) => {
    try {
      const resMsg = await executeToolCall("batch_add_objects", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects, groups: sceneGroups });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/attach", async (req, res) => {
    try {
      const resMsg = await executeToolCall("attach_object", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/modify", async (req, res) => {
    try {
      const resMsg = await executeToolCall("modify_object", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/delete", async (req, res) => {
    try {
      const resMsg = await executeToolCall("delete_object", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects, groups: sceneGroups });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/clear", async (req, res) => {
    try {
      const resMsg = await executeToolCall("clear_scene", req.body);
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects, groups: sceneGroups });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/undo", async (req, res) => {
    try {
      const resMsg = await executeToolCall("undo", {});
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects, groups: sceneGroups });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/snapshot", async (req, res) => {
    try {
      const action = String(req.body?.action || 'save').toLowerCase();
      const snapSummary = () => savedSnapshots.map(s => ({ id: s.id, name: s.name, timestamp: s.timestamp, count: s.objects.length }));

      if (action === 'restore') {
        const resMsg = await executeToolCall("restore_snapshot", {
          id: req.body?.id,
          name: req.body?.name,
        });
        res.json({
          success: true,
          message: resMsg.content[0].text,
          objects: sceneObjects,
          groups: sceneGroups,
          snapshots: snapSummary(),
        });
      } else if (action === 'delete') {
        const target = String(req.body?.id ?? req.body?.name ?? '').trim().toLowerCase();
        const before = savedSnapshots.length;
        savedSnapshots = savedSnapshots.filter(s => s.id.toLowerCase() !== target && s.name.trim().toLowerCase() !== target);
        if (savedSnapshots.length === before) {
          return res.status(404).json({ error: `Snapshot not found` });
        }
        res.json({ success: true, snapshots: snapSummary() });
      } else {
        const resMsg = await executeToolCall("save_snapshot", { name: req.body?.name });
        res.json({ success: true, message: resMsg.content[0].text, snapshots: snapSummary() });
      }
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  apiRouter.get("/api/scene/export", (req, res) => {
    try {
      const fmt = String(req.query.format || 'obj').toLowerCase();
      if (fmt === 'gltf') {
        const gltf = exportSceneToGltf(sceneObjects, sceneGroups);
        if (req.query.download === 'true') {
          res.setHeader('Content-Disposition', 'attachment; filename="scene.gltf"');
          res.setHeader('Content-Type', 'application/json');
          return res.send(JSON.stringify(gltf, null, 2));
        }
        res.json({ success: true, format: 'gltf', data: gltf });
      } else if (fmt === 'mtl') {
        const { mtl, textures } = exportSceneToMtl(sceneObjects);
        if (req.query.download === 'true') {
          res.setHeader('Content-Disposition', 'attachment; filename="scene.mtl"');
          res.setHeader('Content-Type', 'text/plain');
          return res.send(mtl);
        }
        res.json({ success: true, format: 'mtl', data: mtl, textures });
      } else {
        const objText = exportSceneToObj(sceneObjects);
        const { mtl, textures } = exportSceneToMtl(sceneObjects);
        if (req.query.download === 'true') {
          res.setHeader('Content-Disposition', 'attachment; filename="scene.obj"');
          res.setHeader('Content-Type', 'text/plain');
          return res.send(objText);
        }
        res.json({ success: true, format: 'obj', data: objText, mtl, textures });
      }
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  apiRouter.post("/api/scene/import", async (req, res) => {
    try {
      const content = req.body?.content;
      const fmt = req.body?.format;
      const merge = req.body?.merge !== false;
      const resMsg = await executeToolCall("import_scene", { content, format: fmt, merge });
      res.json({ success: true, message: resMsg.content[0].text, objects: sceneObjects, groups: sceneGroups });
    } catch (err: any) {
      res.status(400).json({ error: err.message });
    }
  });

  // Texture library & upload REST APIs (supports JSON base64/data_url/image_url, raw image/*, or multipart/form-data)
  apiRouter.get("/api/textures", (_req, res) => {
    res.json({
      success: true,
      count: uploadedTextures.length,
      textures: uploadedTextures.map(formatTextureMeta),
    });
  });

  apiRouter.get("/api/textures/:id", (req, res) => {
    const tex = uploadedTextures.find(t => t.id === req.params.id);
    if (!tex) {
      return res.status(404).json({ success: false, error: 'Texture not found' });
    }
    const commaIdx = tex.dataUrl.indexOf(',');
    const buf = Buffer.from(tex.dataUrl.slice(commaIdx + 1), 'base64');
    res.setHeader('Content-Type', tex.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(buf);
  });

  apiRouter.post(
    "/api/textures/upload",
    express.raw({ type: ['image/*', 'multipart/form-data', 'application/octet-stream'], limit: '6mb' }),
    async (req, res) => {
      try {
        const contentType = String(req.headers['content-type'] || '').toLowerCase();
        let tex: UploadedTexture;
        let applyTo = String(req.query.apply_to || req.headers['x-apply-to'] || '').trim();
        let textureRepeat: any = undefined;
        let bumpScale: any = req.query.bump_scale;
        let roughness: any = req.query.roughness;
        let metalness: any = req.query.metalness;

        if (contentType.includes('multipart/form-data')) {
          if (!Buffer.isBuffer(req.body)) {
            throw new Error('Invalid multipart upload body');
          }
          const parsed = parseMultipartSingleFile(req.body, String(req.headers['content-type'] || ''));
          const defaultName = parsed.filename ? parsed.filename.replace(/\.[^.]+$/, '') : 'Uploaded Texture';
          tex = storeTextureBuffer(parsed.fileBuffer, parsed.fields.name || String(req.query.name || defaultName), 'upload');
          if (!applyTo && parsed.fields.apply_to) applyTo = parsed.fields.apply_to;
          if (parsed.fields.texture_repeat) {
            try { textureRepeat = JSON.parse(parsed.fields.texture_repeat); } catch { /* ignore */ }
          }
          if (parsed.fields.bump_scale !== undefined) bumpScale = parsed.fields.bump_scale;
          if (parsed.fields.roughness !== undefined) roughness = parsed.fields.roughness;
          if (parsed.fields.metalness !== undefined) metalness = parsed.fields.metalness;
        } else if (contentType.startsWith('image/') || contentType.startsWith('application/octet-stream')) {
          if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
            throw new Error('Empty binary image upload body');
          }
          const rawName = req.query.name || req.headers['x-texture-name'] || 'Uploaded Texture';
          tex = storeTextureBuffer(req.body, String(rawName), 'upload');
        } else {
          const body = req.body || {};
          if (typeof body.data_url === 'string' && body.data_url.trim()) {
            const buf = decodeBase64TextureInput(body.data_url, undefined, undefined);
            tex = storeTextureBuffer(buf, String(body.name || 'Uploaded Texture'), 'upload');
          } else if (typeof body.base64 === 'string' && body.base64.trim()) {
            const buf = decodeBase64TextureInput(undefined, body.base64, body.mime_type);
            tex = storeTextureBuffer(buf, String(body.name || 'Uploaded Texture'), 'upload');
          } else if (typeof body.image_url === 'string' && body.image_url.trim()) {
            const fetched = await fetchSafeRemoteImage(body.image_url.trim());
            let fallbackName = 'Imported Texture';
            try {
              const base = path.basename(new URL(body.image_url.trim()).pathname);
              if (base && base !== '/') fallbackName = base.replace(/\.[^.]+$/, '');
            } catch { /* ignore */ }
            tex = storeTextureBuffer(fetched.buffer, String(body.name || fallbackName), 'url');
          } else {
            throw new Error('Provide a PNG, JPEG, or WebP image via multipart file, raw image/* body, or JSON { data_url | base64 | image_url }');
          }
          if (!applyTo && body.apply_to) applyTo = String(body.apply_to).trim();
          textureRepeat = body.texture_repeat;
          if (body.bump_scale !== undefined) bumpScale = body.bump_scale;
          if (body.roughness !== undefined) roughness = body.roughness;
          if (body.metalness !== undefined) metalness = body.metalness;
        }

        let appliedObj: Scene3DObject | null = null;
        if (applyTo) {
          appliedObj = applyTextureToObject(tex, applyTo, {
            texture_repeat: textureRepeat,
            bump_scale: bumpScale,
            roughness,
            metalness,
          });
        }

        res.json({
          success: true,
          texture: formatTextureMeta(tex),
          appliedTo: appliedObj ? { id: appliedObj.id, name: appliedObj.name } : null,
          objects: appliedObj ? sceneObjects : undefined,
        });
      } catch (err: any) {
        const msg = err?.message || 'Texture upload failed';
        const status = msg.includes('Blocked image URL') ? 403 : msg.includes('exceeds maximum') ? 413 : 400;
        res.status(status).json({ success: false, error: msg });
      }
    }
  );

  apiRouter.delete("/api/textures/:id", (req, res) => {
    const before = uploadedTextures.length;
    uploadedTextures = uploadedTextures.filter(t => t.id !== req.params.id);
    if (uploadedTextures.length === before) {
      return res.status(404).json({ success: false, error: 'Texture not found' });
    }
    res.json({ success: true, count: uploadedTextures.length });
  });

  // Render endpoint returning PNG image or JSON data
  apiRouter.get("/api/scene/render", (req, res) => {
    try {
      const angle = (req.query.angle as any) || 'isometric';
      const render = renderSceneToPng(sceneObjects, { cameraAngle: angle });
      if (req.query.format === 'raw') {
        res.setHeader('Content-Type', 'image/png');
        return res.send(render.buffer);
      }
      res.json({
        success: true,
        base64: render.base64,
        dataUrl: render.dataUrl,
        cameraPosition: render.cameraPosition,
        cameraTarget: render.cameraTarget,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err?.message || 'Render failed' });
    }
  });

  apiRouter.post("/api/scene/webgl-screenshot", (req, res) => {
    if (req.body?.dataUrl) {
      latestWebGlScreenshot = req.body.dataUrl;
    }
    res.json({ success: true });
  });

  apiRouter.get("/api/status", (req, res) => {
    res.json({
      status: "online",
      serverName: "mcp-3d-scene-server",
      version: "2.0.0",
      toolsCount: toolsList.length,
      objectsCount: sceneObjects.length,
      groupsCount: sceneGroups.length,
      snapshotsCount: savedSnapshots.length,
      activeSseConnections: sseTransports.size,
    });
  });

  apiRouter.get("/api/logs", (req, res) => {
    res.json(requestLogs);
  });

  apiRouter.post("/api/test-hello", async (req, res) => {
    const result = await executeToolCall("hello", req.body);
    addLog('tool_call', { source: 'dashboard_test', args: req.body });
    res.json({ result: result.content[0].text, raw: result });
  });

  // Mount router on BOTH '/mcp-server' and '/'
  app.use('/mcp-server', apiRouter);
  app.use('/', apiRouter);

  // Frontend integration
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use((req, res, next) => {
      if (req.url.startsWith('/mcp-server')) {
        req.url = req.url.replace('/mcp-server', '') || '/';
      }
      vite.middlewares(req, res, next);
    });
  } else {
    app.use('/mcp-server', express.static(path.resolve(__dirname, 'dist')));
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get(['/mcp-server/*', '/*'], (req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`> 3D Scene MCP Server & Editor running on port ${PORT}`);
    console.log(`> Features: render_scene, batch_add_objects, attach_object, groups, undo/snapshots, capsule/tube`);
  });
}

createServer();
