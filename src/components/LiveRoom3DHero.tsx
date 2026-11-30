import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Eye,
  Film,
  Layers,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { PRODUCTS, type Product } from '../lib/products';
import { createFloorTexture, createWallTexture, createWovenRugTexture } from '../architect/textures';
import { buildContactShadow } from '../lib/contactShadow';
import { preparePhotorealMaterial } from '../lib/roomRendering';
import {
  playBuildSequenceSound,
  playModeSwitchSound,
  playPinClickSound,
  playVrayRenderSound,
} from '../lib/architecturalSound';

type LightingMood = 'day' | 'evening';
type FloorFinish = 'oak' | 'walnut' | 'travertine';
type CameraView = 'diorama' | 'inside' | 'plan' | 'film';
type LoopVisualStage = 'live3d' | 'scanning' | 'vray' | 'returning';

interface ShowcasePieceSpec {
  productId: string;
  label: string;
  x: number;
  z: number;
  rotY: number;
  dropDelaySec: number;
}

/**
 * 4 REAL catalog .GLB models placed inside our 5.6m × 4.6m architectural living room.
 * Clicking ANY piece in 3D opens THAT EXACT product (100% identical GLB/USDZ) in 1:1 Live AR.
 */
const SHOWCASE_PIECES: ShowcasePieceSpec[] = [
  {
    productId: 'ikea-morabo-chaise',
    label: 'L-Kanepe',
    x: -0.55,
    z: -1.32,
    rotY: 0,
    dropDelaySec: 0.9,
  },
  {
    productId: 'ikea-stockholm-coffee',
    label: 'Orta Sehpa',
    x: -0.25,
    z: 0.52,
    rotY: 0,
    dropDelaySec: 1.22,
  },
  {
    productId: 'hasagac-lilac-sandalye',
    label: 'Sandalye',
    x: 1.5,
    z: 0.84,
    rotY: -Math.PI * 0.72,
    dropDelaySec: 1.5,
  },
  {
    productId: 'ikea-strandmon-chair',
    label: 'Berjer',
    x: 1.72,
    z: -0.8,
    rotY: -Math.PI * 0.36,
    dropDelaySec: 1.76,
  },
];

const FLOOR_SPECS: Record<
  FloorFinish,
  { label: string; kind: 'herringbone_oak' | 'plank_walnut' | 'travertine'; hex: string; swatch: string; roughness: number }
> = {
  oak: {
    label: 'Meşe',
    kind: 'herringbone_oak',
    hex: '#b99367',
    swatch: '#b99367',
    roughness: 0.58,
  },
  walnut: {
    label: 'Ceviz',
    kind: 'plank_walnut',
    hex: '#6d4d36',
    swatch: '#6d4d36',
    roughness: 0.52,
  },
  travertine: {
    label: 'Traverten',
    kind: 'travertine',
    hex: '#dcd3c4',
    swatch: '#dcd3c4',
    roughness: 0.36,
  },
};

const CAMERA_PRESETS: Record<
  Exclude<CameraView, 'film'>,
  { pos: [number, number, number]; target: [number, number, number]; autoRotate: boolean }
> = {
  diorama: {
    pos: [4.85, 3.65, 5.55],
    target: [-0.05, 0.82, -0.25],
    autoRotate: true,
  },
  inside: {
    pos: [1.95, 1.42, 2.38],
    target: [-0.45, 0.78, -0.95],
    autoRotate: false,
  },
  plan: {
    pos: [0.0, 6.9, 0.55],
    target: [0.0, 0.0, -0.15],
    autoRotate: false,
  },
};

const ROOM_W = 5.6;
const ROOM_D = 4.6;
const WALL_H = 2.95;

// Continuous 3B -> V-Ray -> 3B loop cadence (seconds)
const LOOP_LIVE3D_HOLD_SEC = 4.4;
const LOOP_SCAN_DUR_SEC = 1.35;
const LOOP_VRAY_HOLD_SEC = 4.8;
const LOOP_RETURN_DUR_SEC = 0.95;
const LOOP_TOTAL_SEC =
  LOOP_LIVE3D_HOLD_SEC + LOOP_SCAN_DUR_SEC + LOOP_VRAY_HOLD_SEC + LOOP_RETURN_DUR_SEC;

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const c1 = 1.15;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
}

interface LiveRoom3DHeroProps {
  onStartLiveAR: (productId: string) => void;
  onStartPlanner: (productId: string) => void;
  onOpenBuilder: () => void;
}

