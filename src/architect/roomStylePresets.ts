import { findOwningRoomId } from './multiRoomTemplates';
import type { ArchPlacedObject, ArchRoomProject, FloorMaterialKind, ParametricFurnitureKind, WallPattern } from './types';

export interface RoomStylePreset {
  id: string;
  name: string;
  subtitle: string;
  swatches: [string, string, string];
  wallHex: string;
  wallPattern: WallPattern;
  wallBrandLabel: string;
  floorMaterial: FloorMaterialKind;
  floorTintHex: string;
  floorBrandLabel: string;
  baseboardHex: string;
  cabinetHex: string;
  cabinetAccentHex: string;
  woodHex: string;
  upholsteryHex: string;
  rugHex: string;
}

export const ROOM_STYLE_PRESETS: RoomStylePreset[] = [
  {
    id: 'kasmir_mese',
    name: 'Kaşmir & Açık Meşe',
    subtitle: 'Filli Kaşmir · Danube Meşe',
    swatches: ['#e8e1d7', '#c8a578', '#d7cfc4'],
    wallHex: '#ece7df',
    wallPattern: 'smooth',
    wallBrandLabel: 'Filli Boya Cİ-6840 · Beyaz Kaşmir',
    floorMaterial: 'herringbone_oak',
    floorTintHex: '#c8a578',
    floorBrandLabel: 'Kastamonu Floorpan FRV001 · Danube Meşe',
    baseboardHex: '#f3f0ea',
    cabinetHex: '#dfd7cb',
    cabinetAccentHex: '#2c2b29',
    woodHex: '#c8a376',
    upholsteryHex: '#e4ddd2',
    rugHex: '#dfd8cc',
  },
  {
    id: 'ceviz_krem',
    name: 'Sıcak Ceviz & Krem',
    subtitle: 'Lületaşı · Avustralya Ceviz',
    swatches: ['#f3efe7', '#6f4e37', '#c6a260'],
    wallHex: '#f3f0e8',
    wallPattern: 'smooth',
    wallBrandLabel: 'Filli Boya FB-1088 · Lületaşı',
    floorMaterial: 'plank_walnut',
    floorTintHex: '#7d5b42',
    floorBrandLabel: 'Starwood 332 · Avustralya Ceviz',
    baseboardHex: '#f4f1ea',
    cabinetHex: '#f0ece4',
    cabinetAccentHex: '#c6a260',
    woodHex: '#6f4e37',
    upholsteryHex: '#e8e0d2',
    rugHex: '#e3dacb',
  },
  {
    id: 'antrasit_tas',
    name: 'Modern Antrasit & Taş',
    subtitle: 'Jotun Space · Urbancrete',
    swatches: ['#d9d6cf', '#2f3136', '#a8a49c'],
    wallHex: '#dcd9d2',
    wallPattern: 'concrete',
    wallBrandLabel: 'Jotun 10678 · Space',
    floorMaterial: 'microcement',
    floorTintHex: '#b9b5ad',
    floorBrandLabel: 'VitrA Urbancrete VT-URB3 · Beton',
    baseboardHex: '#35373c',
    cabinetHex: '#2f3136',
    cabinetAccentHex: '#d4cfc7',
    woodHex: '#5a4a3c',
    upholsteryHex: '#7c7b78',
    rugHex: '#cfc9be',
  },
  {
    id: 'japandi_kum',
    name: 'Japandi Kum & Keten',
    subtitle: 'Kum Beji · Tibet Açık Meşe',
    swatches: ['#e6ded0', '#d4c3a9', '#b8a994'],
    wallHex: '#ebe4d8',
    wallPattern: 'smooth',
    wallBrandLabel: 'Filli Boya · Kum Beji',
    floorMaterial: 'plank_oak',
    floorTintHex: '#d4c3a9',
    floorBrandLabel: 'AGT Effect PRK902 · Tibet Açık',
    baseboardHex: '#ede7dc',
    cabinetHex: '#e3dacb',
    cabinetAccentHex: '#4f4337',
    woodHex: '#cfa97c',
    upholsteryHex: '#dfd6c8',
    rugHex: '#e5ded1',
  },
  {
    id: 'klasik_mermer',
    name: 'Klasik Beyaz & Mermer',
    subtitle: 'Evogloss Beyaz · Calacatta',
    swatches: ['#f6f5f1', '#e6e3dc', '#242528'],
    wallHex: '#f5f4f0',
    wallPattern: 'boiserie',
    wallBrandLabel: 'Kastamonu Evogloss P001 · Süpermat Beyaz',
    floorMaterial: 'marble',
    floorTintHex: '#efede8',
    floorBrandLabel: 'VitrA Marmori VT-MRM1 · Calacatta',
    baseboardHex: '#f7f6f2',
    cabinetHex: '#f4f3ef',
    cabinetAccentHex: '#242528',
    woodHex: '#b89670',
    upholsteryHex: '#ebe8e1',
    rugHex: '#e7e4dc',
  },
  {
    id: 'adacayi_mese',
    name: 'Adaçayı Yeşil & Meşe',
    subtitle: 'Jotun Pale Linden · Meşe',
    swatches: ['#c6ccb8', '#60735b', '#c6a278'],
    wallHex: '#d3d8c9',
    wallPattern: 'smooth',
    wallBrandLabel: 'Jotun 8281 · Pale Linden',
    floorMaterial: 'plank_oak',
    floorTintHex: '#caa87e',
    floorBrandLabel: 'Çamsan Platinum 2108 · Amasra Meşe',
    baseboardHex: '#f3f1eb',
    cabinetHex: '#5f7359',
    cabinetAccentHex: '#c8a86b',
    woodHex: '#c6a278',
    upholsteryHex: '#ece7dd',
    rugHex: '#e4ddd0',
  },
];

