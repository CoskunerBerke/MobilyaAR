import type { FloorMaterialKind, ParametricFurnitureKind, WallId, WallPattern } from './types';

export interface PinterestServerConfig {
  geminiConfigured: boolean;
  groqConfigured?: boolean;
  openaiConfigured?: boolean;
  openrouterConfigured?: boolean;
  runpodConfigured: boolean;
  visionModel: string;
  imageModel: string;
}

export interface PinterestMezzanineSpec {
  anchorWall?: WallId;
  heightCm?: number;
  depthRatio?: number;
  widthRatio?: number;
  stairGapSide?: 'west' | 'east' | 'none';
  railingStyle?: 'none' | 'glass' | 'metal';
  deckColorHex?: string;
}

export interface PinterestWallZoneSpec {
  wall: WallId;
  labelTr?: string;
  /** 0.0 (left edge of wall) to 1.0 (right edge of wall) */
  startRatio: number;
  endRatio: number;
  bottomCm?: number;
  heightCm?: number;
  pattern: WallPattern;
  colorHex: string;
}

export interface PinterestRoomStyle {
  styleNameTr: string;
  summaryTr: string;
  wallColorHex: string;
  accentWallColorHex: string;
  /** Primary wall carrying the main wall motif/cladding/TV feature (defaults to 'north') */
  accentWall?: WallId;
  wallPattern: WallPattern;
  /** Optional per-wall finish overrides (e.g. boiserie on both north & west walls) */
  perWallFinishes?: Partial<Record<WallId, { colorHex?: string; pattern?: WallPattern }>>;
  /** Partial wall cladding zones (e.g. wood acoustic slats beside TV, marble slab behind TV) */
  wallZones?: PinterestWallZoneSpec[];
  floorMaterial: FloorMaterialKind;
  floorTintHex: string;
  curtainColorHex: string;
  curtainStyle?: 'none' | 'sheer_and_drape' | 'sheer_only' | 'roman_blind';
  suggestedSunHour: number;
  suggestedCeilingCm?: number;
  hasVisibleWindow?: boolean;
  primaryWindowWall?: WallId;
  /** All walls that visibly carry floor-to-ceiling windows or curtains (e.g. ['west','north'] for corner curtains) */
  windowWalls?: WallId[];
  /** Exact height of window sill from floor in cm (10 for floor-to-ceiling French doors, 80-105 for standard sill windows) */
  windowSillHeightCm?: number;
  /** Exact visible window frame color (#f4f3ef white PVC/wood, #232325 matte black, #8f6d4c natural oak) */
  windowFrameColorHex?: string;
  /** True when the window visibly has a raised interior windowsill ledge carrying plants/books/decor */
  windowHasDeepSill?: boolean;
  hasCeilingLedCove?: boolean;
  hasMezzanine?: boolean;
  mezzanine?: PinterestMezzanineSpec;
}

export interface PinterestDetectedObject {
  id: string;
  nameTr: string;
  category: string;
  parametricKind?: ParametricFurnitureKind;
  primaryColorHex?: string;
  accentColorHex?: string;
  /** [ymin, xmin, ymax, xmax] in 0..1000 */
  box2d: [number, number, number, number];
  widthCm: number;
  depthCm: number;
  heightCm: number;
  mountMode: 'floor' | 'wall' | 'ceiling' | 'rug';
  suggestedWall: WallId | 'center';
  floorLevel?: 0 | 1;
  elevationCm: number;
  anchorToId?: string;
  relation?:
    | 'none'
    | 'above'
    | 'on_top_of'
    | 'on_windowsill'
    | 'inside_shelf'
    | 'leaning_on_wall'
    | 'left_of'
    | 'right_of'
    | 'in_front_of';
  relativeX: number;
  relativeZ: number;
  facingDeg: number;
  visualDescriptionEn: string;
}

const VALID_PARAMETRIC_SET = new Set<ParametricFurnitureKind>([
  'fireplace_marble',
  'linear_fireplace',
  'tv_wall_unit',
  'tv_baza',
  'wall_tv',
  'wall_shelf',
  'decorative_vase',
  'rug_custom',
  'chandelier',
  'wardrobe',
  'dining_table',
  'dining_chair',
  'bookshelf',
  'bed_frame',
  'nightstand',
  'sofa',
  'l_sofa',
  'armchair',
  'coffee_table_round',
  'coffee_table_rect',
  'desk',
  'office_chair',
  'vanity_table',
  'sideboard',
  'dresser',
  'coat_rack',
  'dining_bench',
  'ottoman',
  'potted_plant',
  'table_lamp',
  'wall_sconce',
  'wall_clock',
  'radiator',
  'stairs',
  'ac_unit',
  'wall_mirror',
  'bathroom_mirror',
  'floor_lamp',
  'console_table',
  'kitchen_counter',
  'kitchen_upper_cabinet',
  'kitchen_island',
  'kitchen_pantry',
  'range_hood',
  'built_in_oven',
  'dishwasher',
  'bar_stool',
  'kitchen_appliance',
  'fridge',
  'toilet_wc',
  'bathroom_vanity',
  'sink_faucet',
  'shower_cabin',
  'shower_set',
  'bathtub',
  'towel_warmer',
  'bathroom_shelf',
  'laundry_basket',
  'washer',
  'window_seat_bench',
  'throw_pillow',
  'built_in_bookcase',
  'upper_bookcase',
  'arched_niche',
  'storage_basket',
  'corner_wardrobe',
  'book_stack',
  'shoe_bench',
  'bunk_bed',
  'crib',
  'hanging_chair',
  'wall_art',
]);

