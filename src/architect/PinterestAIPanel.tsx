import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  BookmarkPlus,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Crop,
  Download,
  Image as ImageIcon,
  Layers,
  Loader2,
  MousePointerClick,
  Palette,
  Plus,
  QrCode,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { findOpenSpawnPosition, type OBB2D } from '../lib/collision2d';
import { normalizeRoomPhoto } from '../lib/roomRendering';
import { generateFurniture3DServerless, fetchProduct3DConfig } from '../lib/product3dClient';
import { getMembershipState } from '../lib/membership';
import { getPublicOrigin } from '../lib/server';
import { NumericInput } from './NumericInput';
import {
  analyzePinterestRoom,
  cropBoxFromDataUrl,
  cropRawTightDataUrl,
  fetchPinterestConfig,
  generatePhotorealRender,
  getSavedGeminiKey,
  identifyCroppedPinterestObject,
  isGeminiQuotaZeroError,
  isValidHexColor,
  isolatePinterestObject,
  resolvePinterestArchetype,
  sampleDominantHexFromDataUrl,
  verifyAndRefinePinterestRoom,
  type PinterestDetectedObject,
  type PinterestRoomStyle,
  type PinterestServerConfig,
} from './pinterestClient';
import {
  applyArchitecturalRelationships,
  applyVisualCritiqueFixes,
  getRoomDoorOpenings,
  getRoomExteriorWalls,
  getRoomWindowOpenings,
  orientPinterestLayoutForRoom,
  resolveMezzaninePlan,
  type SolverWindowSpec,
  type VisualRefineRoomFix,
} from './layoutSolver';
import {
  WALL_LABELS,
  getMainRoomName,
  getMezzanineBounds,
  type ArchMezzanine,
  type ArchPlacedObject,
  type ArchRoomProject,
  type FloorMaterialKind,
  type MezzanineBounds,
  type ParametricFurnitureKind,
  type RoomKind,
  type WallId,
  type WallPattern,
} from './types';

export interface PinterestMaterialEntry {
  id: string;
  sourcePhotoId: string;
  sourceLabel: string;
  kind: 'wall' | 'accentWall' | 'floor' | 'curtain';
  label: string;
  colorHex: string;
  wallPattern?: WallPattern;
  floorMaterial?: FloorMaterialKind;
}

interface PinterestSourcePhoto {
  id: string;
  index: number;
  dataUrl: string;
  style: PinterestRoomStyle | null;
  analyzed: boolean;
}

type PoolDetectedItem = PinterestDetectedObject & {
  sourcePhotoId?: string;
  sourcePhotoIndex?: number;
};

const FLOOR_LABELS_TR: Record<FloorMaterialKind, string> = {
  herringbone_oak: 'Balıksırtı Meşe',
  plank_oak: 'Doğal Meşe Parke',
  plank_walnut: 'Ceviz Parke',
  travertine: 'Traverten Taş',
  marble: 'Doğal Mermer',
  microcement: 'Mikrosement',
  terrazzo: 'Terrazzo',
};

const WALL_PATTERN_LABELS_TR: Record<WallPattern, string> = {
  smooth: 'Düz Mat Boya',
  slats: 'Ahşap Çıta Panel',
  boiserie: 'Çerçeve / Boiserie',
  marble: 'Mermer Kaplama',
  concrete: 'Brüt Beton',
  stone: 'Doğal Taş',
  wallpaper: 'Duvar Kağıdı',
  mirror: 'Dekoratif Ayna',
};

function buildMaterialEntriesFromStyle(
  photoId: string,
  sourceLabel: string,
  style: PinterestRoomStyle
): PinterestMaterialEntry[] {
  const entries: PinterestMaterialEntry[] = [];
  if (isValidHexColor(style.wallColorHex)) {
    entries.push({
      id: `${photoId}-mat-wall`,
      sourcePhotoId: photoId,
      sourceLabel,
      kind: 'wall',
      label: `Duvar Boyası (${style.styleNameTr})`,
      colorHex: style.wallColorHex,
      wallPattern: 'smooth',
    });
  }
  if (isValidHexColor(style.accentWallColorHex) || (style.wallPattern && style.wallPattern !== 'smooth')) {
    const pat = style.wallPattern || 'slats';
    entries.push({
      id: `${photoId}-mat-accent`,
      sourcePhotoId: photoId,
      sourceLabel,
      kind: 'accentWall',
      label: `Vurgu Duvar · ${WALL_PATTERN_LABELS_TR[pat] || 'Panel'}`,
      colorHex: isValidHexColor(style.accentWallColorHex) ? style.accentWallColorHex : style.wallColorHex || '#b9936c',
      wallPattern: pat,
    });
  }
  if (isValidHexColor(style.floorTintHex) || style.floorMaterial) {
    const fm = style.floorMaterial || 'herringbone_oak';
    entries.push({
      id: `${photoId}-mat-floor`,
      sourcePhotoId: photoId,
      sourceLabel,
      kind: 'floor',
      label: `Zemin · ${FLOOR_LABELS_TR[fm] || 'Parke'}`,
      colorHex: isValidHexColor(style.floorTintHex) ? style.floorTintHex : '#c5a57d',
      floorMaterial: fm,
    });
  }
  if (isValidHexColor(style.curtainColorHex)) {
    entries.push({
      id: `${photoId}-mat-curtain`,
      sourcePhotoId: photoId,
      sourceLabel,
      kind: 'curtain',
      label: 'Perde Kumaşı',
      colorHex: style.curtainColorHex,
    });
  }
  return entries;
}

interface Props {
  project: ArchRoomProject;
  activeTargetRoomId?: string;
  /** Incremented whenever the user clicks "Tümünü Sil & Baştan Başla" so stale detected items/photos never linger */
  resetSignal?: number;
  /** Present when the user scanned the PC QR code (?kamera=cam-...) to shoot room photos on their phone */
  incomingCameraSession?: string | null;
  onTargetRoomChange?: (roomId: string) => void;
  onQuickCreateRoom?: (kind: RoomKind) => string | undefined;
  onApplySingleMaterial?: (mat: PinterestMaterialEntry, targetRoomId?: string) => void;
  onApplyRoomStyle: (style: PinterestRoomStyle, targetRoomId?: string) => void;
  onApplyPinterestScene: (
    objects: ArchPlacedObject[],
    style: PinterestRoomStyle | null,
    replaceExisting: boolean,
    targetRoomId?: string
  ) => void;
  onRefinePinterestScene?: (
    objects: ArchPlacedObject[],
    roomFixes: VisualRefineRoomFix | null,
    targetRoomId?: string
  ) => void;
  onAddGeneratedObject: (obj: ArchPlacedObject) => void;
  onSelectObjectInRoom: (objId: string) => void;
  onRemoveObjectInRoom: (objId: string) => void;
  onSaveToCatalog?: (obj: ArchPlacedObject, thumbDataUrl?: string) => Promise<boolean>;
  onCaptureViewport: () => string | null;
  onOpenRenderStudio?: (opts?: {
    roomId?: string;
    angle?: 'current' | 'corner' | 'eye';
    referencePhoto?: { id: string; label: string; dataUrl: string };
    autoStart?: boolean;
  }) => void;
  onSceneReadyForRender?: (info: {
    photoId: string;
    photoIndex: number;
    photoDataUrl: string;
    roomId: string;
    roomName: string;
    itemCount: number;
  }) => void;
  onToast: (msg: string) => void;
}

const FOCUS_PROMPT_PRESETS: Array<{ label: string; prompt: string }> = [
  { label: 'Tüm Oda', prompt: '' },
  {
    label: 'Sadece Ana Mobilyalar',
    prompt:
      'Sadece ana mobilyaları (koltuk, sehpa, masa, dolap, gardırop, yatak, TV ünitesi) modelle; çiçek, vazo, çerçeve, tablo, küçük lamba ve halı gibi aksesuarları kesinlikle modelleme.',
  },
  {
    label: 'Sadece Masa / Sehpa',
    prompt:
      'Fotoğraftaki sadece ana sehpa veya masayı modelle; üstündeki çiçek, vazo, lamba, çerçeve ve altındaki halıyı kesinlikle alma.',
  },
  {
    label: 'Sadece Dolap / Ünite',
    prompt:
      'Sadece dolap, gardırop, kitaplık veya TV ünitesini modelle; etraftaki küçük dekorları, bitkileri, tabloları ve halıyı alma.',
  },
];

interface ItemJobState {
  selected: boolean;
  status: 'idle' | 'isolating' | 'modeling' | 'done' | 'error';
  cropPreviewUrl?: string;
  rawCropUrl?: string;
  studioPreviewUrl?: string;
  usedDirectCrop?: boolean;
  progressText?: string;
  errorMsg?: string;
}

interface DraftBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const BOX_COLORS = [
  '#0f172a',
  '#b45309',
  '#0369a1',
  '#15803d',
  '#7c2d12',
  '#4f46e5',
  '#be123c',
  '#0f766e',
  '#6d28d9',
  '#c2410c',
];

const DEFAULT_COLORS_BY_ARCHETYPE: Partial<Record<ParametricFurnitureKind, { c1: string; c2: string }>> = {
  sofa: { c1: '#c8bfb1', c2: '#5d534a' },
  armchair: { c1: '#495a46', c2: '#e4ddd0' },
  coffee_table_round: { c1: '#232325', c2: '#1a1a1c' },
  coffee_table_rect: { c1: '#b99672', c2: '#252527' },
  dining_table: { c1: '#8b684c', c2: '#262524' },
  dining_chair: { c1: '#cfc5b6', c2: '#2d2b29' },
  desk: { c1: '#c5a27a', c2: '#4d5748' },
  office_chair: { c1: '#a25d32', c2: '#222224' },
  vanity_table: { c1: '#53614d', c2: '#3c4638' },
  bed_frame: { c1: '#4c5942', c2: '#ece7dd' },
  nightstand: { c1: '#232325', c2: '#9a7e56' },
  wardrobe: { c1: '#e6e1d7', c2: '#282726' },
  bookshelf: { c1: '#252527', c2: '#b8946e' },
  sideboard: { c1: '#56614d', c2: '#2b2b2b' },
  console_table: { c1: '#7d5d42', c2: '#262626' },
  tv_baza: { c1: '#e6e2da', c2: '#232325' },
  tv_wall_unit: { c1: '#b9936c', c2: '#222224' },
  wall_tv: { c1: '#141518', c2: '#090a0d' },
  wall_shelf: { c1: '#7c5538', c2: '#252423' },
  linear_fireplace: { c1: '#e8e4dc', c2: '#1f1f21' },
  fireplace_marble: { c1: '#eae6de', c2: '#232220' },
  decorative_vase: { c1: '#e6e0d5', c2: '#4d6647' },
  potted_plant: { c1: '#4b6343', c2: '#373532' },
  chandelier: { c1: '#c4a265', c2: '#ffefc8' },
  floor_lamp: { c1: '#232325', c2: '#f3e8d4' },
  table_lamp: { c1: '#202022', c2: '#fff2d6' },
  rug_custom: { c1: '#ddd4c4', c2: '#2b2a28' },
  wall_mirror: { c1: '#222224', c2: '#dbe4ed' },
  wall_art: { c1: '#222224', c2: '#ece8df' },
  ottoman: { c1: '#ddd5c7', c2: '#4a453e' },
  stairs: { c1: '#c3a27a', c2: '#242426' },
  ac_unit: { c1: '#f4f3ef', c2: '#2b2b2b' },
  kitchen_counter: { c1: '#f2f0ec', c2: '#c9aa84' },
  kitchen_upper_cabinet: { c1: '#8e8983', c2: '#5c5853' },
  kitchen_island: { c1: '#95908a', c2: '#807b75' },
  kitchen_pantry: { c1: '#2a2928', c2: '#dcd6cc' },
  range_hood: { c1: '#202226', c2: '#cfd4dc' },
  built_in_oven: { c1: '#8d8882', c2: '#cfd4dc' },
  dishwasher: { c1: '#d0d4da', c2: '#24262b' },
  bar_stool: { c1: '#f2f0eb', c2: '#d5d9df' },
  kitchen_appliance: { c1: '#eceae4', c2: '#1f2023' },
  fridge: { c1: '#8d8882', c2: '#5a5753' },
  toilet_wc: { c1: '#f7f6f2', c2: '#cfd4da' },
  bathroom_vanity: { c1: '#6e6a64', c2: '#cfd4da' },
  sink_faucet: { c1: '#f7f6f2', c2: '#242528' },
  shower_cabin: { c1: '#232426', c2: '#cfd4da' },
  shower_set: { c1: '#242528', c2: '#cfd4da' },
  bathtub: { c1: '#f7f6f2', c2: '#242528' },
  towel_warmer: { c1: '#27292c', c2: '#ebe5da' },
  bathroom_mirror: { c1: '#242528', c2: '#ffefc8' },
  bathroom_shelf: { c1: '#b6906a', c2: '#f2eee7' },
  laundry_basket: { c1: '#c6b194', c2: '#f2efe9' },
  washer: { c1: '#f2f1ed', c2: '#2b2d31' },
  l_sofa: { c1: '#cbc3b6', c2: '#2c2926' },
  dresser: { c1: '#d9d2c7', c2: '#2a2927' },
  coat_rack: { c1: '#b48c62', c2: '#edeae3' },
  dining_bench: { c1: '#c9b8a3', c2: '#4e3b2c' },
  wall_sconce: { c1: '#c6a260', c2: '#fff5e0' },
  wall_clock: { c1: '#1e1f22', c2: '#f7f5f0' },
  radiator: { c1: '#f3f3f1', c2: '#cfd4dc' },
  window_seat_bench: { c1: '#1e3148', c2: '#d8cbba' },
  throw_pillow: { c1: '#d9d3c7', c2: '#32455c' },
  built_in_bookcase: { c1: '#1e3148', c2: '#9a7a56' },
  upper_bookcase: { c1: '#1e3148', c2: '#9a7a56' },
  arched_niche: { c1: '#1e3148', c2: '#ffefc8' },
  storage_basket: { c1: '#b68c5a', c2: '#7d5c36' },
  corner_wardrobe: { c1: '#cf7c89', c2: '#202124' },
  book_stack: { c1: '#2c475e', c2: '#c7a36a' },
  shoe_bench: { c1: '#9b744d', c2: '#dcd4c6' },
  bunk_bed: { c1: '#b68f64', c2: '#f2efe9' },
  crib: { c1: '#d8bfa0', c2: '#f6f4ef' },
  hanging_chair: { c1: '#c29b6c', c2: '#242528' },
};

interface WallSlot {
  along: number;
  halfW: number;
  y0: number;
  y1: number;
}

const WALL_BACKED_KINDS = new Set<ParametricFurnitureKind>([
  'wall_art',
  'wall_mirror',
  'bathroom_mirror',
  'wall_clock',
  'wall_sconce',
  'radiator',
  'wall_tv',
  'wall_shelf',
  'fireplace_marble',
  'linear_fireplace',
  'tv_wall_unit',
  'tv_baza',
  'wardrobe',
  'corner_wardrobe',
  'dresser',
  'coat_rack',
  'bookshelf',
  'built_in_bookcase',
  'upper_bookcase',
  'arched_niche',
  'window_seat_bench',
  'shoe_bench',
  'bunk_bed',
  'crib',
  'sideboard',
  'console_table',
  'vanity_table',
  'ac_unit',
  'kitchen_counter',
  'kitchen_upper_cabinet',
  'kitchen_pantry',
  'range_hood',
  'built_in_oven',
  'dishwasher',
  'fridge',
  'toilet_wc',
  'bathroom_vanity',
  'shower_cabin',
  'shower_set',
  'towel_warmer',
  'bathroom_shelf',
  'washer',
]);

/** Floor furniture that snaps flush to its wall whenever AI assigns a specific wall (never left floating sideways!) */
const WALL_ANCHORABLE_FLOOR_KINDS = new Set<ParametricFurnitureKind>([
  'bed_frame',
  'sofa',
  'l_sofa',
  'desk',
  'nightstand',
  'bathtub',
]);

function isTouchMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const coarseNoHover =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse) and (hover: none)').matches;
  return uaMobile || coarseNoHover;
}