export function LiveRoom3DHero({
  onStartLiveAR,
  onStartPlanner,
  onOpenBuilder,
}: LiveRoom3DHeroProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const vrayMaskRef = useRef<HTMLDivElement | null>(null);
  const vrayImgRef = useRef<HTMLImageElement | null>(null);
  const vrayBeamRef = useRef<HTMLDivElement | null>(null);

  const [mood, setMood] = useState<LightingMood>('day');
  const [floorFinish, setFloorFinish] = useState<FloorFinish>('oak');
  const [cameraView, setCameraView] = useState<CameraView>('diorama');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoLoop, setAutoLoop] = useState(true);
  const [loopStage, setLoopStage] = useState<LoopVisualStage>('live3d');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [hoveredProductId, setHoveredProductId] = useState<string | null>(null);
  const [loadedModelsCount, setLoadedModelsCount] = useState(0);
  const [assemblyDone, setAssemblyDone] = useState(false);

  const selectedProduct: Product | null = selectedProductId
    ? PRODUCTS.find((p) => p.id === selectedProductId) || null
    : null;

  // Refs synced into the Three.js animation loop without recreating WebGL context
  const stateRef = useRef({
    mood: 'day' as LightingMood,
    floorFinish: 'oak' as FloorFinish,
    cameraView: 'diorama' as CameraView,
    soundEnabled: true,
    autoLoop: true,
    loopOriginMs: 0,
    lastStage: 'live3d' as LoopVisualStage,
    selectedProductId: null as string | null,
    hoveredProductId: null as string | null,
    assemblyStartMs: 0,
    userInteracted: false,
    camGoalPos: new THREE.Vector3(...CAMERA_PRESETS.diorama.pos),
    camGoalTarget: new THREE.Vector3(...CAMERA_PRESETS.diorama.target),
    camTransitioning: false,
  });

  const floorMeshMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sceneHandlesRef = useRef<{
    scene: THREE.Scene;
    hemi: THREE.HemisphereLight;
    sun: THREE.DirectionalLight;
    coveLight: THREE.PointLight;
    lampLight: THREE.PointLight;
    coveStripMat: THREE.MeshStandardMaterial;
    lampShadeMat: THREE.MeshStandardMaterial;
    windowGlowMat: THREE.MeshBasicMaterial;
    renderer: THREE.WebGLRenderer;
  } | null>(null);

  // Sync floor material immediately in WebGL
  useEffect(() => {
    stateRef.current.floorFinish = floorFinish;
    const mat = floorMeshMatRef.current;
    if (!mat) return;
    const spec = FLOOR_SPECS[floorFinish];
    const tex = createFloorTexture(spec.kind, spec.hex, ROOM_W, ROOM_D);
    mat.map = tex;
    mat.roughness = spec.roughness;
    mat.needsUpdate = true;
  }, [floorFinish]);

  // Sync lighting mood, sound & auto-loop cleanly
  useEffect(() => {
    stateRef.current.mood = mood;
  }, [mood]);

  useEffect(() => {
    stateRef.current.soundEnabled = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    stateRef.current.autoLoop = autoLoop;
  }, [autoLoop]);

  // Sync camera preset smoothly
  useEffect(() => {
    stateRef.current.cameraView = cameraView;
    if (cameraView === 'film') return;
    const preset = CAMERA_PRESETS[cameraView];
    stateRef.current.camGoalPos.set(...preset.pos);
    stateRef.current.camGoalTarget.set(...preset.target);
    stateRef.current.camTransitioning = true;
    stateRef.current.userInteracted = false;
    if (controlsRef.current) {
      controlsRef.current.autoRotate = false;
    }
  }, [cameraView]);

  useEffect(() => {
    stateRef.current.selectedProductId = selectedProductId;
  }, [selectedProductId]);

  useEffect(() => {
    stateRef.current.hoveredProductId = hoveredProductId;
  }, [hoveredProductId]);

  const pauseLoopForInteraction = useCallback(() => {
    stateRef.current.autoLoop = false;
    stateRef.current.lastStage = 'live3d';
    setAutoLoop(false);
    setLoopStage('live3d');
  }, []);

  const triggerInstantVrayLoop = useCallback(() => {
    setCameraView('diorama');
    setMood('day');
    setFloorFinish('oak');
    setSelectedProductId(null);
    stateRef.current.mood = 'day';
    stateRef.current.floorFinish = 'oak';
    stateRef.current.cameraView = 'diorama';
    stateRef.current.selectedProductId = null;
    stateRef.current.userInteracted = false;
    stateRef.current.camGoalPos.set(...CAMERA_PRESETS.diorama.pos);
    stateRef.current.camGoalTarget.set(...CAMERA_PRESETS.diorama.target);
    stateRef.current.camTransitioning = true;
    stateRef.current.autoLoop = true;
    // Jump directly to the start of the V-Ray scan beam!
    stateRef.current.loopOriginMs = performance.now() - LOOP_LIVE3D_HOLD_SEC * 1000;
    setAutoLoop(true);
    playVrayRenderSound(soundEnabled);
  }, [soundEnabled]);

  const replayAssembly = useCallback(
    (withSound: boolean) => {
      if (cameraView !== 'diorama') setCameraView('diorama');
      setMood('day');
      setFloorFinish('oak');
      const now = performance.now();
      stateRef.current.assemblyStartMs = now;
      stateRef.current.loopOriginMs = now;
      stateRef.current.autoLoop = true;
      stateRef.current.lastStage = 'live3d';
      stateRef.current.camGoalPos.set(...CAMERA_PRESETS.diorama.pos);
      stateRef.current.camGoalTarget.set(...CAMERA_PRESETS.diorama.target);
      stateRef.current.camTransitioning = true;
      stateRef.current.userInteracted = false;
      setSelectedProductId(null);
      setAutoLoop(true);
      setLoopStage('live3d');
      setAssemblyDone(false);
      if (withSound) {
        playBuildSequenceSound(soundEnabled);
      }
    },
    [cameraView, soundEnabled]
  );

  // Initialize Three.js architectural showcase once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const bgDay = new THREE.Color('#151513');
    const bgEvening = new THREE.Color('#090b10');
    scene.background = bgDay.clone();
    scene.fog = new THREE.Fog('#151513', 14, 28);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(width < 640 ? 46 : 38, width / height, 0.1, 60);
    camera.position.set(...CAMERA_PRESETS.diorama.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Studio PMREM reflections for physically believable wood, metal, and fabric
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.autoRotate = false;
    controls.minDistance = 2.6;
    controls.maxDistance = 10.5;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.target.set(...CAMERA_PRESETS.diorama.target);
    controls.update();
    controlsRef.current = controls;

    const onControlStart = () => {
      stateRef.current.userInteracted = true;
      stateRef.current.camTransitioning = false;
      controls.autoRotate = false;
      if (stateRef.current.autoLoop) {
        stateRef.current.autoLoop = false;
        stateRef.current.lastStage = 'live3d';
        setAutoLoop(false);
        setLoopStage('live3d');
      }
    };
    controls.addEventListener('start', onControlStart);

    // Lighting rig (Daylight & Evening architectural mood)
    const hemi = new THREE.HemisphereLight('#fff8ee', '#302b25', 0.92);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff2db', 2.45);
    sun.position.set(-6.5, 6.8, 3.8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 22;
    sun.shadow.camera.left = -4.5;
    sun.shadow.camera.right = 4.5;
    sun.shadow.camera.top = 4.5;
    sun.shadow.camera.bottom = -4.5;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);

    const fill = new THREE.DirectionalLight('#d8e6f8', 0.52);
    fill.position.set(5.5, 4.2, -3.5);
    scene.add(fill);

    const coveLight = new THREE.PointLight('#ffca84', 1.4, 7.5, 1.7);
    coveLight.position.set(0.2, WALL_H - 0.18, -ROOM_D / 2 + 0.35);
    scene.add(coveLight);

    const lampLight = new THREE.PointLight('#ffb766', 0.9, 5.2, 1.8);
    lampLight.position.set(-2.05, 1.55, -1.55);
    scene.add(lampLight);

    // Subtle dark architectural studio floor plane beneath the floating diorama
    const studioGround = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 40),
      new THREE.MeshStandardMaterial({ color: '#111110', roughness: 0.95, metalness: 0.05 })
    );
    studioGround.rotation.x = -Math.PI / 2;
    studioGround.position.y = -0.22;
    studioGround.receiveShadow = true;
    scene.add(studioGround);

    // ===== ARCHITECTURAL ROOM GROUP =====
    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    // 1. Structural architectural plinth & floor
    const slabGroup = new THREE.Group();
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_W + 0.34, 0.2, ROOM_D + 0.34),
      new THREE.MeshStandardMaterial({ color: '#24221f', roughness: 0.85, metalness: 0.08 })
    );
    plinth.position.y = -0.105;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    slabGroup.add(plinth);

    const initialFloorSpec = FLOOR_SPECS.oak;
    const floorTex = createFloorTexture(initialFloorSpec.kind, initialFloorSpec.hex, ROOM_W, ROOM_D);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: initialFloorSpec.roughness,
      metalness: 0.05,
    });
    floorMeshMatRef.current = floorMat;

    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    slabGroup.add(floorMesh);
    roomGroup.add(slabGroup);

    // 2. Walls + 3D Walnut Acoustic Slats + Recessed Stone Band + Panoramic Window (animated rise!)
    const wallsGroup = new THREE.Group();
    roomGroup.add(wallsGroup);

    const plasterTex = createWallTexture('smooth', '#e8e2d6', ROOM_W, WALL_H);
    const stoneTex = createWallTexture('stone', '#2e2e2c', 1.2, WALL_H);
    const wallMat = new THREE.MeshStandardMaterial({
      map: plasterTex,
      roughness: 0.88,
      metalness: 0.02,
    });
    const wallSideMat = new THREE.MeshStandardMaterial({
      color: '#201f1d',
      roughness: 0.85,
      metalness: 0.05,
    });

    // North solid architectural wall (thick 16cm cutaway wall with dark top cap!)
    const wallThick = 0.16;
    const northWall = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_W + wallThick, WALL_H, wallThick),
      [wallSideMat, wallSideMat, wallSideMat, wallSideMat, wallMat, wallSideMat]
    );
    northWall.position.set(-wallThick / 2, WALL_H / 2, -ROOM_D / 2 - wallThick / 2);
    northWall.castShadow = true;
    northWall.receiveShadow = true;
    wallsGroup.add(northWall);

    // Baseboard trim on north wall
    const trimMat = new THREE.MeshStandardMaterial({ color: '#d8d2c6', roughness: 0.72 });
    const northTrim = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.1, 0.022), trimMat);
    northTrim.position.set(0, 0.05, -ROOM_D / 2 + 0.011);
    wallsGroup.add(northTrim);

    // Dark natural stone accent center panel on north wall
    const stonePanel = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, WALL_H - 0.16, 0.045),
      new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.82, metalness: 0.06 })
    );
    stonePanel.position.set(-0.55, WALL_H / 2 - 0.04, -ROOM_D / 2 + 0.024);
    stonePanel.castShadow = true;
    stonePanel.receiveShadow = true;
    wallsGroup.add(stonePanel);

    // 3D Physical Vertical Walnut Acoustic Slats flanking the stone panel (28 real wooden slats!)
    const slatMat = new THREE.MeshStandardMaterial({
      color: '#7a573b',
      roughness: 0.56,
      metalness: 0.04,
    });
    const slatFeltMat = new THREE.MeshStandardMaterial({ color: '#1b1917', roughness: 0.95 });

    const rightFelt = new THREE.Mesh(new THREE.BoxGeometry(2.35, WALL_H - 0.16, 0.018), slatFeltMat);
    rightFelt.position.set(1.24, WALL_H / 2 - 0.04, -ROOM_D / 2 + 0.01);
    wallsGroup.add(rightFelt);

    const slatGeo = new THREE.BoxGeometry(0.036, WALL_H - 0.18, 0.036);
    for (let i = 0; i < 28; i++) {
      const slat = new THREE.Mesh(slatGeo, slatMat);
      slat.position.set(0.14 + i * 0.082, WALL_H / 2 - 0.04, -ROOM_D / 2 + 0.032);
      slat.castShadow = true;
      slat.receiveShadow = true;
      wallsGroup.add(slat);
    }

    // Recessed architectural ceiling soffit & warm glowing cove LED strip along north wall
    const soffit = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_W + wallThick, 0.14, 0.36),
      wallSideMat
    );
    soffit.position.set(-wallThick / 2, WALL_H - 0.05, -ROOM_D / 2 + 0.1);
    soffit.castShadow = true;
    wallsGroup.add(soffit);

    const coveStripMat = new THREE.MeshStandardMaterial({
      color: '#fff1d6',
      emissive: '#ffbe6b',
      emissiveIntensity: 1.4,
      roughness: 0.25,
    });
    const coveStrip = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 0.3, 0.024, 0.035), coveStripMat);
    coveStrip.position.set(0, WALL_H - 0.125, -ROOM_D / 2 + 0.08);
    wallsGroup.add(coveStrip);

    // West Panoramic Window Wall (x = -ROOM_W/2): Pillars + black aluminum mullions + subtle sunlit glass
    const mullionMat = new THREE.MeshStandardMaterial({
      color: '#171716',
      roughness: 0.35,
      metalness: 0.72,
    });
    const windowGlowMat = new THREE.MeshBasicMaterial({
      color: '#fff5e4',
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
    });

    // West wall front & back solid piers
    const backPier = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, WALL_H, 0.72),
      [wallMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat]
    );
    backPier.position.set(-ROOM_W / 2 - wallThick / 2, WALL_H / 2, -ROOM_D / 2 + 0.36);
    backPier.castShadow = true;
    backPier.receiveShadow = true;
    wallsGroup.add(backPier);

    const frontPier = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, WALL_H, 0.58),
      [wallMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat]
    );
    frontPier.position.set(-ROOM_W / 2 - wallThick / 2, WALL_H / 2, ROOM_D / 2 - 0.29);
    frontPier.castShadow = true;
    frontPier.receiveShadow = true;
    wallsGroup.add(frontPier);

    // Top lintel & bottom sill across window opening
    const winSpan = ROOM_D - 1.3;
    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, 0.26, winSpan),
      [wallMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat]
    );
    lintel.position.set(-ROOM_W / 2 - wallThick / 2, WALL_H - 0.13, 0.07);
    lintel.castShadow = true;
    wallsGroup.add(lintel);

    const sill = new THREE.Mesh(new THREE.BoxGeometry(wallThick + 0.02, 0.12, winSpan), mullionMat);
    sill.position.set(-ROOM_W / 2 - wallThick / 2, 0.06, 0.07);
    wallsGroup.add(sill);

    // Black vertical & horizontal aluminum mullions
    [-0.95, 0.07, 1.09].forEach((zPos) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.065, WALL_H - 0.32, 0.055), mullionMat);
      m.position.set(-ROOM_W / 2 - 0.04, (WALL_H - 0.2) / 2 + 0.06, zPos);
      m.castShadow = true;
      wallsGroup.add(m);
    });
    const transom = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, winSpan), mullionMat);
    transom.position.set(-ROOM_W / 2 - 0.04, 2.08, 0.07);
    transom.castShadow = true;
    wallsGroup.add(transom);

    const glassPane = new THREE.Mesh(new THREE.PlaneGeometry(winSpan, WALL_H - 0.38), windowGlowMat);
    glassPane.rotation.y = Math.PI / 2;
    glassPane.position.set(-ROOM_W / 2 - 0.04, (WALL_H - 0.24) / 2 + 0.06, 0.07);
    wallsGroup.add(glassPane);

    // Minimalist architectural brass floor lamp (adds warm living glow in evening mode)
    const lampGroup = new THREE.Group();
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#b89460',
      roughness: 0.28,
      metalness: 0.85,
    });
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 0.025, 28), brassMat);
    lampBase.position.y = 0.0125;
    lampBase.castShadow = true;
    lampGroup.add(lampBase);

    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.56, 16), brassMat);
    lampPole.position.y = 0.79;
    lampPole.castShadow = true;
    lampGroup.add(lampPole);

    const lampShadeMat = new THREE.MeshStandardMaterial({
      color: '#efe6d6',
      emissive: '#ffbf73',
      emissiveIntensity: 0.45,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
    const lampShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.23, 0.34, 28, 1, true),
      lampShadeMat
    );
    lampShade.position.y = 1.55;
    lampShade.castShadow = true;
    lampGroup.add(lampShade);
    lampGroup.position.set(-2.32, 0, -1.78);
    roomGroup.add(lampGroup);

    // 3. Woven wool rug under the seating group
    const rugTex = createWovenRugTexture('#dfd7ca', '#c5baa7');
    const rugMesh = new THREE.Mesh(
      new THREE.BoxGeometry(3.85, 0.016, 2.95),
      new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.94, metalness: 0.0 })
    );
    rugMesh.position.set(0.05, 0.008, -0.2);
    rugMesh.receiveShadow = true;
    roomGroup.add(rugMesh);

    // 4. Selection halo ring on floor (subtle brass architectural indicator for selected real GLB)
    const ringGeo = new THREE.RingGeometry(0.75, 0.82, 48);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#d14933',
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
    });
    const selectionRing = new THREE.Mesh(ringGeo, ringMat);
    selectionRing.visible = false;
    selectionRing.position.y = 0.022;
    roomGroup.add(selectionRing);

    // ===== LOAD 4 REAL .GLB CATALOG FURNITURE MODELS =====
    const itemsRoot = new THREE.Group();
    roomGroup.add(itemsRoot);

    interface MountedPiece {
      spec: ShowcasePieceSpec;
      product: Product;
      root: THREE.Group;
      radius: number;
      loadedAtMs: number;
    }
    const mountedPieces: MountedPiece[] = [];
    const loader = new GLTFLoader();
    let cancelled = false;
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    SHOWCASE_PIECES.forEach((spec) => {
      const product = PRODUCTS.find((p) => p.id === spec.productId);
      if (!product) return;

      loader.load(
        product.glbUrl,
        (gltf) => {
          if (cancelled) return;
          const wrap = new THREE.Group();
          wrap.add(gltf.scene);
          wrap.updateMatrixWorld(true);

          const box = new THREE.Box3().setFromObject(wrap);
          const center = new THREE.Vector3();
          const size = new THREE.Vector3();
          box.getCenter(center);
          box.getSize(size);
          gltf.scene.position.x -= center.x;
          gltf.scene.position.y -= box.min.y;
          gltf.scene.position.z -= center.z;
          wrap.updateMatrixWorld(true);

          const isFabric =
            product.category === 'Kanepe' ||
            product.category === 'Berjer' ||
            product.category === 'Yatak';

          wrap.traverse((obj) => {
            const m = obj as THREE.Mesh;
            if (m.isMesh) {
              m.castShadow = true;
              m.receiveShadow = true;
              m.userData.productId = product.id;
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              mats.forEach((mat) => {
                if (mat) preparePhotorealMaterial(mat, maxAniso, isFabric);
              });
            }
          });

          const pieceRoot = new THREE.Group();
          pieceRoot.userData.productId = product.id;
          pieceRoot.add(wrap);

          try {
            const shadow = buildContactShadow(wrap);
            shadow.userData.productId = product.id;
            pieceRoot.add(shadow);
          } catch {
            // ignore contact shadow fallback
          }

          pieceRoot.position.set(spec.x, 1.4, spec.z);
          pieceRoot.rotation.y = spec.rotY;
          pieceRoot.scale.setScalar(0.01);
          itemsRoot.add(pieceRoot);

          const radius = Math.max(0.55, Math.hypot(size.x, size.z) * 0.52);
          mountedPieces.push({
            spec,
            product,
            root: pieceRoot,
            radius,
            loadedAtMs: performance.now(),
          });
          setLoadedModelsCount((c) => c + 1);
        },
        undefined,
        () => {
          // Graceful fallback if a model fails to load
        }
      );
    });

    sceneHandlesRef.current = {
      scene,
      hemi,
      sun,
      coveLight,
      lampLight,
      coveStripMat,
      lampShadeMat,
      windowGlowMat,
      renderer,
    };

    // Raycasting for clicking / hovering REAL 3D furniture pieces
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const pickProductAt = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(itemsRoot.children, true);
      for (const hit of hits) {
        let cur: THREE.Object3D | null = hit.object;
        while (cur) {
          if (typeof cur.userData?.productId === 'string') {
            return cur.userData.productId;
          }
          cur = cur.parent;
        }
      }
      return null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (ev.pointerType === 'touch') return;
      const hitId = pickProductAt(ev.clientX, ev.clientY);
      renderer.domElement.style.cursor = hitId ? 'pointer' : 'grab';
      if (hitId !== stateRef.current.hoveredProductId) {
        setHoveredProductId(hitId);
      }
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist > 8) return; // was an orbit drag, not a click
      const hitId = pickProductAt(ev.clientX, ev.clientY);
      if (hitId) {
        playPinClickSound(stateRef.current.soundEnabled);
        setSelectedProductId((prev) => (prev === hitId ? null : hitId));
      } else {
        setSelectedProductId(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // Responsive ResizeObserver
    const ro = new ResizeObserver(() => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.fov = w < 640 ? 46 : 38;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    ro.observe(container);

    // Start live architectural room assembly & continuous 3B <-> V-Ray loop right on mount!
    const initNow = performance.now();
    stateRef.current.assemblyStartMs = initNow;
    stateRef.current.loopOriginMs = initNow;
    let markedDone = false;
    let rafId = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const now = performance.now();
      const elapsedSec = (now - stateRef.current.assemblyStartMs) / 1000;

      // 1. Slab & floor entrance (0.0s - 0.55s)
      const slabT = easeOutCubic(elapsedSec / 0.55);
      slabGroup.scale.set(0.92 + 0.08 * slabT, 1, 0.92 + 0.08 * slabT);
      slabGroup.position.y = (1 - slabT) * -0.35;

      // 2. Walls, slats & window rise smoothly (0.28s - 1.05s)
      const wallT = easeOutCubic((elapsedSec - 0.25) / 0.75);
      wallsGroup.scale.y = Math.max(0.001, wallT);
      wallsGroup.visible = wallT > 0.01;

      // 3. Rug & floor lamp settle (0.72s - 1.25s)
      const rugT = easeOutCubic((elapsedSec - 0.72) / 0.45);
      rugMesh.scale.set(Math.max(0.001, rugT), 1, Math.max(0.001, rugT));
      rugMesh.visible = rugT > 0.01;

      const lampT = easeOutBack((elapsedSec - 1.05) / 0.55);
      lampGroup.scale.setScalar(Math.max(0.001, Math.min(1, lampT)));
      lampGroup.position.y = (1 - Math.min(1, Math.max(0, lampT))) * 0.7;
      lampGroup.visible = elapsedSec > 1.05;

      // 4. Real .GLB furniture pieces drop gracefully into place!
      for (const mp of mountedPieces) {
        const pieceStartSec = Math.max(
          mp.spec.dropDelaySec,
          (mp.loadedAtMs - stateRef.current.assemblyStartMs) / 1000
        );
        const rawT = (elapsedSec - pieceStartSec) / 0.65;
        const dropT = easeOutCubic(rawT);
        const scaleT = easeOutBack(rawT);
        const isSelected = stateRef.current.selectedProductId === mp.product.id;
        const isHovered = stateRef.current.hoveredProductId === mp.product.id;
        const hoverBoost = isSelected ? 1.028 : isHovered ? 1.016 : 1.0;

        mp.root.visible = rawT > 0;
        mp.root.position.y = (1 - dropT) * 1.15;
        const s = Math.max(0.001, Math.min(1, scaleT)) * hoverBoost;
        mp.root.scale.setScalar(s);

        if (isSelected) {
          selectionRing.visible = true;
          selectionRing.position.set(mp.spec.x, 0.022, mp.spec.z);
          selectionRing.scale.setScalar(mp.radius);
        }
      }
      if (!stateRef.current.selectedProductId) {
        selectionRing.visible = false;
      }

      if (!markedDone && elapsedSec >= 2.65) {
        markedDone = true;
        setAssemblyDone(true);
      }

      // 5. Smooth lighting interpolation (Gün Işığı <-> Akşam)
      const isEvening = stateRef.current.mood === 'evening';
      const targetBg = isEvening ? bgEvening : bgDay;
      (scene.background as THREE.Color).lerp(targetBg, 0.06);
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.lerp(targetBg, 0.06);
      }
      hemi.intensity += ((isEvening ? 0.16 : 0.92) - hemi.intensity) * 0.06;
      sun.intensity += ((isEvening ? 0.14 : 2.5) - sun.intensity) * 0.06;
      fill.intensity += ((isEvening ? 0.12 : 0.52) - fill.intensity) * 0.06;
      coveLight.intensity += ((isEvening ? 4.4 : 1.1) - coveLight.intensity) * 0.06;
      lampLight.intensity += ((isEvening ? 3.8 : 0.5) - lampLight.intensity) * 0.06;
      coveStripMat.emissiveIntensity += ((isEvening ? 3.2 : 1.1) - coveStripMat.emissiveIntensity) * 0.06;
      lampShadeMat.emissiveIntensity += ((isEvening ? 1.85 : 0.35) - lampShadeMat.emissiveIntensity) * 0.06;
      windowGlowMat.opacity += ((isEvening ? 0.03 : 0.16) - windowGlowMat.opacity) * 0.06;
      renderer.toneMappingExposure += ((isEvening ? 0.86 : 1.08) - renderer.toneMappingExposure) * 0.06;

      // 6. Continuous 3B -> V-Ray Render -> 3B Loop + Smooth Open-Corner Camera Alignment
      const loopActive =
        stateRef.current.autoLoop &&
        stateRef.current.cameraView === 'diorama' &&
        stateRef.current.mood === 'day' &&
        stateRef.current.floorFinish === 'oak' &&
        !stateRef.current.userInteracted &&
        !stateRef.current.selectedProductId;

      let nextStage: LoopVisualStage = 'live3d';
      let revealPct = 0;
      let beamVisible = false;
      let vrayZoom = 1;

      if (loopActive) {
        const rawSec = Math.max(0, (now - stateRef.current.loopOriginMs) / 1000);
        const loopT = rawSec % LOOP_TOTAL_SEC;
        const scanEnd = LOOP_LIVE3D_HOLD_SEC + LOOP_SCAN_DUR_SEC;
        const vrayEnd = scanEnd + LOOP_VRAY_HOLD_SEC;

        if (loopT < LOOP_LIVE3D_HOLD_SEC) {
          nextStage = 'live3d';
          revealPct = 0;
        } else if (loopT < scanEnd) {
          nextStage = 'scanning';
          const p = easeInOutCubic((loopT - LOOP_LIVE3D_HOLD_SEC) / LOOP_SCAN_DUR_SEC);
          revealPct = p * 100;
          beamVisible = p > 0.01 && p < 0.99;
        } else if (loopT < vrayEnd) {
          nextStage = 'vray';
          revealPct = 100;
          const holdP = (loopT - scanEnd) / LOOP_VRAY_HOLD_SEC;
          vrayZoom = 1 + 0.016 * Math.sin(holdP * Math.PI);
        } else {
          nextStage = 'returning';
          const p = easeInOutCubic((loopT - vrayEnd) / LOOP_RETURN_DUR_SEC);
          revealPct = (1 - p) * 100;
          beamVisible = p > 0.02 && p < 0.98;
        }
      }

      if (nextStage !== stateRef.current.lastStage) {
        stateRef.current.lastStage = nextStage;
        setLoopStage(nextStage);
      }

      const maskEl = vrayMaskRef.current;
      if (maskEl) {
        if (revealPct <= 0.1) {
          maskEl.style.opacity = '0';
          maskEl.style.clipPath = 'inset(0 100% 0 0)';
          maskEl.style.pointerEvents = 'none';
        } else {
          maskEl.style.opacity = '1';
          maskEl.style.clipPath = `inset(0 ${(100 - revealPct).toFixed(2)}% 0 0)`;
          maskEl.style.pointerEvents = nextStage === 'vray' ? 'auto' : 'none';
        }
      }
      const imgEl = vrayImgRef.current;
      if (imgEl) {
        imgEl.style.transform = `scale(${vrayZoom.toFixed(4)})`;
      }
      const beamEl = vrayBeamRef.current;
      if (beamEl) {
        beamEl.style.opacity = beamVisible ? '1' : '0';
        beamEl.style.left = `${revealPct.toFixed(2)}%`;
      }

      // Camera motion: align cleanly right before V-Ray sweep, gentle open-corner sway during 3D viewing
      const lockForVray = loopActive && nextStage !== 'live3d';
      const preAlignForVray =
        loopActive &&
        nextStage === 'live3d' &&
        ((Math.max(0, (now - stateRef.current.loopOriginMs) / 1000) % LOOP_TOTAL_SEC) >
          LOOP_LIVE3D_HOLD_SEC - 1.0);

      if (lockForVray || preAlignForVray) {
        const alignPos = stateRef.current.camGoalPos.set(...CAMERA_PRESETS.diorama.pos);
        const alignTarget = stateRef.current.camGoalTarget.set(...CAMERA_PRESETS.diorama.target);
        camera.position.lerp(alignPos, 0.08);
        controls.target.lerp(alignTarget, 0.09);
      } else if (stateRef.current.camTransitioning && !stateRef.current.userInteracted) {
        camera.position.lerp(stateRef.current.camGoalPos, 0.07);
        controls.target.lerp(stateRef.current.camGoalTarget, 0.08);
        if (
          camera.position.distanceTo(stateRef.current.camGoalPos) < 0.05 &&
          controls.target.distanceTo(stateRef.current.camGoalTarget) < 0.03
        ) {
          stateRef.current.camTransitioning = false;
        }
      } else if (
        stateRef.current.cameraView === 'diorama' &&
        !stateRef.current.userInteracted
      ) {
        const swayAngle = 0.72 + Math.sin(elapsedSec * 0.35) * 0.14;
        const radius = 7.36;
        const desiredX = Math.sin(swayAngle) * radius;
        const desiredZ = Math.cos(swayAngle) * radius;
        const desiredY = 3.65 + Math.sin(elapsedSec * 0.24) * 0.1;
        camera.position.x += (desiredX - camera.position.x) * 0.03;
        camera.position.y += (desiredY - camera.position.y) * 0.03;
        camera.position.z += (desiredZ - camera.position.z) * 0.03;
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
    };
  }, []);

  const handleSelectPieceChip = (productId: string) => {
    playPinClickSound(soundEnabled);
    pauseLoopForInteraction();
    if (cameraView === 'film') setCameraView('diorama');
    setSelectedProductId((prev) => (prev === productId ? null : productId));
  };

  return (
    <section
      id="hero-vitrin"
      className="relative w-full bg-[#121210] text-white border-b border-stone-800 overflow-hidden"
    >
      {/* TAM EKRAN KENARSIZ 3B WEBGL SAHNESİ (Masaüstünde Tam Ekran · Mobilde Kesintisiz Üst Sahne) */}
      <div className="relative w-full h-[56svh] min-h-[360px] md:h-[calc(100svh-4rem)] md:min-h-[600px] md:max-h-[820px] bg-[#151513] overflow-hidden">
        {/* Canlı Three.js WebGL Kanvası */}
        <div
          ref={mountRef}
          aria-label="Canlı etkileşimli 3B mimari oda sahnesi"
          className={`absolute inset-0 w-full h-full transition-opacity duration-500 ${
            cameraView === 'film' ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        />

        {/* Anlık V-Ray Fotogerçekçi Render Katmanı (3B -> V-Ray -> 3B Kesintisiz Döngü) */}
        <div
          ref={vrayMaskRef}
          onPointerDown={() => pauseLoopForInteraction()}
          style={{ opacity: 0, clipPath: 'inset(0 100% 0 0)', pointerEvents: 'none' }}
          title="Canlı 3B sahneye dönmek ve 360° gezmek için tıkla"
          className="absolute inset-0 z-10 bg-[#151513] overflow-hidden cursor-grab"
        >
          <img
            ref={vrayImgRef}
            src="/showcase/hero-live3d-vray.jpg"
            alt="Canlı 3B odanın fotogerçekçi V-Ray render görünümü"
            className="w-full h-full object-cover object-center select-none will-change-transform"
          />
        </div>

        {/* V-Ray Tarama Işını (60fps GPU Tarama Çizgisi) */}
        <div
          ref={vrayBeamRef}
          style={{ opacity: 0, left: '0%' }}
          className="absolute inset-y-0 z-[15] w-24 -translate-x-1/2 pointer-events-none transition-opacity duration-150"
        >
          <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-[#fff4de] shadow-[0_0_24px_4px_rgba(255,212,138,0.95)]" />
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-amber-200/35 to-transparent" />
        </div>

        {/* Film Modu: Kesintisiz Tam Ekran Showroom Videosu */}
        <video
          src="/rooms/hero-showroom.mp4"
          poster="/rooms/hero-luxury-showroom.jpg"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          className={`absolute inset-0 z-[12] w-full h-full object-cover object-center transition-opacity duration-700 pointer-events-none select-none ${
            cameraView === 'film' ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Hafif Kenar Degradesi (Sadece Üst Sol Başlık ve Alt Kontrol Şeridinde Okunabilirlik İçin) */}
        <div
          className="hidden md:block absolute inset-x-0 top-0 h-44 z-[16] pointer-events-none"
          style={{
            background: 'linear-gradient(180deg, rgba(12,12,11,0.62) 0%, rgba(12,12,11,0) 100%)',
          }}
        />
        <div
          className="hidden md:block absolute inset-x-0 bottom-0 h-36 z-[16] pointer-events-none"
          style={{
            background: 'linear-gradient(0deg, rgba(12,12,11,0.78) 0%, rgba(12,12,11,0) 100%)',
          }}
        />

        {/* MASAÜSTÜ SOL ÜST: Sade Anıtsal Başlık & Ana Aksiyonlar (Her Işıkta %100 Okunaklı Füme Cam Zemin) */}
        <div className="hidden md:flex absolute top-6 left-6 lg:left-10 right-6 lg:right-10 z-20 items-start justify-between gap-6 pointer-events-none">
          <div className="max-w-sm lg:max-w-[430px] space-y-3 p-5 bg-[#0e0e0d]/85 backdrop-blur-xl border border-white/15 shadow-2xl pointer-events-auto">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#e2c297]">
                {loopStage === 'vray'
                  ? '● 02 · V-RAY RENDER · CANLI DÖNGÜ'
                  : loopStage === 'scanning'
                  ? '● V-RAY RENDERLANIYOR...'
                  : '01 · CANLI 3B ODA · 1:1 AR'}
              </p>
            </div>
            <h1 className="font-condensed text-4xl lg:text-[54px] font-extrabold uppercase tracking-[-0.01em] leading-[0.92] text-white">
              ODAYI CANLI KUR.
              <br />
              ANINDA V-RAY RENDERLA.
            </h1>
            <p className="text-xs lg:text-[13px] text-stone-200 leading-relaxed">
              Canlı 3B oda saniyeler içinde fotogerçekçi V-Ray render&apos;a dönüşür. İstediğin an
              360° çevir, parke veya ışık değiştir; mobilyaya tıklayıp{' '}
              <strong className="text-white">birebir aynı ürünü</strong> AR&apos;da aç.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href="/mimari"
                className="px-4 lg:px-5 py-2.5 lg:py-3 bg-white hover:bg-[#efe9df] text-stone-950 text-xs font-bold uppercase tracking-[0.12em] inline-flex items-center gap-2 transition whitespace-nowrap shadow-lg"
              >
                <span>Mimari Stüdyoyu Aç</span>
                <ArrowUpRight className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => replayAssembly(true)}
                className="px-3.5 lg:px-4 py-2.5 lg:py-3 bg-[#d14933] hover:bg-[#e1553e] text-white text-xs font-bold uppercase tracking-[0.12em] inline-flex items-center gap-1.5 transition whitespace-nowrap shadow-lg"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Tekrar Kur</span>
              </button>
            </div>
          </div>

          {/* MASAÜSTÜ SAĞ ÜST: Kamera Görünümleri + Anlık V-Ray Döngü + Ses + Seçili Gerçek Ürün Kartı */}
          <div className="flex flex-col items-end gap-3 pointer-events-auto">
            <div className="flex items-center gap-1 bg-stone-950/80 backdrop-blur-md border border-white/15 p-1">
              {(
                [
                  { id: 'diorama' as const, label: '3B Oda', icon: Layers },
                  { id: 'inside' as const, label: 'İç Mekân', icon: Eye },
                  { id: 'plan' as const, label: 'Üst Plan', icon: Layers },
                  { id: 'film' as const, label: 'Film', icon: Film },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                const active =
                  cameraView === v.id && !(v.id === 'diorama' && (loopStage === 'vray' || loopStage === 'scanning'));
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      playModeSwitchSound(soundEnabled);
                      pauseLoopForInteraction();
                      setCameraView(v.id);
                    }}
                    className={`px-2.5 lg:px-3 py-1.5 text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                      active ? 'bg-white text-stone-950' : 'text-stone-300 hover:text-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    <span>{v.label}</span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => triggerInstantVrayLoop()}
                className={`px-2.5 lg:px-3 py-1.5 text-[11px] font-mono font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                  loopStage === 'vray' || loopStage === 'scanning'
                    ? 'bg-[#d14933] text-white'
                    : autoLoop && cameraView === 'diorama'
                    ? 'bg-white/10 text-[#f3cfa0] hover:bg-[#d14933] hover:text-white'
                    : 'text-stone-300 hover:text-white'
                }`}
                title="Odayı anında V-Ray renderla ve 3B ⇄ V-Ray döngüsünü çalıştır"
              >
                <Sparkles className="w-3 h-3" />
                <span>V-Ray</span>
              </button>

              <button
                type="button"
                onClick={() => setSoundEnabled((s) => !s)}
                aria-label={soundEnabled ? 'Ses efektlerini kapat' : 'Ses efektlerini aç'}
                className="px-2 py-1.5 text-stone-300 hover:text-white border-l border-white/15 ml-0.5"
                title={soundEnabled ? 'Ses Açık' : 'Sessiz'}
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#d9b88c]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-stone-500" />
                )}
              </button>
            </div>

            {/* Sadece Tıklanan GERÇEK 3B Ürünün Kartı (%100 Birebir Aynı GLB/USDZ!) */}
            {selectedProduct && (
              <div className="w-80 bg-stone-950/90 backdrop-blur-xl border border-white/20 p-4 space-y-3 shadow-2xl">
                <div className="flex items-start gap-3">
                  {selectedProduct.thumbUrl && (
                    <img
                      src={selectedProduct.thumbUrl}
                      alt={selectedProduct.name}
                      className="w-16 h-16 object-cover border border-white/15 shrink-0"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#e2c297]">
                      SEÇİLİ 3B MODEL · {selectedProduct.category}
                    </p>
                    <h2 className="font-display text-sm font-bold text-white leading-snug mt-0.5">
                      {selectedProduct.name}
                    </h2>
                    <p className="text-[11px] font-mono text-stone-400 mt-0.5">
                      {selectedProduct.dimensionsCm}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedProductId(null)}
                    aria-label="Kapat"
                    className="text-stone-400 hover:text-white p-0.5 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onStartLiveAR(selectedProduct.id)}
                    className="py-2.5 px-3 bg-white hover:bg-[#efe9df] text-stone-950 text-[11px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>AR&apos;da 1:1 Gör</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartPlanner(selectedProduct.id)}
                    className="py-2.5 px-3 border border-white/30 hover:border-white text-white text-[11px] font-semibold uppercase tracking-wider transition whitespace-nowrap"
                  >
                    3B Odada Dene
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* MOBİL SAĞ ÜST: İnce Kamera / V-Ray Döngü / Işık Geçişi */}
        <div className="md:hidden absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
          <div className="inline-flex items-center bg-stone-950/85 backdrop-blur-md border border-white/15 p-0.5 pointer-events-auto">
            {(
              [
                { id: 'diorama' as const, label: '3B' },
                { id: 'inside' as const, label: 'İç' },
                { id: 'plan' as const, label: 'Plan' },
                { id: 'film' as const, label: 'Film' },
              ] as const
            ).map((v) => {
              const active =
                cameraView === v.id && !(v.id === 'diorama' && (loopStage === 'vray' || loopStage === 'scanning'));
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    playModeSwitchSound(soundEnabled);
                    pauseLoopForInteraction();
                    setCameraView(v.id);
                  }}
                  className={`px-2 py-1 text-[10px] font-mono font-semibold transition ${
                    active ? 'bg-white text-stone-950' : 'text-stone-300'
                  }`}
                >
                  {v.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => triggerInstantVrayLoop()}
              className={`px-2 py-1 text-[10px] font-mono font-semibold inline-flex items-center gap-1 transition ${
                loopStage === 'vray' || loopStage === 'scanning'
                  ? 'bg-[#d14933] text-white'
                  : 'text-[#f3cfa0]'
              }`}
            >
              <Sparkles className="w-2.5 h-2.5" />
              <span>V-Ray</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              playModeSwitchSound(soundEnabled);
              pauseLoopForInteraction();
              setMood((m) => (m === 'day' ? 'evening' : 'day'));
            }}
            className="px-2.5 py-1.5 bg-stone-950/85 backdrop-blur-md border border-white/15 text-[10px] font-mono text-white inline-flex items-center gap-1 pointer-events-auto"
          >
            {mood === 'day' ? (
              <>
                <Sun className="w-3 h-3 text-amber-300" />
                <span>Gündüz</span>
              </>
            ) : (
              <>
                <Moon className="w-3 h-3 text-sky-300" />
                <span>Akşam</span>
              </>
            )}
          </button>
        </div>

        {/* Yüklenme Durumu (Yalnızca İlk 1-2 Saniye, Modeller Sahneye İnerken) */}
        {cameraView !== 'film' && loadedModelsCount < SHOWCASE_PIECES.length && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 md:bottom-20 z-20 px-3 py-1 bg-stone-950/80 border border-white/15 text-[10px] font-mono text-stone-300 backdrop-blur pointer-events-none whitespace-nowrap">
            3B mobilyalar yerleştiriliyor ({loadedModelsCount}/{SHOWCASE_PIECES.length})...
          </div>
        )}

        {/* MASAÜSTÜ ALT KONTROL DOCK'U: Canlı Işık, Zemin Malzemesi ve Gerçek Sahne Ürünleri */}
        <div className="hidden md:flex absolute inset-x-0 bottom-4 px-5 lg:px-10 z-20 items-end justify-between gap-3 pointer-events-none">
          {/* Sol: Canlı Işık + Parke/Traverten Değiştirici */}
          <div className="flex items-center gap-2 bg-stone-950/85 backdrop-blur-xl border border-white/15 px-2.5 py-1.5 pointer-events-auto shrink-0">
            <div className="inline-flex items-center border-r border-white/15 pr-2 gap-1">
              <button
                type="button"
                onClick={() => {
                  playModeSwitchSound(soundEnabled);
                  pauseLoopForInteraction();
                  setMood('day');
                }}
                className={`px-2.5 py-1 text-[11px] font-mono inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                  mood === 'day'
                    ? 'bg-white text-stone-950 font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Sun className="w-3 h-3 shrink-0" />
                <span>Gün Işığı</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playModeSwitchSound(soundEnabled);
                  pauseLoopForInteraction();
                  setMood('evening');
                }}
                className={`px-2.5 py-1 text-[11px] font-mono inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                  mood === 'evening'
                    ? 'bg-white text-stone-950 font-bold'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Moon className="w-3 h-3 shrink-0" />
                <span>Akşam</span>
              </button>
            </div>

            <div className="inline-flex items-center gap-1 pl-0.5">
              <span className="text-[10px] font-mono uppercase text-stone-400 mr-1 hidden xl:inline">
                Zemin
              </span>
              {(Object.keys(FLOOR_SPECS) as FloorFinish[]).map((fKey) => {
                const spec = FLOOR_SPECS[fKey];
                const active = floorFinish === fKey;
                return (
                  <button
                    key={fKey}
                    type="button"
                    onClick={() => {
                      playPinClickSound(soundEnabled);
                      pauseLoopForInteraction();
                      setFloorFinish(fKey);
                    }}
                    className={`px-2 py-1 text-[11px] font-mono inline-flex items-center gap-1.5 border transition whitespace-nowrap ${
                      active
                        ? 'border-white bg-white/15 text-white font-semibold'
                        : 'border-white/15 text-stone-300 hover:border-white/40'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-white/40 shrink-0"
                      style={{ backgroundColor: spec.swatch }}
                    />
                    <span>{spec.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sağ: Sahnedeki 4 GERÇEK 3B Ürün Seçicisi (Hangi Ürüne Basarsan Birebir O AR'da Açılır) */}
          <div className="flex items-center gap-1 bg-stone-950/85 backdrop-blur-xl border border-white/15 px-2.5 py-1.5 pointer-events-auto shrink-0">
            <span className="text-[10px] font-mono uppercase text-stone-400 pr-1.5 hidden xl:inline whitespace-nowrap">
              {assemblyDone ? '1:1 AR Ürünler:' : 'Kuruluyor:'}
            </span>
            {SHOWCASE_PIECES.map((sp) => {
              const active = selectedProductId === sp.productId;
              return (
                <button
                  key={sp.productId}
                  type="button"
                  onClick={() => handleSelectPieceChip(sp.productId)}
                  className={`px-2.5 py-1 text-[11px] font-mono transition whitespace-nowrap ${
                    active
                      ? 'bg-[#d14933] text-white font-bold'
                      : 'bg-white/[0.06] text-stone-200 hover:bg-white hover:text-stone-950'
                  }`}
                >
                  {sp.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* MOBİL KONTROL & BAŞLIK PANELİ (3B Sahneyi Örtmeden Hemen Altında Temiz Düzen) */}
      <div className="md:hidden bg-[#111110] border-t border-white/10 px-4 py-5 space-y-4">
        <div className="space-y-1.5">
          <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#e2c297]">
            {loopStage === 'vray'
              ? '● V-RAY RENDER · CANLI DÖNGÜ'
              : loopStage === 'scanning'
              ? '● V-RAY RENDERLANIYOR...'
              : '360° ÇEVİR · ANINDA V-RAY RENDER'}
          </p>
          <h1 className="font-condensed text-4xl font-extrabold uppercase leading-[0.94] text-white">
            ODAYI CANLI KUR. ANINDA V-RAY RENDERLA.
          </h1>
        </div>

        {/* Mobil Zemin & Sahne Ürünleri */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {(Object.keys(FLOOR_SPECS) as FloorFinish[]).map((fKey) => {
            const spec = FLOOR_SPECS[fKey];
            const active = floorFinish === fKey;
            return (
              <button
                key={`mob-floor-${fKey}`}
                type="button"
                onClick={() => {
                  playPinClickSound(soundEnabled);
                  pauseLoopForInteraction();
                  setFloorFinish(fKey);
                }}
                className={`px-2.5 py-1.5 text-[11px] font-mono inline-flex items-center gap-1.5 border whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-white bg-white text-stone-950 font-bold'
                    : 'border-white/15 bg-white/[0.04] text-stone-300'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-black/25"
                  style={{ backgroundColor: spec.swatch }}
                />
                <span>{spec.label}</span>
              </button>
            );
          })}
          {SHOWCASE_PIECES.map((sp) => (
            <button
              key={`mob-piece-${sp.productId}`}
              type="button"
              onClick={() => handleSelectPieceChip(sp.productId)}
              className={`px-2.5 py-1.5 text-[11px] font-mono border whitespace-nowrap shrink-0 ${
                selectedProductId === sp.productId
                  ? 'border-[#d14933] bg-[#d14933] text-white font-bold'
                  : 'border-white/15 bg-white/[0.04] text-stone-200'
              }`}
            >
              {sp.label}
            </button>
          ))}
        </div>

        {/* Mobilde Seçilen GERÇEK Ürünün 1:1 AR Kartı */}
        {selectedProduct && (
          <div className="flex items-center gap-3 p-3 bg-white/[0.05] border border-white/15">
            {selectedProduct.thumbUrl && (
              <img
                src={selectedProduct.thumbUrl}
                alt={selectedProduct.name}
                className="w-16 h-16 object-cover border border-white/15 shrink-0"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-bold text-white truncate">{selectedProduct.name}</p>
              <p className="text-[10px] font-mono text-stone-400">{selectedProduct.dimensionsCm}</p>
              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => onStartLiveAR(selectedProduct.id)}
                  className="px-3 py-1.5 bg-white text-stone-950 text-[10px] font-bold uppercase tracking-wider"
                >
                  AR&apos;da 1:1 Gör
                </button>
                <button
                  type="button"
                  onClick={() => onStartPlanner(selectedProduct.id)}
                  className="px-2.5 py-1.5 border border-white/25 text-white text-[10px] font-semibold"
                >
                  3B Oda
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <a
            href="/mimari"
            className="py-3 bg-white text-stone-950 text-xs font-bold uppercase tracking-wider text-center"
          >
            Mimari Stüdyo
          </a>
          <button
            type="button"
            onClick={() => replayAssembly(true)}
            className="py-3 bg-[#d14933] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Tekrar Kur</span>
          </button>
        </div>
      </div>

      {/* ALT MİMARİ 3'LÜ HIZLI BAŞLANGIÇ ŞERİDİ */}
      <div className="bg-[#0b0b0a] border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-6">
          <div className="grid grid-cols-1 md:grid-cols-3 border border-white/15 bg-[#121210] divide-y md:divide-y-0 md:divide-x divide-white/15">
            <a
              href="/mimari"
              className="group p-5 flex flex-col justify-between gap-3.5 hover:bg-white/[0.05] transition"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#d9b88c]">01</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white transition" />
                </div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Mimari 3B Oda Stüdyosu
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Pinterest oda fotoğrafını 3B kur, duvar boyası ve parke değiştir, tek tıkla V-Ray
                  render ve 3ds Max çıktısı al.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Stüdyoyu Aç</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </a>

            <button
              type="button"
              onClick={() => onStartLiveAR('hasagac-lilac-sandalye')}
              className="group p-5 text-left flex flex-col justify-between gap-3.5 hover:bg-white/[0.05] transition"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#d9b88c]">02</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white transition" />
                </div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Canlı AR ile Odanda Gör
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Uygulama indirmeden iPhone ve Android kamerasında koltuk, sandalye ve masaları 1:1
                  gerçek santimetre ölçüsüyle zemine yerleştir.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Canlı AR&apos;ı Başlat</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenBuilder}
              className="group p-5 text-left flex flex-col justify-between gap-3.5 hover:bg-white/[0.05] transition"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#d9b88c]">03</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white transition" />
                </div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Fotoğraftan 3B Ürün &amp; CAD
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Kendi mobilyanın fotoğrafını ya da hazır 3B dosyanı yükle; mağaza etiketleri ve
                  web siten için anında QR kodlu 1:1 AR modeli üret.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Ürün Oluştur</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