function normTr(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

/**
 * Guarantees EVERY Pinterest item maps to its closest realistic editable 3D archetype
 * so the entire Pinterest room can assemble instantaneously in 3D with zero failures.
 */
export function resolvePinterestArchetype(item: PinterestDetectedObject): ParametricFurnitureKind {
  const nameNorm = normTr(item.nameTr);
  const t = normTr(`${item.nameTr} ${item.category} ${item.visualDescriptionEn}`);
  // Guard: if the Turkish title itself is a throw pillow/cushion (even if visualDescriptionEn mentions "on bench/sofa/bed"), NEVER turn it into a bench/sofa!
  if (
    /kirlent|yastik|throw.*pillow|accent.*pillow|\bpillow\b/.test(nameNorm) &&
    !/koltuk|kanepe|sedir|yatak|baza|bench|sofa|bed/.test(nameNorm)
  ) {
    return 'throw_pillow';
  }
  // Universal high-precision semantic guards that override common Vision misclassifications!
  if (/duvar.*saat|\bsaat\b|wall.*clock|\bclock\b/.test(t) && !/masa.*saat|alarm/.test(t)) return 'wall_clock';
  if (/davlumbaz|aspirator|range.*hood|extractor.*hood|cooker.*hood/.test(t)) return 'range_hood';
  if (/ankastre.*firin|\bfirin\b|mikrodalga.*kule|built.*in.*oven|wall.*oven|\boven\b|cooking.*range/.test(t)) {
    return 'built_in_oven';
  }
  if (/bulasik.*makin|dishwasher/.test(t)) return 'dishwasher';
  if (/cam.*vitrin|mutfak.*vitrin|kiler.*dolab|kitchen.*pantry|display.*cabinet|\bvitrin\b/.test(t)) {
    return 'kitchen_pantry';
  }
  if (/ust.*dolap|mutfak.*ust|upper.*cabinet|wall.*cabinet/.test(t)) return 'kitchen_upper_cabinet';
  if (/buzdolab|ankastre.*boy|fridge|refrigerator|freezer/.test(t)) return 'fridge';
  if (/bar.*tabure|bar.*sandalye|ada.*tabure|yuksek.*tabure|bar.*stool|counter.*stool/.test(t)) return 'bar_stool';
  if (/mutfak.*ada|kahvalti.*bar|bar.*tezgah|yarimada|kitchen.*island|breakfast.*bar|peninsula/.test(t)) {
    return 'kitchen_island';
  }
  if (/mutfak.*tezgah|alt.*dolap|mutfak.*alt|evye.*tezgah|ocak.*tezgah|kitchen.*counter|base.*cabinet/.test(t)) {
    return 'kitchen_counter';
  }
  if (/kahve.*makin|espresso|kettle|su.*isit|tost.*makin|mikrodalga|blender|airfryer|coffee.*maker|appliance/.test(t)) {
    return 'kitchen_appliance';
  }
  if (/dus.*basl|yagmur.*dus|dus.*set|dus.*batarya|shower.*head|shower.*set|rain.*shower|shower.*mixer/.test(t)) {
    return 'shower_set';
  }
  if (/kuvet|bathtub|soaking.*tub|\btub\b/.test(t)) return 'bathtub';
  if (/havlupan|towel.*warmer|heated.*towel|towel.*rail/.test(t)) return 'towel_warmer';
  if (/camasir.*sepet|laundry.*basket|laundry.*hamper|\bhamper\b/.test(t)) return 'laundry_basket';
  if (/canak.*lavabo|tezgah.*ustu.*lavabo|vessel.*sink|countertop.*basin/.test(t)) return 'sink_faucet';
  if (/banyo.*ayna|led.*ayna|bathroom.*mirror|backlit.*mirror/.test(t)) return 'bathroom_mirror';
  if (/banyo.*boy.*dolab|havlu.*dolab|banyo.*nis|banyo.*raf|linen.*tower|bathroom.*shelf|bathroom.*cabinet/.test(t)) {
    return 'bathroom_shelf';
  }
  if (/klozet|tuvalet|toilet|\bwc\b/.test(t)) return 'toilet_wc';
  if (/dusakabin|dus.*kabin|shower.*cabin|shower.*enclosure|walk.*in.*shower/.test(t)) return 'shower_cabin';
  if (/camasir.*makin|kurutma.*makin|washer|washing.*machine/.test(t)) return 'washer';
  if (/banyo.*dolab|lavabo.*dolab|bathroom.*vanity|\blavabo\b/.test(t)) return 'bathroom_vanity';
  if (/kose.*koltuk|l.*koltuk|l-koltuk|kose.*kanepe|sectional|chaise.*sofa|corner.*sofa/.test(t)) return 'l_sofa';
  if (/sifonyer|cekmeceli.*dolap|chest.*of.*drawers|\bdresser\b/.test(t)) return 'dresser';
  if (/portmanto|vestiyer|askilik|coat.*rack|hall.*tree|entryway.*bench/.test(t)) return 'coat_rack';
  if (/kemer|oval.*kapi|kemerli.*nis|kemerli.*cerceve|arched.*niche|arched.*alcove|archway.*frame|reading.*nook.*arch/.test(t)) {
    return 'arched_niche';
  }
  if (/kirlent|yastik|minder.*yastik|throw.*pillow|accent.*pillow|decorative.*pillow|\bpillow\b|\bcushion\b/.test(t) && !/koltuk|kanepe|sedir|yatak|baza|bench|sofa|bed/.test(t)) {
    return 'throw_pillow';
  }
  if (/sedir|okuma.*baza|pencere.*otur|minderli.*baza|dolapli.*sedir|window.*seat|reading.*bench|storage.*bench|banquette|built.*in.*bench|baza.*otur/.test(t)) {
    return 'window_seat_bench';
  }
  if (/ayakkabilik.*bank|antre.*bank|shoe.*bench/.test(t)) return 'shoe_bench';
  if (/yemek.*bank|dining.*bench|\bbench\b/.test(t)) return 'dining_bench';
  if (/duvar.*apli|\baplik\b|wall.*sconce|\bsconce\b/.test(t)) return 'wall_sconce';
  if (/radyator|kalorifer|petek|radiator/.test(t)) return 'radiator';
  if (/ust.*kitaplik|kopru.*kitaplik|duvar.*kitaplik|upper.*bookcase|bridge.*bookcase|overhead.*bookcase/.test(t)) {
    return 'upper_bookcase';
  }
  if (/gomme.*kitaplik|boy.*kitaplik|kitapli.*kitaplik|built.*in.*bookcase|floor.*to.*ceiling.*bookcase/.test(t)) {
    return 'built_in_bookcase';
  }
  if (/kitap.*set|kitap.*grubu|kitaplar|book.*stack|stack.*of.*books|hardcover.*books|\bbooks\b/.test(t) && !/kitaplik|bookcase|bookshelf/.test(t)) {
    return 'book_stack';
  }
  if (/kose.*dolap|kose.*gardirop|rayli.*dolap|ahir.*kapi|barn.*door.*closet|corner.*wardrobe|corner.*closet/.test(t)) {
    return 'corner_wardrobe';
  }
  if (/ranza|iki.*katli.*yatak|bunk.*bed/.test(t)) return 'bunk_bed';
  if (/besik|bebek.*yatak|\bcrib\b|baby.*cot/.test(t)) return 'crib';
  if (/salincak.*koltuk|hamak.*koltuk|hanging.*chair|egg.*chair|swing.*chair/.test(t)) return 'hanging_chair';
  if (
    /sepet|basket|hasir|rattan|wicker/.test(t) &&
    !/koltuk|sandalye|chair|sofa|sehpa|table|avize|lamba|lamp|puf|tabure|stool|pouf|bitki|agac|cicek|plant|tree/.test(t)
  ) {
    return 'storage_basket';
  }
  if (item.parametricKind && VALID_PARAMETRIC_SET.has(item.parametricKind)) {
    return item.parametricKind;
  }
  if (item.mountMode === 'rug' || /hali|kilim|rug|carpet/.test(t)) return 'rug_custom';
  if (/ayna|mirror/.test(t)) return 'wall_mirror';
  if (/tablo|poster|resim|cerceve|painting|artwork|wall art/.test(t)) return 'wall_art';
  if (/somine|fireplace/.test(t)) {
    return (item.heightCm || 0) > 0 && item.heightCm <= 105 ? 'linear_fireplace' : 'fireplace_marble';
  }
  if ((/tv|televizyon|media|medya/.test(t)) && (/baza|alt.*dolap|alt.*mod|konsol|sehpa|console|cabinet|stand|bench|credenza/.test(t))) {
    return 'tv_baza';
  }
  if ((/tv|televizyon|media/.test(t)) && (/unite|duvar|unit|wall/.test(t))) {
    return (item.heightCm || 0) > 0 && item.heightCm <= 80 ? 'tv_baza' : 'tv_wall_unit';
  }
  if (/televizyon|\btv\b|oled|ekran|screen/.test(t)) return 'wall_tv';
  if (/duvar raf|floating shelf|wall shelf|\braf\b|nis raf/.test(t) && (item.heightCm || 0) <= 65) return 'wall_shelf';
  if (/sepet|basket|hasir|rattan|wicker/.test(t) && !/koltuk|sandalye|chair|sofa|sehpa|table|avize|lamba|lamp/.test(t)) {
    return 'decorative_vase';
  }
  if (/vazo|vase|tepsi|tray|mum|candle|cicek.*vazo|dekor.*obje|flower/.test(t) || ((/bitki|cicek|saksi|plant/.test(t)) && (item.relation === 'on_top_of' || ((item.heightCm || 0) > 0 && item.heightCm <= 45)))) {
    return 'decorative_vase';
  }
  if (/bitki|saksi|agac|zeytin|cicek|plant|tree|ficus|monstera|palm/.test(t)) return 'potted_plant';
  if (/merdiven|stair/.test(t)) return 'stairs';
  if (/yatak|bed|mezanin/.test(t)) return 'bed_frame';
  if (/komodin|nightstand|bedside table/.test(t)) return 'nightstand';
  if (/makyaj|vanity|dressing table/.test(t)) return 'vanity_table';
  if (/calisma masa|ofis masa|bilgisayar masa|desk/.test(t)) return 'desk';
  if (/calisma kolt|ofis kolt|doner|office chair|desk chair/.test(t)) return 'office_chair';
  if (/yemek masa|dining table|\bmasa\b|table/.test(t) && !/sehpa|coffee/.test(t)) return 'dining_table';
  if (/yuvarlak.*sehpa|round.*table|coffee.*round/.test(t)) return 'coffee_table_round';
  if (/sehpa|coffee table|side table/.test(t)) {
    return Math.abs(item.widthCm - item.depthCm) <= 15 && item.widthCm <= 95 ? 'coffee_table_round' : 'coffee_table_rect';
  }
  if (/puf|pouf|ottoman|tabure|stool/.test(t)) return 'ottoman';
  if (/berjer|tekli.*kolt|armchair|accent chair|lounge chair/.test(t)) return 'armchair';
  if (/sandalye|chair/.test(t)) return 'dining_chair';
  if (/kanepe|koltuk|sofa|couch|l-koltuk|oturma/.test(t)) return 'sofa';
  if (/kitaplik|bookshelf|bookcase|raf|shelf/.test(t)) return 'bookshelf';
  if (/gardirop|gardrop|wardrobe|closet/.test(t)) return 'wardrobe';
  if (/konsol|console/.test(t)) return 'console_table';
  if (/dolap|depolama|bufe|sideboard|cabinet|storage|credenza/.test(t)) return 'sideboard';
  if (item.mountMode === 'ceiling' || /avize|sarkit|chandelier|pendant/.test(t)) return 'chandelier';
  if (/lambader|ayakli lamba|floor lamp/.test(t)) return 'floor_lamp';
  if (/abajur|lamba|lamp|lighting|aydinlatma/.test(t)) return 'table_lamp';
  if (/klima|air conditioner/.test(t)) return 'ac_unit';
  return 'sideboard';
}

export function isValidHexColor(s?: string): s is string {
  return Boolean(s && /^#[0-9a-fA-F]{6}$/.test(s.trim()));
}

/**
 * Samples the center-weighted dominant color from a cropped Pinterest image
 * as an automatic fallback when AI omits a hex color or user draws a custom box.
 */
export function sampleDominantHexFromDataUrl(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 32;
        c.height = 32;
        const ctx = c.getContext('2d');
        if (!ctx) return resolve('#8d8476');
        ctx.drawImage(img, 0, 0, 32, 32);
        const { data } = ctx.getImageData(6, 6, 20, 20);
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let i = 0; i < data.length; i += 4) {
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          // Skip near-pure white studio margins
          if (pr > 246 && pg > 246 && pb > 246) continue;
          r += pr;
          g += pg;
          b += pb;
          n++;
        }
        if (n === 0) return resolve('#8d8476');
        const hex =
          '#' +
          [Math.round(r / n), Math.round(g / n), Math.round(b / n)]
            .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0'))
            .join('');
        resolve(hex);
      } catch {
        resolve('#8d8476');
      }
    };
    img.onerror = () => resolve('#8d8476');
    img.src = dataUrl;
  });
}

