import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { getWorldAABBSpan } from '../lib/collision2d';
import { buildContactShadow } from '../lib/contactShadow';
import { preparePhotorealMaterial } from '../lib/roomRendering';
import { buildParametricObject3D } from './parametricFurniture';
import { buildArchitecturalRoom, type BuiltRoomResult } from './roomGeometryBuilder';
import type { Scene3dsMaxContext } from './export3dsMax';
import type { PathTraceContext } from './pathTraceRender';
import { computeSolarLighting } from './solarMath';
import {
  clampPositionToProjectWalls,
  findAttachedChildren,
  resolveHorizontalMove3D,
  resolveVerticalMove3D,
} from './surfacePhysics';
import { getHouseBounds, getWallLengthM, type ArchPlacedObject, type ArchRoomProject, type ArchSelection, type WallId } from './types';

let _rectAreaInitialized = false;
function ensureRectAreaLightsInit() {
  if (!_rectAreaInitialized) {
    RectAreaLightUniformsLib.init();
    _rectAreaInitialized = true;
  }
}

/**
 * High-contrast architectural studio HDR PMREM environment (warm window softboxes + cool skylight + warm oak bounce
 * + rich mid-dark contrast walls) so chrome, brass, piano lacquer, walnut, marble & velvet render with V-Ray depth!
 */
function buildArchStudioEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x3a3733);

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  // Subtle dark architectural enclosure creates realistic specular contrast on glossy lacquer & metals
  const shellMat = new THREE.MeshStandardMaterial({ color: 0x3b3833, roughness: 0.9, side: THREE.BackSide });
  const shell = new THREE.Mesh(boxGeo, shellMat);
  shell.scale.set(22, 14, 22);
  shell.position.set(0, 5, 0);
  envScene.add(shell);

  // Warm wood/travertine floor bounce slab
  const floorMat = new THREE.MeshBasicMaterial({ color: 0x8a745c });
  const floor = new THREE.Mesh(boxGeo, floorMat);
  floor.scale.set(20, 0.2, 20);
  floor.position.set(0, -1.5, 0);
  envScene.add(floor);

  const addSoftbox = (
    pos: [number, number, number],
    scale: [number, number, number],
    hex: number,
    intensity: number
  ) => {
    const col = new THREE.Color(hex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col });
    const mesh = new THREE.Mesh(boxGeo, mat);
    mesh.position.set(...pos);
    mesh.scale.set(...scale);
    envScene.add(mesh);
    return mat;
  };

  const mats: THREE.Material[] = [shellMat, floorMat];
  // Main sunlit window softbox (warm architectural daylight)
  mats.push(addSoftbox([7.5, 4.2, -5.5], [0.2, 5.2, 7.5], 0xfff3de, 3.1));
  // Secondary skylight window softbox (cool crisp sky reflection)
  mats.push(addSoftbox([-8.0, 5.0, 4.5], [0.2, 4.6, 6.5], 0xdce8f8, 1.55));
  // Overhead diffused studio ceiling panel
  mats.push(addSoftbox([0, 9.6, 0], [9.5, 0.2, 9.5], 0xfaf7f2, 1.4));
  // Warm accent key strip (catches brass/gold plinths, walnut rails & mirror chrome ferrules)
  mats.push(addSoftbox([3.0, 2.2, 8.2], [5.0, 2.6, 0.2], 0xffebd2, 1.15));

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envRT = pmrem.fromScene(envScene, 0.035);
  boxGeo.dispose();
  mats.forEach((m) => m.dispose());
  pmrem.dispose();
  return envRT;
}

