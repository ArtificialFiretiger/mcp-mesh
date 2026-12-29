/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Scene3DObject, PrimitiveType } from '../types.ts';

interface ThreeCanvasProps {
  objects: Scene3DObject[];
  selectedId: string | null;
  onSelectObject: (id: string | null) => void;
  viewPreset?: 'iso' | 'top' | 'front' | 'side';
  onScreenshotReady?: (dataUrl: string) => void;
}

function createGeometryForType(obj: Scene3DObject): THREE.BufferGeometry {
  switch (obj.type) {
    case 'box':
      return new THREE.BoxGeometry(1, 1, 1);
    case 'sphere':
      return new THREE.SphereGeometry(0.75, 24, 24);
    case 'cylinder':
      return new THREE.CylinderGeometry(0.6, 0.6, 1.2, 24);
    case 'cone':
      return new THREE.ConeGeometry(0.7, 1.4, 24);
    case 'capsule':
      // Radius 0.4, length 0.8 => total height 1.6
      return new THREE.CapsuleGeometry(0.4, 0.8, 16, 24);
    case 'torus':
      return new THREE.TorusGeometry(0.6, 0.22, 16, 32);
    case 'plane': {
      const geo = new THREE.PlaneGeometry(1.6, 1.6);
      geo.rotateX(-Math.PI / 2);
      return geo;
    }
    case 'pyramid':
      return new THREE.ConeGeometry(0.85, 1.4, 4);
    case 'curved_tube': {
      const defaultPoints = [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.2, 0.6, 0.1),
        new THREE.Vector3(-0.1, 1.2, 0.3),
        new THREE.Vector3(0.4, 1.7, 0.5),
      ];
      const curvePoints = (obj.points && obj.points.length >= 2)
        ? obj.points.map(p => new THREE.Vector3(p[0], p[1], p[2]))
        : defaultPoints;
      const curve = new THREE.CatmullRomCurve3(curvePoints);
      return new THREE.TubeGeometry(curve, 32, 0.15, 12, false);
    }
    default:
      return new THREE.BoxGeometry(1, 1, 1);
  }
}