const GEMINI_KEY_STORAGE = 'mekanar_arch_gemini_key_v1';
const REMOTE_API_FALLBACK_ORIGIN = 'https://mobilya-ar.vercel.app';
const GEMINI_DIRECT_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const DIRECT_VISION_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-3-flash-preview',
  'gemini-4-neon',
];
const DIRECT_IMAGE_MODELS = [
  'gemini-3.1-flash-image',
  'gemini-3-pro-image',
  'gemini-3.1-flash-lite-image',
  'gemini-3.1-flash-image-preview',
  'gemini-nano-banana-2.1',
  'gemini-2.5-flash-image',
];

export type RenderWindowViewMode = 'auto' | 'paris_balcony' | 'bosphorus' | 'garden' | 'city_night' | 'sheer_studio';
export type RenderCameraLensMode = '24mm' | '35mm' | '50mm';
export type RenderWallFinishMode = 'preserve' | 'lime_plaster' | 'french_boiserie' | 'microcement_stone';
export type RenderFloorFinishMode = 'preserve' | 'chevron_walnut' | 'natural_oak' | 'travertine_marble';
export type RenderDecorDensityMode = 'minimal' | 'balanced' | 'editorial';

export interface PhotorealRenderSettings {
  windowView: RenderWindowViewMode;
  cameraLens: RenderCameraLensMode;
  wallFinish: RenderWallFinishMode;
  floorFinish: RenderFloorFinishMode;
  decorDensity: RenderDecorDensityMode;
  useProductMemory: boolean;
  /** When true (default), strictly locks every furniture silhouette & pixel coordinate to IMAGE 1 and omits conflicting multi-angle studio refs */
  layoutLock?: boolean;
}

