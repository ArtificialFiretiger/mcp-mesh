/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type PrimitiveType = 'box' | 'sphere' | 'cylinder' | 'cone' | 'torus' | 'plane' | 'pyramid';

export interface Scene3DObject {
  id: string;
  name: string;
  type: PrimitiveType;
  position: [number, number, number];
  rotation: [number, number, number]; // degrees
  scale: [number, number, number];
  color: string;
  wireframe: boolean;
  roughness: number;
  metalness: number;
}

export function getPrimitiveStats(type: PrimitiveType) {
  switch (type) {
    case 'box': return { vertices: 24, faces: 12, label: 'Cube (12 faces)' };
    case 'sphere': return { vertices: 482, faces: 960, label: 'Sphere (960 polygons)' };
    case 'cylinder': return { vertices: 66, faces: 64, label: 'Cylinder (64 faces)' };
    case 'cone': return { vertices: 34, faces: 64, label: 'Cone (64 faces)' };
    case 'torus': return { vertices: 288, faces: 576, label: 'Torus (576 polygons)' };
    case 'plane': return { vertices: 4, faces: 2, label: 'Plane (2 polygons)' };
    case 'pyramid': return { vertices: 5, faces: 4, label: 'Pyramid (4 faces)' };
    default: return { vertices: 8, faces: 6, label: 'Polygon Mesh' };
  }
}
