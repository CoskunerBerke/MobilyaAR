import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Box,
  Building2,
  Camera,
  ChevronDown,
  ChevronRight,
  Cloud,
  DoorOpen,
  Download,
  FileText,
  Footprints,
  FolderOpen,
  Grid3X3,
  Home,
  Layers,
  Loader2,
  Maximize2,
  Menu,
  Minimize2,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Ruler,
  Save,
  Search,
  Share2,
  Sofa,
  Sparkles,
  Sun,
  Trash2,
  Undo2,
  Upload,
  User,
  Users,
  X,
} from 'lucide-react';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { PRODUCTS, type Product } from '../lib/products';
import {
  fetchCloudCatalog,
  fetchStorageConfig,
  loadLocalCustomCatalog,
  saveLocalCustomProduct,
  saveProductToCloudStorage,
} from '../lib/storageClient';
import { buildParametricObject3D } from './parametricFurniture';
import { convertCadFileToGlb } from '../lib/cadImport';
import { clampToRoomWalls, findOpenSpawnPosition, parseProductFootprintM, type OBB2D } from '../lib/collision2d';
import { ArchViewport3D, type ArchCameraMode, type ArchViewportHandle } from './ArchViewport3D';
import { RenderStudioModal, type RenderStudioLaunchOpts, type StudioRenderItem } from './RenderStudioModal';
import { Export3dsMaxModal } from './Export3dsMaxModal';
import { ClientReportModal } from './ClientReportModal';
import { WallCompassPicker } from './WallCompassPicker';
import { BrandCatalogPanel } from './BrandCatalogPanel';
import {
  SUPPLIER_SHORT,
  type CountertopCatalogItem,
  type DoorPanelCatalogItem,
  type FurniturePanelCatalogItem,
  type ParquetCatalogItem,
  type SkirtingTrimCatalogItem,
  type WallPanelCatalogItem,
} from './materialCatalogs';
import { NumericInput } from './NumericInput';
import { PinterestAIPanel, type PinterestMaterialEntry } from './PinterestAIPanel';
import { SelectionInspector } from './SelectionInspector';
import { autoLinkNestedAssemblies } from './surfacePhysics';
import { ClientProjectModal } from './ClientProjectModal';
import {
  createClientProjectRecord,
  loadActiveClientId,
  loadClientProjects,
  saveActiveClientId,
  saveClientProjects,
  updateRecordWithProject,
  type ClientProjectRecord,
} from './clientProjects';
import {
  deleteCloudProjectRecord,
  fetchCloudProjectList,
  fetchCloudProjectRecord,
  saveCloudProjectRecord,
  type CloudProjectSummary,
} from './cloudProjectsClient';
import { QUICK_ADD_SUGGESTIONS, parseQuickAddQuery } from './quickAddParser';
import { runUniversalSearch, type UniversalSearchGroup, type UniversalSearchResult } from './universalSearch';
import {
  ROOM_KIND_DEFAULTS,
  attachAdjacentRoom,
  buildApartmentPreset,
  clearAllFurnitureInProject,
  clearRoomFurniture,
  createBlankEmptyProject,
  removeRoomFromProject,
  type ApartmentPresetId,
} from './multiRoomTemplates';
import {
  CABINET_FINISH_SWATCHES,
  ROOM_STYLE_PRESETS,
  WOOD_TONE_SWATCHES,
  applyCabinetFinishToRoom,
  applyStylePresetToRoom,
  applyWoodToneToRoom,
} from './roomStylePresets';
import { bearingToCompassLabel, bearingToShortCode, computeSolarLighting } from './solarMath';
import {
  DOOR_KIND_LABELS,
  PASSAGE_STYLE_LABELS,
  ROOM_KIND_LABELS,
  WALL_LABELS,
  WINDOW_KIND_LABELS,
  createDefaultArchitectProject,
  getHouseBounds,
  getMainRoomName,
  getWallLengthM,
  type ArchBeam,
  type ArchColumn,
  type ArchCurtainCove,
  type ArchDoor,
  type ArchPlacedObject,
  type ArchRoomProject,
  type ArchSelection,
  type ArchWallZone,
  type ArchWindow,
  type CurtainStyle,
  type DoorKind,
  type ParametricFurnitureKind,
  type PassageStyle,
  type RoomKind,
  type SolarSeason,
  type WallId,
  type WallPattern,
  type WindowKind,
} from './types';

type StudioTab = 'room' | 'catalog' | 'objects' | 'sun' | 'pinterest';
type RoomAccordion = 'houses' | 'dims' | 'openings' | 'structure';
type StructureSubTab = 'loft' | 'cove' | 'col';
type ObjectsSubTab = 'catalog' | 'modules' | 'placed';
type ModuleCategoryFilter = 'all' | 'living' | 'kitchen_bath' | 'decor';

const WALL_IDS: WallId[] = ['north', 'east', 'south', 'west'];

const PARAMETRIC_CARDS: Array<{
  kind: ParametricFurnitureKind;
  group: Exclude<ModuleCategoryFilter, 'all'>;
  name: string;
  sub: string;
  w: number;
  d: number;
  h: number;
  y: number;
  mount: ArchPlacedObject['mountMode'];
  c1: string;
  c2: string;
}> = [
  // Salon, Yatak Odası & Antre
  { kind: 'l_sofa', group: 'living', name: 'Köşe L-Koltuk', sub: '280 × 175 × 82 cm', w: 2.8, d: 1.75, h: 0.82, y: 0, mount: 'floor', c1: '#cbc3b6', c2: '#2c2926' },
  { kind: 'wall_tv', group: 'living', name: 'Duvar OLED TV', sub: '145 × 6 × 84 cm', w: 1.45, d: 0.06, h: 0.84, y: 1.15, mount: 'wall', c1: '#18181b', c2: '#0b0c10' },
  { kind: 'fireplace_marble', group: 'living', name: 'Mermer Şömine', sub: '200 × 44 × 260 cm', w: 2.0, d: 0.44, h: 2.6, y: 0, mount: 'wall', c1: '#ece9e2', c2: '#252423' },
  { kind: 'tv_wall_unit', group: 'living', name: 'Çıtalı TV Ünitesi', sub: '240 × 42 × 245 cm', w: 2.4, d: 0.42, h: 2.45, y: 0, mount: 'wall', c1: '#b78e66', c2: '#252423' },
  { kind: 'wardrobe', group: 'living', name: 'Mimari Gardırop', sub: '220 × 60 × 240 cm', w: 2.2, d: 0.6, h: 2.4, y: 0, mount: 'wall', c1: '#ebe6dd', c2: '#2b2a28' },
  { kind: 'dresser', group: 'living', name: 'Şifonyer (5 Çekmece)', sub: '110 × 48 × 105 cm', w: 1.1, d: 0.48, h: 1.05, y: 0, mount: 'wall', c1: '#d9d2c7', c2: '#2a2927' },
  { kind: 'coat_rack', group: 'living', name: 'Vestiyer / Portmanto', sub: '140 × 42 × 215 cm', w: 1.4, d: 0.42, h: 2.15, y: 0, mount: 'wall', c1: '#b48c62', c2: '#edeae3' },
  { kind: 'dining_table', group: 'living', name: 'Yemek Masası', sub: '180 × 95 × 75 cm', w: 1.8, d: 0.95, h: 0.75, y: 0, mount: 'floor', c1: '#9b7452', c2: '#232325' },
  { kind: 'dining_bench', group: 'living', name: 'Yemek Bankı / Sedir', sub: '150 × 42 × 46 cm', w: 1.5, d: 0.42, h: 0.46, y: 0, mount: 'floor', c1: '#c9b8a3', c2: '#4e3b2c' },
  { kind: 'bookshelf', group: 'living', name: 'Işıklı Kitaplık', sub: '160 × 36 × 220 cm', w: 1.6, d: 0.36, h: 2.2, y: 0, mount: 'wall', c1: '#876246', c2: '#242322' },
  { kind: 'bed_frame', group: 'living', name: 'Çift Kişilik Yatak', sub: '175 × 212 × 112 cm', w: 1.75, d: 2.12, h: 1.12, y: 0, mount: 'floor', c1: '#dcd5c9', c2: '#f5f2ec' },
  { kind: 'console_table', group: 'living', name: 'Modern Konsol', sub: '165 × 44 × 78 cm', w: 1.65, d: 0.44, h: 0.78, y: 0, mount: 'wall', c1: '#a47e5a', c2: '#232324' },
  // Mutfak & Banyo (Eksiksiz Mimari Set)
  { kind: 'kitchen_counter', group: 'kitchen_bath', name: 'Mutfak Alt Tezgahı', sub: '220 × 65 × 90 cm', w: 2.2, d: 0.65, h: 0.9, y: 0, mount: 'wall', c1: '#f2f0ec', c2: '#c9aa84' },
  { kind: 'kitchen_upper_cabinet', group: 'kitchen_bath', name: 'Üst Mutfak Dolabı', sub: '220 × 36 × 95 cm', w: 2.2, d: 0.36, h: 0.95, y: 1.48, mount: 'wall', c1: '#8e8983', c2: '#5c5853' },
  { kind: 'kitchen_island', group: 'kitchen_bath', name: 'Kahvaltı Barı / Ada', sub: '160 × 70 × 92 cm', w: 1.6, d: 0.7, h: 0.92, y: 0, mount: 'floor', c1: '#95908a', c2: '#807b75' },
  { kind: 'bar_stool', group: 'kitchen_bath', name: 'Bar Taburesi', sub: '40 × 40 × 76 cm', w: 0.4, d: 0.4, h: 0.76, y: 0, mount: 'floor', c1: '#f2f0eb', c2: '#d5d9df' },
  { kind: 'range_hood', group: 'kitchen_bath', name: 'Davlumbaz (Siyah Cam)', sub: '80 × 42 × 80 cm', w: 0.8, d: 0.42, h: 0.8, y: 1.54, mount: 'wall', c1: '#1e1f22', c2: '#2b2d31' },
  { kind: 'built_in_oven', group: 'kitchen_bath', name: 'Ankastre Fırın Kulesi', sub: '60 × 60 × 225 cm', w: 0.6, d: 0.6, h: 2.25, y: 0, mount: 'wall', c1: '#8d8882', c2: '#cfd4dc' },
  { kind: 'fridge', group: 'kitchen_bath', name: 'Ankastre Buzdolabı', sub: '75 × 68 × 235 cm', w: 0.75, d: 0.68, h: 2.35, y: 0, mount: 'wall', c1: '#8d8882', c2: '#5a5753' },
  { kind: 'dishwasher', group: 'kitchen_bath', name: 'Bulaşık Makinesi', sub: '60 × 60 × 85 cm', w: 0.6, d: 0.6, h: 0.85, y: 0, mount: 'wall', c1: '#d0d4da', c2: '#24262b' },
  { kind: 'kitchen_pantry', group: 'kitchen_bath', name: 'Cam Vitrin / Kiler', sub: '100 × 44 × 220 cm', w: 1.0, d: 0.44, h: 2.2, y: 0, mount: 'wall', c1: '#2a2928', c2: '#dcd6cc' },
  { kind: 'kitchen_appliance', group: 'kitchen_bath', name: 'Espresso Kahve Makinesi', sub: '26 × 28 × 32 cm', w: 0.26, d: 0.28, h: 0.32, y: 0.9, mount: 'floor', c1: '#eceae4', c2: '#1f2023' },
  { kind: 'shower_set', group: 'kitchen_bath', name: 'Yağmur Duş Başlığı Seti', sub: '34 × 38 × 125 cm', w: 0.34, d: 0.38, h: 1.25, y: 0.95, mount: 'wall', c1: '#242528', c2: '#cfd4da' },
  { kind: 'shower_cabin', group: 'kitchen_bath', name: 'Cam Duşakabin', sub: '95 × 95 × 205 cm', w: 0.95, d: 0.95, h: 2.05, y: 0, mount: 'wall', c1: '#242528', c2: '#cfd4da' },
  { kind: 'bathtub', group: 'kitchen_bath', name: 'Ayaklı Oval Küvet', sub: '170 × 80 × 58 cm', w: 1.7, d: 0.8, h: 0.58, y: 0, mount: 'floor', c1: '#f7f6f2', c2: '#242528' },
  { kind: 'towel_warmer', group: 'kitchen_bath', name: 'Havlupan Radyatör', sub: '55 × 10 × 115 cm', w: 0.55, d: 0.1, h: 1.15, y: 0.85, mount: 'wall', c1: '#27292c', c2: '#ebe5da' },
  { kind: 'bathroom_vanity', group: 'kitchen_bath', name: 'Banyo Lavabo Dolabı', sub: '100 × 48 × 195 cm', w: 1.0, d: 0.48, h: 1.95, y: 0, mount: 'wall', c1: '#b99268', c2: '#c8cdd4' },
  { kind: 'sink_faucet', group: 'kitchen_bath', name: 'Çanak Lavabo & Batarya', sub: '46 × 46 × 34 cm', w: 0.46, d: 0.46, h: 0.34, y: 0.85, mount: 'floor', c1: '#f7f6f2', c2: '#242528' },
  { kind: 'bathroom_mirror', group: 'kitchen_bath', name: 'LED Banyo Aynası', sub: '85 × 4 × 85 cm', w: 0.85, d: 0.04, h: 0.85, y: 1.15, mount: 'wall', c1: '#242528', c2: '#ffefc8' },
  { kind: 'bathroom_shelf', group: 'kitchen_bath', name: 'Banyo Havlu Kulesi', sub: '42 × 34 × 175 cm', w: 0.42, d: 0.34, h: 1.75, y: 0, mount: 'wall', c1: '#b6906a', c2: '#f2eee7' },
  { kind: 'toilet_wc', group: 'kitchen_bath', name: 'VitrA Klozet (WC)', sub: '42 × 68 × 110 cm', w: 0.42, d: 0.68, h: 1.1, y: 0, mount: 'wall', c1: '#f7f6f2', c2: '#c8cdd4' },
  { kind: 'laundry_basket', group: 'kitchen_bath', name: 'Çamaşır Sepeti', sub: '42 × 42 × 60 cm', w: 0.42, d: 0.42, h: 0.6, y: 0, mount: 'floor', c1: '#c6b194', c2: '#f2efe9' },
  { kind: 'washer', group: 'kitchen_bath', name: 'Çamaşır Makinesi', sub: '60 × 60 × 85 cm', w: 0.6, d: 0.6, h: 0.85, y: 0, mount: 'wall', c1: '#f4f4f2', c2: '#2c2e33' },
  // Dekor, Aydınlatma & İklimlendirme
  { kind: 'wall_clock', group: 'decor', name: 'Yuvarlak Duvar Saati', sub: '44 × 5 × 44 cm', w: 0.44, d: 0.05, h: 0.44, y: 1.6, mount: 'wall', c1: '#1e1f22', c2: '#f7f5f0' },
  { kind: 'wall_sconce', group: 'decor', name: 'Pirinç Duvar Apliği', sub: '18 × 18 × 32 cm', w: 0.18, d: 0.18, h: 0.32, y: 1.6, mount: 'wall', c1: '#c6a260', c2: '#fff5e0' },
  { kind: 'radiator', group: 'decor', name: 'Panel Radyatör (Petek)', sub: '110 × 10 × 60 cm', w: 1.1, d: 0.1, h: 0.6, y: 0.14, mount: 'wall', c1: '#f3f3f1', c2: '#cfd4dc' },
  { kind: 'ac_unit', group: 'decor', name: 'Duvar Kliması', sub: '95 × 24 × 32 cm', w: 0.95, d: 0.24, h: 0.32, y: 2.35, mount: 'wall', c1: '#f5f5f3', c2: '#2d2f33' },
  { kind: 'wall_mirror', group: 'decor', name: 'Duvar Aynası', sub: '90 × 4 × 185 cm', w: 0.9, d: 0.04, h: 1.85, y: 0.2, mount: 'wall', c1: '#c8a86b', c2: '#dce6ee' },
  { kind: 'wall_art', group: 'decor', name: 'Duvar Tablosu', sub: '120 × 4 × 90 cm', w: 1.2, d: 0.04, h: 0.9, y: 1.2, mount: 'wall', c1: '#2a2826', c2: '#dfd6c8' },
  { kind: 'floor_lamp', group: 'decor', name: 'Modern Lambader', sub: '42 × 42 × 168 cm', w: 0.42, d: 0.42, h: 1.68, y: 0, mount: 'floor', c1: '#242322', c2: '#f5efe2' },
  { kind: 'rug_custom', group: 'decor', name: 'Özel Ölçü Halı', sub: '260 × 190 cm', w: 2.6, d: 1.9, h: 0.015, y: 0, mount: 'rug', c1: '#e6dfd3', c2: '#b8ad9b' },
  { kind: 'chandelier', group: 'decor', name: 'Pirinç Avize', sub: '85 × 85 cm', w: 0.85, d: 0.85, h: 0.5, y: 2.32, mount: 'ceiling', c1: '#c8a86b', c2: '#fff4dc' },
];