export interface PhotorealProductMemoryPayload {
  name: string;
  dimensionsCm: string;
  positionNoteEn: string;
  /** Exact 2D projected bounding box inside IMAGE 1, e.g. "x: 15%–52%, y: 42%–80%" */
  screenBoxEn?: string;
  materialSpecEn: string;
  refImageDataUrl?: string;
}

export function getSavedGeminiKey(): string {
  try {
    return localStorage.getItem(GEMINI_KEY_STORAGE) || '';
  } catch {
    return '';
  }
}

export function saveGeminiKey(key: string) {
  try {
    const clean = key.trim();
    if (clean) localStorage.setItem(GEMINI_KEY_STORAGE, clean);
    else localStorage.removeItem(GEMINI_KEY_STORAGE);
  } catch {
    /* ignore */
  }
}

export async function fetchPinterestConfig(): Promise<PinterestServerConfig> {
  const tryFetch = async (baseUrl = ''): Promise<PinterestServerConfig | null> => {
    const r = await fetch(`${baseUrl}/api/pinterest3d?action=config`, { cache: 'no-store' });
    if (r.ok) {
      const d = await r.json().catch(() => null);
      if (d && d.ok) {
        return {
          geminiConfigured: Boolean(d.geminiConfigured),
          groqConfigured: Boolean(d.groqConfigured),
          openaiConfigured: Boolean(d.openaiConfigured),
          openrouterConfigured: Boolean(d.openrouterConfigured),
          runpodConfigured: Boolean(d.runpodConfigured),
          visionModel: d.visionModel || DIRECT_VISION_MODELS[0],
          imageModel: d.imageModel || DIRECT_IMAGE_MODELS[0],
        };
      }
    }
    return null;
  };
  try {
    const first = await tryFetch('');
    if (first) return first;
    // On local Vite dev/preview where /api/* returns 404, verify live Vercel backend config
    if (typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)) {
      const remote = await tryFetch(REMOTE_API_FALLBACK_ORIGIN);
      if (remote) return remote;
    }
    await new Promise((res) => setTimeout(res, 650));
    const second = await tryFetch('');
    if (second) return second;
  } catch {
    try {
      await new Promise((res) => setTimeout(res, 650));
      const retry = await tryFetch('');
      if (retry) return retry;
    } catch {
      /* fall through to server-optimistic default so transient hiccups never lock users out */
    }
  }
  return {
    geminiConfigured: true,
    runpodConfigured: false,
    visionModel: DIRECT_VISION_MODELS[0],
    imageModel: DIRECT_IMAGE_MODELS[0],
  };
}

function splitDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  return m ? { mimeType: m[1], data: m[2] } : null;
}

/**
 * Crops a [ymin, xmin, ymax, xmax] (0..1000) region tightly from a room image
 * onto a clean 1024×1024 pure white studio canvas with generous outer margin
 * so RunPod Hunyuan3D's rembg cleanly isolates ONLY the target object.
 */
export function cropBoxFromDataUrl(
  imageDataUrl: string,
  box2d: [number, number, number, number],
  padRatio = 0.025
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const [ymin, xmin, ymax, xmax] = box2d;
      const bw = Math.max(10, ((xmax - xmin) / 1000) * img.width);
      const bh = Math.max(10, ((ymax - ymin) / 1000) * img.height);
      const sx = Math.max(0, (xmin / 1000) * img.width - bw * padRatio);
      const sy = Math.max(0, (ymin / 1000) * img.height - bh * padRatio);
      const sw = Math.min(img.width - sx, bw * (1 + padRatio * 2));
      const sh = Math.min(img.height - sy, bh * (1 + padRatio * 2));

      const outSize = 1024;
      const canvas = document.createElement('canvas');
      canvas.width = outSize;
      canvas.height = outSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(imageDataUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outSize, outSize);
      // Generous 12% studio white margin around tightly cropped object improves rembg + 3D mesh silhouette
      const sc = Math.min((outSize * 0.78) / Math.max(1, sw), (outSize * 0.78) / Math.max(1, sh));
      const dw = sw * sc;
      const dh = sh * sc;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, (outSize - dw) * 0.5, (outSize - dh) * 0.5, dw, dh);
      resolve(canvas.toDataURL('image/jpeg', 0.94));
    };
    img.onerror = reject;
    img.src = imageDataUrl;
  });
}

/**
 * Edge-to-edge tight crop (zero white padding) for instant 1:1 textured flat items
 * such as patterned rugs, framed wall art, and posters.
 */
export function cropRawTightDataUrl(
  imageDataUrl: string,
  box2d: [number, number, number, number]
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const [ymin, xmin, ymax, xmax] = box2d;
      const sx = Math.max(0, Math.round((xmin / 1000) * img.width));
      const sy = Math.max(0, Math.round((ymin / 1000) * img.height));
      const sw = Math.max(16, Math.min(img.width - sx, Math.round(((xmax - xmin) / 1000) * img.width)));
      const sh = Math.max(16, Math.min(img.height - sy, Math.round(((ymax - ymin) / 1000) * img.height)));
      const maxDim = 1024;
      const sc = Math.min(1, maxDim / Math.max(sw, sh));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(32, Math.round(sw * sc));
      canvas.height = Math.max(32, Math.round(sh * sc));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(imageDataUrl);
        return;
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = reject;
    img.src = imageDataUrl;
  });
}