/** Realistic bright airy daylight exterior sky + soft sunlit city/foliage horizon visible through windows in 'Gez' mode */
function createExteriorSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    topColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
    groundColor: { value: THREE.Color };
    glowBoost: { value: number };
  };
  dispose: () => void;
} {
  const uniforms = {
    topColor: { value: new THREE.Color(0xc8dcf0) },
    horizonColor: { value: new THREE.Color(0xfffdf8) },
    groundColor: { value: new THREE.Color(0xdcd9cf) },
    glowBoost: { value: 1.32 },
  };
  const geo = new THREE.SphereGeometry(42, 32, 20);
  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform float glowBoost;
      varying vec3 vWorldPos;
      void main() {
        vec3 d = normalize(vWorldPos);
        float h = d.y;
        float az = atan(d.x, d.z);
        // Subtle misty distant city buildings + treetop terrace foliage silhouettes bathed in bright daylight
        float cityWave = sin(az * 9.0) * 0.025 + sin(az * 23.0 + 1.4) * 0.014;
        float treeWave = sin(az * 15.0 + 0.7) * 0.032 + cos(az * 31.0) * 0.015;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.58))
          : mix(horizonColor, groundColor, clamp(-h * 3.8, 0.0, 1.0));
        // Soft sunlit distant skyline & terrace greenery band near eye-level horizon
        float skylineMask = smoothstep(0.08 + cityWave, -0.01 + cityWave, h) * smoothstep(-0.20, -0.02, h);
        float foliageMask = smoothstep(-0.01 + treeWave, -0.10 + treeWave, h) * smoothstep(-0.36, -0.12, h);
        col = mix(col, groundColor * 0.86, skylineMask * 0.34);
        col = mix(col, vec3(0.58, 0.65, 0.54), foliageMask * 0.44);
        gl_FragColor = vec4(col * glowBoost, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.visible = false;
  mesh.raycast = () => {};
  mesh.userData.isSkyDome = true;
  return {
    mesh,
    uniforms,
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

interface RoomRect2D {
  cx: number;
  cz: number;
  w: number;
  d: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

function getAllRoomRects(p: ArchRoomProject): RoomRect2D[] {
  const rects: RoomRect2D[] = [
    {
      cx: 0,
      cz: 0,
      w: p.widthM,
      d: p.depthM,
      minX: -p.widthM * 0.5,
      maxX: p.widthM * 0.5,
      minZ: -p.depthM * 0.5,
      maxZ: p.depthM * 0.5,
    },
  ];
  for (const r of p.adjacentRooms || []) {
    rects.push({
      cx: r.centerXM,
      cz: r.centerZM,
      w: r.widthM,
      d: r.depthM,
      minX: r.centerXM - r.widthM * 0.5,
      maxX: r.centerXM + r.widthM * 0.5,
      minZ: r.centerZM - r.depthM * 0.5,
      maxZ: r.centerZM + r.depthM * 0.5,
    });
  }
  return rects;
}

export type ArchCameraMode = 'free' | 'plan' | 'inside';

export interface ArchScreenBox {
  id: string;
  xMinPct: number;
  yMinPct: number;
  xMaxPct: number;
  yMaxPct: number;
  visible: boolean;
}

export interface ArchViewportHandle {
  captureSnapshot: (hideSelection?: boolean) => string | null;
  getExportContext: () => Scene3dsMaxContext | null;
  /** Live scene + renderer + camera for fast GPU multi-sample physical studio rendering */
  getPathTraceContext: () => (PathTraceContext & { aspect: number }) | null;
  /** Projects every mounted furniture object into exact 2D screen percentage boxes for layout-locked V-Ray rendering */
  getVisibleScreenBoxes: () => Record<string, ArchScreenBox>;
  resetCamera: (mode?: ArchCameraMode) => void;
  focusWall: (wall: WallId) => void;
  focusRoom: (roomId: string, angle?: 'corner' | 'eye') => void;
  enterFromDoor: () => void;
  walkStep: (forwardM: number, rightM: number) => void;
  turnLook: (deltaYawDeg: number) => void;
  nudgeObjectRelative: (objId: string, forwardM: number, rightM: number) => void;
  nudgeObjectVertical: (objId: string, deltaYM: number) => void;
  setObjectElevation: (objId: string, targetYM: number) => void;
  snapObjectToSurface: (objId: string) => void;
  clearMeasurements: () => void;
}

interface Props {
  project: ArchRoomProject;
  cameraMode: ArchCameraMode;
  dragAxis?: 'xz' | 'y';
  showGrid: boolean;
  showSunOrb: boolean;
  showDoorArcs: boolean;
  fullRenderQuality?: boolean;
  autoRotate?: boolean;
  measureMode?: boolean;
  readOnly?: boolean;
  onMeasureCountChange?: (count: number) => void;
  selection: ArchSelection;
  onSelect: (sel: ArchSelection) => void;
  onMoveObject: (id: string, x: number, z: number, y?: number) => void;
  onMoveObjectsBatch?: (updates: Array<{ id: string; x: number; z: number; y?: number }>) => void;
  onExitWalkthrough?: () => void;
  onWarningsChange?: (warnings: string[]) => void;
  onLoadingChange?: (loadingCount: number) => void;
  onToast?: (msg: string) => void;
}

/** Computes realistic doorway spawn position (just at entrance door threshold stepping in) and look angles */
function computeDoorwaySpawn(p: ArchRoomProject): {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  yaw: number;
  pitch: number;
} {
  const eyeY = Math.min(1.65, Math.max(1.2, p.ceilingM - 0.38));
  const door = p.doors[0];
  let startX = 0;
  let startZ = p.depthM * 0.5 - 0.25;
  let inX = 0;
  let inZ = -1;

  if (door) {
    const lenM = getWallLengthM(door.wall, p.widthM, p.depthM);
    const u = door.offsetCm / 100 - lenM * 0.5;
    if (door.wall === 'north') {
      startX = u;
      startZ = -p.depthM * 0.5 + 0.08;
      inX = 0;
      inZ = 1;
    } else if (door.wall === 'south') {
      startX = -u;
      startZ = p.depthM * 0.5 - 0.08;
      inX = 0;
      inZ = -1;
    } else if (door.wall === 'west') {
      startX = -p.widthM * 0.5 + 0.08;
      startZ = -u;
      inX = 1;
      inZ = 0;
    } else {
      startX = p.widthM * 0.5 - 0.08;
      startZ = u;
      inX = -1;
      inZ = 0;
    }
  }

  const endX = Math.max(-p.widthM * 0.5 + 0.35, Math.min(p.widthM * 0.5 - 0.35, startX + inX * 0.85));
  const endZ = Math.max(-p.depthM * 0.5 + 0.35, Math.min(p.depthM * 0.5 - 0.35, startZ + inZ * 0.85));

  const lookTargetX = 0;
  const lookTargetY = Math.min(1.38, eyeY - 0.14);
  const lookTargetZ = 0;
  const dx = lookTargetX - endX;
  const dy = lookTargetY - eyeY;
  const dz = lookTargetZ - endZ;
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.max(-0.4, Math.min(0.4, Math.atan2(dy, Math.max(0.2, Math.hypot(dx, dz)))));

  return {
    startPos: new THREE.Vector3(startX, eyeY, startZ),
    endPos: new THREE.Vector3(endX, eyeY, endZ),
    yaw,
    pitch,
  };
}

export const ArchViewport3D = forwardRef<ArchViewportHandle, Props>(
  (
    {
      project,
      cameraMode,
      dragAxis = 'xz',
      showGrid,
      showSunOrb,
      showDoorArcs,
      fullRenderQuality = true,
      autoRotate = false,
      measureMode = false,
      readOnly = false,
      onMeasureCountChange,
      selection,
      onSelect,
      onMoveObject,
      onMoveObjectsBatch,
      onExitWalkthrough,
      onWarningsChange,
      onLoadingChange,
      onToast,
    },
    ref
  ) => {
    const hostRef = useRef<HTMLDivElement | null>(null);
    const projectRef = useRef(project);
    projectRef.current = project;
    const camModeRef = useRef(cameraMode);
    camModeRef.current = cameraMode;
    const dragAxisRef = useRef<'xz' | 'y'>(dragAxis || 'xz');
    dragAxisRef.current = dragAxis || 'xz';
    const selectionRef = useRef(selection);
    selectionRef.current = selection;
    const showGridRef = useRef(showGrid);
    showGridRef.current = showGrid;
    const showDoorArcsRef = useRef(showDoorArcs);
    showDoorArcsRef.current = showDoorArcs;
    const fullRenderRef = useRef(fullRenderQuality);
    fullRenderRef.current = fullRenderQuality;
    const measureModeRef = useRef(measureMode);
    measureModeRef.current = measureMode;
    const readOnlyRef = useRef(readOnly);
    readOnlyRef.current = readOnly;
    const renderPausedRef = useRef(false);

    // Smart alignment snap lines shown while magnetically snapped during drag
    const snapAlignRef = useRef<{ x?: number; z?: number }>({});
    // Interactive 2D/3D Laser Tape Measure segments & active anchor
    const measureAnchorRef = useRef<THREE.Vector3 | null>(null);
    const measureHoverRef = useRef<THREE.Vector3 | null>(null);
    const measureSegmentsRef = useRef<Array<{ a: THREE.Vector3; b: THREE.Vector3 }>>([]);

    // First-person walkthrough state
    const fpsRef = useRef({
      yaw: 0,
      pitch: -0.06,
      looking: false,
      lastX: 0,
      lastY: 0,
      keys: new Set<string>(),
      walkRaf: 0,
      lastTs: 0,
      entryAnimRaf: 0,
    });

    const dragRef = useRef<{
      id: string;
      hx: number;
      hy: number;
      hz: number;
      px: number;
      py: number;
      pz: number;
      liveX: number;
      liveY: number;
      liveZ: number;
      startClientX: number;
      startClientY: number;
      lastClientX: number;
      lastClientY: number;
      useScreenDelta: boolean;
      verticalDrag: boolean;
      isWallDrag: boolean;
      wallAxis: 'x' | 'z';
      wallAllowFreeY: boolean;
      moved: boolean;
      wasSelected: boolean;
      attachedChildren: Array<{ id: string; startX: number; startY: number; startZ: number }>;
    } | null>(null);

    const commitObjectMoves = (updates: Array<{ id: string; x: number; z: number; y?: number }>) => {
      if (updates.length === 0) return;
      if (onMoveObjectsBatch) {
        onMoveObjectsBatch(updates);
      } else {
        for (const u of updates) onMoveObject(u.id, u.x, u.z, u.y);
      }
    };
    const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
    const activePointersRef = useRef<Set<number>>(new Set());
    const hitObstacleRef = useRef(false);

    const engineRef = useRef<{
      renderer: THREE.WebGLRenderer;
      composer: EffectComposer;
      gtaoPass: GTAOPass;
      bloomPass: UnrealBloomPass;
      skyDome: ReturnType<typeof createExteriorSkyDome>;
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      roomRoot: THREE.Group;
      objectsRoot: THREE.Group;
      sunLight: THREE.DirectionalLight;
      hemiLight: THREE.HemisphereLight;
      bounceLight: THREE.DirectionalLight;
      sunOrbGroup: THREE.Group;
      sunRayLine: THREE.Line;
      haloMesh: THREE.Mesh;
      selBox: THREE.LineSegments;
      selMat: THREE.LineBasicMaterial;
      guidesGroup: THREE.Group;
      measureGroup: THREE.Group;
      labelTexCache: Map<string, THREE.CanvasTexture>;
      builtRoom: BuiltRoomResult | null;
      gltfCache: Map<string, THREE.Group>;
      mountedObjects: Map<string, { sig: string; root: THREE.Group; dispose?: () => void }>;
      loadingKeys: Set<string>;
      shadowsDirty: boolean;
      lastCutawayMask: string;
      rafScheduled: number;
      renderFrame: () => void;
      scheduleRender: (dirtyShadows?: boolean) => void;
    } | null>(null);

    const applyFpsCameraRotation = () => {
      const eng = engineRef.current;
      if (!eng) return;
      eng.camera.rotation.order = 'YXZ';
      eng.camera.rotation.y = fpsRef.current.yaw;
      eng.camera.rotation.x = fpsRef.current.pitch;
      eng.camera.rotation.z = 0;
    };

    const moveFpsBy = (forwardM: number, rightM: number) => {
      const eng = engineRef.current;
      if (!eng || camModeRef.current !== 'inside') return;
      const p = projectRef.current;
      const yaw = fpsRef.current.yaw;
      const fx = -Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const rx = Math.cos(yaw);
      const rz = -Math.sin(yaw);

      const candX = eng.camera.position.x + fx * forwardM + rx * rightM;
      const candZ = eng.camera.position.z + fz * forwardM + rz * rightM;
      const margin = 0.28;

      if ((p.adjacentRooms?.length || 0) > 0) {
        const rects = getAllRoomRects(p);
        const hb = getHouseBounds(p);
        const pad = p.wallThicknessM * 0.65;
        const inHouse = (x: number, z: number) =>
          x >= hb.minX + margin &&
          x <= hb.maxX - margin &&
          z >= hb.minZ + margin &&
          z <= hb.maxZ - margin &&
          rects.some((r) => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad);

        if (inHouse(candX, candZ)) {
          eng.camera.position.x = candX;
          eng.camera.position.z = candZ;
        } else if (inHouse(candX, eng.camera.position.z)) {
          eng.camera.position.x = candX;
        } else if (inHouse(eng.camera.position.x, candZ)) {
          eng.camera.position.z = candZ;
        }
      } else {
        eng.camera.position.x = Math.max(-p.widthM * 0.5 + margin, Math.min(p.widthM * 0.5 - margin, candX));
        eng.camera.position.z = Math.max(-p.depthM * 0.5 + margin, Math.min(p.depthM * 0.5 - margin, candZ));
      }
      eng.camera.position.y = Math.min(1.65, Math.max(1.2, p.ceilingM - 0.38));
      applyFpsCameraRotation();
      eng.scheduleRender(false);
    };

    const enterFromDoorway = (animateStepIn = true) => {
      const eng = engineRef.current;
      if (!eng) return;
      if (fpsRef.current.entryAnimRaf) {
        cancelAnimationFrame(fpsRef.current.entryAnimRaf);
        fpsRef.current.entryAnimRaf = 0;
      }

      const spawn = computeDoorwaySpawn(projectRef.current);
      eng.controls.enabled = false;
      eng.camera.fov = 62;
      eng.camera.near = 0.08;
      eng.camera.far = 90;
      eng.camera.updateProjectionMatrix();
      fpsRef.current.yaw = spawn.yaw;
      fpsRef.current.pitch = spawn.pitch;

      if (!animateStepIn) {
        eng.camera.position.copy(spawn.endPos);
        applyFpsCameraRotation();
        eng.scheduleRender(true);
        return;
      }

      // Smooth cinematic doorway walk-in (stepping through entrance door into room over 650 ms!)
      eng.camera.position.copy(spawn.startPos);
      applyFpsCameraRotation();
      eng.scheduleRender(true);
      const t0 = performance.now();
      const duration = 650;
      const step = (now: number) => {
        if (camModeRef.current !== 'inside' || !engineRef.current) {
          fpsRef.current.entryAnimRaf = 0;
          return;
        }
        const t = Math.min(1, (now - t0) / duration);
        const ease = 1 - Math.pow(1 - t, 3);
        engineRef.current.camera.position.lerpVectors(spawn.startPos, spawn.endPos, ease);
        applyFpsCameraRotation();
        engineRef.current.scheduleRender(false);
        if (t < 1) {
          fpsRef.current.entryAnimRaf = requestAnimationFrame(step);
        } else {
          fpsRef.current.entryAnimRaf = 0;
        }
      };
      fpsRef.current.entryAnimRaf = requestAnimationFrame(step);
    };

    const applyCameraPreset = (mode: ArchCameraMode) => {
      const eng = engineRef.current;
      if (!eng) return;
      if (fpsRef.current.entryAnimRaf) {
        cancelAnimationFrame(fpsRef.current.entryAnimRaf);
        fpsRef.current.entryAnimRaf = 0;
      }
      const p = projectRef.current;
      const hb = getHouseBounds(p);
      const maxSpan = Math.max(hb.totalW, hb.totalD);
      const hasMulti = (p.adjacentRooms?.length || 0) > 0;
      if (mode === 'inside') {
        enterFromDoorway(true);
        return;
      }

      eng.camera.rotation.order = 'XYZ';
      eng.controls.enabled = true;

      if (mode === 'plan') {
        eng.camera.fov = 16;
        eng.camera.near = 2.0;
        eng.camera.far = Math.max(220, maxSpan * 18);
        eng.camera.updateProjectionMatrix();
        const aspect = Math.max(0.55, eng.camera.aspect || 1);
        const fitDiv = Math.min(1, aspect * 0.9);
        eng.camera.position.set(hb.centerX, (maxSpan * (hasMulti ? 5.2 : 5.25)) / fitDiv, hb.centerZ + 0.01);
        eng.controls.target.set(hb.centerX, 0, hb.centerZ);
        eng.controls.maxPolarAngle = Math.PI * 0.49;
        eng.controls.minDistance = 4.0;
        eng.controls.maxDistance = Math.max(80, maxSpan * 8);
      } else {
        eng.camera.fov = 42;
        eng.camera.near = 0.08;
        eng.camera.far = Math.max(90, maxSpan * 10);
        eng.camera.updateProjectionMatrix();
        eng.camera.position.set(
          hb.centerX + hb.totalW * (hasMulti ? 0.88 : 0.95),
          Math.max(4.0, maxSpan * (hasMulti ? 0.9 : 0.86)),
          hb.centerZ + hb.totalD * (hasMulti ? 1.06 : 1.05)
        );
        eng.controls.target.set(hb.centerX, p.ceilingM * (hasMulti ? 0.18 : 0.34), hb.centerZ);
        eng.controls.maxPolarAngle = Math.PI * 0.495;
        eng.controls.minDistance = 1.2;
        eng.controls.maxDistance = Math.max(24, maxSpan * 3.8);
      }
      eng.controls.update();
      eng.scheduleRender(true);
    };

    const focusOnWall = (wall: WallId) => {
      const eng = engineRef.current;
      if (!eng || camModeRef.current === 'inside') return;
      const p = projectRef.current;
      // Stay cleanly INSIDE the room at natural eye level facing the chosen wall (NEVER jump above the ceiling slab!)
      const eyeY = Math.min(1.62, p.ceilingM * 0.56);
      const targetY = Math.min(1.38, p.ceilingM * 0.48);
      eng.camera.rotation.order = 'XYZ';
      eng.controls.enabled = true;
      eng.camera.fov = 50;
      eng.camera.near = 0.08;
      eng.camera.far = 90;
      eng.camera.updateProjectionMatrix();
      eng.controls.maxPolarAngle = Math.PI * 0.54;
      if (wall === 'north') {
        eng.camera.position.set(0, eyeY, Math.max(0.6, p.depthM * 0.42));
        eng.controls.target.set(0, targetY, -p.depthM * 0.45);
      } else if (wall === 'south') {
        eng.camera.position.set(0, eyeY, -Math.max(0.6, p.depthM * 0.42));
        eng.controls.target.set(0, targetY, p.depthM * 0.45);
      } else if (wall === 'west') {
        eng.camera.position.set(Math.max(0.6, p.widthM * 0.42), eyeY, 0);
        eng.controls.target.set(-p.widthM * 0.45, targetY, 0);
      } else {
        eng.camera.position.set(-Math.max(0.6, p.widthM * 0.42), eyeY, 0);
        eng.controls.target.set(p.widthM * 0.45, targetY, 0);
      }
      eng.controls.update();
      eng.scheduleRender(true);
    };

    useImperativeHandle(ref, () => ({
      captureSnapshot: (hideSelection = true) => {
        const eng = engineRef.current;
        if (!eng) return null;
        const prevSel = eng.selBox.visible;
        const prevGuides = eng.guidesGroup.visible;
        const prevMeasure = eng.measureGroup.visible;
        const prevOrb = eng.sunOrbGroup.visible;
        const prevCompass = eng.builtRoom?.compassRingGroup.visible ?? false;
        const prevOverlay = eng.builtRoom?.planOverlayGroup.visible ?? false;
        const prev3dLbl = eng.builtRoom?.room3dLabelsGroup.visible ?? false;
        if (hideSelection) {
          eng.selBox.visible = false;
          eng.guidesGroup.visible = false;
          eng.measureGroup.visible = false;
          eng.sunOrbGroup.visible = false;
          if (eng.builtRoom && camModeRef.current !== 'plan') {
            eng.builtRoom.compassRingGroup.visible = false;
            eng.builtRoom.planOverlayGroup.visible = false;
            eng.builtRoom.room3dLabelsGroup.visible = false;
          }
        }
        eng.renderer.shadowMap.needsUpdate = true;
        if (fullRenderRef.current && camModeRef.current !== 'plan') {
          eng.gtaoPass.enabled = true;
          eng.bloomPass.enabled = true;
          eng.composer.render();
        } else {
          eng.renderer.render(eng.scene, eng.camera);
        }
        const url = eng.renderer.domElement.toDataURL('image/jpeg', 0.94);
        eng.selBox.visible = prevSel;
        eng.guidesGroup.visible = prevGuides;
        eng.measureGroup.visible = prevMeasure;
        eng.sunOrbGroup.visible = prevOrb;
        if (eng.builtRoom) {
          eng.builtRoom.compassRingGroup.visible = prevCompass;
          eng.builtRoom.planOverlayGroup.visible = prevOverlay;
          eng.builtRoom.room3dLabelsGroup.visible = prev3dLbl;
        }
        eng.scheduleRender(false);
        return url;
      },
      getPathTraceContext: () => {
        const eng = engineRef.current;
        if (!eng) return null;
        const hideObjects: THREE.Object3D[] = [
          eng.selBox,
          eng.guidesGroup,
          eng.measureGroup,
          eng.sunOrbGroup,
          eng.sunRayLine,
          eng.haloMesh,
        ];
        if (eng.builtRoom) {
          hideObjects.push(
            eng.builtRoom.gridHelper,
            eng.builtRoom.compassRingGroup,
            eng.builtRoom.planOverlayGroup,
            eng.builtRoom.planLabelsGroup,
            eng.builtRoom.room3dLabelsGroup
          );
        }
        const size = eng.renderer.getSize(new THREE.Vector2());
        return {
          renderer: eng.renderer,
          scene: eng.scene,
          camera: eng.camera,
          sunLight: eng.sunLight,
          hemiLight: eng.hemiLight,
          bounceLight: eng.bounceLight,
          skyDomeMesh: eng.skyDome.mesh,
          hideObjects,
          rasterOnlyLights: [eng.hemiLight, eng.bounceLight],
          aspect: size.x / Math.max(1, size.y),
          setRenderPaused: (paused: boolean) => {
            renderPausedRef.current = paused;
          },
          scheduleRender: (dirty?: boolean) => eng.scheduleRender(Boolean(dirty)),
        };
      },
      getVisibleScreenBoxes: () => {
        const eng = engineRef.current;
        const result: Record<string, ArchScreenBox> = {};
        if (!eng) return result;
        eng.camera.updateMatrixWorld(true);
        const box = new THREE.Box3();
        const corner = new THREE.Vector3();
        for (const [id, mounted] of eng.mountedObjects.entries()) {
          mounted.root.updateMatrixWorld(true);
          box.setFromObject(mounted.root);
          if (box.isEmpty()) continue;
          let xMin = 100;
          let yMin = 100;
          let xMax = 0;
          let yMax = 0;
          let anyInFront = false;
          for (let xi = 0; xi < 2; xi++) {
            for (let yi = 0; yi < 2; yi++) {
              for (let zi = 0; zi < 2; zi++) {
                corner.set(
                  xi ? box.max.x : box.min.x,
                  yi ? box.max.y : box.min.y,
                  zi ? box.max.z : box.min.z
                );
                corner.project(eng.camera);
                if (corner.z < 1) anyInFront = true;
                const sx = (corner.x * 0.5 + 0.5) * 100;
                const sy = (1 - (corner.y * 0.5 + 0.5)) * 100;
                if (sx < xMin) xMin = sx;
                if (sx > xMax) xMax = sx;
                if (sy < yMin) yMin = sy;
                if (sy > yMax) yMax = sy;
              }
            }
          }
          const cXMin = Math.max(0, Math.min(100, Math.round(xMin)));
          const cYMin = Math.max(0, Math.min(100, Math.round(yMin)));
          const cXMax = Math.max(0, Math.min(100, Math.round(xMax)));
          const cYMax = Math.max(0, Math.min(100, Math.round(yMax)));
          const visible = anyInFront && cXMax - cXMin >= 2 && cYMax - cYMin >= 2;
          result[id] = { id, xMinPct: cXMin, yMinPct: cYMin, xMaxPct: cXMax, yMaxPct: cYMax, visible };
        }
        return result;
      },
      getExportContext: () => {
        const eng = engineRef.current;
        if (!eng) return null;
        const camPos = eng.camera.position;
        let tgt = eng.controls.target.clone();
        if (camModeRef.current === 'inside') {
          const dir = new THREE.Vector3();
          eng.camera.getWorldDirection(dir);
          tgt = camPos.clone().add(dir.multiplyScalar(3.2));
        }
        return {
          roomRoot: eng.roomRoot,
          objectsRoot: eng.objectsRoot,
          builtRoom: eng.builtRoom,
          cameraPos: [camPos.x, camPos.y, camPos.z],
          cameraTarget: [tgt.x, tgt.y, tgt.z],
          cameraFov: eng.camera.fov,
        };
      },
      resetCamera: (mode) => applyCameraPreset(mode || camModeRef.current),
      focusWall: (wall) => focusOnWall(wall),
      focusRoom: (roomId, angle = 'corner') => {
        const eng = engineRef.current;
        if (!eng) return;
        const p = projectRef.current;
        const adj = roomId !== 'main' ? (p.adjacentRooms || []).find((r) => r.id === roomId) : null;
        const cx = adj ? adj.centerXM : 0;
        const cz = adj ? adj.centerZM : 0;
        const rw = adj ? adj.widthM : p.widthM;
        const rd = adj ? adj.depthM : p.depthM;
        const maxSpan = Math.max(rw, rd);
        eng.camera.rotation.order = 'XYZ';
        eng.controls.enabled = true;
        eng.controls.maxPolarAngle = Math.PI * 0.495;
        const hasMultiRooms = (p.adjacentRooms?.length || 0) > 0;
        if (angle === 'eye') {
          const eyeY = Math.min(1.52, Math.max(1.22, p.ceilingM * 0.52));
          eng.camera.fov = 60;
          eng.camera.near = 0.08;
          eng.camera.far = Math.max(90, maxSpan * 12);
          eng.camera.updateProjectionMatrix();
          // Inside an adjacent room, stand near the entry doorway looking INWARD toward the furnished solid back wall (`adj.attachedSide`)!
          if (adj) {
            if (adj.attachedSide === 'south') {
              eng.camera.position.set(cx + rw * 0.24, eyeY, cz - rd * 0.36);
              eng.controls.target.set(cx - rw * 0.04, p.ceilingM * 0.38, cz + rd * 0.28);
            } else if (adj.attachedSide === 'east') {
              eng.camera.position.set(cx - rw * 0.36, eyeY, cz + rd * 0.24);
              eng.controls.target.set(cx + rw * 0.28, p.ceilingM * 0.38, cz - rd * 0.04);
            } else if (adj.attachedSide === 'west') {
              eng.camera.position.set(cx + rw * 0.36, eyeY, cz + rd * 0.24);
              eng.controls.target.set(cx - rw * 0.28, p.ceilingM * 0.38, cz - rd * 0.04);
            } else {
              eng.camera.position.set(cx + rw * 0.34, eyeY, cz + rd * 0.38);
              eng.controls.target.set(cx - rw * 0.05, p.ceilingM * 0.38, cz - rd * 0.28);
            }
          } else {
            eng.camera.position.set(cx + rw * 0.36, eyeY, cz + rd * 0.40);
            eng.controls.target.set(cx - rw * 0.06, p.ceilingM * 0.40, cz - rd * 0.28);
          }
        } else if (hasMultiRooms) {
          // Elevated corner view INSIDE the room's footprint so adjacent room walls (e.g. Banyo/WC) NEVER block the lens!
          eng.camera.fov = 52;
          eng.camera.near = 0.08;
          eng.camera.far = Math.max(90, maxSpan * 12);
          eng.camera.updateProjectionMatrix();
          eng.camera.position.set(
            cx + rw * 0.42,
            Math.max(p.ceilingM + 1.35, maxSpan * 0.92),
            cz + rd * 0.44
          );
          eng.controls.target.set(cx, p.ceilingM * 0.26, cz - rd * 0.08);
        } else {
          eng.camera.fov = 42;
          eng.camera.near = 0.08;
          eng.camera.far = Math.max(90, maxSpan * 12);
          eng.camera.updateProjectionMatrix();
          eng.camera.position.set(
            cx + rw * 0.92,
            Math.max(3.6, maxSpan * 0.84),
            cz + rd * 1.02
          );
          eng.controls.target.set(cx, p.ceilingM * 0.34, cz);
        }
        eng.controls.update();
        eng.scheduleRender(true);
      },
      enterFromDoor: () => enterFromDoorway(true),
      walkStep: (f, r) => moveFpsBy(f, r),
      turnLook: (deltaYawDeg) => {
        if (camModeRef.current !== 'inside') return;
        fpsRef.current.yaw += (deltaYawDeg * Math.PI) / 180;
        applyFpsCameraRotation();
        engineRef.current?.scheduleRender(false);
      },
      nudgeObjectRelative: (objId, forwardM, rightM) => {
        const eng = engineRef.current;
        if (!eng) return;
        const p = projectRef.current;
        const obj = p.objects.find((o) => o.id === objId);
        if (!obj) return;
        const dir = new THREE.Vector3();
        eng.camera.getWorldDirection(dir);
        dir.y = 0;
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
        else dir.normalize();
        const right = new THREE.Vector3(-dir.z, 0, dir.x);
        const targetX = obj.x + dir.x * forwardM + right.x * rightM;
        const targetZ = obj.z + dir.z * forwardM + right.z * rightM;

        const children = findAttachedChildren(p, obj);
        const res = resolveHorizontalMove3D(p, obj, obj.x, obj.y, obj.z, targetX, targetZ, eng.mountedObjects);
        const dx = res.x - obj.x;
        const dy = res.y - obj.y;
        const dz = res.z - obj.z;
        const updates: Array<{ id: string; x: number; z: number; y?: number }> = [
          { id: obj.id, x: res.x, z: res.z, y: res.y },
        ];
        const mounted = eng.mountedObjects.get(obj.id);
        if (mounted) mounted.root.position.set(res.x, res.y, res.z);
        for (const ch of children) {
          const cx = Number((ch.x + dx).toFixed(3));
          const cy = Number(Math.max(0, ch.y + dy).toFixed(3));
          const cz = Number((ch.z + dz).toFixed(3));
          const cm = eng.mountedObjects.get(ch.id);
          if (cm) cm.root.position.set(cx, cy, cz);
          updates.push({ id: ch.id, x: cx, z: cz, y: cy });
        }
        commitObjectMoves(updates);
        if (res.clampedInsideParent) {
          onToast?.("Bağlı mobilya sınırı — dışarı çıkarmak için sağ panelden 'Serbest Bırak'a tıklayın.");
        } else if (res.support && !res.support.isInteriorShelf && Math.abs(res.y - obj.y) > 0.02) {
          onToast?.(`${res.support.host.name} üst yüzeyine oturtuldu (${Math.round(res.y * 100)} cm).`);
        } else if (res.hitObstacle && Math.hypot(res.x - targetX, res.z - targetZ) > 0.03) {
          onToast?.('Mobilya sınırı: ürün diğer eşyanın içine/altına geçirilemez.');
        }
        eng.scheduleRender(true);
      },
      nudgeObjectVertical: (objId, deltaYM) => {
        const eng = engineRef.current;
        if (!eng) return;
        const p = projectRef.current;
        const obj = p.objects.find((o) => o.id === objId);
        if (!obj) return;
        const children = findAttachedChildren(p, obj);
        const res = resolveVerticalMove3D(p, obj, obj.y + deltaYM, eng.mountedObjects);
        const dy = res.y - obj.y;
        const updates: Array<{ id: string; x: number; z: number; y?: number }> = [
          { id: obj.id, x: obj.x, z: obj.z, y: res.y },
        ];
        const mounted = eng.mountedObjects.get(obj.id);
        if (mounted) mounted.root.position.set(obj.x, res.y, obj.z);
        for (const ch of children) {
          const cy = Number(Math.max(0, ch.y + dy).toFixed(3));
          const cm = eng.mountedObjects.get(ch.id);
          if (cm) cm.root.position.set(ch.x, cy, ch.z);
          updates.push({ id: ch.id, x: ch.x, z: ch.z, y: cy });
        }
        commitObjectMoves(updates);
        if (res.clampedBySupport && res.support) {
          onToast?.(`${res.support.host.name} üst sınırı (${Math.round(res.y * 100)} cm) — altına indirilemez.`);
        }
        eng.scheduleRender(true);
      },
      setObjectElevation: (objId, targetYM) => {
        const eng = engineRef.current;
        if (!eng) return;
        const p = projectRef.current;
        const obj = p.objects.find((o) => o.id === objId);
        if (!obj) return;
        const res = resolveVerticalMove3D(p, obj, targetYM, eng.mountedObjects);
        const mounted = eng.mountedObjects.get(obj.id);
        if (mounted) mounted.root.position.set(obj.x, res.y, obj.z);
        onMoveObject(obj.id, obj.x, obj.z, res.y);
        if (res.clampedBySupport && res.support) {
          onToast?.(`${res.support.host.name} üst yüzeyi (${Math.round(res.y * 100)} cm) — altına yerleştirilemez.`);
        }
        eng.scheduleRender(true);
      },
      snapObjectToSurface: (objId) => {
        const eng = engineRef.current;
        if (!eng) return;
        const p = projectRef.current;
        const obj = p.objects.find((o) => o.id === objId);
        if (!obj) return;
        const res = resolveVerticalMove3D(p, obj, 0, eng.mountedObjects);
        const mounted = eng.mountedObjects.get(obj.id);
        if (mounted) mounted.root.position.set(obj.x, res.y, obj.z);
        onMoveObject(obj.id, obj.x, obj.z, res.y);
        if (res.support) {
          onToast?.(`${res.support.host.name} üstüne oturtuldu (${Math.round(res.y * 100)} cm).`);
        } else {
          onToast?.(`Zemine indirildi (${Math.round(res.y * 100)} cm).`);
        }
        eng.scheduleRender(true);
      },
      clearMeasurements: () => {
        measureAnchorRef.current = null;
        measureHoverRef.current = null;
        measureSegmentsRef.current = [];
        onMeasureCountChange?.(0);
        engineRef.current?.scheduleRender(false);
      },
    }));

    // 1) Mount TRUE ON-DEMAND WebGL Engine
    useEffect(() => {
      const host = hostRef.current;
      if (!host) return;
      const w = host.clientWidth || window.innerWidth;
      const h = host.clientHeight || window.innerHeight - 100;

      ensureRectAreaLightsInit();
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      // Cap pixelRatio on 4K TVs (>=2200px) to 1.0 to protect Smart TV GPU VRAM; crisp <=1.5 on desktop/laptops
      const targetDpr = window.innerWidth >= 2200 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
      renderer.setPixelRatio(targetDpr);
      renderer.setSize(w, h);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.VSMShadowMap;
      renderer.shadowMap.autoUpdate = false;
      renderer.domElement.style.touchAction = 'none';

      // Graceful WebGL context-loss recovery for Smart TVs & iOS Safari backgrounding
      const onContextLost = (ev: Event) => {
        ev.preventDefault();
        onToast?.('3B grafik bağlamı yenileniyor...');
      };
      const onContextRestored = () => {
        eng.scheduleRender(true);
      };
      renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);
      renderer.domElement.addEventListener('webglcontextrestored', onContextRestored, false);

      const scene = new THREE.Scene();
      const interactionFast = { active: false };
      scene.background = new THREE.Color(0xddd8ce);

      // High-contrast architectural studio HDR PMREM environment (warm window softboxes + cool skylight + warm oak bounce)
      const envRT = buildArchStudioEnvironment(renderer);
      scene.environment = envRT.texture;
      if ('environmentIntensity' in scene) {
        (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 0.62;
      }

      const skyDome = createExteriorSkyDome();
      scene.add(skyDome.mesh);

      const camera = new THREE.PerspectiveCamera(42, w / Math.max(1, h), 0.08, 90);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = false;
      controls.rotateSpeed = 0.78;
      controls.zoomSpeed = 0.95;

      // V-Ray balanced key-to-fill architectural lighting: rich directional shadows + zero blown-out walls!
      const hemiLight = new THREE.HemisphereLight(0xeef4fc, 0x9c8873, 0.46);
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight(0xfff5e4, 2.25);
      sunLight.castShadow = true;
      sunLight.shadow.mapSize.set(2048, 2048);
      sunLight.shadow.camera.near = 1.0;
      sunLight.shadow.camera.far = 44;
      const sBound = 9.0;
      sunLight.shadow.camera.left = -sBound;
      sunLight.shadow.camera.right = sBound;
      sunLight.shadow.camera.top = sBound;
      sunLight.shadow.camera.bottom = -sBound;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.014;
      sunLight.shadow.radius = 4.2;
      sunLight.shadow.blurSamples = 12;
      scene.add(sunLight);
      scene.add(sunLight.target);

      const bounceLight = new THREE.DirectionalLight(0xeef2fa, 0.22);
      bounceLight.position.set(-5, 3.8, 4);
      scene.add(bounceLight);

      // Real-time Full-Render Post-Processing Composer (4x MSAA HalfFloat + GTAO Ambient Occlusion + subtle HDR Bloom + ACES Output)
      const rtSamples = renderer.capabilities.isWebGL2 ? 4 : 0;
      const renderTarget = new THREE.WebGLRenderTarget(
        Math.max(2, Math.round(w * targetDpr)),
        Math.max(2, Math.round(h * targetDpr)),
        {
          type: THREE.HalfFloatType,
          samples: rtSamples,
        }
      );
      const composer = new EffectComposer(renderer, renderTarget);
      composer.setPixelRatio(targetDpr);
      composer.setSize(w, h);

      const renderPass = new RenderPass(scene, camera);
      composer.addPass(renderPass);

      const gtaoPass = new GTAOPass(scene, camera, w, h);
      gtaoPass.output = GTAOPass.OUTPUT.Default;
      gtaoPass.blendIntensity = 0.78;
      gtaoPass.updateGtaoMaterial({
        radius: 0.48,
        distanceExponent: 1.45,
        thickness: 0.9,
        scale: 1.0,
        samples: 16,
        distanceFallOff: 0.88,
      });
      gtaoPass.updatePdMaterial({
        lumaPhi: 10,
        depthPhi: 2,
        normalPhi: 3,
        radius: 7,
        rings: 2,
        samples: 16,
      });
      // Hide invisible cutaway shadow-ghost meshes, contact decals & exterior sky dome during GTAO G-buffer pass so corners stay spotless!
      const origGtaoRender = gtaoPass.render.bind(gtaoPass);
      gtaoPass.render = (r, writeBuf, readBuf, delta, maskActive) => {
        const hiddenForAo: THREE.Object3D[] = [];
        scene.traverse((obj) => {
          if (obj.visible && (obj.userData?.isShadowGhost || obj.userData?.isSkyDome || obj.userData?.isContactShadow)) {
            obj.visible = false;
            hiddenForAo.push(obj);
          }
        });
        try {
          origGtaoRender(r, writeBuf, readBuf, delta, maskActive);
        } finally {
          for (let i = 0; i < hiddenForAo.length; i++) hiddenForAo[i].visible = true;
        }
      };
      composer.addPass(gtaoPass);

      const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.2, 0.48, 1.05);
      composer.addPass(bloomPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      const sunOrbGroup = new THREE.Group();
      const orbGeo = new THREE.SphereGeometry(0.26, 16, 16);
      const orbMat = new THREE.MeshBasicMaterial({ color: 0xffc857 });
      const orbMesh = new THREE.Mesh(orbGeo, orbMat);
      orbMesh.raycast = () => {};
      sunOrbGroup.add(orbMesh);

      const haloGeo = new THREE.RingGeometry(0.34, 0.44, 20);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0xffd578,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.52,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.raycast = () => {};
      sunOrbGroup.add(haloMesh);

      const rayGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, 2, 0),
      ]);
      const rayMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.5 });
      const sunRayLine = new THREE.Line(rayGeo, rayMat);
      sunRayLine.raycast = () => {};
      sunOrbGroup.add(sunRayLine);
      scene.add(sunOrbGroup);

      const roomRoot = new THREE.Group();
      scene.add(roomRoot);

      const objectsRoot = new THREE.Group();
      scene.add(objectsRoot);

      const unitBoxGeo = new THREE.BoxGeometry(1, 1, 1);
      const selEdgesGeo = new THREE.EdgesGeometry(unitBoxGeo);
      unitBoxGeo.dispose();
      const selMat = new THREE.LineBasicMaterial({ color: 0x0f172a });
      const selBox = new THREE.LineSegments(selEdgesGeo, selMat);
      selBox.visible = false;
      selBox.raycast = () => {};
      scene.add(selBox);

      const guidesGroup = new THREE.Group();
      guidesGroup.renderOrder = 10;
      scene.add(guidesGroup);

      const measureGroup = new THREE.Group();
      measureGroup.renderOrder = 12;
      scene.add(measureGroup);

      const labelTexCache = new Map<string, THREE.CanvasTexture>();
      const getDimensionLabelTexture = (text: string, variant: 'dark' | 'gold' = 'dark'): THREE.CanvasTexture => {
        const key = `${variant}:${text}`;
        const existing = labelTexCache.get(key);
        if (existing) return existing;
        const cv = document.createElement('canvas');
        cv.width = 192;
        cv.height = 56;
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.fillStyle = variant === 'gold' ? 'rgba(180, 83, 9, 0.95)' : 'rgba(15, 23, 42, 0.9)';
          ctx.fillRect(4, 6, 184, 44);
          ctx.strokeStyle = variant === 'gold' ? 'rgba(254, 243, 199, 0.85)' : 'rgba(255, 255, 255, 0.45)';
          ctx.lineWidth = 2;
          ctx.strokeRect(4, 6, 184, 44);
          ctx.fillStyle = '#ffffff';
          ctx.font = '700 24px ui-monospace, SFMono-Regular, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(text, 96, 29);
        }
        const tex = new THREE.CanvasTexture(cv);
        tex.colorSpace = THREE.SRGBColorSpace;
        if (labelTexCache.size > 160) {
          const oldest = labelTexCache.keys().next().value;
          if (oldest) {
            labelTexCache.get(oldest)?.dispose();
            labelTexCache.delete(oldest);
          }
        }
        labelTexCache.set(key, tex);
        return tex;
      };

      const clearTransientGroup = (grp: THREE.Group) => {
        while (grp.children.length > 0) {
          const ch = grp.children[0];
          grp.remove(ch);
          if (ch instanceof THREE.Line || ch instanceof THREE.Mesh) {
            ch.geometry?.dispose();
            const m = ch.material;
            if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
            else m?.dispose();
          } else if (ch instanceof THREE.Sprite) {
            // Do NOT dispose cached texture here; only dispose SpriteMaterial wrapper
            ch.material.dispose();
          }
        }
      };

      const addDimSegment = (
        grp: THREE.Group,
        a: THREE.Vector3,
        b: THREE.Vector3,
        labelText: string,
        colorHex: number,
        variant: 'dark' | 'gold' = 'dark',
        withEndpoints = false
      ) => {
        const lGeo = new THREE.BufferGeometry().setFromPoints([a, b]);
        const lMat = new THREE.LineBasicMaterial({ color: colorHex, depthTest: false, transparent: true, opacity: 0.9 });
        const line = new THREE.Line(lGeo, lMat);
        line.raycast = () => {};
        line.renderOrder = 11;
        grp.add(line);

        if (withEndpoints) {
          const dotGeo = new THREE.SphereGeometry(0.036, 10, 10);
          const dotMat = new THREE.MeshBasicMaterial({ color: colorHex, depthTest: false });
          const dA = new THREE.Mesh(dotGeo, dotMat);
          dA.position.copy(a);
          dA.raycast = () => {};
          dA.renderOrder = 12;
          const dB = new THREE.Mesh(dotGeo.clone(), dotMat.clone());
          dB.position.copy(b);
          dB.raycast = () => {};
          dB.renderOrder = 12;
          grp.add(dA, dB);
        }

        const mid = a.clone().add(b).multiplyScalar(0.5);
        mid.y += 0.08;
        const spMat = new THREE.SpriteMaterial({
          map: getDimensionLabelTexture(labelText, variant),
          transparent: true,
          depthTest: false,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(spMat);
        sp.position.copy(mid);
        sp.scale.set(0.58, 0.17, 1);
        sp.raycast = () => {};
        sp.renderOrder = 13;
        grp.add(sp);
      };

      host.innerHTML = '';
      host.appendChild(renderer.domElement);

      const toCam = new THREE.Vector3();

      const eng = {
        renderer,
        composer,
        gtaoPass,
        bloomPass,
        skyDome,
        scene,
        camera,
        controls,
        roomRoot,
        objectsRoot,
        sunLight,
        hemiLight,
        bounceLight,
        sunOrbGroup,
        sunRayLine,
        haloMesh,
        selBox,
        selMat,
        guidesGroup,
        measureGroup,
        labelTexCache,
        builtRoom: null as BuiltRoomResult | null,
        gltfCache: new Map<string, THREE.Group>(),
        mountedObjects: new Map<string, { sig: string; root: THREE.Group; dispose?: () => void }>(),
        loadingKeys: new Set<string>(),
        shadowsDirty: true,
        lastCutawayMask: '',
        rafScheduled: 0,
        renderFrame: () => {},
        scheduleRender: (_dirtyShadows = false) => {},
      };

      eng.renderFrame = () => {
        eng.rafScheduled = 0;
        if (renderPausedRef.current) return;
        const mode = camModeRef.current;
        const p = projectRef.current;
        const br = eng.builtRoom;

        if (br) {
          br.gridHelper.visible = showGridRef.current && mode !== 'inside';
          br.planOverlayGroup.visible = mode === 'plan' || (showDoorArcsRef.current && mode !== 'inside');
          br.planLabelsGroup.visible = mode === 'plan';
          br.room3dLabelsGroup.visible = mode === 'free';
          br.compassRingGroup.visible = mode !== 'inside' && !readOnlyRef.current;
          br.compassRingGroup.rotation.y = (p.sun.northAngleDeg * Math.PI) / 180;

          let mask = '';
          for (let wi = 0; wi < br.walls.length; wi++) {
            const wall = br.walls[wi];
            let showSolid = true;
            if (mode === 'free') {
              toCam.subVectors(camera.position, wall.center);
              showSolid = toCam.dot(wall.inwardNormal) > 0.05;
            }
            wall.visualGroup.visible = showSolid;
            wall.shadowGhost.visible = mode === 'free' && !showSolid;
            mask += showSolid ? '1' : '0';
          }

          if (mode === 'inside') {
            br.ceilingVisualGroup.visible = true;
            br.ceilingShadowGhost.visible = false;
            mask += '|C1';
          } else if (mode === 'plan') {
            br.ceilingVisualGroup.visible = false;
            br.ceilingShadowGhost.visible = false;
            mask += '|C0';
          } else {
            br.ceilingVisualGroup.visible = p.showCeiling;
            br.ceilingShadowGhost.visible = !p.showCeiling;
            mask += p.showCeiling ? '|C1' : '|C0';
          }

          if (mask !== eng.lastCutawayMask) {
            eng.lastCutawayMask = mask;
            eng.shadowsDirty = true;
          }
        }

        if (eng.sunOrbGroup.visible) eng.haloMesh.lookAt(camera.position);

        const sel = selectionRef.current;
        clearTransientGroup(guidesGroup);
        if (sel?.type === 'object') {
          const obj = p.objects.find((o) => o.id === sel.id);
          if (obj) {
            const d = dragRef.current;
            const ox = d && d.id === obj.id ? d.liveX : obj.x;
            const oy = d && d.id === obj.id ? d.liveY : obj.y;
            const oz = d && d.id === obj.id ? d.liveZ : obj.z;
            selBox.visible = true;
            selBox.position.set(ox, oy + obj.heightM * 0.5, oz);
            selBox.rotation.y = obj.rot;
            selBox.scale.set(obj.widthM + 0.04, Math.max(0.06, obj.heightM + 0.03), obj.depthM + 0.04);
            selMat.color.setHex(hitObstacleRef.current ? 0xdc2626 : 0x0f172a);

            // Live CM architectural distance guides (to room walls + nearest neighbor + magnetic smart snap lines!)
            if (!readOnlyRef.current && mode !== 'inside') {
              const rects = getAllRoomRects(p);
              let rm = rects[0];
              for (const r of rects) {
                if (ox >= r.minX - 0.08 && ox <= r.maxX + 0.08 && oz >= r.minZ - 0.08 && oz <= r.maxZ + 0.08) {
                  rm = r;
                  break;
                }
              }
              const { extX, extZ } = getWorldAABBSpan(obj.rot, obj.widthM * 0.5, obj.depthM * 0.5);
              const gy = Math.max(0.028, oy + 0.025);
              const dLeft = Math.max(0, ox - extX - rm.minX);
              const dRight = Math.max(0, rm.maxX - (ox + extX));
              const dNorth = Math.max(0, oz - extZ - rm.minZ);
              const dSouth = Math.max(0, rm.maxZ - (oz + extZ));

              // Show the closer X wall clearance + closer Z wall clearance cleanly
              if (dLeft <= dRight && dLeft >= 0.05) {
                addDimSegment(
                  guidesGroup,
                  new THREE.Vector3(rm.minX, gy, oz),
                  new THREE.Vector3(ox - extX, gy, oz),
                  `${Math.round(dLeft * 100)} cm`,
                  0x1c1917,
                  'dark'
                );
              } else if (dRight > 0.05) {
                addDimSegment(
                  guidesGroup,
                  new THREE.Vector3(ox + extX, gy, oz),
                  new THREE.Vector3(rm.maxX, gy, oz),
                  `${Math.round(dRight * 100)} cm`,
                  0x1c1917,
                  'dark'
                );
              }
              if (dNorth <= dSouth && dNorth >= 0.05) {
                addDimSegment(
                  guidesGroup,
                  new THREE.Vector3(ox, gy, rm.minZ),
                  new THREE.Vector3(ox, gy, oz - extZ),
                  `${Math.round(dNorth * 100)} cm`,
                  0x1c1917,
                  'dark'
                );
              } else if (dSouth > 0.05) {
                addDimSegment(
                  guidesGroup,
                  new THREE.Vector3(ox, gy, oz + extZ),
                  new THREE.Vector3(ox, gy, rm.maxZ),
                  `${Math.round(dSouth * 100)} cm`,
                  0x1c1917,
                  'dark'
                );
              }

              // Nearest neighboring floor furniture clearance when within 1.8m (e.g. sofa <-> coffee table)
              if (obj.mountMode !== 'rug' && obj.mountMode !== 'ceiling') {
                let bestGap = 1.8;
                let bestA: THREE.Vector3 | null = null;
                let bestB: THREE.Vector3 | null = null;
                for (const other of p.objects) {
                  if (other.id === obj.id || other.mountMode === 'rug' || other.mountMode === 'ceiling') continue;
                  if (other.lockedParentId === obj.id || obj.lockedParentId === other.id) continue;
                  const oSpan = getWorldAABBSpan(other.rot, other.widthM * 0.5, other.depthM * 0.5);
                  const gapX = Math.max(0, Math.abs(ox - other.x) - extX - oSpan.extX);
                  const gapZ = Math.max(0, Math.abs(oz - other.z) - extZ - oSpan.extZ);
                  const overlapZ = Math.min(oz + extZ, other.z + oSpan.extZ) - Math.max(oz - extZ, other.z - oSpan.extZ);
                  const overlapX = Math.min(ox + extX, other.x + oSpan.extX) - Math.max(ox - extX, other.x - oSpan.extX);
                  if (overlapZ > 0.12 && gapX > 0.04 && gapX < bestGap) {
                    bestGap = gapX;
                    const midZ = (Math.max(oz - extZ, other.z - oSpan.extZ) + Math.min(oz + extZ, other.z + oSpan.extZ)) * 0.5;
                    const x1 = ox < other.x ? ox + extX : ox - extX;
                    const x2 = ox < other.x ? other.x - oSpan.extX : other.x + oSpan.extX;
                    bestA = new THREE.Vector3(x1, gy + 0.02, midZ);
                    bestB = new THREE.Vector3(x2, gy + 0.02, midZ);
                  } else if (overlapX > 0.12 && gapZ > 0.04 && gapZ < bestGap) {
                    bestGap = gapZ;
                    const midX = (Math.max(ox - extX, other.x - oSpan.extX) + Math.min(ox + extX, other.x + oSpan.extX)) * 0.5;
                    const z1 = oz < other.z ? oz + extZ : oz - extZ;
                    const z2 = oz < other.z ? other.z - oSpan.extZ : other.z + oSpan.extZ;
                    bestA = new THREE.Vector3(midX, gy + 0.02, z1);
                    bestB = new THREE.Vector3(midX, gy + 0.02, z2);
                  }
                }
                if (bestA && bestB) {
                  addDimSegment(guidesGroup, bestA, bestB, `${Math.round(bestGap * 100)} cm`, 0xb45309, 'gold');
                }
              }

              // Golden smart magnetic alignment lines when snapped during active drag
              if (d && d.id === obj.id) {
                if (typeof snapAlignRef.current.x === 'number') {
                  const sx = snapAlignRef.current.x;
                  const gLine = new THREE.Line(
                    new THREE.BufferGeometry().setFromPoints([
                      new THREE.Vector3(sx, 0.032, rm.minZ),
                      new THREE.Vector3(sx, 0.032, rm.maxZ),
                    ]),
                    new THREE.LineBasicMaterial({ color: 0xd97706, depthTest: false, transparent: true, opacity: 0.85 })
                  );
                  gLine.raycast = () => {};
                  guidesGroup.add(gLine);
                }
                if (typeof snapAlignRef.current.z === 'number') {
                  const sz = snapAlignRef.current.z;
                  const gLine = new THREE.Line(
                    new THREE.BufferGeometry().setFromPoints([
                      new THREE.Vector3(rm.minX, 0.032, sz),
                      new THREE.Vector3(rm.maxX, 0.032, sz),
                    ]),
                    new THREE.LineBasicMaterial({ color: 0xd97706, depthTest: false, transparent: true, opacity: 0.85 })
                  );
                  gLine.raycast = () => {};
                  guidesGroup.add(gLine);
                }
              }
            }
          } else {
            selBox.visible = false;
          }
        } else {
          selBox.visible = false;
        }

        // Rebuild Interactive 2D/3D Laser Tape Measure segments + active hover line
        clearTransientGroup(measureGroup);
        for (const seg of measureSegmentsRef.current) {
          const distCm = Math.round(seg.a.distanceTo(seg.b) * 100);
          const lbl = distCm >= 100 ? `${(distCm / 100).toFixed(2)} m` : `${distCm} cm`;
          addDimSegment(measureGroup, seg.a, seg.b, lbl, 0xb45309, 'gold', true);
        }
        if (measureModeRef.current && measureAnchorRef.current && measureHoverRef.current) {
          const a = measureAnchorRef.current;
          const b = measureHoverRef.current;
          const distCm = Math.round(a.distanceTo(b) * 100);
          const lbl = distCm >= 100 ? `${(distCm / 100).toFixed(2)} m` : `${distCm} cm`;
          addDimSegment(measureGroup, a, b, lbl, 0xd97706, 'gold', true);
        }

        if (eng.shadowsDirty) {
          renderer.shadowMap.needsUpdate = true;
          eng.shadowsDirty = false;
        }

        skyDome.mesh.visible = mode === 'inside';

        if (fullRenderRef.current && mode !== 'plan') {
          // Heavy passes (GTAO normal/depth G-buffer re-render + Bloom) are paused during live orbit / drag so the
          // 3D view never stutters; the full-quality frame snaps back the instant the pointer is released.
          const fastInteraction = dragRef.current || interactionFast.active;
          gtaoPass.enabled = !fastInteraction;
          bloomPass.enabled = !fastInteraction;
          composer.render();
        } else {
          renderer.render(scene, camera);
        }
      };

      eng.scheduleRender = (dirtyShadows = false) => {
        if (dirtyShadows) eng.shadowsDirty = true;
        if (!eng.rafScheduled) {
          eng.rafScheduled = requestAnimationFrame(eng.renderFrame);
        }
      };

      engineRef.current = eng;

      const onControlChange = () => eng.scheduleRender(false);
      controls.addEventListener('change', onControlChange);
      const onControlStart = () => {
        interactionFast.active = true;
      };
      const onControlEnd = () => {
        interactionFast.active = false;
        eng.scheduleRender(false);
      };
      controls.addEventListener('start', onControlStart);
      controls.addEventListener('end', onControlEnd);

      applyCameraPreset(camModeRef.current);

      const onResize = () => {
        if (!hostRef.current) return;
        const nw = hostRef.current.clientWidth || window.innerWidth;
        const nh = hostRef.current.clientHeight || window.innerHeight - 100;
        const dpr = window.innerWidth >= 2200 ? 1.0 : Math.min(window.devicePixelRatio || 1, 1.5);
        renderer.setPixelRatio(dpr);
        camera.aspect = nw / Math.max(1, nh);
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
        composer.setPixelRatio(dpr);
        composer.setSize(nw, nh);
        gtaoPass.setSize(nw, nh);
        bloomPass.setSize(nw, nh);
        eng.scheduleRender(false);
      };
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
      ro?.observe(host);
      window.addEventListener('resize', onResize);

      return () => {
        ro?.disconnect();
        window.removeEventListener('resize', onResize);
        renderer.domElement.removeEventListener('webglcontextlost', onContextLost, false);
        renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored, false);
        controls.removeEventListener('change', onControlChange);
      controls.removeEventListener('start', onControlStart);
      controls.removeEventListener('end', onControlEnd);
        if (eng.rafScheduled) cancelAnimationFrame(eng.rafScheduled);
        if (fpsRef.current.walkRaf) cancelAnimationFrame(fpsRef.current.walkRaf);
        if (fpsRef.current.entryAnimRaf) cancelAnimationFrame(fpsRef.current.entryAnimRaf);
        if (eng.builtRoom) eng.builtRoom.dispose();
        eng.mountedObjects.forEach((m) => m.dispose?.());
        orbGeo.dispose();
        orbMat.dispose();
        haloGeo.dispose();
        haloMat.dispose();
        rayGeo.dispose();
        rayMat.dispose();
        selEdgesGeo.dispose();
        selMat.dispose();
        clearTransientGroup(guidesGroup);
        clearTransientGroup(measureGroup);
        labelTexCache.forEach((t) => t.dispose());
        labelTexCache.clear();
        skyDome.dispose();
        gtaoPass.dispose();
        bloomPass.dispose();
        outputPass.dispose();
        composer.dispose();
        renderTarget.dispose();
        envRT.dispose();
        controls.dispose();
        renderer.dispose();
        engineRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Keyboard WASD / Arrow Keys walking when in 'inside' Walkthrough mode (0% CPU when no key is held!)
    useEffect(() => {
      if (cameraMode !== 'inside') {
        fpsRef.current.keys.clear();
        if (fpsRef.current.walkRaf) {
          cancelAnimationFrame(fpsRef.current.walkRaf);
          fpsRef.current.walkRaf = 0;
        }
        return;
      }

      const tickWalk = (ts: number) => {
        if (camModeRef.current !== 'inside' || fpsRef.current.keys.size === 0) {
          fpsRef.current.walkRaf = 0;
          return;
        }
        const dt = Math.min(0.05, Math.max(0.008, (ts - (fpsRef.current.lastTs || ts)) / 1000));
        fpsRef.current.lastTs = ts;
        const speed = 1.9 * dt;
        const keys = fpsRef.current.keys;
        let fwd = 0;
        let right = 0;
        if (keys.has('w') || keys.has('arrowup')) fwd += speed;
        if (keys.has('s') || keys.has('arrowdown')) fwd -= speed;
        if (keys.has('d') || keys.has('arrowright')) right += speed;
        if (keys.has('a') || keys.has('arrowleft')) right -= speed;
        if (fwd !== 0 || right !== 0) {
          moveFpsBy(fwd, right);
        }
        fpsRef.current.walkRaf = requestAnimationFrame(tickWalk);
      };

      const isTypingTarget = (el: EventTarget | null) => {
        const tag = (el as HTMLElement | null)?.tagName?.toLowerCase();
        return tag === 'input' || tag === 'textarea' || tag === 'select';
      };

      const onKeyDown = (e: KeyboardEvent) => {
        if (isTypingTarget(e.target)) return;
        const k = e.key.toLowerCase();
        if (k === 'escape') {
          onExitWalkthrough?.();
          return;
        }
        if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
          e.preventDefault();
          fpsRef.current.keys.add(k);
          if (!fpsRef.current.walkRaf) {
            fpsRef.current.lastTs = performance.now();
            fpsRef.current.walkRaf = requestAnimationFrame(tickWalk);
          }
        }
      };

      const onKeyUp = (e: KeyboardEvent) => {
        fpsRef.current.keys.delete(e.key.toLowerCase());
      };

      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      return () => {
        window.removeEventListener('keydown', onKeyDown);
        window.removeEventListener('keyup', onKeyUp);
        fpsRef.current.keys.clear();
        if (fpsRef.current.walkRaf) {
          cancelAnimationFrame(fpsRef.current.walkRaf);
          fpsRef.current.walkRaf = 0;
        }
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cameraMode, onExitWalkthrough]);

    // 2) Rebuild architectural room geometry when structural props change
    const archKey = JSON.stringify({
      w: project.widthM,
      d: project.depthM,
      c: project.ceilingM,
      t: project.wallThicknessM,
      bb: project.showBaseboard,
      bbc: project.baseboardColorHex,
      bbh: project.baseboardHeightCm,
      ct: project.showCornerTrim,
      ctc: project.cornerTrimColorHex,
      cc: project.ceilingColorHex,
      sp: project.recessedSpots,
      spw: project.spotWarmthHex,
      fm: project.floorMaterial,
      ft: project.floorTintHex,
      walls: project.walls,
      wallZones: project.wallZones,
      windows: project.windows,
      doors: project.doors,
      columns: project.columns,
      beams: project.beams,
      coves: project.curtainCoves,
      mez: project.mezzanine,
      adjacentRooms: project.adjacentRooms,
    });

    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      if (eng.builtRoom) {
        eng.builtRoom.dispose();
        eng.builtRoom = null;
      }
      while (eng.roomRoot.children.length > 0) {
        eng.roomRoot.remove(eng.roomRoot.children[0]);
      }

      const built = buildArchitecturalRoom(project, eng.roomRoot);
      eng.builtRoom = built;
      eng.lastCutawayMask = '';
      eng.scheduleRender(true);
      onWarningsChange?.(built.warnings);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [archKey]);

    // 3) Live solar lighting update
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;

      const sol = computeSolarLighting(project.sun);
      const hb = getHouseBounds(project);
      eng.scene.background = new THREE.Color(sol.backgroundHex);

      eng.sunLight.position.set(hb.centerX + sol.sunPosition.x, sol.sunPosition.y, hb.centerZ + sol.sunPosition.z);
      eng.sunLight.target.position.set(hb.centerX, project.ceilingM * 0.2, hb.centerZ);
      eng.sunLight.color.copy(sol.sunColor);
      eng.sunLight.intensity = sol.isNight ? 0.14 : sol.effectiveSunIntensity * 1.18;

      const isGolden = !sol.isNight && sol.elevationDeg < 22;
      eng.renderer.toneMappingExposure = sol.isNight ? 0.98 : isGolden ? 1.05 : 1.04;
      if ('environmentIntensity' in eng.scene) {
        (eng.scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = sol.isNight
          ? 0.3
          : isGolden
          ? 0.54
          : 0.64;
      }

      // Sync exterior architectural sky dome gradient with solar time for realistic sunlit balcony vistas in 'Gez' mode!
      if (sol.isNight) {
        eng.skyDome.uniforms.topColor.value.setHex(0x0b1224);
        eng.skyDome.uniforms.horizonColor.value.setHex(0x1f2a44);
        eng.skyDome.uniforms.groundColor.value.setHex(0x14171f);
        eng.skyDome.uniforms.glowBoost.value = 0.85;
      } else if (isGolden) {
        eng.skyDome.uniforms.topColor.value.setHex(0x88a8cc);
        eng.skyDome.uniforms.horizonColor.value.setHex(0xffe4c2);
        eng.skyDome.uniforms.groundColor.value.setHex(0xc8b59f);
        eng.skyDome.uniforms.glowBoost.value = 1.24;
      } else {
        eng.skyDome.uniforms.topColor.value.setHex(0xb7d2eb);
        eng.skyDome.uniforms.horizonColor.value.setHex(0xfbf7ef);
        eng.skyDome.uniforms.groundColor.value.setHex(0xd4cfc4);
        eng.skyDome.uniforms.glowBoost.value = 1.08;
      }

      const span = Math.max(hb.totalW, hb.totalD) * 0.85 + 2.4;
      eng.sunLight.shadow.camera.left = -span;
      eng.sunLight.shadow.camera.right = span;
      eng.sunLight.shadow.camera.top = span;
      eng.sunLight.shadow.camera.bottom = -span;
      eng.sunLight.shadow.camera.far = Math.max(44, span * 4.5);
      eng.sunLight.shadow.camera.updateProjectionMatrix();

      eng.hemiLight.color.copy(sol.skyColor);
      eng.hemiLight.groundColor.copy(sol.groundColor);
      eng.hemiLight.intensity = sol.isNight ? 0.24 : isGolden ? 0.48 : 0.56;

      eng.bounceLight.position.set(hb.centerX - sol.sunPosition.x * 0.5, 4.5, hb.centerZ - sol.sunPosition.z * 0.5);
      eng.bounceLight.intensity = sol.isNight ? 0.12 : 0.28;

      const orbDist = Math.max(hb.totalW, hb.totalD) * 0.76 + 2.4;
      const orbPos = sol.sunDirWorld.clone().multiplyScalar(orbDist);
      orbPos.x += hb.centerX;
      orbPos.z += hb.centerZ;
      orbPos.y = Math.max(0.6, orbPos.y);
      eng.sunOrbGroup.visible = showSunOrb && !sol.isNight && cameraMode !== 'inside';
      eng.sunOrbGroup.children[0].position.copy(orbPos);
      eng.sunOrbGroup.children[1].position.copy(orbPos);

      const rayAttr = eng.sunRayLine.geometry.attributes.position as THREE.BufferAttribute;
      rayAttr.setXYZ(0, orbPos.x, orbPos.y, orbPos.z);
      rayAttr.setXYZ(1, hb.centerX, Math.min(1.0, project.ceilingM * 0.35), hb.centerZ);
      rayAttr.needsUpdate = true;

      // Sync window RectAreaLight daylight portals!
      if (eng.builtRoom?.windowPortalLights) {
        const portalIntensity = sol.isNight ? 0.22 : isGolden ? 3.8 : 5.2;
        const portalColor = sol.isNight ? 0x4b6896 : isGolden ? 0xffdfa8 : 0xfffcf6;
        for (const pl of eng.builtRoom.windowPortalLights) {
          pl.intensity = portalIntensity;
          pl.color.setHex(portalColor);
        }
      }
      if (eng.builtRoom?.interiorFillLight) {
        eng.builtRoom.interiorFillLight.intensity = sol.isNight ? 1.7 : sol.elevationDeg < 18 ? 0.95 : 0.62;
      }
      eng.scheduleRender(true);
    }, [project.sun, project.widthM, project.depthM, project.ceilingM, showSunOrb, cameraMode, archKey]);

    useEffect(() => {
      if (!measureMode) {
        measureAnchorRef.current = null;
        measureHoverRef.current = null;
      }
      engineRef.current?.scheduleRender(false);
    }, [selection, showGrid, showDoorArcs, fullRenderQuality, project.showCeiling, measureMode]);

    useEffect(() => {
      applyCameraPreset(cameraMode);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cameraMode]);

    // Showroom TV 360° slow turntable mode (only runs when enabled; 0% GPU when off!)
    useEffect(() => {
      if (!autoRotate || cameraMode !== 'free') return;
      let raf = 0;
      let last = performance.now();
      const spin = (now: number) => {
        const eng = engineRef.current;
        if (!eng || camModeRef.current !== 'free') return;
        const dt = Math.min(0.06, Math.max(0.01, (now - last) / 1000));
        last = now;
        const tgt = eng.controls.target;
        const offset = eng.camera.position.clone().sub(tgt);
        const angle = dt * 0.22; // gentle cinematic showroom speed
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);
        const nx = offset.x * cosA - offset.z * sinA;
        const nz = offset.x * sinA + offset.z * cosA;
        offset.x = nx;
        offset.z = nz;
        eng.camera.position.copy(tgt).add(offset);
        eng.camera.lookAt(tgt);
        eng.controls.update();
        eng.scheduleRender(false);
        raf = requestAnimationFrame(spin);
      };
      raf = requestAnimationFrame(spin);
      return () => cancelAnimationFrame(raf);
    }, [autoRotate, cameraMode]);

    // 6) Synchronize 3D objects
    useEffect(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const loader = new GLTFLoader();

      const activeIds = new Set(project.objects.map((o) => o.id));
      for (const [id, entry] of eng.mountedObjects.entries()) {
        if (!activeIds.has(id)) {
          eng.objectsRoot.remove(entry.root);
          entry.dispose?.();
          eng.mountedObjects.delete(id);
          eng.scheduleRender(true);
        }
      }

      const mountGlb = (obj: ArchPlacedObject, template: THREE.Group, sig: string) => {
        const cur = engineRef.current;
        if (!cur) return;
        const prev = cur.mountedObjects.get(obj.id);
        if (prev) {
          cur.objectsRoot.remove(prev.root);
          prev.dispose?.();
        }

        const root = new THREE.Group();
        root.userData.objectId = obj.id;
        const clone = template.clone(true);

        const rawBox = new THREE.Box3().setFromObject(clone);
        const rawSize = new THREE.Vector3();
        rawBox.getSize(rawSize);
        if (rawSize.x > 0.005 && rawSize.y > 0.005 && rawSize.z > 0.005) {
          const sx = obj.widthM / rawSize.x;
          const sy = obj.heightM / rawSize.y;
          const sz = obj.depthM / rawSize.z;
          if (obj.mountMode === 'rug') {
            // Rugs must always span full W × D and stay thin (never shrink to tiny stamp because heightM=0.01)
            const targetH = Math.max(0.008, Math.min(0.03, obj.heightM));
            clone.scale.set(sx, targetH / rawSize.y, sz);
          } else if (obj.mountMode === 'wall' && obj.depthM <= 0.14) {
            // Thin wall mirrors / frames / wall TVs: fit W × H cleanly without letting tiny 5cm depth shrink everything
            const faceScale = Math.min(sx, sy);
            const depthScale = Math.min(faceScale, Math.max(0.02, obj.depthM) / rawSize.z);
            clone.scale.set(faceScale, faceScale, depthScale);
          } else {
            const ratioSpread = Math.max(sx, sy, sz) / Math.max(0.01, Math.min(sx, sy, sz));
            if (ratioSpread < 1.45) {
              clone.scale.set(sx, sy, sz);
            } else {
              // Uniform scale by dominant dimensions so 3D furniture stays true to room scale
              const sorted = [sx, sy, sz].sort((a, b) => a - b);
              clone.scale.setScalar(sorted[1]);
            }
          }
          clone.updateMatrixWorld(true);
          const scaledBox = new THREE.Box3().setFromObject(clone);
          const center = new THREE.Vector3();
          scaledBox.getCenter(center);
          clone.position.x -= center.x;
          clone.position.y -= scaledBox.min.y;
          clone.position.z -= center.z;
        }

        const maxAniso = Math.min(8, cur.renderer.capabilities.getMaxAnisotropy());
        const isFabric = /kanepe|berjer|koltuk|yatak|salon/i.test(obj.category);
        const tintColor = obj.tintHex ? new THREE.Color(obj.tintHex) : null;
        clone.traverse((node) => {
          const m = node as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = obj.mountMode !== 'rug';
            m.receiveShadow = true;
            m.userData.objectId = obj.id;
            // Clone materials when tinting so cached template materials are never mutated
            if (tintColor) {
              m.material = Array.isArray(m.material)
                ? m.material.map((mt) => (mt ? mt.clone() : mt))
                : m.material
                ? m.material.clone()
                : m.material;
            }
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mt) => {
              if (!mt) return;
              preparePhotorealMaterial(mt, maxAniso, isFabric);
              if (tintColor && 'color' in mt && (mt as THREE.MeshStandardMaterial).color) {
                const std = mt as THREE.MeshStandardMaterial;
                // Blend cleanly toward user's target color so even dark/blue GLB furniture turns bright yellow!
                std.color.copy(tintColor);
                if (std.map) {
                  std.color.lerp(new THREE.Color(0xffffff), 0.12);
                }
                std.needsUpdate = true;
              }
            });
          }
        });
        root.add(clone);

        if (obj.mountMode === 'floor') {
          try {
            const sh = buildContactShadow(clone);
            sh.userData.isContactShadow = true;
            sh.raycast = () => {};
            root.add(sh);
          } catch {
            /* ignore */
          }
        }

        const live = projectRef.current.objects.find((x) => x.id === obj.id) || obj;
        root.position.set(live.x, live.y, live.z);
        root.rotation.y = live.rot;
        cur.objectsRoot.add(root);
        cur.mountedObjects.set(obj.id, { sig, root });
        cur.scheduleRender(true);
      };

      for (const obj of project.objects) {
        const sig = obj.parametricKind
          ? `param:${obj.parametricKind}:${obj.widthM.toFixed(2)}:${obj.depthM.toFixed(2)}:${obj.heightM.toFixed(2)}:${obj.parametricColorHex}:${obj.parametricAccentHex}:${obj.countertopSurface || ''}:${obj.thumbUrl ? obj.thumbUrl.slice(-24) : ''}:${obj.name}`
          : `glb:${obj.glbUrl}:${obj.widthM.toFixed(2)}:${obj.depthM.toFixed(2)}:${obj.heightM.toFixed(2)}:${obj.tintHex || ''}`;

        const existing = eng.mountedObjects.get(obj.id);
        if (existing && existing.sig === sig) {
          existing.root.position.set(obj.x, obj.y, obj.z);
          existing.root.rotation.y = obj.rot;
          eng.scheduleRender(true);
          continue;
        }

        if (obj.parametricKind) {
          if (existing) {
            eng.objectsRoot.remove(existing.root);
            existing.dispose?.();
          }
          const built = buildParametricObject3D(obj, () => engineRef.current?.scheduleRender(false));
          built.group.userData.objectId = obj.id;
          built.group.traverse((n) => {
            n.userData.objectId = obj.id;
          });
          built.group.position.set(obj.x, obj.y, obj.z);
          built.group.rotation.y = obj.rot;
          eng.objectsRoot.add(built.group);
          eng.mountedObjects.set(obj.id, { sig, root: built.group, dispose: built.dispose });
          eng.scheduleRender(true);
          continue;
        }

        if (!obj.glbUrl) continue;
        const cached = eng.gltfCache.get(obj.glbUrl);
        if (cached) {
          mountGlb(obj, cached, sig);
          continue;
        }

        const loadKey = `${obj.id}::${obj.glbUrl}`;
        if (eng.loadingKeys.has(loadKey)) continue;
        eng.loadingKeys.add(loadKey);
        onLoadingChange?.(eng.loadingKeys.size);

        loader.load(
          obj.glbUrl,
          (gltf) => {
            const cur = engineRef.current;
            if (!cur) return;
            cur.loadingKeys.delete(loadKey);
            onLoadingChange?.(cur.loadingKeys.size);

            const wrap = new THREE.Group();
            wrap.add(gltf.scene);
            wrap.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(wrap);
            const center = new THREE.Vector3();
            box.getCenter(center);
            gltf.scene.position.x -= center.x;
            gltf.scene.position.y -= box.min.y;
            gltf.scene.position.z -= center.z;
            wrap.updateMatrixWorld(true);

            cur.gltfCache.set(obj.glbUrl!, wrap);
            mountGlb(obj, wrap, sig);
          },
          undefined,
          () => {
            const cur = engineRef.current;
            if (cur) {
              cur.loadingKeys.delete(loadKey);
              onLoadingChange?.(cur.loadingKeys.size);
            }
            onToast?.(`${obj.name} 3B modeli yüklenemedi`);
          }
        );
      }
    }, [project.objects, onLoadingChange, onToast]);

    const getRay = (clientX: number, clientY: number): THREE.Raycaster | null => {
      const eng = engineRef.current;
      if (!eng) return null;
      const rect = eng.renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, eng.camera);
      return ray;
    };

    const raycastPlaneY = (clientX: number, clientY: number, planeY = 0): THREE.Vector3 | null => {
      const eng = engineRef.current;
      const ray = getRay(clientX, clientY);
      if (!eng || !ray) return null;
      // Guard against near-parallel grazing rays in ALL camera modes (prevents wall/eye-level drag explosions!)
      if (Math.abs(ray.ray.direction.y) < 0.085) return null;
      const hit = new THREE.Vector3();
      const ok = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY), hit);
      if (!ok) return null;
      const toHit = hit.clone().sub(eng.camera.position);
      if (toHit.dot(ray.ray.direction) <= 0.05) return null;
      const p = projectRef.current;
      const maxReach = Math.max(16, Math.max(p.widthM, p.depthM) * 3.5);
      if (toHit.length() > maxReach) return null;
      return hit;
    };

    const raycastWallPlane = (
      clientX: number,
      clientY: number,
      wallAxis: 'x' | 'z',
      planeCoord: number
    ): THREE.Vector3 | null => {
      const eng = engineRef.current;
      const ray = getRay(clientX, clientY);
      if (!eng || !ray) return null;
      // wallAxis === 'x' means object slides along X on a north/south wall (fixed Z = planeCoord)
      // wallAxis === 'z' means object slides along Z on a west/east wall (fixed X = planeCoord)
      const normal = wallAxis === 'x' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
      if (Math.abs(ray.ray.direction.dot(normal)) < 0.09) return null;
      const plane = new THREE.Plane(normal, -planeCoord);
      const hit = new THREE.Vector3();
      if (!ray.ray.intersectPlane(plane, hit)) return null;
      const toHit = hit.clone().sub(eng.camera.position);
      if (toHit.dot(ray.ray.direction) <= 0.05) return null;
      const p = projectRef.current;
      const maxReach = Math.max(18, Math.max(p.widthM, p.depthM) * 4.0);
      if (toHit.length() > maxReach) return null;
      return hit;
    };

    const pickDraggableObjectId = (clientX: number, clientY: number, skipUnselectedRugs = false): string | null => {
      const eng = engineRef.current;
      const ray = getRay(clientX, clientY);
      if (!eng || !ray) return null;

      const hits = ray.intersectObjects(eng.objectsRoot.children, true);
      const selectedId = selectionRef.current?.type === 'object' ? selectionRef.current.id : null;
      let floorOrWallHit: string | null = null;
      let ceilingHit: string | null = null;
      let rugHit: string | null = null;

      for (const h of hits) {
        if (!h.object.visible) continue;
        let cur: THREE.Object3D | null = h.object;
        while (cur) {
          if (typeof cur.userData?.objectId === 'string') {
            const obj = projectRef.current.objects.find((o) => o.id === cur!.userData.objectId);
            if (!obj) break;
            // Always prioritize the currently selected object if under the pointer (easy grab even in tight clusters!)
            if (selectedId && obj.id === selectedId) return obj.id;
            if ((obj.mountMode === 'floor' || obj.mountMode === 'wall') && !floorOrWallHit) {
              floorOrWallHit = obj.id;
            } else if (obj.mountMode === 'ceiling' && !ceilingHit) {
              ceilingHit = obj.id;
            } else if (obj.mountMode === 'rug' && !rugHit && !skipUnselectedRugs) {
              rugHit = obj.id;
            }
            break;
          }
          cur = cur.parent;
        }
      }
      return floorOrWallHit || ceilingHit || rugHit;
    };

    const pickArchitecturalElement = (clientX: number, clientY: number): ArchSelection => {
      const eng = engineRef.current;
      const ray = getRay(clientX, clientY);
      if (!eng || !ray) return null;

      const isVisibleUpTree = (o: THREE.Object3D): boolean => {
        let cur: THREE.Object3D | null = o;
        while (cur) {
          if (!cur.visible) return false;
          cur = cur.parent;
        }
        return true;
      };

      const hits = ray.intersectObjects(eng.roomRoot.children, true);
      for (const h of hits) {
        if (!isVisibleUpTree(h.object)) continue;
        let cur: THREE.Object3D | null = h.object;
        while (cur) {
          if (cur.userData?.pickTarget) return cur.userData.pickTarget as ArchSelection;
          cur = cur.parent;
        }
      }
      return null;
    };

    const pick3DPointForMeasure = (clientX: number, clientY: number): THREE.Vector3 | null => {
      const eng = engineRef.current;
      const ray = getRay(clientX, clientY);
      if (!eng || !ray) return null;
      const hits = ray.intersectObjects([...eng.objectsRoot.children, ...eng.roomRoot.children], true);
      for (const h of hits) {
        let cur: THREE.Object3D | null = h.object;
        let visible = true;
        while (cur) {
          if (!cur.visible) {
            visible = false;
            break;
          }
          cur = cur.parent;
        }
        if (!visible) continue;
        const pt = h.point.clone();
        if (camModeRef.current === 'plan') pt.y = 0.04;
        else pt.y = Math.max(0.03, pt.y);
        return pt;
      }
      const floorHit = raycastPlaneY(clientX, clientY, 0.03);
      return floorHit ? floorHit.clone() : null;
    };

    const onPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
      const eng = engineRef.current;
      if (!eng) return;
      activePointersRef.current.add(e.pointerId);

      // Multi-touch guard for iPad & iPhone: 2+ fingers ALWAYS hand straight to OrbitControls pinch-zoom/pan!
      if (activePointersRef.current.size >= 2) {
        if (dragRef.current) {
          dragRef.current = null;
          hitObstacleRef.current = false;
          snapAlignRef.current = {};
        }
        fpsRef.current.looking = false;
        if (camModeRef.current !== 'inside') {
          eng.controls.enabled = true;
        }
        pointerDownPosRef.current = null;
        return;
      }

      pointerDownPosRef.current = { x: e.clientX, y: e.clientY };

      // Interactive 2D/3D Laser Tape Measure click capture
      if (measureModeRef.current) {
        const pt = pick3DPointForMeasure(e.clientX, e.clientY);
        if (pt) {
          e.stopPropagation();
          if (!measureAnchorRef.current) {
            measureAnchorRef.current = pt;
            measureHoverRef.current = pt.clone();
            onToast?.('Başlangıç noktası işaretlendi — bitiş noktasına tıklayın.');
          } else {
            const distCm = Math.round(measureAnchorRef.current.distanceTo(pt) * 100);
            if (distCm >= 2) {
              const nextSegs = [...measureSegmentsRef.current.slice(-11), { a: measureAnchorRef.current.clone(), b: pt.clone() }];
              measureSegmentsRef.current = nextSegs;
              onMeasureCountChange?.(nextSegs.length);
              onToast?.(`Ölçüm: ${distCm >= 100 ? `${(distCm / 100).toFixed(2)} m (${distCm} cm)` : `${distCm} cm`}`);
            }
            measureAnchorRef.current = null;
            measureHoverRef.current = null;
          }
          eng.scheduleRender(false);
          return;
        }
      }

      const isInside = camModeRef.current === 'inside';
      if (isInside && fpsRef.current.entryAnimRaf) {
        cancelAnimationFrame(fpsRef.current.entryAnimRaf);
        fpsRef.current.entryAnimRaf = 0;
      }

      // In BOTH 3B/2D AND Kapıdan Gez (1st-person) modes: clicking/dragging a furniture piece grabs & moves it (disabled in readOnly presentation mode)!
      const hitObjId = readOnlyRef.current ? null : pickDraggableObjectId(e.clientX, e.clientY, isInside);
      if (hitObjId) {
        const obj = projectRef.current.objects.find((o) => o.id === hitObjId);
        if (obj) {
          const isWallDrag = obj.mountMode === 'wall';
          const wallAxis: 'x' | 'z' =
            obj.attachedWall === 'west' || obj.attachedWall === 'east'
              ? 'z'
              : obj.attachedWall === 'north' || obj.attachedWall === 'south'
              ? 'x'
              : Math.abs(Math.sin(obj.rot)) > 0.7
              ? 'z'
              : 'x';
          const wallAllowFreeY =
            isWallDrag &&
            (obj.y > 0.05 ||
              obj.depthM <= 0.45 ||
              obj.parametricKind === 'wall_clock' ||
              obj.parametricKind === 'wall_art' ||
              obj.parametricKind === 'wall_mirror' ||
              obj.parametricKind === 'bathroom_mirror' ||
              obj.parametricKind === 'wall_tv' ||
              obj.parametricKind === 'wall_shelf' ||
              obj.parametricKind === 'wall_sconce' ||
              obj.parametricKind === 'kitchen_upper_cabinet' ||
              obj.parametricKind === 'range_hood' ||
              obj.parametricKind === 'shower_set' ||
              obj.parametricKind === 'towel_warmer' ||
              obj.parametricKind === 'radiator' ||
              obj.parametricKind === 'ac_unit');
          const wallHit = isWallDrag
            ? raycastWallPlane(e.clientX, e.clientY, wallAxis, wallAxis === 'x' ? obj.z : obj.x)
            : null;
          const pt = isWallDrag ? wallHit : isInside ? null : raycastPlaneY(e.clientX, e.clientY, obj.y);
          // In Kapıdan Gez (1.65m eye height) or grazing floor angles, use smooth screen-space delta; wall items use direct vertical wall-plane raycast!
          const useScreenDelta = isWallDrag ? !wallHit : isInside || !pt;
          const verticalDrag = dragAxisRef.current === 'y' || e.shiftKey;
          e.stopPropagation();
          const wasSelected = selectionRef.current?.type === 'object' && selectionRef.current.id === hitObjId;
          selectionRef.current = { type: 'object', id: hitObjId };
          const attachedChildren = findAttachedChildren(projectRef.current, obj).map((c) => ({
            id: c.id,
            startX: c.x,
            startY: c.y,
            startZ: c.z,
          }));
          dragRef.current = {
            id: hitObjId,
            hx: pt ? pt.x : obj.x,
            hy: pt ? pt.y : obj.y,
            hz: pt ? pt.z : obj.z,
            px: obj.x,
            py: obj.y,
            pz: obj.z,
            liveX: obj.x,
            liveY: obj.y,
            liveZ: obj.z,
            startClientX: e.clientX,
            startClientY: e.clientY,
            lastClientX: e.clientX,
            lastClientY: e.clientY,
            useScreenDelta,
            verticalDrag,
            isWallDrag,
            wallAxis,
            wallAllowFreeY,
            moved: false,
            wasSelected,
            attachedChildren,
          };
          if (!isInside) eng.controls.enabled = false;
          hitObstacleRef.current = false;
          try {
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
          eng.scheduleRender(false);
          return;
        }
      }

      // In First-Person Walkthrough mode on empty space/walls/floor: drag smoothly rotates head (360° look around!)
      if (isInside) {
        fpsRef.current.looking = true;
        fpsRef.current.lastX = e.clientX;
        fpsRef.current.lastY = e.clientY;
        try {
          (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        return;
      }
    };

    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (measureModeRef.current && measureAnchorRef.current) {
        const pt = pick3DPointForMeasure(e.clientX, e.clientY);
        if (pt) {
          measureHoverRef.current = pt;
          engineRef.current?.scheduleRender(false);
        }
        return;
      }

      if (camModeRef.current === 'inside' && fpsRef.current.looking) {
        const dx = e.clientX - fpsRef.current.lastX;
        const dy = e.clientY - fpsRef.current.lastY;
        fpsRef.current.lastX = e.clientX;
        fpsRef.current.lastY = e.clientY;
        fpsRef.current.yaw += dx * 0.0042;
        fpsRef.current.pitch = Math.max(-1.12, Math.min(1.12, fpsRef.current.pitch + dy * 0.0036));
        applyFpsCameraRotation();
        engineRef.current?.scheduleRender(false);
        return;
      }

      const d = dragRef.current;
      const eng = engineRef.current;
      if (!d || !eng) return;

      // Tiny 4px deadzone prevents accidental nudging on simple taps while feeling instant when dragging
      if (!d.moved && Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) < 4) {
        return;
      }

      const p = projectRef.current;
      const obj = p.objects.find((o) => o.id === d.id);
      if (!obj) return;

      const isVertical = d.verticalDrag || e.shiftKey;
      if (isVertical) {
        // Direct 3D Up/Down elevation drag (drag UP = raise, drag DOWN = lower, clamped cleanly on bed/table/floor!)
        const dyPx = e.clientY - d.lastClientY;
        d.lastClientX = e.clientX;
        d.lastClientY = e.clientY;
        const distToObj = Math.max(1.2, Math.hypot(d.liveX - eng.camera.position.x, d.liveZ - eng.camera.position.z));
        const vScale = Math.min(0.012, Math.max(0.004, distToObj * 0.0022));
        const targetY = d.liveY - dyPx * vScale;
        const vRes = resolveVerticalMove3D(
          p,
          { ...obj, x: d.liveX, y: d.liveY, z: d.liveZ },
          targetY,
          eng.mountedObjects
        );
        d.liveY = vRes.y;
        d.moved = true;
        hitObstacleRef.current = vRes.clampedBySupport;
        const mounted = eng.mountedObjects.get(d.id);
        if (mounted) mounted.root.position.set(d.liveX, d.liveY, d.liveZ);
        const dy = d.liveY - d.py;
        for (const ch of d.attachedChildren) {
          const cm = eng.mountedObjects.get(ch.id);
          if (cm) cm.root.position.set(ch.startX + (d.liveX - d.px), Math.max(0, ch.startY + dy), ch.startZ + (d.liveZ - d.pz));
        }
        eng.scheduleRender(false);
        return;
      }

      // Direct 1:1 cursor-locked WALL-PLANE drag for wall clocks, art, mirrors, TVs, upper cabinets, shelves, hoods, sconces & shower sets!
      if (d.isWallDrag) {
        const planeCoord = d.wallAxis === 'x' ? d.pz : d.px;
        const wpt = !d.useScreenDelta ? raycastWallPlane(e.clientX, e.clientY, d.wallAxis, planeCoord) : null;
        let nextX = d.px;
        let nextY = d.py;
        let nextZ = d.pz;

        if (wpt) {
          if (d.wallAxis === 'x') nextX = d.px + (wpt.x - d.hx);
          else nextZ = d.pz + (wpt.z - d.hz);
          if (d.wallAllowFreeY) nextY = d.py + (wpt.y - d.hy);
        } else {
          // Edge-on fallback: smooth camera-right horizontal slide along wall + vertical up/down
          const dxPx = e.clientX - d.lastClientX;
          const dyPx = e.clientY - d.lastClientY;
          const dir = new THREE.Vector3();
          eng.camera.getWorldDirection(dir);
          dir.y = 0;
          if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
          else dir.normalize();
          const camRight = new THREE.Vector3(-dir.z, 0, dir.x);
          const distToObj = Math.max(1.2, Math.hypot(d.liveX - eng.camera.position.x, d.liveZ - eng.camera.position.z));
          const scale = Math.min(0.014, Math.max(0.004, distToObj * 0.0026));
          if (d.wallAxis === 'x') {
            const sign = camRight.x >= 0 ? 1 : -1;
            nextX = d.liveX + dxPx * scale * sign;
          } else {
            const sign = camRight.z >= 0 ? 1 : -1;
            nextZ = d.liveZ + dxPx * scale * sign;
          }
          nextY = d.wallAllowFreeY ? d.liveY - dyPx * scale : d.liveY;
        }
        d.lastClientX = e.clientX;
        d.lastClientY = e.clientY;

        // Clamp cleanly inside room/house perimeter along the wall & floor-to-ceiling vertically
        const clamped = clampPositionToProjectWalls(
          p,
          nextX,
          nextZ,
          obj.rot,
          Math.max(0.06, obj.widthM * 0.5),
          Math.max(0.03, obj.depthM * 0.5)
        );
        if (d.wallAxis === 'x') {
          d.liveX = clamped.x;
          d.liveZ = d.pz;
        } else {
          d.liveX = d.px;
          d.liveZ = clamped.z;
        }
        const maxY = Math.max(0, p.ceilingM - Math.max(0.04, obj.heightM) - 0.02);
        d.liveY = d.wallAllowFreeY ? Math.max(0, Math.min(maxY, Number(nextY.toFixed(3)))) : d.py;
        d.moved = true;
        hitObstacleRef.current = false;

        const mounted = eng.mountedObjects.get(d.id);
        if (mounted) mounted.root.position.set(d.liveX, d.liveY, d.liveZ);
        const dx = d.liveX - d.px;
        const dy = d.liveY - d.py;
        const dz = d.liveZ - d.pz;
        for (const ch of d.attachedChildren) {
          const cm = eng.mountedObjects.get(ch.id);
          if (cm) cm.root.position.set(ch.startX + dx, Math.max(0, ch.startY + dy), ch.startZ + dz);
        }
        eng.scheduleRender(false);
        return;
      }

      let targetX = d.liveX;
      let targetZ = d.liveZ;

      const pt = !d.useScreenDelta ? raycastPlaneY(e.clientX, e.clientY, d.py) : null;
      if (pt) {
        targetX = d.px + (pt.x - d.hx);
        targetZ = d.pz + (pt.z - d.hz);
      } else {
        // Smooth camera-relative screen drag fallback (push UP = forward/ileri, pull DOWN = back/geri, LEFT/RIGHT = sideways!)
        const dxPx = e.clientX - d.lastClientX;
        const dyPx = e.clientY - d.lastClientY;
        const dir = new THREE.Vector3();
        eng.camera.getWorldDirection(dir);
        dir.y = 0;
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1);
        else dir.normalize();
        const right = new THREE.Vector3(-dir.z, 0, dir.x);
        const distToObj = Math.max(1.2, Math.hypot(d.liveX - eng.camera.position.x, d.liveZ - eng.camera.position.z));
        const scale = Math.min(0.015, Math.max(0.004, distToObj * 0.0028));
        const forwardDelta = -dyPx * scale;
        const rightDelta = dxPx * scale;
        targetX = d.liveX + dir.x * forwardDelta + right.x * rightDelta;
        targetZ = d.liveZ + dir.z * forwardDelta + right.z * rightDelta;
      }
      d.lastClientX = e.clientX;
      d.lastClientY = e.clientY;

      // Magnetic Smart Alignment Snap (±6 cm to room center or neighboring furniture centers, skip if Alt is held)
      snapAlignRef.current = {};
      if (!e.altKey) {
        const SNAP_M = 0.06;
        const rects = getAllRoomRects(p);
        let rm = rects[0];
        for (const r of rects) {
          if (targetX >= r.minX - 0.1 && targetX <= r.maxX + 0.1 && targetZ >= r.minZ - 0.1 && targetZ <= r.maxZ + 0.1) {
            rm = r;
            break;
          }
        }
        let bestSnapX: number | undefined;
        let bestDx = SNAP_M;
        let bestSnapZ: number | undefined;
        let bestDz = SNAP_M;
        if (Math.abs(targetX - rm.cx) < bestDx) {
          bestDx = Math.abs(targetX - rm.cx);
          bestSnapX = rm.cx;
        }
        if (Math.abs(targetZ - rm.cz) < bestDz) {
          bestDz = Math.abs(targetZ - rm.cz);
          bestSnapZ = rm.cz;
        }
        for (const other of p.objects) {
          if (other.id === obj.id || other.lockedParentId === obj.id || obj.lockedParentId === other.id) continue;
          if (other.x < rm.minX - 0.1 || other.x > rm.maxX + 0.1 || other.z < rm.minZ - 0.1 || other.z > rm.maxZ + 0.1) continue;
          const dxA = Math.abs(targetX - other.x);
          const dzA = Math.abs(targetZ - other.z);
          if (dxA < bestDx) {
            bestDx = dxA;
            bestSnapX = other.x;
          }
          if (dzA < bestDz) {
            bestDz = dzA;
            bestSnapZ = other.z;
          }
        }
        if (bestSnapX !== undefined) {
          targetX = bestSnapX;
          snapAlignRef.current.x = bestSnapX;
        }
        if (bestSnapZ !== undefined) {
          targetZ = bestSnapZ;
          snapAlignRef.current.z = bestSnapZ;
        }
      }

      // Full 3D surface-aware placement: pillows/lamps/decor automatically climb ON TOP of beds/tables/nightstands,
      // solid furniture slides cleanly along bed/table boundaries (NEVER clips underneath!), and floor drop is automatic!
      const hRes = resolveHorizontalMove3D(
        p,
        obj,
        d.liveX,
        d.liveY,
        d.liveZ,
        targetX,
        targetZ,
        eng.mountedObjects
      );
      d.liveX = hRes.x;
      d.liveY = hRes.y;
      d.liveZ = hRes.z;
      d.moved = true;
      hitObstacleRef.current = hRes.hitObstacle;

      const mounted = eng.mountedObjects.get(d.id);
      if (mounted) mounted.root.position.set(hRes.x, hRes.y, hRes.z);
      const dx = hRes.x - d.px;
      const dy = hRes.y - d.py;
      const dz = hRes.z - d.pz;
      for (const ch of d.attachedChildren) {
        const cm = eng.mountedObjects.get(ch.id);
        if (cm) cm.root.position.set(ch.startX + dx, Math.max(0, ch.startY + dy), ch.startZ + dz);
      }
      // 60 FPS butter-smooth drag: skip heavy shadow-map rebuild until pointerUp!
      eng.scheduleRender(false);
    };

    const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      activePointersRef.current.delete(e.pointerId);
      if (camModeRef.current === 'inside' && fpsRef.current.looking) {
        fpsRef.current.looking = false;
        try {
          (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        const down = pointerDownPosRef.current;
        pointerDownPosRef.current = null;
        // Clicking (not dragging) on a wall/floor/window/door/rug in Kapıdan Gez opens its Right Inspector too!
        if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
          const rugHit = pickDraggableObjectId(e.clientX, e.clientY, false);
          if (rugHit) {
            onSelect({ type: 'object', id: rugHit });
          } else {
            const picked = pickArchitecturalElement(e.clientX, e.clientY);
            onSelect(picked);
          }
        }
        return;
      }

      const d = dragRef.current;
      if (d) {
        dragRef.current = null;
        hitObstacleRef.current = false;
        snapAlignRef.current = {};
        if (engineRef.current) {
          if (camModeRef.current !== 'inside') {
            engineRef.current.controls.enabled = true;
          }
          // Refresh shadows cleanly once on drop!
          engineRef.current.scheduleRender(true);
        }
        try {
          (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
        if (d.moved) {
          const dx = d.liveX - d.px;
          const dy = d.liveY - d.py;
          const dz = d.liveZ - d.pz;
          const updates: Array<{ id: string; x: number; z: number; y?: number }> = [
            { id: d.id, x: Number(d.liveX.toFixed(3)), z: Number(d.liveZ.toFixed(3)), y: Number(d.liveY.toFixed(3)) },
          ];
          for (const ch of d.attachedChildren) {
            updates.push({
              id: ch.id,
              x: Number((ch.startX + dx).toFixed(3)),
              z: Number((ch.startZ + dz).toFixed(3)),
              y: Number(Math.max(0, ch.startY + dy).toFixed(3)),
            });
          }
          commitObjectMoves(updates);
        }
        // Commit React selection cleanly AFTER drag completes (prevents mid-drag canvas resize jumps on phone & desktop!)
        onSelect({ type: 'object', id: d.id });
        pointerDownPosRef.current = null;
        return;
      }

      const down = pointerDownPosRef.current;
      pointerDownPosRef.current = null;
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
        const picked = pickArchitecturalElement(e.clientX, e.clientY);
        onSelect(picked);
      }
    };

    const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
      if (camModeRef.current === 'inside') {
        // Scroll mouse wheel forward/back to walk smoothly through the room!
        const step = e.deltaY < 0 ? 0.35 : -0.35;
        moveFpsBy(step, 0);
      }
    };

    return (
      <div
        ref={hostRef}
        className={`w-full h-full touch-none select-none ${
          measureMode ? 'cursor-crosshair' : 'cursor-grab active:cursor-grabbing'
        }`}
        onPointerDownCapture={onPointerDownCapture}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
      />
    );
  }
);
ArchViewport3D.displayName = 'ArchViewport3D';