export const ThreeCanvas: React.FC<ThreeCanvasProps> = ({
  objects,
  selectedId,
  onSelectObject,
  viewPreset,
  onScreenshotReady,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const meshesMapRef = useRef<Map<string, THREE.Mesh>>(new Map());
  const boxHelperRef = useRef<THREE.BoxHelper | null>(null);
  const textureLoaderRef = useRef<THREE.TextureLoader | null>(null);
  const maxAnisotropyRef = useRef<number>(1);

  // Setup Three.js Scene, Camera, Lights, Grid
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = container.clientWidth || 800;
    const height = container.clientHeight || 500;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x2966ad);
    scene.fog = new THREE.FogExp2(0x2966ad, 0.035);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 1000);
    camera.position.set(7, 6, 8);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true, // Allows toDataURL() screenshot captures!
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;
    maxAnisotropyRef.current = renderer.capabilities.getMaxAnisotropy();
    textureLoaderRef.current = new THREE.TextureLoader();

    // Procedural studio environment reflections for metallic/PBR textures
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.05;
    controls.maxPolarAngle = Math.PI / 2 - 0.02;
    controls.minDistance = 2;
    controls.maxDistance = 45;
    controls.target.set(0, 1.2, 0);
    controlsRef.current = controls;

    // Lighting rig
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.7);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0x818cf8, 0x1e1b4b, 0.5);
    hemiLight.position.set(0, 20, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffedd5, 1.8);
    keyLight.position.set(8, 14, 8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 40;
    keyLight.shadow.camera.left = -12;
    keyLight.shadow.camera.right = 12;
    keyLight.shadow.camera.top = 12;
    keyLight.shadow.camera.bottom = -12;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xa5b4fc, 0.8);
    fillLight.position.set(-8, 8, -6);
    scene.add(fillLight);

    // Ground Grid & Coordinates
    const grid = new THREE.GridHelper(30, 30, 0x6366f1, 0x1e293b);
    grid.position.y = 0;
    scene.add(grid);

    // Shadow plane
    const shadowPlaneGeo = new THREE.PlaneGeometry(36, 36);
    const shadowPlaneMat = new THREE.ShadowMaterial({ opacity: 0.35 });
    const shadowPlane = new THREE.Mesh(shadowPlaneGeo, shadowPlaneMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -0.005;
    shadowPlane.receiveShadow = true;
    scene.add(shadowPlane);

    // BoxHelper for currently selected mesh
    const dummyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01));
    dummyMesh.visible = false;
    scene.add(dummyMesh);
    const boxHelper = new THREE.BoxHelper(dummyMesh, 0x38bdf8);
    boxHelper.visible = false;
    scene.add(boxHelper);
    boxHelperRef.current = boxHelper;

    // Raycasting for object selection
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    const handleClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(mouse, camera);
      const meshes = Array.from(meshesMapRef.current.values());
      const intersects = raycaster.intersectObjects(meshes, false);

      if (intersects.length > 0) {
        const hitMesh = intersects[0].object as THREE.Mesh;
        const objId = hitMesh.userData.id;
        if (objId) {
          onSelectObject(objId);
          return;
        }
      }
      onSelectObject(null);
    };

    renderer.domElement.addEventListener('click', handleClick);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);

    // Render loop
    let animId = 0;
    const animate = () => {
      animId = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(animId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('click', handleClick);
      meshesMapRef.current.forEach((mesh) => {
        mesh.geometry.dispose();
        const mat = mesh.material as THREE.MeshStandardMaterial;
        if (mat.map) mat.map.dispose();
        if (mat.bumpMap) mat.bumpMap.dispose();
        mat.dispose();
      });
      meshesMapRef.current.clear();
      envTarget.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement && container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Sync 3D Scene Objects with props
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    const currentMap = meshesMapRef.current;
    const propIds = new Set(objects.map(o => o.id));

    // Remove deleted objects
    for (const [id, mesh] of currentMap.entries()) {
      if (!propIds.has(id)) {
        scene.remove(mesh);
        mesh.geometry.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material.forEach(m => m.dispose());
        } else {
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat.map) mat.map.dispose();
          if (mat.bumpMap) mat.bumpMap.dispose();
          mat.dispose();
        }
        currentMap.delete(id);
      }
    }

    const loader = textureLoaderRef.current || new THREE.TextureLoader();
    const maxAniso = maxAnisotropyRef.current;

    const configureTexture = (tex: THREE.Texture, isColor: boolean, repeat: [number, number]) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat[0], repeat[1]);
      tex.anisotropy = maxAniso;
      tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.needsUpdate = true;
    };

    // Add or update objects
    objects.forEach(obj => {
      let mesh = currentMap.get(obj.id);
      const pointsKey = obj.points ? JSON.stringify(obj.points) : '';

      if (!mesh || mesh.userData.type !== obj.type || mesh.userData.pointsKey !== pointsKey) {
        if (mesh) {
          scene.remove(mesh);
          mesh.geometry.dispose();
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach(m => m.dispose());
          } else {
            const oldMat = mesh.material as THREE.MeshStandardMaterial;
            if (oldMat.map) oldMat.map.dispose();
            if (oldMat.bumpMap) oldMat.bumpMap.dispose();
            oldMat.dispose();
          }
          currentMap.delete(obj.id);
        }

        const geometry = createGeometryForType(obj);
        const material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(obj.textureDataUrl ? '#ffffff' : obj.color),
          roughness: obj.roughness ?? 0.35,
          metalness: obj.metalness ?? 0.2,
          wireframe: obj.wireframe,
        });

        mesh = new THREE.Mesh(geometry, material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.userData = {
          id: obj.id,
          type: obj.type,
          pointsKey,
          textureDataUrl: null,
          bumpMapDataUrl: null,
        };
        scene.add(mesh);
        currentMap.set(obj.id, mesh);
      }

      // Update transform & material
      mesh.position.set(obj.position[0], obj.position[1], obj.position[2]);
      mesh.rotation.set(
        THREE.MathUtils.degToRad(obj.rotation[0]),
        THREE.MathUtils.degToRad(obj.rotation[1]),
        THREE.MathUtils.degToRad(obj.rotation[2])
      );
      mesh.scale.set(obj.scale[0], obj.scale[1], obj.scale[2]);

      const mat = mesh.material as THREE.MeshStandardMaterial;
      const repeat: [number, number] = (Array.isArray(obj.textureRepeat) && obj.textureRepeat.length === 2)
        ? [Math.max(0.1, Number(obj.textureRepeat[0]) || 1), Math.max(0.1, Number(obj.textureRepeat[1]) || 1)]
        : [1, 1];

      // Sync diffuse/color texture map
      const desiredColorUrl = obj.textureDataUrl || null;
      if (mesh.userData.textureDataUrl !== desiredColorUrl) {
        if (mat.map) {
          mat.map.dispose();
          mat.map = null;
        }
        mesh.userData.textureDataUrl = desiredColorUrl;
        if (desiredColorUrl) {
          const tex = loader.load(desiredColorUrl, () => {
            tex.needsUpdate = true;
          });
          configureTexture(tex, true, repeat);
          mat.map = tex;
        }
        mat.needsUpdate = true;
      } else if (mat.map) {
        if (mat.map.repeat.x !== repeat[0] || mat.map.repeat.y !== repeat[1]) {
          mat.map.repeat.set(repeat[0], repeat[1]);
        }
      }

      // Sync bump map
      const desiredBumpUrl = obj.bumpMapDataUrl || null;
      if (mesh.userData.bumpMapDataUrl !== desiredBumpUrl) {
        if (mat.bumpMap) {
          mat.bumpMap.dispose();
          mat.bumpMap = null;
        }
        mesh.userData.bumpMapDataUrl = desiredBumpUrl;
        if (desiredBumpUrl) {
          const bumpTex = loader.load(desiredBumpUrl, () => {
            bumpTex.needsUpdate = true;
          });
          configureTexture(bumpTex, false, repeat);
          mat.bumpMap = bumpTex;
        }
        mat.needsUpdate = true;
      } else if (mat.bumpMap) {
        if (mat.bumpMap.repeat.x !== repeat[0] || mat.bumpMap.repeat.y !== repeat[1]) {
          mat.bumpMap.repeat.set(repeat[0], repeat[1]);
        }
      }
      mat.bumpScale = desiredBumpUrl ? (obj.bumpScale ?? 0.04) : 0;

      // Use white base color when diffuse texture is active so textures render accurately
      const targetColorHex = desiredColorUrl ? '#ffffff' : obj.color;
      if (mat.color.getHexString() !== new THREE.Color(targetColorHex).getHexString()) {
        mat.color.set(targetColorHex);
      }
      if (mat.wireframe !== obj.wireframe) {
        mat.wireframe = obj.wireframe;
      }
      if (obj.roughness !== undefined && mat.roughness !== obj.roughness) {
        mat.roughness = obj.roughness;
      }
      if (obj.metalness !== undefined && mat.metalness !== obj.metalness) {
        mat.metalness = obj.metalness;
      }
    });

    // Update selection highlight
    const boxHelper = boxHelperRef.current;
    if (boxHelper) {
      if (selectedId && currentMap.has(selectedId)) {
        const selectedMesh = currentMap.get(selectedId)!;
        boxHelper.setFromObject(selectedMesh);
        boxHelper.visible = true;
      } else {
        boxHelper.visible = false;
      }
    }

    // Periodically capture and push WebGL screenshot to parent / server cache
    if (rendererRef.current && onScreenshotReady) {
      const dataUrl = rendererRef.current.domElement.toDataURL('image/png');
      onScreenshotReady(dataUrl);
    }
  }, [objects, selectedId]);

  // Camera presets
  useEffect(() => {
    if (!cameraRef.current || !controlsRef.current || !viewPreset) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;

    if (viewPreset === 'iso') {
      camera.position.set(7, 6, 8);
      controls.target.set(0, 1.2, 0);
    } else if (viewPreset === 'top') {
      camera.position.set(0, 16, 0.01);
      controls.target.set(0, 0, 0);
    } else if (viewPreset === 'front') {
      camera.position.set(0, 2.5, 11);
      controls.target.set(0, 1.2, 0);
    } else if (viewPreset === 'side') {
      camera.position.set(11, 2.5, 0);
      controls.target.set(0, 1.2, 0);
    }
    controls.update();
  }, [viewPreset]);

  return (
    <div className="relative w-full h-full min-h-[440px] bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 shadow-2xl">
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* 3D Viewport HUD Badges */}
      <div className="absolute top-3 left-3 flex items-center gap-2 pointer-events-none select-none">
        <span className="text-[11px] font-mono font-medium px-2.5 py-1 rounded-lg bg-slate-900/80 border border-slate-800 text-indigo-300 backdrop-blur">
          Three.js Studio
        </span>
        <span className="text-[11px] font-mono px-2 py-1 rounded-lg bg-slate-900/80 border border-slate-800 text-slate-400 backdrop-blur">
          {objects.length} {objects.length === 1 ? 'object' : 'objects'}
        </span>
      </div>

      <div className="absolute top-3 right-3 text-[11px] font-mono px-2.5 py-1 rounded-lg bg-slate-900/70 border border-slate-800 text-slate-400 pointer-events-none backdrop-blur">
        Orbit: Left Click • Pan: Right Click • Zoom: Scroll
      </div>
    </div>
  );
};