export function isGeminiQuotaZeroError(msg: string): boolean {
  const s = String(msg || '').toLowerCase();
  return (
    s.includes('limit: 0') ||
    s.includes('free_tier') ||
    s.includes('quota exceeded') ||
    s.includes('(429)') ||
    s.includes('resource_exhausted')
  );
}

export async function identifyCroppedPinterestObject(params: {
  croppedImageDataUrl: string;
  fullRoomImageDataUrl?: string;
  geminiKey?: string;
}): Promise<{
  nameTr: string;
  category: string;
  parametricKind?: ParametricFurnitureKind;
  primaryColorHex?: string;
  accentColorHex?: string;
  widthCm: number;
  depthCm: number;
  heightCm: number;
  mountMode: 'floor' | 'wall' | 'ceiling' | 'rug';
  elevationCm: number;
  visualDescriptionEn: string;
} | null> {
  const key = (params.geminiKey || getSavedGeminiKey()).trim();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['x-gemini-key'] = key;

  try {
    const resp = await fetch('/api/pinterest3d?action=identifyCrop', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        croppedImageDataUrl: params.croppedImageDataUrl,
        fullRoomImageDataUrl: params.fullRoomImageDataUrl,
      }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.ok && data?.item) return data.item;
    }
  } catch {
    /* ignore and let caller use default manual label */
  }
  return null;
}

