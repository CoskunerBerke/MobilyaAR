import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Aperture,
  Box,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Columns,
  Database,
  Download,
  Eye,
  Home,
  Image as ImageIcon,
  KeyRound,
  Layers,
  LayoutGrid,
  Loader2,
  Lock,
  Moon,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  X,
} from 'lucide-react';
import type { Product } from '../lib/products';
import { PRODUCTS } from '../lib/products';
import {
  PATH_TRACE_QUALITIES,
  captureCleanVrayBaseFrame,
  isPathTracingSupported,
  renderPathTracedScene,
  type PathTraceContext,
  type StudioLightingPreset,
} from './pathTraceRender';
import type { ArchScreenBox } from './ArchViewport3D';
import {
  fetchPinterestConfig,
  generatePhotorealRender,
  getSavedGeminiKey,
  isGeminiQuotaZeroError,
  saveGeminiKey,
  type PhotorealRenderSettings,
  type PinterestServerConfig,
  type RenderCameraLensMode,
  type RenderDecorDensityMode,
  type RenderFloorFinishMode,
  type RenderWallFinishMode,
  type RenderWindowViewMode,
} from './pinterestClient';
import {
  collectRoomProductMemory,
  getAllCatalogMemoryEntries,
  type RoomProductMemoryItem,
} from './productRenderMemory';
import { getMainRoomName, type ArchRoomProject } from './types';

export interface StudioRenderItem {
  id: string;
  label: string;
  roomId: string;
  angle: 'current' | 'corner' | 'eye';
  presetId: string;
  presetLabel: string;
  userPrompt?: string;
  productMemoryCount?: number;
  /** 'raytrace' = exact-geometry path-traced render of the live 3D scene; 'gemini' = generative AI restyle */
  engine?: 'raytrace' | 'gemini';
  samples?: number;
  snapshotDataUrl: string;
  renderImageDataUrl: string;
  referencePhotoUrl?: string;
  referencePhotoLabel?: string;
  model: string;
  createdAt: string;
}

export interface RenderStudioLaunchOpts {
  roomId?: string;
  angle?: 'current' | 'corner' | 'eye';
  referencePhoto?: { id: string; label: string; dataUrl: string } | null;
  initialPrompt?: string;
  autoStart?: boolean;
  /** When true, immediately launches simultaneous parallel V-Ray rendering for ALL rooms in the project */
  autoStartAllRooms?: boolean;
  /** Initial preview layout when a render completes (defaults to full-bleed 'render' view) */
  defaultView?: 'render' | 'split';
}