export const ArchitecturalStudioPage: React.FC = () => {
  const [catalog, setCatalog] = useState<Product[]>(PRODUCTS);
  const [clientProjects, setClientProjects] = useState<ClientProjectRecord[]>(() => loadClientProjects());
  const [activeClientId, setActiveClientId] = useState<string | null>(() => {
    const saved = loadClientProjects();
    const lastId = loadActiveClientId();
    return lastId && saved.some((c) => c.id === lastId) ? lastId : null;
  });
  const incomingCameraSession = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const q = new URLSearchParams(window.location.search);
    const cam = (q.get('kamera') || '').trim();
    return cam || null;
  }, []);
  const [clientModalOpen, setClientModalOpen] = useState<boolean>(false);
  const [welcomeModalOpen, setWelcomeModalOpen] = useState<boolean>(() => !incomingCameraSession);
  const [searchPaletteOpen, setSearchPaletteOpen] = useState<boolean>(false);
  const [exportMenuOpen, setExportMenuOpen] = useState<boolean>(false);
  const [clientReportOpen, setClientReportOpen] = useState<boolean>(false);
  const [vrayReadyHint, setVrayReadyHint] = useState<{
    photoId: string;
    photoIndex: number;
    photoDataUrl: string;
    roomId: string;
    roomName: string;
    itemCount: number;
  } | null>(null);
  const [renderModalOpen, setRenderModalOpen] = useState<boolean>(false);
  const [renderLaunchOpts, setRenderLaunchOpts] = useState<RenderStudioLaunchOpts | null>(null);
  const [renderHistory, setRenderHistory] = useState<StudioRenderItem[]>([]);
  const [quickGeminiPrompt, setQuickGeminiPrompt] = useState<string>('');
  const [liveFullRender, setLiveFullRender] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('mekanar_live_full_render');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const toggleLiveFullRender = useCallback(() => {
    setLiveFullRender((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('mekanar_live_full_render', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  const openRenderStudio = useCallback((opts?: RenderStudioLaunchOpts) => {
    setVrayReadyHint(null);
    setRenderLaunchOpts(opts || { roomId: 'current', angle: 'current', autoStart: false, defaultView: 'render' });
    setRenderModalOpen(true);
  }, []);
  const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saved'>('idle');
  const [project, setProjectRaw] = useState<ArchRoomProject>(() => {
    const saved = loadClientProjects();
    const lastId = loadActiveClientId();
    const matched = lastId ? saved.find((c) => c.id === lastId) : null;
    if (matched?.project) {
      return {
        ...matched.project,
        wallZones: matched.project.wallZones || [],
        adjacentRooms: matched.project.adjacentRooms || [],
      };
    }
    return createDefaultArchitectProject(PRODUCTS);
  });

  // 30-step full architectural Undo / Redo history (strict-mode safe: mutates history stacks synchronously via projectRef, never inside React state updaters!)
  const projectRef = useRef<ArchRoomProject>(project);
  projectRef.current = project;
  const undoStackRef = useRef<ArchRoomProject[]>([]);
  const redoStackRef = useRef<ArchRoomProject[]>([]);
  const lastHistoryPushTsRef = useRef<number>(0);
  const [historyCounts, setHistoryCounts] = useState<{ undo: number; redo: number }>({ undo: 0, redo: 0 });
  const [measureMode, setMeasureMode] = useState<boolean>(false);
  const [measureCount, setMeasureCount] = useState<number>(0);
  const [stylePanelOpen, setStylePanelOpen] = useState<boolean>(true);
  const [pinterestResetSignal, setPinterestResetSignal] = useState<number>(0);

  const setProject = useCallback((action: React.SetStateAction<ArchRoomProject>) => {
    const prev = projectRef.current;
    const next = typeof action === 'function' ? (action as (p: ArchRoomProject) => ArchRoomProject)(prev) : action;
    if (next === prev) return;
    const now = Date.now();
    const structuralChange =
      next.objects.length !== prev.objects.length ||
      (next.adjacentRooms?.length || 0) !== (prev.adjacentRooms?.length || 0) ||
      next.windows.length !== prev.windows.length ||
      next.doors.length !== prev.doors.length ||
      (next.wallZones?.length || 0) !== (prev.wallZones?.length || 0);
    if (structuralChange || now - lastHistoryPushTsRef.current > 450) {
      try {
        const clone = JSON.parse(JSON.stringify(prev)) as ArchRoomProject;
        undoStackRef.current = [...undoStackRef.current.slice(-29), clone];
        redoStackRef.current = [];
        lastHistoryPushTsRef.current = now;
        setHistoryCounts({ undo: undoStackRef.current.length, redo: 0 });
      } catch {
        /* ignore serialization fallback */
      }
    }
    projectRef.current = next;
    setProjectRaw(next);
  }, []);
  const activeClient = useMemo(
    () => clientProjects.find((c) => c.id === activeClientId) || null,
    [clientProjects, activeClientId]
  );
  const [activeTab, setActiveTab] = useState<StudioTab>(() =>
    incomingCameraSession ? 'pinterest' : 'room'
  );
  // Single-open accordion prevents giant vertical scroll walls while keeping every feature 1 tap away
  const [openRoomSection, setOpenRoomSection] = useState<RoomAccordion | null>('dims');
  const toggleSection = (key: RoomAccordion) =>
    setOpenRoomSection((prev) => (prev === key ? null : key));
  const [showAddRoomForm, setShowAddRoomForm] = useState(false);
  const [structureSubTab, setStructureSubTab] = useState<StructureSubTab>('loft');
  const [objectsSubTab, setObjectsSubTab] = useState<ObjectsSubTab>('catalog');
  const [moduleCategoryFilter, setModuleCategoryFilter] = useState<ModuleCategoryFilter>('all');

  // Sims-style "+ Yanına Oda Ekle" form state
  const [newRoomParentId, setNewRoomParentId] = useState<string>('main');
  const [newRoomSide, setNewRoomSide] = useState<WallId>('east');
  const [newRoomKind, setNewRoomKind] = useState<RoomKind>('bedroom');
  const [newRoomPassage, setNewRoomPassage] = useState<PassageStyle>('door');
  const [newRoomW, setNewRoomW] = useState<number>(3.8);
  const [newRoomD, setNewRoomD] = useState<number>(3.6);
  const [newRoomFurnish, setNewRoomFurnish] = useState<boolean>(true);
  const [cameraMode, setCameraMode] = useState<ArchCameraMode>('free');
  const [dragAxis, setDragAxis] = useState<'xz' | 'y'>('xz');
  const [showGrid, setShowGrid] = useState(false);
  const [showSunOrb, setShowSunOrb] = useState(false);
  const [showDoorArcs, setShowDoorArcs] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState<boolean>(() => Boolean(incomingCameraSession));
  const [desktopLeftOpen, setDesktopLeftOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [tvPresentationMode, setTvPresentationMode] = useState(false);
  const [autoRotate360, setAutoRotate360] = useState(false);

  const [activeWall, setActiveWall] = useState<WallId>('north');
  const [selection, setSelection] = useState<ArchSelection>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loadingCount, setLoadingCount] = useState(0);
  const [uploadingCad, setUploadingCad] = useState(false);
  const [sunPlaying, setSunPlaying] = useState(false);
  const [export3dsMaxOpen, setExport3dsMaxOpen] = useState(false);
  const [activeRoomId, setActiveRoomId] = useState<string>('main');
  const [roomBarAddOpen, setRoomBarAddOpen] = useState(false);
  const [roomBarResetOpen, setRoomBarResetOpen] = useState(false);
  const [roomBarKind, setRoomBarKind] = useState<RoomKind>('bedroom');
  const [roomBarSide, setRoomBarSide] = useState<WallId>('east');
  const [roomBarEmpty, setRoomBarEmpty] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [toastCanUndo, setToastCanUndo] = useState(false);
  const undoSnapshotRef = useRef<{ project: ArchRoomProject; activeRoomId: string } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Universal Smart Search Bar (Colors, codes, nearest shades, 3D items, windows, doors, rooms!)
  const [quickQuery, setQuickQuery] = useState('');
  const [quickFocused, setQuickFocused] = useState(false);
  const [searchFilterGroup, setSearchFilterGroup] = useState<'all' | UniversalSearchGroup>('all');
  const [quickW, setQuickW] = useState('');
  const [quickD, setQuickD] = useState('');
  const [quickH, setQuickH] = useState('');

  const viewportRef = useRef<ArchViewportHandle | null>(null);

  const showToast = useCallback((msg: string, opts?: { undoable?: boolean; durationMs?: number }) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToastMsg(msg);
    setToastCanUndo(Boolean(opts?.undoable));
    const ms = opts?.durationMs ?? (opts?.undoable ? 8500 : 2800);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
      setToastCanUndo(false);
    }, ms);
  }, []);

  useEffect(() => {
    document.title = 'MekanAR · Mimari 3B Stüdyo';
    // Hydrate locally saved custom 2K PBR catalog products immediately
    const localSaved = loadLocalCustomCatalog();
    if (localSaved.length > 0) {
      setCatalog((prev) => {
        const seen = new Set(localSaved.map((p) => p.id));
        return [...localSaved, ...prev.filter((p) => !seen.has(p.id))];
      });
    }
    let cancelled = false;
    fetchCloudCatalog().then((cloudList) => {
      if (cancelled || cloudList.length === 0) return;
      setCatalog((prev) => {
        const seen = new Set(cloudList.map((p) => p.id));
        return [...cloudList, ...prev.filter((p) => !seen.has(p.id))];
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // (Global keyboard shortcuts registered right below handleUndo/handleRedo)

  // Cloudflare R2 Cloud Project Sync (so projects seamlessly sync across PC, partner's PC & tablets!)
  const [cloudConfigured, setCloudConfigured] = useState<boolean>(false);
  const [cloudSyncing, setCloudSyncing] = useState<boolean>(false);
  const [cloudProjectsList, setCloudProjectsList] = useState<CloudProjectSummary[]>([]);

  const refreshCloudProjects = useCallback(async (quiet = false) => {
    setCloudSyncing(true);
    try {
      const res = await fetchCloudProjectList();
      setCloudConfigured(res.configured);
      setCloudProjectsList(res.projects);
      if (!quiet) {
        showToast(
          res.configured
            ? `Bulut eşitlendi (${res.projects.length} proje).`
            : 'Yerel kayıt aktif (bulut depolama kapalı).'
        );
      }
    } finally {
      setCloudSyncing(false);
    }
  }, [showToast]);

  useEffect(() => {
    void refreshCloudProjects(true);
  }, [refreshCloudProjects]);

  useEffect(() => {
    if (clientModalOpen) void refreshCloudProjects(true);
  }, [clientModalOpen, refreshCloudProjects]);

  const cloudOnlyProjects = useMemo(() => {
    const localIds = new Set(clientProjects.map((c) => c.id));
    return cloudProjectsList.filter((cp) => !localIds.has(cp.id));
  }, [cloudProjectsList, clientProjects]);

  const handleOpenCloudProject = useCallback(
    async (id: string) => {
      setCloudSyncing(true);
      try {
        const rec = await fetchCloudProjectRecord(id);
        if (!rec) {
          showToast('Buluttan proje yüklenemedi.');
          return;
        }
        setClientProjects((prev) => {
          const next = [rec, ...prev.filter((c) => c.id !== rec.id)];
          saveClientProjects(next);
          return next;
        });
        setActiveClientId(rec.id);
        saveActiveClientId(rec.id);
        setProjectRaw({
          ...rec.project,
          wallZones: rec.project.wallZones || [],
          adjacentRooms: rec.project.adjacentRooms || [],
        });
        undoStackRef.current = [];
        redoStackRef.current = [];
        setHistoryCounts({ undo: 0, redo: 0 });
        setSelection(null);
        setClientModalOpen(false);
        setAutoSaveState('saved');
        setTimeout(() => viewportRef.current?.resetCamera('free'), 90);
        showToast(`Buluttan açıldı: ${rec.clientName} · ${rec.roomTitle}`);
      } finally {
        setCloudSyncing(false);
      }
    },
    [showToast]
  );

  // Auto-save active customer's room locally (550ms) + sync to Cloudflare R2 (1800ms)
  useEffect(() => {
    if (!activeClientId) return;
    let latestUpdated: ClientProjectRecord | null = null;
    const localTimer = window.setTimeout(() => {
      setClientProjects((prev) => {
        const idx = prev.findIndex((c) => c.id === activeClientId);
        if (idx < 0) return prev;
        const updated = updateRecordWithProject(prev[idx], project);
        latestUpdated = updated;
        const next = [updated, ...prev.filter((c) => c.id !== activeClientId)];
        saveClientProjects(next);
        return next;
      });
      setAutoSaveState('saved');
    }, 550);

    const cloudTimer = window.setTimeout(() => {
      if (!cloudConfigured) return;
      const rec =
        latestUpdated ||
        (() => {
          const found = loadClientProjects().find((c) => c.id === activeClientId);
          return found ? updateRecordWithProject(found, project) : null;
        })();
      if (rec) {
        void saveCloudProjectRecord(rec);
      }
    }, 1800);

    return () => {
      window.clearTimeout(localTimer);
      window.clearTimeout(cloudTimer);
    };
  }, [project, activeClientId, cloudConfigured]);

  const handleSelectClient = useCallback(
    (client: ClientProjectRecord) => {
      // Flush current active client before switching so zero edits are ever lost
      if (activeClientId && activeClientId !== client.id) {
        setClientProjects((prev) => {
          const curIdx = prev.findIndex((c) => c.id === activeClientId);
          if (curIdx < 0) return prev;
          const next = prev.map((c) => (c.id === activeClientId ? updateRecordWithProject(c, project) : c));
          saveClientProjects(next);
          return next;
        });
      }
      setActiveClientId(client.id);
      saveActiveClientId(client.id);
      setProject({
        ...client.project,
        wallZones: client.project.wallZones || [],
        adjacentRooms: client.project.adjacentRooms || [],
      });
      setSelection(null);
      setClientModalOpen(false);
      setAutoSaveState('saved');
      setTimeout(() => viewportRef.current?.resetCamera('free'), 90);
      showToast(`${client.clientName} · ${client.roomTitle} odasına geçildi.`);
    },
    [activeClientId, project, showToast]
  );

  const handleCreateClient = useCallback(
    (opts: {
      clientName: string;
      roomTitle: string;
      phone?: string;
      note?: string;
      preset: ApartmentPresetId | 'keep_current';
    }) => {
      const baseProject: ArchRoomProject =
        opts.preset === 'keep_current'
          ? { ...project, wallZones: project.wallZones || [], adjacentRooms: project.adjacentRooms || [] }
          : opts.preset === 'single'
          ? createDefaultArchitectProject(catalog)
          : buildApartmentPreset(opts.preset, catalog);

      const newRec = createClientProjectRecord({
        clientName: opts.clientName,
        roomTitle: opts.roomTitle,
        phone: opts.phone,
        note: opts.note,
        project: baseProject,
      });

      setClientProjects((prev) => {
        const flushed = activeClientId
          ? prev.map((c) => (c.id === activeClientId ? updateRecordWithProject(c, project) : c))
          : prev;
        const next = [newRec, ...flushed];
        saveClientProjects(next);
        return next;
      });
      setActiveClientId(newRec.id);
      saveActiveClientId(newRec.id);
      setProject(newRec.project);
      setSelection(null);
      setClientModalOpen(false);
      setAutoSaveState('saved');
      if (opts.preset !== 'keep_current') {
        setTimeout(() => viewportRef.current?.resetCamera('free'), 90);
      }
      if (cloudConfigured) {
        void saveCloudProjectRecord(newRec).then(() => refreshCloudProjects(true));
      }
      showToast(`${newRec.clientName} · ${newRec.roomTitle} oluşturuldu ve kaydedildi.`);
    },
    [activeClientId, catalog, project, showToast, cloudConfigured, refreshCloudProjects]
  );

  const handleRenameClient = useCallback(
    (id: string, clientName: string, roomTitle: string, phone?: string, note?: string) => {
      setClientProjects((prev) => {
        const next = prev.map((c) =>
          c.id === id
            ? {
                ...c,
                clientName,
                roomTitle,
                phone: phone || undefined,
                note: note || undefined,
                project: { ...c.project, projectName: `${clientName} · ${roomTitle}` },
              }
            : c
        );
        saveClientProjects(next);
        return next;
      });
      showToast('Müşteri bilgileri güncellendi.');
    },
    [showToast]
  );

  const handleDuplicateClient = useCallback(
    (id: string) => {
      const src = clientProjects.find((c) => c.id === id);
      if (!src) return;
      const copy = createClientProjectRecord({
        clientName: `${src.clientName} (Alternatif)`,
        roomTitle: src.roomTitle,
        phone: src.phone,
        note: src.note,
        project: JSON.parse(JSON.stringify(src.project)) as ArchRoomProject,
      });
      setClientProjects((prev) => {
        const next = [copy, ...prev];
        saveClientProjects(next);
        return next;
      });
      setActiveClientId(copy.id);
      saveActiveClientId(copy.id);
      setProject(copy.project);
      setSelection(null);
      setClientModalOpen(false);
      showToast(`${copy.clientName} kopyalandı ve açıldı.`);
    },
    [clientProjects, showToast]
  );

  const handleDeleteClient = useCallback(
    (id: string) => {
      setClientProjects((prev) => {
        const next = prev.filter((c) => c.id !== id);
        saveClientProjects(next);
        return next;
      });
      if (activeClientId === id) {
        setActiveClientId(null);
        saveActiveClientId(null);
      }
      if (cloudConfigured) {
        void deleteCloudProjectRecord(id).then(() => refreshCloudProjects(true));
      }
      showToast('Müşteri projesi silindi.');
    },
    [activeClientId, showToast, cloudConfigured, refreshCloudProjects]
  );

  // Re-open right inspector panel smoothly whenever user clicks a new element in 3D
  useEffect(() => {
    if (selection) setRightPanelOpen(true);
  }, [selection]);

  // Item #7B: Save any 2K PBR or modeled 3D furniture directly into the permanent Showroom Product Catalog!
  const handleSaveObjectToCatalog = useCallback(
    async (obj: ArchPlacedObject, thumbDataUrl?: string): Promise<boolean> => {
      try {
        showToast(`"${obj.name}" Ürün Kataloğuna kaydediliyor...`);
        let glbBuffer: ArrayBuffer | null = null;

        if (obj.glbUrl) {
          try {
            const resp = await fetch(obj.glbUrl);
            if (resp.ok) glbBuffer = await resp.arrayBuffer();
          } catch {
            /* Remote CORS-restricted URL: fall back to direct URL registration below */
          }
        } else if (obj.parametricKind) {
          const built = buildParametricObject3D(obj);
          const exporter = new GLTFExporter();
          glbBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
            exporter.parse(
              built.group,
              (res) => {
                if (res instanceof ArrayBuffer) resolve(res);
                else reject(new Error('GLB dışa aktarılamadı'));
              },
              (err) => reject(err),
              { binary: true }
            );
          });
          built.dispose();
        }

        const dimsTargetCm = {
          w: Math.round(obj.widthM * 100),
          d: Math.round(obj.depthM * 100),
          h: Math.round(obj.heightM * 100),
        };
        const cleanDims = `${dimsTargetCm.w} × ${dimsTargetCm.d} × ${dimsTargetCm.h} cm`;

        let savedProduct: Product | null = null;
        const storageCfg = await fetchStorageConfig();

        if (storageCfg.configured && glbBuffer) {
          try {
            savedProduct = await saveProductToCloudStorage({
              name: obj.name,
              category: obj.category || 'Özel Tasarım',
              dimensionsCm: cleanDims,
              dimsTargetCm,
              glbBuffer,
              thumbnailDataUrl: thumbDataUrl || obj.thumbUrl || null,
              storageConfig: storageCfg,
              onProgress: (m) => showToast(m),
            });
          } catch {
            /* Fall back to local/session catalog save below */
          }
        }

        if (!savedProduct) {
          const fallbackUrl =
            obj.glbUrl ||
            (glbBuffer ? URL.createObjectURL(new Blob([glbBuffer], { type: 'model/gltf-binary' })) : '');
          if (!fallbackUrl) {
            showToast('Katalog kaydı için 3B model verisi oluşturulamadı.');
            return false;
          }
          savedProduct = {
            id: `pbr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: obj.name,
            category: obj.category || 'Özel Tasarım',
            dimensionsCm: cleanDims,
            dimsTargetCm,
            glbUrl: fallbackUrl,
            remoteGlbUrl: fallbackUrl.startsWith('http') ? fallbackUrl : undefined,
            thumbUrl: thumbDataUrl || obj.thumbUrl,
            source: 'ozel-cad',
            cloudStored: false,
          };
          saveLocalCustomProduct(savedProduct);
        } else {
          saveLocalCustomProduct(savedProduct);
        }

        const finalProd = savedProduct;
        setCatalog((prev) => [finalProd, ...prev.filter((p) => p.id !== finalProd.id)]);
        setProject((prev) => ({
          ...prev,
          objects: prev.objects.map((o) =>
            o.id === obj.id
              ? { ...o, glbUrl: finalProd.glbUrl, productRef: finalProd, thumbUrl: finalProd.thumbUrl || o.thumbUrl }
              : o
          ),
        }));
        showToast(
          `✓ "${finalProd.name}" Ürün Kataloğuna kaydedildi! (Mobilya sekmesinde ve Canlı AR'da kullanıma hazır)`
        );
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Katalog kaydı sırasında hata oluştu.');
        return false;
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!sunPlaying) return;
    const id = window.setInterval(() => {
      setProjectRaw((prev) => {
        const nextH = prev.sun.hour + 0.2;
        return { ...prev, sun: { ...prev.sun, hour: nextH > 20.2 ? 6.2 : Number(nextH.toFixed(2)) } };
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [sunPlaying]);

  // Keep activeWall & activeRoomId in sync when clicking elements in 3D
  useEffect(() => {
    if (selection?.type === 'wall') setActiveWall(selection.wall);
    else if (selection?.type === 'wallZone') {
      const z = (project.wallZones || []).find((wz) => wz.id === selection.id);
      if (z) setActiveWall(z.wall);
    } else if (selection?.type === 'adjacentRoom') {
      setActiveRoomId(selection.id);
    } else if (selection?.type === 'floor') {
      setActiveRoomId('main');
    }
  }, [selection, project.wallZones]);

  useEffect(() => {
    if (activeRoomId !== 'main' && !(project.adjacentRooms || []).some((r) => r.id === activeRoomId)) {
      setActiveRoomId('main');
    }
  }, [activeRoomId, project.adjacentRooms]);

  const findFirstFreeWall = useCallback(
    (parentId = 'main'): WallId => {
      const used = new Set(
        (project.adjacentRooms || [])
          .filter((r) => r.parentRoomId === parentId)
          .map((r) => r.attachedSide)
      );
      const order: WallId[] = ['east', 'west', 'south', 'north'];
      return order.find((w) => !used.has(w)) || 'east';
    },
    [project.adjacentRooms]
  );

  const selectActiveRoom = useCallback(
    (roomId: string, focusAngle: 'eye' | 'corner' = 'eye') => {
      setActiveRoomId(roomId);
      setCameraMode('free');
      if (roomId === 'main') {
        setSelection({ type: 'floor' });
      } else {
        setSelection({ type: 'adjacentRoom', id: roomId });
      }
      setTimeout(() => {
        if ((project.adjacentRooms?.length || 0) > 0 || roomId !== 'main') {
          viewportRef.current?.focusRoom(roomId, focusAngle);
        } else {
          viewportRef.current?.resetCamera('free');
        }
      }, 40);
    },
    [project.adjacentRooms?.length]
  );

  const solar = useMemo(() => computeSolarLighting(project.sun), [project.sun]);
  const houseBounds = useMemo(() => getHouseBounds(project), [project]);
  const totalRoomCount = 1 + (project.adjacentRooms?.length || 0);
  const mainRoomName = getMainRoomName(project);
  const activeRoomName = useMemo(() => {
    if (activeRoomId === 'main') return mainRoomName;
    return (project.adjacentRooms || []).find((r) => r.id === activeRoomId)?.name || mainRoomName;
  }, [activeRoomId, mainRoomName, project.adjacentRooms]);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) {
      if (undoSnapshotRef.current) {
        const snap = undoSnapshotRef.current;
        undoSnapshotRef.current = null;
        try {
          redoStackRef.current = [
            ...redoStackRef.current.slice(-29),
            JSON.parse(JSON.stringify(projectRef.current)) as ArchRoomProject,
          ];
        } catch {
          /* ignore */
        }
        projectRef.current = snap.project;
        setProjectRaw(snap.project);
        setHistoryCounts({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
        setActiveRoomId(snap.activeRoomId);
        setSelection(null);
        setToastCanUndo(false);
        showToast('İşlem geri alındı.');
      }
      return;
    }
    const previous = stack[stack.length - 1];
    undoStackRef.current = stack.slice(0, -1);
    try {
      redoStackRef.current = [
        ...redoStackRef.current.slice(-29),
        JSON.parse(JSON.stringify(projectRef.current)) as ArchRoomProject,
      ];
    } catch {
      /* ignore */
    }
    projectRef.current = previous;
    setProjectRaw(previous);
    setHistoryCounts({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
    setSelection(null);
    setToastCanUndo(false);
    showToast('Geri alındı (Ctrl+Z)');
  }, [showToast]);

  const handleRedo = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const nextProj = stack[stack.length - 1];
    redoStackRef.current = stack.slice(0, -1);
    try {
      undoStackRef.current = [
        ...undoStackRef.current.slice(-29),
        JSON.parse(JSON.stringify(projectRef.current)) as ArchRoomProject,
      ];
    } catch {
      /* ignore */
    }
    projectRef.current = nextProj;
    setProjectRaw(nextProj);
    setHistoryCounts({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
    setSelection(null);
    showToast('İleri alındı (Ctrl+Y)');
  }, [showToast]);

  // Global keyboard shortcuts: Ctrl+K search, Ctrl+Z undo, Ctrl+Y/Ctrl+Shift+Z redo, Delete selected, Ctrl+D duplicate, R rotate 90°, M laser ruler, Esc close
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName?.toLowerCase();
      return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && k === 'k') {
        e.preventDefault();
        setSearchPaletteOpen((v) => !v);
        setExportMenuOpen(false);
        return;
      }
      if (k === 'escape') {
        setSearchPaletteOpen(false);
        setExportMenuOpen(false);
        setRoomBarAddOpen(false);
        setRoomBarResetOpen(false);
        setMeasureMode(false);
        return;
      }
      if (isTyping(e.target)) return;

      if ((e.ctrlKey || e.metaKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && k === 'd' && selection?.type === 'object') {
        e.preventDefault();
        const objId = selection.id;
        setProject((prev) => {
          const src = prev.objects.find((o) => o.id === objId);
          if (!src) return prev;
          const copy: ArchPlacedObject = {
            ...src,
            id: `copy-${Date.now()}`,
            x: Number((src.x + 0.35).toFixed(3)),
            z: Number((src.z + 0.35).toFixed(3)),
          };
          setSelection({ type: 'object', id: copy.id });
          return { ...prev, objects: [...prev.objects, copy] };
        });
        showToast('Seçili mobilya çoğaltıldı (Ctrl+D).');
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && k === 'r' && selection?.type === 'object') {
        e.preventDefault();
        const objId = selection.id;
        setProject((prev) => ({
          ...prev,
          objects: prev.objects.map((o) => (o.id === objId ? { ...o, rot: o.rot + Math.PI / 2 } : o)),
        }));
        showToast('90° döndürüldü (R).');
        return;
      }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && k === 'm' && cameraMode !== 'inside') {
        e.preventDefault();
        setMeasureMode((v) => {
          const next = !v;
          showToast(next ? 'Lazer Metre aktif — 2 noktaya tıklayarak ölçüm yapın.' : 'Lazer Metre kapatıldı.');
          return next;
        });
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection) {
        if (selection.type === 'object') {
          e.preventDefault();
          const id = selection.id;
          setProject((prev) => ({ ...prev, objects: prev.objects.filter((o) => o.id !== id) }));
          setSelection(null);
          showToast('Mobilya silindi (Ctrl+Z ile geri al).');
        } else if (selection.type === 'window') {
          e.preventDefault();
          const id = selection.id;
          setProject((prev) => ({ ...prev, windows: prev.windows.filter((w) => w.id !== id) }));
          setSelection(null);
          showToast('Pencere silindi (Ctrl+Z ile geri al).');
        } else if (selection.type === 'door') {
          e.preventDefault();
          const id = selection.id;
          setProject((prev) => ({ ...prev, doors: prev.doors.filter((d) => d.id !== id) }));
          setSelection(null);
          showToast('Kapı silindi (Ctrl+Z ile geri al).');
        } else if (selection.type === 'wallZone') {
          e.preventDefault();
          const id = selection.id;
          setProject((prev) => ({ ...prev, wallZones: (prev.wallZones || []).filter((z) => z.id !== id) }));
          setSelection(null);
          showToast('Duvar paneli silindi (Ctrl+Z ile geri al).');
        } else if (selection.type === 'column') {
          e.preventDefault();
          const id = selection.id;
          setProject((prev) => ({ ...prev, columns: prev.columns.filter((c) => c.id !== id) }));
          setSelection(null);
          showToast('Kolon silindi (Ctrl+Z ile geri al).');
        } else if (selection.type === 'beam') {
          e.preventDefault();
          const id = selection.id;
          setProject((prev) => ({ ...prev, beams: prev.beams.filter((b) => b.id !== id) }));
          setSelection(null);
          showToast('Kiriş silindi (Ctrl+Z ile geri al).');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo, selection, cameraMode, setProject, showToast]);

  const handleUndoLastDestructive = useCallback(() => {
    const snap = undoSnapshotRef.current;
    if (snap) {
      undoSnapshotRef.current = null;
      if (undoStackRef.current.length > 0) {
        undoStackRef.current = undoStackRef.current.slice(0, -1);
      }
      try {
        redoStackRef.current = [
          ...redoStackRef.current.slice(-29),
          JSON.parse(JSON.stringify(projectRef.current)) as ArchRoomProject,
        ];
      } catch {
        /* ignore */
      }
      projectRef.current = snap.project;
      setProjectRaw(snap.project);
      setHistoryCounts({ undo: undoStackRef.current.length, redo: redoStackRef.current.length });
      setActiveRoomId(snap.activeRoomId);
      setSelection(null);
      setToastCanUndo(false);
      setTimeout(() => viewportRef.current?.resetCamera(cameraMode === 'plan' ? 'plan' : 'free'), 80);
      showToast('İşlem geri alındı — odalarınız ve eşyalarınız geri yüklendi.');
      return;
    }
    handleUndo();
  }, [cameraMode, handleUndo, showToast]);

  const handleDeleteRoom = useCallback(
    (roomId: string) => {
      undoSnapshotRef.current = {
        project: JSON.parse(JSON.stringify(project)) as ArchRoomProject,
        activeRoomId,
      };
      const result = removeRoomFromProject(project, roomId);
      setProject(result.project);
      setActiveRoomId(result.nextActiveRoomId);
      setSelection(null);
      setRoomBarAddOpen(false);
      setRoomBarResetOpen(false);
      setTimeout(() => {
        if ((result.project.adjacentRooms?.length || 0) > 0) {
          viewportRef.current?.focusRoom(result.nextActiveRoomId, 'eye');
        } else {
          viewportRef.current?.resetCamera(cameraMode === 'plan' ? 'plan' : 'free');
        }
      }, 90);
      if (result.wasResetBlank) {
        showToast(`${result.removedNames[0] || 'Oda'} sıfırlandı — temiz boş oda hazır.`, { undoable: true });
      } else if (roomId === 'main') {
        showToast(
          `${result.removedNames[0]} silindi — ${getMainRoomName(result.project)} ana oda oldu.`,
          { undoable: true }
        );
      } else {
        showToast(`${result.removedNames.join(', ')} silindi.`, { undoable: true });
      }
    },
    [project, activeRoomId, cameraMode, showToast]
  );

  const handleClearRoomFurniture = useCallback(
    (roomId: string) => {
      undoSnapshotRef.current = {
        project: JSON.parse(JSON.stringify(project)) as ArchRoomProject,
        activeRoomId,
      };
      const label =
        roomId === 'main'
          ? mainRoomName
          : (project.adjacentRooms || []).find((r) => r.id === roomId)?.name || 'Oda';
      setProject(clearRoomFurniture(project, roomId));
      setSelection(null);
      showToast(`${label} içindeki tüm eşyalar temizlendi.`, { undoable: true });
    },
    [project, activeRoomId, mainRoomName, showToast]
  );

  const handleClearAllFurniture = useCallback(() => {
    undoSnapshotRef.current = {
      project: JSON.parse(JSON.stringify(project)) as ArchRoomProject,
      activeRoomId,
    };
    setProject(clearAllFurnitureInProject(project));
    setSelection(null);
    setRoomBarResetOpen(false);
    showToast(`Tüm odalardaki eşyalar temizlendi (${totalRoomCount} oda boşaltıldı).`, { undoable: true });
  }, [project, activeRoomId, totalRoomCount, showToast]);

  const handleResetAllRooms = useCallback(() => {
    undoSnapshotRef.current = {
      project: JSON.parse(JSON.stringify(project)) as ArchRoomProject,
      activeRoomId,
    };
    const blank = createBlankEmptyProject();
    setProject(blank);
    setActiveRoomId('main');
    setNewRoomParentId('main');
    setSelection(null);
    setVrayReadyHint(null);
    setRoomBarAddOpen(false);
    setRoomBarResetOpen(false);
    setPinterestResetSignal((n) => n + 1);
    setTimeout(() => viewportRef.current?.resetCamera(cameraMode === 'plan' ? 'plan' : 'free'), 90);
    showToast('Tüm odalar silindi — sıfırdan boş oda açıldı.', { undoable: true });
  }, [project, activeRoomId, cameraMode, showToast]);

  const applyApartmentPreset = useCallback(
    (preset: ApartmentPresetId) => {
      const built = buildApartmentPreset(preset, catalog);
      setProject(built);
      setSelection(null);
      setActiveRoomId('main');
      setNewRoomParentId('main');
      setTimeout(() => viewportRef.current?.resetCamera(cameraMode === 'plan' ? 'plan' : 'free'), 80);
      const label =
        preset === 'single'
          ? 'Tek Oda (Salon) yüklendi.'
          : `${preset} Daire Planı (${1 + (built.adjacentRooms?.length || 0)} oda) kuruldu!`;
      showToast(label);
    },
    [catalog, cameraMode, showToast]
  );

  const handleAttachAdjacentRoom = useCallback(
    (opts: {
      parentRoomId: string;
      side: WallId;
      roomKind: RoomKind;
      widthM?: number;
      depthM?: number;
      passageStyle?: PassageStyle;
      autoFurnish?: boolean;
      focusInRoom?: boolean;
    }): string => {
      const { room, newObjects } = attachAdjacentRoom(project, opts);
      setProject((prev) => {
        // Automatically clear any overlapping exterior facade window/door on main's attached wall so the new passage opens cleanly with zero warnings
        const nextWindows =
          opts.parentRoomId === 'main' ? prev.windows.filter((w) => w.wall !== opts.side) : prev.windows;
        const nextDoors =
          opts.parentRoomId === 'main' ? prev.doors.filter((d) => d.wall !== opts.side) : prev.doors;
        return {
          ...prev,
          windows: nextWindows,
          doors: nextDoors,
          adjacentRooms: [...(prev.adjacentRooms || []), room],
          objects: [...prev.objects, ...newObjects],
        };
      });
      setActiveRoomId(room.id);
      if (!opts.focusInRoom) {
        setSelection({ type: 'adjacentRoom', id: room.id });
      } else {
        setSelection(null);
      }
      setTimeout(() => {
        if (opts.focusInRoom) {
          setCameraMode('free');
          viewportRef.current?.focusRoom(room.id, 'eye');
        } else {
          viewportRef.current?.resetCamera(cameraMode === 'plan' ? 'plan' : 'free');
        }
      }, 110);
      showToast(`${room.name} eklendi ve kapı geçişi açıldı — artık bu odayı tasarlayabilirsiniz!`);
      return room.id;
    },
    [project, cameraMode, showToast]
  );
  const parsedQuick = useMemo(
    () => parseQuickAddQuery(quickQuery, catalog, project.ceilingM),
    [quickQuery, catalog, project.ceilingM]
  );
  const universalSearch = useMemo(
    () => runUniversalSearch(quickQuery, catalog, searchFilterGroup, 26),
    [quickQuery, catalog, searchFilterGroup]
  );

  // Sync editable quick-size boxes whenever parsed command changes
  useEffect(() => {
    if (!parsedQuick) {
      setQuickW('');
      setQuickD('');
      setQuickH('');
      return;
    }
    if (parsedQuick.kind === 'parametric') {
      setQuickW(String(parsedQuick.widthCm));
      setQuickD(String(parsedQuick.depthCm));
      setQuickH(String(parsedQuick.heightCm));
    } else if (parsedQuick.kind === 'wallZone') {
      setQuickW(String(parsedQuick.widthCm));
      setQuickD('2');
      setQuickH(String(parsedQuick.heightCm || Math.round(project.ceilingM * 100)));
    } else {
      setQuickW('');
      setQuickD('');
      setQuickH('');
    }
  }, [parsedQuick, project.ceilingM]);

  const updateRoomDim = (patch: Partial<Pick<ArchRoomProject, 'widthM' | 'depthM' | 'ceilingM'>>) => {
    setProject((prev) => {
      const nextW = patch.widthM ?? prev.widthM;
      const nextD = patch.depthM ?? prev.depthM;
      const nextC = patch.ceilingM ?? prev.ceilingM;
      const objects = prev.objects.map((o) => {
        const clamped = clampToRoomWalls(o.x, o.z, o.rot, o.widthM * 0.5, o.depthM * 0.5, nextW, nextD, 0.015);
        const y = o.mountMode === 'ceiling' ? Math.max(0.5, nextC - o.heightM) : Math.min(o.y, Math.max(0, nextC - 0.1));
        return { ...o, x: clamped.x, z: clamped.z, y };
      });
      return { ...prev, ...patch, widthM: nextW, depthM: nextD, ceilingM: nextC, objects };
    });
  };

  // Helper: place object cleanly snapped onto a wall
  const computeWallSnapTransform = (wall: WallId, depthM: number, p: ArchRoomProject) => {
    if (wall === 'north') return { x: 0, z: -p.depthM * 0.5 + depthM * 0.5 + 0.015, rot: 0 };
    if (wall === 'south') return { x: 0, z: p.depthM * 0.5 - depthM * 0.5 - 0.015, rot: Math.PI };
    if (wall === 'west') return { x: -p.widthM * 0.5 + depthM * 0.5 + 0.015, z: 0, rot: Math.PI / 2 };
    return { x: p.widthM * 0.5 - depthM * 0.5 - 0.015, z: 0, rot: -Math.PI / 2 };
  };

  const addWindowOnWall = useCallback(
    (wall: WallId, kind: WindowKind, customW?: number, customH?: number) => {
      const wallLenCm = Math.round(getWallLengthM(wall, project.widthM, project.depthM) * 100);
      const preset: Record<WindowKind, { w: number; h: number; sill: number }> = {
        single: { w: 90, h: 140, sill: 90 },
        double: { w: 160, h: 150, sill: 85 },
        triple: { w: 230, h: 160, sill: 80 },
        quad: { w: 300, h: 165, sill: 75 },
        french: { w: 240, h: Math.min(245, Math.round(project.ceilingM * 100) - 25), sill: 2 },
        sliding: { w: 260, h: Math.min(235, Math.round(project.ceilingM * 100) - 30), sill: 2 },
        round: { w: 100, h: 100, sill: 115 },
        oval: { w: 120, h: 160, sill: 80 },
        arched: { w: 115, h: 185, sill: 55 },
      };
      const pr = preset[kind];
      const safeW = Math.min(customW || pr.w, wallLenCm - 40);
      const safeH = Math.min(customH || pr.h, Math.round(project.ceilingM * 100) - 18);

      const existing = [
        ...project.windows.filter((w) => w.wall === wall).map((w) => [w.offsetCm - w.widthCm / 2, w.offsetCm + w.widthCm / 2]),
        ...project.doors.filter((d) => d.wall === wall).map((d) => [d.offsetCm - d.widthCm / 2, d.offsetCm + d.widthCm / 2]),
      ];
      let offsetCm = Math.round(wallLenCm / 2);
      for (const cand of [wallLenCm * 0.5, wallLenCm * 0.25, wallLenCm * 0.75, wallLenCm * 0.18, wallLenCm * 0.82]) {
        const a = cand - safeW / 2 - 8;
        const b = cand + safeW / 2 + 8;
        if (a >= 10 && b <= wallLenCm - 10 && !existing.some(([e0, e1]) => !(b <= e0 || a >= e1))) {
          offsetCm = Math.round(cand);
          break;
        }
      }

      const win: ArchWindow = {
        id: `win-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        wall,
        kind,
        offsetCm,
        widthCm: safeW,
        heightCm: safeH,
        sillHeightCm: pr.sill,
        frameColorHex: '#26282c',
        hasSill: kind !== 'round' && kind !== 'oval' && pr.sill > 10,
        curtainStyle: 'none',
        curtainColorHex: '#d9d1c3',
        curtainOpenRatio: 0.72,
      };
      setProject((prev) => ({ ...prev, windows: [...prev.windows, win] }));
      setSelection({ type: 'window', id: win.id });
      showToast(`${WALL_LABELS[wall]} → ${WINDOW_KIND_LABELS[kind]} eklendi.`);
    },
    [project.widthM, project.depthM, project.ceilingM, project.windows, project.doors, cameraMode, showToast]
  );

  const addDoorOnWall = useCallback(
    (wall: WallId, kind: DoorKind, customW?: number) => {
      const wallLenCm = Math.round(getWallLengthM(wall, project.widthM, project.depthM) * 100);
      const wCm = Math.min(customW || (kind === 'double' ? 160 : kind === 'archway' ? 130 : 95), wallLenCm - 40);
      const door: ArchDoor = {
        id: `door-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        wall,
        kind,
        offsetCm: Math.round(Math.min(wallLenCm - wCm * 0.5 - 20, Math.max(wCm * 0.5 + 20, wallLenCm * 0.3))),
        widthCm: wCm,
        heightCm: Math.min(215, Math.round(project.ceilingM * 100) - 15),
        swing: 'inward',
        hinge: 'left',
        openAngleDeg: 45,
        colorHex: '#f3f1eb',
        handleColorHex: '#262626',
      };
      setProject((prev) => ({ ...prev, doors: [...prev.doors, door] }));
      setSelection({ type: 'door', id: door.id });
      showToast(`${WALL_LABELS[wall]} → ${DOOR_KIND_LABELS[kind]} eklendi.`);
    },
    [project.widthM, project.depthM, project.ceilingM, cameraMode, showToast]
  );

  const addWallZoneOnWall = useCallback(
    (wall: WallId, pattern: WallPattern = 'slats', colorHex = '#b9936c', widthCm = 180, heightCm?: number) => {
      const wallLenCm = Math.round(getWallLengthM(wall, project.widthM, project.depthM) * 100);
      const ceilCm = Math.round(project.ceilingM * 100);
      const zone: ArchWallZone = {
        id: `zone-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        wall,
        label: 'Özel Bölge',
        offsetCm: Math.round(wallLenCm * 0.5),
        widthCm: Math.min(wallLenCm, Math.max(30, widthCm)),
        bottomCm: 0,
        heightCm: Math.min(ceilCm, heightCm || ceilCm),
        pattern,
        colorHex,
      };
      setProject((prev) => ({ ...prev, wallZones: [...(prev.wallZones || []), zone] }));
      setSelection({ type: 'wallZone', id: zone.id });
      showToast(`${WALL_LABELS[wall]} üzerine kısmi kaplama/boya bölgesi eklendi.`);
    },
    [project.widthM, project.depthM, project.ceilingM, cameraMode, showToast]
  );

  const toggleCurtainCove = useCallback((wall: WallId) => {
    setProject((prev) => {
      const exists = prev.curtainCoves.some((c) => c.wall === wall);
      if (exists) return { ...prev, curtainCoves: prev.curtainCoves.filter((c) => c.wall !== wall) };
      const next: ArchCurtainCove = {
        id: `cove-${wall}-${Date.now()}`,
        wall,
        depthCm: 22,
        dropCm: 18,
        ledEnabled: true,
        ledColorHex: '#ffddb0',
        ledIntensity: 1.2,
        colorHex: prev.ceilingColorHex,
      };
      return { ...prev, curtainCoves: [...prev.curtainCoves, next] };
    });
  }, []);

  const addColumn = (shape: 'rect' | 'round', widthCm = 40, depthCm = 40) => {
    const col: ArchColumn = {
      id: `col-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: shape === 'round' ? 'Yuvarlak Kolon' : 'Kolon',
      shape,
      xCm: Math.round((project.widthM * 100) / 2 - widthCm / 2 - 2),
      zCm: Math.round(-(project.depthM * 100) / 2 + depthCm / 2 + 2),
      widthCm,
      depthCm,
      colorHex: project.walls.north.colorHex,
    };
    setProject((prev) => ({ ...prev, columns: [...prev.columns, col] }));
    setSelection({ type: 'column', id: col.id });
    showToast(`${col.label} (${widthCm}×${depthCm} cm) eklendi.`);
  };

  const addBeam = (axis: 'x' | 'z', widthCm = 30, dropCm = 32) => {
    const pos = axis === 'z' ? Math.round(-project.widthM * 25) : Math.round(project.depthM * 25);
    const beam: ArchBeam = {
      id: `beam-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      label: axis === 'x' ? 'Yatay Kiriş' : 'Dikey Kiriş',
      axis,
      positionCm: pos,
      widthCm,
      dropCm,
      colorHex: project.ceilingColorHex,
    };
    setProject((prev) => ({ ...prev, beams: [...prev.beams, beam] }));
    setSelection({ type: 'beam', id: beam.id });
    showToast(`${beam.label} eklendi.`);
  };

  const spawnParametricObject = (spec: {
    kind: ParametricFurnitureKind;
    name: string;
    category: string;
    wM: number;
    dM: number;
    hM: number;
    yM: number;
    mount: ArchPlacedObject['mountMode'];
    c1: string;
    c2: string;
    wall?: WallId;
  }) => {
    let x = 0;
    let z = 0;
    let rot = 0;
    const targetWall = spec.wall || activeWall;

    if (spec.mount === 'wall') {
      const snap = computeWallSnapTransform(targetWall, spec.dM, project);
      x = snap.x;
      z = snap.z;
      rot = snap.rot;
      // Avoid spawning inside an existing wall item (e.g. fireplace) on the same wall
      const wallSpan = getWallLengthM(targetWall, project.widthM, project.depthM);
      const isHoriz = targetWall === 'north' || targetWall === 'south';
      const sameWallItems = project.objects.filter(
        (o) =>
          o.mountMode === 'wall' &&
          o.attachedWall === targetWall &&
          Math.abs(o.y - spec.yM) < Math.max(o.heightM, spec.hM) * 0.85
      );
      const overlapsAt = (shift: number) => {
        const cx = isHoriz ? shift : x;
        const cz = isHoriz ? z : shift;
        return sameWallItems.some((o) => {
          const distAlong = isHoriz ? Math.abs(cx - o.x) : Math.abs(cz - o.z);
          return distAlong < (spec.wM + o.widthM) * 0.5 + 0.06;
        });
      };
      if (sameWallItems.length > 0 && overlapsAt(0)) {
        const maxShift = Math.max(0, wallSpan * 0.5 - spec.wM * 0.5 - 0.12);
        const candidates = [maxShift * 0.85, -maxShift * 0.85, maxShift * 0.5, -maxShift * 0.5];
        const openShift = candidates.find((s) => Math.abs(s) <= maxShift + 1e-3 && !overlapsAt(s));
        if (openShift !== undefined) {
          if (isHoriz) x = openShift;
          else z = openShift;
        } else {
          // If this wall is full, place slightly in front of existing surface (e.g. TV over marble panel)
          const frontDepth = Math.max(...sameWallItems.map((o) => o.depthM));
          const frontSnap = computeWallSnapTransform(targetWall, frontDepth * 2 + spec.dM, project);
          x = frontSnap.x;
          z = frontSnap.z;
        }
      }
    } else if (spec.mount === 'floor') {
      const others: OBB2D[] = project.objects
        .filter((o) => o.mountMode !== 'rug' && o.mountMode !== 'ceiling' && o.y < 1.0)
        .map((o) => ({ id: o.id, x: o.x, z: o.z, rot: o.rot, halfW: o.widthM * 0.5, halfD: o.depthM * 0.5 }));
      const pos = findOpenSpawnPosition(spec.wM * 0.5, spec.dM * 0.5, 0, others, project.widthM, project.depthM, [0, 0]);
      if (pos) {
        x = pos.x;
        z = pos.z;
        rot = pos.rot;
      }
    }

    const obj: ArchPlacedObject = {
      id: `mod-${spec.kind}-${Date.now()}`,
      name: spec.name,
      category: spec.category,
      dimensionsCm: `${Math.round(spec.wM * 100)} × ${Math.round(spec.dM * 100)} × ${Math.round(spec.hM * 100)} cm`,
      parametricKind: spec.kind,
      parametricColorHex: spec.c1,
      parametricAccentHex: spec.c2,
      x,
      y: spec.mount === 'ceiling' ? Math.max(0.8, project.ceilingM - spec.hM) : spec.yM,
      z,
      rot,
      widthM: spec.wM,
      depthM: spec.dM,
      heightM: spec.hM,
      mountMode: spec.mount,
      attachedWall: spec.mount === 'wall' ? targetWall : undefined,
      source: 'parametric',
    };
    setProject((prev) => ({ ...prev, objects: [...prev.objects, obj] }));
    setSelection({ type: 'object', id: obj.id });
    showToast(`${spec.name} (${obj.dimensionsCm}) eklendi.`);
  };

  const addCatalogProduct = (p: Product, customDims?: { w?: number; d?: number; h?: number }) => {
    const fp = parseProductFootprintM(p.dimensionsCm);
    const nums = p.dimensionsCm.match(/\d+(?:[.,]\d+)?/g);
    const wM = customDims?.w ? customDims.w / 100 : nums?.[0] ? Math.max(0.25, parseFloat(nums[0].replace(',', '.')) / 100) : fp.halfW * 2;
    const dM = customDims?.d ? customDims.d / 100 : nums?.[1] ? Math.max(0.25, parseFloat(nums[1].replace(',', '.')) / 100) : fp.halfD * 2;
    const hM = customDims?.h ? customDims.h / 100 : nums?.[2] ? Math.max(0.25, parseFloat(nums[2].replace(',', '.')) / 100) : 0.85;

    const others: OBB2D[] = project.objects
      .filter((o) => o.mountMode !== 'rug' && o.mountMode !== 'ceiling' && o.y < 1.0)
      .map((o) => ({ id: o.id, x: o.x, z: o.z, rot: o.rot, halfW: o.widthM * 0.5, halfD: o.depthM * 0.5 }));
    const pos = findOpenSpawnPosition(wM * 0.5, dM * 0.5, 0, others, project.widthM, project.depthM, [0, 0]);

    const obj: ArchPlacedObject = {
      id: `cat-${p.id}-${Date.now()}`,
      name: p.name,
      category: p.category,
      dimensionsCm: `${Math.round(wM * 100)} × ${Math.round(dM * 100)} × ${Math.round(hM * 100)} cm`,
      glbUrl: p.glbUrl,
      x: pos ? pos.x : 0,
      y: 0,
      z: pos ? pos.z : 0,
      rot: pos ? pos.rot : 0,
      widthM: wM,
      depthM: dM,
      heightM: hM,
      mountMode: 'floor',
      thumbUrl: p.thumbUrl,
      source: 'catalog',
      productRef: p,
    };
    setProject((prev) => ({ ...prev, objects: [...prev.objects, obj] }));
    setSelection({ type: 'object', id: obj.id });
    showToast(`${p.name} odaya eklendi.`);
  };

  // Execute Quick-Add natural Turkish command ("televizyon 160x90", "gardırop", "şömine 200 cm"...)
  const executeQuickAdd = (overrideText?: string) => {
    const qStr = overrideText ?? quickQuery;
    const cmd = parseQuickAddQuery(qStr, catalog, project.ceilingM);
    if (!cmd) {
      showToast('Tanınamadı — örn: "televizyon 160x90", "şömine", "koltuk", "gardırop", "oval pencere" yazın.');
      return;
    }

    const ow = !overrideText && Number(quickW) > 10 ? Number(quickW) : undefined;
    const od = !overrideText && Number(quickD) > 2 ? Number(quickD) : undefined;
    const oh = !overrideText && Number(quickH) > 10 ? Number(quickH) : undefined;

    if (cmd.kind === 'parametric') {
      spawnParametricObject({
        kind: cmd.parametricKind,
        name: cmd.name,
        category: cmd.category,
        wM: (ow || cmd.widthCm) / 100,
        dM: (od || cmd.depthCm) / 100,
        hM: (oh || cmd.heightCm) / 100,
        yM: cmd.yCm / 100,
        mount: cmd.mountMode,
        c1: cmd.colorHex,
        c2: cmd.accentHex,
      });
    } else if (cmd.kind === 'catalog') {
      addCatalogProduct(cmd.product, { w: ow || cmd.widthCm, d: od || cmd.depthCm, h: oh || cmd.heightCm });
    } else if (cmd.kind === 'window') {
      addWindowOnWall(activeWall, cmd.windowKind, ow || cmd.widthCm, oh || cmd.heightCm);
    } else if (cmd.kind === 'door') {
      addDoorOnWall(activeWall, cmd.doorKind, ow || cmd.widthCm);
    } else if (cmd.kind === 'column') {
      addColumn(cmd.shape, ow || cmd.widthCm, od || cmd.depthCm);
    } else if (cmd.kind === 'beam') {
      addBeam(cmd.axis, ow || cmd.widthCm, od || cmd.dropCm);
    } else if (cmd.kind === 'cove') {
      toggleCurtainCove(activeWall);
      showToast(`${WALL_LABELS[activeWall]} perde havuzu güncellendi.`);
    } else if (cmd.kind === 'wallZone') {
      addWallZoneOnWall(activeWall, cmd.pattern, cmd.colorHex, ow || cmd.widthCm, oh || cmd.heightCm);
    }

    setQuickQuery('');
    setQuickFocused(false);
  };

  // Shared 10-brand material-apply callbacks (used by BOTH Katalog tab & Universal Search!)
  const applyParquetItem = (item: ParquetCatalogItem) => {
    setProject((p) => ({
      ...p,
      floorMaterial: item.floorMaterial,
      floorTintHex: item.hex,
      floorBrandLabel: `${SUPPLIER_SHORT[item.brand]} ${item.series} ${item.code} · ${item.name}`,
    }));
    showToast(`Zemin → ${SUPPLIER_SHORT[item.brand]} ${item.code} (${item.name})`);
  };

  const applyWallPanelItem = (item: WallPanelCatalogItem, mode: 'full' | 'all' | 'zone') => {
    const label = `${SUPPLIER_SHORT[item.brand]} ${item.code} · ${item.name}`;
    if (mode === 'zone') {
      const wallLenCm = Math.round(getWallLengthM(activeWall, project.widthM, project.depthM) * 100);
      const ceilCm = Math.round(project.ceilingM * 100);
      const zone: ArchWallZone = {
        id: `zone-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        wall: activeWall,
        label,
        offsetCm: Math.round(wallLenCm * 0.5),
        widthCm: Math.min(wallLenCm, 190),
        bottomCm: 0,
        heightCm: ceilCm,
        pattern: item.pattern,
        colorHex: item.hex,
        brandLabel: label,
      };
      setProject((p) => ({ ...p, wallZones: [...(p.wallZones || []), zone] }));
      setSelection({ type: 'wallZone', id: zone.id });
      showToast(`${WALL_LABELS[activeWall]} → ${label} panel eklendi.`);
    } else if (mode === 'all') {
      setProject((p) => ({
        ...p,
        walls: {
          north: { colorHex: item.hex, pattern: item.pattern, brandLabel: label },
          east: { colorHex: item.hex, pattern: item.pattern, brandLabel: label },
          south: { colorHex: item.hex, pattern: item.pattern, brandLabel: label },
          west: { colorHex: item.hex, pattern: item.pattern, brandLabel: label },
        },
      }));
      showToast(`4 Duvar → ${label}`);
    } else {
      setProject((p) => ({
        ...p,
        walls: {
          ...p.walls,
          [activeWall]: { colorHex: item.hex, pattern: item.pattern, brandLabel: label },
        },
      }));
      showToast(`${WALL_LABELS[activeWall]} → ${label}`);
    }
  };

  const applySkirtingItem = (item: SkirtingTrimCatalogItem, target: 'baseboard' | 'corner' | 'both') => {
    const label = `${SUPPLIER_SHORT[item.brand]} ${item.code} · ${item.name}`;
    setProject((p) => ({
      ...p,
      ...(target === 'both' || target === 'baseboard'
        ? {
            showBaseboard: true,
            baseboardColorHex: item.hex,
            baseboardHeightCm: p.baseboardHeightCm || item.defaultHeightCm,
            baseboardBrandLabel: label,
          }
        : {}),
      ...(target === 'both' || target === 'corner'
        ? {
            showCornerTrim: true,
            cornerTrimColorHex: item.hex,
            cornerTrimBrandLabel: `${SUPPLIER_SHORT[item.brand]} ${item.code} · Köşelik`,
          }
        : {}),
    }));
    showToast(
      `${target === 'corner' ? 'Köşelik' : target === 'baseboard' ? 'Süpürgelik' : 'Süpürgelik & Köşelik'} → ${label}`
    );
  };

  const applyDoorPanelItem = (item: DoorPanelCatalogItem) => {
    const label = `${SUPPLIER_SHORT[item.brand]} ${item.code} · ${item.name}`;
    if (project.doors.length === 0) {
      const wallLenCm = Math.round(getWallLengthM(activeWall, project.widthM, project.depthM) * 100);
      const door: ArchDoor = {
        id: `door-${Date.now()}`,
        wall: activeWall,
        kind: 'single',
        offsetCm: Math.round(wallLenCm * 0.35),
        widthCm: 95,
        heightCm: Math.min(215, Math.round(project.ceilingM * 100) - 15),
        swing: 'inward',
        hinge: 'left',
        openAngleDeg: 40,
        colorHex: item.hex,
        handleColorHex: item.handleHex,
        panelStyle: item.panelStyle,
        brandLabel: label,
      };
      setProject((p) => ({ ...p, doors: [door] }));
      setSelection({ type: 'door', id: door.id });
      showToast(`${label} kapı eklendi.`);
      return;
    }
    const targetDoorId = selection?.type === 'door' ? selection.id : null;
    setProject((p) => ({
      ...p,
      doors: p.doors.map((d) =>
        !targetDoorId || d.id === targetDoorId
          ? {
              ...d,
              colorHex: item.hex,
              handleColorHex: item.handleHex,
              panelStyle: item.panelStyle,
              brandLabel: label,
            }
          : d
      ),
    }));
    showToast(`Kapı Paneli → ${label}`);
  };

  const applyCountertopItem = (item: CountertopCatalogItem) => {
    const label = `${SUPPLIER_SHORT[item.brand]} ${item.code} · ${item.name}`;
    const existing =
      (selection?.type === 'object'
        ? project.objects.find((o) => o.id === selection.id && o.parametricKind === 'kitchen_counter')
        : undefined) || project.objects.find((o) => o.parametricKind === 'kitchen_counter');
    if (existing) {
      setProject((p) => ({
        ...p,
        objects: p.objects.map((o) =>
          o.id === existing.id
            ? {
                ...o,
                parametricColorHex: item.hex,
                parametricAccentHex: item.recommendedCabinetHex,
                countertopSurface: item.surfaceKind,
                materialBrandLabel: label,
              }
            : o
        ),
      }));
      setSelection({ type: 'object', id: existing.id });
      showToast(`Tezgah → ${label}`);
      return;
    }
    const snap = computeWallSnapTransform(activeWall, 0.65, project);
    const obj: ArchPlacedObject = {
      id: `mod-kitchen_counter-${Date.now()}`,
      name: `${item.series} (${item.code})`,
      category: 'Tezgah & Mutfak',
      dimensionsCm: '220 × 65 × 90 cm',
      parametricKind: 'kitchen_counter',
      parametricColorHex: item.hex,
      parametricAccentHex: item.recommendedCabinetHex,
      countertopSurface: item.surfaceKind,
      materialBrandLabel: label,
      x: snap.x,
      y: 0,
      z: snap.z,
      rot: snap.rot,
      widthM: 2.2,
      depthM: 0.65,
      heightM: 0.9,
      mountMode: 'wall',
      attachedWall: activeWall,
      source: 'parametric',
    };
    setProject((p) => ({ ...p, objects: [...p.objects, obj] }));
    setSelection({ type: 'object', id: obj.id });
    showToast(`${label} tezgah modülü eklendi.`);
  };

  const applyFurniturePanelItem = (item: FurniturePanelCatalogItem) => {
    const label = `${SUPPLIER_SHORT[item.brand]} ${item.code} · ${item.name}`;
    const targetObj = selection?.type === 'object' ? project.objects.find((o) => o.id === selection.id) : null;
    if (!targetObj) {
      showToast('Önce 3B sahneden bir mobilyaya (dolap, kitaplık, masa, koltuk vb.) tıklayın.');
      return;
    }
    setProject((p) => ({
      ...p,
      objects: p.objects.map((o) =>
        o.id === targetObj.id
          ? o.parametricKind
            ? {
                ...o,
                parametricColorHex: item.hex,
                parametricAccentHex: item.accentHex,
                materialBrandLabel: label,
              }
            : { ...o, tintHex: item.hex, materialBrandLabel: label }
          : o
      ),
    }));
    showToast(`${targetObj.name} → ${label}`);
  };

  const executeUniversalResult = (res: UniversalSearchResult, altWallAll = false) => {
    if (res.subKind === 'parquet') {
      applyParquetItem(res.item);
    } else if (res.subKind === 'wall') {
      applyWallPanelItem(res.item, altWallAll ? 'all' : res.item.isProfile ? 'zone' : 'all');
    } else if (res.subKind === 'skirting') {
      applySkirtingItem(res.item, 'both');
    } else if (res.subKind === 'doorPanel') {
      applyDoorPanelItem(res.item);
    } else if (res.subKind === 'countertop') {
      applyCountertopItem(res.item);
    } else if (res.subKind === 'furniturePanel') {
      applyFurniturePanelItem(res.item);
    } else if (res.subKind === 'parametric') {
      spawnParametricObject(res.spec);
    } else if (res.subKind === 'catalogProduct') {
      addCatalogProduct(res.product);
    } else if (res.subKind === 'window') {
      addWindowOnWall(activeWall, res.windowKind);
    } else if (res.subKind === 'door') {
      addDoorOnWall(activeWall, res.doorKind);
    } else if (res.subKind === 'action') {
      if (res.actionId === 'add_cove') toggleCurtainCove(activeWall);
      else if (res.actionId === 'add_column') addColumn('rect');
      else if (res.actionId === 'add_beam') addBeam('x');
      else if (res.actionId === 'toggle_mezzanine') {
        setActiveTab('room');
        setOpenRoomSection('structure');
        setStructureSubTab('loft');
        setProject((prev) => {
          const enabling = !prev.mezzanine?.enabled;
          return {
            ...prev,
            ceilingM: enabling ? Math.max(4.0, prev.ceilingM) : prev.ceilingM,
            mezzanine: enabling
              ? {
                  enabled: true,
                  anchorWall: 'north',
                  heightM: 2.05,
                  depthM: Math.round(prev.depthM * 52) / 100,
                  widthRatio: 0.78,
                  stairGapSide: 'west',
                  thicknessM: 0.16,
                  deckColorHex: prev.floorTintHex || '#c9b092',
                  railingStyle: 'none',
                  underLed: true,
                }
              : { ...(prev.mezzanine as any), enabled: false },
          };
        });
        showToast('2. Kat / Asma Kat güncellendi.');
      } else if (res.actionId === 'template_1plus1') {
        applyApartmentPreset('1+1');
      } else if (res.actionId === 'template_2plus1') {
        applyApartmentPreset('2+1');
      } else if (res.actionId === 'template_3plus1') {
        applyApartmentPreset('3+1');
      } else if (res.actionId === 'add_room_bedroom') {
        handleAttachAdjacentRoom({ parentRoomId: 'main', side: activeWall, roomKind: 'bedroom', autoFurnish: true });
      } else if (res.actionId === 'add_room_kitchen') {
        handleAttachAdjacentRoom({ parentRoomId: 'main', side: activeWall, roomKind: 'kitchen', passageStyle: 'open_arch', autoFurnish: true });
      } else if (res.actionId === 'add_room_bathroom') {
        handleAttachAdjacentRoom({ parentRoomId: 'main', side: activeWall, roomKind: 'bathroom', autoFurnish: true });
      } else if (res.actionId === 'add_room_hallway') {
        handleAttachAdjacentRoom({ parentRoomId: 'main', side: activeWall, roomKind: 'hallway', passageStyle: 'open_arch', autoFurnish: false });
      } else {
        setActiveTab('room');
        setOpenRoomSection('houses');
        setShowAddRoomForm(true);
      }
    }
    setQuickFocused(false);
    setMobileSearchOpen(false);
  };

  const handleCadUpload = async (file: File | null) => {
    if (!file) return;
    setUploadingCad(true);
    try {
      const converted = await convertCadFileToGlb(file);
      const blobUrl = URL.createObjectURL(new Blob([converted.glbBuffer], { type: 'model/gltf-binary' }));
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Özel CAD Model';
      const dims = converted.dimensionsCm.match(/\d+(?:[.,]\d+)?/g);
      const wM = dims?.[0] ? parseFloat(dims[0].replace(',', '.')) / 100 : 1.2;
      const dM = dims?.[1] ? parseFloat(dims[1].replace(',', '.')) / 100 : 0.8;
      const hM = dims?.[2] ? parseFloat(dims[2].replace(',', '.')) / 100 : 0.85;
      const obj: ArchPlacedObject = {
        id: `cad-${Date.now()}`,
        name: cleanName,
        category: 'Özel CAD',
        dimensionsCm: converted.dimensionsCm,
        glbUrl: blobUrl,
        x: 0,
        y: 0,
        z: 0,
        rot: 0,
        widthM: Math.max(0.2, wM),
        depthM: Math.max(0.2, dM),
        heightM: Math.max(0.2, hM),
        mountMode: 'floor',
        source: 'cad',
      };
      setProject((prev) => ({ ...prev, objects: [...prev.objects, obj] }));
      setSelection({ type: 'object', id: obj.id });
      showToast(`${cleanName} (1:1 CAD) odaya eklendi.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'CAD dosyası okunamadı.');
    } finally {
      setUploadingCad(false);
    }
  };

  const moveOpeningToWall = useCallback(
    (kind: 'window' | 'door' | 'wallZone', id: string, targetWall: WallId) => {
      const targetLenCm = Math.round(getWallLengthM(targetWall, project.widthM, project.depthM) * 100);
      const findFreeOffset = (prev: ArchRoomProject, spanW: number, preferredRatio: number): number => {
        const occupied = [
          ...prev.windows.filter((w) => w.wall === targetWall && w.id !== id).map((w) => [w.offsetCm - w.widthCm * 0.5, w.offsetCm + w.widthCm * 0.5]),
          ...prev.doors.filter((d) => d.wall === targetWall && d.id !== id).map((d) => [d.offsetCm - d.widthCm * 0.5, d.offsetCm + d.widthCm * 0.5]),
        ];
        const minC = Math.round(spanW * 0.5) + 12;
        const maxC = Math.max(minC, targetLenCm - Math.round(spanW * 0.5) - 12);
        const candidates = [
          Math.round(targetLenCm * preferredRatio),
          Math.round(targetLenCm * 0.5),
          Math.round(targetLenCm * 0.78),
          Math.round(targetLenCm * 0.22),
          maxC,
          minC,
        ];
        for (const c of candidates) {
          const clamped = Math.max(minC, Math.min(maxC, c));
          const a = clamped - spanW * 0.5 - 8;
          const b = clamped + spanW * 0.5 + 8;
          if (!occupied.some(([e0, e1]) => !(b <= e0 || a >= e1))) {
            return clamped;
          }
        }
        return Math.max(minC, Math.min(maxC, Math.round(targetLenCm * preferredRatio)));
      };

      setProject((prev) => {
        if (kind === 'window') {
          return {
            ...prev,
            windows: prev.windows.map((w) => {
              if (w.id !== id) return w;
              const safeW = Math.min(w.widthCm, targetLenCm - 30);
              const safeOff = findFreeOffset(prev, safeW, 0.5);
              return { ...w, wall: targetWall, widthCm: safeW, offsetCm: safeOff };
            }),
          };
        }
        if (kind === 'door') {
          return {
            ...prev,
            doors: prev.doors.map((d) => {
              if (d.id !== id) return d;
              const safeW = Math.min(d.widthCm, targetLenCm - 30);
              const safeOff = findFreeOffset(prev, safeW, 0.35);
              return { ...d, wall: targetWall, widthCm: safeW, offsetCm: safeOff };
            }),
          };
        }
        return {
          ...prev,
          wallZones: (prev.wallZones || []).map((z) => {
            if (z.id !== id) return z;
            const safeW = Math.min(z.widthCm, targetLenCm);
            return { ...z, wall: targetWall, widthCm: safeW, offsetCm: Math.round(targetLenCm * 0.5) };
          }),
        };
      });
      setActiveWall(targetWall);
      showToast(`${WALL_LABELS[targetWall]} üzerine taşındı.`);
    },
    [project.widthM, project.depthM, cameraMode, showToast]
  );

  const enterDoorWalkthrough = useCallback(() => {
    setAutoRotate360(false);
    setProject((prev) => {
      if (prev.doors.length === 0) return prev;
      const first = prev.doors[0];
      if (first.openAngleDeg >= 65) return prev;
      return {
        ...prev,
        doors: prev.doors.map((d, i) => (i === 0 ? { ...d, openAngleDeg: 82 } : d)),
      };
    });
    setSelection((prev) => (prev?.type === 'object' ? prev : null));
    setMobileSidebarOpen(false);
    setCameraMode('inside');
    setTimeout(() => viewportRef.current?.enterFromDoor(), 40);
  }, []);

  const toggleTvPresentationMode = useCallback(() => {
    setTvPresentationMode((prev) => {
      const next = !prev;
      const docEl = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> };
      const doc = document as Document & { webkitExitFullscreen?: () => Promise<void>; webkitFullscreenElement?: Element };
      if (next) {
        setMobileSidebarOpen(false);
        setMobileSearchOpen(false);
        setSelection(null);
        try {
          if (docEl.requestFullscreen) docEl.requestFullscreen().catch(() => {});
          else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen().catch(() => {});
        } catch {
          /* ignore unsupported browsers */
        }
      } else {
        setAutoRotate360(false);
        try {
          if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
          else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) doc.webkitExitFullscreen().catch(() => {});
        } catch {
          /* ignore */
        }
      }
      return next;
    });
  }, []);

  const snapObjectToWall = (objId: string, wall: WallId) => {
    setProject((prev) => ({
      ...prev,
      objects: prev.objects.map((o) => {
        if (o.id !== objId) return o;
        const snap = computeWallSnapTransform(wall, o.depthM, prev);
        const clamped = clampToRoomWalls(snap.x, snap.z, snap.rot, o.widthM * 0.5, o.depthM * 0.5, prev.widthM, prev.depthM, 0.01);
        return { ...o, x: clamped.x, z: clamped.z, rot: snap.rot, attachedWall: wall };
      }),
    }));
    showToast(`${WALL_LABELS[wall]} yüzeyine sıfır yaslandı.`);
  };

  const duplicateObject = (objId: string) => {
    const src = project.objects.find((o) => o.id === objId);
    if (!src) return;
    const copy: ArchPlacedObject = {
      ...src,
      id: `copy-${Date.now()}`,
      x: Math.min(project.widthM * 0.4, src.x + 0.35),
      z: Math.min(project.depthM * 0.4, src.z + 0.35),
    };
    setProject((prev) => ({ ...prev, objects: [...prev.objects, copy] }));
    setSelection({ type: 'object', id: copy.id });
  };

  const handleSaveProjectJson = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mekanar-mimari-proje-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Proje kaydedildi (.json).');
  };

  const handleLoadProjectJson = (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as ArchRoomProject;
        if (!parsed || typeof parsed.widthM !== 'number' || !parsed.walls) throw new Error('Geçersiz dosya');
        setProject({ ...parsed, wallZones: parsed.wallZones || [], adjacentRooms: parsed.adjacentRooms || [] });
        setSelection(null);
        showToast('Proje yüklendi.');
      } catch {
        showToast('Proje dosyası okunamadı.');
      }
    };
    reader.readAsText(file);
  };

  const handleDownloadSnapshot = () => {
    const url = viewportRef.current?.captureSnapshot(true);
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = `mekanar-mimari-${cameraMode}-${Date.now()}.jpg`;
    a.click();
    showToast('Yüksek çözünürlüklü görüntü indirildi.');
  };

  const TABS: Array<{ id: StudioTab; label: string; title: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'room', label: 'Oda', title: 'Daire planı, oda ölçüleri, pencere/kapı ve 2. kat', icon: Building2 },
    { id: 'catalog', label: 'Malzeme', title: '10 marka parke, duvar boya/profil, süpürgelik, kapı ve tezgah', icon: Layers },
    { id: 'objects', label: 'Mobilya', title: '3B mobilyalar, mutfak/banyo modülleri ve CAD yükleme', icon: Sofa },
    { id: 'sun', label: 'Işık', title: 'Güneş saati, mevsim ve cephe yönü', icon: Sun },
    { id: 'pinterest', label: 'Foto 3B', title: 'Pinterest veya kamera fotoğrafından anında 3B oda oluştur', icon: Sparkles },
  ];

  const renderLeftSidebar = () => {
    if (activeTab === 'room') {
      const adjList = project.adjacentRooms || [];
      const structureSummaryParts: string[] = [];
      if (project.mezzanine?.enabled) structureSummaryParts.push('2. Kat Aktif');
      if (project.curtainCoves.length > 0) structureSummaryParts.push(`${project.curtainCoves.length} Perde Havuzu`);
      const structColBeamCount = project.columns.length + project.beams.length;
      if (structColBeamCount > 0) structureSummaryParts.push(`${structColBeamCount} Kolon/Kiriş`);
      const structureSubtitle =
        structureSummaryParts.length > 0 ? structureSummaryParts.join(' · ') : 'Asma Kat · Perde · Kolon';

      return (
        <div className="divide-y divide-stone-200 text-xs">
          {/* Top Always-Visible Quick Apartment Strip & Live Room Summary */}
          <div className="p-3 bg-[#faf9f6] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Daire Planı (Tek Tık)
              </span>
              <span className="text-[10px] font-mono font-semibold text-stone-700 whitespace-nowrap">
                {totalRoomCount} Oda · {Math.round(houseBounds.totalAreaM2)} m²
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {(
                [
                  { id: 'single' as ApartmentPresetId, lbl: 'Tek Oda' },
                  { id: '1+1' as ApartmentPresetId, lbl: '1+1' },
                  { id: '2+1' as ApartmentPresetId, lbl: '2+1' },
                  { id: '3+1' as ApartmentPresetId, lbl: '3+1' },
                ]
              ).map((pr) => {
                const active =
                  (pr.id === 'single' && adjList.length === 0) ||
                  (pr.id !== 'single' && project.projectName.startsWith(pr.id));
                return (
                  <button
                    key={pr.id}
                    type="button"
                    onClick={() => applyApartmentPreset(pr.id)}
                    className={`py-1.5 px-1 border text-[11px] font-semibold whitespace-nowrap transition ${
                      active
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-300 bg-white text-stone-800 hover:border-stone-950'
                    }`}
                  >
                    {pr.lbl}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Card 1: Odalar & Yanına Oda Ekle */}
          <div>
            <button
              type="button"
              onClick={() => toggleSection('houses')}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left transition ${
                openRoomSection === 'houses' ? 'bg-white' : 'bg-[#faf9f6] hover:bg-stone-100/80'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Home className="w-4 h-4 text-stone-700 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-stone-950 leading-tight truncate">Odalar &amp; Yanına Oda Ekle</p>
                  <p className="text-[10px] text-stone-500 truncate mt-0.5">
                    {totalRoomCount} Oda · {Math.round(houseBounds.totalAreaM2)} m² · Geçişli oda ekle
                  </p>
                </div>
              </div>
              {openRoomSection === 'houses' ? (
                <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
              )}
            </button>
            {openRoomSection === 'houses' && (
              <div className="px-3.5 pb-3.5 pt-1 space-y-3 bg-white">
                {/* Active Rooms List */}
                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase text-stone-500">
                    Evdeki Odalar (Seç · Renderla · Sil)
                  </span>
                  <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                    <div className="flex items-stretch gap-1">
                      <button
                        type="button"
                        onClick={() => selectActiveRoom('main', 'eye')}
                        className={`flex-1 min-w-0 px-2.5 py-1.5 border flex items-center justify-between text-[11px] transition ${
                          selection?.type === 'floor' || activeRoomId === 'main'
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 hover:border-stone-950 bg-[#faf9f6] text-stone-900'
                        }`}
                      >
                        <span className="font-semibold truncate">{mainRoomName}</span>
                        <span className="font-mono text-[10px] opacity-75 shrink-0 ml-2">
                          {project.widthM.toFixed(1)}×{project.depthM.toFixed(1)} m
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openRenderStudio({ roomId: 'main', angle: 'eye', autoStart: true })}
                        className="px-2 border border-stone-200 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-stone-700 shrink-0 transition"
                        title={`${mainRoomName} için V-Ray Render Al`}
                        aria-label={`${mainRoomName} için Render Al`}
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRoom('main')}
                        className="px-2 border border-stone-200 hover:border-red-700 hover:bg-red-700 hover:text-white bg-white text-stone-500 shrink-0 transition"
                        title={totalRoomCount > 1 ? `${mainRoomName} odasını sil` : `${mainRoomName} odasını boşalt / sıfırla`}
                        aria-label={`${mainRoomName} odasını sil`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {adjList.map((r) => {
                      const active = (selection?.type === 'adjacentRoom' && selection.id === r.id) || activeRoomId === r.id;
                      return (
                        <div key={r.id} className="flex items-stretch gap-1">
                          <button
                            type="button"
                            onClick={() => selectActiveRoom(r.id, 'eye')}
                            className={`flex-1 min-w-0 px-2.5 py-1.5 border flex items-center justify-between text-[11px] transition ${
                              active
                                ? 'border-stone-950 bg-stone-950 text-white'
                                : 'border-stone-200 bg-white hover:border-stone-950 text-stone-900'
                            }`}
                          >
                            <span className="truncate font-medium">{r.name}</span>
                            <span className="font-mono text-[10px] opacity-75 shrink-0 ml-2">
                              {r.widthM.toFixed(1)}×{r.depthM.toFixed(1)} m
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openRenderStudio({ roomId: r.id, angle: 'eye', autoStart: true })}
                            className="px-2 border border-stone-200 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-stone-700 shrink-0 transition"
                            title={`${r.name} için V-Ray Render Al`}
                            aria-label={`${r.name} için Render Al`}
                          >
                            <Camera className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(r.id)}
                            className="px-2 border border-stone-200 hover:border-red-700 hover:bg-red-700 hover:text-white bg-white text-stone-500 shrink-0 transition"
                            title={`${r.name} odasını sil`}
                            aria-label={`${r.name} odasını sil`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-1 gap-1 pt-1">
                    {totalRoomCount > 1 && (
                      <button
                        type="button"
                        onClick={() => openRenderStudio({ roomId: 'all', angle: 'eye', autoStartAllRooms: true })}
                        className="w-full py-1.5 px-2.5 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Tüm Odaları Aynı Anda Renderla ({totalRoomCount})</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleResetAllRooms}
                      className="w-full py-1.5 px-2.5 border border-red-200 hover:border-red-700 hover:bg-red-50 text-red-700 bg-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Tüm Odaları Sil &amp; Baştan Başla</span>
                    </button>
                  </div>
                </div>

                {/* Collapsible "+ Yanına Yeni Oda Ekle" Sims Form */}
                <button
                  type="button"
                  onClick={() => setShowAddRoomForm((v) => !v)}
                  className={`w-full py-2 px-2.5 border text-[11px] font-semibold flex items-center justify-between transition ${
                    showAddRoomForm
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-stone-950 bg-white text-stone-950 hover:bg-stone-950 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" />
                    <span>Yanına Yeni Oda Ekle</span>
                  </span>
                  {showAddRoomForm ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                </button>

                {showAddRoomForm && (
                  <div className="border border-stone-200 bg-[#faf9f6] p-2.5 space-y-2.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-stone-500 block">Bağlanacak Oda</span>
                        <select
                          value={newRoomParentId}
                          onChange={(e) => setNewRoomParentId(e.target.value)}
                          className="w-full px-1.5 py-1 border border-stone-300 bg-white text-[11px]"
                        >
                          <option value="main">{mainRoomName}</option>
                          {adjList.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-stone-500 block">Oda Tipi</span>
                        <select
                          value={newRoomKind}
                          onChange={(e) => {
                            const k = e.target.value as RoomKind;
                            setNewRoomKind(k);
                            setNewRoomW(ROOM_KIND_DEFAULTS[k].w);
                            setNewRoomD(ROOM_KIND_DEFAULTS[k].d);
                            setNewRoomPassage(ROOM_KIND_DEFAULTS[k].passageStyle);
                          }}
                          className="w-full px-1.5 py-1 border border-stone-300 bg-white text-[11px]"
                        >
                          {(Object.keys(ROOM_KIND_LABELS) as RoomKind[]).map((rk) => (
                            <option key={rk} value={rk}>
                              {ROOM_KIND_LABELS[rk]}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500 block">
                        Hangi Duvara Eklensin? (Oda Planından Seç)
                      </span>
                      <WallCompassPicker
                        value={newRoomSide}
                        onChange={(wId) => {
                          setNewRoomSide(wId);
                        }}
                        project={project}
                        parentRoomId={newRoomParentId}
                        centerLabel={
                          newRoomParentId === 'main'
                            ? mainRoomName
                            : (project.adjacentRooms || []).find((r) => r.id === newRoomParentId)?.name || 'Oda'
                        }
                        compact
                      />
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] text-stone-500 block">Geçiş Şekli</span>
                      <div className="grid grid-cols-3 gap-1">
                        {(['door', 'open_arch', 'open_wide'] as PassageStyle[]).map((ps) => (
                          <button
                            key={ps}
                            type="button"
                            onClick={() => setNewRoomPassage(ps)}
                            className={`py-1 border text-[10px] font-semibold truncate ${
                              newRoomPassage === ps ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'
                            }`}
                          >
                            {PASSAGE_STYLE_LABELS[ps].split(' ')[0]}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="text-[10px] text-stone-600">
                        En (m)
                        <NumericInput
                          min={1.4}
                          max={8}
                          step={0.2}
                          decimals={1}
                          value={newRoomW}
                          onChange={setNewRoomW}
                          className="w-full px-2 py-1 border border-stone-300 bg-white font-mono text-xs"
                        />
                      </label>
                      <label className="text-[10px] text-stone-600">
                        Derinlik (m)
                        <NumericInput
                          min={1.4}
                          max={8}
                          step={0.2}
                          decimals={1}
                          value={newRoomD}
                          onChange={setNewRoomD}
                          className="w-full px-2 py-1 border border-stone-300 bg-white font-mono text-xs"
                        />
                      </label>
                    </div>

                    <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newRoomFurnish}
                        onChange={(e) => setNewRoomFurnish(e.target.checked)}
                        className="accent-stone-950"
                      />
                      <span>Eşyalarıyla birlikte hazır kur (WC / Tezgah / Yatak)</span>
                    </label>

                    <button
                      type="button"
                      onClick={() =>
                        handleAttachAdjacentRoom({
                          parentRoomId: newRoomParentId,
                          side: newRoomSide,
                          roomKind: newRoomKind,
                          widthM: newRoomW,
                          depthM: newRoomD,
                          passageStyle: newRoomPassage,
                          autoFurnish: newRoomFurnish,
                        })
                      }
                      className="w-full py-2 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Odayı Ekle &amp; Geçiş Aç</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Card 2: Ölçü, Tavan & Duvarlar */}
          <div>
            <button
              type="button"
              onClick={() => toggleSection('dims')}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left transition ${
                openRoomSection === 'dims' ? 'bg-white' : 'bg-[#faf9f6] hover:bg-stone-100/80'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Ruler className="w-4 h-4 text-stone-700 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-stone-950 leading-tight truncate">Ölçü, Tavan &amp; Duvarlar</p>
                  <p className="text-[10px] text-stone-500 truncate mt-0.5">
                    {project.widthM.toFixed(1)} × {project.depthM.toFixed(1)} m · Tavan {project.ceilingM.toFixed(2)} m
                  </p>
                </div>
              </div>
              {openRoomSection === 'dims' ? (
                <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
              )}
            </button>
            {openRoomSection === 'dims' && (
              <div className="px-3.5 pb-3.5 pt-1 space-y-3 bg-white">
                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-stone-500 block">En (m)</span>
                    <NumericInput
                      ariaLabel="En (m)"
                      min={2.2}
                      max={15}
                      step={0.1}
                      decimals={2}
                      value={project.widthM}
                      onChange={(v) => updateRoomDim({ widthM: v })}
                      className="w-full px-2 py-1.5 border border-stone-300 bg-[#faf9f6] font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-stone-500 block">Derinlik (m)</span>
                    <NumericInput
                      ariaLabel="Derinlik (m)"
                      min={2.2}
                      max={15}
                      step={0.1}
                      decimals={2}
                      value={project.depthM}
                      onChange={(v) => updateRoomDim({ depthM: v })}
                      className="w-full px-2 py-1.5 border border-stone-300 bg-[#faf9f6] font-mono text-xs"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-stone-500 block">Tavan (m)</span>
                    <NumericInput
                      ariaLabel="Tavan (m)"
                      min={2.1}
                      max={6.0}
                      step={0.05}
                      decimals={2}
                      value={project.ceilingM}
                      onChange={(v) => updateRoomDim({ ceilingM: v })}
                      className="w-full px-2 py-1.5 border border-stone-300 bg-[#faf9f6] font-mono text-xs"
                    />
                  </label>
                </div>
                <p className="text-[10px] text-stone-400">
                  Ölçüyü yazıp <strong>Enter</strong>&apos;a bas (örn. <code className="font-mono">7,5</code>).
                </p>

                <div className="grid grid-cols-2 gap-y-1.5 gap-x-2 text-[11px] pt-1 border-t border-stone-100">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={project.showCeiling}
                      onChange={(e) => setProject((p) => ({ ...p, showCeiling: e.target.checked }))}
                      className="accent-stone-950"
                    />
                    <span>Tavan</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={project.showBaseboard}
                      onChange={(e) => setProject((p) => ({ ...p, showBaseboard: e.target.checked }))}
                      className="accent-stone-950"
                    />
                    <span>Süpürgelik</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={project.showCornerTrim !== false}
                      onChange={(e) => setProject((p) => ({ ...p, showCornerTrim: e.target.checked }))}
                      className="accent-stone-950"
                    />
                    <span>Köşelik</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={project.recessedSpots}
                      onChange={(e) => setProject((p) => ({ ...p, recessedSpots: e.target.checked }))}
                      className="accent-stone-950"
                    />
                    <span>Spot Işık</span>
                  </label>
                </div>

                <div className="pt-2 border-t border-stone-200 space-y-1.5">
                  <p className="text-[10px] text-stone-500">Duvar veya Zemin Seç (veya 3B&apos;de tıkla):</p>
                  <div className="grid grid-cols-2 gap-1">
                    {WALL_IDS.map((wId) => (
                      <button
                        key={wId}
                        type="button"
                        onClick={() => {
                          setActiveWall(wId);
                          setSelection({ type: 'wall', wall: wId });
                        }}
                        className={`px-2 py-1.5 border flex items-center justify-between text-[11px] transition ${
                          selection?.type === 'wall' && selection.wall === wId
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 hover:border-stone-950 bg-white text-stone-800'
                        }`}
                      >
                        <span className="truncate">{WALL_LABELS[wId]}</span>
                        <span className="w-3 h-3 border border-black/20 shrink-0" style={{ backgroundColor: project.walls[wId].colorHex }} />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelection({ type: 'floor' })}
                    className={`w-full py-1.5 border text-[11px] font-medium transition ${
                      selection?.type === 'floor'
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 hover:border-stone-950 bg-[#faf9f6] text-stone-800'
                    }`}
                  >
                    Zemin Parkesi &amp; Rengini Düzenle
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Card 3: Pencere & Kapılar */}
          <div>
            <button
              type="button"
              onClick={() => toggleSection('openings')}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left transition ${
                openRoomSection === 'openings' ? 'bg-white' : 'bg-[#faf9f6] hover:bg-stone-100/80'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <DoorOpen className="w-4 h-4 text-stone-700 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-stone-950 leading-tight truncate">Pencere &amp; Kapılar</p>
                  <p className="text-[10px] text-stone-500 truncate mt-0.5">
                    {project.windows.length} Pencere · {project.doors.length} Kapı
                  </p>
                </div>
              </div>
              {openRoomSection === 'openings' ? (
                <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
              )}
            </button>
            {openRoomSection === 'openings' && (
              <div className="px-3.5 pb-3.5 pt-1 space-y-3 bg-white">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                      Eklenecek Duvar (Plan Üzerinden Seç)
                    </span>
                    <span className="text-[10px] font-semibold text-stone-900">
                      {WALL_LABELS[activeWall]}
                    </span>
                  </div>
                  <WallCompassPicker
                    value={activeWall}
                    onChange={(wId) => {
                      setActiveWall(wId);
                    }}
                    project={project}
                    centerLabel={mainRoomName}
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase text-stone-500">Pencere Ekle</span>
                  <div className="grid grid-cols-3 gap-1">
                    {(Object.keys(WINDOW_KIND_LABELS) as WindowKind[]).map((wk) => (
                      <button
                        key={wk}
                        type="button"
                        onClick={() => addWindowOnWall(activeWall, wk)}
                        className="px-1.5 py-1.5 border border-stone-200 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[10px] font-semibold truncate transition"
                      >
                        + {WINDOW_KIND_LABELS[wk].split(' ')[0]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10px] font-mono uppercase text-stone-500">Kapı Ekle</span>
                  <div className="grid grid-cols-2 gap-1">
                    {(Object.keys(DOOR_KIND_LABELS) as DoorKind[]).map((dk) => (
                      <button
                        key={dk}
                        type="button"
                        onClick={() => addDoorOnWall(activeWall, dk)}
                        className="px-2 py-1.5 border border-stone-200 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[10px] font-semibold truncate transition"
                      >
                        + {DOOR_KIND_LABELS[dk].replace(' Salon Kapısı', '')}
                      </button>
                    ))}
                  </div>
                </div>

                {(project.windows.length > 0 || project.doors.length > 0) && (
                  <div className="border-t border-stone-200 pt-2.5 space-y-1">
                    <span className="text-[10px] font-mono uppercase text-stone-500">Mevcut Pencere &amp; Kapılar</span>
                    {project.windows.map((w) => (
                      <button
                        key={w.id}
                        type="button"
                        onClick={() => {
                          setSelection({ type: 'window', id: w.id });
                        }}
                        className={`w-full px-2 py-1.5 border text-left flex items-center justify-between text-[11px] ${
                          selection?.type === 'window' && selection.id === w.id
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 bg-white hover:border-stone-500'
                        }`}
                      >
                        <span className="truncate">{WINDOW_KIND_LABELS[w.kind]}</span>
                        <span className="text-[10px] font-mono opacity-75 shrink-0 ml-2">
                          {WALL_LABELS[w.wall]}
                        </span>
                      </button>
                    ))}
                    {project.doors.map((d) => (
                      <button
                        key={d.id}
                        type="button"
                        onClick={() => {
                          setSelection({ type: 'door', id: d.id });
                        }}
                        className={`w-full px-2 py-1.5 border text-left flex items-center justify-between text-[11px] ${
                          selection?.type === 'door' && selection.id === d.id
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 bg-white hover:border-stone-500'
                        }`}
                      >
                        <span className="truncate">
                          {DOOR_KIND_LABELS[d.kind]} ({d.swing === 'inward' ? 'İçeri' : 'Dışarı'})
                        </span>
                        <span className="text-[10px] font-mono opacity-75 shrink-0 ml-2">
                          {WALL_LABELS[d.wall]}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Card 4: 2. Kat & Mimari Detaylar (3 Focused Sub-Tabs!) */}
          <div>
            <button
              type="button"
              onClick={() => toggleSection('structure')}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left transition ${
                openRoomSection === 'structure' ? 'bg-white' : 'bg-[#faf9f6] hover:bg-stone-100/80'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Layers className="w-4 h-4 text-stone-700 shrink-0" />
                <div className="min-w-0">
                  <p className="font-semibold text-stone-950 leading-tight truncate">2. Kat &amp; Mimari Detaylar</p>
                  <p className="text-[10px] text-stone-500 truncate mt-0.5">{structureSubtitle}</p>
                </div>
              </div>
              {openRoomSection === 'structure' ? (
                <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
              )}
            </button>
            {openRoomSection === 'structure' && (
              <div className="px-3.5 pb-3.5 pt-1 space-y-3 bg-white">
                {/* 3-way sub-tab switcher keeps Asma Kat, Perde Havuzu, and Kolon/Kiriş separated & clean */}
                <div className="grid grid-cols-3 gap-1 bg-[#faf9f6] p-1 border border-stone-200">
                  {(
                    [
                      { id: 'loft' as StructureSubTab, lbl: '2. Kat (Loft)' },
                      { id: 'cove' as StructureSubTab, lbl: 'Perde Havuzu' },
                      { id: 'col' as StructureSubTab, lbl: 'Kolon & Kiriş' },
                    ]
                  ).map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setStructureSubTab(st.id)}
                      className={`py-1.5 px-1 text-[10px] font-semibold truncate transition ${
                        structureSubTab === st.id
                          ? 'bg-stone-950 text-white'
                          : 'text-stone-700 hover:text-stone-950'
                      }`}
                    >
                      {st.lbl}
                    </button>
                  ))}
                </div>

                {structureSubTab === 'loft' && (
                  <div className="border border-stone-200 bg-[#faf9f6] p-2.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-stone-900">
                        Asma Kat (Mezzanine)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setProject((prev) => {
                            const enabling = !prev.mezzanine?.enabled;
                            const nextCeil = enabling ? Math.max(4.0, prev.ceilingM) : prev.ceilingM;
                            return {
                              ...prev,
                              ceilingM: nextCeil,
                              mezzanine: enabling
                                ? {
                                    enabled: true,
                                    anchorWall: prev.mezzanine?.anchorWall || 'north',
                                    heightM: prev.mezzanine?.heightM || 2.05,
                                    depthM: prev.mezzanine?.depthM || Math.round(prev.depthM * 52) / 100,
                                    widthRatio: prev.mezzanine?.widthRatio || 0.78,
                                    stairGapSide: prev.mezzanine?.stairGapSide || 'west',
                                    thicknessM: 0.16,
                                    deckColorHex: prev.mezzanine?.deckColorHex || prev.floorTintHex || '#c9b092',
                                    railingStyle: prev.mezzanine?.railingStyle || 'none',
                                    underLed: prev.mezzanine?.underLed ?? true,
                                  }
                                : { ...(prev.mezzanine as any), enabled: false },
                            };
                          });
                        }}
                        className={`px-2.5 py-1 border text-[10px] font-semibold transition ${
                          project.mezzanine?.enabled
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-400 bg-white text-stone-800 hover:border-stone-950'
                        }`}
                      >
                        {project.mezzanine?.enabled ? '✓ 2. Kat Aktif' : '+ 2. Kat Ekle'}
                      </button>
                    </div>

                    {!project.mezzanine?.enabled && (
                      <p className="text-[11px] text-stone-500 leading-snug">
                        Yüksek tavanlı loft odalar için tek tıkla 2. kat ekler; kat yüksekliği ve korkuluk tipini özelleştirebilirsin.
                      </p>
                    )}

                    {project.mezzanine?.enabled && (
                      <div className="space-y-2.5 pt-2 border-t border-stone-200">
                        <div className="grid grid-cols-2 gap-2 text-[10px] text-stone-600">
                          <label>
                            Kat Yüksekliği <strong className="font-mono text-stone-900">{Math.round(project.mezzanine.heightM * 100)} cm</strong>
                            <input
                              type="range"
                              min={170}
                              max={Math.max(220, Math.round((project.ceilingM - 1.25) * 100))}
                              step={5}
                              value={Math.round(project.mezzanine.heightM * 100)}
                              onChange={(e) =>
                                setProject((p) =>
                                  p.mezzanine
                                    ? { ...p, mezzanine: { ...p.mezzanine, heightM: Number(e.target.value) / 100 } }
                                    : p
                                )
                              }
                              className="w-full accent-stone-950 mt-1"
                            />
                          </label>
                          <label>
                            Derinlik <strong className="font-mono text-stone-900">{Math.round(project.mezzanine.depthM * 100)} cm</strong>
                            <input
                              type="range"
                              min={130}
                              max={Math.round(project.depthM * 70)}
                              step={10}
                              value={Math.round(project.mezzanine.depthM * 100)}
                              onChange={(e) =>
                                setProject((p) =>
                                  p.mezzanine
                                    ? { ...p, mezzanine: { ...p.mezzanine, depthM: Number(e.target.value) / 100 } }
                                    : p
                                )
                              }
                              className="w-full accent-stone-950 mt-1"
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-3 gap-1">
                          {(['west', 'none', 'east'] as const).map((side) => (
                            <button
                              key={side}
                              type="button"
                              onClick={() =>
                                setProject((p) =>
                                  p.mezzanine
                                    ? {
                                        ...p,
                                        mezzanine: {
                                          ...p.mezzanine,
                                          stairGapSide: side,
                                          widthRatio: side === 'none' ? 1.0 : 0.78,
                                        },
                                      }
                                    : p
                                )
                              }
                              className={`py-1 border text-[10px] font-semibold ${
                                project.mezzanine?.stairGapSide === side
                                  ? 'border-stone-950 bg-stone-950 text-white'
                                  : 'border-stone-200 bg-white'
                              }`}
                            >
                              {side === 'west' ? 'Sol Merdiven' : side === 'east' ? 'Sağ Merdiven' : 'Tam Genişlik'}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-3 gap-1">
                          {(['none', 'glass', 'metal'] as const).map((rs) => (
                            <button
                              key={rs}
                              type="button"
                              onClick={() =>
                                setProject((p) =>
                                  p.mezzanine ? { ...p, mezzanine: { ...p.mezzanine, railingStyle: rs } } : p
                                )
                              }
                              className={`py-1 border text-[10px] font-semibold ${
                                project.mezzanine?.railingStyle === rs
                                  ? 'border-stone-950 bg-stone-950 text-white'
                                  : 'border-stone-200 bg-white'
                              }`}
                            >
                              {rs === 'none' ? 'Korkuluksuz' : rs === 'glass' ? 'Cam Korkuluk' : 'Metal Korkuluk'}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {structureSubTab === 'cove' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono uppercase text-stone-500">Perde Havuzu &amp; Gizli LED</span>
                      <button
                        type="button"
                        onClick={() => {
                          setProject((prev) => {
                            const existing = new Set(prev.curtainCoves.map((c) => c.wall));
                            const adds: ArchCurtainCove[] = WALL_IDS.filter((w) => !existing.has(w)).map((w) => ({
                              id: `cove-${w}-${Date.now()}`,
                              wall: w,
                              depthCm: 22,
                              dropCm: 18,
                              ledEnabled: true,
                              ledColorHex: '#ffddb0',
                              ledIntensity: 1.2,
                              colorHex: prev.ceilingColorHex,
                            }));
                            return { ...prev, curtainCoves: [...prev.curtainCoves, ...adds] };
                          });
                          showToast('4 duvara LED’li perde havuzu eklendi.');
                        }}
                        className="text-[10px] font-semibold underline text-stone-700 hover:text-stone-950"
                      >
                        4 Duvara Ekle
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-1">
                      {WALL_IDS.map((wId) => {
                        const active = project.curtainCoves.some((c) => c.wall === wId);
                        return (
                          <button
                            key={wId}
                            type="button"
                            onClick={() => toggleCurtainCove(wId)}
                            className={`px-2 py-1.5 border text-[10px] font-semibold transition ${
                              active ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white text-stone-700 hover:border-stone-950'
                            }`}
                          >
                            {active ? '✓ ' : '+ '}
                            {WALL_LABELS[wId]}
                          </button>
                        );
                      })}
                    </div>
                    {project.curtainCoves.map((cove) => (
                      <div key={cove.id} className="border border-stone-200 bg-[#faf9f6] p-2 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold">{WALL_LABELS[cove.wall]}</span>
                          <label className="flex items-center gap-1 text-[10px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cove.ledEnabled}
                              onChange={(e) =>
                                setProject((p) => ({
                                  ...p,
                                  curtainCoves: p.curtainCoves.map((c) =>
                                    c.id === cove.id ? { ...c, ledEnabled: e.target.checked } : c
                                  ),
                                }))
                              }
                              className="accent-amber-600"
                            />
                            <span>LED</span>
                          </label>
                        </div>
                        <div className="grid grid-cols-2 gap-2 text-[10px] text-stone-600">
                          <label>
                            Derinlik {cove.depthCm}cm
                            <input
                              type="range"
                              min={12}
                              max={35}
                              value={cove.depthCm}
                              onChange={(e) =>
                                setProject((p) => ({
                                  ...p,
                                  curtainCoves: p.curtainCoves.map((c) =>
                                    c.id === cove.id ? { ...c, depthCm: Number(e.target.value) } : c
                                  ),
                                }))
                              }
                              className="w-full accent-stone-950"
                            />
                          </label>
                          <label>
                            Sarkma {cove.dropCm}cm
                            <input
                              type="range"
                              min={10}
                              max={30}
                              value={cove.dropCm}
                              onChange={(e) =>
                                setProject((p) => ({
                                  ...p,
                                  curtainCoves: p.curtainCoves.map((c) =>
                                    c.id === cove.id ? { ...c, dropCm: Number(e.target.value) } : c
                                  ),
                                }))
                              }
                              className="w-full accent-stone-950"
                            />
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {structureSubTab === 'col' && (
                  <div className="space-y-2">
                    <p className="text-[11px] text-stone-500 leading-snug">
                      Odadaki taşıyıcı kolon veya tavan kirişlerini ekleyip 3B sahneden konumlandırabilirsin.
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => addColumn('rect')}
                        className="px-2 py-2 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[11px] font-semibold transition"
                      >
                        + Kare Kolon
                      </button>
                      <button
                        type="button"
                        onClick={() => addColumn('round')}
                        className="px-2 py-2 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[11px] font-semibold transition"
                      >
                        + Yuvarlak Kolon
                      </button>
                      <button
                        type="button"
                        onClick={() => addBeam('x')}
                        className="px-2 py-2 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[11px] font-semibold transition"
                      >
                        + Yatay Kiriş
                      </button>
                      <button
                        type="button"
                        onClick={() => addBeam('z')}
                        className="px-2 py-2 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[11px] font-semibold transition"
                      >
                        + Dikey Kiriş
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      );
    }

    if (activeTab === 'catalog') {
      return (
        <div className="divide-y divide-stone-200">
          {/* 1-Click Whole-Room Style & Material Palette Transformer */}
          <div className="bg-[#faf9f6]">
            <button
              type="button"
              onClick={() => setStylePanelOpen((v) => !v)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-stone-100/80 transition"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Palette className="w-4 h-4 text-stone-800 shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-stone-950 truncate">Tek Tıkla Oda Stili &amp; Palet</p>
                  <p className="text-[10px] text-stone-500 truncate">Hedef: {activeRoomName}</p>
                </div>
              </div>
              {stylePanelOpen ? (
                <ChevronDown className="w-4 h-4 text-stone-500 shrink-0" />
              ) : (
                <ChevronRight className="w-4 h-4 text-stone-500 shrink-0" />
              )}
            </button>

            {stylePanelOpen && (
              <div className="px-3 pb-3 pt-1 space-y-3 bg-white border-t border-stone-200 text-xs">
                <div className="grid grid-cols-2 gap-1.5">
                  {ROOM_STYLE_PRESETS.map((st) => (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => {
                        setProject((prev) => applyStylePresetToRoom(prev, activeRoomId, st));
                        showToast(`${activeRoomName} · "${st.name}" stili uygulandı (Ctrl+Z ile geri al).`);
                      }}
                      className="p-2 border border-stone-200 hover:border-stone-950 bg-[#faf9f6] hover:bg-white text-left space-y-1.5 transition"
                    >
                      <div className="flex items-center gap-1">
                        {st.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-4 h-3 border border-black/15 shrink-0"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <p className="text-[11px] font-bold text-stone-950 leading-tight truncate">{st.name}</p>
                      <p className="text-[9px] text-stone-500 truncate">{st.subtitle}</p>
                    </button>
                  ))}
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500 block">
                    Tüm Dolap Kapaklarını Değiştir ({activeRoomName})
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {CABINET_FINISH_SWATCHES.map((sw) => (
                      <button
                        key={sw.id}
                        type="button"
                        onClick={() => {
                          let changed = 0;
                          setProject((prev) => {
                            const res = applyCabinetFinishToRoom(prev, activeRoomId, sw.hex, sw.accent, sw.brand);
                            changed = res.changedCount;
                            return res.project;
                          });
                          showToast(
                            changed > 0
                              ? `${activeRoomName}: ${changed} dolap kapağı "${sw.label}" yapıldı.`
                              : `${activeRoomName} içinde dolap modülü bulunamadı.`
                          );
                        }}
                        className="px-1.5 py-1 border border-stone-200 hover:border-stone-950 bg-white flex items-center gap-1.5 text-left transition"
                      >
                        <span className="w-3 h-3 border border-black/20 shrink-0" style={{ backgroundColor: sw.hex }} />
                        <span className="text-[10px] font-medium truncate">{sw.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500 block">
                    Tüm Ahşap Tonlarını Değiştir ({activeRoomName})
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {WOOD_TONE_SWATCHES.map((wd) => (
                      <button
                        key={wd.id}
                        type="button"
                        onClick={() => {
                          let changed = 0;
                          setProject((prev) => {
                            const res = applyWoodToneToRoom(prev, activeRoomId, wd.hex, wd.brand);
                            changed = res.changedCount;
                            return res.project;
                          });
                          showToast(
                            changed > 0
                              ? `${activeRoomName}: ${changed} ahşap mobilya "${wd.label}" yapıldı.`
                              : `${activeRoomName} içinde ahşap mobilya bulunamadı.`
                          );
                        }}
                        className="px-2 py-1 border border-stone-200 hover:border-stone-950 bg-white flex items-center gap-1.5 transition"
                      >
                        <span className="w-3 h-3 border border-black/20 shrink-0" style={{ backgroundColor: wd.hex }} />
                        <span className="text-[10px] font-medium whitespace-nowrap">{wd.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          <BrandCatalogPanel
            project={project}
            activeWall={activeWall}
            selection={selection}
            onSelectWall={(wId) => {
              setActiveWall(wId);
            }}
            onApplyParquet={applyParquetItem}
            onApplyWallPanel={applyWallPanelItem}
            onApplySkirtingTrim={applySkirtingItem}
            onUpdateSkirtingHeight={(cm) => {
              setProject((p) => ({ ...p, showBaseboard: true, baseboardHeightCm: cm }));
              showToast(`Süpürgelik yüksekliği: ${cm} cm`);
            }}
            onToggleCornerTrim={(enabled) => {
              setProject((p) => ({ ...p, showCornerTrim: enabled }));
            }}
            onApplyDoorPanel={applyDoorPanelItem}
            onApplyCountertop={applyCountertopItem}
            onApplyFurniturePanel={applyFurniturePanelItem}
          />
        </div>
      );
    }

    if (activeTab === 'objects') {
      const filteredModules =
        moduleCategoryFilter === 'all'
          ? PARAMETRIC_CARDS
          : PARAMETRIC_CARDS.filter((m) => m.group === moduleCategoryFilter);

      return (
        <div className="p-3.5 space-y-3 text-xs">
          {/* Compact Top CAD Upload Bar */}
          <label className="w-full py-2 px-3 border border-stone-950 hover:bg-stone-950 hover:text-white text-stone-950 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition">
            {uploadingCad ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>CAD Model Yükle (.GLB / .FBX / .OBJ / .STL)</span>
            <input
              type="file"
              accept=".fbx,.glb,.gltf,.obj,.stl"
              className="hidden"
              onChange={(e) => {
                handleCadUpload(e.target.files?.[0] || null);
                e.currentTarget.value = '';
              }}
            />
          </label>

          {/* Clean 3-Way Sub-Tab Bar (Eliminates long mixed scrolling!) */}
          <div className="grid grid-cols-3 gap-1 bg-[#faf9f6] p-1 border border-stone-200">
            {(
              [
                { id: 'catalog' as ObjectsSubTab, lbl: `3B Katalog (${catalog.length})` },
                { id: 'modules' as ObjectsSubTab, lbl: `Modüller (${PARAMETRIC_CARDS.length})` },
                { id: 'placed' as ObjectsSubTab, lbl: `Odadakiler (${project.objects.length})` },
              ]
            ).map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setObjectsSubTab(st.id)}
                className={`py-1.5 px-1 text-[10px] font-semibold truncate transition ${
                  objectsSubTab === st.id
                    ? 'bg-stone-950 text-white'
                    : 'text-stone-700 hover:text-stone-950'
                }`}
              >
                {st.lbl}
              </button>
            ))}
          </div>

          {/* Sub-Tab 1: 3D GLB Furniture Catalog */}
          {objectsSubTab === 'catalog' && (
            <div className="grid grid-cols-2 gap-1.5">
              {catalog.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => addCatalogProduct(p)}
                  className="text-left border border-stone-200 hover:border-stone-950 bg-white overflow-hidden transition"
                >
                  <div className="h-16 bg-[#f5f4f0] flex items-center justify-center p-1 border-b border-stone-200">
                    {p.thumbUrl ? (
                      <img src={p.thumbUrl} alt={p.name} className="w-full h-full object-contain" />
                    ) : (
                      <span className="text-[9px] font-mono text-stone-500">3B</span>
                    )}
                  </div>
                  <div className="p-1.5">
                    <p className="text-[10px] font-semibold text-stone-950 truncate">{p.name}</p>
                    <p className="text-[9px] font-mono text-stone-500 truncate">{p.dimensionsCm}</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Sub-Tab 2: Parametric Architectural & Kitchen/Bath Modules */}
          {objectsSubTab === 'modules' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'all' as ModuleCategoryFilter, lbl: 'Tümü' },
                    { id: 'living' as ModuleCategoryFilter, lbl: 'Salon' },
                    { id: 'kitchen_bath' as ModuleCategoryFilter, lbl: 'Mutfak/WC' },
                    { id: 'decor' as ModuleCategoryFilter, lbl: 'Dekor' },
                  ]
                ).map((mf) => (
                  <button
                    key={mf.id}
                    type="button"
                    onClick={() => setModuleCategoryFilter(mf.id)}
                    className={`py-1 border text-[10px] font-semibold truncate transition ${
                      moduleCategoryFilter === mf.id
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 bg-white text-stone-700 hover:border-stone-500'
                    }`}
                  >
                    {mf.lbl}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {filteredModules.map((m) => (
                  <button
                    key={m.kind}
                    type="button"
                    onClick={() =>
                      spawnParametricObject({
                        kind: m.kind,
                        name: m.name,
                        category: 'Mimari Modül',
                        wM: m.w,
                        dM: m.d,
                        hM: m.h,
                        yM: m.y,
                        mount: m.mount,
                        c1: m.c1,
                        c2: m.c2,
                      })
                    }
                    className="text-left px-2.5 py-2 border border-stone-200 hover:border-stone-950 bg-white transition"
                  >
                    <p className="text-[11px] font-semibold text-stone-950 truncate">{m.name}</p>
                    <p className="text-[9px] font-mono text-stone-500 truncate">{m.sub}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Sub-Tab 3: Active Placed Objects in Scene */}
          {objectsSubTab === 'placed' && (
            <div className="space-y-1.5">
              {project.objects.length === 0 ? (
                <p className="text-[11px] text-stone-500 py-6 text-center border border-dashed border-stone-300 bg-[#faf9f6]">
                  Odada henüz eşya yok — 3B Katalog veya Modüllerden ekleyebilirsin.
                </p>
              ) : (
                project.objects.map((o) => {
                  const isSel = selection?.type === 'object' && selection.id === o.id;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => setSelection({ type: 'object', id: o.id })}
                      className={`w-full px-2.5 py-2 border flex items-center justify-between gap-2 text-left transition ${
                        isSel
                          ? 'border-stone-950 bg-stone-950 text-white'
                          : 'border-stone-200 bg-white text-stone-900 hover:border-stone-950'
                      }`}
                    >
                      <span className="font-semibold text-[11px] truncate">{o.name}</span>
                      <span className="font-mono text-[10px] opacity-75 shrink-0">{o.dimensionsCm}</span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      );
    }

    if (activeTab === 'sun') {
      const northWallDir = bearingToCompassLabel(project.sun.northAngleDeg);
      return (
        <div className="p-3.5 space-y-4 text-xs">
          <div className="border border-stone-200 bg-[#faf9f6] p-3 flex flex-col items-center gap-1.5">
            <svg viewBox="0 0 160 160" className="w-32 h-32">
              <circle cx="80" cy="80" r="64" fill="#ffffff" stroke="#d6d3d1" strokeWidth="1.5" />
              <rect x="65" y="67" width="30" height="26" fill="#faf9f6" stroke="#1c1917" strokeWidth="1.5" />
              <text x="80" y="62" textAnchor="middle" fontSize="8" fontFamily="monospace" fill="#1c1917" fontWeight="700">
                Üst (A)
              </text>
              <g transform={`rotate(${-project.sun.northAngleDeg} 80 80)`}>
                <polygon points="80,16 74,30 86,30" fill="#dc2626" />
                <text x="80" y="13" textAnchor="middle" fontSize="9" fontWeight="800" fill="#dc2626">
                  K
                </text>
                <text x="146" y="83" textAnchor="middle" fontSize="8" fill="#78716c">
                  D
                </text>
                <text x="80" y="154" textAnchor="middle" fontSize="8" fill="#78716c">
                  G
                </text>
                <text x="14" y="83" textAnchor="middle" fontSize="8" fill="#78716c">
                  B
                </text>
              </g>
              {!solar.isNight && (
                <g transform={`rotate(${solar.azimuthDeg - project.sun.northAngleDeg} 80 80)`}>
                  <line x1="80" y1="80" x2="80" y2="28" stroke="#f59e0b" strokeWidth="1.5" strokeDasharray="2 2" />
                  <circle cx="80" cy="26" r="5.5" fill="#f59e0b" stroke="#ffffff" strokeWidth="1.5" />
                </g>
              )}
            </svg>
            <p className="text-[11px] text-stone-700">
              Üst Cephe: <strong className="text-stone-950">{northWallDir}</strong>
            </p>
          </div>

          <label className="block text-[10px] text-stone-600">
            Pusula Yönü: <strong className="font-mono">{Math.round(project.sun.northAngleDeg)}°</strong>
            <input
              type="range"
              min={0}
              max={355}
              step={5}
              value={project.sun.northAngleDeg}
              onChange={(e) => setProject((p) => ({ ...p, sun: { ...p.sun, northAngleDeg: Number(e.target.value) } }))}
              className="w-full accent-stone-950"
            />
          </label>

          <div className="grid grid-cols-4 gap-1">
            {[
              { l: 'Kuzey', deg: 0 },
              { l: 'Doğu', deg: 90 },
              { l: 'Güney', deg: 180 },
              { l: 'Batı', deg: 270 },
            ].map((dir) => (
              <button
                key={dir.l}
                type="button"
                onClick={() => setProject((p) => ({ ...p, sun: { ...p.sun, northAngleDeg: dir.deg } }))}
                className={`py-1.5 border text-[10px] font-semibold ${
                  Math.abs(project.sun.northAngleDeg - dir.deg) < 12 ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'
                }`}
              >
                {dir.l}
              </button>
            ))}
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase text-stone-500">Güneş Saati</span>
              <span className="font-mono font-bold text-stone-950">{solar.formattedTime} ({solar.elevationDeg.toFixed(0)}°)</span>
            </div>
            <input
              type="range"
              min={6}
              max={20.5}
              step={0.1}
              value={project.sun.hour}
              onChange={(e) => setProject((p) => ({ ...p, sun: { ...p.sun, hour: Number(e.target.value) } }))}
              className="w-full accent-amber-600"
            />
            <div className="grid grid-cols-4 gap-1">
              {[
                { l: '09:00', h: 9 },
                { l: '12:30', h: 12.5 },
                { l: '16:00', h: 16 },
                { l: '20:00', h: 20 },
              ].map((t) => (
                <button
                  key={t.l}
                  type="button"
                  onClick={() => setProject((p) => ({ ...p, sun: { ...p.sun, hour: t.h } }))}
                  className="py-1 border border-stone-200 hover:border-stone-950 bg-white text-[10px] font-mono font-semibold"
                >
                  {t.l}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setSunPlaying((v) => !v)}
              className={`w-full py-2 font-semibold flex items-center justify-center gap-1.5 ${
                sunPlaying ? 'bg-amber-600 text-white' : 'bg-stone-950 text-white hover:bg-stone-800'
              }`}
            >
              {sunPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{sunPlaying ? 'Durdur' : 'Gün Boyu Güneşi Oynat'}</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'summer', label: 'Yaz' },
                { id: 'equinox', label: 'Bahar' },
                { id: 'winter', label: 'Kış' },
              ] as Array<{ id: SolarSeason; label: string }>
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setProject((p) => ({ ...p, sun: { ...p.sun, season: s.id } }))}
                className={`py-1.5 border text-[10px] font-semibold ${
                  project.sun.season === s.id ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between pt-1 text-[11px]">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showSunOrb} onChange={(e) => setShowSunOrb(e.target.checked)} className="accent-stone-950" />
              <span>Güneş Işını</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} className="accent-stone-950" />
              <span>Izgara</span>
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={showDoorArcs} onChange={(e) => setShowDoorArcs(e.target.checked)} className="accent-stone-950" />
              <span>Kapı Yayı</span>
            </label>
          </div>
        </div>
      );
    }

    return null;
  };

  // Item #7A: Persistent always-mounted Pinterest panel so switching tabs (Katalog / Oda / Eşya) NEVER loses photo or 2K PBR state!
  const renderPersistentPinterestPanel = () => (
    <div className={activeTab === 'pinterest' ? 'p-3.5 block' : 'hidden'}>
      <PinterestAIPanel
        project={project}
        activeTargetRoomId={activeRoomId}
        resetSignal={pinterestResetSignal}
        incomingCameraSession={incomingCameraSession}
        onTargetRoomChange={(rid) => selectActiveRoom(rid, 'eye')}
        onQuickCreateRoom={(kind) => {
          const parentId = activeRoomId && activeRoomId !== 'main' ? 'main' : 'main';
          const freeWall = findFirstFreeWall(parentId);
          return handleAttachAdjacentRoom({
            parentRoomId: parentId,
            side: freeWall,
            roomKind: kind,
            passageStyle: kind === 'kitchen' || kind === 'living' ? 'open_arch' : 'door',
            autoFurnish: false,
            focusInRoom: true,
          });
        }}
        onApplySingleMaterial={(mat: PinterestMaterialEntry, targetRoomId?: string) => {
          setProject((prev) => {
            if (targetRoomId && targetRoomId !== 'main') {
              return {
                ...prev,
                adjacentRooms: (prev.adjacentRooms || []).map((r) => {
                  if (r.id !== targetRoomId) return r;
                  if (mat.kind === 'floor') {
                    return {
                      ...r,
                      floorMaterial: mat.floorMaterial || r.floorMaterial,
                      floorTintHex: mat.colorHex,
                    };
                  }
                  if (mat.kind === 'wall' || mat.kind === 'accentWall') {
                    return {
                      ...r,
                      wallColorHex: mat.colorHex,
                      wallPattern: mat.wallPattern || r.wallPattern,
                    };
                  }
                  return r;
                }),
              };
            }
            if (mat.kind === 'floor') {
              return {
                ...prev,
                floorMaterial: mat.floorMaterial || prev.floorMaterial,
                floorTintHex: mat.colorHex,
                floorBrandLabel: `${mat.sourceLabel} · ${mat.label}`,
              };
            }
            if (mat.kind === 'curtain') {
              return {
                ...prev,
                windows: prev.windows.map((w) => ({
                  ...w,
                  curtainStyle: w.curtainStyle === 'none' ? 'sheer_and_drape' : w.curtainStyle,
                  curtainColorHex: mat.colorHex,
                })),
              };
            }
            if (mat.kind === 'accentWall') {
              return {
                ...prev,
                walls: {
                  ...prev.walls,
                  [activeWall]: {
                    colorHex: mat.colorHex,
                    pattern: mat.wallPattern || 'slats',
                    brandLabel: `${mat.sourceLabel} · ${mat.label}`,
                  },
                },
              };
            }
            // kind === 'wall': apply to all 4 walls
            return {
              ...prev,
              walls: {
                north: { colorHex: mat.colorHex, pattern: mat.wallPattern || 'smooth', brandLabel: `${mat.sourceLabel} · ${mat.label}` },
                east: { colorHex: mat.colorHex, pattern: mat.wallPattern || 'smooth', brandLabel: `${mat.sourceLabel} · ${mat.label}` },
                south: { colorHex: mat.colorHex, pattern: mat.wallPattern || 'smooth', brandLabel: `${mat.sourceLabel} · ${mat.label}` },
                west: { colorHex: mat.colorHex, pattern: mat.wallPattern || 'smooth', brandLabel: `${mat.sourceLabel} · ${mat.label}` },
              },
            };
          });
          showToast(`${mat.sourceLabel} · ${mat.label} uygulandı.`);
        }}
        onApplyRoomStyle={(style, targetRoomId) => {
          setProject((prev) => {
            if (targetRoomId && targetRoomId !== 'main') {
              return {
                ...prev,
                adjacentRooms: (prev.adjacentRooms || []).map((r) =>
                  r.id === targetRoomId
                    ? {
                        ...r,
                        floorMaterial: style.floorMaterial || r.floorMaterial,
                        floorTintHex: style.floorTintHex || r.floorTintHex,
                        wallColorHex: style.wallColorHex || r.wallColorHex,
                        wallPattern: style.wallPattern || r.wallPattern,
                      }
                    : r
                ),
              };
            }
            return {
              ...prev,
              floorMaterial: style.floorMaterial || prev.floorMaterial,
              floorTintHex: style.floorTintHex || prev.floorTintHex,
              walls: {
                north: { colorHex: style.wallColorHex || prev.walls.north.colorHex, pattern: 'smooth' },
                south: { colorHex: style.wallColorHex || prev.walls.south.colorHex, pattern: style.wallPattern || 'smooth' },
                west: {
                  colorHex: style.accentWallColorHex || style.wallColorHex || prev.walls.west.colorHex,
                  pattern: style.wallPattern || 'smooth',
                },
                east: { colorHex: style.wallColorHex || prev.walls.east.colorHex, pattern: 'smooth' },
              },
              windows: prev.windows.map((w) => ({ ...w, curtainColorHex: style.curtainColorHex || w.curtainColorHex })),
              sun: {
                ...prev.sun,
                hour: style.suggestedSunHour ? Math.max(8, Math.min(18, style.suggestedSunHour)) : prev.sun.hour,
              },
            };
          });
        }}
        onApplyPinterestScene={(objects, style, replaceExisting, targetRoomId) => {
          const isAdjTarget = Boolean(targetRoomId && targetRoomId !== 'main');
          setProject((prev) => {
            if (isAdjTarget) {
              const adj = (prev.adjacentRooms || []).find((r) => r.id === targetRoomId);
              const keepObjs =
                replaceExisting && adj
                  ? prev.objects.filter(
                      (o) =>
                        !(
                          o.x >= adj.centerXM - adj.widthM * 0.5 - 0.1 &&
                          o.x <= adj.centerXM + adj.widthM * 0.5 + 0.1 &&
                          o.z >= adj.centerZM - adj.depthM * 0.5 - 0.1 &&
                          o.z <= adj.centerZM + adj.depthM * 0.5 + 0.1
                        )
                    )
                  : prev.objects;
              return {
                ...prev,
                adjacentRooms:
                  style && adj
                    ? (prev.adjacentRooms || []).map((r) =>
                        r.id === adj.id
                          ? {
                              ...r,
                              floorMaterial: style.floorMaterial || r.floorMaterial,
                              floorTintHex: style.floorTintHex || r.floorTintHex,
                              wallColorHex: style.wallColorHex || r.wallColorHex,
                              wallPattern: style.wallPattern || r.wallPattern,
                            }
                          : r
                      )
                    : prev.adjacentRooms,
                objects: autoLinkNestedAssemblies([...keepObjs, ...objects]),
              };
            }

            const nextCeil = style?.hasMezzanine
              ? Math.max(3.85, Math.min(4.8, (style.suggestedCeilingCm || 410) / 100))
              : style?.suggestedCeilingCm && replaceExisting
              ? Math.max(2.5, Math.min(4.5, style.suggestedCeilingCm / 100))
              : prev.ceilingM;
            const nextMez = style?.hasMezzanine
              ? {
                  enabled: true,
                  anchorWall: style.mezzanine?.anchorWall || ('north' as WallId),
                  heightM: Math.max(1.85, Math.min(nextCeil - 1.5, (style.mezzanine?.heightCm || 205) / 100)),
                  depthM: Math.max(1.6, Math.min(prev.depthM * 0.65, (style.mezzanine?.depthRatio || 0.52) * prev.depthM)),
                  widthRatio: Math.max(0.55, Math.min(1.0, style.mezzanine?.widthRatio || 0.78)),
                  stairGapSide: style.mezzanine?.stairGapSide || ('west' as const),
                  thicknessM: 0.16,
                  deckColorHex: style.mezzanine?.deckColorHex || style.floorTintHex || '#c9b092',
                  railingStyle: style.mezzanine?.railingStyle || ('none' as const),
                  underLed: true,
                }
              : replaceExisting
              ? undefined
              : prev.mezzanine;

            const winWalls: WallId[] =
              style && Array.isArray(style.windowWalls) && style.windowWalls.length > 0
                ? (style.windowWalls.filter(
                    (w): w is WallId => w === 'north' || w === 'south' || w === 'east' || w === 'west'
                  ) as WallId[])
                : style?.hasVisibleWindow
                ? [style.primaryWindowWall || 'west']
                : [];
            const curtainStyleVal: CurtainStyle =
              style?.curtainStyle === 'none' ||
              style?.curtainStyle === 'sheer_only' ||
              style?.curtainStyle === 'sheer_and_drape' ||
              style?.curtainStyle === 'roman_blind'
                ? style.curtainStyle
                : 'sheer_and_drape';
            const nextWindows =
              replaceExisting && style
                ? style.hasVisibleWindow === false || winWalls.length === 0
                  ? []
                  : winWalls.map((ww, idx) => {
                      const wLenCm = Math.round(getWallLengthM(ww, prev.widthM, prev.depthM) * 100);
                      const isFullSheerWall = curtainStyleVal === 'sheer_only' && winWalls.length >= 2;
                      const winW = isFullSheerWall
                        ? Math.min(wLenCm - 30, Math.round(wLenCm * 0.82))
                        : style.hasMezzanine
                        ? 150
                        : Math.min(wLenCm - 50, 220);
                      // Check if any placed object rests elevated on this wall's windowsill so sill height matches millimeter-accurately!
                      const sillObjOnWall = objects.find(
                        (o) =>
                          o.attachedWall === ww &&
                          o.y >= 0.4 &&
                          o.heightM <= 0.85 &&
                          (o.parametricKind === 'potted_plant' ||
                            o.parametricKind === 'decorative_vase' ||
                            /pencere|cam|denizlik|sill/i.test(o.name))
                      );
                      const rawSillCm =
                        typeof style.windowSillHeightCm === 'number' && Number.isFinite(style.windowSillHeightCm)
                          ? Math.max(0, Math.min(155, Math.round(style.windowSillHeightCm)))
                          : sillObjOnWall
                          ? Math.round(sillObjOnWall.y * 100)
                          : style.hasMezzanine || isFullSheerWall
                          ? 10
                          : style.windowHasDeepSill
                          ? 88
                          : 35;
                      const sillCm = sillObjOnWall && rawSillCm < 40 ? Math.round(sillObjOnWall.y * 100) : rawSillCm;
                      const ceilCm = Math.round(nextCeil * 100);
                      const winH = Math.max(
                        85,
                        Math.min(
                          ceilCm - sillCm - 18,
                          style.hasMezzanine
                            ? 340
                            : isFullSheerWall
                            ? ceilCm - 24
                            : sillCm >= 55
                            ? 155
                            : 235
                        )
                      );
                      const frameHex =
                        style.windowFrameColorHex && /^#[0-9a-fA-F]{6}$/.test(style.windowFrameColorHex)
                          ? style.windowFrameColorHex
                          : '#232325';
                      const winKind: WindowKind =
                        style.hasMezzanine || isFullSheerWall || sillCm <= 20
                          ? 'french'
                          : sillCm >= 55
                          ? 'double'
                          : 'triple';
                      return {
                        id: `pin-win-${ww}-${idx}-${Date.now()}`,
                        wall: ww,
                        kind: winKind,
                        offsetCm: Math.round(wLenCm * (style.hasMezzanine ? 0.32 : 0.5)),
                        widthCm: winW,
                        heightCm: winH,
                        sillHeightCm: sillCm,
                        frameColorHex: frameHex,
                        hasSill: sillCm >= 25 || Boolean(style.windowHasDeepSill) || Boolean(sillObjOnWall),
                        curtainStyle: curtainStyleVal,
                        curtainColorHex: style.curtainColorHex || '#e5dfd3',
                        curtainOpenRatio: curtainStyleVal === 'sheer_only' ? 0.12 : 0.62,
                      };
                    })
                : prev.windows.map((w) => ({
                    ...w,
                    curtainColorHex: style?.curtainColorHex || w.curtainColorHex,
                  }));

            const coveWalls: WallId[] =
              style?.hasCeilingLedCove
                ? (['north', 'west', 'east'] as WallId[])
                : winWalls;
            const nextCoves =
              replaceExisting && style
                ? coveWalls.length === 0
                  ? []
                  : coveWalls.map((cw, idx) => ({
                      id: `pin-cove-${cw}-${idx}-${Date.now()}`,
                      wall: cw,
                      depthCm: 20,
                      dropCm: 16,
                      ledEnabled: true,
                      ledColorHex: '#ffddb0',
                      ledIntensity: 1.05,
                      colorHex: prev.ceilingColorHex,
                    }))
                : prev.curtainCoves;

            // Build exact architectural partial wallZones (wood acoustic slats beside TV, marble/concrete TV panel, boiserie panels!)
            const builtWallZones: ArchWallZone[] =
              style && Array.isArray(style.wallZones)
                ? style.wallZones
                    .filter(
                      (z) =>
                        z &&
                        (z.wall === 'north' || z.wall === 'south' || z.wall === 'east' || z.wall === 'west') &&
                        typeof z.startRatio === 'number' &&
                        typeof z.endRatio === 'number' &&
                        z.endRatio > z.startRatio + 0.04
                    )
                    .map((z, idx) => {
                      const wallLenCm = Math.round(getWallLengthM(z.wall, prev.widthM, prev.depthM) * 100);
                      const ceilCm = Math.round(nextCeil * 100);
                      const sR = Math.max(0, Math.min(0.95, z.startRatio));
                      const eR = Math.max(sR + 0.05, Math.min(1, z.endRatio));
                      const widthCm = Math.max(30, Math.round((eR - sR) * wallLenCm));
                      const offsetCm = Math.round(((sR + eR) * 0.5) * wallLenCm);
                      const bottomCm = Math.max(0, Math.min(ceilCm - 30, Math.round(z.bottomCm || 0)));
                      const heightCm = Math.max(
                        30,
                        Math.min(ceilCm - bottomCm, Math.round(z.heightCm || ceilCm))
                      );
                      return {
                        id: `pin-zone-${z.wall}-${idx}-${Date.now()}`,
                        wall: z.wall,
                        label: z.labelTr || 'Mimari Duvar Paneli',
                        offsetCm,
                        widthCm,
                        bottomCm,
                        heightCm,
                        pattern: z.pattern || 'slats',
                        colorHex: /^#[0-9a-fA-F]{6}$/.test(z.colorHex || '') ? z.colorHex : style.accentWallColorHex || '#8d735b',
                      };
                    })
                : [];

            // Apply per-wall finishes & accentWall accurately (NEVER force north wall to 'smooth' when it has motifs!)
            const accentWallTarget: WallId =
              style?.accentWall === 'north' ||
              style?.accentWall === 'south' ||
              style?.accentWall === 'east' ||
              style?.accentWall === 'west'
                ? style.accentWall
                : 'north';
            const resolveWallFinish = (w: WallId): { colorHex: string; pattern: WallPattern } => {
              const baseHex = style?.wallColorHex || prev.walls[w].colorHex;
              const zonesOnThisWall = builtWallZones.filter((z) => z.wall === w);
              const wallLenCm = Math.round(getWallLengthM(w, prev.widthM, prev.depthM) * 100);
              const coveredRatio = zonesOnThisWall.reduce((sum, z) => sum + z.widthCm / Math.max(100, wallLenCm), 0);
              const explicit = style?.perWallFinishes?.[w];
              if (explicit) {
                // If this wall has partial architectural wallZones (e.g. wood slats on right 35% of white TV wall),
                // keep the underlying base wall smooth so the plain paint around the panel stays crisp!
                const useSmoothBase = zonesOnThisWall.length > 0 && coveredRatio < 0.85;
                return {
                  colorHex: useSmoothBase
                    ? baseHex
                    : /^#[0-9a-fA-F]{6}$/.test(explicit.colorHex || '')
                    ? explicit.colorHex!
                    : baseHex,
                  pattern: useSmoothBase ? 'smooth' : explicit.pattern || 'smooth',
                };
              }
              if (w === accentWallTarget && style && !style.hasMezzanine && builtWallZones.length === 0) {
                return {
                  colorHex: style.accentWallColorHex || baseHex,
                  pattern: style.wallPattern || 'smooth',
                };
              }
              return { colorHex: baseHex, pattern: 'smooth' };
            };

            const keepOtherRoomObjs =
              replaceExisting && (prev.adjacentRooms?.length || 0) > 0
                ? prev.objects.filter(
                    (o) =>
                      !(
                        o.x >= -prev.widthM * 0.5 - 0.1 &&
                        o.x <= prev.widthM * 0.5 + 0.1 &&
                        o.z >= -prev.depthM * 0.5 - 0.1 &&
                        o.z <= prev.depthM * 0.5 + 0.1
                      )
                  )
                : [];

            return {
              ...prev,
              ceilingM: nextCeil,
              mezzanine: nextMez,
              ...(replaceExisting
                ? { wallZones: builtWallZones, curtainCoves: nextCoves }
                : builtWallZones.length > 0
                ? { wallZones: [...(prev.wallZones || []), ...builtWallZones] }
                : {}),
              ...(style
                ? {
                    floorMaterial: style.floorMaterial || prev.floorMaterial,
                    floorTintHex: style.floorTintHex || prev.floorTintHex,
                    walls: {
                      north: resolveWallFinish('north'),
                      south: resolveWallFinish('south'),
                      west: resolveWallFinish('west'),
                      east: resolveWallFinish('east'),
                    },
                    windows: nextWindows,
                    sun: {
                      ...prev.sun,
                      hour: style.suggestedSunHour ? Math.max(8, Math.min(18, style.suggestedSunHour)) : prev.sun.hour,
                    },
                  }
                : {}),
              objects: autoLinkNestedAssemblies(
                replaceExisting ? [...keepOtherRoomObjs, ...objects] : [...prev.objects, ...objects]
              ),
            };
          });
          if (isAdjTarget || (project.adjacentRooms?.length || 0) > 0) {
            const focusId = targetRoomId || 'main';
            setTimeout(() => viewportRef.current?.focusRoom(focusId, 'eye'), 120);
          } else if (replaceExisting) {
            setTimeout(() => viewportRef.current?.resetCamera('free'), 120);
          }
          if (objects[0]) {
            setSelection({ type: 'object', id: objects[0].id });
          } else {
            setSelection(null);
          }
        }}
        onRefinePinterestScene={(nextObjects, roomFixes) => {
          setProject((prev) => {
            const nextCeil = roomFixes?.enableMezzanine && prev.ceilingM < 3.85 ? 4.1 : prev.ceilingM;
            const nextMez =
              roomFixes?.enableMezzanine === true
                ? {
                    enabled: true,
                    anchorWall: prev.mezzanine?.anchorWall || ('north' as WallId),
                    heightM: (roomFixes.mezzanineHeightCm || 205) / 100,
                    depthM: prev.mezzanine?.depthM || Math.round(prev.depthM * 52) / 100,
                    widthRatio: prev.mezzanine?.widthRatio || 0.78,
                    stairGapSide: prev.mezzanine?.stairGapSide || ('west' as const),
                    thicknessM: 0.16,
                    deckColorHex: prev.mezzanine?.deckColorHex || prev.floorTintHex || '#c9b092',
                    railingStyle: prev.mezzanine?.railingStyle || ('none' as const),
                    underLed: true,
                  }
                : roomFixes?.enableMezzanine === false
                ? undefined
                : prev.mezzanine;

            const baseWalls =
              roomFixes?.wallColorHex && /^#[0-9a-fA-F]{6}$/.test(roomFixes.wallColorHex)
                ? {
                    north: { ...prev.walls.north, colorHex: roomFixes.wallColorHex },
                    south: { ...prev.walls.south, colorHex: roomFixes.wallColorHex },
                    west: { ...prev.walls.west, colorHex: roomFixes.wallColorHex },
                    east: { ...prev.walls.east, colorHex: roomFixes.wallColorHex },
                  }
                : { ...prev.walls };
            const nextWalls =
              roomFixes?.wallPattern && roomFixes.accentWall
                ? {
                    ...baseWalls,
                    [roomFixes.accentWall]: {
                      ...baseWalls[roomFixes.accentWall],
                      pattern: roomFixes.wallPattern,
                    },
                  }
                : baseWalls;

            const refinedWindows = roomFixes?.removeWindows
              ? []
              : (typeof roomFixes?.windowSillHeightCm === 'number' && Number.isFinite(roomFixes.windowSillHeightCm)) ||
                (roomFixes?.windowFrameColorHex && /^#[0-9a-fA-F]{6}$/.test(roomFixes.windowFrameColorHex))
              ? prev.windows.map((w) => {
                  const sillCm =
                    typeof roomFixes?.windowSillHeightCm === 'number' && Number.isFinite(roomFixes.windowSillHeightCm)
                      ? Math.max(0, Math.min(155, Math.round(roomFixes.windowSillHeightCm)))
                      : w.sillHeightCm;
                  const ceilCm = Math.round(nextCeil * 100);
                  return {
                    ...w,
                    sillHeightCm: sillCm,
                    heightCm: Math.max(85, Math.min(ceilCm - sillCm - 18, w.heightCm)),
                    hasSill: sillCm >= 25 ? true : w.hasSill,
                    frameColorHex:
                      roomFixes?.windowFrameColorHex && /^#[0-9a-fA-F]{6}$/.test(roomFixes.windowFrameColorHex)
                        ? roomFixes.windowFrameColorHex
                        : w.frameColorHex,
                  };
                })
              : prev.windows;

            return {
              ...prev,
              ceilingM: nextCeil,
              mezzanine: nextMez,
              walls: nextWalls,
              floorTintHex:
                roomFixes?.floorTintHex && /^#[0-9a-fA-F]{6}$/.test(roomFixes.floorTintHex)
                  ? roomFixes.floorTintHex
                  : prev.floorTintHex,
              windows: refinedWindows,
              ...(roomFixes?.removeWindows ? { curtainCoves: [] } : {}),
              objects: autoLinkNestedAssemblies(nextObjects),
            };
          });
        }}
        onAddGeneratedObject={(obj) => {
          setProject((prev) => {
            const existingIdx = obj.pinterestItemId
              ? prev.objects.findIndex((o) => o.pinterestItemId === obj.pinterestItemId)
              : -1;
            if (existingIdx >= 0) {
              const cur = prev.objects[existingIdx];
              const replaced: ArchPlacedObject = {
                ...obj,
                id: cur.id,
                x: cur.x,
                y: cur.y,
                z: cur.z,
                rot: cur.rot,
                widthM: cur.widthM,
                depthM: cur.depthM,
                heightM: cur.heightM,
                tintHex: cur.tintHex,
                lockedParentId: cur.lockedParentId,
                allowOverlap: cur.allowOverlap,
              };
              const next = [...prev.objects];
              next[existingIdx] = replaced;
              return { ...prev, objects: next };
            }
            return { ...prev, objects: [...prev.objects, obj] };
          });
          setSelection((curSel) => {
            const matched = obj.pinterestItemId
              ? project.objects.find((o) => o.pinterestItemId === obj.pinterestItemId)
              : undefined;
            return { type: 'object', id: matched?.id || obj.id };
          });
        }}
        onSelectObjectInRoom={(objId) => setSelection({ type: 'object', id: objId })}
        onRemoveObjectInRoom={(objId) => {
          setProject((prev) => ({ ...prev, objects: prev.objects.filter((o) => o.id !== objId) }));
          setSelection((cur) => (cur?.type === 'object' && cur.id === objId ? null : cur));
        }}
        onSaveToCatalog={handleSaveObjectToCatalog}
        onCaptureViewport={() => viewportRef.current?.captureSnapshot(true) || null}
        onOpenRenderStudio={openRenderStudio}
        onSceneReadyForRender={(info) => {
          setVrayReadyHint(info);
          viewportRef.current?.focusRoom(info.roomId || 'main', 'eye');
          showToast('3B oda canlı Full Render (GTAO + PBR) modunda kuruldu — içinde özgürce gezebilirsiniz.');
        }}
        onToast={showToast}
      />
    </div>
  );

  return (
    <div className="arch-studio-root fixed inset-0 h-[100dvh] bg-[#e8e5de] text-stone-950 flex flex-col overflow-hidden">
      {/* Ultra-Clean Single-Row Top Header (Responsive: Phone, iPad, Desktop, 4K TV) */}
      {!tvPresentationMode && (
        <header className="min-h-14 px-2.5 sm:px-4 pt-[env(safe-area-inset-top)] bg-white border-b border-stone-200 flex items-center justify-between gap-2 sm:gap-3 shrink-0 z-30">
          {/* Brand + Live Room Size */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen((v) => !v)}
              className="lg:hidden p-2 border border-stone-300 text-stone-800 shrink-0"
              aria-label="Menü"
            >
              {mobileSidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setDesktopLeftOpen((v) => !v)}
              className="hidden lg:inline-flex p-2 border border-stone-200 hover:border-stone-950 bg-white text-stone-800 shrink-0 transition"
              title={desktopLeftOpen ? 'Sol Paneli Gizle (Geniş 3B Alan)' : 'Sol Paneli Aç'}
              aria-label={desktopLeftOpen ? 'Sol Paneli Gizle' : 'Sol Paneli Aç'}
            >
              {desktopLeftOpen ? <PanelLeftClose className="w-4 h-4" /> : <PanelLeftOpen className="w-4 h-4" />}
            </button>
            <div>
              <p className="font-display text-sm 2xl:text-base font-extrabold tracking-tight text-stone-950 whitespace-nowrap leading-none">
                MekanAR <span className="font-normal text-stone-500 hidden xs:inline sm:inline">Mimari</span>
              </p>
              <p className="text-[10px] font-mono text-stone-500 whitespace-nowrap mt-0.5">
                {totalRoomCount > 1
                  ? `${totalRoomCount} Oda · ${Math.round(houseBounds.totalAreaM2)} m² · ${solar.formattedTime}`
                  : `${project.widthM.toFixed(1)}×${project.depthM.toFixed(1)} m · ${solar.formattedTime} (${bearingToShortCode(project.sun.northAngleDeg)})`}
              </p>
            </div>

            {/* Active Customer Project Switcher Button */}
            <button
              type="button"
              onClick={() => setClientModalOpen(true)}
              className={`ml-1 px-2.5 py-1.5 border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition max-w-[165px] sm:max-w-[215px] ${
                activeClient
                  ? 'border-stone-950 bg-stone-950 text-white hover:bg-stone-800'
                  : 'border-stone-300 bg-[#faf9f6] text-stone-900 hover:border-stone-950'
              }`}
              title={
                activeClient
                  ? `Aktif Müşteri: ${activeClient.clientName} (${activeClient.roomTitle}) — Değiştirmek için tıklayın`
                  : 'Müşteri odası seçin veya yeni müşteri oluşturun'
              }
            >
              {activeClient ? <User className="w-3.5 h-3.5 shrink-0" /> : <Users className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">
                {activeClient ? activeClient.clientName : `Müşteriler${clientProjects.length > 0 ? ` (${clientProjects.length})` : ''}`}
              </span>
              {activeClient && autoSaveState === 'saved' && (
                <span
                  className="inline-flex items-center gap-1 text-emerald-400 shrink-0"
                  title={cloudConfigured ? 'Yerel + Bulut (R2) otomatik kayıt aktif' : 'Otomatik kaydedildi'}
                >
                  {cloudConfigured ? <Cloud className="w-3 h-3" /> : <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                </span>
              )}
            </button>
          </div>

          {/* Center: Clean 3-Mode Camera Switch + Laser Tape Measure (3B · 2D Plan · Gez · Ölç) */}
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <div className="flex items-center border border-stone-300 bg-[#faf9f6] shrink-0">
              {(
                [
                  { id: 'free', label: '3B', icon: Layers },
                  { id: 'plan', label: '2D Plan', icon: Grid3X3 },
                  { id: 'inside', label: 'Gez', icon: Footprints },
                ] as const
              ).map((c) => {
                const Icon = c.icon;
                const active = cameraMode === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      if (c.id === 'inside') {
                        setMeasureMode(false);
                        enterDoorWalkthrough();
                      } else {
                        setCameraMode(c.id);
                      }
                    }}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                      active ? 'bg-stone-950 text-white' : 'text-stone-700 hover:text-stone-950 hover:bg-stone-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{c.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  if (cameraMode === 'inside') setCameraMode('free');
                  setMeasureMode((v) => {
                    const next = !v;
                    showToast(next ? 'Lazer Metre aktif — 2 noktaya tıklayarak ölçüm alın.' : 'Lazer Metre kapatıldı.');
                    return next;
                  });
                }}
                className={`px-2.5 py-1.5 border-l border-stone-300 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
                  measureMode
                    ? 'bg-amber-700 text-white'
                    : 'text-stone-700 hover:text-stone-950 hover:bg-stone-100'
                }`}
                title="2D/3B Lazer Metre: İki nokta arası gerçek cm ölçümü (M)"
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>Ölç{measureCount > 0 ? ` (${measureCount})` : ''}</span>
              </button>
            </div>

            {/* 30-Step Undo / Redo Buttons */}
            <div className="flex items-center border border-stone-300 bg-white shrink-0">
              <button
                type="button"
                disabled={historyCounts.undo === 0}
                onClick={handleUndo}
                className="p-1.5 text-stone-800 hover:bg-stone-100 disabled:opacity-35 disabled:hover:bg-white transition"
                title="Geri Al (Ctrl+Z)"
                aria-label="Geri Al"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={historyCounts.redo === 0}
                onClick={handleRedo}
                className="p-1.5 border-l border-stone-200 text-stone-800 hover:bg-stone-100 disabled:opacity-35 disabled:hover:bg-white transition"
                title="İleri Al (Ctrl+Y)"
                aria-label="İleri Al"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Right: Compact Search (Ctrl+K) + Primary V-Ray Render CTA + Clean Export Dropdown */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setExportMenuOpen(false);
                setMobileSearchOpen(false);
                setSearchPaletteOpen(true);
              }}
              className="px-2.5 py-1.5 border border-stone-300 hover:border-stone-950 bg-[#faf9f6] hover:bg-white text-stone-800 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
              title="Renk, parke kodu, mobilya, pencere veya 3+1 daire ara (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5 text-stone-600" />
              <span className="hidden sm:inline">Ara</span>
              <kbd className="hidden xl:inline px-1 py-0.2 bg-white border border-stone-300 text-[9px] font-mono text-stone-500">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                setExportMenuOpen(false);
                openRenderStudio({ roomId: 'current', angle: 'current', autoStart: false });
              }}
              className="px-3 py-1.5 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
              title="Gemini API Promptlu & Ürün Hafızalı V-Ray Render Stüdyosunu Aç"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Gemini V-Ray{renderHistory.length > 0 ? ` (${renderHistory.length})` : ''}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setExportMenuOpen((v) => !v)}
                className={`px-2.5 py-1.5 border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
                  exportMenuOpen
                    ? 'border-stone-950 bg-stone-950 text-white'
                    : 'border-stone-300 hover:border-stone-950 bg-white text-stone-900'
                }`}
                title="Müşteri Sunumu PDF, 3ds Max (.ZIP), PNG, TV Sunumu ve Proje Kaydı"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Dışa Aktar</span>
                <ChevronDown className="w-3 h-3 opacity-70" />
              </button>

              {exportMenuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setExportMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-1.5 w-60 bg-white border border-stone-300 shadow-2xl py-1.5 z-50 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        setClientReportOpen(true);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#faf9f6] flex items-center gap-2.5 transition"
                    >
                      <FileText className="w-4 h-4 text-stone-900 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold text-stone-950 leading-tight">Müşteri Sunumu, Teklif &amp; PDF</p>
                        <p className="text-[10px] text-stone-500">Çoklu oda V-Ray, bütçe (₺) &amp; ofis logosu</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        setClientReportOpen(true);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#faf9f6] flex items-center gap-2.5 transition"
                    >
                      <Share2 className="w-4 h-4 text-emerald-700 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold text-stone-950 leading-tight">Canlı Müşteri 3B Linki &amp; QR</p>
                        <p className="text-[10px] text-stone-500">WhatsApp’tan 3B gezinti + V-Ray + AR paylaş</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        setExport3dsMaxOpen(true);
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#faf9f6] flex items-center gap-2.5 transition"
                    >
                      <Box className="w-4 h-4 text-stone-900 shrink-0" />
                      <div className="min-w-0">
                        <p className="font-bold text-stone-950 leading-tight">3ds Max Paketi (.ZIP)</p>
                        <p className="text-[10px] text-stone-500">.GLB, .OBJ/.MTL, MaxScript &amp; Render</p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleDownloadSnapshot();
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#faf9f6] flex items-center gap-2.5 transition"
                    >
                      <Download className="w-4 h-4 text-stone-700 shrink-0" />
                      <span className="font-semibold text-stone-900">PNG Ekran Görüntüsü İndir</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        toggleTvPresentationMode();
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#faf9f6] flex items-center gap-2.5 transition"
                    >
                      <Maximize2 className="w-4 h-4 text-stone-700 shrink-0" />
                      <span className="font-semibold text-stone-900">Tam Ekran TV / Showroom Sunumu</span>
                    </button>
                    <div className="my-1 border-t border-stone-200" />
                    <button
                      type="button"
                      onClick={() => {
                        setExportMenuOpen(false);
                        handleSaveProjectJson();
                      }}
                      className="w-full px-3 py-2 text-left hover:bg-[#faf9f6] flex items-center gap-2.5 transition"
                    >
                      <Save className="w-4 h-4 text-stone-700 shrink-0" />
                      <span className="font-medium text-stone-800">Projeyi Yedekle (.json)</span>
                    </button>
                    <label className="w-full px-3 py-2 text-left hover:bg-[#faf9f6] flex items-center gap-2.5 cursor-pointer transition">
                      <FolderOpen className="w-4 h-4 text-stone-700 shrink-0" />
                      <span className="font-medium text-stone-800">Yedekten Proje Aç (.json)</span>
                      <input
                        type="file"
                        accept=".json"
                        className="hidden"
                        onChange={(e) => {
                          setExportMenuOpen(false);
                          handleLoadProjectJson(e.target.files?.[0] || null);
                          e.currentTarget.value = '';
                        }}
                      />
                    </label>
                  </div>
                </>
              )}
            </div>

            <span className="hidden lg:block w-px h-5 bg-stone-200 mx-0.5 shrink-0" aria-hidden="true" />

            <a
              href="/"
              className="px-2.5 py-1.5 border border-stone-300 hover:border-stone-950 bg-[#faf9f6] hover:bg-stone-950 text-stone-800 hover:text-white text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
              title="MekanAR (MobilyaAR) ana sayfasına geri dön"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">MekanAR&apos;a Geri Dön</span>
              <span className="lg:hidden">MekanAR</span>
            </a>
          </div>
        </header>
      )}

      {/* Sleek Ctrl+K Command Palette for Universal Search & Quick Add (keeps topbar completely clutter-free!) */}
      {!tvPresentationMode && searchPaletteOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-start justify-center pt-16 px-4"
          onClick={() => setSearchPaletteOpen(false)}
        >
          <div
            className="w-full max-w-2xl bg-white border border-stone-300 shadow-2xl p-3 space-y-2.5 text-xs max-h-[78vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (parsedQuick && !quickQuery.trim().startsWith('#') && universalSearch.results[0]?.group !== 'material') {
                  executeQuickAdd();
                } else if (universalSearch.results[0]) {
                  executeUniversalResult(universalSearch.results[0]);
                } else {
                  executeQuickAdd();
                }
                setSearchPaletteOpen(false);
              }}
              className="flex items-center border border-stone-950 bg-[#faf9f6] shrink-0"
            >
              <Search className="w-4 h-4 text-stone-600 ml-3 shrink-0" />
              <input
                type="text"
                autoFocus
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder='Her şeyi ara: boya rengi/kodu ("kaşmir", "10678"), parke ("PRK901"), eşya ("koltuk", "klozet"), pencere, 3+1...'
                className="flex-1 min-w-0 px-2.5 py-2.5 bg-transparent text-xs text-stone-950 placeholder:text-stone-400 focus:outline-none"
              />
              {quickQuery && (
                <button type="button" onClick={() => setQuickQuery('')} className="p-1.5 text-stone-400 hover:text-stone-900">
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                className="px-3.5 py-2.5 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold whitespace-nowrap shrink-0"
              >
                Bul &amp; Ekle
              </button>
              <button
                type="button"
                onClick={() => setSearchPaletteOpen(false)}
                className="p-2.5 border-l border-stone-200 text-stone-500 hover:text-stone-950 bg-white"
                aria-label="Aramayı kapat"
              >
                <X className="w-4 h-4" />
              </button>
            </form>

            {/* Category Filter Tabs */}
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-stone-200 shrink-0">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { id: 'all', lbl: 'Tümü' },
                    { id: 'material', lbl: 'Renk & Malzeme' },
                    { id: 'furniture', lbl: 'Eşya & 3B' },
                    { id: 'opening', lbl: 'Pencere & Kapı' },
                    { id: 'room', lbl: 'Oda & 3+1 Ev' },
                  ] as const
                ).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setSearchFilterGroup(g.id)}
                    className={`px-2 py-0.5 border text-[10px] font-semibold transition ${
                      searchFilterGroup === g.id
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 bg-[#faf9f6] text-stone-700 hover:border-stone-500'
                    }`}
                  >
                    {g.lbl}
                  </button>
                ))}
              </div>
              {universalSearch.detectedColor && (
                <div className="flex items-center gap-1.5 text-[10px] text-stone-700 shrink-0">
                  <span className="w-3.5 h-3.5 border border-black/25" style={{ backgroundColor: universalSearch.detectedColor.hex }} />
                  <span className="font-semibold">{universalSearch.detectedColor.label}</span>
                </div>
              )}
            </div>

            {parsedQuick && (parsedQuick.kind === 'parametric' || parsedQuick.kind === 'wallZone') && (
              <div className="bg-[#faf9f6] border border-stone-200 p-2 flex flex-wrap items-center gap-2 shrink-0">
                <span className="font-semibold text-stone-950 text-[11px]">
                  Özel Ölçüyle Hemen Ekle: {parsedQuick.kind === 'parametric' ? parsedQuick.name : 'Duvar Paneli'}
                </span>
                <div className="flex items-center gap-1.5 ml-auto">
                  <label className="flex items-center gap-1 text-[10px] text-stone-600">
                    En
                    <input
                      type="number"
                      value={quickW}
                      onChange={(e) => setQuickW(e.target.value)}
                      className="w-12 px-1 py-0.5 border border-stone-300 font-mono text-stone-950 bg-white"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-stone-600">
                    Der.
                    <input
                      type="number"
                      value={quickD}
                      onChange={(e) => setQuickD(e.target.value)}
                      className="w-12 px-1 py-0.5 border border-stone-300 font-mono text-stone-950 bg-white"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-stone-600">
                    Yük.
                    <input
                      type="number"
                      value={quickH}
                      onChange={(e) => setQuickH(e.target.value)}
                      className="w-12 px-1 py-0.5 border border-stone-300 font-mono text-stone-950 bg-white"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      executeQuickAdd();
                      setSearchPaletteOpen(false);
                    }}
                    className="px-2.5 py-1 bg-stone-950 text-white text-[10px] font-semibold"
                  >
                    + Ekle
                  </button>
                </div>
              </div>
            )}

            {quickQuery.trim() ? (
              universalSearch.results.length > 0 ? (
                <div className="overflow-y-auto space-y-1 pr-0.5">
                  {universalSearch.results.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => {
                        executeUniversalResult(res);
                        setSearchPaletteOpen(false);
                      }}
                      className="w-full px-2.5 py-2 border border-stone-200 hover:border-stone-950 hover:bg-[#faf9f6] flex items-center gap-2.5 text-left transition"
                    >
                      {'hex' in res && res.hex ? (
                        <span className="w-7 h-7 border border-black/20 shrink-0" style={{ backgroundColor: res.hex }} />
                      ) : 'thumbUrl' in res && res.thumbUrl ? (
                        <img src={res.thumbUrl} alt={res.title} className="w-7 h-7 object-contain bg-[#f5f4f0] border border-stone-200 shrink-0" />
                      ) : (
                        <span className="w-7 h-7 bg-stone-950 text-white font-mono text-[9px] font-bold flex items-center justify-center shrink-0">
                          {res.badge.slice(0, 3).toUpperCase()}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-stone-950 truncate">{res.title}</span>
                          {'similarityPct' in res && res.similarityPct && (
                            <span className="text-[9px] font-mono font-bold px-1 bg-stone-200 text-stone-800 shrink-0">
                              %{res.similarityPct} yakın
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] text-stone-500 truncate">{res.subtitle}</p>
                      </div>
                      <span className="px-2 py-1 border border-stone-300 bg-white text-[10px] font-semibold text-stone-900 whitespace-nowrap shrink-0">
                        {res.subKind === 'parquet'
                          ? 'Zemine'
                          : res.subKind === 'wall'
                          ? res.item.isProfile
                            ? 'Duvar Profili'
                            : 'Duvarlara'
                          : res.subKind === 'skirting'
                          ? 'Süpürgelik'
                          : res.subKind === 'doorPanel'
                          ? 'Kapıya'
                          : res.subKind === 'countertop'
                          ? 'Tezgah Kur'
                          : res.subKind === 'furniturePanel'
                          ? 'Mobilyaya'
                          : '+ Ekle'}
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-stone-500 py-4 text-center">
                  Eşleşme bulunamadı — renk adı (<strong>kaşmir</strong>), kod (<strong>PRK901</strong>), eşya (<strong>koltuk</strong>) veya <strong>3+1 daire</strong> yazabilirsiniz.
                </p>
              )
            ) : (
              <div className="space-y-2">
                <p className="text-[10px] font-mono uppercase text-stone-500">Hızlı Aramalar</p>
                <div className="flex flex-wrap gap-1.5">
                  {['kaşmir', 'adaçayı yeşili', 'PRK901', '10678 Space', 'oval pencere', 'klozet', '3+1 daire', ...QUICK_ADD_SUGGESTIONS.slice(0, 5)].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setQuickQuery(s)}
                      className="px-2.5 py-1 border border-stone-200 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-[#faf9f6] text-[11px] font-medium transition"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Phone & Portrait Tablet Full-Width Universal Smart Search Drop Strip (< 1024px) */}
      {!tvPresentationMode && mobileSearchOpen && (
        <div className="lg:hidden bg-white border-b border-stone-200 px-3 py-2.5 space-y-2 z-30 shrink-0 max-h-[65dvh] flex flex-col">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (universalSearch.results[0]) executeUniversalResult(universalSearch.results[0]);
              else executeQuickAdd();
              setMobileSearchOpen(false);
            }}
            className="flex items-center border border-stone-300 focus-within:border-stone-950 bg-[#faf9f6] shrink-0"
          >
            <Search className="w-3.5 h-3.5 text-stone-500 ml-2.5 shrink-0" />
            <input
              type="text"
              autoFocus
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              placeholder='Renk/kod ("kaşmir", "PRK901"), eşya ("klozet"), pencere, 3+1...'
              className="flex-1 min-w-0 px-2 py-2 bg-transparent text-xs focus:outline-none"
            />
            {quickQuery && (
              <button type="button" onClick={() => setQuickQuery('')} className="p-1.5 text-stone-400">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            <button type="submit" className="px-3 py-2 bg-stone-950 text-white text-xs font-semibold whitespace-nowrap">
              Bul &amp; Ekle
            </button>
          </form>

          {quickQuery.trim() ? (
            <div className="overflow-y-auto space-y-1 pr-0.5">
              {universalSearch.results.slice(0, 10).map((res) => (
                <button
                  key={res.id}
                  type="button"
                  onClick={() => executeUniversalResult(res)}
                  className="w-full px-2 py-1.5 border border-stone-200 bg-[#faf9f6] flex items-center gap-2 text-left"
                >
                  {'hex' in res && res.hex ? (
                    <span className="w-6 h-6 border border-black/20 shrink-0" style={{ backgroundColor: res.hex }} />
                  ) : (
                    <span className="w-6 h-6 bg-stone-950 text-white font-mono text-[9px] font-bold flex items-center justify-center shrink-0">
                      {res.badge.slice(0, 3).toUpperCase()}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                      <span className="font-semibold text-stone-950 text-xs truncate">{res.title}</span>
                      {'similarityPct' in res && res.similarityPct && (
                        <span className="text-[9px] font-mono font-bold px-1 bg-stone-200 text-stone-800 shrink-0">
                          %{res.similarityPct}
                        </span>
                      )}
                    </div>
                    <p className="text-[10px] text-stone-500 truncate">{res.subtitle}</p>
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex gap-1 overflow-x-auto pb-0.5 shrink-0">
              {['kaşmir', 'PRK901', '10678', 'klozet', 'oval pencere', '3+1 daire', ...QUICK_ADD_SUGGESTIONS.slice(0, 4)].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setQuickQuery(s)}
                  className="px-2 py-1 border border-stone-200 bg-[#faf9f6] text-[11px] font-medium whitespace-nowrap shrink-0"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Main 3-Zone Workspace: Responsive for Phone, iPad, Laptop, Desktop & 4K TV */}
      <div className="flex-1 min-h-0 flex relative overflow-hidden">
        {/* Tap-outside backdrop for mobile/tablet drawer */}
        {!tvPresentationMode && mobileSidebarOpen && (
          <div
            onClick={() => setMobileSidebarOpen(false)}
            className="fixed inset-0 top-14 bg-black/40 z-20 lg:hidden"
          />
        )}

        {/* Left Collapsible 5-Tab Panel: Always stays mounted on desktop/tablet when toggled via CSS so Pinterest state is NEVER lost! */}
        {!tvPresentationMode && (
          <aside
            className={`${
              mobileSidebarOpen
                ? 'fixed lg:static inset-y-14 lg:inset-auto left-0 z-30 flex'
                : desktopLeftOpen
                ? 'hidden lg:flex'
                : 'hidden'
            } w-[88vw] max-w-[330px] lg:w-[292px] xl:w-[324px] 2xl:w-[360px] bg-white border-r border-stone-200 flex-col shrink-0 shadow-2xl lg:shadow-none pb-[env(safe-area-inset-bottom)]`}
          >
            <nav className="grid grid-cols-5 border-b border-stone-200 bg-[#faf9f6] shrink-0">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    title={t.title}
                    onClick={() => setActiveTab(t.id)}
                    className={`py-2.5 px-1 flex flex-col items-center justify-center gap-1 border-b-2 text-[10px] 2xl:text-[11px] font-semibold transition whitespace-nowrap ${
                      active ? 'border-stone-950 bg-white text-stone-950' : 'border-transparent text-stone-500 hover:text-stone-900'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {renderLeftSidebar()}
              {renderPersistentPinterestPanel()}
            </div>
          </aside>
        )}

        {/* Center Full-Bleed Multi-Touch & Tablet/4K TV-Safe 3D Viewport */}
        <main className="flex-1 min-w-0 flex flex-col relative overflow-hidden">
          {/* Always-Visible Multi-Room Switcher, Room Delete, Reset-All & Multi-Room V-Ray Render Strip */}
          {!tvPresentationMode && (
            <div className="relative z-20 h-10 bg-white/95 border-b border-stone-200 px-2.5 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1 min-w-0 flex-1">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0 py-1">
                  {/* Primary Room (01) Tab + Individual Delete */}
                  <div
                    className={`inline-flex items-stretch border shrink-0 transition ${
                      activeRoomId === 'main'
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 bg-[#faf9f6] hover:border-stone-950 text-stone-800'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectActiveRoom('main', 'eye')}
                      className="px-2 py-1 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
                      title={`${mainRoomName} (${project.widthM.toFixed(1)}×${project.depthM.toFixed(1)} m) — odaklanmak için tıklayın`}
                    >
                      <span className="font-mono text-[9px] opacity-70">01</span>
                      <span>{mainRoomName}</span>
                      <span className="font-mono text-[9px] opacity-70 hidden 2xl:inline">
                        {project.widthM.toFixed(1)}×{project.depthM.toFixed(1)}m
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteRoom('main');
                      }}
                      className={`px-1.5 flex items-center justify-center border-l transition ${
                        activeRoomId === 'main'
                          ? 'border-white/20 text-white/70 hover:bg-red-700 hover:text-white'
                          : 'border-stone-200 text-stone-400 hover:bg-red-700 hover:text-white'
                      }`}
                      title={totalRoomCount > 1 ? `${mainRoomName} odasını sil` : `${mainRoomName} odasını sıfırla`}
                      aria-label={`${mainRoomName} odasını sil`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Adjacent Rooms (02, 03, ...) Tabs + Individual Delete */}
                  {(project.adjacentRooms || []).map((rm, idx) => {
                    const isAct = activeRoomId === rm.id;
                    return (
                      <div
                        key={rm.id}
                        className={`inline-flex items-stretch border shrink-0 transition ${
                          isAct
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 bg-[#faf9f6] hover:border-stone-950 text-stone-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => selectActiveRoom(rm.id, 'eye')}
                          className="px-2 py-1 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
                          title={`${rm.name} (${rm.widthM.toFixed(1)}×${rm.depthM.toFixed(1)} m) — odaklanmak için tıklayın`}
                        >
                          <span className="font-mono text-[9px] opacity-70">{String(idx + 2).padStart(2, '0')}</span>
                          <span>{rm.name}</span>
                          <span className="font-mono text-[9px] opacity-70 hidden 2xl:inline">
                            {rm.widthM.toFixed(1)}×{rm.depthM.toFixed(1)}m
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteRoom(rm.id);
                          }}
                          className={`px-1.5 flex items-center justify-center border-l transition ${
                            isAct
                              ? 'border-white/20 text-white/70 hover:bg-red-700 hover:text-white'
                              : 'border-stone-200 text-stone-400 hover:bg-red-700 hover:text-white'
                          }`}
                          title={`${rm.name} odasını sil`}
                          aria-label={`${rm.name} odasını sil`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Always-visible pinned "+ Yeni Oda" & "Tümünü Sil" actions (never clipped when 3+ rooms scroll) */}
                <button
                  type="button"
                  onClick={() => {
                    setRoomBarSide(findFirstFreeWall('main'));
                    setRoomBarEmpty(activeTab === 'pinterest');
                    setRoomBarResetOpen(false);
                    setRoomBarAddOpen((v) => !v);
                  }}
                  className={`px-2 py-1 border text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
                    roomBarAddOpen
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-dashed border-stone-500 bg-white hover:border-stone-950 hover:bg-stone-100 text-stone-900'
                  }`}
                  title="Aynı projeye yeni oda ekle (Yatak Odası, Mutfak, Salon, Çalışma, Banyo...)"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Yeni Oda</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setRoomBarAddOpen(false);
                    setRoomBarResetOpen((v) => !v);
                  }}
                  className={`px-2 py-1 border text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
                    roomBarResetOpen
                      ? 'border-red-700 bg-red-700 text-white'
                      : 'border-red-200 bg-white hover:border-red-700 hover:bg-red-50 text-red-700'
                  }`}
                  title="Tüm odaları sil ve sıfırdan başla veya sadece eşyaları temizle"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Tümünü Sil</span>
                </button>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {totalRoomCount > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setCameraMode('free');
                      viewportRef.current?.resetCamera('free');
                    }}
                    className="px-2 py-1 border border-stone-300 hover:border-stone-950 bg-white text-stone-800 text-[10px] font-semibold whitespace-nowrap shrink-0 transition"
                    title="Tüm evi tek seferde kuşbakışı gör"
                  >
                    Tüm Ev ({totalRoomCount})
                  </button>
                )}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const p = quickGeminiPrompt.trim();
                    openRenderStudio({
                      roomId: 'current',
                      angle: 'current',
                      initialPrompt: p || undefined,
                      autoStart: Boolean(p),
                      defaultView: 'render',
                    });
                  }}
                  className="hidden xl:flex items-center border border-stone-300 focus-within:border-stone-950 bg-[#faf9f6] shrink-0 transition"
                >
                  <input
                    type="text"
                    value={quickGeminiPrompt}
                    onChange={(e) => setQuickGeminiPrompt(e.target.value)}
                    placeholder="Gemini prompt yaz (örn: Paris balkon, mermer sehpa ekle)..."
                    className="w-64 px-2 py-1 bg-transparent text-[10px] text-stone-950 placeholder:text-stone-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-2 py-1 bg-stone-950 hover:bg-stone-800 text-white text-[10px] font-bold whitespace-nowrap shrink-0 transition"
                    title="Yazdığınız promptu Gemini V-Ray Render ile hemen uygula"
                  >
                    Gemini Render
                  </button>
                </form>
                <button
                  type="button"
                  onClick={() => {
                    toggleLiveFullRender();
                    showToast(
                      liveFullRender
                        ? 'Hızlı 3B Taslak moduna geçildi.'
                        : 'Canlı Full Render (60 FPS · Yumuşak VSM Gölge + Pencere Yansıması + GTAO + Bloom) aktif.'
                    );
                  }}
                  className={`px-2 py-1 border text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
                    liveFullRender
                      ? 'border-stone-950 bg-stone-950 text-white hover:bg-stone-800'
                      : 'border-stone-300 bg-white text-stone-700 hover:border-stone-950'
                  }`}
                  title="60 FPS sıfır kumlanmalı canlı Full Render kalitesi (VSM yumuşak gölge + pencere yansıması + GTAO + Bloom)"
                >
                  <Sparkles className="w-3 h-3" />
                  <span className="hidden lg:inline">
                    Canlı Full Render: {liveFullRender ? 'Açık' : 'Kapalı'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => openRenderStudio({ roomId: activeRoomId, angle: 'eye', autoStart: true, defaultView: 'render' })}
                  className="px-2 py-1 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-stone-800 text-[10px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition"
                  title="Sadece seçili odayı göz hizasından Full V-Ray renderla"
                >
                  <Camera className="w-3 h-3" />
                  <span className="hidden md:inline">Bu Odayı Renderla</span>
                </button>
                {totalRoomCount > 1 && (
                  <button
                    type="button"
                    onClick={() => openRenderStudio({ roomId: 'all', angle: 'eye', autoStartAllRooms: true })}
                    className="px-2.5 py-1 border border-stone-950 bg-stone-950 hover:bg-stone-800 text-white text-[10px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition"
                    title={`Projede bulunan tüm ${totalRoomCount} odayı aynı anda V-Ray renderla`}
                  >
                    <Layers className="w-3 h-3" />
                    <span>Tüm Odaları Renderla ({totalRoomCount})</span>
                  </button>
                )}
              </div>

              {/* Clean Confirmation Popover for "Tümünü Sil / Baştan Başla" */}
              {roomBarResetOpen && (
                <div className="absolute left-2.5 top-full mt-1.5 w-[310px] max-w-[calc(100vw-24px)] bg-white border border-stone-300 shadow-2xl p-3 space-y-2.5 z-40 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-stone-950">Odaları Sil / Baştan Başla</span>
                    <button
                      type="button"
                      onClick={() => setRoomBarResetOpen(false)}
                      className="p-0.5 text-stone-400 hover:text-stone-950"
                      aria-label="Kapat"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-stone-600 leading-relaxed">
                    Şu an projede <strong className="text-stone-950">{totalRoomCount} oda</strong> ve{' '}
                    <strong className="text-stone-950">{project.objects.length} eşya</strong> var. Yanlışlıkla silerseniz{' '}
                    <strong className="text-stone-950">Geri Al</strong> ile hemen dönebilirsiniz.
                  </p>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={handleResetAllRooms}
                      className="w-full py-2 px-2.5 bg-red-700 hover:bg-red-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Tüm Odaları Sil &amp; Baştan Başla</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAllFurniture}
                      className="w-full py-2 px-2.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Sadece Tüm Eşyaları Temizle (Odalar Kalsın)</span>
                    </button>
                    {totalRoomCount > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteRoom(activeRoomId)}
                        className="w-full py-1.5 px-2.5 border border-red-200 hover:border-red-700 hover:bg-red-50 text-red-700 bg-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Sadece &ldquo;{activeRoomName}&rdquo; Odasını Sil</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Instant "+ Yeni Oda Ekle" Dropdown Popover */}
              {roomBarAddOpen && (
                <div className="absolute left-2.5 top-full mt-1.5 w-[310px] max-w-[calc(100vw-24px)] bg-white border border-stone-300 shadow-2xl p-3 space-y-2.5 z-40 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-stone-950">Projeye Yeni Oda Ekle</span>
                    <button
                      type="button"
                      onClick={() => setRoomBarAddOpen(false)}
                      className="p-0.5 text-stone-400 hover:text-stone-950"
                      aria-label="Kapat"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-mono uppercase text-stone-500">Oda Tipi</span>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { kind: 'bedroom' as RoomKind, lbl: 'Yatak Odası' },
                          { kind: 'kitchen' as RoomKind, lbl: 'Mutfak' },
                          { kind: 'living' as RoomKind, lbl: 'Oturma' },
                          { kind: 'office' as RoomKind, lbl: 'Çalışma' },
                          { kind: 'bathroom' as RoomKind, lbl: 'Banyo / WC' },
                          { kind: 'balcony' as RoomKind, lbl: 'Balkon' },
                        ] as const
                      ).map((r) => (
                        <button
                          key={r.kind}
                          type="button"
                          onClick={() => setRoomBarKind(r.kind)}
                          className={`py-1.5 px-1.5 border text-[10px] font-semibold truncate transition ${
                            roomBarKind === r.kind
                              ? 'border-stone-950 bg-stone-950 text-white'
                              : 'border-stone-200 bg-[#faf9f6] hover:border-stone-950 text-stone-800'
                          }`}
                        >
                          {r.lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[10px] font-mono uppercase text-stone-500">Hangi Duvara Eklensin?</span>
                    <WallCompassPicker
                      value={roomBarSide}
                      onChange={setRoomBarSide}
                      project={project}
                      centerLabel={mainRoomName}
                      compact
                    />
                  </div>

                  <label className="flex items-center gap-2 text-[11px] text-stone-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={roomBarEmpty}
                      onChange={(e) => setRoomBarEmpty(e.target.checked)}
                      className="accent-stone-950"
                    />
                    <span>Boş oda aç (Pinterest Foto 3B / sıfırdan tasarım)</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      handleAttachAdjacentRoom({
                        parentRoomId: 'main',
                        side: roomBarSide,
                        roomKind: roomBarKind,
                        passageStyle: roomBarKind === 'kitchen' || roomBarKind === 'living' ? 'open_arch' : 'door',
                        autoFurnish: !roomBarEmpty,
                        focusInRoom: true,
                      });
                      setRoomBarAddOpen(false);
                    }}
                    className="w-full py-2 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{ROOM_KIND_LABELS[roomBarKind]} Ekle &amp; Odaklan</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 3D Canvas Sub-Container */}
          <div className="flex-1 min-h-0 relative overflow-hidden">
          {/* Desktop & Landscape Tablet Edge Collapse/Expand Handles (Item #4) */}
          {!tvPresentationMode && (
            <button
              type="button"
              onClick={() => setDesktopLeftOpen((v) => !v)}
              className="hidden lg:flex items-center gap-1 absolute top-1/2 -translate-y-1/2 left-0 z-20 px-1.5 py-3 bg-white/95 hover:bg-stone-950 text-stone-800 hover:text-white border border-l-0 border-stone-300 shadow-md transition"
              title={desktopLeftOpen ? 'Sol Paneli Gizle' : 'Sol Paneli Aç'}
              aria-label={desktopLeftOpen ? 'Sol Paneli Gizle' : 'Sol Paneli Aç'}
            >
              {desktopLeftOpen ? <PanelLeftClose className="w-3.5 h-3.5" /> : <PanelLeftOpen className="w-3.5 h-3.5" />}
            </button>
          )}
          {!tvPresentationMode && selection && (
            <button
              type="button"
              onClick={() => setRightPanelOpen((v) => !v)}
              className="hidden lg:flex items-center gap-1 absolute top-1/2 -translate-y-1/2 right-0 z-20 px-1.5 py-3 bg-white/95 hover:bg-stone-950 text-stone-800 hover:text-white border border-r-0 border-stone-300 shadow-md transition"
              title={rightPanelOpen ? 'Sağ Özellikler Panelini Gizle' : 'Sağ Özellikler Panelini Aç'}
              aria-label={rightPanelOpen ? 'Sağ Paneli Gizle' : 'Sağ Paneli Aç'}
            >
              {rightPanelOpen ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
            </button>
          )}
          <ArchViewport3D
            ref={viewportRef}
            project={project}
            cameraMode={cameraMode}
            dragAxis={dragAxis}
            showGrid={showGrid && !tvPresentationMode}
            showSunOrb={showSunOrb && !tvPresentationMode}
            showDoorArcs={showDoorArcs && !tvPresentationMode}
            fullRenderQuality={liveFullRender}
            autoRotate={autoRotate360}
            measureMode={measureMode && !tvPresentationMode}
            onMeasureCountChange={setMeasureCount}
            selection={tvPresentationMode ? null : selection}
            onSelect={(sel) => {
              if (!tvPresentationMode) {
                setSelection(sel);
                if (sel) setRightPanelOpen(true);
                if (sel?.type !== 'object') setDragAxis('xz');
              }
            }}
            onMoveObject={(id, x, z, y) =>
              setProject((prev) => ({
                ...prev,
                objects: prev.objects.map((o) =>
                  o.id === id ? { ...o, x, z, ...(typeof y === 'number' ? { y } : {}) } : o
                ),
              }))
            }
            onMoveObjectsBatch={(updates) =>
              setProject((prev) => {
                const map = new Map(updates.map((u) => [u.id, u]));
                return {
                  ...prev,
                  objects: prev.objects.map((o) => {
                    const u = map.get(o.id);
                    return u ? { ...o, x: u.x, z: u.z, ...(typeof u.y === 'number' ? { y: u.y } : {}) } : o;
                  }),
                };
              })
            }
            onExitWalkthrough={() => setCameraMode('free')}
            onWarningsChange={setWarnings}
            onLoadingChange={setLoadingCount}
            onToast={showToast}
          />

          {/* Mobile Camera Switcher */}
          {!tvPresentationMode && (
            <div className="md:hidden absolute top-3 left-3 flex items-center gap-1 bg-white/95 border border-stone-300 p-1 shadow-sm">
              {(
                [
                  { id: 'free', label: '3B' },
                  { id: 'plan', label: '2D' },
                  { id: 'inside', label: 'Gez' },
                ] as const
              ).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => (c.id === 'inside' ? enterDoorWalkthrough() : setCameraMode(c.id))}
                  className={`px-2.5 py-1.5 text-[11px] font-bold ${cameraMode === c.id ? 'bg-stone-950 text-white' : 'text-stone-700'}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}

          {loadingCount > 0 && (
            <div className="absolute top-3 left-3 hidden md:flex items-center gap-2 bg-white/95 border border-stone-200 px-3 py-1.5 text-xs font-semibold text-stone-800 shadow-sm pointer-events-none">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>3B modeller yükleniyor...</span>
            </div>
          )}

          {warnings.length > 0 && !tvPresentationMode && (
            <div className="absolute top-3 right-3 max-w-xs bg-amber-50 border border-amber-400 px-3 py-2 text-[11px] text-amber-950 shadow-sm flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                {warnings.map((w, i) => (
                  <p key={i}>{w}</p>
                ))}
              </div>
            </div>
          )}

          {/* Active Laser Tape Measure Floating HUD */}
          {!tvPresentationMode && (measureMode || measureCount > 0) && (
            <div className="absolute top-3 right-3 z-20 bg-white/95 border border-amber-700/60 shadow-lg px-2.5 py-1.5 flex items-center gap-2 text-[11px]">
              <Ruler className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span className="font-semibold text-stone-900 whitespace-nowrap">
                {measureMode
                  ? measureCount > 0
                    ? `Lazer Metre · ${measureCount} ölçüm`
                    : 'Lazer Metre: 2 nokta seçin'
                  : `${measureCount} ölçüm`}
              </span>
              {measureCount > 0 && (
                <button
                  type="button"
                  onClick={() => viewportRef.current?.clearMeasurements()}
                  className="px-2 py-0.5 border border-stone-300 hover:border-stone-950 text-[10px] font-semibold text-stone-800 whitespace-nowrap"
                >
                  Temizle
                </button>
              )}
              {measureMode && (
                <button
                  type="button"
                  onClick={() => setMeasureMode(false)}
                  className="px-2 py-0.5 bg-stone-950 text-white text-[10px] font-bold whitespace-nowrap"
                >
                  Bitir
                </button>
              )}
            </div>
          )}

          {toastMsg && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-stone-950 text-white px-3.5 py-2 text-xs font-medium shadow-lg max-w-[92vw] flex items-center gap-3 z-40">
              <span className="truncate">{toastMsg}</span>
              {toastCanUndo && undoSnapshotRef.current && (
                <button
                  type="button"
                  onClick={handleUndoLastDestructive}
                  className="px-2.5 py-0.5 bg-white hover:bg-stone-200 text-stone-950 text-[11px] font-bold whitespace-nowrap shrink-0 transition"
                >
                  Geri Al
                </button>
              )}
            </div>
          )}

          {/* TV / Showroom Full-Screen Presentation Floating Remote Bar */}
          {tvPresentationMode && (
            <div className="absolute bottom-5 left-1/2 -translate-x-1/2 bg-white/95 border border-stone-300 shadow-2xl px-3 py-2 flex flex-wrap items-center justify-center gap-2 text-xs z-40 max-w-[95vw]">
              <span className="font-display font-bold text-stone-950 px-1.5 hidden sm:inline">
                MekanAR · {project.widthM.toFixed(1)}×{project.depthM.toFixed(1)} m
              </span>
              <span className="h-4 w-px bg-stone-300 hidden sm:inline-block" />
              <button
                type="button"
                onClick={() => setCameraMode('free')}
                className={`px-3 py-1.5 font-semibold border ${cameraMode === 'free' ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'}`}
              >
                3B
              </button>
              <button
                type="button"
                onClick={() => {
                  setAutoRotate360(false);
                  setCameraMode('plan');
                }}
                className={`px-3 py-1.5 font-semibold border ${cameraMode === 'plan' ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'}`}
              >
                2D Plan
              </button>
              <button
                type="button"
                onClick={enterDoorWalkthrough}
                className={`px-3 py-1.5 font-semibold border ${cameraMode === 'inside' ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'}`}
              >
                Kapıdan Gez
              </button>
              <button
                type="button"
                onClick={() => {
                  setCameraMode('free');
                  setAutoRotate360((v) => !v);
                }}
                className={`px-3 py-1.5 font-semibold border flex items-center gap-1 ${autoRotate360 ? 'border-amber-600 bg-amber-600 text-white' : 'border-stone-200 bg-white'}`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${autoRotate360 ? 'animate-spin' : ''}`} />
                <span>360° Tur</span>
              </button>
              <button
                type="button"
                onClick={() => setSunPlaying((v) => !v)}
                className={`px-3 py-1.5 font-semibold border flex items-center gap-1 ${sunPlaying ? 'border-amber-600 bg-amber-600 text-white' : 'border-stone-200 bg-white'}`}
              >
                {sunPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>Güneş</span>
              </button>
              <button
                type="button"
                onClick={toggleTvPresentationMode}
                className="px-3 py-1.5 bg-stone-950 text-white font-semibold flex items-center gap-1"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Çık</span>
              </button>
            </div>
          )}

          {/* Smart Next-Step Floating V-Ray Card after Foto 3B builds a room (prevents mistaking raw 3B draft for final quality!) */}
          {!tvPresentationMode && vrayReadyHint && cameraMode !== 'inside' && (
            <div className="absolute bottom-4 right-4 z-20 max-w-xs bg-white/95 backdrop-blur border border-stone-950 shadow-2xl p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                    3B Taslak Hazır · {vrayReadyHint.itemCount} Parça
                  </p>
                  <p className="text-xs font-bold text-stone-950 leading-snug mt-0.5">
                    Fotoğrafa birebir fotogerçekçi V-Ray Render almak ister misiniz?
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setVrayReadyHint(null)}
                  className="p-0.5 text-stone-400 hover:text-stone-950 shrink-0"
                  aria-label="Kapat"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    const h = vrayReadyHint;
                    setVrayReadyHint(null);
                    openRenderStudio({
                      roomId: h.roomId || 'main',
                      angle: 'eye',
                      referencePhoto: {
                        id: h.photoId,
                        label: `Foto ${h.photoIndex}`,
                        dataUrl: h.photoDataUrl,
                      },
                      autoStart: true,
                    });
                  }}
                  className="flex-1 py-2 px-3 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Birebir V-Ray Render Al (~10 sn)</span>
                </button>
              </div>
            </div>
          )}

          {/* First-Person Walkthrough Controls HUD (Touch/iPad/TV-Remote + Keyboard Friendly!) */}
          {!tvPresentationMode && cameraMode === 'inside' ? (
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-white/95 border border-stone-300 shadow-lg px-2.5 sm:px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] flex flex-wrap items-center justify-center gap-2 text-xs max-w-[96vw]">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => viewportRef.current?.turnLook(22)}
                  className="p-2 border border-stone-300 hover:border-stone-950 bg-[#faf9f6]"
                  title="Sola Bak"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => viewportRef.current?.walkStep(0, -0.45)}
                  className="p-2 border border-stone-300 hover:border-stone-950 bg-[#faf9f6]"
                  title="Sola Adım (A)"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => viewportRef.current?.walkStep(0.55, 0)}
                  className="p-2 border border-stone-300 hover:border-stone-950 bg-[#faf9f6]"
                  title="İleri Yürü (W / Tekerlek)"
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => viewportRef.current?.walkStep(-0.55, 0)}
                  className="p-2 border border-stone-300 hover:border-stone-950 bg-[#faf9f6]"
                  title="Geri Adım (S)"
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => viewportRef.current?.walkStep(0, 0.45)}
                  className="p-2 border border-stone-300 hover:border-stone-950 bg-[#faf9f6]"
                  title="Sağa Adım (D)"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => viewportRef.current?.turnLook(-22)}
                  className="p-2 border border-stone-300 hover:border-stone-950 bg-[#faf9f6]"
                  title="Sağa Bak"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>
              </div>
              <span className="text-[11px] text-stone-600 hidden lg:inline whitespace-nowrap">
                Boş alan sürükle: Bak · Ürüne tıkla/sürükle: Taşı &amp; Düzenle · <strong className="font-mono text-stone-900">WASD</strong>: Yürü
              </span>
              <button
                type="button"
                onClick={() => viewportRef.current?.enterFromDoor()}
                className="px-2.5 py-1.5 border border-stone-300 hover:border-stone-950 bg-[#faf9f6] text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
              >
                <DoorOpen className="w-3.5 h-3.5" />
                <span>Kapıdan Gir</span>
              </button>
              <button
                type="button"
                onClick={() => setCameraMode('free')}
                className="px-2.5 py-1.5 bg-stone-950 text-white text-[11px] font-semibold whitespace-nowrap"
              >
                3B
              </button>
            </div>
          ) : (
            !tvPresentationMode &&
            !selection && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-white/92 border border-stone-200 px-3.5 py-1.5 text-[11px] text-stone-700 shadow-sm pointer-events-none whitespace-nowrap hidden sm:block">
                Düzenlemek için odada herhangi bir duvara, zemine, pencereye, kapıya veya eşyaya tıklayın
              </div>
            )
          )}
          </div>
        </main>

        {/* Right Contextual Inspector: Collapsible Side Panel on Desktop/Landscape Tablet; Clean Bottom Sheet on Phone/Portrait Tablet! */}
        {!tvPresentationMode && selection && rightPanelOpen && (
          <aside className="fixed inset-x-0 bottom-0 max-h-[48dvh] border-t-2 border-stone-950 shadow-2xl pb-[env(safe-area-inset-bottom)] lg:static lg:inset-auto lg:max-h-none lg:border-t-0 lg:border-l lg:border-stone-200 lg:shadow-none lg:pb-0 lg:w-[276px] xl:w-[306px] 2xl:w-[348px] bg-white shrink-0 flex flex-col z-30">
            <SelectionInspector
              project={project}
              selection={selection}
              onClose={() => setSelection(null)}
              onSelect={setSelection}
              onUpdateProject={setProject}
              onAddWindow={(w, k) => addWindowOnWall(w, k)}
              onAddDoor={(w, k) => addDoorOnWall(w, k)}
              onToggleCove={toggleCurtainCove}
              onAddWallZone={(w, pat, hex) => addWallZoneOnWall(w, pat, hex)}
              onAddTvOnWall={(w) =>
                spawnParametricObject({
                  kind: 'wall_tv',
                  name: 'Duvar OLED TV (65")',
                  category: 'Televizyon',
                  wM: 1.45,
                  dM: 0.06,
                  hM: 0.84,
                  yM: 1.15,
                  mount: 'wall',
                  c1: '#18181b',
                  c2: '#0b0c10',
                  wall: w,
                })
              }
              onSnapObjectToWall={snapObjectToWall}
              onNudgeObject={(objId, fwdM, rightM) => viewportRef.current?.nudgeObjectRelative(objId, fwdM, rightM)}
              onNudgeObjectVertical={(objId, deltaYM) => viewportRef.current?.nudgeObjectVertical(objId, deltaYM)}
              onSetObjectElevation={(objId, targetYM) => viewportRef.current?.setObjectElevation(objId, targetYM)}
              onSnapObjectToSurface={(objId) => viewportRef.current?.snapObjectToSurface(objId)}
              dragAxis={dragAxis}
              onDragAxisChange={setDragAxis}
              onMoveOpeningToWall={moveOpeningToWall}
              onDuplicateObject={duplicateObject}
              onAttachRoom={(parentRoomId, side, roomKind) =>
                handleAttachAdjacentRoom({ parentRoomId, side, roomKind, autoFurnish: true })
              }
              onDeleteRoom={handleDeleteRoom}
              onClearRoomFurniture={handleClearRoomFurniture}
              onSaveToCatalog={handleSaveObjectToCatalog}
              onToast={showToast}
            />
          </aside>
        )}
      </div>

      {/* Clean 3-Card First-Visit Welcome Chooser (Instant Clarity: Photo / Room Plan / Saved Projects) */}
      {welcomeModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="w-full max-w-3xl bg-white border border-stone-300 shadow-2xl overflow-hidden">
            <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between gap-4">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-stone-500">
                  MekanAR · Mimari 3B Stüdyo
                </p>
                <h2 className="font-display text-lg sm:text-xl font-extrabold text-stone-950 tracking-tight mt-0.5">
                  Nasıl başlamak istersiniz?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setWelcomeModalOpen(false)}
                className="px-3 py-1.5 border border-stone-300 hover:border-stone-950 text-xs font-semibold text-stone-800 whitespace-nowrap transition"
              >
                Mevcut Odaya Geç
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
              <button
                type="button"
                onClick={() => {
                  setWelcomeModalOpen(false);
                  setActiveTab('pinterest');
                  setDesktopLeftOpen(true);
                  setMobileSidebarOpen(true);
                }}
                className="p-6 text-left hover:bg-[#faf9f6] flex flex-col justify-between gap-6 group transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-stone-400">01</span>
                  <Sparkles className="w-5 h-5 text-stone-950" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-bold text-stone-950">Fotoğraftan Oda Kur</h3>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    Pinterest veya oda fotoğrafı yükleyin; 15 saniyede 3B kurup birebir V-Ray Render alın.
                  </p>
                </div>
                <span className="text-[11px] font-bold text-stone-950 group-hover:underline">
                  Foto 3B&apos;yi Aç →
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setWelcomeModalOpen(false);
                  setActiveTab('room');
                  setOpenRoomSection('dims');
                  setDesktopLeftOpen(true);
                  setMobileSidebarOpen(true);
                }}
                className="p-6 text-left hover:bg-[#faf9f6] flex flex-col justify-between gap-6 group transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-stone-400">02</span>
                  <Home className="w-5 h-5 text-stone-950" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-bold text-stone-950">Hazır Oda / Daire Planı</h3>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    Tek oda, 1+1, 2+1 veya 3+1 planından başlayıp boya, parke ve mobilyaları kendiniz seçin.
                  </p>
                </div>
                <span className="text-[11px] font-bold text-stone-950 group-hover:underline">
                  Oda Planını Seç →
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setWelcomeModalOpen(false);
                  setClientModalOpen(true);
                }}
                className="p-6 text-left hover:bg-[#faf9f6] flex flex-col justify-between gap-6 group transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-stone-400">03</span>
                  <Users className="w-5 h-5 text-stone-950" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="font-display text-base font-bold text-stone-950">Kayıtlı Müşteri Projeleri</h3>
                  <p className="text-xs text-stone-600 leading-relaxed">
                    {clientProjects.length > 0
                      ? `${clientProjects.length} kayıtlı müşteri odanız hazır — kaldığınız yerden devam edin.`
                      : 'Her müşteri için ayrı oda projesi açıp otomatik kaydedin ve PDF sunum alın.'}
                  </p>
                </div>
                <span className="text-[11px] font-bold text-stone-950 group-hover:underline">
                  Projeleri Aç →
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Project Picker & Auto-Save Manager Modal (with R2 Cloud Sync) */}
      <ClientProjectModal
        open={clientModalOpen}
        clients={clientProjects}
        activeClientId={activeClientId}
        hasUnsavedWork={!activeClientId && (project.objects.length > 0 || (project.adjacentRooms?.length || 0) > 0)}
        cloudConfigured={cloudConfigured}
        cloudSyncing={cloudSyncing}
        cloudOnlyProjects={cloudOnlyProjects}
        onRefreshCloud={() => void refreshCloudProjects(false)}
        onOpenCloudProject={(id) => void handleOpenCloudProject(id)}
        onClose={() => setClientModalOpen(false)}
        onSelectClient={handleSelectClient}
        onCreateClient={handleCreateClient}
        onRenameClient={handleRenameClient}
        onDuplicateClient={handleDuplicateClient}
        onDeleteClient={handleDeleteClient}
      />

      {/* Photoreal V-Ray Render Studio Modal (Gemini Prompt, Full Catalog Product Memory, Per-Room, Multi-Room Batch, Before/After Slider) */}
      <RenderStudioModal
        open={renderModalOpen}
        project={project}
        catalogProducts={catalog}
        launchOpts={renderLaunchOpts}
        history={renderHistory}
        onAddRender={(item) => setRenderHistory((prev) => [item, ...prev])}
        onDeleteRender={(id) => setRenderHistory((prev) => prev.filter((r) => r.id !== id))}
        onFocusRoom={(roomId, angle) => {
          setCameraMode('free');
          viewportRef.current?.focusRoom(roomId, angle);
        }}
        onResetHouseCamera={() => {
          setCameraMode('free');
          viewportRef.current?.resetCamera('free');
        }}
        onCaptureViewport={() => viewportRef.current?.captureSnapshot(true) || null}
        getPathTraceContext={() => viewportRef.current?.getPathTraceContext() || null}
        getVisibleScreenBoxes={() => viewportRef.current?.getVisibleScreenBoxes() || {}}
        onOpen3dsMaxExport={() => setExport3dsMaxOpen(true)}
        onClose={() => setRenderModalOpen(false)}
        onToast={showToast}
      />

      {/* Autodesk 3ds Max / V-Ray / Corona 3D Scene Exporter Modal (.ZIP, .GLB, .OBJ/.MTL, MaxScript .MS) */}
      <Export3dsMaxModal
        open={export3dsMaxOpen}
        project={project}
        latestRenderDataUrl={renderHistory[0]?.renderImageDataUrl || null}
        getExportContext={() => viewportRef.current?.getExportContext() || null}
        onClose={() => setExport3dsMaxOpen(false)}
        onToast={showToast}
      />

      {/* 1-Click Client Presentation, Multi-Room V-Ray PDF, Editable Budget Quote & Live 3D Share Link Modal */}
      <ClientReportModal
        open={clientReportOpen}
        project={project}
        clientName={activeClient?.clientName || null}
        renderHistory={renderHistory}
        onCaptureViewport={() => viewportRef.current?.captureSnapshot(true) || null}
        onClose={() => setClientReportOpen(false)}
        onToast={showToast}
      />
    </div>
  );
};

export default ArchitecturalStudioPage;