async function callDirectGemini(
  apiKey: string,
  models: string[],
  body: Record<string, unknown>
): Promise<{ model: string; json: any }> {
  let lastErr = 'Gemini API yanıt vermedi';
  for (const model of models) {
    const resp = await fetch(
      `${GEMINI_DIRECT_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    );
    const json = await resp.json().catch(() => null);
    if (resp.ok && json) return { model, json };
    lastErr = json?.error?.message || `HTTP ${resp.status}`;
  }
  throw new Error(lastErr);
}

/**
 * Automatically lifts deep shadows and neutralizes heavy tungsten/yellow indoor color casts
 * on dark phone photos (e.g. dim classrooms/rooms) ONLY for the AI vision request so dark
 * chairs, black metal desk legs, and back rows become crystal clear. Already well-lit photos
 * are returned untouched.
 */
async function enhanceLowLightForVision(dataUrl: string): Promise<string> {
  if (typeof document === 'undefined' || !dataUrl.startsWith('data:image/')) return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (w < 32 || h < 32) return dataUrl;

    // Fast 96px thumbnail probe to measure average luma & RGB cast
    const probeSize = 96;
    const pc = document.createElement('canvas');
    pc.width = probeSize;
    pc.height = probeSize;
    const pctx = pc.getContext('2d');
    if (!pctx) return dataUrl;
    pctx.drawImage(img, 0, 0, probeSize, probeSize);
    const pd = pctx.getImageData(0, 0, probeSize, probeSize).data;

    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumL = 0;
    const total = probeSize * probeSize;
    for (let i = 0; i < pd.length; i += 4) {
      const r = pd[i];
      const g = pd[i + 1];
      const b = pd[i + 2];
      sumR += r;
      sumG += g;
      sumB += b;
      sumL += 0.2126 * r + 0.7152 * g + 0.0722 * b;
    }
    const avgR = sumR / total;
    const avgG = sumG / total;
    const avgB = sumB / total;
    const avgLuma = sumL / total / 255;
    const warmCast = avgB > 8 && (avgR / avgB > 1.28 || avgG / avgB > 1.22);
    const isLowLight = avgLuma < 0.42;

    if (!isLowLight && !warmCast) return dataUrl;

    // Enhance a clean vision copy (max 1400px) with gentle gray-world WB + shadow gamma lift
    const scale = Math.min(1, 1400 / Math.max(w, h));
    const cw = Math.max(1, Math.round(w * scale));
    const ch = Math.max(1, Math.round(h * scale));
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const ctx = c.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, cw, ch);

    const imgData = ctx.getImageData(0, 0, cw, ch);
    const d = imgData.data;

    const meanRgb = Math.max(16, (avgR + avgG + avgB) / 3);
    const gainR = warmCast ? Math.max(0.8, Math.min(1.36, meanRgb / Math.max(10, avgR))) : 1;
    const gainG = warmCast ? Math.max(0.84, Math.min(1.28, meanRgb / Math.max(10, avgG))) : 1;
    const gainB = warmCast ? Math.max(0.85, Math.min(1.42, meanRgb / Math.max(10, avgB))) : 1;
    const gamma = isLowLight ? Math.max(0.56, Math.min(0.88, avgLuma / 0.48)) : 0.94;

    const lutR = new Uint8ClampedArray(256);
    const lutG = new Uint8ClampedArray(256);
    const lutB = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) {
      const n = v / 255;
      lutR[v] = Math.min(255, Math.round(Math.pow(Math.min(1, n * gainR), gamma) * 255));
      lutG[v] = Math.min(255, Math.round(Math.pow(Math.min(1, n * gainG), gamma) * 255));
      lutB[v] = Math.min(255, Math.round(Math.pow(Math.min(1, n * gainB), gamma) * 255));
    }

    for (let i = 0; i < d.length; i += 4) {
      d[i] = lutR[d[i]];
      d[i + 1] = lutG[d[i + 1]];
      d[i + 2] = lutB[d[i + 2]];
    }
    ctx.putImageData(imgData, 0, 0);
    return c.toDataURL('image/jpeg', 0.9);
  } catch {
    return dataUrl;
  }
}

export async function analyzePinterestRoom(params: {
  imageDataUrl: string;
  roomWidthM: number;
  roomDepthM: number;
  roomCeilingM: number;
  userPrompt?: string;
  geminiKey?: string;
}): Promise<{ roomStyle: PinterestRoomStyle | null; detectedObjects: PinterestDetectedObject[]; model: string }> {
  const key = (params.geminiKey || getSavedGeminiKey()).trim();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['x-gemini-key'] = key;
  const visionImageDataUrl = await enhanceLowLightForVision(params.imageDataUrl);

  const runFetch = () =>
    fetch('/api/pinterest3d?action=analyze', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        imageDataUrl: visionImageDataUrl,
        roomWidthM: params.roomWidthM,
        roomDepthM: params.roomDepthM,
        roomCeilingM: params.roomCeilingM,
        userPrompt: params.userPrompt || '',
      }),
    });

  let resp = await runFetch();
  if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
    resp = await runFetch();
  }

  if (resp.ok) {
    const data = await resp.json();
    if (!data.ok) throw new Error(data.error || 'Pinterest analizi başarısız');
    return {
      roomStyle: data.roomStyle || null,
      detectedObjects: data.detectedObjects || [],
      model: data.model || 'gemini-2.5-flash',
    };
  }

  // Fallback for local vite dev (no /api serverless mounted) when user provided Gemini key
  if (resp.status === 404 && key) {
    const img = splitDataUrl(params.imageDataUrl);
    if (!img) throw new Error('Fotoğraf okunamadı');
    const prompt = `You are a senior interior architect. Analyze this interior photo for a ${params.roomWidthM}x${params.roomDepthM}x${params.roomCeilingM}m 3D room. Return JSON { "roomStyle": { "styleNameTr", "summaryTr", "wallColorHex", "accentWallColorHex", "wallPattern": "smooth"|"boiserie"|"slats"|"concrete"|"stone"|"wallpaper", "floorMaterial": "herringbone_oak"|"plank_oak"|"plank_walnut"|"travertine"|"marble"|"microcement"|"terrazzo", "floorTintHex", "curtainColorHex", "suggestedSunHour" }, "detectedObjects": [{ "id", "nameTr", "category", "box2d": [ymin,xmin,ymax,xmax], "widthCm", "depthCm", "heightCm", "mountMode": "floor"|"wall"|"ceiling"|"rug", "suggestedWall": "north"|"south"|"west"|"east"|"center", "elevationCm", "relativeX", "relativeZ", "facingDeg", "visualDescriptionEn" }] }. Detect up to 8 key items (fireplace, TV, sofa, coffee table, chair, rug, chandelier).`;
    const { model, json } = await callDirectGemini(key, DIRECT_VISION_MODELS, {
      contents: [
        { role: 'user', parts: [{ text: prompt }, { inlineData: { mimeType: img.mimeType, data: img.data } }] },
      ],
      generationConfig: { temperature: 0.2, responseMimeType: 'application/json' },
    });
    const parts = json?.candidates?.[0]?.content?.parts || [];
    const visible = parts.filter((p: any) => !p.thought && typeof p.text === 'string');
    const txt = (visible.length > 0 ? visible : parts).map((p: any) => p.text || '').join('\n');
    const cleaned = txt.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const s = cleaned.indexOf('{');
    const e = cleaned.lastIndexOf('}');
    const parsed = JSON.parse(s !== -1 && e > s ? cleaned.slice(s, e + 1) : cleaned);
    return {
      roomStyle: parsed.roomStyle || null,
      detectedObjects: parsed.detectedObjects || [],
      model,
    };
  }

  const errJson = await resp.json().catch(() => null);
  throw new Error(errJson?.error || `Pinterest analiz hatası (HTTP ${resp.status})`);
}

export async function isolatePinterestObject(params: {
  fullRoomImageDataUrl: string;
  croppedImageDataUrl: string;
  item: PinterestDetectedObject;
  geminiKey?: string;
}): Promise<{ studioImageDataUrl: string; model: string }> {
  const key = (params.geminiKey || getSavedGeminiKey()).trim();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['x-gemini-key'] = key;

  const resp = await fetch('/api/pinterest3d?action=isolate', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      fullRoomImageDataUrl: params.fullRoomImageDataUrl,
      croppedImageDataUrl: params.croppedImageDataUrl,
      nameTr: params.item.nameTr,
      category: params.item.category,
      visualDescriptionEn: params.item.visualDescriptionEn,
      widthCm: params.item.widthCm,
      depthCm: params.item.depthCm,
      heightCm: params.item.heightCm,
    }),
  });

  if (resp.ok) {
    const data = await resp.json();
    if (!data.ok || !data.studioImageDataUrl) throw new Error(data.error || 'Nesne izolasyonu başarısız');
    return { studioImageDataUrl: data.studioImageDataUrl, model: data.model || 'gemini-2.5-flash-image' };
  }

  if (resp.status === 404 && key) {
    const crop = splitDataUrl(params.croppedImageDataUrl);
    const full = splitDataUrl(params.fullRoomImageDataUrl);
    if (!crop) throw new Error('Kırpılan görsel okunamadı');
    const parts: any[] = [
      {
        text: `Extract ONLY this exact item ("${params.item.nameTr}": ${params.item.visualDescriptionEn}) and render it cleanly isolated on a pure uniform solid white #FFFFFF studio background, slight 3/4 front view, zero overlapping furniture, zero floor shadows, complete legs and edges visible, 100% faithful to its exact design and texture.`,
      },
      { inlineData: { mimeType: crop.mimeType, data: crop.data } },
    ];
    if (full) parts.push({ inlineData: { mimeType: full.mimeType, data: full.data } });
    const { model, json } = await callDirectGemini(
      key,
      DIRECT_IMAGE_MODELS,
      { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } }
    );
    const candParts = json?.candidates?.[0]?.content?.parts || [];
    for (const p of candParts) {
      const inl = p.inlineData || p.inline_data;
      if (inl?.data) {
        return { studioImageDataUrl: `data:${inl.mimeType || 'image/png'};base64,${inl.data}`, model };
      }
    }
    throw new Error('Gemini görsel döndürmedi');
  }

  const errJson = await resp.json().catch(() => null);
  throw new Error(errJson?.error || `İzolasyon hatası (HTTP ${resp.status})`);
}

const WINDOW_VIEW_SPEC_MAP: Record<RenderWindowViewMode, string> = {
  auto: 'Natural exterior daylight matching the room lighting.',
  paris_balcony:
    'Sunlit Parisian Haussmann limestone buildings, sleek dark matte balcony railing, mansard roofs, and green courtyard trees clearly visible outside the tall windows.',
  bosphorus:
    'Sunny Istanbul Bosphorus sea view with shimmering blue water and distant hillside villas visible outside the windows.',
  garden:
    'Serene lush Mediterranean garden with sunlit olive trees and soft greenery outside the windows.',
  city_night:
    'Refined twilight/night metropolitan skyline with soft bokeh lights visible outside the windows.',
  sheer_studio:
    'Translucent matte off-white Belgian linen sheer curtains softening bright daylight across the windows.',
};

