import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ArrowRight, ArrowUpRight, Camera, X } from 'lucide-react';
import { PRODUCTS, type Product } from '../lib/products';
import { createFloorTexture, createWallTexture, createWovenRugTexture } from '../architect/textures';
import { buildContactShadow } from '../lib/contactShadow';
import { preparePhotorealMaterial } from '../lib/roomRendering';
import { detectDevicePerf } from '../lib/devicePerf';

type StoryStep = 'build' | 'customize' | 'photoreal';
type FloorFinish = 'oak' | 'walnut' | 'travertine';

interface ShowcasePieceSpec {
  productId: string;
  x: number;
  z: number;
  rotY: number;
  dropDelaySec: number;
}

/**
 * 4 REAL catalog .GLB models placed in our 5.6m × 4.6m architectural living room.
 * Clicking any piece directly opens THAT EXACT real product in phone camera AR.
 */
const SHOWCASE_PIECES: ShowcasePieceSpec[] = [
  { productId: 'ikea-morabo-chaise', x: -0.55, z: -1.32, rotY: 0, dropDelaySec: 0.55 },
  { productId: 'ikea-stockholm-coffee', x: -0.25, z: 0.52, rotY: 0, dropDelaySec: 0.85 },
  { productId: 'hasagac-lilac-sandalye', x: 1.5, z: 0.84, rotY: -Math.PI * 0.72, dropDelaySec: 1.1 },
  { productId: 'ikea-strandmon-chair', x: 1.72, z: -0.8, rotY: -Math.PI * 0.36, dropDelaySec: 1.35 },
];

const FLOOR_SPECS: Record<
  FloorFinish,
  { kind: 'herringbone_oak' | 'plank_walnut' | 'travertine'; hex: string; roughness: number }
> = {
  oak: { kind: 'herringbone_oak', hex: '#b99367', roughness: 0.58 },
  walnut: { kind: 'plank_walnut', hex: '#6d4d36', roughness: 0.52 },
  travertine: { kind: 'travertine', hex: '#dcd3c4', roughness: 0.36 },
};

const STORY_STEPS: Array<{
  id: StoryStep;
  no: string;
  shortLabel: string;
  caption: string;
}> = [
  {
    id: 'build',
    no: '01',
    shortLabel: 'Oda Kurulur',
    caption: 'Duvarlar, zemin ve seçtiğin mobilyalar ekranda saniyeler içinde yerleşir.',
  },
  {
    id: 'customize',
    no: '02',
    shortLabel: 'Parke & Işık Değişir',
    caption: 'Parke rengi, duvar dokusu ve akşam ışığı hiç uğraşmadan anında denenir.',
  },
  {
    id: 'photoreal',
    no: '03',
    shortLabel: 'Gerçek Fotoğraf Gibi Görünür',
    caption: 'Tadilata ya da alışverişe başlamadan önce evinin bitmiş halini birebir izlersin.',
  },
];

const DIORAMA_CAM_POS: [number, number, number] = [4.85, 3.65, 5.55];
const DIORAMA_CAM_TARGET: [number, number, number] = [-0.05, 0.82, -0.25];
const ROOM_W = 5.6;
const ROOM_D = 4.6;
const WALL_H = 2.95;