export const CABINET_FINISH_SWATCHES = [
  { id: 'kasmir', label: 'Kaşmir Mat', hex: '#ddd5c9', accent: '#2b2a28', brand: 'AGT Supramat · Kaşmir' },
  { id: 'beyaz', label: 'Süpermat Beyaz', hex: '#f4f3ef', accent: '#262628', brand: 'Kastamonu Evogloss P001' },
  { id: 'ceviz', label: 'Sıcak Ceviz', hex: '#6f4e37', accent: '#c6a260', brand: 'Starwood 332 · Ceviz' },
  { id: 'antrasit', label: 'Antrasit', hex: '#2e3035', accent: '#c8a86b', brand: 'AGT 3015 · Antrasit' },
  { id: 'adacayi', label: 'Adaçayı Yeşil', hex: '#5f7359', accent: '#c8a86b', brand: 'Jotun 8281 · Adaçayı' },
  { id: 'lacivert', label: 'Gece Lacivert', hex: '#1e3557', accent: '#c8a86b', brand: 'Jotun · Gece Lacivert' },
];

export const WOOD_TONE_SWATCHES = [
  { id: 'acik_mese', label: 'Açık Meşe', hex: '#cfa97c', brand: 'Floorpan · Danube Meşe' },
  { id: 'kayin', label: 'Doğal Kayın', hex: '#d8bc96', brand: 'AGT · Doğal Kayın' },
  { id: 'ceviz', label: 'Sıcak Ceviz', hex: '#6f4e37', brand: 'Starwood · Ceviz' },
  { id: 'fume_mese', label: 'Füme Meşe', hex: '#584b3f', brand: 'Çamsan · Füme Meşe' },
  { id: 'siyah_mese', label: 'Siyah Meşe', hex: '#262523', brand: 'AGT · Siyah Meşe' },
];

const CABINET_KINDS = new Set<ParametricFurnitureKind>([
  'kitchen_counter',
  'kitchen_upper_cabinet',
  'kitchen_island',
  'kitchen_pantry',
  'wardrobe',
  'corner_wardrobe',
  'built_in_bookcase',
  'upper_bookcase',
  'bookshelf',
  'tv_wall_unit',
  'tv_baza',
  'sideboard',
  'dresser',
  'bathroom_vanity',
  'bathroom_shelf',
  'window_seat_bench',
  'shoe_bench',
]);

const WOOD_FURNITURE_KINDS = new Set<ParametricFurnitureKind>([
  'dining_table',
  'dining_chair',
  'dining_bench',
  'coffee_table_rect',
  'coffee_table_round',
  'console_table',
  'desk',
  'vanity_table',
  'nightstand',
  'wall_shelf',
  'bar_stool',
  'coat_rack',
]);