const WALL_FINISH_SPEC_MAP: Record<RenderWallFinishMode, string> = {
  preserve: '',
  lime_plaster: 'Walls finished in warm sand-ivory handcrafted Roman limewash plaster with subtle matte mineral depth.',
  french_boiserie: 'Refined Parisian recessed wall moldings (boiserie) in satin warm chalk-ivory plaster.',
  microcement_stone: 'Architectural matte travertine-tone microcement walls with crisp shadow-gap baseboards.',
};

const FLOOR_FINISH_SPEC_MAP: Record<RenderFloorFinishMode, string> = {
  preserve: '',
  chevron_walnut: 'Rich satin-oiled French chevron American walnut hardwood parquet catching oblique sunlight.',
  natural_oak: 'Wide-plank ultra-matte natural European white oak hardwood flooring.',
  travertine_marble: 'Honed warm Roman travertine natural stone floor slabs with soft veining.',
};

const DECOR_DENSITY_SPEC_MAP: Record<RenderDecorDensityMode, string> = {
  minimal: 'Keep strictly the placed furniture without adding unrequested clutter.',
  balanced: 'Preserve placed catalog furniture cleanly with realistic floor shadows and refined architectural finishing.',
  editorial: 'Preserve every placed catalog piece at its exact position and enrich with tasteful Architectural Digest luxury styling (curated neutral rug/decor harmonious with the prompt).',
};

export async function generatePhotorealRender(params: {
  snapshotDataUrl: string;
  referencePhotoDataUrl?: string;
  styleNote: string;
  roomSummary: string;
  userPrompt?: string;
  renderSettings?: PhotorealRenderSettings;
  productMemories?: PhotorealProductMemoryPayload[];
  geminiKey?: string;
}): Promise<{
  renderImageDataUrl: string;
  model: string;
  usedReferenceTransfer?: boolean;
  productMemoryCount?: number;
}> {
  const key = (params.geminiKey || getSavedGeminiKey()).trim();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['x-gemini-key'] = key;

  const trimmedPrompt = (params.userPrompt || '').trim();
  const rs = params.renderSettings;
  const layoutLock = rs?.layoutLock !== false;
  const rawMemories = Array.isArray(params.productMemories) ? params.productMemories : [];
  // In layoutLock mode, strip external multi-angle studio photos so Gemini NEVER re-composes the camera or shifts sofas!
  const memories: PhotorealProductMemoryPayload[] = layoutLock
    ? rawMemories.map(({ refImageDataUrl: _omit, ...rest }) => rest)
    : rawMemories;

  // Build rich backward-compatible styleNote & roomSummary so even before Vercel redeploys,
  // 100% of the strict pixel-lock, 2D screen anchors, user prompt & material memory take effect immediately!
  const styleParts: string[] = [];
  if (layoutLock) {
    styleParts.push(
      'ABSOLUTE PIXEL-EXACT LAYOUT & CAMERA LOCK: Treat IMAGE 1 as a rigid depth/silhouette buffer. DO NOT move, rotate, resize, add, remove, or swap ANY furniture item, wall, window, or camera angle from IMAGE 1. Keep every sofa/armchair/table at its exact (x,y) pixel coordinates while smoothing polygonal cushion corners into soft luxury tailored upholstery and upgrading to V-Ray 6 global illumination & photorealistic PBR materials.'
    );
  }
  styleParts.push(params.styleNote);
  if (rs) {
    if (rs.windowView && rs.windowView !== 'auto') styleParts.push(`Window View: ${WINDOW_VIEW_SPEC_MAP[rs.windowView]}`);
    if (rs.cameraLens) styleParts.push(`Camera Lens: ${rs.cameraLens} Architectural Digest tilt-shift photography.`);
    if (rs.wallFinish && rs.wallFinish !== 'preserve') styleParts.push(`Wall Finish: ${WALL_FINISH_SPEC_MAP[rs.wallFinish]}`);
    if (rs.floorFinish && rs.floorFinish !== 'preserve') styleParts.push(`Floor Finish: ${FLOOR_FINISH_SPEC_MAP[rs.floorFinish]}`);
    if (rs.decorDensity) styleParts.push(`Styling Density: ${DECOR_DENSITY_SPEC_MAP[rs.decorDensity]}`);
  }
  if (trimmedPrompt) {
    styleParts.push(
      `HIGHEST-PRIORITY USER PROMPT (APPLY VISIBLY WHILE RESPECTING LOCKED FURNITURE): "${trimmedPrompt}".`
    );
  }
  const mergedStyleNote = styleParts.filter(Boolean).join(' | ');

  const memorySpecLines = memories
    .slice(0, 12)
    .map(
      (m, idx) =>
        `Product ${idx + 1}: ${m.name} (${m.dimensionsCm}, ${m.positionNoteEn}${m.screenBoxEn ? `, LOCKED AT IMAGE 1 ${m.screenBoxEn}` : ''}) — ${m.materialSpecEn}`
    )
    .join(' ; ');
  const mergedRoomSummary = memorySpecLines
    ? `${params.roomSummary} || CATALOG PRODUCT MATERIAL MEMORY (UPGRADE SURFACE REALISM IN-PLACE WITHOUT MOVING): ${memorySpecLines}`
    : params.roomSummary;

  const requestBody = {
    snapshotDataUrl: params.snapshotDataUrl,
    referencePhotoDataUrl: params.referencePhotoDataUrl || '',
    styleNote: mergedStyleNote,
    roomSummary: mergedRoomSummary,
    userPrompt: trimmedPrompt,
    renderSettings: { ...(rs || {}), layoutLock },
    productMemories: memories,
  };

  let resp = await fetch('/api/pinterest3d?action=photorealRender', {
    method: 'POST',
    headers,
    body: JSON.stringify(requestBody),
  });

  if (resp.ok) {
    const data = await resp.json();
    if (!data.ok || !data.renderImageDataUrl) throw new Error(data.error || 'Render başarısız');
    return {
      renderImageDataUrl: data.renderImageDataUrl,
      model: data.model || 'gemini-3.1-flash-image',
      usedReferenceTransfer: Boolean(data.usedReferenceTransfer),
      productMemoryCount: typeof data.productMemoryCount === 'number' ? data.productMemoryCount : memories.length,
    };
  }

  // Local Vite dev/preview fallback when /api/pinterest3d returns 404:
  // 1) If user saved a personal Gemini key, call Gemini directly with FULL multimodal product reference transfer!
  if (resp.status === 404 && key) {
    const snap = splitDataUrl(params.snapshotDataUrl);
    const refImg = params.referencePhotoDataUrl ? splitDataUrl(params.referencePhotoDataUrl) : null;
    if (!snap) throw new Error('Sahne görüntüsü alınamadı');

    const attachedRefs = memories
      .filter((m) => Boolean(m.refImageDataUrl))
      .slice(0, 4)
      .map((m) => ({ ...m, parsed: splitDataUrl(m.refImageDataUrl!) }))
      .filter((m) => Boolean(m.parsed));

    const manifest = [
      '- IMAGE 1: Live 3D architectural viewport locking exact camera angle, room geometry, and furniture coordinates.',
    ];
    let idx = 2;
    if (refImg) {
      manifest.push(`- IMAGE ${idx}: Client Pinterest/room style reference photo.`);
      idx += 1;
    }
    for (const r of attachedRefs) {
      manifest.push(
        `- IMAGE ${idx}: Official V-Ray studio reference photo for "${r.name}" (${r.positionNoteEn}). Replicate its exact upholstery, pleats, cane weave, wood rim, fur pillows, and metallic hardware 1:1.`
      );
      idx += 1;
    }

    const directPrompt = [
      'You are an Architectural Digest V-Ray 6 / Corona visualization director.',
      'ATTACHED IMAGES:',
      ...manifest,
      trimmedPrompt
        ? `\nUSER PROMPT (HIGHEST PRIORITY — APPLY 100% VISIBLY): "${trimmedPrompt}"`
        : '',
      `\nSCENE & MATERIAL CONTEXT:\n${mergedRoomSummary}`,
      `\nLIGHTING & RENDER SETTINGS:\n${mergedStyleNote}`,
      '\nOutput ONLY one pure full-bleed ultra-photorealistic V-Ray architectural photograph (zero UI, zero text, zero watermark, exact camera lock from IMAGE 1).',
    ]
      .filter(Boolean)
      .join('\n');

    const parts: any[] = [{ text: directPrompt }, { inlineData: { mimeType: snap.mimeType, data: snap.data } }];
    if (refImg) parts.push({ inlineData: { mimeType: refImg.mimeType, data: refImg.data } });
    for (const r of attachedRefs) {
      if (r.parsed) parts.push({ inlineData: { mimeType: r.parsed.mimeType, data: r.parsed.data } });
    }

    const { model, json } = await callDirectGemini(
      key,
      DIRECT_IMAGE_MODELS,
      {
        contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
      }
    );
    const candParts = json?.candidates?.[0]?.content?.parts || [];
    for (const p of candParts) {
      const inl = p.inlineData || p.inline_data;
      if (inl?.data) {
        return {
          renderImageDataUrl: `data:${inl.mimeType || 'image/png'};base64,${inl.data}`,
          model,
          usedReferenceTransfer: Boolean(refImg || attachedRefs.length > 0),
          productMemoryCount: memories.length,
        };
      }
    }
    throw new Error('Render görseli üretilemedi');
  }

  // 2) On local Vite dev/preview without personal key, route seamlessly to live Vercel Gemini endpoint (CORS enabled)
  if (
    resp.status === 404 &&
    typeof window !== 'undefined' &&
    /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname)
  ) {
    resp = await fetch(`${REMOTE_API_FALLBACK_ORIGIN}/api/pinterest3d?action=photorealRender`, {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (!data.ok || !data.renderImageDataUrl) throw new Error(data.error || 'Render başarısız');
      return {
        renderImageDataUrl: data.renderImageDataUrl,
        model: data.model || 'gemini-3.1-flash-image',
        usedReferenceTransfer: Boolean(data.usedReferenceTransfer || memories.some((m) => m.refImageDataUrl)),
        productMemoryCount: memories.length,
      };
    }
  }

  const errJson = await resp.json().catch(() => null);
  throw new Error(errJson?.error || `Render hatası (HTTP ${resp.status})`);
}