// Fully automatic, effortless 13.5-second continuous story loop (zero buttons required!)
// 0.0 - 3.6s: Step 01 (Room & furniture build live in 3D)
// 3.6 - 7.4s: Step 02 (Auto floor swap Oak -> Walnut -> Travertine -> Oak + Evening glow -> Daylight)
// 7.4 - 8.7s: Luminous golden scan sweep (3D -> Real-photo finish)
// 8.7 - 12.6s: Step 03 (Photorealistic finished room hold)
// 12.6 - 13.5s: Silky return wipe back to Step 01 (re-runs smoothly forever!)
const T_BUILD_END = 3.6;
const T_CUSTOMIZE_END = 7.4;
const T_SCAN_END = 8.7;
const T_PHOTO_END = 12.6;
const T_LOOP_TOTAL = 13.5;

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
  const c1 = 1.12;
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
  const sectionRef = useRef<HTMLElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const photoMaskRef = useRef<HTMLDivElement | null>(null);
  const photoImgRef = useRef<HTMLImageElement | null>(null);
  const scanBeamRef = useRef<HTMLDivElement | null>(null);
  const progressBarRefs = useRef<Array<HTMLDivElement | null>>([null, null, null]);

  const perf = useMemo(() => detectDevicePerf(), []);

  const [activeStep, setActiveStep] = useState<StoryStep>('build');
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const selectedProduct: Product | null = selectedProductId
    ? PRODUCTS.find((p) => p.id === selectedProductId) || null
    : null;

  const stateRef = useRef({
    isInView: true,
    isTabVisible: true,
    userOrbitingUntilMs: 0,
    selectedProductId: null as string | null,
    activeFloor: 'oak' as FloorFinish,
    lastStep: 'build' as StoryStep,
    loopOriginMs: 0,
    shadowDirty: true,
    camGoalPos: new THREE.Vector3(...DIORAMA_CAM_POS),
    camGoalTarget: new THREE.Vector3(...DIORAMA_CAM_TARGET),
  });

  useEffect(() => {
    stateRef.current.selectedProductId = selectedProductId;
  }, [selectedProductId]);

  // Pause WebGL automatically when scrolled offscreen or when tab is hidden (0% background GPU burn)
  useEffect(() => {
    const el = sectionRef.current;
    const onVisChange = () => {
      stateRef.current.isTabVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', onVisChange);

    let io: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== 'undefined') {
      io = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          stateRef.current.isInView = Boolean(entry && entry.isIntersecting);
        },
        { threshold: 0.02 }
      );
      io.observe(el);
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      io?.disconnect();
    };
  }, []);

  // Initialize self-running, zero-lag Three.js 3D story loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: perf.antialias,
        alpha: false,
        powerPreference: perf.tier === 'low' ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    const scene = new THREE.Scene();
    const bgDay = new THREE.Color('#151513');
    const bgEvening = new THREE.Color('#090b10');
    scene.background = bgDay.clone();
    scene.fog = new THREE.Fog('#151513', 14, 28);

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    const initAspect = width / height;
    const initFov = initAspect < 1.15 ? 58 : initAspect < 1.48 ? 48 : 38;
    const camera = new THREE.PerspectiveCamera(initFov, initAspect, 0.1, 55);
    camera.position.set(...DIORAMA_CAM_POS);

    renderer.setPixelRatio(perf.maxDpr);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type =
      perf.tier === 'low' ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const onContextLost = (ev: Event) => {
      ev.preventDefault();
      setWebglFallback(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    let pmrem: THREE.PMREMGenerator | null = null;
    let envTex: THREE.Texture | null = null;
    if (perf.useEnvMap) {
      pmrem = new THREE.PMREMGenerator(renderer);
      envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = envTex;
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.enablePan = false;
    controls.enableZoom = false; // Keeps page wheel scrolling silky and never traps scroll!
    controls.autoRotate = false;
    controls.minPolarAngle = 0.28;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.target.set(...DIORAMA_CAM_TARGET);
    controls.update();

    const onControlStart = () => {
      // Let curious visitors spin for 5s, then resume the self-running loop seamlessly
      stateRef.current.userOrbitingUntilMs = performance.now() + 5000;
    };
    controls.addEventListener('start', onControlStart);

    // Lighting rig
    const hemi = new THREE.HemisphereLight('#fff8ee', '#302b25', perf.useEnvMap ? 0.92 : 1.15);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff2db', 2.45);
    sun.position.set(-6.5, 6.8, 3.8);
    sun.castShadow = true;
    sun.shadow.mapSize.set(perf.shadowMapSize, perf.shadowMapSize);
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 20;
    sun.shadow.camera.left = -4.2;
    sun.shadow.camera.right = 4.2;
    sun.shadow.camera.top = 4.2;
    sun.shadow.camera.bottom = -4.2;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.025;
    scene.add(sun);

    const fill = new THREE.DirectionalLight('#d8e6f8', 0.52);
    fill.position.set(5.5, 4.2, -3.5);
    scene.add(fill);

    const coveLight = new THREE.PointLight('#ffca84', 1.1, 7.5, 1.7);
    coveLight.position.set(0.2, WALL_H - 0.18, -ROOM_D / 2 + 0.35);
    scene.add(coveLight);

    const lampLight = new THREE.PointLight('#ffb766', 0.5, 5.2, 1.8);
    lampLight.position.set(-2.32, 1.55, -1.78);
    scene.add(lampLight);

    const studioGround = new THREE.Mesh(
      new THREE.PlaneGeometry(36, 36),
      new THREE.MeshStandardMaterial({ color: '#151513', roughness: 0.95, metalness: 0.04 })
    );
    studioGround.rotation.x = -Math.PI / 2;
    studioGround.position.y = -0.22;
    scene.add(studioGround);

    // Pre-generate all 3 PBR floor textures once so auto-swapping during Step 02 is 0ms!
    const floorTextures: Record<FloorFinish, THREE.CanvasTexture> = {
      oak: createFloorTexture(FLOOR_SPECS.oak.kind, FLOOR_SPECS.oak.hex, ROOM_W, ROOM_D),
      walnut: createFloorTexture(FLOOR_SPECS.walnut.kind, FLOOR_SPECS.walnut.hex, ROOM_W, ROOM_D),
      travertine: createFloorTexture(
        FLOOR_SPECS.travertine.kind,
        FLOOR_SPECS.travertine.hex,
        ROOM_W,
        ROOM_D
      ),
    };

    const roomGroup = new THREE.Group();
    scene.add(roomGroup);

    const slabGroup = new THREE.Group();
    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_W + 0.34, 0.2, ROOM_D + 0.34),
      new THREE.MeshStandardMaterial({ color: '#24221f', roughness: 0.85, metalness: 0.08 })
    );
    plinth.position.y = -0.105;
    plinth.receiveShadow = true;
    slabGroup.add(plinth);

    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTextures.oak,
      roughness: FLOOR_SPECS.oak.roughness,
      metalness: 0.05,
    });
    const floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_D), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    slabGroup.add(floorMesh);
    roomGroup.add(slabGroup);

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

    const wallThick = 0.16;
    const northWall = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_W + wallThick, WALL_H, wallThick),
      [wallSideMat, wallSideMat, wallSideMat, wallSideMat, wallMat, wallSideMat]
    );
    northWall.position.set(-wallThick / 2, WALL_H / 2, -ROOM_D / 2 - wallThick / 2);
    northWall.receiveShadow = true;
    wallsGroup.add(northWall);

    const trimMat = new THREE.MeshStandardMaterial({ color: '#d8d2c6', roughness: 0.72 });
    const northTrim = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.1, 0.022), trimMat);
    northTrim.position.set(0, 0.05, -ROOM_D / 2 + 0.011);
    wallsGroup.add(northTrim);

    const stonePanel = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, WALL_H - 0.16, 0.045),
      new THREE.MeshStandardMaterial({ map: stoneTex, roughness: 0.82, metalness: 0.06 })
    );
    stonePanel.position.set(-0.55, WALL_H / 2 - 0.04, -ROOM_D / 2 + 0.024);
    stonePanel.receiveShadow = true;
    wallsGroup.add(stonePanel);

    const slatMat = new THREE.MeshStandardMaterial({
      color: '#7a573b',
      roughness: 0.56,
      metalness: 0.04,
    });
    const slatFeltMat = new THREE.MeshStandardMaterial({ color: '#1b1917', roughness: 0.95 });

    const rightFelt = new THREE.Mesh(new THREE.BoxGeometry(2.35, WALL_H - 0.16, 0.018), slatFeltMat);
    rightFelt.position.set(1.24, WALL_H / 2 - 0.04, -ROOM_D / 2 + 0.01);
    wallsGroup.add(rightFelt);

    // 28 walnut acoustic slats rendered in 1 draw call via InstancedMesh
    const slatGeo = new THREE.BoxGeometry(0.036, WALL_H - 0.18, 0.036);
    const slatsInstanced = new THREE.InstancedMesh(slatGeo, slatMat, 28);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 28; i++) {
      dummy.position.set(0.14 + i * 0.082, WALL_H / 2 - 0.04, -ROOM_D / 2 + 0.032);
      dummy.updateMatrix();
      slatsInstanced.setMatrixAt(i, dummy.matrix);
    }
    slatsInstanced.instanceMatrix.needsUpdate = true;
    slatsInstanced.receiveShadow = true;
    wallsGroup.add(slatsInstanced);

    const soffit = new THREE.Mesh(
      new THREE.BoxGeometry(ROOM_W + wallThick, 0.14, 0.36),
      wallSideMat
    );
    soffit.position.set(-wallThick / 2, WALL_H - 0.05, -ROOM_D / 2 + 0.1);
    wallsGroup.add(soffit);

    const coveStripMat = new THREE.MeshStandardMaterial({
      color: '#fff1d6',
      emissive: '#ffbe6b',
      emissiveIntensity: 1.1,
      roughness: 0.25,
    });
    const coveStrip = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W - 0.3, 0.024, 0.035), coveStripMat);
    coveStrip.position.set(0, WALL_H - 0.125, -ROOM_D / 2 + 0.08);
    wallsGroup.add(coveStrip);

    // West Panoramic Window Wall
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

    const backPier = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, WALL_H, 0.72),
      [wallMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat]
    );
    backPier.position.set(-ROOM_W / 2 - wallThick / 2, WALL_H / 2, -ROOM_D / 2 + 0.36);
    backPier.castShadow = true;
    wallsGroup.add(backPier);

    const frontPier = new THREE.Mesh(
      new THREE.BoxGeometry(wallThick, WALL_H, 0.58),
      [wallMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat, wallSideMat]
    );
    frontPier.position.set(-ROOM_W / 2 - wallThick / 2, WALL_H / 2, ROOM_D / 2 - 0.29);
    frontPier.castShadow = true;
    wallsGroup.add(frontPier);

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

    // Brass floor lamp
    const lampGroup = new THREE.Group();
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#b89460',
      roughness: 0.28,
      metalness: 0.85,
    });
    const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.19, 0.025, 20), brassMat);
    lampBase.position.y = 0.0125;
    lampGroup.add(lampBase);

    const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 1.56, 12), brassMat);
    lampPole.position.y = 0.79;
    lampGroup.add(lampPole);

    const lampShadeMat = new THREE.MeshStandardMaterial({
      color: '#efe6d6',
      emissive: '#ffbf73',
      emissiveIntensity: 0.35,
      roughness: 0.82,
      side: THREE.DoubleSide,
    });
    const lampShade = new THREE.Mesh(
      new THREE.CylinderGeometry(0.19, 0.23, 0.34, 20, 1, true),
      lampShadeMat
    );
    lampShade.position.y = 1.55;
    lampGroup.add(lampShade);
    lampGroup.position.set(-2.32, 0, -1.78);
    roomGroup.add(lampGroup);

    // Woven wool rug
    const rugTex = createWovenRugTexture('#dfd7ca', '#c5baa7');
    const rugMesh = new THREE.Mesh(
      new THREE.BoxGeometry(3.85, 0.016, 2.95),
      new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.94, metalness: 0.0 })
    );
    rugMesh.position.set(0.05, 0.008, -0.2);
    rugMesh.receiveShadow = true;
    roomGroup.add(rugMesh);

    // Staggered loading of the 4 real catalog .GLB models + low-poly hit proxies
    const itemsRoot = new THREE.Group();
    roomGroup.add(itemsRoot);

    const hitProxies: THREE.Mesh[] = [];
    const hitProxyMat = new THREE.MeshBasicMaterial({ visible: false });

    interface MountedPiece {
      spec: ShowcasePieceSpec;
      product: Product;
      root: THREE.Group;
      settledCycle: number;
    }
    const mountedPieces: MountedPiece[] = [];
    const loader = new GLTFLoader();
    let cancelled = false;
    const maxAniso = Math.min(perf.maxAniso, renderer.capabilities.getMaxAnisotropy());
    const loadTimers: number[] = [];

    const loadPieceAtIndex = (index: number) => {
      if (cancelled || index >= SHOWCASE_PIECES.length) return;
      const spec = SHOWCASE_PIECES[index];
      const product = PRODUCTS.find((p) => p.id === spec.productId);
      if (!product) {
        loadPieceAtIndex(index + 1);
        return;
      }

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
              m.receiveShadow = perf.tier !== 'low';
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              mats.forEach((mat) => {
                if (mat) preparePhotorealMaterial(mat, maxAniso, isFabric);
              });
            }
          });

          const pieceRoot = new THREE.Group();
          pieceRoot.userData.productId = product.id;
          pieceRoot.add(wrap);

          const proxy = new THREE.Mesh(
            new THREE.BoxGeometry(
              Math.max(0.4, size.x),
              Math.max(0.35, size.y),
              Math.max(0.4, size.z)
            ),
            hitProxyMat
          );
          proxy.position.y = Math.max(0.35, size.y) / 2;
          proxy.userData.productId = product.id;
          pieceRoot.add(proxy);
          hitProxies.push(proxy);

          try {
            const shadow = buildContactShadow(wrap);
            pieceRoot.add(shadow);
          } catch {
            // ignore
          }

          pieceRoot.position.set(spec.x, 0, spec.z);
          pieceRoot.rotation.y = spec.rotY;
          itemsRoot.add(pieceRoot);

          mountedPieces.push({
            spec,
            product,
            root: pieceRoot,
            settledCycle: -1,
          });
          stateRef.current.shadowDirty = true;

          loadTimers.push(window.setTimeout(() => loadPieceAtIndex(index + 1), 90));
        },
        undefined,
        () => {
          loadTimers.push(window.setTimeout(() => loadPieceAtIndex(index + 1), 90));
        }
      );
    };

    loadTimers.push(window.setTimeout(() => loadPieceAtIndex(0), 60));

    // Optional direct click on a 3D piece -> opens its exact real-size phone camera card
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;

    const pickProductAt = (clientX: number, clientY: number): string | null => {
      if (hitProxies.length === 0) return null;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitProxies, false);
      if (hits.length > 0 && typeof hits[0].object.userData?.productId === 'string') {
        return hits[0].object.userData.productId as string;
      }
      return null;
    };

    const onPointerDown = (ev: PointerEvent) => {
      downX = ev.clientX;
      downY = ev.clientY;
    };

    const onPointerUp = (ev: PointerEvent) => {
      const dist = Math.hypot(ev.clientX - downX, ev.clientY - downY);
      if (dist > 8) return;
      const hitId = pickProductAt(ev.clientX, ev.clientY);
      if (hitId) {
        setSelectedProductId((prev) => (prev === hitId ? null : hitId));
      } else {
        setSelectedProductId(null);
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    let resizeRaf = 0;
    const ro = new ResizeObserver(() => {
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      resizeRaf = window.requestAnimationFrame(() => {
        if (!container || cancelled) return;
        const w = Math.max(1, container.clientWidth);
        const h = Math.max(1, container.clientHeight);
        const aspect = w / h;
        camera.aspect = aspect;
        camera.fov = aspect < 1.15 ? 58 : aspect < 1.48 ? 48 : 38;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      });
    });
    ro.observe(container);

    const initNow = performance.now();
    stateRef.current.loopOriginMs = initNow;
    let lastFrameMs = 0;
    let lastShadowBakeMs = 0;
    const minFrameDeltaMs = perf.targetFps < 60 ? 1000 / perf.targetFps : 0;
    let rafId = 0;

    const animate = () => {
      rafId = window.requestAnimationFrame(animate);
      const now = performance.now();

      if (!stateRef.current.isInView || !stateRef.current.isTabVisible) {
        return;
      }
      if (minFrameDeltaMs > 0 && now - lastFrameMs < minFrameDeltaMs) {
        return;
      }
      lastFrameMs = now;

      const totalSec = Math.max(0, (now - stateRef.current.loopOriginMs) / 1000);
      const cycleIndex = Math.floor(totalSec / T_LOOP_TOTAL);
      const loopT = totalSec % T_LOOP_TOTAL;
      const userBusy =
        now < stateRef.current.userOrbitingUntilMs || Boolean(stateRef.current.selectedProductId);

      // Determine active story step & progress bars (0-100% smoothly at 60fps with 0 React re-renders)
      let step: StoryStep = 'build';
      let p0 = 0;
      let p1 = 0;
      let p2 = 0;
      let revealPct = 0;
      let beamVisible = false;
      let photoZoom = 1;
      let desiredFloor: FloorFinish = 'oak';
      let isEvening = false;

      if (userBusy) {
        step = 'build';
        p0 = 100;
        p1 = 0;
        p2 = 0;
        revealPct = 0;
        beamVisible = false;
      } else if (loopT < T_BUILD_END) {
        step = 'build';
        p0 = (loopT / T_BUILD_END) * 100;
        desiredFloor = 'oak';
        isEvening = false;
      } else if (loopT < T_CUSTOMIZE_END) {
        step = 'customize';
        p0 = 100;
        const cT = (loopT - T_BUILD_END) / (T_CUSTOMIZE_END - T_BUILD_END);
        p1 = cT * 100;
        // Automatically showcase floor + evening lamp change so visitor sees it with ZERO clicks!
        if (cT < 0.34) {
          desiredFloor = 'walnut';
          isEvening = false;
        } else if (cT < 0.72) {
          desiredFloor = 'travertine';
          isEvening = true;
        } else {
          desiredFloor = 'oak';
          isEvening = false;
        }
      } else if (loopT < T_SCAN_END) {
        step = 'photoreal';
        p0 = 100;
        p1 = 100;
        const scanP = easeInOutCubic((loopT - T_CUSTOMIZE_END) / (T_SCAN_END - T_CUSTOMIZE_END));
        p2 = scanP * 22;
        revealPct = scanP * 100;
        beamVisible = scanP > 0.01 && scanP < 0.99;
        desiredFloor = 'oak';
        isEvening = false;
      } else if (loopT < T_PHOTO_END) {
        step = 'photoreal';
        p0 = 100;
        p1 = 100;
        const holdP = (loopT - T_SCAN_END) / (T_PHOTO_END - T_SCAN_END);
        p2 = 22 + holdP * 78;
        revealPct = 100;
        photoZoom = perf.prefersReducedMotion ? 1 : 1 + 0.016 * Math.sin(holdP * Math.PI);
      } else {
        step = 'photoreal';
        p0 = 100;
        p1 = 100;
        p2 = 100;
        const retP = easeInOutCubic((loopT - T_PHOTO_END) / (T_LOOP_TOTAL - T_PHOTO_END));
        revealPct = (1 - retP) * 100;
        beamVisible = retP > 0.02 && retP < 0.98;
      }

      if (step !== stateRef.current.lastStep) {
        stateRef.current.lastStep = step;
        setActiveStep(step);
      }

      const barVals = [p0, p1, p2];
      for (let i = 0; i < 3; i++) {
        const el = progressBarRefs.current[i];
        if (el) el.style.width = `${Math.max(0, Math.min(100, barVals[i])).toFixed(1)}%`;
      }

      // Swap PBR floor texture seamlessly with 0ms cache hit
      if (desiredFloor !== stateRef.current.activeFloor) {
        stateRef.current.activeFloor = desiredFloor;
        floorMat.map = floorTextures[desiredFloor];
        floorMat.roughness = FLOOR_SPECS[desiredFloor].roughness;
        floorMat.needsUpdate = true;
      }

      // Apply photorealistic reveal overlay & scanline beam
      const maskEl = photoMaskRef.current;
      if (maskEl) {
        if (revealPct <= 0.1) {
          maskEl.style.opacity = '0';
          maskEl.style.clipPath = 'inset(0 100% 0 0)';
        } else {
          maskEl.style.opacity = '1';
          maskEl.style.clipPath = `inset(0 ${(100 - revealPct).toFixed(2)}% 0 0)`;
        }
      }
      const imgEl = photoImgRef.current;
      if (imgEl && revealPct > 0.1) {
        imgEl.style.transform = `scale(${photoZoom.toFixed(4)})`;
      }
      const beamEl = scanBeamRef.current;
      if (beamEl) {
        beamEl.style.opacity = beamVisible ? '1' : '0';
        if (beamVisible) {
          beamEl.style.left = `${revealPct.toFixed(2)}%`;
        }
      }

      // Skip GPU WebGL render completely while the finished room photograph covers 100% of frame!
      if (revealPct >= 99.8) {
        return;
      }

      // Animate room & furniture building smoothly at the start of every loop cycle!
      const buildClock = userBusy ? 10 : loopT;
      const slabT = easeOutCubic(buildClock / 0.42);
      slabGroup.scale.set(0.94 + 0.06 * slabT, 1, 0.94 + 0.06 * slabT);
      slabGroup.position.y = (1 - slabT) * -0.25;

      const wallT = easeOutCubic((buildClock - 0.14) / 0.58);
      wallsGroup.scale.y = Math.max(0.001, wallT);
      wallsGroup.visible = wallT > 0.01;

      const rugT = easeOutCubic((buildClock - 0.42) / 0.36);
      rugMesh.scale.set(Math.max(0.001, rugT), 1, Math.max(0.001, rugT));
      rugMesh.visible = rugT > 0.01;

      const lampT = easeOutBack((buildClock - 0.65) / 0.45);
      lampGroup.scale.setScalar(Math.max(0.001, Math.min(1, lampT)));
      lampGroup.position.y = (1 - Math.min(1, Math.max(0, lampT))) * 0.55;
      lampGroup.visible = buildClock > 0.65;

      let anyMoving = wallT < 0.99 || lampT < 0.99;
      for (const mp of mountedPieces) {
        const rawT = (buildClock - mp.spec.dropDelaySec) / 0.55;
        const dropT = easeOutCubic(rawT);
        const scaleT = easeOutBack(rawT);
        mp.root.visible = rawT > 0;
        mp.root.position.y = (1 - dropT) * 0.95;
        mp.root.scale.setScalar(Math.max(0.001, Math.min(1, scaleT)));
        if (rawT < 1.05) {
          anyMoving = true;
        } else if (mp.settledCycle !== cycleIndex) {
          mp.settledCycle = cycleIndex;
          stateRef.current.shadowDirty = true;
        }
      }

      // Bake shadow map only while furniture drops (throttled ~90ms) -> 0ms shadow cost afterwards
      if ((anyMoving && now - lastShadowBakeMs > 90) || stateRef.current.shadowDirty) {
        renderer.shadowMap.needsUpdate = true;
        stateRef.current.shadowDirty = false;
        lastShadowBakeMs = now;
      }

      // Smooth Day <-> Evening lighting interpolation during Step 02
      const targetBg = isEvening ? bgEvening : bgDay;
      (scene.background as THREE.Color).lerp(targetBg, 0.08);
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.lerp(targetBg, 0.08);
      }
      hemi.intensity += ((isEvening ? 0.18 : perf.useEnvMap ? 0.92 : 1.15) - hemi.intensity) * 0.08;
      sun.intensity += ((isEvening ? 0.18 : 2.45) - sun.intensity) * 0.08;
      fill.intensity += ((isEvening ? 0.14 : 0.52) - fill.intensity) * 0.08;
      coveLight.intensity += ((isEvening ? 4.4 : 1.1) - coveLight.intensity) * 0.08;
      lampLight.intensity += ((isEvening ? 3.8 : 0.5) - lampLight.intensity) * 0.08;
      coveStripMat.emissiveIntensity += ((isEvening ? 3.2 : 1.1) - coveStripMat.emissiveIntensity) * 0.08;
      lampShadeMat.emissiveIntensity += ((isEvening ? 1.85 : 0.35) - lampShadeMat.emissiveIntensity) * 0.08;
      windowGlowMat.opacity += ((isEvening ? 0.03 : 0.16) - windowGlowMat.opacity) * 0.08;
      renderer.toneMappingExposure += ((isEvening ? 0.86 : 1.08) - renderer.toneMappingExposure) * 0.08;

      // Smooth open-corner sway, locking cleanly to the exact photo camera before Step 03 sweep
      if (!userBusy) {
        const alignForPhoto = loopT > T_CUSTOMIZE_END - 1.1;
        if (alignForPhoto || perf.prefersReducedMotion) {
          camera.position.lerp(stateRef.current.camGoalPos, 0.09);
          controls.target.lerp(stateRef.current.camGoalTarget, 0.1);
        } else {
          const swayAngle = 0.72 + Math.sin(loopT * 0.55) * 0.14;
          const radius = 7.36;
          camera.position.x += (Math.sin(swayAngle) * radius - camera.position.x) * 0.035;
          camera.position.y += (3.65 + Math.sin(loopT * 0.4) * 0.08 - camera.position.y) * 0.035;
          camera.position.z += (Math.cos(swayAngle) * radius - camera.position.z) * 0.035;
          controls.target.lerp(stateRef.current.camGoalTarget, 0.08);
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelled = true;
      loadTimers.forEach((t) => window.clearTimeout(t));
      if (resizeRaf) window.cancelAnimationFrame(resizeRaf);
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      envTex?.dispose();
      pmrem?.dispose();
      renderer.dispose();
    };
  }, [perf]);

  const currentStory = STORY_STEPS.find((s) => s.id === activeStep) || STORY_STEPS[0];

  return (
    <section
      ref={sectionRef}
      id="hero-vitrin"
      className="relative w-full bg-[#121210] text-white border-b border-stone-800 overflow-hidden"
    >
      {/* TAM EKRAN KENDİLİĞİNDEN AKAN GÖRSEL DÖNGÜ SAHNESİ (Sıfır Buton Kalabalığı!) */}
      <div className="relative w-full h-[46svh] min-h-[300px] max-h-[430px] sm:h-[52svh] sm:max-h-[540px] lg:h-[calc(100svh-4rem)] lg:min-h-[600px] lg:max-h-[820px] bg-[#151513] overflow-hidden">
        {webglFallback ? (
          <img
            src="/showcase/hero-live3d-vray.jpg"
            alt="Evinizin yeni halinin gerçek fotoğraf gibi görünümü"
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
        ) : (
          <div
            ref={mountRef}
            aria-label="Kendiliğinden kurulan ve gerçek fotoğrafa dönüşen oda sahnesi"
            className="absolute inset-0 w-full h-full"
          />
        )}

        {/* Adım 03: Gerçek Fotoğraf Gibi Bitmiş Hali (Kendiliğinden Akar, Tıklama Gerektirmez) */}
        <div
          ref={photoMaskRef}
          style={{
            opacity: 0,
            clipPath: 'inset(0 100% 0 0)',
            pointerEvents: 'none',
            touchAction: 'pan-y',
          }}
          className="absolute inset-0 z-10 bg-[#151513] overflow-hidden"
        >
          <img
            ref={photoImgRef}
            src="/showcase/hero-live3d-vray.jpg"
            alt="Tasarımın gerçek fotoğraf gibi bitmiş hali"
            decoding="async"
            className="w-full h-full object-cover object-center select-none will-change-transform"
          />
        </div>

        {/* Sıcak Işık Tarama Çizgisi */}
        <div
          ref={scanBeamRef}
          style={{ opacity: 0, left: '0%' }}
          className="absolute inset-y-0 z-[15] w-20 -translate-x-1/2 pointer-events-none transition-opacity duration-150"
        >
          <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-[#fff4de] shadow-[0_0_20px_3px_rgba(255,212,138,0.9)]" />
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-amber-200/30 to-transparent" />
        </div>

        {/* MASAÜSTÜ & YATAY iPAD / TV (lg+): Sade, Herkesin Anlayacağı Hikâye & Yönlendirme */}
        <div className="hidden lg:flex absolute top-7 left-8 xl:left-10 right-8 xl:right-10 z-20 items-start justify-between gap-6 pointer-events-none">
          <div className="max-w-[430px] space-y-3.5 p-6 bg-[#0e0e0d]/90 border border-white/15 shadow-2xl pointer-events-auto">
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#e2c297]">
              Evini ve Mobilyanı Önceden Gör
            </p>
            <h1 className="font-condensed text-[48px] xl:text-[56px] font-extrabold uppercase tracking-[-0.01em] leading-[0.92] text-white">
              EVİNİN YENİ HALİNİ
              <br />
              BAŞLAMADAN ÖNCE GÖR.
            </h1>
            <p className="text-xs xl:text-[13px] text-stone-200 leading-relaxed">
              Hiçbir teknik bilgin olmasa bile odanın fotoğrafını yükle; duvar boyasını, parkeyi ve
              mobilyaları ekranda dene. Beğendiğin koltuğu telefon kameranla kendi salonunda gerçek
              boyutunda gör.
            </p>
            <div className="flex items-center gap-4 pt-1">
              <a
                href="/mimari"
                className="px-5 py-3 bg-[#d14933] hover:bg-[#e1553e] text-white text-xs font-bold uppercase tracking-[0.12em] inline-flex items-center gap-2 transition whitespace-nowrap shadow-lg"
              >
                <span>Odanı Tasarlamaya Başla</span>
                <ArrowRight className="w-4 h-4" />
              </a>
              <a
                href="#katalog"
                className="text-xs font-semibold text-stone-200 hover:text-white underline underline-offset-4 whitespace-nowrap transition"
              >
                Mobilyaları Gör
              </a>
            </div>
          </div>

          {/* Tıklanan Gerçek Mobilya Varsa Sade Kartı (Zorunlu Değil, Sadece Merak Edip Tıklayana) */}
          {selectedProduct && (
            <div className="w-80 bg-[#0e0e0d]/95 border border-white/20 p-4 space-y-3 shadow-2xl pointer-events-auto">
              <div className="flex items-start gap-3">
                {selectedProduct.thumbUrl && (
                  <img
                    src={selectedProduct.thumbUrl}
                    alt={selectedProduct.name}
                    className="w-16 h-16 object-cover border border-white/15 shrink-0"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#e2c297]">
                    Gerçek Ölçülü Ürün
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
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onStartLiveAR(selectedProduct.id)}
                  className="py-2.5 px-3 bg-white hover:bg-[#efe9df] text-stone-950 text-[11px] font-bold inline-flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Evinde Gör</span>
                </button>
                <button
                  type="button"
                  onClick={() => onStartPlanner(selectedProduct.id)}
                  className="py-2.5 px-3 border border-white/30 hover:border-white text-white text-[11px] font-semibold transition whitespace-nowrap"
                >
                  Odada Dene
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ALT OTOMATİK HİKÂYE ÇUBUĞU (Hiçbir Şeye Basmadan Sadece İzleyip Anlama Rehberi) */}
        <div className="hidden lg:block absolute inset-x-0 bottom-5 px-8 xl:px-10 z-20 pointer-events-none">
          <div className="max-w-3xl bg-[#0e0e0d]/90 border border-white/15 px-5 py-3.5 space-y-2.5">
            <div className="grid grid-cols-3 gap-4">
              {STORY_STEPS.map((st, idx) => {
                const isActive = activeStep === st.id;
                return (
                  <div key={st.id} className="space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[11px] font-mono">
                      <span className={isActive ? 'text-[#e86f4c] font-bold' : 'text-stone-500'}>
                        {st.no}
                      </span>
                      <span className={isActive ? 'text-white font-semibold' : 'text-stone-400'}>
                        {st.shortLabel}
                      </span>
                    </div>
                    <div className="h-[2px] w-full bg-white/15 overflow-hidden">
                      <div
                        ref={(el) => {
                          progressBarRefs.current[idx] = el;
                        }}
                        style={{ width: '0%' }}
                        className="h-full bg-[#e86f4c]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-stone-200">{currentStory.caption}</p>
          </div>
        </div>

        {/* TELEFON & DİKEY iPAD ÜST KÜÇÜK ADIM GÖSTERGESİ (Tıklama Yok, Saf İzleme) */}
        <div className="lg:hidden absolute top-3 left-3 right-3 z-20 pointer-events-none">
          <div className="inline-flex items-center gap-2 bg-[#0e0e0d]/90 border border-white/15 px-3 py-1.5 text-[11px] font-mono">
            <span className="w-1.5 h-1.5 rounded-full bg-[#e86f4c]" />
            <span className="text-[#e2c297]">{currentStory.no}</span>
            <span className="text-white font-semibold">{currentStory.shortLabel}</span>
          </div>
        </div>
      </div>

      {/* TELEFON & DİKEY iPAD AÇIKLAMA & YÖNLENDİRME ALANI (Sıfır Jargon, Net Yönlendirme) */}
      <div className="lg:hidden bg-[#111110] border-t border-white/10 px-4 sm:px-6 py-5 space-y-4">
        {/* 3'lü Otomatik İlerleme Çizgisi */}
        <div className="grid grid-cols-3 gap-2">
          {STORY_STEPS.map((st) => {
            const isActive = activeStep === st.id;
            return (
              <div
                key={`mob-st-${st.id}`}
                className={`border-t-2 pt-1.5 text-[10px] font-mono transition ${
                  isActive ? 'border-[#e86f4c] text-white font-semibold' : 'border-white/15 text-stone-500'
                }`}
              >
                {st.no} · {st.shortLabel}
              </div>
            );
          })}
        </div>

        <div className="space-y-2">
          <h1 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase leading-[0.94] text-white">
            EVİNİN YENİ HALİNİ BAŞLAMADAN ÖNCE GÖR.
          </h1>
          <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
            {currentStory.caption}
          </p>
        </div>

        {selectedProduct && (
          <div className="flex items-center gap-3 p-3 bg-white/[0.05] border border-white/15">
            {selectedProduct.thumbUrl && (
              <img
                src={selectedProduct.thumbUrl}
                alt={selectedProduct.name}
                className="w-14 h-14 object-cover border border-white/15 shrink-0"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-bold text-white truncate">{selectedProduct.name}</p>
              <p className="text-[10px] font-mono text-stone-400">{selectedProduct.dimensionsCm}</p>
              <button
                type="button"
                onClick={() => onStartLiveAR(selectedProduct.id)}
                className="px-3 py-1 bg-white text-stone-950 text-[10px] font-bold"
              >
                Telefon Kamerasıyla Evinde Gör
              </button>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5">
          <a
            href="/mimari"
            className="py-3 bg-[#d14933] text-white text-xs font-bold uppercase tracking-wider text-center"
          >
            Odanı Tasarla
          </a>
          <a
            href="#katalog"
            className="py-3 border border-white/25 text-white text-xs font-bold uppercase tracking-wider text-center"
          >
            Mobilyaları Gör
          </a>
        </div>
      </div>

      {/* ALT 3 NET YÖNLENDİRME KARTI (Hiç Bilmeyen Birine Ne Yapacağını 1 Bakışta Gösterir) */}
      <div className="bg-[#0b0b0a] border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-6">
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-stone-400 mb-3">
            Ne yapmak istersin? Aşağıdan seçip hemen başla
          </p>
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
                  Kendi Odanı Tasarla
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Odanın fotoğrafını veya beğendiğin bir örnek fotoğrafı yükle; duvar boyasını,
                  parkeyi ve eşyaları değiştirip evinin bitmiş halini gör.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Odanı Tasarlamaya Başla</span>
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
                  Mobilyayı Evinde Gör
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Hiçbir uygulama indirmeden telefonunun kamerasını aç; koltuk, masa ya da
                  sandalyeyi kendi salonunda gerçek boyutunda yerleştirip bak.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Telefon Kamerasıyla Dene</span>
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
                  Kendi Mobilyanı Ekle
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Mobilya mağazan veya atölyen varsa sadece ürün fotoğrafını yükle; müşterilerin
                  QR kod okutup o ürünü kendi evinde canlı denesin.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Mobilya Yükle</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