function createCameraSessionId(): string {
  try {
    const arr = new Uint8Array(6);
    crypto.getRandomValues(arr);
    const hex = Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
    return `cam-${hex}`;
  } catch {
    return `cam-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
  }
}

export const PinterestAIPanel: React.FC<Props> = ({
  project,
  activeTargetRoomId,
  resetSignal = 0,
  incomingCameraSession = null,
  onTargetRoomChange,
  onQuickCreateRoom,
  onApplySingleMaterial,
  onApplyRoomStyle,
  onApplyPinterestScene,
  onRefinePinterestScene,
  onAddGeneratedObject,
  onSelectObjectInRoom,
  onRemoveObjectInRoom,
  onSaveToCatalog,
  onCaptureViewport,
  onOpenRenderStudio,
  onSceneReadyForRender,
  onToast,
}) => {
  const [serverCfg, setServerCfg] = useState<PinterestServerConfig>({
    geminiConfigured: true,
    runpodConfigured: false,
    visionModel: 'gemini-3.5-flash',
    imageModel: 'gemini-3.1-flash-lite-image',
  });
  const [runpodReady, setRunpodReady] = useState(false);
  const [geminiKey] = useState(() => getSavedGeminiKey());

  // Multi-photo cumulative Pinterest inspiration & material pool!
  const [photos, setPhotos] = useState<PinterestSourcePhoto[]>([]);
  const photosLenRef = useRef<number>(0);
  photosLenRef.current = photos.length;
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const nextPhotoNumRef = useRef(1);

  // PC <-> Phone QR Camera Bridge state
  const [cameraQrOpen, setCameraQrOpen] = useState(false);
  const [cameraQrSessionId, setCameraQrSessionId] = useState<string>(() => createCameraSessionId());
  const [cameraQrCopied, setCameraQrCopied] = useState(false);
  const [cameraQrReceivedCount, setCameraQrReceivedCount] = useState(0);
  const [cameraQrSyncOnline, setCameraQrSyncOnline] = useState<'checking' | 'live' | 'direct'>('checking');
  const seenRemotePhotoIdsRef = useRef<Set<string>>(new Set());
  const directCameraInputRef = useRef<HTMLInputElement | null>(null);
  const pcFallbackFileInputRef = useRef<HTMLInputElement | null>(null);

  // Mobile sheet shown when user enters /mimari?kamera=... by scanning PC QR
  const [mobileCaptureOpen, setMobileCaptureOpen] = useState<boolean>(() => Boolean(incomingCameraSession));
  const [mobileUploading, setMobileUploading] = useState(false);
  const [mobileSentCount, setMobileSentCount] = useState(0);
  const [mobileSyncState, setMobileSyncState] = useState<'idle' | 'sent' | 'local_only'>('idle');
  const [mobileLastPreview, setMobileLastPreview] = useState<string | null>(null);
  const [materialPool, setMaterialPool] = useState<PinterestMaterialEntry[]>([]);
  const [poolFilter, setPoolFilter] = useState<'all' | string>('all');
  const [showAddMaterialForm, setShowAddMaterialForm] = useState(false);
  const [customMatKind, setCustomMatKind] = useState<PinterestMaterialEntry['kind']>('accentWall');
  const [customMatName, setCustomMatName] = useState('');
  const [customMatHex, setCustomMatHex] = useState('#b89268');
  const [customMatWallPat, setCustomMatWallPat] = useState<WallPattern>('slats');
  const [customMatFloor, setCustomMatFloor] = useState<FloorMaterialKind>('herringbone_oak');

  const activePhoto = photos.find((p) => p.id === activePhotoId) || photos[photos.length - 1] || null;
  const photoDataUrl = activePhoto?.dataUrl || null;
  const roomStyle = activePhoto?.style || null;

  const [userFocusPrompt, setUserFocusPrompt] = useState<string>('');
  const [targetRoomId, setTargetRoomId] = useState<string>(activeTargetRoomId || 'main');
  const [showQuickRoomPicker, setShowQuickRoomPicker] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [refining, setRefining] = useState(false);
  const lastResetSignalRef = useRef<number>(resetSignal);
  useEffect(() => {
    if (resetSignal > 0 && resetSignal !== lastResetSignalRef.current) {
      lastResetSignalRef.current = resetSignal;
      setPhotos([]);
      setActivePhotoId(null);
      setDetected([]);
      setMaterialPool([]);
      setJobs({});
      setPoolFilter('all');
      setUserFocusPrompt('');
      setQaResult(null);
      bestQaRef.current = null;
      setDrawMode('off');
      setDraftBox(null);
      setStatusBanner(null);
      setPanelTab('setup');
      nextPhotoNumRef.current = 1;
    }
  }, [resetSignal]);
  // Default FALSE: first scan & show EVERY detected item in the interactive "Hangilerini Odaya Ekleyeyim?" checklist so user chooses exactly what to include/exclude!
  const [autoPopulateOnAnalyze, setAutoPopulateOnAnalyze] = useState(false);
  const [applyRoomStyleOnBuild, setApplyRoomStyleOnBuild] = useState(true);
  // Default TRUE so analyzing a new full-room photo cleanly replaces ONLY the target room's old furniture & wall panels
  // (adjacent rooms stay 100% untouched!). Users can still pick "Mevcut Odaya Ekle" or type a partial focus prompt to append.
  const [replaceExistingOnBuild, setReplaceExistingOnBuild] = useState(true);
  const [autoVerifyAfterBuild, setAutoVerifyAfterBuild] = useState(true);
  const [qaResult, setQaResult] = useState<{
    matchScore: number;
    critiqueTr: string;
    fixedCount: number;
    addedCount: number;
    model: string;
    passesRun?: number;
  } | null>(null);
  // Monotonic best-state memory so iterative verification can NEVER drop a score backwards (e.g. 52% -> 28%)!
  const bestQaRef = useRef<{
    score: number;
    objects: ArchPlacedObject[];
    roomFixes: VisualRefineRoomFix | null;
    critiqueTr: string;
    model: string;
    photoSig: string;
  } | null>(null);
  const [savingCatalogId, setSavingCatalogId] = useState<string | null>(null);
  const [savedCatalogIds, setSavedCatalogIds] = useState<Record<string, boolean>>({});
  const [detected, setDetected] = useState<PoolDetectedItem[]>([]);
  const [jobs, setJobs] = useState<Record<string, ItemJobState>>({});
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [heroUpgrading, setHeroUpgrading] = useState<{ done: number; total: number } | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const geminiImageQuotaBlockedRef = useRef(false);

  const getPhotoUrlForItem = (item: PoolDetectedItem): string | null =>
    (item.sourcePhotoId ? photos.find((p) => p.id === item.sourcePhotoId)?.dataUrl : null) || photoDataUrl;

  // Auto-sync target room when user selects an adjacent room in 3D or sidebar
  useEffect(() => {
    if (activeTargetRoomId) {
      const exists =
        activeTargetRoomId === 'main' ||
        (project.adjacentRooms || []).some((r) => r.id === activeTargetRoomId);
      if (exists) setTargetRoomId(activeTargetRoomId);
    }
  }, [activeTargetRoomId, project.adjacentRooms]);

  // If the selected targetRoomId was deleted, fall back cleanly to 'main'
  useEffect(() => {
    if (targetRoomId !== 'main' && !(project.adjacentRooms || []).some((r) => r.id === targetRoomId)) {
      setTargetRoomId('main');
    }
  }, [targetRoomId, project.adjacentRooms]);

  const getTargetRoomRect = (rid = targetRoomId) => {
    if (rid !== 'main') {
      const adj = (project.adjacentRooms || []).find((r) => r.id === rid);
      if (adj) {
        return {
          id: adj.id,
          name: adj.name,
          cx: adj.centerXM,
          cz: adj.centerZM,
          w: adj.widthM,
          d: adj.depthM,
          isMain: false,
        };
      }
    }
    return {
      id: 'main',
      name: getMainRoomName(project),
      cx: 0,
      cz: 0,
      w: project.widthM,
      d: project.depthM,
      isMain: true,
    };
  };

  const isObjInRoomRect = (o: ArchPlacedObject, r: { cx: number; cz: number; w: number; d: number }) =>
    o.x >= r.cx - r.w * 0.5 - 0.1 &&
    o.x <= r.cx + r.w * 0.5 + 0.1 &&
    o.z >= r.cz - r.d * 0.5 - 0.1 &&
    o.z <= r.cz + r.d * 0.5 + 0.1;

  // Interactive photo box drawing (new item OR redrawing an existing item's crop box!)
  const [drawMode, setDrawMode] = useState<'off' | 'new' | string>('off');
  const [draftBox, setDraftBox] = useState<DraftBox | null>(null);
  const photoWrapRef = useRef<HTMLDivElement | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounterRef = useRef(0);

  // Prevent accidental browser tab navigation when dropping an image anywhere near the panel
  useEffect(() => {
    const preventNav = (e: DragEvent) => {
      if (e.dataTransfer?.types && Array.from(e.dataTransfer.types).some((t) => t === 'Files' || t === 'text/uri-list')) {
        e.preventDefault();
      }
    };
    window.addEventListener('dragover', preventNav);
    window.addEventListener('drop', preventNav);
    return () => {
      window.removeEventListener('dragover', preventNav);
      window.removeEventListener('drop', preventNav);
    };
  }, []);

  const handleDroppedDataTransfer = async (dt: DataTransfer | null) => {
    if (!dt) return;

    // 1) Direct local image file (Windows Explorer / Finder / Desktop / Downloads)
    const files = Array.from(dt.files || []);
    const imgFile = files.find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|avif|gif)$/i.test(f.name));
    if (imgFile) {
      await handleUploadInspiration(imgFile);
      onToast('Fotoğraf sürüklenerek yüklendi!');
      return;
    }

    // 2) DataTransferItem file fallback
    for (const item of Array.from(dt.items || [])) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) {
          await handleUploadInspiration(f);
          onToast('Fotoğraf sürüklenerek yüklendi!');
          return;
        }
      }
    }

    // 3) Image dragged directly from a Pinterest / web browser tab (HTML <img src> or URL)
    const html = dt.getData('text/html') || '';
    const htmlSrcMatch = html.match(/<img[^>]+src=["']([^"']+)["']/i);
    const rawUri = (htmlSrcMatch?.[1] || dt.getData('text/uri-list') || dt.getData('text/plain') || '')
      .split(/\r?\n/)
      .find((line) => /^https?:\/\/|^data:image\//i.test(line.trim()))
      ?.trim();

    if (!rawUri) {
      onToast('Lütfen bir fotoğraf dosyası (JPG/PNG/WebP) sürükleyip bırakın.');
      return;
    }

    try {
      if (rawUri.startsWith('data:image/')) {
        const res = await fetch(rawUri);
        const blob = await res.blob();
        await handleUploadInspiration(new File([blob], 'pinterest-drop.jpg', { type: blob.type || 'image/jpeg' }));
        onToast('Fotoğraf sürüklenerek yüklendi!');
        return;
      }

      // Try direct fetch first; fall back cleanly to our HTTPS image proxy (handles Pinterest i.pinimg.com CORS!)
      let fetchedBlob: Blob | null = null;
      try {
        const direct = await fetch(rawUri);
        if (direct.ok) {
          const b = await direct.blob();
          if (b.type.startsWith('image/')) fetchedBlob = b;
        }
      } catch {
        /* CORS blocked -> use server proxy */
      }

      if (!fetchedBlob) {
        const proxyRes = await fetch('/api/pinterest3d?action=fetchImage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: rawUri }),
        });
        const proxyJson = await proxyRes.json().catch(() => null);
        if (proxyRes.ok && proxyJson?.ok && proxyJson?.dataUrl) {
          const r = await fetch(proxyJson.dataUrl);
          fetchedBlob = await r.blob();
        }
      }

      if (fetchedBlob) {
        await handleUploadInspiration(
          new File([fetchedBlob], 'pinterest-drop.jpg', { type: fetchedBlob.type || 'image/jpeg' })
        );
        onToast('Tarayıcıdan sürüklenen fotoğraf yüklendi!');
      } else {
        onToast('Görsel doğrudan alınamadı — sağ tık "Resmi Kopyala" yapıp Ctrl+V ile yapıştırabilirsiniz.');
      }
    } catch {
      onToast('Görsel okunamadı — dosyayı sürükleyebilir veya Ctrl+V ile yapıştırabilirsiniz.');
    }
  };

  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current += 1;
    setIsDraggingFile(true);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setIsDraggingFile(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current = 0;
    setIsDraggingFile(false);
    void handleDroppedDataTransfer(e.dataTransfer);
  };

  // Progressive disclosure toggles & 3-tab simplified workflow (1. Foto & Kur · 2. Eşyalar · 3. Malzemeler)
  const [panelTab, setPanelTab] = useState<'setup' | 'items' | 'materials'>('setup');
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [showFocusBox, setShowFocusBox] = useState(false);
  const [showAdvancedOptions, setShowAdvancedOptions] = useState(false);
  const [showPhotorealSection, setShowPhotorealSection] = useState(false);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);

  const importImageFromUrl = async (rawUrl: string) => {
    const clean = String(rawUrl || '').trim();
    if (!/^https:\/\//i.test(clean)) {
      onToast('Geçerli bir HTTPS görsel bağlantısı yapıştırın.');
      return;
    }
    setImportingUrl(true);
    try {
      const proxyRes = await fetch('/api/pinterest3d?action=fetchImage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });
      const proxyJson = await proxyRes.json().catch(() => null);
      if (proxyRes.ok && proxyJson?.ok && proxyJson?.dataUrl) {
        const r = await fetch(proxyJson.dataUrl);
        const blob = await r.blob();
        await handleUploadInspiration(
          new File([blob], 'pinterest-link.jpg', { type: blob.type || 'image/jpeg' })
        );
        setImageUrlInput('');
        onToast('Pinterest görseli bağlantıdan yüklendi!');
      } else {
        onToast(proxyJson?.error || 'Görsel bağlantıdan alınamadı.');
      }
    } catch {
      onToast('Görsel bağlantıdan alınamadı.');
    } finally {
      setImportingUrl(false);
    }
  };

  // Photoreal V-Ray style render state
  const [renderStyleNote, setRenderStyleNote] = useState(
    'Doğal gün ışığı, sıcak mimari atmosfer, mat meşe ve keten dokular'
  );
  const [renderingPhoto, setRenderingPhoto] = useState(false);
  const [photorealResult, setPhotorealResult] = useState<string | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    fetchPinterestConfig().then((c) => {
      setServerCfg(c);
      if (c.runpodConfigured) setRunpodReady(true);
    });
    fetchProduct3DConfig().then((c) => {
      if (c.runpod3dConfigured || c.falConfigured) setRunpodReady(true);
    });
  }, []);

  // Support Ctrl+V direct paste (both copied image AND copied https:// image URL!) from Pinterest browser tab!
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const items = e.clipboardData?.items;
      if (items) {
        for (const it of Array.from(items)) {
          if (it.type.startsWith('image/')) {
            const f = it.getAsFile();
            if (f) {
              handleUploadInspiration(f);
              onToast('Panodan Pinterest görseli yapıştırıldı.');
              return;
            }
          }
        }
      }
      const pastedText = e.clipboardData?.getData('text/plain')?.trim() || '';
      if (/^https:\/\/\S+/i.test(pastedText)) {
        void importImageFromUrl(pastedText);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hasGeminiAccess =
    serverCfg.geminiConfigured ||
    Boolean(serverCfg.groqConfigured) ||
    Boolean(serverCfg.openaiConfigured) ||
    Boolean(serverCfg.openrouterConfigured) ||
    Boolean(geminiKey.trim());

  const findPlacedObjForItem = (itemId: string): ArchPlacedObject | undefined =>
    project.objects.find((o) => o.pinterestItemId === itemId);

  /**
   * Builds a clean, collision-free, editable 3D ArchPlacedObject from ANY Pinterest item
   * in < 5ms, preserving exact Pinterest color, silhouette, dimensions, 1st/2nd-floor placement,
   * AND target room coordinates (Ana Salon or any attached multi-room!).
   */
  const buildInstant3DObject = async (
    item: PinterestDetectedObject,
    imgUrl: string,
    occupiedGround: OBB2D[],
    wallCursorsGround: Record<WallId, WallSlot[]>,
    occupiedUpper: OBB2D[] = [],
    wallCursorsUpper: Record<WallId, WallSlot[]> = { north: [], east: [], south: [], west: [] },
    effectiveCeilingM: number = project.ceilingM,
    mezBounds: MezzanineBounds | null = getMezzanineBounds(project),
    mezSpec: ArchMezzanine | null = project.mezzanine?.enabled ? project.mezzanine : null,
    targetRoomOverride?: { cx: number; cz: number; w: number; d: number; isMain: boolean },
    freestandingDesks = false
  ): Promise<{ obj: ArchPlacedObject; cropPreview?: string; rawCrop?: string }> => {
    const tRoom = targetRoomOverride || getTargetRoomRect();
    const roomW = tRoom.w;
    const roomD = tRoom.d;
    const activeMezBounds = tRoom.isMain ? mezBounds : null;
    const activeMezSpec = tRoom.isMain ? mezSpec : null;
    const archetype = resolvePinterestArchetype(item);
    const defaults = DEFAULT_COLORS_BY_ARCHETYPE[archetype] || { c1: '#b8aea0', c2: '#2c2b29' };

    const cropPreview = await cropBoxFromDataUrl(imgUrl, item.box2d, 0.025).catch(() => undefined);
    const needsRawTexture = archetype === 'wall_art';
    const rawCrop = needsRawTexture ? await cropRawTightDataUrl(imgUrl, item.box2d).catch(() => undefined) : undefined;

    let primaryHex = isValidHexColor(item.primaryColorHex) ? item.primaryColorHex : '';
    if (!primaryHex && cropPreview && archetype !== 'potted_plant' && archetype !== 'wall_tv') {
      primaryHex = await sampleDominantHexFromDataUrl(cropPreview);
    }
    if (!primaryHex) primaryHex = defaults.c1;
    const accentHex = isValidHexColor(item.accentColorHex) ? item.accentColorHex : defaults.c2;

    const isUpper = Boolean(activeMezBounds && item.floorLevel === 1 && archetype !== 'stairs');
    const baseFloorY = isUpper && activeMezBounds ? activeMezBounds.topY : 0;
    const headroomM = isUpper && activeMezBounds ? Math.max(1.2, effectiveCeilingM - activeMezBounds.topY) : effectiveCeilingM;
    const activeOccupied = isUpper ? occupiedUpper : occupiedGround;
    const activeWallCursors = isUpper ? wallCursorsUpper : wallCursorsGround;

    // Realistic clamped dimensions (protects against outlier AI estimates while keeping compact tabletop decor small!)
    const isTabletopBurner =
      archetype === 'linear_fireplace' &&
      (item.relation === 'on_top_of' || ((Number(item.heightCm) || 0) > 0 && Number(item.heightCm) <= 24));
    const isWallSconce =
      archetype === 'table_lamp' &&
      (item.mountMode === 'wall' || (Number(item.elevationCm) || 0) >= 110 || /aplik|sconce|duvar/i.test(item.nameTr)) &&
      item.relation !== 'on_top_of';
    const isFloorBasket =
      /sepet|basket|has[ıi]r|rattan|wicker/i.test(item.nameTr) &&
      !/çiçek|cicek|vazo|vase|buket|bouquet|bitki|ağaç|agac|plant|tree/i.test(item.nameTr);
    const isTabletopDecor =
      !isFloorBasket &&
      (isTabletopBurner ||
        archetype === 'decorative_vase' ||
        archetype === 'kitchen_appliance' ||
        archetype === 'sink_faucet' ||
        (archetype === 'table_lamp' && !isWallSconce) ||
        item.relation === 'on_top_of' ||
        (archetype === 'potted_plant' &&
          (((Number(item.heightCm) || 0) > 0 && Number(item.heightCm) <= 58) ||
            /pencere|küçük|kucuk|mini|masa|tezgah/i.test(item.nameTr))));

    // Side-wall W×D auto-swap: if Vision reported world X×Z instead of local W×D for elongated furniture on west/east wall
    // (e.g. a 180cm wide, 60cm deep wardrobe reported as 60×180 on west wall!), swap so wide face runs ALONG the wall!
    let rawW = Number(item.widthCm) || (isTabletopDecor ? 24 : 90);
    let rawD = Number(item.depthCm) || (isTabletopDecor ? 24 : 60);
    const SIDE_WALL_SWAP_KINDS = new Set<ParametricFurnitureKind>([
      'wardrobe',
      'dresser',
      'coat_rack',
      'bookshelf',
      'sideboard',
      'console_table',
      'tv_baza',
      'tv_wall_unit',
      'linear_fireplace',
      'sofa',
      'l_sofa',
      'desk',
      'vanity_table',
      'wall_tv',
      'wall_art',
      'wall_mirror',
      'bathroom_mirror',
      'wall_clock',
      'radiator',
      'wall_shelf',
      'kitchen_counter',
      'kitchen_upper_cabinet',
      'kitchen_pantry',
      'range_hood',
      'built_in_oven',
      'dishwasher',
      'fridge',
      'bathroom_vanity',
      'shower_cabin',
      'towel_warmer',
      'bathroom_shelf',
      'bathtub',
      'washer',
    ]);
    if (
      (item.suggestedWall === 'west' || item.suggestedWall === 'east') &&
      SIDE_WALL_SWAP_KINDS.has(archetype) &&
      rawD > rawW * 1.35
    ) {
      [rawW, rawD] = [rawD, rawW];
    }

    let wM = Math.max(isTabletopDecor ? 0.14 : 0.25, Math.min(roomW * 0.78, rawW / 100));
    let dM = Math.max(0.04, Math.min(roomD * 0.78, rawD / 100));
    let hM = Math.max(0.015, Math.min(headroomM - 0.1, (Number(item.heightCm) || (isTabletopDecor ? 28 : 85)) / 100));

    if (archetype === 'rug_custom') {
      hM = 0.016;
      const maxRW = isUpper && activeMezBounds ? activeMezBounds.widthM * 0.88 : roomW * 0.82;
      const maxRD = isUpper && activeMezBounds ? activeMezBounds.depthM * 0.88 : roomD * 0.82;
      wM = Math.max(0.85, Math.min(maxRW, wM));
      dM = Math.max(0.85, Math.min(maxRD, dM));
    } else if (archetype === 'wall_art' || archetype === 'wall_mirror' || archetype === 'wall_tv') {
      dM = Math.min(0.08, Math.max(0.035, dM));
    } else if (archetype === 'wall_shelf') {
      wM = Math.max(0.35, Math.min(2.6, wM));
      dM = Math.max(0.16, Math.min(0.42, dM));
      hM = Math.max(0.04, Math.min(1.85, hM));
    } else if (archetype === 'decorative_vase') {
      if (isFloorBasket) {
        wM = Math.max(0.26, Math.min(0.54, wM));
        dM = Math.max(0.26, Math.min(0.54, dM));
        hM = Math.max(0.2, Math.min(0.46, hM));
      } else {
        wM = Math.max(0.14, Math.min(0.42, wM));
        dM = Math.max(0.14, Math.min(0.42, dM));
        hM = Math.max(0.14, Math.min(0.52, hM));
      }
    } else if (isTabletopBurner) {
      wM = Math.max(0.45, Math.min(1.45, wM));
      dM = Math.max(0.14, Math.min(0.34, dM));
      hM = Math.max(0.1, Math.min(0.24, hM));
    } else if (archetype === 'tv_baza' || archetype === 'linear_fireplace') {
      wM = Math.max(1.1, Math.min(roomW * 0.82, wM));
      dM = Math.max(0.32, Math.min(0.58, dM));
      hM = Math.max(0.26, Math.min(0.68, hM));
    } else if (archetype === 'potted_plant') {
      if (isFloorBasket) {
        wM = Math.max(0.26, Math.min(0.54, wM));
        dM = Math.max(0.26, Math.min(0.54, dM));
        hM = Math.max(0.2, Math.min(0.46, hM));
      } else if (isTabletopDecor) {
        wM = Math.max(0.16, Math.min(0.42, wM));
        dM = Math.max(0.16, Math.min(0.42, dM));
        hM = Math.max(0.18, Math.min(0.56, hM));
      } else {
        wM = Math.max(0.45, Math.min(1.2, wM));
        dM = Math.max(0.45, Math.min(1.2, dM));
        hM = Math.max(0.7, Math.min(headroomM - 0.15, hM));
      }
    } else if (archetype === 'kitchen_upper_cabinet') {
      const spanM = item.suggestedWall === 'west' || item.suggestedWall === 'east' ? roomD : roomW;
      wM = Math.max(0.6, Math.min(spanM * 0.86, wM));
      dM = Math.max(0.32, Math.min(0.42, dM));
      hM = Math.max(0.6, Math.min(Math.max(0.7, headroomM - 1.44), hM));
    } else if (archetype === 'kitchen_counter') {
      const spanM = item.suggestedWall === 'west' || item.suggestedWall === 'east' ? roomD : roomW;
      wM = Math.max(0.85, Math.min(spanM * 0.88, wM));
      dM = Math.max(0.55, Math.min(0.68, dM));
      hM = Math.max(0.84, Math.min(0.95, hM));
    } else if (archetype === 'kitchen_island') {
      wM = Math.max(0.95, Math.min(roomW * 0.72, wM));
      dM = Math.max(0.52, Math.min(1.15, dM));
      hM = Math.max(0.86, Math.min(1.04, hM));
    } else if (archetype === 'fridge') {
      wM = Math.max(0.58, Math.min(1.08, wM));
      dM = Math.max(0.56, Math.min(0.76, dM));
      hM = Math.max(1.85, Math.min(headroomM - 0.04, hM));
    } else if (archetype === 'bar_stool') {
      wM = Math.max(0.36, Math.min(0.48, wM));
      dM = Math.max(0.36, Math.min(0.48, dM));
      hM = Math.max(0.66, Math.min(0.94, hM));
    } else if (archetype === 'kitchen_appliance') {
      wM = Math.max(0.16, Math.min(0.38, wM));
      dM = Math.max(0.16, Math.min(0.36, dM));
      hM = Math.max(0.18, Math.min(0.42, hM));
    } else if (archetype === 'bathroom_vanity') {
      wM = Math.max(0.55, Math.min(2.0, wM));
      dM = Math.max(0.42, Math.min(0.58, dM));
      hM = Math.max(0.78, Math.min(0.92, hM));
    } else if (archetype === 'shower_cabin') {
      wM = Math.max(0.8, Math.min(1.8, wM));
      dM = Math.max(0.8, Math.min(1.4, dM));
      hM = Math.max(1.9, Math.min(2.3, hM));
    } else if (archetype === 'toilet_wc') {
      wM = Math.max(0.36, Math.min(0.48, wM));
      dM = Math.max(0.52, Math.min(0.7, dM));
      hM = Math.max(0.75, Math.min(1.18, hM));
    } else if (archetype === 'washer' || archetype === 'dishwasher') {
      wM = Math.max(0.56, Math.min(0.68, wM));
      dM = Math.max(0.52, Math.min(0.68, dM));
      hM = Math.max(0.8, Math.min(0.9, hM));
    } else if (archetype === 'wall_clock') {
      const diam = Math.max(0.3, Math.min(0.8, Math.max(wM, hM)));
      wM = diam;
      hM = diam;
      dM = 0.05;
    } else if (archetype === 'wall_sconce') {
      wM = Math.max(0.14, Math.min(0.32, wM));
      dM = Math.max(0.14, Math.min(0.28, dM));
      hM = Math.max(0.2, Math.min(0.48, hM));
    } else if (archetype === 'radiator') {
      wM = Math.max(0.6, Math.min(1.8, wM));
      dM = Math.max(0.08, Math.min(0.14, dM));
      hM = Math.max(0.45, Math.min(0.8, hM));
    } else if (archetype === 'range_hood') {
      wM = Math.max(0.58, Math.min(1.15, wM));
      dM = Math.max(0.35, Math.min(0.55, dM));
      hM = Math.max(0.55, Math.min(1.25, hM));
    } else if (archetype === 'built_in_oven') {
      wM = Math.max(0.58, Math.min(0.95, wM));
      dM = Math.max(0.55, Math.min(0.68, dM));
      hM = Math.max(0.84, Math.min(headroomM - 0.05, hM));
    } else if (archetype === 'kitchen_pantry') {
      wM = Math.max(0.6, Math.min(1.8, wM));
      dM = Math.max(0.35, Math.min(0.58, dM));
      hM = Math.max(1.5, Math.min(headroomM - 0.06, hM));
    } else if (archetype === 'shower_set') {
      wM = Math.max(0.28, Math.min(0.48, wM));
      dM = Math.max(0.32, Math.min(0.46, dM));
      hM = Math.max(1.0, Math.min(1.45, hM));
    } else if (archetype === 'bathtub') {
      wM = Math.max(1.4, Math.min(1.95, wM));
      dM = Math.max(0.68, Math.min(0.95, dM));
      hM = Math.max(0.5, Math.min(0.68, hM));
    } else if (archetype === 'towel_warmer') {
      wM = Math.max(0.45, Math.min(0.75, wM));
      dM = Math.max(0.08, Math.min(0.14, dM));
      hM = Math.max(0.8, Math.min(1.5, hM));
    } else if (archetype === 'bathroom_mirror') {
      wM = Math.max(0.55, Math.min(1.4, wM));
      dM = 0.04;
      hM = Math.max(0.55, Math.min(1.15, hM));
    } else if (archetype === 'bathroom_shelf') {
      wM = Math.max(0.32, Math.min(0.8, wM));
      dM = Math.max(0.24, Math.min(0.44, dM));
      hM = Math.max(1.2, Math.min(2.1, hM));
    } else if (archetype === 'laundry_basket') {
      wM = Math.max(0.34, Math.min(0.52, wM));
      dM = Math.max(0.34, Math.min(0.52, dM));
      hM = Math.max(0.48, Math.min(0.72, hM));
    } else if (archetype === 'sink_faucet') {
      wM = Math.max(0.38, Math.min(0.6, wM));
      dM = Math.max(0.38, Math.min(0.55, dM));
      hM = Math.max(0.28, Math.min(0.42, hM));
    } else if (archetype === 'l_sofa') {
      wM = Math.max(2.1, Math.min(roomW * 0.78, wM));
      dM = Math.max(1.45, Math.min(roomD * 0.65, dM));
      hM = Math.max(0.72, Math.min(0.98, hM));
    } else if (archetype === 'dresser') {
      wM = Math.max(0.75, Math.min(1.75, wM));
      dM = Math.max(0.4, Math.min(0.56, dM));
      hM = Math.max(0.75, Math.min(1.3, hM));
    } else if (archetype === 'coat_rack') {
      wM = Math.max(0.8, Math.min(2.0, wM));
      dM = Math.max(0.36, Math.min(0.5, dM));
      hM = Math.max(1.85, Math.min(headroomM - 0.1, hM));
    } else if (archetype === 'dining_bench') {
      wM = Math.max(1.0, Math.min(2.2, wM));
      dM = Math.max(0.36, Math.min(0.54, dM));
      hM = Math.max(0.42, Math.min(0.52, hM));
    } else if (archetype === 'stairs' && activeMezBounds) {
      // Snap stairs height flush to the 2nd floor mezzanine deck!
      hM = activeMezBounds.topY;
      wM = Math.max(0.75, Math.min(1.15, wM));
      dM = Math.max(1.35, Math.min(2.2, dM));
    } else if (isUpper && activeMezBounds) {
      // Keep upstairs furniture comfortably within the mezzanine slab depth/width
      wM = Math.min(wM, activeMezBounds.widthM * 0.78);
      dM = Math.min(dM, activeMezBounds.depthM * 0.85);
    }

    const isRug = archetype === 'rug_custom';
    const isCeiling = archetype === 'chandelier' || item.mountMode === 'ceiling';
    const isFloorMirror =
      archetype === 'wall_mirror' &&
      (hM >= 1.25 || (item.elevationCm !== undefined && item.elevationCm <= 15) || /boy|ayakta|zemin|full.?length|kemer/i.test(item.nameTr));
    const isHighWall =
      isWallSconce ||
      archetype === 'kitchen_upper_cabinet' ||
      archetype === 'wall_clock' ||
      archetype === 'wall_sconce' ||
      archetype === 'bathroom_mirror' ||
      archetype === 'range_hood' ||
      archetype === 'shower_set' ||
      archetype === 'towel_warmer' ||
      archetype === 'radiator' ||
      (!isFloorMirror &&
        (archetype === 'wall_art' ||
          archetype === 'wall_mirror' ||
          archetype === 'wall_tv' ||
          archetype === 'wall_shelf' ||
          archetype === 'ac_unit'));
    const isFloatingBaza =
      (archetype === 'tv_baza' ||
        archetype === 'sideboard' ||
        archetype === 'console_table' ||
        archetype === 'wardrobe' ||
        archetype === 'bookshelf') &&
      typeof item.elevationCm === 'number' &&
      item.elevationCm >= 8 &&
      item.elevationCm <= 135;
    const isClassroomOrFloorDesk =
      archetype === 'desk' &&
      (freestandingDesks ||
        item.suggestedWall === 'center' ||
        /s[ıi]ra|okul|s[ıi]n[ıi]f|student|classroom|school|toplant[ıi]/i.test(
          `${item.nameTr} ${item.visualDescriptionEn || ''}`
        ));
    const isWallAnchoredFloor =
      !isClassroomOrFloorDesk &&
      WALL_ANCHORABLE_FLOOR_KINDS.has(archetype) &&
      Boolean(item.suggestedWall && item.suggestedWall !== 'center');
    const isWallBacked =
      !isTabletopBurner && (isWallSconce || item.mountMode === 'wall' || WALL_BACKED_KINDS.has(archetype) || isWallAnchoredFloor);

    const mountMode: ArchPlacedObject['mountMode'] = isRug
      ? 'rug'
      : isCeiling
      ? 'ceiling'
      : isWallBacked && !isWallAnchoredFloor
      ? 'wall'
      : 'floor';

    let x = Math.max(-roomW * 0.44, Math.min(roomW * 0.44, (item.relativeX || 0) * (roomW * 0.45)));
    let z = Math.max(-roomD * 0.44, Math.min(roomD * 0.44, (item.relativeZ || 0) * (roomD * 0.45)));
    let rot = ((item.facingDeg || 0) * Math.PI) / 180;
    let y = baseFloorY;
    let attachedWall: WallId | undefined;

    // Clamp upstairs coordinates onto the mezzanine deck bounds
    const clampToMez = (cx: number, cz: number, hw: number, hd: number) => {
      if (!isUpper || !activeMezBounds) return { cx, cz };
      const pad = 0.06;
      const nx = Math.max(activeMezBounds.minX + hw + pad, Math.min(activeMezBounds.maxX - hw - pad, cx));
      const nz = Math.max(activeMezBounds.minZ + hd + pad, Math.min(activeMezBounds.maxZ - hd - pad, cz));
      return { cx: nx, cz: nz };
    };

    if (archetype === 'stairs' && activeMezBounds && activeMezSpec) {
      y = 0;
      if (activeMezSpec.anchorWall === 'north') {
        rot = 0;
        if (activeMezSpec.stairGapSide === 'west') {
          x = Math.max(-roomW * 0.5 + wM * 0.5 + 0.08, activeMezBounds.minX - wM * 0.5 - 0.04);
          z = activeMezBounds.maxZ - dM * 0.15;
        } else if (activeMezSpec.stairGapSide === 'east') {
          x = Math.min(roomW * 0.5 - wM * 0.5 - 0.08, activeMezBounds.maxX + wM * 0.5 + 0.04);
          z = activeMezBounds.maxZ - dM * 0.15;
        } else {
          x = -roomW * 0.5 + wM * 0.5 + 0.12;
          z = activeMezBounds.maxZ + dM * 0.5;
        }
      } else {
        x = Math.max(-roomW * 0.42, Math.min(roomW * 0.42, x));
        z = Math.max(-roomD * 0.42, Math.min(roomD * 0.42, z));
      }
      occupiedGround.push({ id: item.id, x, z, rot, halfW: wM * 0.5, halfD: dM * 0.5 });
    } else if (isCeiling) {
      y = Math.max(baseFloorY + 1.55, effectiveCeilingM - hM);
      x = Math.max(-roomW * 0.4, Math.min(roomW * 0.4, x));
      z = Math.max(-roomD * 0.4, Math.min(roomD * 0.4, z));
    } else if (isRug) {
      y = baseFloorY + 0.004;
      rot = 0;
      const cl = clampToMez(x, z, wM * 0.5, dM * 0.5);
      x = cl.cx;
      z = cl.cz;
    } else if (isWallBacked) {
      const targetWall: WallId =
        item.suggestedWall && item.suggestedWall !== 'center'
          ? item.suggestedWall
          : Math.abs(x) > Math.abs(z)
          ? x < 0
            ? 'west'
            : 'east'
          : z <= 0
          ? 'north'
          : 'south';
      attachedWall = targetWall;

      // Determine vertical span [y0, y1] FIRST so items stacked vertically never push each other sideways!
      if (isHighWall) {
        const relElev =
          archetype === 'ac_unit'
            ? Math.max(1.75, headroomM - hM - 0.15)
            : archetype === 'kitchen_upper_cabinet' || archetype === 'range_hood'
            ? Math.max(1.44, Math.min(headroomM - hM - 0.03, (item.elevationCm || 150) / 100))
            : archetype === 'wall_clock'
            ? Math.max(1.2, Math.min(headroomM - hM - 0.12, (item.elevationCm || 160) / 100))
            : archetype === 'wall_sconce'
            ? Math.max(1.25, Math.min(headroomM - hM - 0.15, (item.elevationCm || 160) / 100))
            : archetype === 'shower_set'
            ? Math.max(0.85, Math.min(headroomM - hM - 0.1, (item.elevationCm || 95) / 100))
            : archetype === 'towel_warmer'
            ? Math.max(0.6, Math.min(headroomM - hM - 0.15, (item.elevationCm || 85) / 100))
            : archetype === 'bathroom_mirror'
            ? Math.max(1.0, Math.min(headroomM - hM - 0.12, (item.elevationCm || 115) / 100))
            : archetype === 'radiator'
            ? Math.max(0.08, Math.min(0.35, (item.elevationCm || 14) / 100))
            : archetype === 'wall_shelf'
            ? Math.max(0.65, Math.min(headroomM - hM - 0.12, (item.elevationCm || 145) / 100))
            : Math.max(0.75, Math.min(headroomM - hM - 0.08, (item.elevationCm || 115) / 100));
        y = baseFloorY + relElev;
      } else if (isFloatingBaza) {
        const maxFloat = archetype === 'bookshelf' ? Math.max(0.5, headroomM - hM - 0.06) : 0.45;
        y = baseFloorY + Math.max(0.08, Math.min(maxFloat, (item.elevationCm || 16) / 100));
      } else {
        y = baseFloorY;
      }
      const myY0 = y;
      const myY1 = y + hM;

      const isHoriz = targetWall === 'north' || targetWall === 'south';
      const spanMin =
        isUpper && activeMezBounds
          ? (isHoriz ? activeMezBounds.minX : activeMezBounds.minZ) + wM * 0.5 + 0.1
          : -(isHoriz ? roomW : roomD) * 0.5 + wM * 0.5 + 0.1;
      const spanMax =
        isUpper && activeMezBounds
          ? (isHoriz ? activeMezBounds.maxX : activeMezBounds.maxZ) - wM * 0.5 - 0.1
          : (isHoriz ? roomW : roomD) * 0.5 - wM * 0.5 - 0.1;
      let along = Math.max(spanMin, Math.min(spanMax, isHoriz ? x : z));

      // True 2D wall collision (horizontal AND vertical overlap check!)
      const used = activeWallCursors[targetWall];
      const collides2D = (pos: number) =>
        used.some((s) => {
          const horizOverlap = Math.abs(s.along - pos) < s.halfW + wM * 0.5 + 0.04;
          const vertOverlap = myY0 < s.y1 - 0.06 && myY1 > s.y0 + 0.06;
          return horizOverlap && vertOverlap;
        });

      if (collides2D(along) && spanMax > spanMin + 0.15) {
        const steps = [0.25, -0.25, 0.55, -0.55, 0.9, -0.9, 1.3, -1.3, 1.8, -1.8];
        const freeShift = steps.find((d) => {
          const cand = along + d;
          return cand >= spanMin - 0.01 && cand <= spanMax + 0.01 && !collides2D(cand);
        });
        if (freeShift !== undefined) along = Math.max(spanMin, Math.min(spanMax, along + freeShift));
      }

      used.push({ along, halfW: wM * 0.5, y0: myY0, y1: myY1 });

      const wallInset = isWallAnchoredFloor ? 0.03 : 0.02;
      if (targetWall === 'north') {
        x = along;
        z = -roomD * 0.5 + dM * 0.5 + wallInset;
        rot = 0;
      } else if (targetWall === 'south') {
        x = along;
        z = roomD * 0.5 - dM * 0.5 - wallInset;
        rot = Math.PI;
      } else if (targetWall === 'west') {
        z = along;
        x = -roomW * 0.5 + dM * 0.5 + wallInset;
        rot = Math.PI / 2;
      } else {
        z = along;
        x = roomW * 0.5 - dM * 0.5 - wallInset;
        rot = -Math.PI / 2;
      }

      if (!isHighWall) {
        activeOccupied.push({ id: item.id, x, z, rot, halfW: wM * 0.5, halfD: dM * 0.5 });
      }
    } else if (isUpper && activeMezBounds) {
      const localW = activeMezBounds.widthM;
      const localD = activeMezBounds.depthM;
      const mezCx = (activeMezBounds.minX + activeMezBounds.maxX) * 0.5;
      const mezCz = (activeMezBounds.minZ + activeMezBounds.maxZ) * 0.5;
      const cl = clampToMez(x, z, wM * 0.5, dM * 0.5);
      const localOccupied: OBB2D[] = occupiedUpper.map((o) => ({ ...o, x: o.x - mezCx, z: o.z - mezCz }));
      const pos = findOpenSpawnPosition(
        wM * 0.5,
        dM * 0.5,
        rot,
        localOccupied,
        localW,
        localD,
        [cl.cx - mezCx, cl.cz - mezCz]
      );
      if (pos) {
        x = pos.x + mezCx;
        z = pos.z + mezCz;
      } else {
        x = cl.cx;
        z = cl.cz;
      }
      y = baseFloorY;
      occupiedUpper.push({ id: item.id, x, z, rot, halfW: wM * 0.5, halfD: dM * 0.5 });
    } else {
      const pos = findOpenSpawnPosition(wM * 0.5, dM * 0.5, rot, occupiedGround, roomW, roomD, [x, z]);
      if (pos) {
        x = pos.x;
        z = pos.z;
      }
      const isWinSillItem =
        item.relation === 'on_windowsill' ||
        (/pencere\s*[öo]n|cam\s*[öo]n|denizlik|windowsill|window\s*sill/i.test(
          `${item.nameTr} ${item.visualDescriptionEn || ''}`
        ) &&
          hM <= 0.85);
      if (isWinSillItem) {
        y = Math.max(0.42, Math.min(headroomM - hM - 0.1, (item.elevationCm || 88) / 100));
      } else if (isTabletopDecor && (item.elevationCm || 0) >= 35) {
        y = Math.min(headroomM - hM - 0.1, (item.elevationCm || 0) / 100);
      } else {
        y = 0;
        occupiedGround.push({ id: item.id, x, z, rot, halfW: wM * 0.5, halfD: dM * 0.5 });
      }
    }

    // Translate local target-room coordinates into world space!
    const worldX = Number((x + tRoom.cx).toFixed(3));
    const worldZ = Number((z + tRoom.cz).toFixed(3));

    const obj: ArchPlacedObject = {
      id: `pin-inst-${item.id}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      pinterestItemId: item.id,
      name: item.nameTr,
      category: item.category,
      dimensionsCm: `${Math.round(wM * 100)} × ${Math.round(dM * 100)} × ${Math.round(hM * 100)} cm`,
      parametricKind: archetype,
      parametricColorHex: primaryHex,
      parametricAccentHex: accentHex,
      floorLevel: isUpper ? 1 : 0,
      x: worldX,
      y,
      z: worldZ,
      rot,
      widthM: wM,
      depthM: dM,
      heightM: hM,
      mountMode,
      attachedWall,
      thumbUrl: rawCrop || cropPreview,
      source: 'pinterest-ai',
    };

    return { obj, cropPreview, rawCrop };
  };

  /**
   * 1-CLICK FULL PINTEREST ROOM ASSEMBLY (< 0.3 seconds!):
   * Places ALL selected detected Pinterest items into the chosen target room (Ana Salon or any attached room)
   * without wiping previously added items unless the user explicitly enables reset!
   */
  const assembleAllInstantIn3D = async (
    itemsToPlace: PinterestDetectedObject[],
    styleToApply: PinterestRoomStyle | null,
    imgUrl: string,
    replaceExisting: boolean,
    focusConstraintOverride?: string
  ) => {
    if (itemsToPlace.length === 0) return;
    const tRoom = getTargetRoomRect();

    // Detect EVERY physical doorway & multi-room arched passage on all 4 walls of the target room,
    // and automatically orient the incoming Pinterest layout so counters/wardrobes/sofas/beds land on SOLID DOOR-FREE WALLS!
    const doorOpenings = getRoomDoorOpenings(project, tRoom.id);
    const exteriorWalls = getRoomExteriorWalls(project, tRoom.id);
    const adjTargetRoom = !tRoom.isMain
      ? (project.adjacentRooms || []).find((r) => r.id === tRoom.id)
      : undefined;
    const oriented = orientPinterestLayoutForRoom(
      itemsToPlace,
      styleToApply,
      tRoom,
      doorOpenings,
      exteriorWalls,
      adjTargetRoom?.attachedSide
    );
    const orientedItems = oriented.items;
    const orientedStyle = oriented.style;

    // Resolve target ceiling & 2nd-floor mezzanine geometry BEFORE laying out objects!
    const effectiveCeilingM =
      tRoom.isMain && orientedStyle?.hasMezzanine
        ? Math.max(3.85, Math.min(4.8, (orientedStyle.suggestedCeilingCm || 410) / 100))
        : tRoom.isMain && orientedStyle?.suggestedCeilingCm && replaceExisting
        ? Math.max(2.5, Math.min(4.5, orientedStyle.suggestedCeilingCm / 100))
        : project.ceilingM;

    const mezSpec: ArchMezzanine | null =
      tRoom.isMain && orientedStyle?.hasMezzanine
        ? {
            enabled: true,
            anchorWall: orientedStyle.mezzanine?.anchorWall || 'north',
            heightM: Math.max(1.85, Math.min(effectiveCeilingM - 1.5, (orientedStyle.mezzanine?.heightCm || 205) / 100)),
            depthM: Math.max(1.6, Math.min(project.depthM * 0.65, (orientedStyle.mezzanine?.depthRatio || 0.52) * project.depthM)),
            widthRatio: Math.max(0.55, Math.min(1.0, orientedStyle.mezzanine?.widthRatio || 0.78)),
            stairGapSide: orientedStyle.mezzanine?.stairGapSide || 'west',
            thicknessM: 0.16,
            deckColorHex: orientedStyle.mezzanine?.deckColorHex || orientedStyle.floorTintHex || '#c9b092',
            railingStyle: orientedStyle.mezzanine?.railingStyle || 'none',
            underLed: true,
          }
        : tRoom.isMain && project.mezzanine?.enabled && !replaceExisting
        ? project.mezzanine
        : null;

    const mezBounds = mezSpec
      ? getMezzanineBounds({
          widthM: project.widthM,
          depthM: project.depthM,
          ceilingM: effectiveCeilingM,
          mezzanine: mezSpec,
        })
      : null;

    const priority = (it: PinterestDetectedObject) => {
      const k = resolvePinterestArchetype(it);
      if (k === 'stairs') return 0;
      if (k === 'rug_custom') return 1;
      if (WALL_BACKED_KINDS.has(k)) return 2;
      if (k === 'bed_frame' || k === 'sofa' || k === 'dining_table' || k === 'desk') return 3;
      return 4;
    };
    const ordered = [...orientedItems].sort((a, b) => priority(a) - priority(b));

    // Only consider existing floor objects inside THIS target room (in target-room local coordinates!)
    const occupiedGround: OBB2D[] = replaceExisting
      ? []
      : project.objects
          .filter((o) => o.mountMode !== 'rug' && o.mountMode !== 'ceiling' && o.y < 0.8 && isObjInRoomRect(o, tRoom))
          .map((o) => ({
            id: o.id,
            x: o.x - tRoom.cx,
            z: o.z - tRoom.cz,
            rot: o.rot,
            halfW: o.widthM * 0.5,
            halfD: o.depthM * 0.5,
          }));
    const occupiedUpper: OBB2D[] = [];

    const wallCursorsGround: Record<WallId, WallSlot[]> = { north: [], east: [], south: [], west: [] };
    const wallCursorsUpper: Record<WallId, WallSlot[]> = { north: [], east: [], south: [], west: [] };
    // Pre-reserve EVERY doorway & arched passage opening as an impassable wall slot so NO item is placed across a door!
    for (const d of doorOpenings) {
      wallCursorsGround[d.wall].push({
        along: d.centerAlongM,
        halfW: d.widthM * 0.5 + 0.14,
        y0: 0,
        y1: Math.min(effectiveCeilingM, d.heightM + 0.15),
      });
    }
    if (tRoom.isMain && orientedStyle?.hasVisibleWindow && orientedStyle.primaryWindowWall) {
      const ww = orientedStyle.primaryWindowWall;
      const winSpan = ww === 'north' || ww === 'south' ? tRoom.w : tRoom.d;
      const winAlong = orientedStyle.hasMezzanine ? -winSpan * 0.18 : 0;
      wallCursorsGround[ww].push({ along: winAlong, halfW: 0.9, y0: 0.2, y1: effectiveCeilingM });
      wallCursorsUpper[ww].push({ along: winAlong, halfW: 0.9, y0: 0.2, y1: effectiveCeilingM });
    }
    const builtObjects: ArchPlacedObject[] = [];
    const jobPatches: Record<string, Partial<ItemJobState>> = {};

    const totalDeskCount = ordered.filter((it) => resolvePinterestArchetype(it) === 'desk').length;
    const freestandingDesks = totalDeskCount >= 2;

    for (const item of ordered) {
      const itemImgUrl = getPhotoUrlForItem(item as PoolDetectedItem) || imgUrl;
      const res = await buildInstant3DObject(
        item,
        itemImgUrl,
        occupiedGround,
        wallCursorsGround,
        occupiedUpper,
        wallCursorsUpper,
        effectiveCeilingM,
        mezBounds,
        mezSpec,
        tRoom,
        freestandingDesks
      );
      builtObjects.push(res.obj);
      jobPatches[item.id] = {
        selected: true,
        status: 'done',
        cropPreviewUrl: res.cropPreview,
        rawCropUrl: res.rawCrop,
        progressText: res.obj.floorLevel === 1 ? '2. Kat (Asma Kat) — tıklayıp düzenle' : `${tRoom.name} içinde — tıklayıp düzenle`,
      };
    }

    const sourceMap = new Map<string, PinterestDetectedObject>();
    ordered.forEach((it) => sourceMap.set(it.id, it));

    // Derive exact window specs (including real sillHeightCm!) for BOTH main & adjacent rooms so upper cabinets never cover glass!
    const solverWindows: SolverWindowSpec[] = (() => {
      if (!tRoom.isMain) return getRoomWindowOpenings(project, tRoom.id);
      if (replaceExisting && orientedStyle) {
        const winWalls: WallId[] =
          Array.isArray(orientedStyle.windowWalls) && orientedStyle.windowWalls.length > 0
            ? (orientedStyle.windowWalls.filter(
                (w): w is WallId => w === 'north' || w === 'south' || w === 'east' || w === 'west'
              ) as WallId[])
            : orientedStyle.hasVisibleWindow
            ? [orientedStyle.primaryWindowWall || 'west']
            : [];
        const hasWinSillObj = ordered.some(
          (it) =>
            it.relation === 'on_windowsill' ||
            /pencere\s*[öo]n|cam\s*[öo]n|denizlik|windowsill|window\s*sill/i.test(
              `${it.nameTr} ${it.visualDescriptionEn || ''}`
            )
        );
        const inferredSillCm =
          typeof orientedStyle.windowSillHeightCm === 'number' && Number.isFinite(orientedStyle.windowSillHeightCm)
            ? Math.max(0, Math.min(155, Math.round(orientedStyle.windowSillHeightCm)))
            : orientedStyle.hasMezzanine
            ? 10
            : orientedStyle.windowHasDeepSill || hasWinSillObj
            ? 88
            : 35;
        return winWalls.map((ww) => {
          const wLenCm = Math.round((ww === 'north' || ww === 'south' ? tRoom.w : tRoom.d) * 100);
          return {
            wall: ww,
            offsetCm: Math.round(wLenCm * (orientedStyle.hasMezzanine ? 0.32 : 0.5)),
            widthCm: orientedStyle.hasMezzanine ? 150 : Math.min(wLenCm - 50, 220),
            sillHeightCm: inferredSillCm,
            hasSill: inferredSillCm >= 25 || Boolean(orientedStyle.windowHasDeepSill) || hasWinSillObj,
          };
        });
      }
      return project.windows.map((w) => ({
        wall: w.wall,
        offsetCm: w.offsetCm,
        widthCm: w.widthCm,
        sillHeightCm: w.sillHeightCm,
        hasSill: w.hasSill,
      }));
    })();

    // Stage 2: Enforce architectural parent-child, windowsill AND hard doorway/passage clearance inside target room!
    const localBuilt = builtObjects.map((o) => ({ ...o, x: o.x - tRoom.cx, z: o.z - tRoom.cz }));
    const localSolved = applyArchitecturalRelationships(
      localBuilt,
      sourceMap,
      { ...project, widthM: tRoom.w, depthM: tRoom.d },
      effectiveCeilingM,
      tRoom.isMain ? mezBounds : null,
      solverWindows,
      doorOpenings
    );
    const solvedObjects = localSolved.map((o) => ({
      ...o,
      x: Number((o.x + tRoom.cx).toFixed(3)),
      z: Number((o.z + tRoom.cz).toFixed(3)),
    }));

    // When focus prompt targets specific items only OR non-destructive append mode is active, don't overwrite room finishes blindly
    const styleForScene = userFocusPrompt.trim() && !replaceExisting ? null : orientedStyle;
    onApplyPinterestScene(solvedObjects, styleForScene, replaceExisting, tRoom.id);
    setJobs((prev) => {
      const next = { ...prev };
      for (const [id, patch] of Object.entries(jobPatches)) {
        next[id] = { ...(next[id] || { selected: true, status: 'done' }), ...patch };
      }
      return next;
    });

    // Build combined room object list for Stage 3 verification (preserving kept objects from non-destructive mode!)
    const otherRoomObjs = project.objects.filter((o) => !isObjInRoomRect(o, tRoom));
    const keptTargetObjs = replaceExisting ? [] : project.objects.filter((o) => isObjInRoomRect(o, tRoom));
    const fullSceneObjs = [...otherRoomObjs, ...keptTargetObjs, ...solvedObjects];

    if (autoVerifyAfterBuild && tRoom.isMain) {
      // Reset monotonic memory for this fresh build, then auto-optimize silently until >= 75%!
      bestQaRef.current = null;
      await runVisualSelfCritique(
        fullSceneObjs,
        styleForScene,
        imgUrl,
        sourceMap,
        effectiveCeilingM,
        mezSpec,
        true,
        focusConstraintOverride
      );
    } else {
      setStatusBanner(
        `${solvedObjects.length} parça ${tRoom.name} içine yerleştirildi${mezSpec ? ' (2 katlı asma kat dahil!)' : ''}!`
      );
      onToast(`${solvedObjects.length} parça ${tRoom.name} içine eklendi!`);
    }
  };

  /**
   * STAGE 3 — Silent Self-Healing Multi-Pass Verification Loop (Items #1 & #6):
   * Automatically runs background verify+refine passes until matchScore >= 75% (up to 3 passes)
   * WITHOUT showing ugly low intermediate scores, AND strictly enforces a Monotonic Best-State
   * Rollback Guard so the visual accuracy can NEVER regress backwards (e.g., 52% -> 28%)!
   */
  const runVisualSelfCritique = async (
    currentObjs: ArchPlacedObject[],
    styleCtx: PinterestRoomStyle | null,
    origImgUrl: string,
    sourceMapInput?: Map<string, PinterestDetectedObject>,
    ceilingOverride?: number,
    mezOverride?: ArchMezzanine | null,
    isAutoPipeline = false,
    focusConstraintOverride?: string
  ) => {
    setRefining(true);
    const TARGET_SCORE = 75;
    const MAX_PASSES = isAutoPipeline ? 3 : 2;
    const photoSig = origImgUrl.slice(0, 120);

    // Preserve previous monotonic best score if user clicked manual re-verify on the same photo!
    const priorBest =
      bestQaRef.current && bestQaRef.current.photoSig === photoSig
        ? bestQaRef.current
        : null;

    let bestScore = priorBest ? priorBest.score : -1;
    let bestObjects: ArchPlacedObject[] = priorBest ? [...priorBest.objects] : [...currentObjs];
    let bestRoomFixes: VisualRefineRoomFix | null = priorBest ? priorBest.roomFixes : null;
    let bestCritique = priorBest?.critiqueTr || '';
    let bestModel = priorBest?.model || '';

    let workingObjs = [...currentObjs];
    let workingCeil = ceilingOverride || project.ceilingM;
    let workingMez: ArchMezzanine | null = mezOverride !== undefined ? mezOverride : project.mezzanine || null;
    let totalApplied = 0;
    let totalAdded = 0;
    let passesRun = 0;

    setStatusBanner('MekanAR Mimari Motoru yerleşimi ve oranları otomatik kalibre ediyor...');

    try {
      for (let pass = 1; pass <= MAX_PASSES; pass++) {
        passesRun = pass;
        if (pass > 1) {
          setStatusBanner(`Otomatik hassas hizalama yapılıyor (Tur ${pass}/${MAX_PASSES})...`);
        }

        // Wait for Three.js WebGL camera & geometry rebuild to draw a fresh clean frame
        await new Promise((r) => setTimeout(r, 750));
        const snap3d = onCaptureViewport();
        if (!snap3d) break;

        const summary = `${styleCtx?.styleNameTr || 'Mimari Oda'} · Tavan ${workingCeil.toFixed(2)}m · ${
          workingMez?.enabled ? `2 Katlı Asma Kat (${Math.round(workingMez.heightM * 100)}cm)` : 'Tek Kat'
        }`;

        const qa = await verifyAndRefinePinterestRoom({
          originalPhotoDataUrl: origImgUrl,
          rendered3dDataUrl: snap3d,
          roomSummary: summary,
          roomWidthM: project.widthM,
          roomDepthM: project.depthM,
          roomCeilingM: workingCeil,
          placedObjects: workingObjs as unknown as Array<Record<string, unknown>>,
          userPrompt: focusConstraintOverride ?? userFocusPrompt,
          geminiKey,
        });

        // MONOTONIC NON-REGRESSION CHECK (Item #6 fix!):
        // Never allow a refinement pass to make the 3D scene WORSE than our best verified state!
        if (qa.matchScore >= bestScore) {
          bestScore = qa.matchScore;
          bestObjects = workingObjs.map((o) => ({ ...o }));
          bestRoomFixes = workingMez?.enabled
            ? { ...(bestRoomFixes || {}), enableMezzanine: true, mezzanineHeightCm: Math.round(workingMez.heightM * 100) }
            : bestRoomFixes;
          bestCritique = qa.critiqueTr;
          bestModel = qa.model;
        } else {
          // Score dropped (e.g. 52% -> 28%)! Immediately roll back to the highest-scoring layout and stop!
          if (onRefinePinterestScene) {
            onRefinePinterestScene(bestObjects, bestRoomFixes, 'main');
          } else {
            onApplyPinterestScene(bestObjects, styleCtx, true, 'main');
          }
          break;
        }

        // Reached >= 75% threshold OR no more fixes suggested -> lock in best state and stop!
        const hasActionableFixes =
          (qa.objectFixes && qa.objectFixes.length > 0) ||
          (qa.missingObjects && qa.missingObjects.length > 0) ||
          Boolean(qa.roomFixes?.removeWindows || qa.roomFixes?.enableMezzanine);

        if (qa.matchScore >= TARGET_SCORE || !hasActionableFixes) {
          break;
        }

        // Apply surgical fixes to produce next candidate scene for the next verification pass
        const updatedCeil = qa.roomFixes?.enableMezzanine && workingCeil < 3.85 ? 4.1 : workingCeil;
        const updatedMez: ArchMezzanine | undefined = qa.roomFixes?.enableMezzanine
          ? {
              enabled: true,
              anchorWall: workingMez?.anchorWall || 'north',
              heightM: (qa.roomFixes.mezzanineHeightCm || 205) / 100,
              depthM: workingMez?.depthM || Math.round(project.depthM * 52) / 100,
              widthRatio: workingMez?.widthRatio || 0.78,
              stairGapSide: workingMez?.stairGapSide || 'west',
              thicknessM: 0.16,
              deckColorHex: workingMez?.deckColorHex || styleCtx?.floorTintHex || '#c9b092',
              railingStyle: workingMez?.railingStyle || 'none',
              underLed: true,
            }
          : workingMez || undefined;

        const { objects: refinedObjs, appliedCount } = applyVisualCritiqueFixes(workingObjs, qa.objectFixes, {
          widthM: project.widthM,
          depthM: project.depthM,
          ceilingM: updatedCeil,
          mezzanine: updatedMez,
        });

        const addedObjs: ArchPlacedObject[] = [];
        const addedDetected: PinterestDetectedObject[] = [];
        if (qa.missingObjects && qa.missingObjects.length > 0 && !userFocusPrompt.trim()) {
          const mezB = getMezzanineBounds({
            widthM: project.widthM,
            depthM: project.depthM,
            ceilingM: updatedCeil,
            mezzanine: updatedMez,
          });
          const occG: OBB2D[] = refinedObjs
            .filter((o) => (o.floorLevel || 0) === 0 && o.mountMode !== 'rug' && o.mountMode !== 'ceiling')
            .map((o) => ({ id: o.id, x: o.x, z: o.z, rot: o.rot, halfW: o.widthM * 0.5, halfD: o.depthM * 0.5 }));
          const occU: OBB2D[] = refinedObjs
            .filter((o) => o.floorLevel === 1 && o.mountMode !== 'rug' && o.mountMode !== 'ceiling')
            .map((o) => ({ id: o.id, x: o.x, z: o.z, rot: o.rot, halfW: o.widthM * 0.5, halfD: o.depthM * 0.5 }));
          const wcG: Record<WallId, WallSlot[]> = { north: [], east: [], south: [], west: [] };
          const wcU: Record<WallId, WallSlot[]> = { north: [], east: [], south: [], west: [] };
          for (const miss of qa.missingObjects.slice(0, 2)) {
            const built = await buildInstant3DObject(
              miss,
              origImgUrl,
              occG,
              wcG,
              occU,
              wcU,
              updatedCeil,
              mezB,
              updatedMez || null
            );
            addedObjs.push(built.obj);
            addedDetected.push(miss);
          }
        }

        const combined = [...refinedObjs, ...addedObjs];
        const srcMap = new Map<string, PinterestDetectedObject>(sourceMapInput || []);
        detected.forEach((d) => srcMap.set(d.id, d));
        addedDetected.forEach((d) => srcMap.set(d.id, d));

        const qaWindows: SolverWindowSpec[] = project.windows.map((w) => ({
          wall: w.wall,
          offsetCm: w.offsetCm,
          widthCm: w.widthCm,
          sillHeightCm:
            typeof qa.roomFixes?.windowSillHeightCm === 'number' && Number.isFinite(qa.roomFixes.windowSillHeightCm)
              ? Math.max(0, Math.min(155, Math.round(qa.roomFixes.windowSillHeightCm)))
              : w.sillHeightCm,
          hasSill: w.hasSill,
        }));

        const nextCandidate = applyArchitecturalRelationships(
          combined,
          srcMap,
          project,
          updatedCeil,
          getMezzanineBounds({
            widthM: project.widthM,
            depthM: project.depthM,
            ceilingM: updatedCeil,
            mezzanine: updatedMez,
          }),
          qaWindows,
          getRoomDoorOpenings(project, 'main')
        );

        totalApplied += appliedCount;
        totalAdded += addedObjs.length;
        workingObjs = nextCandidate;
        workingCeil = updatedCeil;
        workingMez = updatedMez || null;

        if (addedDetected.length > 0) {
          setDetected((prev) => [...prev, ...addedDetected]);
          setJobs((prev) => {
            const next = { ...prev };
            addedDetected.forEach((d) => {
              next[d.id] = { selected: true, status: 'done', progressText: 'Otomatik kontrol ile eklendi' };
            });
            return next;
          });
        }

        if (onRefinePinterestScene) {
          onRefinePinterestScene(workingObjs, qa.roomFixes, 'main');
        } else {
          onApplyPinterestScene(workingObjs, styleCtx, true, 'main');
        }

        // If this was the LAST pass and we applied edits, run one quick final verification score
        // so we can guarantee the final edits didn't regress below bestScore!
        if (pass === MAX_PASSES && (appliedCount > 0 || addedObjs.length > 0)) {
          await new Promise((r) => setTimeout(r, 700));
          const finalSnap = onCaptureViewport();
          if (finalSnap) {
            const finalCheck = await verifyAndRefinePinterestRoom({
              originalPhotoDataUrl: origImgUrl,
              rendered3dDataUrl: finalSnap,
              roomSummary: summary,
              roomWidthM: project.widthM,
              roomDepthM: project.depthM,
              roomCeilingM: workingCeil,
              placedObjects: workingObjs as unknown as Array<Record<string, unknown>>,
              userPrompt: userFocusPrompt,
              geminiKey,
            }).catch(() => null);

            if (finalCheck) {
              if (finalCheck.matchScore >= bestScore) {
                bestScore = finalCheck.matchScore;
                bestObjects = workingObjs.map((o) => ({ ...o }));
                bestRoomFixes = qa.roomFixes;
                bestCritique = finalCheck.critiqueTr;
                bestModel = finalCheck.model;
              } else {
                // Roll back final edits that hurt the score!
                if (onRefinePinterestScene) {
                  onRefinePinterestScene(bestObjects, bestRoomFixes, 'main');
                } else {
                  onApplyPinterestScene(bestObjects, styleCtx, true, 'main');
                }
              }
            }
          }
        }
      }

      if (bestScore >= 0) {
        bestQaRef.current = {
          score: bestScore,
          objects: bestObjects,
          roomFixes: bestRoomFixes,
          critiqueTr: bestCritique,
          model: bestModel,
          photoSig,
        };
        setQaResult({
          matchScore: bestScore,
          critiqueTr: bestCritique,
          fixedCount: totalApplied,
          addedCount: totalAdded,
          model: bestModel,
          passesRun,
        });
        setStatusBanner(
          `✓ Mimari kalibrasyon tamamlandı (${bestObjects.length} parça · Uyum %${bestScore}${
            totalApplied > 0 ? ` · ${totalApplied} iyileştirme` : ''
          }).`
        );
        onToast(`3B oda otomatik kalibre edildi (Uyum %${bestScore})!`);
      }
    } catch (err) {
      setStatusBanner(
        `${currentObjs.length} parça 3B odaya kuruldu (${
          err instanceof Error ? err.message.slice(0, 90) : 'ince ayar yapılabilir'
        }).`
      );
    } finally {
      setRefining(false);
    }
  };

  const appendInspirationDataUrl = (dataUrl: string, customToast?: string) => {
    const photoIdx = nextPhotoNumRef.current++;
    const newPhoto: PinterestSourcePhoto = {
      id: `ph-${Date.now()}-${photoIdx}`,
      index: photoIdx,
      dataUrl,
      style: null,
      analyzed: false,
    };
    const hadExisting = photosLenRef.current > 0;
    if (!hadExisting) {
      // Guarantee ZERO stale ghost items from an earlier cleared session!
      setDetected([]);
      setMaterialPool([]);
      setJobs({});
      setPoolFilter('all');
    }
    setPhotos((prev) => [...prev, newPhoto]);
    setActivePhotoId(newPhoto.id);
    setUserFocusPrompt('');
    setPanelTab('setup');
    if (customToast) {
      onToast(customToast);
    } else if (hadExisting) {
      onToast(`Foto ${photoIdx} eklendi — yeni oda olarak kurmak için "+ Yeni Oda Ekle" kullanabilirsin.`);
    }
    setQaResult(null);
    bestQaRef.current = null;
    setDrawMode('off');
    setDraftBox(null);
    setStatusBanner(null);
  };

  const handleUploadInspiration = async (file: File | null) => {
    if (!file) return;
    try {
      const norm = await normalizeRoomPhoto(file, 1400);
      appendInspirationDataUrl(norm.dataUrl);
    } catch {
      onToast('Fotoğraf okunamadı — lütfen JPG/PNG/WebP seçin.');
    }
  };

  const openCameraQrModal = () => {
    const nextSession = createCameraSessionId();
    seenRemotePhotoIdsRef.current.clear();
    setCameraQrSessionId(nextSession);
    setCameraQrCopied(false);
    setCameraQrReceivedCount(0);
    setCameraQrSyncOnline('checking');
    setCameraQrOpen(true);
  };

  const handleCameraButtonClick = () => {
    if (isTouchMobileDevice()) {
      directCameraInputRef.current?.click();
      return;
    }
    openCameraQrModal();
  };

  const cameraQrUrl = `${getPublicOrigin()}/mimari?kamera=${encodeURIComponent(cameraQrSessionId)}`;

  useEffect(() => {
    if (!cameraQrOpen) return;
    let cancelled = false;

    const pollOnce = async () => {
      try {
        const res = await fetch(
          `/api/projects?action=pollPhonePhoto&session=${encodeURIComponent(cameraQrSessionId)}`,
          { cache: 'no-store' }
        );
        if (cancelled) return;
        if (!res.ok) {
          setCameraQrSyncOnline('direct');
          return;
        }
        const json = await res.json();
        if (cancelled) return;
        if (json?.ok) {
          setCameraQrSyncOnline('live');
          const list = Array.isArray(json.photos) ? json.photos : [];
          for (const item of list) {
            if (!item?.id || typeof item.dataUrl !== 'string') continue;
            if (seenRemotePhotoIdsRef.current.has(item.id)) continue;
            seenRemotePhotoIdsRef.current.add(item.id);
            appendInspirationDataUrl(
              item.dataUrl,
              'Telefondan çekilen fotoğraf otomatik olarak bilgisayara aktarıldı!'
            );
            setCameraQrReceivedCount((c) => c + 1);
          }
        }
      } catch {
        if (!cancelled) setCameraQrSyncOnline('direct');
      }
    };

    void pollOnce();
    const timer = window.setInterval(() => {
      void pollOnce();
    }, 2200);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [cameraQrOpen, cameraQrSessionId]);

  const handleMobileQrFilePicked = async (file: File | null) => {
    if (!file) return;
    setMobileUploading(true);
    try {
      const norm = await normalizeRoomPhoto(file, 1400);
      appendInspirationDataUrl(norm.dataUrl);
      setMobileLastPreview(norm.dataUrl);

      const session = (incomingCameraSession || '').trim();
      const canSyncToPc = /^cam-[a-z0-9_-]{6,36}$/i.test(session);
      if (canSyncToPc) {
        try {
          const resp = await fetch('/api/projects?action=uploadPhonePhoto', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ session, dataUrl: norm.dataUrl }),
          });
          const data = await resp.json().catch(() => null);
          if (resp.ok && data?.ok) {
            setMobileSentCount((c) => c + 1);
            setMobileSyncState('sent');
            onToast('Fotoğraf bilgisayarına gönderildi!');
          } else {
            setMobileSyncState('local_only');
          }
        } catch {
          setMobileSyncState('local_only');
        }
      } else {
        setMobileSyncState('local_only');
      }
    } catch {
      onToast('Fotoğraf okunamadı — lütfen tekrar deneyin.');
    } finally {
      setMobileUploading(false);
    }
  };

  const removeSourcePhoto = (photoId: string) => {
    const remaining = photos.filter((p) => p.id !== photoId);
    setPhotos(remaining);
    if (activePhotoId === photoId) {
      setActivePhotoId(remaining[remaining.length - 1]?.id || null);
    }
    if (poolFilter === photoId) setPoolFilter('all');
    setDetected((prev) => prev.filter((d) => d.sourcePhotoId !== photoId));
    setMaterialPool((prev) => prev.filter((m) => m.sourcePhotoId !== photoId));
    setDrawMode('off');
    if (remaining.length === 0) {
      nextPhotoNumRef.current = 1;
      setQaResult(null);
      setStatusBanner(null);
    }
  };

  const clearAllPhotos = () => {
    setPhotos([]);
    setActivePhotoId(null);
    setDetected([]);
    setMaterialPool([]);
    setJobs({});
    setPoolFilter('all');
    setQaResult(null);
    bestQaRef.current = null;
    setDrawMode('off');
    setStatusBanner(null);
    nextPhotoNumRef.current = 1;
  };

  const handleAddCustomMaterial = () => {
    const defaultLabel =
      customMatKind === 'floor'
        ? `Özel Zemin · ${FLOOR_LABELS_TR[customMatFloor]}`
        : customMatKind === 'curtain'
        ? 'Özel Perde Kumaşı'
        : customMatKind === 'accentWall'
        ? `Özel Panel · ${WALL_PATTERN_LABELS_TR[customMatWallPat]}`
        : `Özel Duvar · ${WALL_PATTERN_LABELS_TR[customMatWallPat]}`;
    const entry: PinterestMaterialEntry = {
      id: `custom-mat-${Date.now()}`,
      sourcePhotoId: activePhoto?.id || 'custom',
      sourceLabel: activePhoto ? `Foto ${activePhoto.index} +` : 'Özel',
      kind: customMatKind,
      label: customMatName.trim() || defaultLabel,
      colorHex: customMatHex,
      wallPattern: customMatKind === 'wall' || customMatKind === 'accentWall' ? customMatWallPat : undefined,
      floorMaterial: customMatKind === 'floor' ? customMatFloor : undefined,
    };
    setMaterialPool((prev) => [entry, ...prev]);
    onApplySingleMaterial?.(entry, targetRoomId);
    setCustomMatName('');
    setShowAddMaterialForm(false);
  };

  const handleAnalyze = async () => {
    if (!photoDataUrl || !activePhoto) return;
    const curPhoto = activePhoto;
    const tRoom = getTargetRoomRect();
    setAnalyzing(true);
    setQaResult(null);
    bestQaRef.current = null;
    setDrawMode('off');
    setStatusBanner(`Foto ${curPhoto.index} taranıyor — tüm eşya ve detaylar çıkarılıyor (${tRoom.name})...`);
    try {
      let res = await analyzePinterestRoom({
        imageDataUrl: curPhoto.dataUrl,
        roomWidthM: tRoom.w,
        roomDepthM: tRoom.d,
        roomCeilingM: project.ceilingM,
        userPrompt: userFocusPrompt,
        geminiKey,
      });

      // Automatic safety retry if first pass returned 0 objects (e.g. stale filter or transient Vision empty response)
      if (!Array.isArray(res.detectedObjects) || res.detectedObjects.length === 0) {
        setStatusBanner(`Foto ${curPhoto.index} derinlemesine yeniden taranıyor (${tRoom.name})...`);
        res = await analyzePinterestRoom({
          imageDataUrl: curPhoto.dataUrl,
          roomWidthM: tRoom.w,
          roomDepthM: tRoom.d,
          roomCeilingM: project.ceilingM,
          userPrompt: '',
          geminiKey,
        });
      }

      // Filter out curtains/windows emitted as fake wall_art when roomStyle already builds real 3D curtains
      const hasArchitecturalCurtains =
        Boolean(res.roomStyle?.hasVisibleWindow) ||
        (Array.isArray(res.roomStyle?.windowWalls) && res.roomStyle.windowWalls.length > 0);
      const filteredRawObjects = res.detectedObjects.filter((o) => {
        if (
          hasArchitecturalCurtains &&
          (o.parametricKind === 'wall_art' || o.parametricKind === 'wall_mirror' || o.category === 'Dekor') &&
          /(perde|curtain|drape|tül\b|pencere|window)/i.test(`${o.id} ${o.nameTr}`)
        ) {
          return false;
        }
        return true;
      });

      const taggedObjects: PoolDetectedItem[] = filteredRawObjects.map((o) => ({
        ...o,
        id: `${curPhoto.id}-${o.id}`,
        // Preserve parent-child anchor links after prefixing ids! (Previously broke ALL TV-above-baza & flower-on-baza anchors!)
        anchorToId: o.anchorToId ? `${curPhoto.id}-${o.anchorToId}` : '',
        sourcePhotoId: curPhoto.id,
        sourcePhotoIndex: curPhoto.index,
      }));
      const extractedMaterials = res.roomStyle
        ? buildMaterialEntriesFromStyle(curPhoto.id, `Foto ${curPhoto.index}`, res.roomStyle)
        : [];

      const validPhotoIds = new Set(photos.map((p) => p.id));
      validPhotoIds.add(curPhoto.id);
      setPhotos((prev) =>
        prev.map((p) => (p.id === curPhoto.id ? { ...p, style: res.roomStyle, analyzed: true } : p))
      );
      setDetected((prev) => [
        ...prev.filter((d) => d.sourcePhotoId !== curPhoto.id && (!d.sourcePhotoId || validPhotoIds.has(d.sourcePhotoId))),
        ...taggedObjects,
      ]);
      setMaterialPool((prev) => [
        ...prev.filter((m) => m.sourcePhotoId !== curPhoto.id && (!m.sourcePhotoId || validPhotoIds.has(m.sourcePhotoId))),
        ...extractedMaterials,
      ]);
      setJobs((prev) => {
        const next = { ...prev };
        taggedObjects.forEach((o) => {
          next[o.id] = { selected: true, status: 'idle' };
        });
        return next;
      });

      // Full-room analysis cleanly replaces ONLY the target room's old furniture & wall panels (adjacent rooms stay untouched!).
      // If user typed a narrow focus prompt (e.g. "Sadece sehpa") or explicitly picked "Mevcut Odaya Ekle", append non-destructively!
      const effectiveReplace = userFocusPrompt.trim() ? false : replaceExistingOnBuild;

      if (autoPopulateOnAnalyze && taggedObjects.length > 0) {
        setStatusBanner(
          `Adım 2/3 · Foto ${curPhoto.index} içindeki ${taggedObjects.length} parça ve ${extractedMaterials.length} malzeme odaya ekleniyor...`
        );
        await assembleAllInstantIn3D(taggedObjects, res.roomStyle, curPhoto.dataUrl, effectiveReplace);
        onSceneReadyForRender?.({
          photoId: curPhoto.id,
          photoIndex: curPhoto.index,
          photoDataUrl: curPhoto.dataUrl,
          roomId: tRoom.id,
          roomName: tRoom.name,
          itemCount: taggedObjects.length,
        });
      } else if (taggedObjects.length === 0) {
        setStatusBanner(
          `Foto ${curPhoto.index} için eşya ayrıştırılamadı (yapay zekâ yoğunluğu) — tekrar deneyin veya "+ Çiz" ile manuel seçin.`
        );
        setPanelTab('setup');
        onToast('Eşya ayrıştırılamadı — lütfen tekrar tarayın.');
      } else {
        setStatusBanner(
          `Foto ${curPhoto.index} içinde ${taggedObjects.length} parça bulundu — hangilerini odaya ekleyeyim? İstemediklerinin tikini kaldırıp ekle.`
        );
        setPoolFilter(curPhoto.id);
        setPanelTab('items');
        onToast(`${taggedObjects.length} parça bulundu — hangilerini ekleyeceğini seçebilirsin!`);
        void Promise.all(
          taggedObjects.map(async (item) => {
            const url = await cropBoxFromDataUrl(curPhoto.dataUrl, item.box2d, 0.025).catch(() => undefined);
            if (!url) return;
            setJobs((prev) => (prev[item.id] ? { ...prev, [item.id]: { ...prev[item.id], cropPreviewUrl: url } } : prev));
          })
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pinterest analizi başarısız oldu.';
      setStatusBanner(`Hata: ${msg}`);
      onToast(msg);
    } finally {
      setAnalyzing(false);
    }
  };

  const updateDetectedItem = (id: string, patch: Partial<PinterestDetectedObject>) => {
    setDetected((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const removeDetectedItem = (id: string) => {
    const placed = findPlacedObjForItem(id);
    if (placed) onRemoveObjectInRoom(placed.id);
    setDetected((prev) => prev.filter((it) => it.id !== id));
    setJobs((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    if (hoveredId === id) setHoveredId(null);
    if (drawMode === id) setDrawMode('off');
  };

  // Interactive Pointer Drag on the Pinterest Photo (draw new item or redraw tight box!)
  const getRelativePct = (clientX: number, clientY: number) => {
    const el = photoWrapRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1000, Math.round(((clientX - rect.left) / Math.max(1, rect.width)) * 1000)));
    const y = Math.max(0, Math.min(1000, Math.round(((clientY - rect.top) / Math.max(1, rect.height)) * 1000)));
    return { x, y };
  };

  const handlePhotoPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drawMode === 'off') return;
    const pt = getRelativePct(e.clientX, e.clientY);
    if (!pt) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraftBox({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
  };

  const handlePhotoPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draftBox || drawMode === 'off') return;
    const pt = getRelativePct(e.clientX, e.clientY);
    if (!pt) return;
    setDraftBox((prev) => (prev ? { ...prev, x1: pt.x, y1: pt.y } : null));
  };

  const handlePhotoPointerUp = async (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draftBox || drawMode === 'off' || !photoDataUrl) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const xmin = Math.min(draftBox.x0, draftBox.x1);
    const xmax = Math.max(draftBox.x0, draftBox.x1);
    const ymin = Math.min(draftBox.y0, draftBox.y1);
    const ymax = Math.max(draftBox.y0, draftBox.y1);
    const activeDrawTarget = drawMode;
    setDraftBox(null);
    setDrawMode('off');

    if (xmax - xmin < 28 || ymax - ymin < 28) {
      onToast('Daha büyük bir dikdörtgen sürükleyerek eşyayı seçin.');
      return;
    }

    const box2d: [number, number, number, number] = [ymin, xmin, ymax, xmax];
    const preview = await cropBoxFromDataUrl(photoDataUrl, box2d, 0.02).catch(() => undefined);

    if (activeDrawTarget !== 'new') {
      updateDetectedItem(activeDrawTarget, { box2d });
      setJobs((prev) => ({
        ...prev,
        [activeDrawTarget]: {
          ...(prev[activeDrawTarget] || { selected: true, status: 'idle' }),
          cropPreviewUrl: preview,
          studioPreviewUrl: undefined,
          errorMsg: undefined,
        },
      }));
      onToast('Seçim kutusu güncellendi — kırpım önizlemesi yenilendi.');
      return;
    }

    const newId = `${activePhoto?.id || 'ph'}-drawn-${Date.now()}`;
    const cx = ((xmin + xmax) * 0.5) / 1000;
    const cy = ((ymin + ymax) * 0.5) / 1000;
    const sampled = preview ? await sampleDominantHexFromDataUrl(preview) : '#8b7f70';
    const placeholder: PoolDetectedItem = {
      id: newId,
      sourcePhotoId: activePhoto?.id,
      sourcePhotoIndex: activePhoto?.index,
      nameTr: 'Seçilen Parça (Tanımlanıyor...)',
      category: 'Dekor',
      primaryColorHex: sampled,
      accentColorHex: '#2a2927',
      box2d,
      widthCm: 90,
      depthCm: 60,
      heightCm: 90,
      mountMode: 'floor',
      suggestedWall: 'north',
      elevationCm: 0,
      relativeX: Number(((cx - 0.5) * 1.4).toFixed(2)),
      relativeZ: Number(((cy - 0.5) * 1.4).toFixed(2)),
      facingDeg: 0,
      visualDescriptionEn: 'Exact cropped furniture or decor piece selected from the room photo',
    };
    setDetected((prev) => [...prev, placeholder]);
    setJobs((prev) => ({
      ...prev,
      [newId]: { selected: true, status: 'idle', cropPreviewUrl: preview },
    }));
    setHoveredId(newId);

    if (preview && hasGeminiAccess) {
      const info = await identifyCroppedPinterestObject({
        croppedImageDataUrl: preview,
        fullRoomImageDataUrl: photoDataUrl,
        geminiKey,
      });
      const finalItem: PinterestDetectedObject = info
        ? {
            ...placeholder,
            nameTr: info.nameTr || 'Seçilen Parça',
            category: info.category || 'Dekor',
            parametricKind: info.parametricKind,
            primaryColorHex: isValidHexColor(info.primaryColorHex) ? info.primaryColorHex : sampled,
            accentColorHex: isValidHexColor(info.accentColorHex) ? info.accentColorHex : '#2a2927',
            widthCm: Number(info.widthCm) || 90,
            depthCm: Number(info.depthCm) || 60,
            heightCm: Number(info.heightCm) || 90,
            mountMode: info.mountMode || 'floor',
            elevationCm: Number(info.elevationCm) || 0,
            visualDescriptionEn: info.visualDescriptionEn || placeholder.visualDescriptionEn,
          }
        : { ...placeholder, nameTr: 'Özel Seçilen Parça' };

      updateDetectedItem(newId, finalItem);
      // Place immediately in active target 3D room!
      const tRoom = getTargetRoomRect();
      const occupied: OBB2D[] = project.objects
        .filter((o) => o.mountMode !== 'rug' && o.mountMode !== 'ceiling' && o.y < 0.8 && isObjInRoomRect(o, tRoom))
        .map((o) => ({
          id: o.id,
          x: o.x - tRoom.cx,
          z: o.z - tRoom.cz,
          rot: o.rot,
          halfW: o.widthM * 0.5,
          halfD: o.depthM * 0.5,
        }));
      const built = await buildInstant3DObject(finalItem, photoDataUrl, occupied, { north: [], east: [], south: [], west: [] }, [], { north: [], east: [], south: [], west: [] }, project.ceilingM, getMezzanineBounds(project), project.mezzanine?.enabled ? project.mezzanine : null, tRoom);
      onAddGeneratedObject(built.obj);
      setJobs((prev) => ({
        ...prev,
        [newId]: {
          ...(prev[newId] || { selected: true }),
          status: 'done',
          cropPreviewUrl: built.cropPreview,
          progressText: `${tRoom.name} içine eklendi`,
        },
      }));
      onToast(`"${finalItem.nameTr}" ${tRoom.name} içine eklendi!`);
    } else {
      updateDetectedItem(newId, { nameTr: 'Özel Seçilen Parça' });
    }
  };

  /**
   * Instant 0.1s placement of a single item into the chosen target 3D room!
   */
  const placeSingleInstantIn3D = async (item: PoolDetectedItem) => {
    const itemPhotoUrl = getPhotoUrlForItem(item);
    if (!itemPhotoUrl) return;
    const tRoom = getTargetRoomRect();
    const occupied: OBB2D[] = project.objects
      .filter((o) => o.mountMode !== 'rug' && o.mountMode !== 'ceiling' && o.y < 0.8 && o.pinterestItemId !== item.id && isObjInRoomRect(o, tRoom))
      .map((o) => ({
        id: o.id,
        x: o.x - tRoom.cx,
        z: o.z - tRoom.cz,
        rot: o.rot,
        halfW: o.widthM * 0.5,
        halfD: o.depthM * 0.5,
      }));
    const singleDoors = getRoomDoorOpenings(project, tRoom.id);
    const singleWallCursors: Record<WallId, WallSlot[]> = { north: [], east: [], south: [], west: [] };
    for (const d of singleDoors) {
      singleWallCursors[d.wall].push({
        along: d.centerAlongM,
        halfW: d.widthM * 0.5 + 0.14,
        y0: 0,
        y1: Math.min(project.ceilingM, d.heightM + 0.15),
      });
    }
    const built = await buildInstant3DObject(item, itemPhotoUrl, occupied, singleWallCursors, [], { north: [], east: [], south: [], west: [] }, project.ceilingM, getMezzanineBounds(project), project.mezzanine?.enabled ? project.mezzanine : null, tRoom);
    // Run single-item placement through universal surface, windowsill & doorway clearance solver!
    const roomWindows: SolverWindowSpec[] = getRoomWindowOpenings(project, tRoom.id);
    const existingLocal = project.objects
      .filter((o) => o.pinterestItemId !== item.id && isObjInRoomRect(o, tRoom))
      .map((o) => ({ ...o, x: o.x - tRoom.cx, z: o.z - tRoom.cz }));
    const builtLocal = { ...built.obj, x: built.obj.x - tRoom.cx, z: built.obj.z - tRoom.cz };
    const singleMap = new Map<string, PinterestDetectedObject>([[item.id, item]]);
    const solvedSingleList = applyArchitecturalRelationships(
      [...existingLocal, builtLocal],
      singleMap,
      { ...project, widthM: tRoom.w, depthM: tRoom.d },
      project.ceilingM,
      tRoom.isMain ? getMezzanineBounds(project) : null,
      roomWindows,
      singleDoors
    );
    const solvedItem = solvedSingleList.find((o) => o.id === built.obj.id) || builtLocal;
    const placedObj: ArchPlacedObject = {
      ...solvedItem,
      x: Number((solvedItem.x + tRoom.cx).toFixed(3)),
      z: Number((solvedItem.z + tRoom.cz).toFixed(3)),
    };
    onAddGeneratedObject(placedObj);
    setJobs((prev) => ({
      ...prev,
      [item.id]: {
        ...(prev[item.id] || { selected: true }),
        status: 'done',
        cropPreviewUrl: built.cropPreview,
        rawCropUrl: built.rawCrop,
        progressText: `${tRoom.name} içinde — tıklayıp düzenle`,
      },
    }));
    onToast(`"${item.nameTr}" ${tRoom.name} içine yerleştirildi!`);
  };

  /**
   * Optional High-Detail Sculptural Upgrade: replaces an item in-place with a RunPod Hunyuan3D-2.1 2K PBR .GLB!
   */
  const upgradeItemWithRunPod3D = async (item: PoolDetectedItem) => {
    const itemPhotoUrl = getPhotoUrlForItem(item);
    if (!itemPhotoUrl) return;
    setJobs((prev) => ({
      ...prev,
      [item.id]: {
        ...(prev[item.id] || { selected: true }),
        status: 'isolating',
        progressText: '2K PBR için hazırlanıyor...',
        errorMsg: undefined,
      },
    }));

    try {
      const croppedUrl = await cropBoxFromDataUrl(itemPhotoUrl, item.box2d, 0.025);
      let modelInputImage = croppedUrl;
      let usedDirectCrop = false;

      if (hasGeminiAccess && !geminiImageQuotaBlockedRef.current) {
        try {
          const iso = await isolatePinterestObject({
            fullRoomImageDataUrl: itemPhotoUrl,
            croppedImageDataUrl: croppedUrl,
            item,
            geminiKey,
          });
          modelInputImage = iso.studioImageDataUrl;
        } catch (isoErr) {
          const errStr = isoErr instanceof Error ? isoErr.message : String(isoErr);
          usedDirectCrop = true;
          if (isGeminiQuotaZeroError(errStr)) {
            geminiImageQuotaBlockedRef.current = true;
          }
        }
      } else {
        usedDirectCrop = true;
      }

      setJobs((prev) => ({
        ...prev,
        [item.id]: {
          ...(prev[item.id] || { selected: true }),
          status: 'modeling',
          cropPreviewUrl: croppedUrl,
          studioPreviewUrl: modelInputImage,
          usedDirectCrop,
          progressText: 'Yüksek detaylı 3B model örülüyor...',
        },
      }));

      const mem = getMembershipState();
      const runOnce = () =>
        generateFurniture3DServerless({
          engine: 'runpod',
          images: { front: modelInputImage },
          name: item.nameTr,
          widthCm: item.widthCm,
          depthCm: item.depthCm,
          heightCm: item.heightCm,
          runpodApiKey: mem.runpodApiKey || undefined,
          runpod3dEndpointId: mem.runpod3dEndpointId || undefined,
          runpodGpuTier: mem.runpodGpuTier || 'RTX4090',
          falApiKey: mem.falApiKey || undefined,
          onProgress: (msg: string) => {
            setStatusBanner(`${item.nameTr}: ${msg}`);
            setJobs((prev) => ({
              ...prev,
              [item.id]: { ...(prev[item.id] || { selected: true }), progressText: msg },
            }));
          },
        });

      let gen;
      try {
        gen = await runOnce();
      } catch (firstErr) {
        const em = firstErr instanceof Error ? firstErr.message : String(firstErr);
        if (/libusb|ImportError|timeout|502|503|FAILED/i.test(em)) {
          gen = await runOnce();
        } else {
          throw firstErr;
        }
      }

      const glbUrl = gen.remoteGlbUrl || gen.localBlobUrl;
      const existingObj = findPlacedObjForItem(item.id);
      let upgradedObj: ArchPlacedObject;
      if (existingObj) {
        // Preserve the item's EXACT calibrated 3D position, windowsill/tabletop elevation, rotation & dimensions in-place!
        upgradedObj = {
          ...existingObj,
          glbUrl,
          parametricKind: undefined,
          thumbUrl: modelInputImage,
        };
      } else {
        const tRoom = getTargetRoomRect();
        const occupied: OBB2D[] = project.objects
          .filter((o) => o.mountMode !== 'rug' && o.mountMode !== 'ceiling' && o.y < 0.8 && o.pinterestItemId !== item.id && isObjInRoomRect(o, tRoom))
          .map((o) => ({
            id: o.id,
            x: o.x - tRoom.cx,
            z: o.z - tRoom.cz,
            rot: o.rot,
            halfW: o.widthM * 0.5,
            halfD: o.depthM * 0.5,
          }));
        const base = await buildInstant3DObject(item, itemPhotoUrl, occupied, { north: [], east: [], south: [], west: [] }, [], { north: [], east: [], south: [], west: [] }, project.ceilingM, getMezzanineBounds(project), project.mezzanine?.enabled ? project.mezzanine : null, tRoom);
        const roomWindows: SolverWindowSpec[] = getRoomWindowOpenings(project, tRoom.id);
        const existingLocal = project.objects
          .filter((o) => o.pinterestItemId !== item.id && isObjInRoomRect(o, tRoom))
          .map((o) => ({ ...o, x: o.x - tRoom.cx, z: o.z - tRoom.cz }));
        const baseLocal = { ...base.obj, x: base.obj.x - tRoom.cx, z: base.obj.z - tRoom.cz };
        const solvedList = applyArchitecturalRelationships(
          [...existingLocal, baseLocal],
          new Map<string, PinterestDetectedObject>([[item.id, item]]),
          { ...project, widthM: tRoom.w, depthM: tRoom.d },
          project.ceilingM,
          tRoom.isMain ? getMezzanineBounds(project) : null,
          roomWindows
        );
        const solvedBase = solvedList.find((o) => o.id === base.obj.id) || baseLocal;
        upgradedObj = {
          ...solvedBase,
          x: Number((solvedBase.x + tRoom.cx).toFixed(3)),
          z: Number((solvedBase.z + tRoom.cz).toFixed(3)),
          glbUrl,
          parametricKind: undefined,
          thumbUrl: modelInputImage,
        };
      }
      onAddGeneratedObject(upgradedObj);

      setJobs((prev) => ({
        ...prev,
        [item.id]: {
          ...(prev[item.id] || { selected: true }),
          status: 'done',
          cropPreviewUrl: croppedUrl,
          studioPreviewUrl: modelInputImage,
          usedDirectCrop,
          progressText: 'Yüksek detaylı 3B yükseltildi',
        },
      }));
      onToast(`${item.nameTr} yüksek detaylı 3B modele yükseltildi!`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '3B model oluşturma hatası';
      setJobs((prev) => ({
        ...prev,
        [item.id]: { ...(prev[item.id] || { selected: true }), status: 'error', errorMsg: msg },
      }));
      onToast(`${item.nameTr}: ${msg}`);
    }
  };

  const HERO_RUNPOD_PRIORITY: Partial<Record<ParametricFurnitureKind, number>> = {
    sofa: 1,
    bed_frame: 2,
    armchair: 3,
    chandelier: 4,
    dining_table: 5,
    coffee_table_rect: 6,
    coffee_table_round: 6,
    fireplace_marble: 7,
    linear_fireplace: 7,
    dining_chair: 8,
    vanity_table: 9,
    desk: 9,
    ottoman: 10,
    sideboard: 11,
    console_table: 11,
    decorative_vase: 12,
    potted_plant: 13,
  };

  const heroRunPodCandidates = detected
    .filter((d) => {
      if (activePhoto && d.sourcePhotoId && d.sourcePhotoId !== activePhoto.id) return false;
      const arch = resolvePinterestArchetype(d);
      if (!(arch in HERO_RUNPOD_PRIORITY)) return false;
      const placed = findPlacedObjForItem(d.id);
      if (placed?.glbUrl) return false;
      return true;
    })
    .sort(
      (a, b) =>
        (HERO_RUNPOD_PRIORITY[resolvePinterestArchetype(a)] || 99) -
        (HERO_RUNPOD_PRIORITY[resolvePinterestArchetype(b)] || 99)
    )
    .slice(0, 4);

  const handleAutoUpgradeHero3D = async () => {
    if (heroUpgrading || heroRunPodCandidates.length === 0) return;
    const queue = [...heroRunPodCandidates];
    let doneCount = 0;
    setHeroUpgrading({ done: 0, total: queue.length });
    setStatusBanner(
      `${queue.length} ana mobilya fotoğraftan birebir 3B (.GLB) olarak örülüyor...`
    );
    try {
      const worker = async () => {
        while (queue.length > 0) {
          const nextItem = queue.shift();
          if (!nextItem) break;
          await upgradeItemWithRunPod3D(nextItem);
          doneCount += 1;
          setHeroUpgrading({ done: doneCount, total: heroRunPodCandidates.length });
          setStatusBanner(
            `Birebir 3B Mesh: ${doneCount}/${heroRunPodCandidates.length} ana mobilya sahnede güncellendi...`
          );
        }
      };
      // 2 parallel RTX 4090 serverless workers cut total wall time in half (~60-90s for 4 hero pieces!)
      await Promise.all([worker(), worker()]);
      setStatusBanner(
        `✓ ${doneCount} ana mobilya fotoğraftan birebir 2K PBR 3B (.GLB) olarak sahneye yerleştirildi!`
      );
      onToast(`${doneCount} ana mobilya birebir 3B (.GLB) modele yükseltildi!`);
    } finally {
      setHeroUpgrading(null);
    }
  };

  const handleRebuildSelectedInstant = async () => {
    if (!photoDataUrl) return;
    const scoped = detected.filter((d) => poolFilter === 'all' || d.sourcePhotoId === poolFilter);
    const targets = scoped.filter((d) => jobs[d.id]?.selected);
    const excluded = scoped.filter((d) => !jobs[d.id]?.selected);
    if (targets.length === 0) {
      onToast('Önce odaya kurulacak en az bir parça seçin.');
      return;
    }
    const exclusionNote =
      excluded.length > 0
        ? [
            userFocusPrompt.trim(),
            `KULLANICI SEÇİMİ: SADECE şu parçaları tut/hizala: ${targets.map((x) => x.nameTr).join(', ')}.`,
            `KULLANICININ İSTEMEDİĞİ (KESİNLİKLE EKLEME): ${excluded.map((x) => x.nameTr).join(', ')}.`,
          ]
            .filter(Boolean)
            .join(' ')
        : userFocusPrompt;
    setBatchRunning(true);
    try {
      const tRoom = getTargetRoomRect();
      await assembleAllInstantIn3D(
        targets,
        applyRoomStyleOnBuild ? roomStyle : null,
        photoDataUrl,
        replaceExistingOnBuild,
        exclusionNote
      );
      if (activePhoto) {
        onSceneReadyForRender?.({
          photoId: activePhoto.id,
          photoIndex: activePhoto.index,
          photoDataUrl: activePhoto.dataUrl,
          roomId: tRoom.id,
          roomName: tRoom.name,
          itemCount: targets.length,
        });
      }
    } finally {
      setBatchRunning(false);
    }
  };

  const handlePhotorealRender = async () => {
    const snap = onCaptureViewport();
    if (!snap) return;
    setRenderingPhoto(true);
    setRenderError(null);
    try {
      const summary = `${project.widthM.toFixed(1)}×${project.depthM.toFixed(1)}×${project.ceilingM.toFixed(
        2
      )} m room, ${project.windows.length} windows, ${project.doors.length} doors, ${
        project.curtainCoves.length
      } recessed LED curtain coves, sun hour ${project.sun.hour.toFixed(1)}.`;
      const res = await generatePhotorealRender({
        snapshotDataUrl: snap,
        referencePhotoDataUrl: photoDataUrl || undefined,
        styleNote: renderStyleNote,
        roomSummary: summary,
        geminiKey,
      });
      setPhotorealResult(res.renderImageDataUrl);
      onToast('Fotogerçekçi mimari sunum renderı hazır!');
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Render üretilemedi';
      if (isGeminiQuotaZeroError(raw)) {
        setRenderError('Fotogerçekçi render servisi şu anda yoğun. Lütfen kısa süre sonra tekrar deneyin.');
      } else {
        setRenderError(raw);
      }
      onToast('Fotogerçekçi render alınamadı — ayrıntı aşağıda.');
    } finally {
      setRenderingPhoto(false);
    }
  };

  const selectedCount = detected.filter((d) => jobs[d.id]?.selected).length;
  const activeHoverItem = detected.find((d) => d.id === hoveredId) || null;

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="space-y-4 text-xs relative"
    >
      {isDraggingFile && (
        <div className="pointer-events-none fixed lg:absolute inset-0 z-40 bg-stone-950/80 border-2 border-dashed border-white flex flex-col items-center justify-center text-white text-center p-4 gap-2">
          <Upload className="w-7 h-7" />
          <p className="font-bold text-sm">Fotoğrafı Buraya Bırak</p>
          <p className="text-[11px] text-stone-200">Bilgisayardan veya Pinterest sekmesinden doğrudan sürükleyebilirsin</p>
        </div>
      )}
      {/* Sade Başlık — Tüm API / Motor ayarları IP kısıtlamalı /admin panelinde */}
      <div className="border border-stone-200 bg-[#faf9f6] px-3 py-2">
        <p className="font-semibold text-stone-950 truncate">Fotoğraftan 3B Oda &amp; Eşya</p>
        <p className="text-[10px] text-stone-500 mt-0.5">
          Oda fotoğrafı yükle, 3B sahne ve mobilyaları otomatik kur
        </p>
      </div>

      {/* Clean 3-Tab Sub-Navigation once photo has items/materials (eliminates giant vertical scroll wall!) */}
      {(detected.length > 0 || materialPool.length > 0) && (
        <div className="grid grid-cols-3 border border-stone-300 bg-[#faf9f6] shrink-0">
          {(
            [
              { id: 'setup' as const, label: '1. Foto Yükle' },
              { id: 'items' as const, label: `2. Seç & Ekle (${detected.length})` },
              { id: 'materials' as const, label: `3. Malzeme (${materialPool.length})` },
            ] as const
          ).map((t) => {
            const active = panelTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setPanelTab(t.id)}
                className={`py-2 px-1 text-[10px] font-bold border-r last:border-r-0 border-stone-200 whitespace-nowrap truncate transition ${
                  active ? 'bg-stone-950 text-white' : 'text-stone-700 hover:bg-stone-100 hover:text-stone-950'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Step 1: Multi-Photo Reference Upload & Switcher */}
      <div className={`space-y-2 ${panelTab !== 'setup' && (detected.length > 0 || materialPool.length > 0) ? 'hidden' : ''}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
            Referans Fotoğraflar {photos.length > 0 ? `(${photos.length})` : '(Pinterest / Kamera)'}
          </span>
          {photoDataUrl && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDrawMode((m) => (m === 'new' ? 'off' : 'new'))}
                className={`px-2 py-0.5 border text-[10px] font-semibold flex items-center gap-1 transition ${
                  drawMode === 'new'
                    ? 'border-stone-950 bg-stone-950 text-white'
                    : 'border-stone-300 bg-white text-stone-800 hover:border-stone-950'
                }`}
                title="Fotoğrafın üstünde dikdörtgen çizerek eksik kalan eşyayı ekle"
              >
                <Crop className="w-3 h-3" />
                <span>{drawMode === 'new' ? 'İptal' : 'Alan Çiz'}</span>
              </button>
              <button
                type="button"
                onClick={clearAllPhotos}
                className="text-[10px] text-stone-500 hover:text-red-700 underline"
                title="Tüm referans fotoğrafları ve havuzu temizle"
              >
                Temizle
              </button>
            </div>
          )}
        </div>

        {/* Sequential Multi-Photo Thumbnail Strip: Add Photo 2, Photo 3... while keeping Photo 1's materials & items! */}
        {photos.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {photos.map((ph) => {
              const isCur = activePhoto?.id === ph.id;
              return (
                <div
                  key={ph.id}
                  className={`relative shrink-0 border transition ${
                    isCur ? 'border-stone-950 ring-1 ring-stone-950' : 'border-stone-300 hover:border-stone-600'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActivePhotoId(ph.id);
                      setDrawMode('off');
                    }}
                    className="block w-14 h-12 bg-stone-100 overflow-hidden"
                    title={`Foto ${ph.index} — tıklayıp görüntüle`}
                  >
                    <img src={ph.dataUrl} alt={`Foto ${ph.index}`} className="w-full h-full object-cover" />
                    <span
                      className={`absolute bottom-0 left-0 right-0 text-[9px] font-mono font-bold text-center leading-tight py-0.5 ${
                        isCur ? 'bg-stone-950/90 text-white' : 'bg-white/85 text-stone-900'
                      }`}
                    >
                      Foto {ph.index}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeSourcePhoto(ph.id);
                    }}
                    className="absolute -top-1 -right-1 w-4 h-4 bg-stone-950 text-white flex items-center justify-center hover:bg-red-700"
                    title={`Foto ${ph.index} kaldır`}
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              );
            })}
            <label
              className="shrink-0 w-16 h-12 border border-dashed border-stone-400 hover:border-stone-950 bg-[#faf9f6] hover:bg-white flex flex-col items-center justify-center gap-0.5 cursor-pointer text-[9px] font-semibold text-stone-700 hover:text-stone-950 transition"
              title="Art arda 2. veya 3. Pinterest fotoğrafı ekle (önceki malzeme ve eşyalar korunur)"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>+ Foto</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleUploadInspiration(e.target.files?.[0] || null);
                  e.currentTarget.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={handleCameraButtonClick}
              className="shrink-0 w-16 h-12 border border-stone-950 bg-stone-950 hover:bg-stone-800 text-white flex flex-col items-center justify-center gap-0.5 text-[9px] font-semibold transition"
              title="Telefonla fotoğraf çek (PC'de QR kod açılır)"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>QR Çek</span>
            </button>
          </div>
        )}

        {/* Gizli yerel kamera / dosya inputları (mobilde direkt kamera, PC QR modalında yedek dosya seçici) */}
        <input
          ref={directCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => {
            handleUploadInspiration(e.target.files?.[0] || null);
            e.currentTarget.value = '';
          }}
        />
        <input
          ref={pcFallbackFileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            handleUploadInspiration(e.target.files?.[0] || null);
            e.currentTarget.value = '';
            setCameraQrOpen(false);
          }}
        />

        {!photoDataUrl ? (
          <div className="space-y-2">
            <label
              className={`block border-2 border-dashed p-5 text-center cursor-pointer transition ${
                isDraggingFile
                  ? 'border-stone-950 bg-stone-100'
                  : 'border-stone-400 hover:border-stone-950 bg-white'
              }`}
            >
              <Upload className="w-5 h-5 mx-auto text-stone-500 mb-1.5" />
              <p className="font-semibold text-stone-900">Fotoğrafı Sürükle-Bırak, Seç veya Ctrl+V</p>
              <p className="text-[11px] text-stone-500 mt-0.5">
                Masaüstünden ya da Pinterest sekmesinden doğrudan buraya sürükleyebilirsin
              </p>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleUploadInspiration(e.target.files?.[0] || null);
                  e.currentTarget.value = '';
                }}
              />
            </label>
            <button
              type="button"
              onClick={handleCameraButtonClick}
              className="w-full py-2.5 px-3 border border-stone-950 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition"
            >
              <Camera className="w-3.5 h-3.5 shrink-0" />
              <span>Tablet / Telefon Kamerasıyla Fotoğraf Çek</span>
              <QrCode className="w-3.5 h-3.5 shrink-0 text-[#e2c297]" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void importImageFromUrl(imageUrlInput);
              }}
              className="flex items-center gap-1.5"
            >
              <input
                type="url"
                value={imageUrlInput}
                onChange={(e) => setImageUrlInput(e.target.value)}
                placeholder="Pinterest / görsel linki yapıştır (https://...)"
                className="flex-1 min-w-0 px-2.5 py-1.5 bg-white border border-stone-300 text-[11px] text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-stone-950"
              />
              <button
                type="submit"
                disabled={importingUrl || !imageUrlInput.trim()}
                className="px-2.5 py-1.5 border border-stone-950 bg-white hover:bg-stone-100 disabled:opacity-40 text-stone-950 text-[11px] font-semibold whitespace-nowrap shrink-0 transition"
              >
                {importingUrl ? '...' : 'Getir'}
              </button>
            </form>
          </div>
        ) : (
          <div className="space-y-2">
            {drawMode !== 'off' && (
              <div className="px-2.5 py-1.5 bg-stone-950 text-white text-[10px] flex items-center justify-between gap-2">
                <span>
                  {drawMode === 'new'
                    ? 'Fotoğrafta eklemek istediğin eşyanın etrafını sürükle — anında 3B odaya eklenir'
                    : 'Seçili eşyanın yeni sıkı kutusunu fotoğrafta sürükleyerek çiz'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDrawMode('off');
                    setDraftBox(null);
                  }}
                  className="underline shrink-0"
                >
                  Vazgeç
                </button>
              </div>
            )}

            <div
              ref={photoWrapRef}
              onPointerDown={handlePhotoPointerDown}
              onPointerMove={handlePhotoPointerMove}
              onPointerUp={handlePhotoPointerUp}
              className={`relative border border-stone-300 bg-stone-100 overflow-hidden select-none ${
                drawMode !== 'off' ? 'cursor-crosshair touch-none' : ''
              }`}
            >
              <img src={photoDataUrl} alt="Pinterest referans" className="w-full h-auto block pointer-events-none" />

              {drawMode === 'off' &&
                detected
                  .filter((it) => !it.sourcePhotoId || it.sourcePhotoId === activePhoto?.id)
                  .map((item, i) => {
                  const [ymin, xmin, ymax, xmax] = item.box2d;
                  const isSel = jobs[item.id]?.selected;
                  const isHov = hoveredId === item.id;
                  const col = BOX_COLORS[i % BOX_COLORS.length];
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setHoveredId(item.id)}
                      onMouseLeave={() => setHoveredId((cur) => (cur === item.id ? null : cur))}
                      onClick={() => {
                        const placed = findPlacedObjForItem(item.id);
                        if (placed) {
                          onSelectObjectInRoom(placed.id);
                        } else {
                          setJobs((prev) => ({
                            ...prev,
                            [item.id]: {
                              ...(prev[item.id] || { status: 'idle', selected: false }),
                              selected: !prev[item.id]?.selected,
                            },
                          }));
                        }
                      }}
                      style={{
                        top: `${ymin / 10}%`,
                        left: `${xmin / 10}%`,
                        width: `${Math.max(3, (xmax - xmin) / 10)}%`,
                        height: `${Math.max(3, (ymax - ymin) / 10)}%`,
                        borderColor: col,
                        backgroundColor: isHov ? `${col}33` : isSel ? `${col}14` : 'transparent',
                        zIndex: isHov ? 25 : isSel ? 15 : 10,
                      }}
                      className={`absolute transition text-left ${isHov ? 'border-2 shadow-sm' : 'border-[1.5px]'}`}
                      title={`${i + 1}. ${item.nameTr} (${Math.round(item.widthCm)}×${Math.round(item.depthCm)}×${Math.round(
                        item.heightCm
                      )} cm)`}
                    >
                      <span
                        style={{ backgroundColor: col }}
                        className="absolute -top-0.5 -left-0.5 min-w-[16px] h-4 px-1 flex items-center justify-center text-[9px] font-mono font-bold text-white leading-none shadow-sm"
                      >
                        {i + 1}
                      </span>
                    </button>
                  );
                })}

              {draftBox && (
                <div
                  style={{
                    left: `${Math.min(draftBox.x0, draftBox.x1) / 10}%`,
                    top: `${Math.min(draftBox.y0, draftBox.y1) / 10}%`,
                    width: `${Math.abs(draftBox.x1 - draftBox.x0) / 10}%`,
                    height: `${Math.abs(draftBox.y1 - draftBox.y0) / 10}%`,
                  }}
                  className="absolute border-2 border-stone-950 bg-white/25 z-30 pointer-events-none"
                />
              )}
            </div>

            {activeHoverItem && (
              <div className="px-2.5 py-1 bg-stone-950 text-white text-[10px] font-mono flex items-center justify-between gap-2">
                <span className="truncate">
                  #{detected.findIndex((d) => d.id === activeHoverItem.id) + 1} · {activeHoverItem.nameTr}
                </span>
                <span className="shrink-0 opacity-80">
                  {Math.round(activeHoverItem.widthCm)}×{Math.round(activeHoverItem.depthCm)}×{Math.round(activeHoverItem.heightCm)} cm
                </span>
              </div>
            )}

            {/* Collapsible Optional Focus / Exclusion Prompt (keeps primary flow clean!) */}
            <div className="border border-stone-200 bg-white">
              <button
                type="button"
                onClick={() => setShowFocusBox((v) => !v)}
                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-stone-50 transition"
              >
                <span className="text-[11px] font-semibold text-stone-800 truncate">
                  {userFocusPrompt.trim() ? `Özel Filtre: ${userFocusPrompt.trim().slice(0, 24)}...` : 'Sadece Belirli Eşyaları Seç (Opsiyonel)'}
                </span>
                {showFocusBox ? (
                  <ChevronDown className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                )}
              </button>
              {showFocusBox && (
                <div className="px-2.5 pb-2.5 pt-1.5 border-t border-stone-200 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] text-stone-500">Boş bırakırsanız odadaki tüm eşyalar kurulur</span>
                    {userFocusPrompt && (
                      <button
                        type="button"
                        onClick={() => setUserFocusPrompt('')}
                        className="text-[10px] text-stone-500 hover:text-stone-950 underline"
                      >
                        Temizle
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={2}
                    value={userFocusPrompt}
                    onChange={(e) => setUserFocusPrompt(e.target.value)}
                    placeholder='Örn: "Sadece ortadaki sehpayı al; çiçek ve tabloyu ekleme"'
                    className="w-full px-2 py-1.5 border border-stone-300 bg-[#faf9f6] text-[11px] text-stone-950 placeholder:text-stone-400 resize-none leading-snug focus:border-stone-950 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1">
                    {FOCUS_PROMPT_PRESETS.map((pr) => {
                      const active = userFocusPrompt.trim() === pr.prompt.trim();
                      return (
                        <button
                          key={pr.label}
                          type="button"
                          onClick={() => setUserFocusPrompt(pr.prompt)}
                          className={`px-1.5 py-0.5 border text-[10px] font-medium transition ${
                            active
                              ? 'border-stone-950 bg-stone-950 text-white'
                              : 'border-stone-200 bg-[#faf9f6] text-stone-700 hover:border-stone-950'
                          }`}
                        >
                          {pr.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Always-Visible Target Room Selector + 1-Click "+ Yeni Oda" Creator right inside Foto 3B! */}
            <div className="border border-stone-200 bg-[#faf9f6] p-2 space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                  Hedef Oda
                </span>
                {onQuickCreateRoom && (
                  <button
                    type="button"
                    onClick={() => setShowQuickRoomPicker((v) => !v)}
                    className={`px-2 py-0.5 border text-[10px] font-bold flex items-center gap-1 whitespace-nowrap transition ${
                      showQuickRoomPicker
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-950 bg-white hover:bg-stone-950 hover:text-white text-stone-950'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    <span>Yeni Oda Ekle</span>
                  </button>
                )}
              </div>

              <select
                value={targetRoomId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setTargetRoomId(nextId);
                  onTargetRoomChange?.(nextId);
                }}
                className="w-full px-2 py-1.5 border border-stone-300 bg-white text-[11px] font-semibold text-stone-950 focus:outline-none focus:border-stone-950"
              >
                <option value="main">
                  01 · {getMainRoomName(project)} ({project.widthM.toFixed(1)}×{project.depthM.toFixed(1)} m)
                </option>
                {(project.adjacentRooms || []).map((r, i) => (
                  <option key={r.id} value={r.id}>
                    {String(i + 2).padStart(2, '0')} · {r.name} ({r.widthM.toFixed(1)}×{r.depthM.toFixed(1)} m)
                  </option>
                ))}
              </select>

              {showQuickRoomPicker && onQuickCreateRoom && (
                <div className="pt-1.5 border-t border-stone-200 space-y-1.5">
                  <p className="text-[10px] text-stone-600">
                    Tek tıkla yanına boş oda ekle — yeni fotoğrafı doğrudan bu odaya kur:
                  </p>
                  <div className="grid grid-cols-2 gap-1">
                    {(
                      [
                        { kind: 'bedroom' as RoomKind, label: '+ Yatak Odası' },
                        { kind: 'kitchen' as RoomKind, label: '+ Mutfak' },
                        { kind: 'living' as RoomKind, label: '+ Oturma Odası' },
                        { kind: 'office' as RoomKind, label: '+ Çalışma Odası' },
                        { kind: 'bathroom' as RoomKind, label: '+ Banyo / WC' },
                        { kind: 'balcony' as RoomKind, label: '+ Balkon / Teras' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.kind}
                        type="button"
                        onClick={() => {
                          const newId = onQuickCreateRoom(opt.kind);
                          if (newId) setTargetRoomId(newId);
                          setShowQuickRoomPicker(false);
                        }}
                        className="py-1.5 px-2 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[10px] font-semibold text-stone-800 text-left truncate transition"
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Collapsible Placement & Calibration Options (keeps primary CTA crisp & clutter-free) */}
            <div className="border border-stone-200 bg-[#faf9f6]">
              <button
                type="button"
                onClick={() => setShowAdvancedOptions((v) => !v)}
                className="w-full px-2.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-stone-100/70 transition"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-stone-600 shrink-0" />
                  <span className="text-[11px] font-semibold text-stone-800 truncate">
                    {replaceExistingOnBuild ? 'Odayı Sıfırla & Kur' : 'Mevcut Odaya Ekle'} ·{' '}
                    {autoVerifyAfterBuild ? 'Otomatik Hizala' : 'Manuel'}
                  </span>
                </span>
                {showAdvancedOptions ? (
                  <ChevronDown className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-stone-500 shrink-0" />
                )}
              </button>

              {showAdvancedOptions && (
                <div className="px-2.5 pb-2.5 pt-2 border-t border-stone-200 space-y-2 text-[11px] text-stone-700 bg-white">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setReplaceExistingOnBuild(false)}
                      className={`py-1.5 px-1.5 border text-[10px] font-bold transition ${
                        !replaceExistingOnBuild
                          ? 'border-stone-950 bg-stone-950 text-white'
                          : 'border-stone-300 bg-white text-stone-700'
                      }`}
                    >
                      Mevcut Odaya Ekle
                    </button>
                    <button
                      type="button"
                      onClick={() => setReplaceExistingOnBuild(true)}
                      className={`py-1.5 px-1.5 border text-[10px] font-bold transition ${
                        replaceExistingOnBuild
                          ? 'border-stone-950 bg-stone-950 text-white'
                          : 'border-stone-300 bg-white text-stone-700'
                      }`}
                    >
                      Odayı Sıfırla &amp; Kur
                    </button>
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoPopulateOnAnalyze}
                      onChange={(e) => setAutoPopulateOnAnalyze(e.target.checked)}
                      className="accent-stone-950"
                    />
                    <span className="font-medium text-stone-900">Analiz bitince seçili odaya anında kur</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoVerifyAfterBuild}
                      onChange={(e) => setAutoVerifyAfterBuild(e.target.checked)}
                      className="accent-stone-950"
                    />
                    <span className="font-medium text-stone-900">
                      Arka planda otomatik kalibre et (%75+ uyum, geri düşme korumalı)
                    </span>
                  </label>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={analyzing || refining}
              onClick={handleAnalyze}
              className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition"
            >
              {analyzing || refining ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              <span>
                {refining
                  ? 'Yerleşim Otomatik Optimize Ediliyor...'
                  : analyzing
                  ? 'Fotoğraftaki Tüm Parçalar Çıkarılıyor...'
                  : autoPopulateOnAnalyze
                  ? `${getTargetRoomRect().name} İçine Analiz Et & Kur`
                  : 'Fotoğrafı Tara & Eşyaları Bul'}
              </span>
            </button>
          </div>
        )}
      </div>

      {statusBanner && (
        <div className="border border-stone-300 bg-white px-3 py-2 text-[11px] text-stone-800 leading-snug">
          {statusBanner}
        </div>
      )}

      {/* Stage 3 Visual QA Readout (only shown AFTER silent auto-calibration finishes!) */}
      {panelTab === 'setup' && photoDataUrl && project.objects.length > 0 && !refining && (qaResult || detected.length > 0) && (
        <div className="border border-stone-300 bg-[#faf9f6] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-stone-800">
              Oda Uyum Özeti
            </span>
            {qaResult && (
              <span className="text-[10px] font-mono font-bold text-emerald-700">
                Uyum %{qaResult.matchScore}
              </span>
            )}
          </div>
          {qaResult && (
            <p className="text-[11px] text-stone-700 leading-snug">
              {qaResult.critiqueTr}{' '}
              <span className="font-mono text-[10px] text-stone-500">
                ({qaResult.passesRun ? `${qaResult.passesRun} tur · ` : ''}
                {qaResult.fixedCount} düzeltme{qaResult.addedCount > 0 ? `, +${qaResult.addedCount} parça` : ''})
              </span>
            </p>
          )}
          <div className="grid grid-cols-1 gap-1.5">
            {onOpenRenderStudio && activePhoto && (
              <button
                type="button"
                disabled={analyzing || refining}
                onClick={() => {
                  onOpenRenderStudio({
                    roomId: targetRoomId || 'main',
                    angle: 'eye',
                    referencePhoto: {
                      id: activePhoto.id,
                      label: `Foto ${activePhoto.index}`,
                      dataUrl: activePhoto.dataUrl,
                    },
                    autoStart: true,
                  });
                }}
                className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Foto {activePhoto.index} İçin Birebir V-Ray Render Al</span>
              </button>
            )}
            {runpodReady && heroRunPodCandidates.length > 0 && (
              <button
                type="button"
                disabled={analyzing || refining || Boolean(heroUpgrading)}
                onClick={() => void handleAutoUpgradeHero3D()}
                className="w-full py-2 border border-stone-950 bg-white hover:bg-stone-100 text-stone-950 text-[11px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
                title="Fotoğraftaki ana mobilyaları yüksek detaylı gerçek 3B modellere dönüştürür"
              >
                {heroUpgrading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {heroUpgrading
                    ? `Yüksek Detay 3B Hazırlanıyor (${heroUpgrading.done}/${heroUpgrading.total})...`
                    : `Yüksek Detay 3B Mobilya Üret (${heroRunPodCandidates.length} Parça)`}
                </span>
              </button>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPanelTab('items')}
                className="py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-800 text-[10px] font-semibold transition"
              >
                Eşyaları Düzenle ({detected.length})
              </button>
              <button
                type="button"
                disabled={analyzing || refining}
                onClick={() => runVisualSelfCritique(project.objects, roomStyle, photoDataUrl, undefined, undefined, undefined, false)}
                className="py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-800 text-[10px] font-semibold flex items-center justify-center gap-1 disabled:opacity-50 transition"
              >
                <Check className="w-3 h-3" />
                <span>Tekrar Hizala</span>
              </button>
            </div>
            {roomStyle && (
              <button
                type="button"
                onClick={() => {
                  const tRoom = getTargetRoomRect();
                  onApplyRoomStyle(roomStyle, tRoom.id);
                  onToast(`${tRoom.name} için yalnızca duvar ve zemin renk paleti uygulandı (eşyalar korundu).`);
                }}
                className="w-full py-1.5 border border-stone-300 hover:border-stone-950 bg-[#faf9f6] text-stone-800 text-[10px] font-semibold flex items-center justify-center gap-1.5 transition"
              >
                <Palette className="w-3 h-3" />
                <span>Sadece Renk &amp; Malzeme Paletini Uygula</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Step 2: Cumulative Materials Pool across ALL Pinterest Photos + Custom Material Adder! */}
      {panelTab === 'materials' && (materialPool.length > 0 || photos.length > 0) && (
        <div className="border border-stone-200 bg-white p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-stone-800 flex items-center gap-1">
              <Palette className="w-3.5 h-3.5 text-stone-600" />
              <span>Malzeme Havuzu ({materialPool.length})</span>
            </span>
            <button
              type="button"
              onClick={() => setShowAddMaterialForm((v) => !v)}
              className={`px-2 py-0.5 border text-[10px] font-semibold flex items-center gap-0.5 transition ${
                showAddMaterialForm
                  ? 'border-stone-950 bg-stone-950 text-white'
                  : 'border-stone-300 bg-[#faf9f6] text-stone-800 hover:border-stone-950'
              }`}
            >
              <Plus className="w-3 h-3" />
              <span>Malzeme Ekle</span>
            </button>
          </div>

          {showAddMaterialForm && (
            <div className="border border-stone-200 bg-[#faf9f6] p-2 space-y-2 text-[11px]">
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  value={customMatKind}
                  onChange={(e) => setCustomMatKind(e.target.value as PinterestMaterialEntry['kind'])}
                  className="px-1.5 py-1 border border-stone-300 bg-white text-[11px] font-semibold"
                >
                  <option value="wall">Duvar Boyası (4 Duvar)</option>
                  <option value="accentWall">Özel Duvar / Panel</option>
                  <option value="floor">Zemin Parke / Taş</option>
                  <option value="curtain">Perde Kumaşı</option>
                </select>
                {customMatKind === 'floor' ? (
                  <select
                    value={customMatFloor}
                    onChange={(e) => setCustomMatFloor(e.target.value as FloorMaterialKind)}
                    className="px-1.5 py-1 border border-stone-300 bg-white text-[11px]"
                  >
                    {(Object.keys(FLOOR_LABELS_TR) as FloorMaterialKind[]).map((fm) => (
                      <option key={fm} value={fm}>
                        {FLOOR_LABELS_TR[fm]}
                      </option>
                    ))}
                  </select>
                ) : customMatKind === 'wall' || customMatKind === 'accentWall' ? (
                  <select
                    value={customMatWallPat}
                    onChange={(e) => setCustomMatWallPat(e.target.value as WallPattern)}
                    className="px-1.5 py-1 border border-stone-300 bg-white text-[11px]"
                  >
                    {(Object.keys(WALL_PATTERN_LABELS_TR) as WallPattern[]).map((wp) => (
                      <option key={wp} value={wp}>
                        {WALL_PATTERN_LABELS_TR[wp]}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="px-1.5 py-1 text-[10px] text-stone-500 flex items-center">Tül + Fon Perde</span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  value={customMatHex}
                  onChange={(e) => setCustomMatHex(e.target.value)}
                  className="w-8 h-7 border border-stone-300 bg-white cursor-pointer shrink-0"
                  title="Renk seç"
                />
                <input
                  type="text"
                  value={customMatName}
                  onChange={(e) => setCustomMatName(e.target.value)}
                  placeholder="Malzeme adı (örn. Ceviz Çıta, Kaşmir...)"
                  className="flex-1 min-w-0 px-2 py-1 border border-stone-300 bg-white text-[11px]"
                />
              </div>
              <button
                type="button"
                onClick={handleAddCustomMaterial}
                className="w-full py-1.5 bg-stone-950 hover:bg-stone-800 text-white text-[10px] font-bold transition"
              >
                Havuza Ekle &amp; {getTargetRoomRect().name} İçin Uygula
              </button>
            </div>
          )}

          {materialPool.length > 0 ? (
            <div className="space-y-1 max-h-48 overflow-y-auto pr-0.5">
              {materialPool
                .filter((m) => poolFilter === 'all' || m.sourcePhotoId === poolFilter || m.sourcePhotoId === 'custom')
                .map((mat) => (
                  <div
                    key={mat.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 border border-stone-200 hover:border-stone-500 bg-[#faf9f6]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-5 h-5 border border-black/20 shrink-0"
                        style={{ backgroundColor: mat.colorHex }}
                      />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-stone-900 truncate leading-tight">{mat.label}</p>
                        <p className="text-[9px] font-mono text-stone-500">
                          {mat.sourceLabel} · {mat.colorHex.toUpperCase()}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplySingleMaterial?.(mat, targetRoomId)}
                      className="px-2 py-1 border border-stone-950 bg-white hover:bg-stone-950 text-stone-950 hover:text-white text-[10px] font-semibold whitespace-nowrap shrink-0 transition"
                    >
                      Uygula
                    </button>
                  </div>
                ))}
            </div>
          ) : (
            <p className="text-[10px] text-stone-500 leading-snug">
              Fotoğrafı analiz ettiğinde duvar, parke, panel ve perde malzemeleri burada birikir; 2. fotoğraf eklediğinde farklı fotoğraflardan malzemeleri karıştırıp uygulayabilirsin.
            </p>
          )}

          {roomStyle && (
            <button
              type="button"
              onClick={() => {
                onApplyRoomStyle(roomStyle, targetRoomId);
                onToast(`${getTargetRoomRect().name} için Foto ${activePhoto?.index || 1} tüm stili uygulandı.`);
              }}
              className="w-full py-1.5 border border-stone-300 hover:border-stone-950 bg-[#faf9f6] text-stone-900 text-[11px] font-semibold transition"
            >
              Foto {activePhoto?.index || 1} Tüm Stilini {getTargetRoomRect().name} İçin Uygula
            </button>
          )}
        </div>
      )}

      {/* Step 3: Interactive "Hangilerini Odaya Ekleyeyim?" Checklist + Numbered Photo Reference */}
      {panelTab === 'items' && detected.length > 0 && (() => {
        const visibleDetected =
          poolFilter === 'all' ? detected : detected.filter((d) => d.sourcePhotoId === poolFilter);
        const visibleSelectedCount = visibleDetected.filter((d) => jobs[d.id]?.selected).length;
        const SECONDARY_PICK_KINDS = new Set<ParametricFurnitureKind>([
          'arched_niche',
          'wall_sconce',
          'table_lamp',
          'floor_lamp',
          'chandelier',
          'wall_art',
          'wall_clock',
          'decorative_vase',
          'book_stack',
          'throw_pillow',
          'potted_plant',
          'storage_basket',
        ]);
        return (
        <div className="space-y-2.5">
          {/* Interactive Numbered Reference Photo right above checkboxes — shrink-wrapped so boxes align 1:1 on portrait & landscape photos! */}
          {photoDataUrl && (
            <div className="border border-stone-300 bg-stone-100 flex justify-center overflow-hidden select-none p-1">
              <div className="relative inline-block max-w-full">
                <img
                  src={photoDataUrl}
                  alt="Tespit edilen parçalar"
                  className="block max-h-56 w-auto max-w-full pointer-events-none"
                />
                {visibleDetected.map((item, idx) => {
                  const [ymin, xmin, ymax, xmax] = item.box2d;
                  const col = BOX_COLORS[idx % BOX_COLORS.length];
                  const isSel = Boolean(jobs[item.id]?.selected);
                  const isHov = hoveredId === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setHoveredId(item.id)}
                      onMouseLeave={() => setHoveredId((c) => (c === item.id ? null : c))}
                      onClick={() =>
                        setJobs((prev) => {
                          const cur = prev[item.id] || { status: 'idle', selected: false };
                          return { ...prev, [item.id]: { ...cur, selected: !cur.selected } };
                        })
                      }
                      title={`${idx + 1}. ${item.nameTr} — ${isSel ? 'Seçili (kaldırmak için tıkla)' : 'Seçili değil (eklemek için tıkla)'}`}
                      style={{
                        top: `${ymin / 10}%`,
                        left: `${xmin / 10}%`,
                        width: `${Math.max(3, (xmax - xmin) / 10)}%`,
                        height: `${Math.max(3, (ymax - ymin) / 10)}%`,
                        borderColor: col,
                        opacity: isSel || isHov ? 1 : 0.35,
                      }}
                      className={`absolute border-2 transition ${isHov ? 'z-20 bg-white/15' : 'z-10'}`}
                    >
                      <span
                        style={{ backgroundColor: col }}
                        className="absolute -top-0.5 -left-0.5 px-1 py-0 text-[9px] font-mono font-bold text-white leading-tight"
                      >
                        {idx + 1}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Crystal-Clear Prompt Header: "Hangilerini Odaya Ekleyeyim?" */}
          <div className="border border-stone-950 bg-[#faf9f6] p-2.5 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-stone-950 leading-tight">
                  Hangilerini odaya ekleyeyim?
                </p>
                <p className="text-[10px] text-stone-600 mt-0.5 leading-snug">
                  Fotoğrafta <strong>{visibleDetected.length} parça</strong> bulundu. İstemediklerinin tikini
                  kaldır, sadece seçtiklerin 3B odaya kurulsun.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPanelTab('setup');
                  setDrawMode('new');
                }}
                className="px-2 py-1 border border-stone-300 hover:border-stone-950 bg-white text-[10px] font-semibold text-stone-900 flex items-center gap-0.5 whitespace-nowrap shrink-0"
                title="Eksik kalan bir eşyayı fotoğraf üzerinde kutu çizerek ekle"
              >
                <Plus className="w-3 h-3" /> Çiz
              </button>
            </div>

            {/* 1-Click Quick Selection Presets */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() =>
                  setJobs((prev) => {
                    const next = { ...prev };
                    visibleDetected.forEach((d) => {
                      next[d.id] = { ...(next[d.id] || { status: 'idle', selected: true }), selected: true };
                    });
                    return next;
                  })
                }
                className="px-2 py-0.5 border border-stone-300 hover:border-stone-950 bg-white text-[10px] font-semibold text-stone-800 transition"
              >
                Tümünü Seç
              </button>
              <button
                type="button"
                onClick={() =>
                  setJobs((prev) => {
                    const next = { ...prev };
                    visibleDetected.forEach((d) => {
                      next[d.id] = { ...(next[d.id] || { status: 'idle', selected: false }), selected: false };
                    });
                    return next;
                  })
                }
                className="px-2 py-0.5 border border-stone-300 hover:border-stone-950 bg-white text-[10px] font-semibold text-stone-800 transition"
              >
                Temizle
              </button>
              <button
                type="button"
                onClick={() =>
                  setJobs((prev) => {
                    const next = { ...prev };
                    visibleDetected.forEach((d) => {
                      const kind = resolvePinterestArchetype(d);
                      const isMain = !SECONDARY_PICK_KINDS.has(kind);
                      next[d.id] = { ...(next[d.id] || { status: 'idle', selected: isMain }), selected: isMain };
                    });
                    return next;
                  })
                }
                className="px-2 py-0.5 border border-stone-300 hover:border-stone-950 bg-white text-[10px] font-semibold text-stone-800 transition"
              >
                Sadece Ana Mobilyalar
              </button>
            </div>

            {roomStyle && (
              <label className="flex items-center gap-2 text-[10.5px] text-stone-800 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={applyRoomStyleOnBuild}
                  onChange={(e) => setApplyRoomStyleOnBuild(e.target.checked)}
                  className="accent-stone-950"
                />
                <span>Duvar rengi ve zemin parke stilini de uygula</span>
              </label>
            )}

            {visibleDetected.length === 0 ? (
              <button
                type="button"
                disabled={analyzing || refining}
                onClick={() => void handleAnalyze()}
                className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
              >
                {analyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                <span>{analyzing ? 'Fotoğraf Tekrar Taranıyor...' : 'Fotoğrafı Tekrar Tara'}</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={batchRunning || refining || visibleSelectedCount === 0}
                onClick={handleRebuildSelectedInstant}
                className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 disabled:opacity-45 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
              >
                {batchRunning || refining ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Layers className="w-3.5 h-3.5" />
                )}
                <span>
                  {refining
                    ? 'Seçili Parçalar Hizalanıyor...'
                    : `Seçili ${visibleSelectedCount}/${visibleDetected.length} Parçayı ${getTargetRoomRect().name} İçine Ekle`}
                </span>
              </button>
            )}
          </div>

          {/* Filter Strip when 2+ Pinterest photos are loaded sequentially */}
          {photos.length > 1 && (
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setPoolFilter('all')}
                className={`px-2 py-0.5 border text-[10px] font-semibold transition ${
                  poolFilter === 'all'
                    ? 'border-stone-950 bg-stone-950 text-white'
                    : 'border-stone-200 bg-[#faf9f6] text-stone-700 hover:border-stone-600'
                }`}
              >
                Tümü ({detected.length})
              </button>
              {photos.map((ph) => {
                const cnt = detected.filter((d) => d.sourcePhotoId === ph.id).length;
                return (
                  <button
                    key={ph.id}
                    type="button"
                    onClick={() => {
                      setPoolFilter(ph.id);
                      setActivePhotoId(ph.id);
                    }}
                    className={`px-2 py-0.5 border text-[10px] font-semibold transition ${
                      poolFilter === ph.id
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 bg-[#faf9f6] text-stone-700 hover:border-stone-600'
                    }`}
                  >
                    Foto {ph.index} ({cnt})
                  </button>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5">
            {visibleDetected.map((item, idx) => {
              const st = jobs[item.id] || { selected: false, status: 'idle' };
              const placed = findPlacedObjForItem(item.id);
              const col = BOX_COLORS[idx % BOX_COLORS.length];
              const thumb = st.studioPreviewUrl || st.cropPreviewUrl;
              const isHov = hoveredId === item.id;
              const isOpen = expandedItemId === item.id;
              const liveColor =
                placed?.parametricColorHex ||
                placed?.tintHex ||
                (isValidHexColor(item.primaryColorHex) ? item.primaryColorHex : '#8d8476');
              const archetype = resolvePinterestArchetype(item);
              const canUpgradePbr = archetype !== 'rug_custom' && archetype !== 'wall_art' && archetype !== 'wall_mirror';
              const isBusy = st.status === 'isolating' || st.status === 'modeling';

              return (
                <div
                  key={item.id}
                  onMouseEnter={() => setHoveredId(item.id)}
                  onMouseLeave={() => setHoveredId((cur) => (cur === item.id ? null : cur))}
                  className={`border transition ${
                    !st.selected
                      ? 'bg-stone-50/80 border-stone-200 opacity-60 hover:opacity-100'
                      : isHov || isOpen
                      ? 'bg-white border-stone-950'
                      : placed
                      ? 'bg-white border-stone-300'
                      : 'bg-white border-stone-300'
                  }`}
                >
                  {/* Compact 1-Row Summary Header */}
                  <div className="px-2 py-1.5 flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={st.selected}
                      onChange={(e) =>
                        setJobs((prev) => ({
                          ...prev,
                          [item.id]: { ...st, selected: e.target.checked },
                        }))
                      }
                      className="accent-stone-950 shrink-0"
                    />
                    {thumb && (
                      <img
                        src={thumb}
                        alt={item.nameTr}
                        className="w-8 h-8 object-contain border border-stone-200 bg-white shrink-0"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedItemId(isOpen ? null : item.id)}
                      className="flex-1 min-w-0 text-left"
                    >
                      <div className="flex items-center gap-1">
                        <span
                          style={{ backgroundColor: col }}
                          className="w-3.5 h-3.5 text-[8px] font-mono font-bold text-white flex items-center justify-center shrink-0"
                        >
                          {idx + 1}
                        </span>
                        <span
                          className="w-2.5 h-2.5 border border-black/20 shrink-0"
                          style={{ backgroundColor: liveColor }}
                        />
                        <span className="font-semibold text-stone-950 text-[11px] truncate">{item.nameTr}</span>
                      </div>
                      <p className="text-[9px] font-mono text-stone-500 truncate mt-0.5">
                        {isBusy
                          ? st.progressText || 'Yüksek Detay 3B üretiliyor...'
                          : `${Math.round(item.widthCm)}×${Math.round(item.depthCm)}×${Math.round(item.heightCm)} cm · ${
                              placed ? (placed.glbUrl ? 'Yüksek Detay 3B' : '3B Odada') : 'Bekliyor'
                            }`}
                      </p>
                    </button>

                    {placed ? (
                      <button
                        type="button"
                        onClick={() => onSelectObjectInRoom(placed.id)}
                        className="px-2 py-1 bg-stone-950 hover:bg-stone-800 text-white text-[10px] font-semibold whitespace-nowrap shrink-0 transition"
                        title="3B sahnede seçip rengini veya yerini değiştir"
                      >
                        Düzenle
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => placeSingleInstantIn3D(item)}
                        className="px-2 py-1 bg-stone-950 hover:bg-stone-800 text-white text-[10px] font-semibold whitespace-nowrap shrink-0 transition"
                      >
                        Ekle
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setExpandedItemId(isOpen ? null : item.id)}
                      className="p-1 text-stone-400 hover:text-stone-950 shrink-0"
                      title="Ölçü ve gelişmiş seçenekler"
                    >
                      {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* Expanded Detail Drawer (Dimensions, High-Detail 3D, Redraw Box, Save to Catalog, Delete) */}
                  {isOpen && (
                    <div className="px-2.5 pb-2.5 pt-2 border-t border-stone-200 bg-[#faf9f6] space-y-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={item.nameTr}
                          onChange={(e) => updateDetectedItem(item.id, { nameTr: e.target.value })}
                          className="flex-1 min-w-0 px-2 py-1 border border-stone-300 bg-white font-semibold text-stone-950 text-[11px] focus:border-stone-950 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setPanelTab('setup');
                            setDrawMode(item.id);
                          }}
                          title="Fotoğrafta kutuyu yeniden çiz"
                          className="p-1.5 border border-stone-300 bg-white hover:border-stone-950 text-stone-700 shrink-0"
                        >
                          <Crop className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeDetectedItem(item.id)}
                          title="Odadan ve listeden kaldır"
                          className="p-1.5 border border-stone-300 bg-white hover:border-red-700 text-stone-500 hover:text-red-700 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <label className="text-[10px] text-stone-500">
                          En (cm)
                          <NumericInput
                            min={10}
                            max={600}
                            step={5}
                            decimals={0}
                            value={Math.round(item.widthCm)}
                            onChange={(v) => updateDetectedItem(item.id, { widthCm: v })}
                            className="w-full px-1.5 py-0.5 border border-stone-300 bg-white font-mono text-stone-900"
                          />
                        </label>
                        <label className="text-[10px] text-stone-500">
                          Der. (cm)
                          <NumericInput
                            min={5}
                            max={600}
                            step={5}
                            decimals={0}
                            value={Math.round(item.depthCm)}
                            onChange={(v) => updateDetectedItem(item.id, { depthCm: v })}
                            className="w-full px-1.5 py-0.5 border border-stone-300 bg-white font-mono text-stone-900"
                          />
                        </label>
                        <label className="text-[10px] text-stone-500">
                          Yük. (cm)
                          <NumericInput
                            min={1}
                            max={450}
                            step={5}
                            decimals={0}
                            value={Math.round(item.heightCm)}
                            onChange={(v) => updateDetectedItem(item.id, { heightCm: v })}
                            className="w-full px-1.5 py-0.5 border border-stone-300 bg-white font-mono text-stone-900"
                          />
                        </label>
                      </div>

                      {st.status === 'error' && st.errorMsg && (
                        <div className="px-2 py-1.5 bg-red-50 border border-red-200 text-[10px] font-mono text-red-800 break-words leading-snug">
                          Hata: {st.errorMsg}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {canUpgradePbr && runpodReady && (
                          <button
                            type="button"
                            disabled={isBusy || batchRunning}
                            onClick={() => upgradeItemWithRunPod3D(item)}
                            className="flex-1 py-1.5 px-2 border border-stone-950 bg-white hover:bg-stone-950 hover:text-white text-stone-950 text-[10px] font-bold flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50 transition"
                            title="Bu parçayı gerçek yüksek detaylı 3B modele dönüştür"
                          >
                            {isBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                            <span>Yüksek Detay 3B</span>
                          </button>
                        )}
                        {placed && onSaveToCatalog && (
                          <button
                            type="button"
                            disabled={savingCatalogId === placed.id}
                            onClick={async () => {
                              setSavingCatalogId(placed.id);
                              try {
                                const ok = await onSaveToCatalog(placed, thumb);
                                if (ok) setSavedCatalogIds((prev) => ({ ...prev, [placed.id]: true }));
                              } finally {
                                setSavingCatalogId(null);
                              }
                            }}
                            className={`flex-1 py-1.5 px-2 border text-[10px] font-semibold flex items-center justify-center gap-1 whitespace-nowrap transition ${
                              savedCatalogIds[placed.id]
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : 'border-stone-300 bg-white text-stone-800 hover:border-stone-950'
                            }`}
                          >
                            {savingCatalogId === placed.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : savedCatalogIds[placed.id] ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <BookmarkPlus className="w-3 h-3" />
                            )}
                            <span>{savedCatalogIds[placed.id] ? 'Katalogda' : 'Kataloğa Kaydet'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        );
      })()}

      {/* Bonus: 1-Click V-Ray Style Photoreal Render Studio Launcher */}
      <div className="border border-stone-200 bg-[#faf9f6]">
        <button
          type="button"
          onClick={() => {
            if (onOpenRenderStudio) {
              onOpenRenderStudio({
                roomId: targetRoomId === 'main' ? 'current' : targetRoomId,
                angle: targetRoomId === 'main' ? 'current' : 'corner',
                referencePhoto: activePhoto
                  ? { id: activePhoto.id, label: `Foto ${activePhoto.index}`, dataUrl: activePhoto.dataUrl }
                  : undefined,
                autoStart: false,
              });
            } else {
              setShowPhotorealSection((v) => !v);
            }
          }}
          className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-stone-100/70 transition"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Camera className="w-3.5 h-3.5 text-stone-700 shrink-0" />
            <span className="min-w-0">
              <span className="block font-semibold text-stone-900 text-[11px] truncate">
                Fotogerçekçi Render Stüdyosu (V-Ray)
              </span>
              <span className="block text-[10px] text-stone-500 truncate">
                Her oda ve fotoğraf için 4 ışık modu · Önce/Sonra karşılaştır
              </span>
            </span>
          </span>
          <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
        </button>

        {(showPhotorealSection || renderingPhoto || renderError) && (
          <div className="px-3 pb-3 pt-2 border-t border-stone-200 bg-white space-y-2">
            <textarea
              rows={2}
              value={renderStyleNote}
              onChange={(e) => setRenderStyleNote(e.target.value)}
              placeholder="Işık veya atmosfer notu..."
              className="w-full px-2.5 py-1.5 border border-stone-300 bg-[#faf9f6] text-[11px] resize-none leading-snug"
            />
            {renderError && (
              <div className="p-2 bg-amber-50 border border-amber-300 text-[10px] text-amber-950 leading-snug">
                {renderError}
              </div>
            )}
            <button
              type="button"
              disabled={renderingPhoto}
              onClick={handlePhotorealRender}
              className="w-full py-2 border border-stone-950 hover:bg-stone-950 hover:text-white text-stone-950 font-semibold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              {renderingPhoto ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              <span>{renderingPhoto ? 'Fotogerçekçi Render Hazırlanıyor...' : 'Bu Açıdan Fotogerçekçi Render Al'}</span>
            </button>
          </div>
        )}
      </div>

      {/* PC -> Telefon QR ile Fotoğraf Çek Modalı (document.body portal ile tüm katmanların üstünde) */}
      {cameraQrOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] bg-black/75 flex items-center justify-center p-4"
            onClick={() => setCameraQrOpen(false)}
          >
          <div
            className="bg-white border border-stone-300 max-w-sm w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 bg-stone-950 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Smartphone className="w-4 h-4 text-[#e2c297] shrink-0" />
                <span className="font-display font-bold text-sm truncate">
                  Telefon Kamerasıyla Fotoğraf Çek
                </span>
              </div>
              <button
                type="button"
                onClick={() => setCameraQrOpen(false)}
                aria-label="QR penceresini kapat"
                className="p-1 text-stone-400 hover:text-white transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="bg-[#faf8f4] border border-stone-200 p-4 flex flex-col items-center justify-center gap-3">
                <div className="bg-white p-3 border border-stone-200 shadow-sm">
                  <QRCodeSVG value={cameraQrUrl} size={184} level="M" bgColor="#ffffff" fgColor="#111110" />
                </div>
                {cameraQrReceivedCount > 0 ? (
                  <div className="w-full px-3 py-2 bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-semibold flex items-center justify-center gap-1.5 text-center">
                    <Check className="w-4 h-4 shrink-0 text-emerald-700" />
                    <span>
                      {cameraQrReceivedCount} fotoğraf bilgisayarına geldi! İstersen bir açı daha çek.
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-[11px] font-mono text-stone-600">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        cameraQrSyncOnline === 'live'
                          ? 'bg-emerald-600 animate-pulse'
                          : 'bg-[#d14933] animate-pulse'
                      }`}
                    />
                    <span>
                      {cameraQrSyncOnline === 'live'
                        ? 'Canlı bağlantı açık · Telefondan fotoğraf bekleniyor...'
                        : 'QR okutarak telefonundan doğrudan gir ve fotoğraf çek'}
                    </span>
                  </div>
                )}
              </div>

              <ol className="space-y-2 text-xs text-stone-700 leading-relaxed">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#9c7349] shrink-0">01</span>
                  <span>Telefonunun kamerasını aç ve yukarıdaki QR kodu okut.</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#9c7349] shrink-0">02</span>
                  <span>
                    Açılan ekrandan <strong>Fotoğraf Çek</strong> butonuna basıp odanı çek.
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-bold text-[#9c7349] shrink-0">03</span>
                  <span>
                    Çektiğin fotoğraf <strong>otomatik bu bilgisayar ekranına</strong> gelir — istersen
                    doğrudan telefonundan da devam edebilirsin.
                  </span>
                </li>
              </ol>

              {cameraQrReceivedCount > 0 ? (
                <button
                  type="button"
                  onClick={() => setCameraQrOpen(false)}
                  className="w-full py-2.5 bg-[#d14933] hover:bg-[#b83c28] text-white text-xs font-bold uppercase tracking-wider transition"
                >
                  Tamam, Fotoğrafla Devam Et
                </button>
              ) : null}

              <div className="grid grid-cols-2 gap-2 pt-1 border-t border-stone-200">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(cameraQrUrl);
                    setCameraQrCopied(true);
                    setTimeout(() => setCameraQrCopied(false), 2000);
                  }}
                  className="py-2 px-2.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
                >
                  {cameraQrCopied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{cameraQrCopied ? 'Link Kopyalandı' : 'Linki Kopyala'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => pcFallbackFileInputRef.current?.click()}
                  className="py-2 px-2.5 border border-stone-300 hover:border-stone-950 bg-[#faf8f4] text-stone-900 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>PC&apos;den Seç</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Telefondan QR Okutularak Gelindiğinde Açılan Hızlı Kamera Ekranı (/mimari?kamera=...) */}
      {mobileCaptureOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[90] bg-[#0b0b0a]/95 text-white flex items-center justify-center p-4">
          <div className="bg-white text-stone-950 border border-stone-300 max-w-md w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-4 bg-stone-950 text-white flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#e2c297]" />
                <span className="font-display font-bold text-sm">MekanAR · Telefon Kamerası</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileCaptureOpen(false)}
                aria-label="Kapat"
                className="p-1 text-stone-400 hover:text-white transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {mobileLastPreview ? (
                <div className="space-y-3">
                  <div className="aspect-[16/10] bg-stone-100 border border-stone-200 overflow-hidden">
                    <img
                      src={mobileLastPreview}
                      alt="Çekilen oda fotoğrafı"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  {mobileSyncState === 'sent' ? (
                    <div className="px-3.5 py-2.5 bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs flex items-start gap-2">
                      <Check className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                      <span>
                        <strong>{mobileSentCount}. fotoğraf bilgisayarına gönderildi!</strong> İstersen
                        farklı açıdan bir fotoğraf daha çekebilir ya da telefonundan devam edebilirsin.
                      </span>
                    </div>
                  ) : (
                    <div className="px-3.5 py-2.5 bg-stone-100 border border-stone-300 text-stone-800 text-xs">
                      Fotoğraf yüklendi — doğrudan telefonundan 3B oda kurulumuna geçebilirsin.
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <h2 className="font-display text-lg font-bold text-stone-950">
                    Odanın Fotoğrafını Çek
                  </h2>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    Aşağıdaki butona basıp odanın fotoğrafını çek. Fotoğraf hem açık olan bilgisayar
                    ekranına otomatik aktarılır hem de istersen telefonundan hemen 3B tasarıma
                    başlayabilirsin.
                  </p>
                </div>
              )}

              <div className="space-y-2.5">
                <label className="w-full py-3.5 px-4 bg-[#d14933] hover:bg-[#b83c28] text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition">
                  {mobileUploading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Camera className="w-4 h-4" />
                  )}
                  <span>
                    {mobileUploading
                      ? 'Fotoğraf Gönderiliyor...'
                      : mobileLastPreview
                      ? 'Başka Açıdan Fotoğraf Çek'
                      : 'Kamerayı Aç ve Fotoğraf Çek'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    disabled={mobileUploading}
                    className="hidden"
                    onChange={(e) => {
                      void handleMobileQrFilePicked(e.target.files?.[0] || null);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>

                <label className="w-full py-3 px-4 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer transition">
                  <Upload className="w-4 h-4" />
                  <span>Galeriden Fotoğraf Seç</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={mobileUploading}
                    className="hidden"
                    onChange={(e) => {
                      void handleMobileQrFilePicked(e.target.files?.[0] || null);
                      e.currentTarget.value = '';
                    }}
                  />
                </label>
              </div>

              <button
                type="button"
                onClick={() => setMobileCaptureOpen(false)}
                className="w-full py-2.5 border-t border-stone-200 text-xs font-bold text-stone-700 hover:text-stone-950 transition"
              >
                {mobileLastPreview
                  ? 'Telefondan 3B Tasarıma Devam Et →'
                  : 'Doğrudan Telefondan 3B Stüdyoya Gir →'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Photoreal Render Lightbox */}
      {photorealResult && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setPhotorealResult(null)}
        >
          <div
            className="bg-white border border-stone-300 max-w-4xl w-full max-h-[90dvh] flex flex-col overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-stone-200 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ImageIcon className="w-4 h-4 text-stone-700" />
                <span className="font-display font-bold text-sm text-stone-950">
                  Fotogerçekçi Mimari Sunum Renderı
                </span>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={photorealResult}
                  download={`mekanar-mimari-render-${Date.now()}.png`}
                  className="px-3 py-1.5 bg-stone-950 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> İndir (PNG)
                </a>
                <button
                  type="button"
                  onClick={() => setPhotorealResult(null)}
                  className="p-1 text-stone-500 hover:text-stone-950"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="p-4 overflow-auto bg-stone-100 flex items-center justify-center">
              <img src={photorealResult} alt="Mimari render" className="max-h-[75dvh] w-auto object-contain shadow-lg" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