export interface VerifyAndRefineResult {
  model: string;
  matchScore: number;
  critiqueTr: string;
  roomFixes: {
    removeWindows?: boolean;
    wallColorHex?: string | null;
    floorTintHex?: string | null;
    windowSillHeightCm?: number | null;
    windowFrameColorHex?: string | null;
    enableMezzanine?: boolean | null;
    mezzanineHeightCm?: number | null;
  } | null;
  objectFixes: Array<{
    id: string;
    action: 'update' | 'remove';
    wall?: WallId | 'center';
    floorLevel?: 0 | 1;
    relativeX?: number;
    relativeZ?: number;
    elevationCm?: number;
    facingDeg?: number;
    widthCm?: number;
    depthCm?: number;
    heightCm?: number;
    primaryColorHex?: string;
    accentColorHex?: string;
    reasonTr?: string;
  }>;
  missingObjects: PinterestDetectedObject[];
}

export async function verifyAndRefinePinterestRoom(params: {
  originalPhotoDataUrl: string;
  rendered3dDataUrl: string;
  roomSummary: string;
  roomWidthM: number;
  roomDepthM: number;
  roomCeilingM: number;
  placedObjects: Array<Record<string, unknown>>;
  userPrompt?: string;
  geminiKey?: string;
}): Promise<VerifyAndRefineResult> {
  const key = (params.geminiKey || getSavedGeminiKey()).trim();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (key) headers['x-gemini-key'] = key;

  const resp = await fetch('/api/pinterest3d?action=verifyAndRefine', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      originalPhotoDataUrl: params.originalPhotoDataUrl,
      rendered3dDataUrl: params.rendered3dDataUrl,
      roomSummary: params.roomSummary,
      roomWidthM: params.roomWidthM,
      roomDepthM: params.roomDepthM,
      roomCeilingM: params.roomCeilingM,
      placedObjects: params.placedObjects,
      userPrompt: params.userPrompt || '',
    }),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data?.ok) {
    throw new Error(data?.error || `Görsel doğrulama başarısız (HTTP ${resp.status})`);
  }
  return {
    model: data.model || 'gemini-3.8-flash',
    matchScore: typeof data.matchScore === 'number' ? data.matchScore : 85,
    critiqueTr: data.critiqueTr || '3B sahne görsel olarak doğrulandı.',
    roomFixes: data.roomFixes || null,
    objectFixes: Array.isArray(data.objectFixes) ? data.objectFixes : [],
    missingObjects: Array.isArray(data.missingObjects) ? data.missingObjects : [],
  };
}