const UPHOLSTERY_KINDS = new Set<ParametricFurnitureKind>([
  'sofa',
  'l_sofa',
  'armchair',
  'ottoman',
  'bed_frame',
  'throw_pillow',
  'hanging_chair',
]);

function recolorObjectForPreset(obj: ArchPlacedObject, preset: RoomStylePreset): ArchPlacedObject {
  const k = obj.parametricKind;
  if (!k) return obj;
  if (k === 'rug_custom') {
    return { ...obj, parametricColorHex: preset.rugHex };
  }
  if (CABINET_KINDS.has(k)) {
    return {
      ...obj,
      parametricColorHex: preset.cabinetHex,
      parametricAccentHex: preset.cabinetAccentHex,
    };
  }
  if (WOOD_FURNITURE_KINDS.has(k)) {
    return {
      ...obj,
      parametricColorHex: preset.woodHex,
      parametricAccentHex: preset.cabinetAccentHex,
    };
  }
  if (UPHOLSTERY_KINDS.has(k)) {
    return {
      ...obj,
      parametricColorHex: preset.upholsteryHex,
    };
  }
  return obj;
}

export function applyStylePresetToRoom(
  project: ArchRoomProject,
  roomId: string,
  preset: RoomStylePreset
): ArchRoomProject {
  const nextObjects = project.objects.map((o) =>
    findOwningRoomId(project, o.x, o.z) === roomId ? recolorObjectForPreset(o, preset) : o
  );

  if (roomId === 'main') {
    const wSpec = { colorHex: preset.wallHex, pattern: preset.wallPattern, brandLabel: preset.wallBrandLabel };
    return {
      ...project,
      floorMaterial: preset.floorMaterial,
      floorTintHex: preset.floorTintHex,
      floorBrandLabel: preset.floorBrandLabel,
      baseboardColorHex: preset.baseboardHex,
      walls: {
        north: { ...wSpec },
        south: { ...wSpec },
        west: { ...wSpec },
        east: { ...wSpec },
      },
      objects: nextObjects,
    };
  }

  return {
    ...project,
    adjacentRooms: (project.adjacentRooms || []).map((r) =>
      r.id === roomId
        ? {
            ...r,
            floorMaterial: preset.floorMaterial,
            floorTintHex: preset.floorTintHex,
            floorBrandLabel: preset.floorBrandLabel,
            wallColorHex: preset.wallHex,
            wallPattern: preset.wallPattern,
            wallBrandLabel: preset.wallBrandLabel,
            baseboardColorHex: preset.baseboardHex,
          }
        : r
    ),
    objects: nextObjects,
  };
}

export function applyCabinetFinishToRoom(
  project: ArchRoomProject,
  roomId: string,
  hex: string,
  accentHex: string,
  brandLabel: string
): { project: ArchRoomProject; changedCount: number } {
  let changedCount = 0;
  const nextObjects = project.objects.map((o) => {
    if (findOwningRoomId(project, o.x, o.z) !== roomId) return o;
    if (o.parametricKind && CABINET_KINDS.has(o.parametricKind)) {
      changedCount++;
      return {
        ...o,
        parametricColorHex: hex,
        parametricAccentHex: accentHex,
        materialBrandLabel: brandLabel,
      };
    }
    return o;
  });
  return { project: { ...project, objects: nextObjects }, changedCount };
}

export function applyWoodToneToRoom(
  project: ArchRoomProject,
  roomId: string,
  hex: string,
  brandLabel: string
): { project: ArchRoomProject; changedCount: number } {
  let changedCount = 0;
  const nextObjects = project.objects.map((o) => {
    if (findOwningRoomId(project, o.x, o.z) !== roomId) return o;
    if (o.parametricKind && WOOD_FURNITURE_KINDS.has(o.parametricKind)) {
      changedCount++;
      return {
        ...o,
        parametricColorHex: hex,
        materialBrandLabel: brandLabel,
      };
    }
    return o;
  });
  return { project: { ...project, objects: nextObjects }, changedCount };
}
