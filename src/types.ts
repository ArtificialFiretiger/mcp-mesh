/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type PrimitiveType =
  | 'box'
  | 'sphere'
  | 'cylinder'
  | 'cone'
  | 'capsule'
  | 'torus'
  | 'plane'
  | 'pyramid'
  | 'curved_tube';

export type AttachmentPoint = 'top' | 'bottom' | 'center' | 'left' | 'right' | 'front' | 'back';

export interface BoundingBoxInfo {
  min: [number, number, number];
  max: [number, number, number];
  size: [number, number, number];
  center: [number, number, number];
  attachmentPoints: Record<AttachmentPoint, [number, number, number]>;
}

export interface Scene3DObject {
  id: string;
  name: string;
  type: PrimitiveType;
  position: [number, number, number]; // [X, Y, Z] world position
  rotation: [number, number, number]; // [X, Y, Z] rotation in DEGREES (0 to 360)
  scale: [number, number, number];    // [SX, SY, SZ] scale factor
  color: string;                      // Hex color, e.g. '#6366f1'
  wireframe: boolean;
  roughness: number;
  metalness: number;
  groupId?: string;                   // Optional parent group ID
  points?: [number, number, number][]; // For curved_tube: list of 3D control points
  textureDataUrl?: string | null;     // Base64 data URL for albedo/diffuse texture
  bumpMapDataUrl?: string | null;     // Base64 data URL for linear grayscale bump map
  textureName?: string | null;        // Friendly label for the active texture
  textureRepeat?: [number, number];   // UV tiling [repeatX, repeatY]
  bumpScale?: number;                 // Bump map depth scale (0 to 0.3)
}

export interface SceneGroup {
  id: string;
  name: string;
  objectIds: string[];
  color?: string;
}

export interface SceneSnapshot {
  id: string;
  name: string;
  timestamp: string;
  objects: Scene3DObject[];
  groups: SceneGroup[];
}

/**
 * Coordinate and Convention specifications
 */
export const SCENE_CONVENTIONS = {
  coordinateSystem: 'Right-handed: Y-Up, X-Right, Z-Forward (towards camera)',
  rotationUnits: 'Degrees [0 to 360], applied in XYZ order',
  pivotPoint: 'Object center [0, 0, 0] in local space',
  dimensionsAtScale1: {
    box: 'Width=1.0 (X), Height=1.0 (Y), Depth=1.0 (Z). Bound [-0.5, 0.5]',
    sphere: 'Diameter=1.5 (Radius=0.75). Bound [-0.75, 0.75]',
    cylinder: 'Height=1.2 (Y), Radius=0.6 (X/Z). Bound [-0.6, 0.6]',
    cone: 'Height=1.4 (Y), Base Radius=0.7 (X/Z). Bound [-0.7, 0.7]',
    capsule: 'Height=1.6 (Y), Radius=0.4 (X/Z). Ideal for limbs, necks, and bodies',
    torus: 'Major Radius=0.6, Tube Radius=0.22. Bound [-0.82, 0.82]',
    pyramid: 'Height=1.4 (Y), Base=1.2x1.2 (X/Z). Bound [-0.6, 0.6]',
    plane: 'Width=1.6 (X), Depth=1.6 (Z), Thickness=0.01 (Y)',
    curved_tube: 'Curved spline extrusion along control points, Radius=0.15. Perfect for antlers, horns, curved necks',
  },
};

/**
 * Computes world bounding box and attachment points for an object
 */
export function computeBoundingBox(obj: Scene3DObject): BoundingBoxInfo {
  const [px, py, pz] = obj.position;
  const [sx, sy, sz] = obj.scale;

  let halfX = 0.5 * sx;
  let halfY = 0.5 * sy;
  let halfZ = 0.5 * sz;

  switch (obj.type) {
    case 'box':
      halfX = 0.5 * sx; halfY = 0.5 * sy; halfZ = 0.5 * sz;
      break;
    case 'sphere':
      halfX = 0.75 * sx; halfY = 0.75 * sy; halfZ = 0.75 * sz;
      break;
    case 'cylinder':
      halfX = 0.6 * sx; halfY = 0.6 * sy; halfZ = 0.6 * sz;
      break;
    case 'cone':
      halfX = 0.7 * sx; halfY = 0.7 * sy; halfZ = 0.7 * sz;
      break;
    case 'capsule':
      halfX = 0.4 * sx; halfY = 0.8 * sy; halfZ = 0.4 * sz;
      break;
    case 'torus':
      halfX = 0.82 * sx; halfY = 0.22 * sy; halfZ = 0.82 * sz;
      break;
    case 'pyramid':
      halfX = 0.6 * sx; halfY = 0.7 * sy; halfZ = 0.6 * sz;
      break;
    case 'plane':
      halfX = 0.8 * sx; halfY = 0.02 * sy; halfZ = 0.8 * sz;
      break;
    case 'curved_tube':
      if (obj.points && obj.points.length > 0) {
        const xs = obj.points.map(p => p[0] * sx);
        const ys = obj.points.map(p => p[1] * sy);
        const zs = obj.points.map(p => p[2] * sz);
        halfX = (Math.max(...xs) - Math.min(...xs)) / 2 + 0.2;
        halfY = (Math.max(...ys) - Math.min(...ys)) / 2 + 0.2;
        halfZ = (Math.max(...zs) - Math.min(...zs)) / 2 + 0.2;
      } else {
        halfX = 0.4 * sx; halfY = 0.7 * sy; halfZ = 0.4 * sz;
      }
      break;
  }

  const round = (n: number) => Math.round(n * 100) / 100;

  const min: [number, number, number] = [round(px - halfX), round(py - halfY), round(pz - halfZ)];
  const max: [number, number, number] = [round(px + halfX), round(py + halfY), round(pz + halfZ)];
  const size: [number, number, number] = [round(halfX * 2), round(halfY * 2), round(halfZ * 2)];
  const center: [number, number, number] = [round(px), round(py), round(pz)];

  const attachmentPoints: Record<AttachmentPoint, [number, number, number]> = {
    top: [round(px), round(py + halfY), round(pz)],
    bottom: [round(px), round(py - halfY), round(pz)],
    center: [round(px), round(py), round(pz)],
    left: [round(px - halfX), round(py), round(pz)],
    right: [round(px + halfX), round(py), round(pz)],
    front: [round(px), round(py), round(pz + halfZ)],
    back: [round(px), round(py), round(pz - halfZ)],
  };

  return { min, max, size, center, attachmentPoints };
}

export function getPrimitiveStats(type: PrimitiveType) {
  switch (type) {
    case 'box': return { vertices: 24, faces: 12, label: 'Cube (12 polygons)' };
    case 'sphere': return { vertices: 482, faces: 960, label: 'Sphere (960 polygons)' };
    case 'cylinder': return { vertices: 66, faces: 64, label: 'Cylinder (64 polygons)' };
    case 'cone': return { vertices: 34, faces: 64, label: 'Cone (64 polygons)' };
    case 'capsule': return { vertices: 256, faces: 512, label: 'Capsule (512 polygons, limb/neck)' };
    case 'torus': return { vertices: 288, faces: 576, label: 'Torus (576 polygons)' };
    case 'plane': return { vertices: 4, faces: 2, label: 'Plane (2 polygons)' };
    case 'pyramid': return { vertices: 5, faces: 4, label: 'Pyramid (4 polygons)' };
    case 'curved_tube': return { vertices: 320, faces: 640, label: 'Curved Spline Tube (antler/tail)' };
    default: return { vertices: 8, faces: 6, label: 'Polygon Mesh' };
  }
}