interface Props {
  open: boolean;
  project: ArchRoomProject;
  catalogProducts?: Product[];
  launchOpts: RenderStudioLaunchOpts | null;
  history: StudioRenderItem[];
  onAddRender: (item: StudioRenderItem) => void;
  onDeleteRender: (id: string) => void;
  onFocusRoom: (roomId: string, angle: 'corner' | 'eye') => void;
  onResetHouseCamera?: () => void;
  onCaptureViewport: () => string | null;
  getPathTraceContext?: () => (PathTraceContext & { aspect: number }) | null;
  getVisibleScreenBoxes?: () => Record<string, ArchScreenBox>;
  onOpen3dsMaxExport?: () => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const RENDER_PRESETS = [
  {
    id: 'daylight',
    label: 'Doğal Gün Işığı',
    short: 'Gün Işığı',
    note: 'Architectural Digest bright natural daylight streaming through tall windows, crisp soft V-Ray global illumination, authentic walnut/oak wood grain, lush velvet falloff sheen, realistic soft contact shadows.',
    icon: Sun,
  },
  {
    id: 'golden',
    label: 'Altın Saat',
    short: 'Altın Saat',
    note: 'Warm late-afternoon golden hour sunlight casting long dramatic warm sunbeams across the chevron parquet floor, glowing walnut and champagne-brass accents, Architectural Digest photography.',
    icon: Sunset,
  },
  {
    id: 'evening',
    label: 'Gece & Gizli LED',
    short: 'Gece LED',
    note: 'Luxury evening interior photography, glowing warm 2700K recessed ceiling LED coves, soft architectural accent lamps, deep moody twilight sky outside windows, rich velvety shadows.',
    icon: Moon,
  },
  {
    id: 'studio',
    label: 'Stüdyo Nötr',
    short: 'Stüdyo',
    note: 'Clean neutral V-Ray architectural studio presentation lighting, razor-sharp 1:1 catalog material and color accuracy, balanced soft shadows, neutral white balance for client catalog presentation.',
    icon: Sparkles,
  },
] as const;

interface QuickPromptPreset {
  id: string;
  label: string;
  prompt: string;
  lightingId: string;
  windowView: RenderWindowViewMode;
  wallFinish: RenderWallFinishMode;
  floorFinish: RenderFloorFinishMode;
  decorDensity: RenderDecorDensityMode;
}

const QUICK_PROMPT_PRESETS: QuickPromptPreset[] = [
  {
    id: 'locked_vray',
    label: 'Birebir V-Ray (Kilitli)',
    prompt:
      'Sahnedeki tüm mobilyaların, duvarların ve pencerelerin yerini, açısını ve oranını birebir koru; ekstra eşya ekleme veya yer değiştirme. Yalnızca ışık fiziğini gerçek V-Ray doğal gün ışığına, koltuk ve minderlerin köşelerini yumuşak dolgun kadife kıvrımlarına, hazeran örgü, ceviz ahşap ve metal dokuları fotogerçekçi dergi kalitesine yükselt.',
    lightingId: 'daylight',
    windowView: 'auto',
    wallFinish: 'preserve',
    floorFinish: 'preserve',
    decorDensity: 'minimal',
  },
  {
    id: 'paris_vray',
    label: 'Paris Balkon & V-Ray',
    prompt:
      'Mevcut koltukların ve eşyaların yerini birebir koruyarak pencereden güneşli Paris Haussmann taş apartman ve balkon manzarası ver. Duvarlar sıcak kireç sıva, zemin doğal balıksırtı ceviz parke olsun. Tüm kadife, hazeran, pilise ve ahşap detaylar fotogerçekçi V-Ray kalitesinde çıksın.',
    lightingId: 'daylight',
    windowView: 'paris_balcony',
    wallFinish: 'lime_plaster',
    floorFinish: 'chevron_walnut',
    decorDensity: 'minimal',
  },
  {
    id: 'golden_luxury',
    label: 'Altın Saat Sıcak Işık',
    prompt:
      'Mevcut eşya yerleşimini bozmadan ikindi altın saat güneşini pencereden eğik açı ile parkeye ve koltukların kadife dokularına yansıt. Sıcak, derin ve dergi kapağı kalitesinde lüks salon atmosferi oluştur.',
    lightingId: 'golden',
    windowView: 'auto',
    wallFinish: 'preserve',
    floorFinish: 'preserve',
    decorDensity: 'minimal',
  },
  {
    id: 'marble_rug_styling',
    label: 'Mermer Sehpa & Halı',
    prompt:
      'Mevcut koltukların yerini ve tasarımını birebir koruyarak ortaya yuvarlak traverten mermer orta sehpa, altına açık krem dokuma ipek-yün halı ve pencere kenarına ince keten tül perde ekle. Doğal gün ışığı ile V-Ray kalitesinde renderla.',
    lightingId: 'daylight',
    windowView: 'paris_balcony',
    wallFinish: 'lime_plaster',
    floorFinish: 'chevron_walnut',
    decorDensity: 'editorial',
  },
  {
    id: 'boiserie_classic',
    label: 'Fransız Çıta & Boğaz',
    prompt:
      'Eşyaların konumunu koruyarak duvarlara zarif klasik Fransız çıta (boiserie) uygula, pencereden ferah İstanbul Boğazı deniz manzarası ve kenarlara ince keten tül ekle.',
    lightingId: 'daylight',
    windowView: 'bosphorus',
    wallFinish: 'french_boiserie',
    floorFinish: 'chevron_walnut',
    decorDensity: 'balanced',
  },
  {
    id: 'night_cove_led',
    label: 'Gece & 2700K Gizli LED',
    prompt:
      'Eşyaların yerini birebir koru. Akşam saatinde pencereden yumuşak bokeh şehir ışıkları gözüksün, tavan bandından sıcak 2700K gizli LED ışığı duvarlara süzülsün, pirinç ve ceviz yüzeylerde yumuşak gece yansımaları oluşsun.',
    lightingId: 'evening',
    windowView: 'city_night',
    wallFinish: 'preserve',
    floorFinish: 'preserve',
    decorDensity: 'minimal',
  },
];

const WINDOW_VIEW_OPTIONS: Array<{ id: RenderWindowViewMode; label: string }> = [
  { id: 'auto', label: 'Otomatik' },
  { id: 'paris_balcony', label: 'Paris Balkon' },
  { id: 'bosphorus', label: 'Boğaz / Deniz' },
  { id: 'garden', label: 'Yeşil Bahçe' },
  { id: 'city_night', label: 'Gece Şehir' },
  { id: 'sheer_studio', label: 'Keten Tül' },
];

const WALL_FINISH_OPTIONS: Array<{ id: RenderWallFinishMode; label: string }> = [
  { id: 'preserve', label: '3B’yi Koru' },
  { id: 'lime_plaster', label: 'Kireç Sıva' },
  { id: 'french_boiserie', label: 'Fransız Çıta' },
  { id: 'microcement_stone', label: 'Mikroçimento' },
];

const FLOOR_FINISH_OPTIONS: Array<{ id: RenderFloorFinishMode; label: string }> = [
  { id: 'preserve', label: '3B’yi Koru' },
  { id: 'chevron_walnut', label: 'Balıksırtı Ceviz' },
  { id: 'natural_oak', label: 'Doğal Meşe' },
  { id: 'travertine_marble', label: 'Traverten Taş' },
];

const LENS_OPTIONS: Array<{ id: RenderCameraLensMode; label: string }> = [
  { id: '24mm', label: '24mm Geniş' },
  { id: '35mm', label: '35mm Editoryal' },
  { id: '50mm', label: '50mm Detay' },
];

const DECOR_OPTIONS: Array<{ id: RenderDecorDensityMode; label: string }> = [
  { id: 'minimal', label: 'Sade (Birebir)' },
  { id: 'balanced', label: 'Dengeli Lüks' },
  { id: 'editorial', label: 'Dergi Çekimi' },
];

export const RenderStudioModal: React.FC<Props> = ({
  open,
  project,
  catalogProducts = PRODUCTS,
  launchOpts,
  history,
  onAddRender,
  onDeleteRender,
  onFocusRoom,
  onResetHouseCamera,
  onCaptureViewport,
  getPathTraceContext,
  getVisibleScreenBoxes,
  onOpen3dsMaxExport,
  onClose,
  onToast,
}) => {
  const rooms = useMemo(() => {
    const list = [
      {
        id: 'main',
        name: getMainRoomName(project),
        dims: `${project.widthM.toFixed(1)}×${project.depthM.toFixed(1)} m`,
      },
    ];
    for (const r of project.adjacentRooms || []) {
      list.push({
        id: r.id,
        name: r.name,
        dims: `${r.widthM.toFixed(1)}×${r.depthM.toFixed(1)} m`,
      });
    }
    return list;
  }, [project.mainRoomName, project.widthM, project.depthM, project.adjacentRooms]);

  const [targetRoomId, setTargetRoomId] = useState<string>('current');
  const [cameraAngle, setCameraAngle] = useState<'corner' | 'eye'>('eye');
  const [usePinterestTransfer, setUsePinterestTransfer] = useState<boolean>(true);
  const [presetId, setPresetId] = useState<string>('daylight');
  const [userPrompt, setUserPrompt] = useState<string>(QUICK_PROMPT_PRESETS[0].prompt);
  const [windowView, setWindowView] = useState<RenderWindowViewMode>('auto');
  const [cameraLens, setCameraLens] = useState<RenderCameraLensMode>('24mm');
  const [wallFinish, setWallFinish] = useState<RenderWallFinishMode>('preserve');
  const [floorFinish, setFloorFinish] = useState<RenderFloorFinishMode>('preserve');
  const [decorDensity, setDecorDensity] = useState<RenderDecorDensityMode>('minimal');
  const [useProductMemory, setUseProductMemory] = useState<boolean>(true);
  const [layoutLock, setLayoutLock] = useState<boolean>(true);
  const ptSupported = useMemo(() => isPathTracingSupported() && Boolean(getPathTraceContext), [getPathTraceContext]);
  // Default to fast (~10s) pixel-locked Cloud V-Ray Render; instant offline 3D Studio Render (~2s) is one click away
  const [renderEngine, setRenderEngine] = useState<'raytrace' | 'gemini'>('gemini');
  const [ptQualityId, setPtQualityId] = useState<'draft' | 'balanced' | 'high'>('balanced');
  const [ptProgress, setPtProgress] = useState<{
    samples: number;
    target: number;
    phase: string;
    preview?: string;
    label: string;
  } | null>(null);
  const [busyPreviewUrl, setBusyPreviewUrl] = useState<string | null>(null);
  const ptAbortRef = useRef<AbortController | null>(null);
  const [polishBusy, setPolishBusy] = useState<boolean>(false);
  const [showAllCatalogMemory, setShowAllCatalogMemory] = useState<boolean>(false);
  const [showApiKeyPanel, setShowApiKeyPanel] = useState<boolean>(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState<string>(() => getSavedGeminiKey());
  const [serverConfig, setServerConfig] = useState<PinterestServerConfig | null>(null);

  const [roomMemoriesPreview, setRoomMemoriesPreview] = useState<RoomProductMemoryItem[]>([]);
  const [activeRenderId, setActiveRenderId] = useState<string | null>(null);
  const [compareMode, setCompareMode] = useState<'split' | 'render' | '3d' | 'ref' | 'grid'>('render');
  const [splitPct, setSplitPct] = useState<number>(52);
  const [busyMsg, setBusyMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [batchProgress, setBatchProgress] = useState<{ cur: number; total: number } | null>(null);
  const [batchStatuses, setBatchStatuses] = useState<
    Array<{ roomId: string; name: string; status: 'capturing' | 'rendering' | 'done' | 'error'; error?: string }>
  >([]);
  const [includeWholeHouseInBatch, setIncludeWholeHouseInBatch] = useState<boolean>(false);

  const sliderRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const autoStartConsumedRef = useRef<string | null>(null);

  const allCatalogMemories = useMemo(
    () => getAllCatalogMemoryEntries(catalogProducts),
    [catalogProducts]
  );

  // Sync Gemini server config when modal opens
  useEffect(() => {
    if (!open) return;
    let alive = true;
    fetchPinterestConfig().then((cfg) => {
      if (alive) setServerConfig(cfg);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  // Refresh placed room product memory preview whenever project or selected room changes
  useEffect(() => {
    if (!open) return;
    let alive = true;
    collectRoomProductMemory(project, catalogProducts, targetRoomId, false).then((items) => {
      if (alive) setRoomMemoriesPreview(items);
    });
    return () => {
      alive = false;
    };
  }, [open, project, catalogProducts, targetRoomId]);

  useEffect(() => {
    if (!open) {
      autoStartConsumedRef.current = null;
      return;
    }
    setErrorMsg(null);
    if (launchOpts?.autoStartAllRooms && rooms.length > 1) {
      setTargetRoomId('all');
    } else if (launchOpts?.roomId) {
      setTargetRoomId(launchOpts.roomId);
    } else {
      setTargetRoomId('current');
    }
    if (launchOpts?.angle === 'eye' || launchOpts?.angle === 'corner') {
      setCameraAngle(launchOpts.angle);
    }
    if (launchOpts?.referencePhoto) {
      setUsePinterestTransfer(true);
    }
    if (launchOpts?.initialPrompt !== undefined) {
      setUserPrompt(launchOpts.initialPrompt);
      if (launchOpts.initialPrompt.trim()) setRenderEngine('gemini');
    }
    if (history.length > 0 && !activeRenderId) {
      setActiveRenderId(history[0].id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, launchOpts]);

  const activeItem = useMemo(
    () => history.find((h) => h.id === activeRenderId) || history[0] || null,
    [history, activeRenderId]
  );

  const activePreset = useMemo(
    () => RENDER_PRESETS.find((p) => p.id === presetId) || RENDER_PRESETS[0],
    [presetId]
  );

  const applyQuickPreset = (qp: QuickPromptPreset) => {
    setUserPrompt(qp.prompt);
    setPresetId(qp.lightingId);
    setWindowView(qp.windowView);
    setWallFinish(qp.wallFinish);
    setFloorFinish(qp.floorFinish);
    setDecorDensity(qp.decorDensity);
    setLayoutLock(qp.decorDensity === 'minimal');
  };

  const handleSaveApiKey = () => {
    saveGeminiKey(geminiKeyInput);
    setShowApiKeyPanel(false);
    onToast(
      geminiKeyInput.trim()
        ? 'Kişisel Gemini API anahtarınız kaydedildi.'
        : 'Kişisel anahtar temizlendi; sunucu Gemini API bağlantısı kullanılacak.'
    );
  };

  const waitFrames = () =>
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 130)));
    });

  const buildRoomSummary = (roomId: string) => {
    if (roomId === 'house') {
      const names = rooms.map((r) => `${r.name} (${r.dims})`).join(', ');
      return `Multi-room architectural cutaway overview of ${rooms.length} connected rooms: ${names}, ceiling ${project.ceilingM.toFixed(2)}m, ${project.objects.length} total furniture items, sun hour ${project.sun.hour.toFixed(1)}.`;
    }
    const r = rooms.find((x) => x.id === roomId) || rooms[0];
    return `${r.name} (${r.dims}, ceiling ${project.ceilingM.toFixed(2)}m), ${project.windows.length} windows, ${project.doors.length} doors, ${project.curtainCoves.length} LED coves, ${project.objects.length} furniture items, sun hour ${project.sun.hour.toFixed(1)}.`;
  };

  /**
   * FAST physical multi-sample studio render of the live 3D scene (~1.5 – 3.5 seconds):
   * 16×–40× sub-pixel SSAA + stochastic soft area-sun penumbra + full-res GTAO + ACES grading.
   * 100% pixel-identical geometry & furniture coordinates — zero noise, zero grain, zero freeze.
   */
  const runPathTraceTarget = async (
    roomId: string,
    angle: 'current' | 'corner' | 'eye',
    label: string,
    autoSelect = true
  ): Promise<StudioRenderItem> => {
    if (!getPathTraceContext) throw new Error('Fiziksel stüdyo render bu görünümde desteklenmiyor.');
    if (roomId === 'house') {
      onResetHouseCamera?.();
      await waitFrames();
    } else if (roomId !== 'current' && (angle === 'corner' || angle === 'eye')) {
      onFocusRoom(roomId, angle);
      await waitFrames();
    }
    const snap = onCaptureViewport();
    const ctx = getPathTraceContext();
    if (!ctx || !snap) throw new Error('3B sahne yakalanamadı. Önce 3B görünümün yüklendiğinden emin olun.');

    const quality = PATH_TRACE_QUALITIES.find((q) => q.id === ptQualityId) || PATH_TRACE_QUALITIES[1];
    const abort = new AbortController();
    ptAbortRef.current = abort;
    setPtProgress({ samples: 0, target: quality.samples, phase: 'preparing', preview: snap, label });

    try {
      const out = await renderPathTracedScene(ctx, {
        quality,
        aspect: ctx.aspect,
        lightingPreset: (presetId as StudioLightingPreset) || 'daylight',
        signal: abort.signal,
        onProgress: (p) =>
          setPtProgress((prev) => ({
            samples: p.samples,
            target: p.targetSamples,
            phase: p.phase,
            preview: p.previewDataUrl || prev?.preview,
            label,
          })),
      });
      if (out.samples < 1) throw new Error('Render iptal edildi.');
      const item: StudioRenderItem = {
        id: `ren-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        label,
        roomId,
        angle,
        presetId: `studio-${quality.id}`,
        presetLabel: `Stüdyo 3B · ${quality.label}`,
        engine: 'raytrace',
        samples: out.samples,
        productMemoryCount: project.objects.length,
        snapshotDataUrl: snap,
        renderImageDataUrl: out.dataUrl,
        model: `Fiziksel 3B · ${out.samples}× SSAA · ${out.width}×${out.height}`,
        createdAt: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
      };
      onAddRender(item);
      if (autoSelect) {
        setActiveRenderId(item.id);
        setCompareMode(launchOpts?.defaultView || 'render');
      }
      return item;
    } finally {
      ptAbortRef.current = null;
      setPtProgress(null);
    }
  };

  /** One-click layout-locked Gemini V-Ray photorealism upgrade on top of any Physical Studio Render */
  const handleGeminiPolish = async (item: StudioRenderItem) => {
    if (polishBusy || busyMsg || ptProgress) return;
    setPolishBusy(true);
    setBusyPreviewUrl(item.renderImageDataUrl);
    setBusyMsg(`${item.label} · V-Ray Fotogerçekçi Yükseltme (Yerleşim %100 Kilitli · ~10 sn)...`);
    setErrorMsg(null);
    try {
      const screenBoxes = getVisibleScreenBoxes?.() || {};
      const collectedMemories = useProductMemory
        ? await collectRoomProductMemory(project, catalogProducts, item.roomId, false)
        : [];
      const res = await generatePhotorealRender({
        snapshotDataUrl: item.renderImageDataUrl,
        styleNote: activePreset.note,
        roomSummary: buildRoomSummary(item.roomId === 'current' ? 'main' : item.roomId),
        userPrompt: userPrompt.trim(),
        renderSettings: {
          windowView,
          cameraLens,
          wallFinish,
          floorFinish,
          decorDensity: 'minimal',
          useProductMemory,
          layoutLock: true,
        },
        productMemories: collectedMemories.map((m) => {
          const sb = screenBoxes[m.id];
          return {
            name: m.name,
            dimensionsCm: m.dimensionsCm,
            positionNoteEn: m.positionNoteEn,
            screenBoxEn: sb?.visible ? `x: ${sb.xMinPct}%-${sb.xMaxPct}%, y: ${sb.yMinPct}%-${sb.yMaxPct}%` : undefined,
            materialSpecEn: m.materialSpecEn,
          };
        }),
        geminiKey: getSavedGeminiKey(),
      });
      const polished: StudioRenderItem = {
        ...item,
        id: `ren-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        presetLabel: `V-Ray Kilitli · ${activePreset.short}`,
        engine: 'gemini',
        renderImageDataUrl: res.renderImageDataUrl,
        snapshotDataUrl: item.renderImageDataUrl,
        model: res.model,
        createdAt: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
      };
      onAddRender(polished);
      setActiveRenderId(polished.id);
      setCompareMode('split');
      onToast('V-Ray yükseltme hazır — Önce/Sonra kaydırıcı ile yerleşimi kontrol edin.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'V-Ray yükseltme yapılamadı.');
    } finally {
      setPolishBusy(false);
      setBusyMsg(null);
      setBusyPreviewUrl(null);
    }
  };

  const renderCapturedSnapshot = async (opts: {
    roomId: string;
    roomLabel: string;
    angle: 'current' | 'corner' | 'eye';
    snapshotDataUrl: string;
    screenBoxes?: Record<string, ArchScreenBox>;
    refPhoto?: { id: string; label: string; dataUrl: string } | null;
    autoSelect?: boolean;
  }): Promise<StudioRenderItem> => {
    const renderSettings: PhotorealRenderSettings = {
      windowView,
      cameraLens,
      wallFinish,
      floorFinish,
      decorDensity: layoutLock ? 'minimal' : decorDensity,
      useProductMemory,
      layoutLock,
    };

    // Only load external studio image dataURLs in creative mode; layoutLock mode keeps IMAGE 1 pure + text/box locked!
    const collectedMemories = useProductMemory
      ? await collectRoomProductMemory(project, catalogProducts, opts.roomId, !layoutLock)
      : [];

    const boxes = opts.screenBoxes || {};
    const transferRefUrl = usePinterestTransfer && opts.refPhoto?.dataUrl ? opts.refPhoto.dataUrl : undefined;
    const res = await generatePhotorealRender({
      snapshotDataUrl: opts.snapshotDataUrl,
      referencePhotoDataUrl: transferRefUrl,
      styleNote: activePreset.note,
      roomSummary: buildRoomSummary(opts.roomId === 'current' ? 'main' : opts.roomId),
      userPrompt: userPrompt.trim(),
      renderSettings,
      productMemories: collectedMemories.map((m) => {
        const sb = boxes[m.id];
        return {
          name: m.name,
          dimensionsCm: m.dimensionsCm,
          positionNoteEn: m.positionNoteEn,
          screenBoxEn: sb?.visible ? `x: ${sb.xMinPct}%-${sb.xMaxPct}%, y: ${sb.yMinPct}%-${sb.yMaxPct}%` : undefined,
          materialSpecEn: m.materialSpecEn,
          refImageDataUrl: layoutLock ? undefined : m.refImageDataUrl,
        };
      }),
      geminiKey: getSavedGeminiKey(),
    });

    const item: StudioRenderItem = {
      id: `ren-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: opts.roomLabel,
      roomId: opts.roomId,
      angle: opts.angle,
      presetId: activePreset.id,
      presetLabel: layoutLock ? `V-Ray Kilitli · ${activePreset.short}` : `V-Ray · ${activePreset.short}`,
      userPrompt: userPrompt.trim() || undefined,
      engine: 'gemini',
      productMemoryCount: collectedMemories.length,
      snapshotDataUrl: opts.snapshotDataUrl,
      renderImageDataUrl: res.renderImageDataUrl,
      referencePhotoUrl: opts.refPhoto?.dataUrl,
      referencePhotoLabel: opts.refPhoto?.label,
      model: res.model || 'gemini-3.1-flash-image',
      createdAt: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }),
    };
    onAddRender(item);
    if (opts.autoSelect !== false) {
      setActiveRenderId(item.id);
      setCompareMode(launchOpts?.defaultView || 'render');
      setSplitPct(50);
    }
    return item;
  };

  const renderSingleTarget = async (
    roomId: string,
    angle: 'current' | 'corner' | 'eye',
    refPhoto?: { id: string; label: string; dataUrl: string } | null
  ): Promise<StudioRenderItem | null> => {
    if (roomId === 'house') {
      onResetHouseCamera?.();
      await waitFrames();
    } else if (roomId !== 'current' && (angle === 'corner' || angle === 'eye')) {
      onFocusRoom(roomId, angle);
      await waitFrames();
    }

    const screenBoxes = getVisibleScreenBoxes?.() || {};

    // Stage 1 (~0.5s): Capture ultra-clean 8× SSAA + soft area-sun shadow physical base frame for Gemini!
    let snap: string | null = null;
    const ctx = getPathTraceContext?.();
    if (ctx) {
      try {
        snap = await captureCleanVrayBaseFrame(ctx, ctx.aspect, (presetId as StudioLightingPreset) || 'daylight');
      } catch {
        snap = onCaptureViewport();
      }
    } else {
      snap = onCaptureViewport();
    }
    if (!snap) {
      throw new Error('3B sahne görüntüsü yakalanamadı. Önce 3B görünümün yüklendiğinden emin olun.');
    }
    setBusyPreviewUrl(snap);

    const foundRoomName = rooms.find((r) => r.id === roomId)?.name || 'Oda';
    const roomLabel =
      roomId === 'house'
        ? `Tüm Ev (${rooms.length} Oda)`
        : roomId === 'current'
        ? refPhoto
          ? `${refPhoto.label} · 3B Sahne`
          : 'Mevcut 3B Açı'
        : refPhoto
        ? `${refPhoto.label} · ${foundRoomName}`
        : foundRoomName;

    return renderCapturedSnapshot({
      roomId,
      roomLabel,
      angle: roomId === 'house' ? 'corner' : angle,
      snapshotDataUrl: snap,
      screenBoxes,
      refPhoto,
      autoSelect: true,
    });
  };

  const handleRunSingleRender = async (
    overrideRoomId?: string,
    overrideAngle?: 'current' | 'corner' | 'eye'
  ) => {
    if (busyMsg || ptProgress) return;
    const activeRoomId = overrideRoomId || targetRoomId;
    if (activeRoomId === 'all') {
      await handleRunAllRoomsBatch(overrideAngle === 'corner' ? 'corner' : cameraAngle);
      return;
    }
    setErrorMsg(null);
    const chosenAngle: 'current' | 'corner' | 'eye' =
      overrideAngle || (activeRoomId === 'current' ? 'current' : activeRoomId === 'house' ? 'corner' : cameraAngle);
    const label =
      activeRoomId === 'house'
        ? `Tüm Ev (${rooms.length} Oda)`
        : activeRoomId === 'current'
        ? launchOpts?.referencePhoto
          ? launchOpts.referencePhoto.label
          : 'Mevcut 3B Açı'
        : rooms.find((r) => r.id === activeRoomId)?.name || 'Oda';
    const useRaytrace = renderEngine === 'raytrace' && ptSupported;
    if (!useRaytrace) {
      setBusyPreviewUrl(null);
      setBusyMsg(
        layoutLock
          ? `${label} · V-Ray Bulut Render (Yerleşim %100 Kilitli · ~10 sn)...`
          : `${label} · Gemini Yaratıcı V-Ray Render (~10 sn)...`
      );
    }
    try {
      if (useRaytrace) {
        await runPathTraceTarget(activeRoomId, chosenAngle, label);
        onToast(`${label} fiziksel 3B stüdyo renderı hazır!`);
      } else {
        await renderSingleTarget(activeRoomId, chosenAngle, launchOpts?.referencePhoto || null);
        onToast(`${label} V-Ray renderı hazır!`);
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Render üretilemedi.';
      setErrorMsg(
        isGeminiQuotaZeroError(raw)
          ? 'Gemini render servisi geçici olarak yoğun. Kısa süre sonra tekrar deneyebilir veya üstten kendi Gemini API anahtarınızı girebilirsiniz.'
          : raw
      );
      onToast('Render alınamadı.');
    } finally {
      setBusyMsg(null);
      setBusyPreviewUrl(null);
    }
  };

  const handleRunAllRoomsBatch = async (overrideAngle?: 'corner' | 'eye') => {
    if (busyMsg || ptProgress) return;
    const chosenAngle = overrideAngle || cameraAngle;

    // Real path-traced renders use the whole GPU: render rooms one after another (exact geometry, no moved furniture)
    if (renderEngine === 'raytrace' && ptSupported) {
      setErrorMsg(null);
      let done = 0;
      try {
        for (const r of rooms) {
          await runPathTraceTarget(r.id, chosenAngle, r.name, false);
          done++;
        }
        if (includeWholeHouseInBatch && rooms.length > 1) {
          await runPathTraceTarget('house', 'corner', `Tüm Ev (${rooms.length} Oda)`, false);
          done++;
        }
        setCompareMode(done >= 2 ? 'grid' : 'render');
        onToast(`${done} oda gerçek ışık hesaplı renderlandı!`);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Toplu render sırasında hata oluştu.');
        if (done > 0) setCompareMode('grid');
      }
      return;
    }
    const targets: Array<{ id: string; name: string; angle: 'corner' | 'eye' }> = rooms.map((r) => ({
      id: r.id,
      name: r.name,
      angle: chosenAngle,
    }));
    if (includeWholeHouseInBatch && rooms.length > 1) {
      targets.push({ id: 'house', name: `Tüm Ev (${rooms.length} Oda)`, angle: 'corner' });
    }

    setErrorMsg(null);
    setBatchProgress({ cur: 0, total: targets.length });
    setBatchStatuses(targets.map((t) => ({ roomId: t.id, name: t.name, status: 'capturing' })));
    setBusyMsg(`${targets.length} odanın 3B açıları yakalanıyor...`);

    const captured: Array<{
      id: string;
      name: string;
      angle: 'corner' | 'eye';
      snap: string;
      screenBoxes: Record<string, ArchScreenBox>;
    }> = [];
    try {
      for (let i = 0; i < targets.length; i++) {
        const tgt = targets[i];
        if (tgt.id === 'house') {
          onResetHouseCamera?.();
        } else {
          onFocusRoom(tgt.id, tgt.angle);
        }
        await waitFrames();
        const screenBoxes = getVisibleScreenBoxes?.() || {};
        let snap: string | null = null;
        const ctx = getPathTraceContext?.();
        if (ctx) {
          try {
            snap = await captureCleanVrayBaseFrame(ctx, ctx.aspect, (presetId as StudioLightingPreset) || 'daylight');
          } catch {
            snap = onCaptureViewport();
          }
        } else {
          snap = onCaptureViewport();
        }
        if (snap) {
          captured.push({ ...tgt, snap, screenBoxes });
          setBatchStatuses((prev) =>
            prev.map((row) => (row.roomId === tgt.id ? { ...row, status: 'rendering' } : row))
          );
        } else {
          setBatchStatuses((prev) =>
            prev.map((row) =>
              row.roomId === tgt.id ? { ...row, status: 'error', error: '3B görüntü yakalanamadı' } : row
            )
          );
        }
      }
      if (rooms.length > 1) {
        onResetHouseCamera?.();
      }
      if (captured.length === 0) {
        throw new Error('3B sahne görüntüleri yakalanamadı.');
      }

      let completedCount = 0;
      const producedItems: StudioRenderItem[] = [];
      const failedCaps: typeof captured = [];
      setBusyMsg(`${captured.length} oda aynı anda Gemini V-Ray renderlanıyor (0/${captured.length})...`);

      const runOne = async (cap: (typeof captured)[number], idx: number) => {
        const item = await renderCapturedSnapshot({
          roomId: cap.id,
          roomLabel: cap.name,
          angle: cap.angle,
          snapshotDataUrl: cap.snap,
          screenBoxes: cap.screenBoxes,
          refPhoto: idx === 0 && cap.id !== 'house' ? launchOpts?.referencePhoto || null : null,
          autoSelect: false,
        });
        completedCount++;
        producedItems.push(item);
        setBatchProgress({ cur: completedCount, total: captured.length });
        setBusyMsg(
          completedCount < captured.length
            ? `${captured.length} oda aynı anda Gemini V-Ray renderlanıyor (${completedCount}/${captured.length})...`
            : `${completedCount}/${captured.length} oda tamamlandı!`
        );
        setBatchStatuses((prev) =>
          prev.map((row) => (row.roomId === cap.id ? { ...row, status: 'done' } : row))
        );
        return item;
      };

      const settled = await Promise.allSettled(captured.map((cap, idx) => runOne(cap, idx)));
      settled.forEach((res, idx) => {
        if (res.status === 'rejected') {
          failedCaps.push(captured[idx]);
        }
      });

      if (failedCaps.length > 0) {
        await new Promise((r) => setTimeout(r, 1200));
        for (const cap of failedCaps) {
          try {
            setBusyMsg(`${cap.name} yeniden deneniyor (${completedCount}/${captured.length})...`);
            await runOne(cap, 1);
          } catch (retryErr) {
            const msg = retryErr instanceof Error ? retryErr.message : 'Render alınamadı';
            setBatchStatuses((prev) =>
              prev.map((row) => (row.roomId === cap.id ? { ...row, status: 'error', error: msg } : row))
            );
          }
        }
      }

      if (producedItems.length > 0) {
        setActiveRenderId(producedItems[producedItems.length - 1].id);
        setCompareMode(producedItems.length >= 2 ? 'grid' : 'split');
        onToast(`${producedItems.length}/${captured.length} oda aynı anda fotogerçekçi renderlandı!`);
      }
      if (producedItems.length < captured.length) {
        setErrorMsg(
          `${producedItems.length}/${captured.length} oda tamamlandı. Tamamlanamayan odayı listeden tekil olarak tekrar deneyebilirsiniz.`
        );
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Toplu render sırasında hata oluştu.';
      setErrorMsg(raw);
      onToast('Toplu render sırasında hata oluştu.');
    } finally {
      setBusyMsg(null);
      setBatchProgress(null);
    }
  };

  useEffect(() => {
    if (!open || (!launchOpts?.autoStart && !launchOpts?.autoStartAllRooms)) return;
    const key = `${launchOpts.autoStartAllRooms ? 'batch' : launchOpts.roomId || 'current'}-${launchOpts.referencePhoto?.id || 'none'}-${launchOpts.initialPrompt || ''}`;
    if (autoStartConsumedRef.current === key) return;
    autoStartConsumedRef.current = key;
    const timer = setTimeout(() => {
      if (launchOpts.autoStartAllRooms && rooms.length > 1) {
        void handleRunAllRoomsBatch(launchOpts.angle === 'corner' ? 'corner' : 'eye');
      } else {
        void handleRunSingleRender(
          launchOpts.roomId || 'current',
          launchOpts.angle || (launchOpts.roomId && launchOpts.roomId !== 'current' ? 'eye' : 'current')
        );
      }
    }, 180);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, launchOpts]);

  const updateSliderFromClientX = (clientX: number) => {
    const el = sliderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(4, Math.min(96, ((clientX - rect.left) / Math.max(1, rect.width)) * 100));
    setSplitPct(pct);
  };

  const downloadImage = (dataUrl: string, name: string) => {
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9ğüşöçı]+/gi, '-')
      .replace(/^-+|-+$/g, '');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `mekanar-gemini-vray-${slug || 'oda'}.png`;
    a.click();
  };

  const downloadAllImages = () => {
    const uniqueLatest = history.slice(0, Math.max(rooms.length + 1, 6));
    uniqueLatest.forEach((item, idx) => {
      window.setTimeout(() => {
        downloadImage(item.renderImageDataUrl, `${item.label}-${item.presetLabel}`);
      }, idx * 240);
    });
    onToast(`${uniqueLatest.length} oda renderı indiriliyor...`);
  };

  if (!open) return null;

  const hasPersonalKey = Boolean(getSavedGeminiKey());
  const geminiConnected = Boolean(hasPersonalKey || serverConfig?.geminiConfigured !== false);
  const refAttachedCount = roomMemoriesPreview.filter((m) => Boolean(m.refImageUrl)).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
      onClick={() => {
        if (!busyMsg && !ptProgress) onClose();
      }}
    >
      <div
        className="w-full max-w-[1380px] max-h-[94dvh] bg-white border border-stone-300 shadow-2xl flex flex-col overflow-hidden text-stone-950"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Architectural Header Bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-stone-200 bg-[#0d0d0c] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-3">
            <div className="w-8 h-8 border border-white/25 bg-white/5 flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4 text-[#e0c09a]" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#e0c09a] truncate">
                MekanAR · Gemini API V-Ray Render Stüdyosu
              </p>
              <h2 className="font-display text-sm sm:text-base font-extrabold truncate">
                Prompt Kontrollü &amp; Tam Katalog Ürün Hafızalı V-Ray Render
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowApiKeyPanel((v) => !v)}
              className={`px-2.5 py-1.5 border text-[11px] font-mono inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                showApiKeyPanel
                  ? 'border-white bg-white text-stone-950 font-bold'
                  : 'border-white/25 text-stone-200 hover:border-white hover:text-white'
              }`}
              title="Gemini API bağlantı durumu ve isteğe bağlı kişisel API anahtarı"
            >
              <span
                className={`w-2 h-2 inline-block shrink-0 ${
                  geminiConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              <KeyRound className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">
                {hasPersonalKey
                  ? 'Kişisel Gemini API'
                  : geminiConnected
                  ? 'Gemini API Bağlı'
                  : 'API Anahtarı'}
              </span>
            </button>

            <button
              type="button"
              disabled={Boolean(busyMsg) || Boolean(ptProgress)}
              onClick={onClose}
              className="p-2 border border-white/20 hover:border-white text-white/80 hover:text-white disabled:opacity-40 transition shrink-0"
              aria-label="Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Optional Collapsible Gemini API Key Strip */}
        {showApiKeyPanel && (
          <div className="px-4 sm:px-6 py-2.5 bg-[#faf9f6] border-b border-stone-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="text-[11px] text-stone-700">
              <strong className="text-stone-950">Gemini API:</strong> Sunucu bağlantısı hazır (
              <span className="font-mono">{serverConfig?.imageModel || 'gemini-3.1-flash-image'}</span>
              ). Dilerseniz kendi Google AI Studio anahtarınızı da tanımlayabilirsiniz:
            </div>
            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <input
                type="password"
                value={geminiKeyInput}
                onChange={(e) => setGeminiKeyInput(e.target.value)}
                placeholder="AIza... (opsiyonel kişisel Gemini anahtarı)"
                className="flex-1 sm:w-64 px-2.5 py-1.5 bg-white border border-stone-300 text-xs font-mono text-stone-950 focus:outline-none focus:border-stone-950"
              />
              <button
                type="button"
                onClick={handleSaveApiKey}
                className="px-3 py-1.5 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold whitespace-nowrap shrink-0 transition"
              >
                Kaydet
              </button>
            </div>
          </div>
        )}

        {/* Body: Left Controls (5 cols) + Right Preview Stage (7 cols) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-y-auto lg:overflow-hidden">
          {/* Left Panel: Prompt, Product Memory, Full Scene Settings, Room Target & CTA */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-stone-200 bg-[#faf9f6] flex flex-col lg:min-h-0">
            <div className="flex-1 lg:overflow-y-auto p-4 sm:p-5 space-y-5">
              {/* Linked Pinterest Reference Card if opened from Foto 3B */}
              {launchOpts?.referencePhoto && (
                <div className="border border-stone-300 bg-white p-2.5 space-y-2">
                  <div className="flex items-center gap-2.5">
                    <img
                      src={launchOpts.referencePhoto.dataUrl}
                      alt={launchOpts.referencePhoto.label}
                      className="w-12 h-10 object-cover border border-stone-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-[10px] font-mono uppercase text-stone-500">Bağlı Referans Fotoğrafı</p>
                      <p className="text-xs font-bold text-stone-950 truncate">
                        {launchOpts.referencePhoto.label}
                      </p>
                    </div>
                  </div>
                  <label className="flex items-start gap-2 pt-1.5 border-t border-stone-200 cursor-pointer text-[11px] leading-snug text-stone-800">
                    <input
                      type="checkbox"
                      checked={usePinterestTransfer}
                      disabled={Boolean(busyMsg)}
                      onChange={(e) => setUsePinterestTransfer(e.target.checked)}
                      className="mt-0.5 accent-stone-950 shrink-0"
                    />
                    <span>
                      <strong className="text-stone-950">Birebir Referans Tasarım Aktarımı</strong> — fotoğrafın mobilya ve dokusunu 3B açıya aktarır
                    </span>
                  </label>
                </div>
              )}

              {/* 00 · RENDER MOTORU: Fast Pixel-Locked Cloud V-Ray (default, ~10s) vs Instant Offline Physical 3D Studio (~2s) */}
              <div className="space-y-2">
                <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500 font-semibold">
                  00 · Render Motoru
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(busyMsg) || Boolean(ptProgress)}
                    onClick={() => setRenderEngine('gemini')}
                    className={`p-2.5 border text-left transition ${
                      renderEngine === 'gemini'
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 bg-white text-stone-800 hover:border-stone-600'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="flex items-center gap-2">
                        <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#e0c09a]" />
                        V-Ray Bulut Render (Önerilen · ~10 sn)
                      </span>
                      <span className="font-mono text-[9px] uppercase opacity-75 shrink-0">Gemini HD</span>
                    </span>
                    <span className="block text-[10px] mt-1 leading-snug opacity-80">
                      3B sahneden yumuşak gölgeli ön-render alır, bulut V-Ray motoruyla fotogerçekçi kumaş, ahşap ve gün ışığına yükseltir.
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(busyMsg) || Boolean(ptProgress) || !ptSupported}
                    onClick={() => setRenderEngine('raytrace')}
                    className={`p-2.5 border text-left transition ${
                      renderEngine === 'raytrace' && ptSupported
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 bg-white text-stone-800 hover:border-stone-600 disabled:opacity-50'
                    }`}
                  >
                    <span className="flex items-center justify-between gap-2 text-[11px] font-bold">
                      <span className="flex items-center gap-2">
                        <Aperture className="w-3.5 h-3.5 shrink-0" />
                        Anlık Fiziksel 3B Stüdyo Render (~2–3 sn)
                      </span>
                      <span className="font-mono text-[9px] uppercase opacity-75 shrink-0">Çevrimdışı</span>
                    </span>
                    <span className="block text-[10px] mt-1 leading-snug opacity-80">
                      12–32× süper-örnekleme, yumuşak güneş gölgesi ve ACES renk fiziğiyle anında sıfır kumlanmalı %100 birebir 3B çıktı.
                      {!ptSupported ? ' (Bu tarayıcıda WebGL yok.)' : ''}
                    </span>
                  </button>
                </div>

                {renderEngine === 'gemini' && (
                  <div className="pt-1 space-y-1.5">
                    <span className="text-[10px] font-mono text-stone-500">Yerleşim &amp; Geometri Koruması</span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(busyMsg) || Boolean(ptProgress)}
                        onClick={() => {
                          setLayoutLock(true);
                          setDecorDensity('minimal');
                        }}
                        className={`py-2 px-2 border text-left transition ${
                          layoutLock
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-stone-600'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 text-[10px] font-bold leading-tight">
                          <Lock className="w-3 h-3 shrink-0" />
                          Yerleşim %100 Kilitli
                        </span>
                        <span className="block text-[9px] opacity-75 mt-0.5 leading-snug">
                          Eşyalar yerinden oynamaz, sadece V-Ray ışık &amp; doku
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyMsg) || Boolean(ptProgress)}
                        onClick={() => {
                          setLayoutLock(false);
                          if (decorDensity === 'minimal') setDecorDensity('balanced');
                        }}
                        className={`py-2 px-2 border text-left transition ${
                          !layoutLock
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-stone-600'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 text-[10px] font-bold leading-tight">
                          <Sparkles className="w-3 h-3 shrink-0" />
                          Yaratıcı Stil &amp; Dekor
                        </span>
                        <span className="block text-[9px] opacity-75 mt-0.5 leading-snug">
                          Halı, sehpa, perde ve referans fotoğraf aktarımı
                        </span>
                      </button>
                    </div>
                  </div>
                )}

                {renderEngine === 'raytrace' && ptSupported && (
                  <div className="space-y-2.5 pt-1">
                    <div className="space-y-1">
                      <span className="text-[10px] font-mono text-stone-500">Çözünürlük &amp; Yumuşak Gölge Kalitesi</span>
                      <div className="grid grid-cols-3 gap-1">
                        {PATH_TRACE_QUALITIES.map((q) => (
                          <button
                            key={q.id}
                            type="button"
                            disabled={Boolean(busyMsg) || Boolean(ptProgress)}
                            onClick={() => setPtQualityId(q.id)}
                            className={`py-2 px-1 border text-center transition ${
                              ptQualityId === q.id
                                ? 'border-stone-950 bg-stone-950 text-white'
                                : 'border-stone-200 bg-white text-stone-800 hover:border-stone-600'
                            }`}
                          >
                            <span className="block text-[10px] font-bold leading-tight">{q.label}</span>
                            <span className="block text-[9px] font-mono opacity-70 mt-0.5">
                              {q.heightPx}p · {q.samples}×
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[10px] font-mono text-stone-500">Stüdyo Işık Atmosferi</span>
                      <div className="grid grid-cols-4 gap-1">
                        {RENDER_PRESETS.map((p) => {
                          const Icon = p.icon;
                          const active = presetId === p.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              disabled={Boolean(busyMsg) || Boolean(ptProgress)}
                              onClick={() => setPresetId(p.id)}
                              className={`py-2 px-1 border text-center flex flex-col items-center justify-center gap-1 transition ${
                                active
                                  ? 'border-stone-950 bg-stone-950 text-white'
                                  : 'border-stone-200 bg-white text-stone-800 hover:border-stone-600'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5 shrink-0" />
                              <span className="text-[10px] font-semibold leading-none whitespace-nowrap">{p.short}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <p className="text-[10px] text-stone-500 leading-snug">
                      ~2–3 saniyede kumlanmasız yüksek çözünürlüklü 3B render çıkarır. İsterseniz tek tıkla üzerine{' '}
                      <strong>V-Ray Bulut Yükseltme (Yerleşim Kilitli)</strong> uygulayabilirsiniz.
                    </p>
                  </div>
                )}
              </div>

              {renderEngine === 'gemini' && (
              <>
              {/* 01 · GEMINI RENDER PROMPTU (Direct User Prompt Control) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500 font-semibold">
                    01 · Gemini Render Promptu
                  </p>
                  {userPrompt.trim() && (
                    <button
                      type="button"
                      disabled={Boolean(busyMsg)}
                      onClick={() => setUserPrompt('')}
                      className="text-[10px] font-mono text-stone-500 hover:text-stone-950 underline"
                    >
                      Temizle
                    </button>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={userPrompt}
                  disabled={Boolean(busyMsg)}
                  onChange={(e) => setUserPrompt(e.target.value)}
                  placeholder="Gemini’nin render görüntüsünde uygulamasını istediğiniz her şeyi yazın (örn: pencereden Paris balkon manzarası gözüksün, ortaya traverten mermer sehpa ve krem halı ekle, duvarlar kireç sıva olsun, akşam 2700K LED ışığı ver)..."
                  className="w-full px-3 py-2.5 bg-white border border-stone-300 text-xs text-stone-950 placeholder:text-stone-400 leading-relaxed focus:outline-none focus:border-stone-950 resize-y"
                />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {QUICK_PROMPT_PRESETS.map((qp) => {
                    const isSelected = userPrompt.trim() === qp.prompt.trim();
                    return (
                      <button
                        key={qp.id}
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => applyQuickPreset(qp)}
                        className={`px-2 py-1.5 border text-[10px] font-semibold text-left truncate transition ${
                          isSelected
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 bg-white text-stone-700 hover:border-stone-950 hover:text-stone-950'
                        }`}
                        title={qp.prompt}
                      >
                        {qp.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 02 · ÜRÜN HAFIZASI & STÜDYO REFERANSLARI */}
              <div className="space-y-2 border-t border-stone-200 pt-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500 font-semibold">
                    02 · Ürün Hafızası &amp; Malzeme Kilidi
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAllCatalogMemory((v) => !v)}
                    className="text-[10px] font-mono text-stone-700 hover:text-stone-950 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Database className="w-3 h-3" />
                    <span>Katalog ({allCatalogMemories.length})</span>
                    {showAllCatalogMemory ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>

                <label className="flex items-start gap-2.5 p-2.5 bg-white border border-stone-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useProductMemory}
                    disabled={Boolean(busyMsg)}
                    onChange={(e) => setUseProductMemory(e.target.checked)}
                    className="mt-0.5 accent-stone-950 shrink-0"
                  />
                  <div className="min-w-0 text-[11px] leading-snug">
                    <p className="font-bold text-stone-950">
                      Sahnedeki {roomMemoriesPreview.length} Ürün Hafızadan Birebir Aktarılsın
                    </p>
                    <p className="text-stone-600 text-[10px] mt-0.5">
                      {refAttachedCount > 0
                        ? `${refAttachedCount} stüdyo V-Ray referans fotoğrafı + kumaş, hazeran, pilise, ceviz ve kürk detayları Gemini’ye otomatik iletilir.`
                        : 'Tüm yerleşik ürünlerin malzeme ve ölçü tanımları Gemini promptuna otomatik eklenir.'}
                    </p>
                  </div>
                </label>

                {useProductMemory && roomMemoriesPreview.length > 0 && (
                  <div className="border border-stone-200 bg-white divide-y divide-stone-100 max-h-40 overflow-y-auto">
                    {roomMemoriesPreview.map((item, idx) => (
                      <div key={item.id} className="px-2.5 py-2 flex items-center gap-2.5">
                        {item.refImageUrl ? (
                          <img
                            src={item.refImageUrl}
                            alt={item.name}
                            className="w-10 h-10 object-cover border border-stone-200 bg-stone-50 shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 border border-stone-200 bg-[#faf9f6] flex items-center justify-center font-mono text-[10px] text-stone-500 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] font-bold text-stone-950 truncate">{item.name}</p>
                          <p className="text-[10px] text-stone-500 truncate">
                            {item.dimensionsCm} · {item.positionNoteTr}
                          </p>
                        </div>
                        <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 border border-stone-300 text-stone-700 shrink-0">
                          {item.refImageUrl ? 'Ref + PBR' : 'PBR'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {showAllCatalogMemory && (
                  <div className="border border-stone-300 bg-white p-2.5 space-y-2">
                    <div className="flex items-center justify-between border-b border-stone-200 pb-1.5">
                      <span className="text-[10px] font-mono uppercase text-stone-600 font-bold">
                        Hafızaya Kayıtlı Tüm Katalog ({allCatalogMemories.length} Ürün)
                      </span>
                      <span className="text-[10px] text-stone-500">Otomatik V-Ray Eşleşme</span>
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-stone-100 pr-1">
                      {allCatalogMemories.map((entry, idx) => (
                        <div key={entry.productId} className="py-1.5 flex items-center gap-2">
                          <span className="font-mono text-[10px] text-stone-400 w-5 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          {entry.refImageUrl ? (
                            <img
                              src={entry.refImageUrl}
                              alt={entry.name}
                              className="w-7 h-7 object-cover border border-stone-200 shrink-0"
                            />
                          ) : (
                            <div className="w-7 h-7 border border-stone-200 bg-stone-50 flex items-center justify-center shrink-0">
                              <Box className="w-3 h-3 text-stone-400" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-[11px] font-semibold text-stone-900 truncate">{entry.name}</p>
                            <p className="text-[9px] text-stone-500 truncate">
                              {entry.categoryTr} · {entry.dimensionsCm} · {entry.signatureDetailsTr[0]}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 03 · SAHNE & MİMARİ KONTROLLER (Işık, Manzara, Duvar, Zemin, Lens, Stil) */}
              <div className="space-y-3 border-t border-stone-200 pt-4">
                <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500 font-semibold">
                  03 · Işık, Manzara, Yüzey &amp; Kamera Kontrolü
                </p>

                {/* Lighting Presets */}
                <div className="space-y-1">
                  <span className="text-[10px] font-mono text-stone-500">Işık &amp; Atmosfer</span>
                  <div className="grid grid-cols-4 gap-1">
                    {RENDER_PRESETS.map((p) => {
                      const Icon = p.icon;
                      const active = presetId === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          disabled={Boolean(busyMsg)}
                          onClick={() => setPresetId(p.id)}
                          className={`py-2 px-1.5 border text-center flex flex-col items-center justify-center gap-1 transition ${
                            active
                              ? 'border-stone-950 bg-stone-950 text-white'
                              : 'border-stone-200 bg-white text-stone-800 hover:border-stone-600'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="text-[10px] font-semibold leading-none whitespace-nowrap">{p.short}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Window Exterior View */}
                <div className="space-y-1">
                  <span className="text-[10px] font-mono text-stone-500">Pencere Dış Manzarası</span>
                  <div className="grid grid-cols-3 gap-1">
                    {WINDOW_VIEW_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => setWindowView(opt.id)}
                        className={`py-1.5 px-2 border text-[10px] font-semibold whitespace-nowrap truncate transition ${
                          windowView === opt.id
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-200 bg-white text-stone-700 hover:border-stone-600'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Wall & Floor Finish */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-stone-500">Duvar Dokusu</span>
                    <div className="grid grid-cols-2 gap-1">
                      {WALL_FINISH_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={Boolean(busyMsg)}
                          onClick={() => setWallFinish(opt.id)}
                          className={`py-1.5 px-1.5 border text-[10px] font-semibold truncate transition ${
                            wallFinish === opt.id
                              ? 'border-stone-950 bg-stone-950 text-white'
                              : 'border-stone-200 bg-white text-stone-700 hover:border-stone-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-stone-500">Zemin / Parke</span>
                    <div className="grid grid-cols-2 gap-1">
                      {FLOOR_FINISH_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={Boolean(busyMsg)}
                          onClick={() => setFloorFinish(opt.id)}
                          className={`py-1.5 px-1.5 border text-[10px] font-semibold truncate transition ${
                            floorFinish === opt.id
                              ? 'border-stone-950 bg-stone-950 text-white'
                              : 'border-stone-200 bg-white text-stone-700 hover:border-stone-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Lens & Decor Density */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-stone-500">Kamera Lensi</span>
                    <div className="grid grid-cols-3 gap-1">
                      {LENS_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={Boolean(busyMsg)}
                          onClick={() => setCameraLens(opt.id)}
                          className={`py-1.5 px-1 border text-[10px] font-semibold truncate transition ${
                            cameraLens === opt.id
                              ? 'border-stone-950 bg-stone-950 text-white'
                              : 'border-stone-200 bg-white text-stone-700 hover:border-stone-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] font-mono text-stone-500">Stil &amp; Dekor Yoğunluğu</span>
                    <div className="grid grid-cols-3 gap-1">
                      {DECOR_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={Boolean(busyMsg)}
                          onClick={() => setDecorDensity(opt.id)}
                          className={`py-1.5 px-1 border text-[10px] font-semibold truncate transition ${
                            decorDensity === opt.id
                              ? 'border-stone-950 bg-stone-950 text-white'
                              : 'border-stone-200 bg-white text-stone-700 hover:border-stone-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              </>
              )}

              {/* 04 · Room / Angle Target */}
              <div className="space-y-2 border-t border-stone-200 pt-4">
                <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500 font-semibold">
                  04 · Hangi Oda / Kamera Açısı?
                </p>
                <div className="grid grid-cols-1 gap-1.5">
                  {rooms.length > 1 && (
                    <>
                      <button
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => setTargetRoomId('all')}
                        className={`px-3 py-2 border text-left flex items-center justify-between text-xs transition ${
                          targetRoomId === 'all'
                            ? 'border-stone-950 bg-stone-950 text-white font-bold'
                            : 'border-stone-300 bg-white text-stone-900 hover:border-stone-950 font-semibold'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Layers className="w-3.5 h-3.5 shrink-0" />
                          <span>Tüm Odalar · Aynı Anda</span>
                        </span>
                        <span className="text-[10px] font-mono opacity-80">{rooms.length} Oda</span>
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => setTargetRoomId('house')}
                        className={`px-3 py-2 border text-left flex items-center justify-between text-xs transition ${
                          targetRoomId === 'house'
                            ? 'border-stone-950 bg-stone-950 text-white font-bold'
                            : 'border-stone-200 bg-white text-stone-800 hover:border-stone-500'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Home className="w-3.5 h-3.5 shrink-0" />
                          <span>Tüm Ev · Tek Kare Geniş Açı</span>
                        </span>
                        <span className="text-[10px] font-mono opacity-75">Kesit</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={() => setTargetRoomId('current')}
                    className={`px-3 py-2 border text-left flex items-center justify-between text-xs transition ${
                      targetRoomId === 'current'
                        ? 'border-stone-950 bg-stone-950 text-white font-bold'
                        : 'border-stone-200 bg-white text-stone-800 hover:border-stone-500'
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <Eye className="w-3.5 h-3.5 shrink-0" />
                      <span>Mevcut 3B Kamera Açısı</span>
                    </span>
                    <span className="text-[10px] font-mono opacity-75">Canlı</span>
                  </button>

                  {rooms.map((rm, idx) => (
                    <button
                      key={rm.id}
                      type="button"
                      disabled={Boolean(busyMsg)}
                      onClick={() => setTargetRoomId(rm.id)}
                      className={`px-3 py-2 border text-left flex items-center justify-between text-xs transition ${
                        targetRoomId === rm.id
                          ? 'border-stone-950 bg-stone-950 text-white font-bold'
                          : 'border-stone-200 bg-white text-stone-800 hover:border-stone-500'
                      }`}
                    >
                      <span className="truncate">
                        <span className="font-mono text-[10px] opacity-65 mr-1.5">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        {rm.name}
                      </span>
                      <span className="text-[10px] font-mono opacity-75 shrink-0">{rm.dims}</span>
                    </button>
                  ))}
                </div>

                {targetRoomId !== 'current' && targetRoomId !== 'house' && (
                  <div className="pt-1.5 space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => setCameraAngle('eye')}
                        className={`py-1.5 px-2 border text-[11px] font-semibold transition ${
                          cameraAngle === 'eye'
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-300 bg-white text-stone-800 hover:border-stone-700'
                        }`}
                      >
                        İç Mekân Göz Hizası
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(busyMsg)}
                        onClick={() => setCameraAngle('corner')}
                        className={`py-1.5 px-2 border text-[11px] font-semibold transition ${
                          cameraAngle === 'corner'
                            ? 'border-stone-950 bg-stone-950 text-white'
                            : 'border-stone-300 bg-white text-stone-800 hover:border-stone-700'
                        }`}
                      >
                        3B Perspektif
                      </button>
                    </div>
                    {rooms.length > 1 && targetRoomId === 'all' && (
                      <label className="flex items-center gap-2 pt-1 text-[11px] text-stone-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={includeWholeHouseInBatch}
                          disabled={Boolean(busyMsg)}
                          onChange={(e) => setIncludeWholeHouseInBatch(e.target.checked)}
                          className="accent-stone-950"
                        />
                        <span>Tüm Ev geniş açı kesit karesini de ekle</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Bottom Primary Action Footer */}
            <div className="p-4 border-t border-stone-200 bg-white space-y-2 shrink-0">
              <button
                type="button"
                disabled={Boolean(busyMsg) || Boolean(ptProgress) || polishBusy}
                onClick={() => void handleRunSingleRender()}
                className="w-full py-3 bg-stone-950 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 transition"
              >
                {busyMsg || ptProgress ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : targetRoomId === 'all' ? (
                  <Layers className="w-4 h-4" />
                ) : renderEngine === 'raytrace' && ptSupported ? (
                  <Aperture className="w-4 h-4 text-[#e0c09a]" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[#e0c09a]" />
                )}
                <span>
                  {ptProgress
                    ? `Stüdyo Render ${Math.min(100, Math.round((ptProgress.samples / Math.max(1, ptProgress.target)) * 100))}%`
                    : busyMsg
                    ? batchProgress
                      ? `Paralel Render (${batchProgress.cur}/${batchProgress.total})`
                      : 'V-Ray Bulut Render Üretiliyor...'
                    : targetRoomId === 'all'
                    ? `Tüm Odaları Renderla (${rooms.length})`
                    : renderEngine === 'raytrace' && ptSupported
                    ? 'Anlık Fiziksel 3B Render Al (~2 sn)'
                    : layoutLock
                    ? 'V-Ray Render Al (Yerleşim Kilitli)'
                    : 'Gemini Yaratıcı V-Ray Render Al'}
                </span>
              </button>

              <div className="flex items-center gap-1.5">
                {rooms.length > 1 && targetRoomId !== 'all' && (
                  <button
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={() => void handleRunAllRoomsBatch()}
                    className="flex-1 py-2 border border-stone-950 bg-white hover:bg-stone-950 hover:text-white disabled:opacity-50 text-stone-950 text-[11px] font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span>Tüm Odalar ({rooms.length})</span>
                  </button>
                )}

                {onOpen3dsMaxExport && (
                  <button
                    type="button"
                    disabled={Boolean(busyMsg)}
                    onClick={() => {
                      onClose();
                      onOpen3dsMaxExport();
                    }}
                    className="flex-1 py-2 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-[11px] font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition disabled:opacity-50"
                  >
                    <Box className="w-3.5 h-3.5 shrink-0" />
                    <span>3ds Max (.GLB / .OBJ)</span>
                  </button>
                )}
              </div>

              {errorMsg && (
                <div className="p-2.5 border border-red-300 bg-red-50 text-[11px] text-red-900 leading-relaxed">
                  {errorMsg}
                </div>
              )}
            </div>
          </div>

          {/* Right Panel: Interactive Before/After Slider + Render History Gallery */}
          <div className="lg:col-span-7 bg-[#121110] text-white flex flex-col min-h-[380px] lg:min-h-0">
            {/* Viewer Top Strip */}
            <div className="px-4 py-2.5 border-b border-white/10 bg-[#0d0d0c] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'render' as const, label: 'Tam Render', icon: ImageIcon },
                    { id: 'split' as const, label: 'Önce / Sonra', icon: Columns },
                    { id: '3d' as const, label: 'Ham 3B', icon: Layers },
                    ...(history.length > 1
                      ? [{ id: 'grid' as const, label: `Tüm Odalar (${history.length})`, icon: LayoutGrid }]
                      : []),
                    ...(activeItem?.referencePhotoUrl
                      ? [{ id: 'ref' as const, label: 'Referans', icon: Eye }]
                      : []),
                  ] as const
                ).map((m) => {
                  const Icon = m.icon;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setCompareMode(m.id)}
                      className={`px-2.5 py-1 text-[11px] font-semibold border inline-flex items-center gap-1.5 whitespace-nowrap transition ${
                        compareMode === m.id
                          ? 'border-white bg-white text-stone-950'
                          : 'border-white/20 text-stone-300 hover:border-white/50 hover:text-white'
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      <span>{m.label}</span>
                    </button>
                  );
                })}
              </div>

              {activeItem && (
                <div className="flex items-center gap-2">
                  <span className="hidden xl:inline text-[10px] font-mono text-stone-400">
                    {activeItem.model} · {activeItem.createdAt}
                  </span>
                  {history.length > 1 && (
                    <button
                      type="button"
                      onClick={downloadAllImages}
                      className="px-2.5 py-1 border border-white/35 hover:border-white text-white text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tümünü İndir</span>
                    </button>
                  )}
                  {activeItem.engine === 'raytrace' && (
                    <button
                      type="button"
                      disabled={polishBusy || Boolean(busyMsg) || Boolean(ptProgress)}
                      onClick={() => void handleGeminiPolish(activeItem)}
                      className="px-2.5 py-1 border border-[#e0c09a]/70 hover:border-[#e0c09a] text-[#e0c09a] text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition disabled:opacity-50"
                      title="Yerleşimi kilitleyerek gerçek V-Ray kumaş, ahşap ve gün ışığı kalitesine yükseltir (~10 sn)"
                    >
                      {polishBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                      <span>{polishBusy ? 'V-Ray Yükseltiliyor...' : 'V-Ray Yükselt (Kilitli)'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => downloadImage(activeItem.renderImageDataUrl, `${activeItem.label}-${activeItem.presetLabel}`)}
                    className="px-3 py-1 bg-white hover:bg-[#efe9df] text-stone-950 text-[11px] font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>HD İndir</span>
                  </button>
                </div>
              )}
            </div>

            {/* Active Render Applied Prompt & Product Memory Info Strip */}
            {activeItem && activeItem.engine === 'raytrace' && (
              <div className="px-4 py-2 border-b border-white/10 bg-[#171614] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
                <p className="text-stone-300 truncate max-w-[75%]">
                  <span className="font-mono text-[10px] uppercase text-[#e0c09a] mr-2">Fiziksel 3B Stüdyo:</span>
                  Süper-örnekleme (SSAA), yumuşak güneş gölgesi ve GTAO ile %100 birebir hesaplandı.
                </p>
                <span className="font-mono text-[10px] text-stone-400 shrink-0">{activeItem.samples || 0}× geçiş</span>
              </div>
            )}
            {activeItem && activeItem.engine !== 'raytrace' && (activeItem.userPrompt || (activeItem.productMemoryCount ?? 0) > 0) && (
              <div className="px-4 py-2 border-b border-white/10 bg-[#171614] flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
                <p className="text-stone-300 truncate max-w-[75%]" title={activeItem.userPrompt || ''}>
                  <span className="font-mono text-[10px] uppercase text-[#e0c09a] mr-2">Uygulanan Prompt:</span>
                  {activeItem.userPrompt || `${activeItem.presetLabel} · Otomatik V-Ray Yükseltme`}
                </p>
                <span className="font-mono text-[10px] text-stone-400 shrink-0">
                  Ürün Hafızası: {activeItem.productMemoryCount || 0} ürün
                </span>
              </div>
            )}

            {/* Main Preview Stage */}
            <div className="flex-1 min-h-[280px] relative flex items-center justify-center p-3 sm:p-5 overflow-hidden bg-[#121110]">
              {ptProgress && (
                <div className="absolute inset-0 z-30 bg-[#0e0d0c] flex flex-col items-center justify-center gap-3 text-center px-6">
                  {ptProgress.preview && (
                    <img
                      src={ptProgress.preview}
                      alt="Canlı stüdyo önizleme"
                      className="max-h-[56%] max-w-full object-contain border border-white/15 bg-black"
                    />
                  )}
                  <p className="font-display text-sm sm:text-base font-bold text-white">
                    {ptProgress.label} ·{' '}
                    {ptProgress.samples === 0
                      ? 'Yüksek çözünürlüklü sahne hazırlanıyor...'
                      : `Fiziksel 3B Stüdyo Render: ${ptProgress.samples} / ${ptProgress.target} geçiş`}
                  </p>
                  <div className="w-full max-w-md h-1.5 bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[#e0c09a] transition-all duration-150"
                      style={{
                        width: `${Math.max(4, Math.min(100, (ptProgress.samples / Math.max(1, ptProgress.target)) * 100))}%`,
                      }}
                    />
                  </div>
                  <p className="text-[11px] text-stone-400 max-w-md">
                    Süper-örnekleme (SSAA), yumuşak güneş gölgesi ve GTAO ile anında hesaplanıyor (~2–3 sn).
                  </p>
                  <button
                    type="button"
                    onClick={() => ptAbortRef.current?.abort()}
                    className="px-4 py-1.5 border border-white/30 hover:border-white text-white text-xs font-semibold transition"
                  >
                    Durdur ve Kaydet
                  </button>
                </div>
              )}
              {busyMsg && !ptProgress && (
                <div className="absolute inset-0 z-30 bg-[#0e0d0c] flex flex-col items-center justify-center gap-3 text-center px-6">
                  {busyPreviewUrl && (
                    <img
                      src={busyPreviewUrl}
                      alt="3B referans açı"
                      className="max-h-[46%] max-w-full object-contain border border-white/15 opacity-80 bg-black"
                    />
                  )}
                  <div className="flex items-center gap-2.5">
                    <Loader2 className="w-5 h-5 animate-spin text-[#e0c09a] shrink-0" />
                    <p className="font-display text-sm sm:text-base font-bold text-white">{busyMsg}</p>
                  </div>
                  {batchStatuses.length > 1 && batchProgress ? (
                    <div className="w-full max-w-md border border-white/15 bg-white/5 divide-y divide-white/10 text-left">
                      {batchStatuses.map((row, idx) => (
                        <div key={row.roomId} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                          <span className="text-stone-100 font-medium truncate">
                            <span className="font-mono text-[10px] text-stone-400 mr-2">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            {row.name}
                          </span>
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-mono shrink-0">
                            {row.status === 'done' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="text-emerald-300">Hazır</span>
                              </>
                            ) : row.status === 'error' ? (
                              <span className="text-red-400">Hata</span>
                            ) : (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin text-[#e0c09a]" />
                                <span className="text-stone-300">
                                  {row.status === 'capturing' ? 'Açı alınıyor' : 'Renderlanıyor'}
                                </span>
                              </>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-stone-400 max-w-md">
                      {layoutLock
                        ? 'Yerleşim %100 kilitli: 3B sahnedeki koltuk ve mobilyaların piksel konumları korunarak V-Ray fotogerçekçi ışık ve doku işleniyor (~8–12 sn).'
                        : 'Gemini V-Ray Bulut, 3B sahnenizi + yazdığınız promptu + ürün hafızasını birleştirerek fotogerçekçi sunum hazırlıyor (~8–12 sn).'}
                    </p>
                  )}
                </div>
              )}

              {!ptProgress && !busyMsg && (compareMode === 'grid' && history.length > 0 ? (
                <div className="w-full h-full overflow-y-auto pr-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                    {history.map((item) => (
                      <div
                        key={item.id}
                        className="border border-white/15 bg-[#181715] flex flex-col overflow-hidden group"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRenderId(item.id);
                            setCompareMode('split');
                          }}
                          className="relative aspect-video w-full bg-black overflow-hidden text-left"
                        >
                          <img
                            src={item.renderImageDataUrl}
                            alt={item.label}
                            className="w-full h-full object-cover group-hover:scale-[1.02] transition duration-300"
                          />
                          <span className="absolute top-2 left-2 px-2 py-0.5 bg-black/75 border border-white/20 text-[10px] font-mono text-white">
                            {item.label}
                          </span>
                        </button>
                        <div className="px-2.5 py-2 flex items-center justify-between gap-2 border-t border-white/10">
                          <span className="text-[10px] font-mono text-stone-400 truncate">
                            {item.presetLabel} · {item.createdAt}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveRenderId(item.id);
                                setCompareMode('split');
                              }}
                              className="px-2 py-1 border border-white/25 hover:border-white text-[10px] text-white font-semibold transition"
                            >
                              Önce/Sonra
                            </button>
                            <button
                              type="button"
                              onClick={() => downloadImage(item.renderImageDataUrl, `${item.label}-${item.presetLabel}`)}
                              className="px-2 py-1 bg-white hover:bg-[#efe9df] text-stone-950 text-[10px] font-bold transition"
                              title="HD İndir"
                            >
                              <Download className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : activeItem ? (
                compareMode === 'split' ? (
                  <div
                    ref={sliderRef}
                    onPointerDown={(e) => {
                      draggingRef.current = true;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      updateSliderFromClientX(e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (!draggingRef.current) return;
                      updateSliderFromClientX(e.clientX);
                    }}
                    onPointerUp={() => {
                      draggingRef.current = false;
                    }}
                    className="relative max-w-full max-h-full aspect-video w-full border border-white/15 overflow-hidden select-none cursor-ew-resize bg-black"
                  >
                    <img
                      src={activeItem.renderImageDataUrl}
                      alt="Gemini V-Ray Render"
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-contain bg-[#0e0d0c]"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden"
                      style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                    >
                      <img
                        src={activeItem.snapshotDataUrl}
                        alt="3B Sahne"
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-contain bg-[#0e0d0c]"
                      />
                    </div>
                    <div
                      className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_12px_rgba(0,0,0,0.85)] pointer-events-none"
                      style={{ left: `${splitPct}%` }}
                    >
                      <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 bg-white text-stone-950 border border-stone-950 flex items-center justify-center text-[10px] font-mono font-bold shadow-lg">
                        ↔
                      </div>
                    </div>
                    <span className="absolute top-3 left-3 px-2.5 py-1 bg-black/75 border border-white/20 text-[10px] font-mono uppercase text-stone-200 pointer-events-none">
                      3B Sahne
                    </span>
                    <span className="absolute top-3 right-3 px-2.5 py-1 bg-white text-stone-950 text-[10px] font-mono font-bold uppercase pointer-events-none">
                      Gemini V-Ray · {activeItem.presetLabel}
                    </span>
                  </div>
                ) : (
                  <div className="relative max-w-full max-h-full aspect-video w-full border border-white/15 overflow-hidden bg-[#0e0d0c]">
                    <img
                      src={
                        compareMode === '3d'
                          ? activeItem.snapshotDataUrl
                          : compareMode === 'ref' && activeItem.referencePhotoUrl
                          ? activeItem.referencePhotoUrl
                          : activeItem.renderImageDataUrl
                      }
                      alt={activeItem.label}
                      className="w-full h-full object-contain"
                    />
                  </div>
                )
              ) : (
                <div className="text-center space-y-3 max-w-md px-4">
                  <div className="w-12 h-12 mx-auto border border-white/20 bg-white/5 flex items-center justify-center">
                    <Sparkles className="w-5 h-5 text-[#e0c09a]" />
                  </div>
                  <p className="font-display text-base font-bold text-white">
                    Promptunuzu Yazın, Gemini V-Ray Kalitesinde Renderlasın
                  </p>
                  <p className="text-xs text-stone-400 leading-relaxed">
                    Sol panelde istediğiniz sahne promptunu yazın veya hazır senaryolardan birini seçin.
                    Sahnedeki <strong className="text-white">{roomMemoriesPreview.length} ürün</strong> ve tüm{' '}
                    <strong className="text-white">{allCatalogMemories.length} katalog ürünü</strong> hafızada hazır — tek tıkla fotogerçekçi V-Ray sunum alın.
                  </p>
                </div>
              ))}
            </div>

            {/* Bottom Render Gallery Strip */}
            <div className="px-4 py-3 border-t border-white/10 bg-[#0d0d0c] shrink-0">
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-stone-400">
                  Render Galerisi ({history.length})
                </span>
                {history.length > 0 && (
                  <span className="text-[10px] text-stone-500 flex items-center gap-1">
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span>Önce / Sonra karşılaştırmak için üstten geçiş yapabilirsiniz</span>
                  </span>
                )}
              </div>
              {history.length === 0 ? (
                <p className="text-[11px] text-stone-500">
                  Henüz render alınmadı. Ürettiğiniz her promptlu V-Ray render burada birikir ve tek tıkla HD indirilebilir.
                </p>
              ) : (
                <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
                  {history.map((item) => {
                    const selected = activeItem?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`relative shrink-0 w-36 border transition ${
                          selected ? 'border-white ring-1 ring-white' : 'border-white/20 hover:border-white/50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveRenderId(item.id);
                            if (compareMode === 'grid') setCompareMode('render');
                          }}
                          className="block w-full text-left bg-black"
                        >
                          <img
                            src={item.renderImageDataUrl}
                            alt={item.label}
                            className="w-full h-20 object-cover"
                          />
                          <div className="px-2 py-1 bg-[#161514]">
                            <p className="text-[10px] font-semibold text-white truncate">{item.label}</p>
                            <p className="text-[9px] font-mono text-stone-400 truncate">
                              {item.presetLabel} · {item.createdAt}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRender(item.id)}
                          className="absolute top-1 right-1 p-1 bg-black/75 hover:bg-red-700 text-white/80 hover:text-white transition"
                          title="Renderı sil"
                          aria-label="Renderı sil"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
