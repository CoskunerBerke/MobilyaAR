import type { Product } from '../lib/products';
import {
  createDefaultArchitectProject,
  getMainRoomName,
  type ArchAdjacentRoom,
  type ArchPlacedObject,
  type ArchRoomProject,
  type PassageStyle,
  type RoomKind,
  type WallId,
} from './types';

export type ApartmentPresetId = 'single' | '1+1' | '2+1' | '3+1';

export function oppositeWall(w: WallId): WallId {
  if (w === 'north') return 'south';
  if (w === 'south') return 'north';
  if (w === 'east') return 'west';
  return 'east';
}

interface RoomDefaults {
  name: string;
  w: number;
  d: number;
  floorMaterial: ArchAdjacentRoom['floorMaterial'];
  floorTintHex: string;
  floorBrandLabel: string;
  wallColorHex: string;
  wallPattern: ArchAdjacentRoom['wallPattern'];
  wallBrandLabel: string;
  passageStyle: PassageStyle;
  passageWidthCm: number;
}

export const ROOM_KIND_DEFAULTS: Record<RoomKind, RoomDefaults> = {
  living: {
    name: 'Oturma Odası',
    w: 4.4,
    d: 3.8,
    floorMaterial: 'herringbone_oak',
    floorTintHex: '#c4a47c',
    floorBrandLabel: 'Kastamonu Floorpan FRV001 · Danube Meşe',
    wallColorHex: '#f3f1eb',
    wallPattern: 'smooth',
    wallBrandLabel: 'Filli Boya FB-1088 · Lületaşı',
    passageStyle: 'open_arch',
    passageWidthCm: 145,
  },
  bedroom: {
    name: 'Yatak Odası',
    w: 3.8,
    d: 3.6,
    floorMaterial: 'plank_oak',
    floorTintHex: '#d4c5b0',
    floorBrandLabel: 'AGT Effect PRK902 · Tibet Açık',
    wallColorHex: '#dcd4c6',
    wallPattern: 'smooth',
    wallBrandLabel: 'Jotun 10678 · Space',
    passageStyle: 'door',
    passageWidthCm: 95,
  },
  kitchen: {
    name: 'Mutfak',
    w: 3.4,
    d: 3.8,
    floorMaterial: 'microcement',
    floorTintHex: '#c8c4bc',
    floorBrandLabel: 'VitrA Urbancrete VT-URB3 · Beton',
    wallColorHex: '#f3f1eb',
    wallPattern: 'smooth',
    wallBrandLabel: 'Kastamonu Evogloss P001 · Süpermat Beyaz',
    passageStyle: 'open_arch',
    passageWidthCm: 140,
  },
  bathroom: {
    name: 'Banyo / WC',
    w: 2.6,
    d: 2.6,
    floorMaterial: 'marble',
    floorTintHex: '#efede8',
    floorBrandLabel: 'VitrA Marmori VT-MRM1 · Calacatta',
    wallColorHex: '#f0eee9',
    wallPattern: 'marble',
    wallBrandLabel: 'VitrA Marble-X VT-MX1 · Statuario',
    passageStyle: 'door',
    passageWidthCm: 85,
  },
  hallway: {
    name: 'Koridor / Hol',
    w: 4.8,
    d: 1.6,
    floorMaterial: 'herringbone_oak',
    floorTintHex: '#c4a47c',
    floorBrandLabel: 'Kastamonu Floorpan FRV001 · Danube Meşe',
    wallColorHex: '#e6dfd4',
    wallPattern: 'smooth',
    wallBrandLabel: 'Filli Boya Cİ-6840 · Beyaz Kaşmir',
    passageStyle: 'open_arch',
    passageWidthCm: 150,
  },
  office: {
    name: 'Çalışma Odası',
    w: 3.4,
    d: 3.4,
    floorMaterial: 'plank_oak',
    floorTintHex: '#cdb38f',
    floorBrandLabel: 'Çamsan Platinum 2108 · Amasra Meşe',
    wallColorHex: '#c6ccb8',
    wallPattern: 'smooth',
    wallBrandLabel: 'Jotun 8281 · Pale Linden',
    passageStyle: 'door',
    passageWidthCm: 95,
  },
  balcony: {
    name: 'Balkon / Teras',
    w: 3.6,
    d: 1.8,
    floorMaterial: 'travertine',
    floorTintHex: '#dfd6c6',
    floorBrandLabel: 'VitrA Canyon VT-CNY2 · Traverten',
    wallColorHex: '#ece8df',
    wallPattern: 'stone',
    wallBrandLabel: 'VitrA Canyon VT-CNW · Taş',
    passageStyle: 'open_wide',
    passageWidthCm: 180,
  },
};

function makeStarterFixturesForRoom(room: ArchAdjacentRoom, idPrefix: string): ArchPlacedObject[] {
  const cx = room.centerXM;
  const cz = room.centerZM;
  const hw = room.widthM * 0.5;
  const hd = room.depthM * 0.5;
  const backSide = room.attachedSide; // Push main fixtures against the wall OPPOSITE the entry doorway!
  const items: ArchPlacedObject[] = [];

  if (room.roomKind === 'bathroom') {
    // VitrA WC + Aynalı Banyo Lavabo + Cam Duşakabin neatly hugging bathroom walls
    items.push(
      {
        id: `${idPrefix}-wc`,
        name: 'VitrA Asma Klozet (WC)',
        category: 'Banyo & WC',
        dimensionsCm: '42 × 68 × 110 cm',
        parametricKind: 'toilet_wc',
        parametricColorHex: '#f7f6f2',
        parametricAccentHex: '#c8cdd4',
        x: cx - hw + 0.45,
        y: 0,
        z: cz + hd - 0.38,
        rot: Math.PI,
        widthM: 0.42,
        depthM: 0.68,
        heightM: 1.1,
        mountMode: 'wall',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-vanity`,
        name: 'VitrA Aynalı Banyo Lavabo',
        category: 'Banyo & WC',
        dimensionsCm: '100 × 48 × 195 cm',
        parametricKind: 'bathroom_vanity',
        parametricColorHex: '#b99268',
        parametricAccentHex: '#c8cdd4',
        x: cx + hw - 0.26,
        y: 0,
        z: cz - 0.1,
        rot: -Math.PI / 2,
        widthM: 1.0,
        depthM: 0.48,
        heightM: 1.95,
        mountMode: 'wall',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-shower`,
        name: 'Cam Duşakabin (95×95)',
        category: 'Banyo & WC',
        dimensionsCm: '95 × 95 × 205 cm',
        parametricKind: 'shower_cabin',
        parametricColorHex: '#242528',
        parametricAccentHex: '#cfd4da',
        x: cx + hw - 0.52,
        y: 0,
        z: cz + hd - 0.52,
        rot: Math.PI,
        widthM: 0.95,
        depthM: 0.95,
        heightM: 2.05,
        mountMode: 'floor',
        source: 'parametric',
      }
    );
    return items;
  }

  if (room.roomKind === 'kitchen') {
    // ALWAYS place kitchen counter + upper cabinet + fridge along `backSide` (the solid wall OPPOSITE the entry doorway!)
    const isNS = backSide === 'north' || backSide === 'south';
    const wallLen = isNS ? room.widthM : room.depthM;
    const cw = Math.min(2.4, Math.max(1.5, wallLen - 1.05));
    const kRot =
      backSide === 'north' ? 0 : backSide === 'south' ? Math.PI : backSide === 'west' ? Math.PI / 2 : -Math.PI / 2;
    const rx = Math.cos(kRot);
    const rz = -Math.sin(kRot);
    const fx = Math.sin(kRot);
    const fz = Math.cos(kRot);
    const wallCenterX = backSide === 'west' ? cx - hw : backSide === 'east' ? cx + hw : cx;
    const wallCenterZ = backSide === 'north' ? cz - hd : backSide === 'south' ? cz + hd : cz;
    const placeAlongBack = (lat: number, depthOff: number) => ({
      x: Number((wallCenterX + rx * lat + fx * depthOff).toFixed(3)),
      z: Number((wallCenterZ + rz * lat + fz * depthOff).toFixed(3)),
    });
    const counterLat = -0.38;
    const fridgeLat = wallLen * 0.5 - 0.42;
    const cPos = placeAlongBack(counterLat, 0.35);
    const uPos = placeAlongBack(counterLat, 0.2);
    const fPos = placeAlongBack(fridgeLat, 0.38);
    const tPos = {
      x: Number((cx - fx * 0.25).toFixed(3)),
      z: Number((cz - fz * 0.25).toFixed(3)),
    };
    items.push(
      {
        id: `${idPrefix}-counter`,
        name: 'Technotop Laminat Tezgah (F024)',
        category: 'Tezgah & Mutfak',
        dimensionsCm: `${Math.round(cw * 100)} × 65 × 90 cm`,
        parametricKind: 'kitchen_counter',
        parametricColorHex: '#efede7',
        parametricAccentHex: '#3f4247',
        countertopSurface: 'marble',
        materialBrandLabel: 'Kastamonu F024 · Apollon Beyaz Mermer',
        attachedWall: backSide,
        x: cPos.x,
        y: 0,
        z: cPos.z,
        rot: kRot,
        widthM: cw,
        depthM: 0.65,
        heightM: 0.9,
        mountMode: 'wall',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-upper`,
        name: 'Üst Mutfak Dolabı (Evogloss P001)',
        category: 'Tezgah & Mutfak',
        dimensionsCm: `${Math.round(cw * 100)} × 36 × 72 cm`,
        parametricKind: 'kitchen_upper_cabinet',
        parametricColorHex: '#f3f1eb',
        parametricAccentHex: '#262628',
        attachedWall: backSide,
        x: uPos.x,
        y: 1.48,
        z: uPos.z,
        rot: kRot,
        widthM: cw,
        depthM: 0.36,
        heightM: 0.72,
        mountMode: 'wall',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-fridge`,
        name: 'Ankastre Inox Buzdolabı',
        category: 'Mutfak',
        dimensionsCm: '75 × 70 × 192 cm',
        parametricKind: 'fridge',
        parametricColorHex: '#c6c9ce',
        parametricAccentHex: '#2b2d31',
        attachedWall: backSide,
        x: fPos.x,
        y: 0,
        z: fPos.z,
        rot: kRot,
        widthM: 0.75,
        depthM: 0.7,
        heightM: 1.92,
        mountMode: 'wall',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-table`,
        name: 'Mutfak Yemek Masası',
        category: 'Masa',
        dimensionsCm: '140 × 80 × 75 cm',
        parametricKind: 'dining_table',
        parametricColorHex: '#b9936a',
        parametricAccentHex: '#252423',
        x: tPos.x,
        y: 0,
        z: tPos.z,
        rot: kRot,
        widthM: Math.min(1.4, room.widthM * 0.55),
        depthM: 0.8,
        heightM: 0.75,
        mountMode: 'floor',
        source: 'parametric',
      }
    );
    return items;
  }

  if (room.roomKind === 'bedroom') {
    const isLarge = room.widthM >= 3.7;
    const bedW = isLarge ? 1.7 : 1.15;
    const bedRot = backSide === 'south' ? Math.PI : 0;
    const bedZ = backSide === 'south' ? cz + hd - 1.1 : cz - hd + 1.1;
    items.push(
      {
        id: `${idPrefix}-bed`,
        name: isLarge ? 'Çift Kişilik Yatak' : 'Tek Kişilik Yatak',
        category: 'Yatak',
        dimensionsCm: `${Math.round(bedW * 100)} × 205 × 110 cm`,
        parametricKind: 'bed_frame',
        parametricColorHex: '#dcd5c9',
        parametricAccentHex: '#b9936c',
        x: cx - 0.25,
        y: 0,
        z: bedZ,
        rot: bedRot,
        widthM: bedW,
        depthM: 2.05,
        heightM: 1.1,
        mountMode: 'floor',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-wardrobe`,
        name: 'Mimari Gardırop (Starwood 139)',
        category: 'Depolama',
        dimensionsCm: '180 × 58 × 235 cm',
        parametricKind: 'wardrobe',
        parametricColorHex: '#cfc6b8',
        parametricAccentHex: '#2b2a28',
        materialBrandLabel: 'Starwood 139 · Kumtaşı Kaşmir',
        x: cx + hw - 0.32,
        y: 0,
        z: cz,
        rot: -Math.PI / 2,
        widthM: Math.min(1.8, room.depthM - 1.0),
        depthM: 0.58,
        heightM: 2.35,
        mountMode: 'wall',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-night`,
        name: 'Komodin',
        category: 'Yatak',
        dimensionsCm: '50 × 40 × 52 cm',
        parametricKind: 'nightstand',
        parametricColorHex: '#876246',
        parametricAccentHex: '#252423',
        x: cx - 0.25 - bedW * 0.5 - 0.32,
        y: 0,
        z: backSide === 'south' ? cz + hd - 0.26 : cz - hd + 0.26,
        rot: bedRot,
        widthM: 0.5,
        depthM: 0.4,
        heightM: 0.52,
        mountMode: 'floor',
        source: 'parametric',
      }
    );
    return items;
  }

  if (room.roomKind === 'office') {
    items.push(
      {
        id: `${idPrefix}-desk`,
        name: 'Çalışma Masası',
        category: 'Çalışma',
        dimensionsCm: '150 × 70 × 75 cm',
        parametricKind: 'desk',
        parametricColorHex: '#a47e5a',
        parametricAccentHex: '#252527',
        x: cx - 0.2,
        y: 0,
        z: cz - hd + 0.52,
        rot: 0,
        widthM: 1.5,
        depthM: 0.7,
        heightM: 0.75,
        mountMode: 'floor',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-chair`,
        name: 'Çalışma Koltuğu',
        category: 'Sandalye',
        dimensionsCm: '62 × 62 × 92 cm',
        parametricKind: 'office_chair',
        parametricColorHex: '#334d3e',
        parametricAccentHex: '#232325',
        x: cx - 0.2,
        y: 0,
        z: cz - hd + 1.15,
        rot: Math.PI,
        widthM: 0.62,
        depthM: 0.62,
        heightM: 0.92,
        mountMode: 'floor',
        source: 'parametric',
      },
      {
        id: `${idPrefix}-shelf`,
        name: 'Işıklı Kitaplık',
        category: 'Depolama',
        dimensionsCm: '140 × 36 × 220 cm',
        parametricKind: 'bookshelf',
        parametricColorHex: '#6d4c35',
        parametricAccentHex: '#242322',
        x: cx - hw + 0.22,
        y: 0,
        z: cz + 0.2,
        rot: Math.PI / 2,
        widthM: 1.4,
        depthM: 0.36,
        heightM: 2.2,
        mountMode: 'wall',
        source: 'parametric',
      }
    );
    return items;
  }

  return items;
}

/**
 * Sims-style "+ Yanına Oda Ekle": snaps a brand-new connected room flush onto any side of
 * either the primary room ('main') or any previously added room, cutting a walk-through passage!
 */
export function attachAdjacentRoom(
  project: ArchRoomProject,
  opts: {
    parentRoomId: string;
    side: WallId;
    roomKind: RoomKind;
    name?: string;
    widthM?: number;
    depthM?: number;
    passageStyle?: PassageStyle;
    autoFurnish?: boolean;
  }
): { room: ArchAdjacentRoom; newObjects: ArchPlacedObject[] } {
  const T = project.wallThicknessM || 0.18;
  const def = ROOM_KIND_DEFAULTS[opts.roomKind];
  const existing = project.adjacentRooms || [];
  const parent =
    opts.parentRoomId === 'main'
      ? { cx: 0, cz: 0, w: project.widthM, d: project.depthM }
      : (() => {
          const found = existing.find((r) => r.id === opts.parentRoomId);
          return found
            ? { cx: found.centerXM, cz: found.centerZM, w: found.widthM, d: found.depthM }
            : { cx: 0, cz: 0, w: project.widthM, d: project.depthM };
        })();

  const w = Math.max(1.4, Math.min(8.0, opts.widthM ?? def.w));
  const d = Math.max(1.4, Math.min(8.0, opts.depthM ?? def.d));

  let centerXM = parent.cx;
  let centerZM = parent.cz;
  if (opts.side === 'east') centerXM = parent.cx + parent.w * 0.5 + T + w * 0.5;
  else if (opts.side === 'west') centerXM = parent.cx - parent.w * 0.5 - T - w * 0.5;
  else if (opts.side === 'south') centerZM = parent.cz + parent.d * 0.5 + T + d * 0.5;
  else centerZM = parent.cz - parent.d * 0.5 - T - d * 0.5;

  // Avoid overlapping an already placed room along the same side by shifting along the wall axis
  const allRects = [
    { minX: -project.widthM * 0.5, maxX: project.widthM * 0.5, minZ: -project.depthM * 0.5, maxZ: project.depthM * 0.5 },
    ...existing.map((r) => ({
      minX: r.centerXM - r.widthM * 0.5,
      maxX: r.centerXM + r.widthM * 0.5,
      minZ: r.centerZM - r.depthM * 0.5,
      maxZ: r.centerZM + r.depthM * 0.5,
    })),
  ];
  const overlapsAny = (cx: number, cz: number) => {
    const a0x = cx - w * 0.5 + 0.05;
    const a1x = cx + w * 0.5 - 0.05;
    const a0z = cz - d * 0.5 + 0.05;
    const a1z = cz + d * 0.5 - 0.05;
    return allRects.some((b) => !(a1x <= b.minX || b.maxX <= a0x || a1z <= b.minZ || b.maxZ <= a0z));
  };
  if (overlapsAny(centerXM, centerZM)) {
    const shifts = [2.4, -2.4, 4.0, -4.0, 5.5, -5.5];
    for (const s of shifts) {
      const tx = opts.side === 'north' || opts.side === 'south' ? centerXM + s : centerXM;
      const tz = opts.side === 'east' || opts.side === 'west' ? centerZM + s : centerZM;
      if (!overlapsAny(tx, tz)) {
        centerXM = tx;
        centerZM = tz;
        break;
      }
    }
  }

  const sameKindCount = existing.filter((r) => r.roomKind === opts.roomKind).length;
  const label = opts.name?.trim() || (sameKindCount > 0 ? `${def.name} ${sameKindCount + 1}` : def.name);
  const id = `room-${opts.roomKind}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

  const room: ArchAdjacentRoom = {
    id,
    name: label,
    roomKind: opts.roomKind,
    centerXM: Number(centerXM.toFixed(2)),
    centerZM: Number(centerZM.toFixed(2)),
    widthM: Number(w.toFixed(2)),
    depthM: Number(d.toFixed(2)),
    parentRoomId: opts.parentRoomId,
    attachedSide: opts.side,
    passageStyle: opts.passageStyle ?? def.passageStyle,
    passageWidthCm: def.passageWidthCm,
    floorMaterial: def.floorMaterial,
    floorTintHex: def.floorTintHex,
    floorBrandLabel: def.floorBrandLabel,
    wallColorHex: def.wallColorHex,
    wallPattern: def.wallPattern,
    wallBrandLabel: def.wallBrandLabel,
    baseboardColorHex: project.baseboardColorHex,
    hasWindow: opts.roomKind !== 'hallway' && opts.roomKind !== 'bathroom',
    windowWall: opts.side,
  };

  const newObjects = opts.autoFurnish === false ? [] : makeStarterFixturesForRoom(room, id);
  return { room, newObjects };
}

/**
 * Builds complete 1-click Turkish residential floor plans (Tek Oda / 1+1 / 2+1 / 3+1 Tam Daire)
 * with mathematically verified zero-overlap partition walls, walk-through doorways,
 * room-specific Turkish supplier materials, and starter furniture!
 */
export function buildApartmentPreset(preset: ApartmentPresetId, catalogProducts: Product[]): ArchRoomProject {
  const base = createDefaultArchitectProject(catalogProducts);
  if (preset === 'single') {
    return { ...base, projectName: 'Modern Salon Projesi', adjacentRooms: [] };
  }

  const T = base.wallThicknessM; // 0.18 m
  // Clean salon geometry tailored for connected apartments (remove colliding west/east extra openings)
  const salonW = 5.4;
  const salonD = 4.6;
  const cleanBase: ArchRoomProject = {
    ...base,
    widthM: salonW,
    depthM: salonD,
    wallZones: [],
    columns: [],
    beams: [],
    windows: [
      {
        id: 'win-salon-north',
        wall: 'north',
        kind: 'triple',
        offsetCm: 270,
        widthCm: 280,
        heightCm: 225,
        sillHeightCm: 25,
        frameColorHex: '#26282c',
        hasSill: true,
        curtainStyle: 'sheer_and_drape',
        curtainColorHex: '#d9d1c3',
        curtainOpenRatio: 0.72,
      },
    ],
    doors: [],
    curtainCoves: [
      {
        id: 'cove-north',
        wall: 'north',
        depthCm: 22,
        dropCm: 18,
        ledEnabled: true,
        ledColorHex: '#ffddb0',
        ledIntensity: 1.15,
        colorHex: '#f8f7f3',
      },
    ],
  };

  const rooms: ArchAdjacentRoom[] = [];
  const extraObjects: ArchPlacedObject[] = [];

  const pushRoom = (r: ArchAdjacentRoom, furnish = true) => {
    rooms.push(r);
    if (furnish) extraObjects.push(...makeStarterFixturesForRoom(r, r.id));
  };

  if (preset === '1+1') {
    // Mutfak (East of Salon) + Yatak Odası (South-West) + Banyo/WC (South-East)
    const kitchen: ArchAdjacentRoom = {
      id: 'apt-kitchen',
      name: 'Mutfak',
      roomKind: 'kitchen',
      centerXM: Number((salonW * 0.5 + T + 1.7).toFixed(2)),
      centerZM: 0,
      widthM: 3.4,
      depthM: salonD,
      parentRoomId: 'main',
      attachedSide: 'east',
      passageStyle: 'open_arch',
      passageWidthCm: 150,
      floorMaterial: 'microcement',
      floorTintHex: '#c8c4bc',
      floorBrandLabel: 'VitrA Urbancrete VT-URB3 · Beton',
      wallColorHex: '#f3f1eb',
      wallPattern: 'smooth',
      wallBrandLabel: 'Kastamonu Evogloss P001 · Beyaz',
      baseboardColorHex: '#f4f2ec',
      hasWindow: true,
      windowWall: 'north',
    };
    const bedroom1: ArchAdjacentRoom = {
      id: 'apt-bed1',
      name: 'Yatak Odası',
      roomKind: 'bedroom',
      centerXM: -0.7,
      centerZM: Number((salonD * 0.5 + T + 1.8).toFixed(2)),
      widthM: 4.0,
      depthM: 3.6,
      parentRoomId: 'main',
      attachedSide: 'south',
      passageStyle: 'door',
      passageWidthCm: 95,
      floorMaterial: 'plank_oak',
      floorTintHex: '#d4c5b0',
      floorBrandLabel: 'AGT Effect PRK902 · Tibet Açık',
      wallColorHex: '#dcd4c6',
      wallPattern: 'smooth',
      wallBrandLabel: 'Jotun 10678 · Space',
      baseboardColorHex: '#f4f2ec',
      hasWindow: true,
      windowWall: 'south',
    };
    const bath: ArchAdjacentRoom = {
      id: 'apt-bath',
      name: 'Banyo / WC',
      roomKind: 'bathroom',
      centerXM: Number((1.3 + T + 1.4).toFixed(2)),
      centerZM: Number((salonD * 0.5 + T + 1.8).toFixed(2)),
      widthM: 2.8,
      depthM: 3.6,
      parentRoomId: 'main',
      attachedSide: 'south',
      passageStyle: 'door',
      passageWidthCm: 85,
      floorMaterial: 'marble',
      floorTintHex: '#efede8',
      floorBrandLabel: 'VitrA Marmori VT-MRM1 · Calacatta',
      wallColorHex: '#f0eee9',
      wallPattern: 'marble',
      wallBrandLabel: 'VitrA Marble-X VT-MX1 · Statuario',
      baseboardColorHex: '#f4f2ec',
      hasWindow: false,
    };
    pushRoom(kitchen);
    pushRoom(bedroom1);
    pushRoom(bath);
    return {
      ...cleanBase,
      projectName: '1+1 Modern Daire Planı',
      adjacentRooms: rooms,
      objects: [...cleanBase.objects, ...extraObjects],
    };
  }

  // Shared Core for 2+1 and 3+1: Salon + East Mutfak + South Koridor + South Ebeveyn Yatak + Genç Odası + Banyo/WC
  const kitchen: ArchAdjacentRoom = {
    id: 'apt-kitchen',
    name: 'Mutfak',
    roomKind: 'kitchen',
    centerXM: Number((salonW * 0.5 + T + 1.7).toFixed(2)), // 4.58
    centerZM: 0,
    widthM: 3.4,
    depthM: salonD,
    parentRoomId: 'main',
    attachedSide: 'east',
    passageStyle: 'open_arch',
    passageWidthCm: 145,
    floorMaterial: 'microcement',
    floorTintHex: '#c8c4bc',
    floorBrandLabel: 'VitrA Urbancrete VT-URB3 · Beton',
    wallColorHex: '#f3f1eb',
    wallPattern: 'smooth',
    wallBrandLabel: 'Kastamonu Evogloss P001 · Beyaz',
    baseboardColorHex: '#f4f2ec',
    hasWindow: true,
    windowWall: 'north',
  };

  const hallwayZ = Number((salonD * 0.5 + T + 0.8).toFixed(2)); // 3.28
  const hallway: ArchAdjacentRoom = {
    id: 'apt-hall',
    name: 'Koridor / Hol',
    roomKind: 'hallway',
    centerXM: 0.4,
    centerZM: hallwayZ,
    widthM: 10.0, // -4.60 .. +5.40 (cleanly connects Salon, 3. Oda, Master, Genç & Banyo!)
    depthM: 1.6, // 2.48 .. 4.08
    parentRoomId: 'main',
    attachedSide: 'south',
    passageStyle: 'open_arch',
    passageWidthCm: 155,
    floorMaterial: 'herringbone_oak',
    floorTintHex: '#c4a47c',
    floorBrandLabel: 'Kastamonu Floorpan FRV001 · Danube Meşe',
    wallColorHex: '#e6dfd4',
    wallPattern: 'smooth',
    wallBrandLabel: 'Filli Boya Cİ-6840 · Beyaz Kaşmir',
    baseboardColorHex: '#f4f2ec',
    hasWindow: false,
  };

  const row3Z = Number((hallwayZ + 0.8 + T + 1.8).toFixed(2)); // 6.06
  const masterBed: ArchAdjacentRoom = {
    id: 'apt-bed-master',
    name: 'Ebeveyn Yatak Odası',
    roomKind: 'bedroom',
    centerXM: -2.0, // -4.10 .. +0.10
    centerZM: row3Z,
    widthM: 4.2,
    depthM: 3.6,
    parentRoomId: 'apt-hall',
    attachedSide: 'south',
    passageStyle: 'door',
    passageWidthCm: 95,
    floorMaterial: 'plank_oak',
    floorTintHex: '#d4c5b0',
    floorBrandLabel: 'AGT Effect PRK902 · Tibet Açık',
    wallColorHex: '#dcd4c6',
    wallPattern: 'smooth',
    wallBrandLabel: 'Jotun 10678 · Space',
    baseboardColorHex: '#f4f2ec',
    hasWindow: true,
    windowWall: 'south',
  };

  const teenBed: ArchAdjacentRoom = {
    id: 'apt-bed-2',
    name: 'Genç Odası',
    roomKind: 'bedroom',
    centerXM: 1.98, // 0.28 .. 3.68 (exact 0.18m wall gap from masterBed!)
    centerZM: row3Z,
    widthM: 3.4,
    depthM: 3.6,
    parentRoomId: 'apt-hall',
    attachedSide: 'south',
    passageStyle: 'door',
    passageWidthCm: 95,
    floorMaterial: 'plank_oak',
    floorTintHex: '#cdb38f',
    floorBrandLabel: 'Çamsan Platinum 2108 · Amasra Meşe',
    wallColorHex: '#f4f1ea',
    wallPattern: 'smooth',
    wallBrandLabel: 'Filli Boya FB-1088 · Lületaşı',
    baseboardColorHex: '#f4f2ec',
    hasWindow: true,
    windowWall: 'south',
  };

  const bathroom: ArchAdjacentRoom = {
    id: 'apt-bath',
    name: 'Banyo & WC',
    roomKind: 'bathroom',
    centerXM: 5.16, // 3.86 .. 6.46 (exact 0.18m wall gap from teenBed, overlaps hallway 3.86..5.40 = 1.54m!)
    centerZM: row3Z,
    widthM: 2.6,
    depthM: 3.6,
    parentRoomId: 'apt-hall',
    attachedSide: 'south',
    passageStyle: 'door',
    passageWidthCm: 85,
    floorMaterial: 'marble',
    floorTintHex: '#efede8',
    floorBrandLabel: 'VitrA Marmori VT-MRM1 · Calacatta',
    wallColorHex: '#f0eee9',
    wallPattern: 'marble',
    wallBrandLabel: 'VitrA Marble-X VT-MX1 · Statuario',
    baseboardColorHex: '#f4f2ec',
    hasWindow: false,
  };

  pushRoom(kitchen);
  pushRoom(hallway, false);
  pushRoom(masterBed);
  pushRoom(teenBed);
  pushRoom(bathroom);

  if (preset === '3+1') {
    // 3rd Room (Çalışma / 3. Oda) flush West of Salon, entering cleanly from Koridor / Hol so Salon's west fireplace wall stays unobstructed!
    const room3: ArchAdjacentRoom = {
      id: 'apt-room-3',
      name: 'Çalışma / 3. Oda',
      roomKind: 'office',
      centerXM: Number((-salonW * 0.5 - T - 1.7).toFixed(2)), // -4.58 (-6.28 .. -2.88)
      centerZM: 0,
      widthM: 3.4,
      depthM: salonD,
      parentRoomId: 'apt-hall',
      attachedSide: 'north',
      passageStyle: 'door',
      passageWidthCm: 95,
      floorMaterial: 'plank_oak',
      floorTintHex: '#cca97e',
      floorBrandLabel: 'Kastamonu Floorpan FS043 · İzmir Meşe',
      wallColorHex: '#c6ccb8',
      wallPattern: 'smooth',
      wallBrandLabel: 'Jotun 8281 · Pale Linden',
      baseboardColorHex: '#f4f2ec',
      hasWindow: true,
      windowWall: 'north',
    };
    pushRoom(room3);
  }

  return {
    ...cleanBase,
    projectName: preset === '3+1' ? '3+1 Tam Daire Planı (117 m²)' : '2+1 Daire Planı (94 m²)',
    adjacentRooms: rooms,
    objects: [...cleanBase.objects, ...extraObjects],
  };
}

/**
 * Finds which room ('main' or adjacentRoom.id) owns a world-space point (x, z).
 * Prevents accidental cross-room furniture deletion near shared doorways.
 */
export function findOwningRoomId(project: ArchRoomProject, x: number, z: number): string {
  const hw = project.widthM * 0.5;
  const hd = project.depthM * 0.5;
  if (x >= -hw && x <= hw && z >= -hd && z <= hd) return 'main';

  const adj = project.adjacentRooms || [];
  for (const r of adj) {
    const rhw = r.widthM * 0.5;
    const rhd = r.depthM * 0.5;
    if (x >= r.centerXM - rhw && x <= r.centerXM + rhw && z >= r.centerZM - rhd && z <= r.centerZM + rhd) {
      return r.id;
    }
  }

  // Fallback for items slightly outside wall thickness: assign to nearest room center
  let bestId = 'main';
  let bestDist = x * x + z * z;
  for (const r of adj) {
    const dx = x - r.centerXM;
    const dz = z - r.centerZM;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDist) {
      bestDist = d2;
      bestId = r.id;
    }
  }
  return bestId;
}

/**
 * Creates a completely clean, empty single room (zero extra rooms, zero furniture, zero columns/beams/wallZones)
 * so the user can wipe everything and design from scratch immediately.
 */
export function createBlankEmptyProject(opts?: {
  widthM?: number;
  depthM?: number;
  ceilingM?: number;
  roomName?: string;
}): ArchRoomProject {
  const base = createDefaultArchitectProject([]);
  const w = opts?.widthM ?? 5.0;
  const d = opts?.depthM ?? 4.4;
  const h = opts?.ceilingM ?? 2.85;
  const roomName = (opts?.roomName || '').trim() || 'Ana Salon';
  return {
    ...base,
    projectName: 'Yeni Boş Proje',
    mainRoomName: roomName,
    widthM: w,
    depthM: d,
    ceilingM: h,
    mezzanine: undefined,
    adjacentRooms: [],
    wallZones: [],
    columns: [],
    beams: [],
    curtainCoves: [],
    objects: [],
    walls: {
      north: { colorHex: '#f3f1eb', pattern: 'smooth', brandLabel: 'Filli Boya FB-1088 · Lületaşı' },
      south: { colorHex: '#f3f1eb', pattern: 'smooth', brandLabel: 'Filli Boya FB-1088 · Lületaşı' },
      west: { colorHex: '#f3f1eb', pattern: 'smooth', brandLabel: 'Filli Boya FB-1088 · Lületaşı' },
      east: { colorHex: '#f3f1eb', pattern: 'smooth', brandLabel: 'Filli Boya FB-1088 · Lületaşı' },
    },
    windows: [
      {
        id: `win-blank-${Date.now().toString(36)}`,
        wall: 'north',
        kind: 'double',
        offsetCm: Math.round((w * 100) / 2),
        widthCm: Math.min(220, Math.round(w * 46)),
        heightCm: 205,
        sillHeightCm: 45,
        frameColorHex: '#26282c',
        hasSill: true,
        curtainStyle: 'none',
        curtainColorHex: '#d9d1c3',
        curtainOpenRatio: 0.75,
      },
    ],
    doors: [
      {
        id: `door-blank-${Date.now().toString(36)}`,
        wall: 'south',
        kind: 'single',
        offsetCm: Math.min(Math.round(w * 25), Math.round(w * 100 - 110)),
        widthCm: 95,
        heightCm: 215,
        swing: 'inward',
        hinge: 'left',
        openAngleDeg: 35,
        colorHex: '#f4f2ec',
        handleColorHex: '#232325',
        panelStyle: 'modern',
        brandLabel: 'Kastamonu Doorpan DP202 · Beyaz',
      },
    ],
  };
}

/**
 * Removes all furniture from all rooms while preserving every room's walls, passages, windows, and materials.
 */
export function clearAllFurnitureInProject(project: ArchRoomProject): ArchRoomProject {
  return {
    ...project,
    objects: [],
  };
}

/**
 * Removes all furniture inside a single specified room ('main' or adjacentRoom.id).
 */
export function clearRoomFurniture(project: ArchRoomProject, roomId: string): ArchRoomProject {
  return {
    ...project,
    objects: project.objects.filter((o) => findOwningRoomId(project, o.x, o.z) !== roomId),
  };
}

/**
 * Deletes ANY single room ('main' OR any adjacentRoom.id) cleanly:
 * - Deleting an adjacent room removes it (plus any child rooms attached only to it) and their furniture.
 * - Deleting 'main' when it is the only room resets to a clean blank single room.
 * - Deleting 'main' when other rooms exist promotes the first connected adjacent room to become the new 'main',
 *   rebases all coordinates cleanly, and smoothly slides any sibling rooms to attach flush to the new 'main'
 *   so zero rooms or furniture are left floating!
 */
export function removeRoomFromProject(
  project: ArchRoomProject,
  roomId: string
): {
  project: ArchRoomProject;
  removedNames: string[];
  nextActiveRoomId: string;
  wasResetBlank: boolean;
} {
  const adj = project.adjacentRooms || [];

  // Case 1: Deleting an adjacent room
  if (roomId !== 'main') {
    const target = adj.find((r) => r.id === roomId);
    if (!target) {
      return { project, removedNames: [], nextActiveRoomId: 'main', wasResetBlank: false };
    }
    const toRemoveIds = new Set<string>([roomId]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of adj) {
        if (!toRemoveIds.has(r.id) && toRemoveIds.has(r.parentRoomId)) {
          toRemoveIds.add(r.id);
          grew = true;
        }
      }
    }
    const removedNames = adj.filter((r) => toRemoveIds.has(r.id)).map((r) => r.name);
    const remainingAdj = adj.filter((r) => !toRemoveIds.has(r.id));
    const remainingObjs = project.objects.filter((o) => !toRemoveIds.has(findOwningRoomId(project, o.x, o.z)));
    const nextActiveRoomId =
      target.parentRoomId !== 'main' && remainingAdj.some((r) => r.id === target.parentRoomId)
        ? target.parentRoomId
        : 'main';

    return {
      project: {
        ...project,
        adjacentRooms: remainingAdj,
        objects: remainingObjs,
      },
      removedNames,
      nextActiveRoomId,
      wasResetBlank: false,
    };
  }

  // Case 2: Deleting 'main' when it is the ONLY room -> reset to a blank room
  const oldMainName = getMainRoomName(project);
  if (adj.length === 0) {
    return {
      project: createBlankEmptyProject({ widthM: project.widthM, depthM: project.depthM, ceilingM: project.ceilingM }),
      removedNames: [oldMainName],
      nextActiveRoomId: 'main',
      wasResetBlank: true,
    };
  }

  // Case 3: Deleting 'main' when other rooms exist -> promote first connected room to 'main'
  const nextMain = adj.find((r) => r.parentRoomId === 'main') || adj[0];
  const ownerByObjId = new Map<string, string>();
  for (const o of project.objects) {
    ownerByObjId.set(o.id, findOwningRoomId(project, o.x, o.z));
  }

  const baseDx = -nextMain.centerXM;
  const baseDz = -nextMain.centerZM;
  const T = 0.18;

  // Map roomId -> translation (dx, dz) to apply to that room AND all objects inside it
  const shiftByRoomId = new Map<string, { dx: number; dz: number }>();
  shiftByRoomId.set(nextMain.id, { dx: baseDx, dz: baseDz });

  // Identify descendants of nextMain (keep exact relative offset from nextMain)
  const inNextMainSubtree = new Set<string>([nextMain.id]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const r of adj) {
      if (!inNextMainSubtree.has(r.id) && inNextMainSubtree.has(r.parentRoomId)) {
        inNextMainSubtree.add(r.id);
        shiftByRoomId.set(r.id, { dx: baseDx, dz: baseDz });
        expanded = true;
      }
    }
  }

  // Track which walls of the promoted new 'main' are already occupied by its own children
  const usedMainWalls = new Set<WallId>();
  for (const r of adj) {
    if (r.id !== nextMain.id && r.parentRoomId === nextMain.id) {
      usedMainWalls.add(r.attachedSide);
    }
  }

  // Any remaining rooms that were direct children of old 'main' get re-attached cleanly to free walls of new 'main'
  const updatedAdj: ArchAdjacentRoom[] = [];
  const otherMainChildren = adj.filter((r) => r.id !== nextMain.id && r.parentRoomId === 'main');
  const reattachedMap = new Map<string, ArchAdjacentRoom>();

  const pickFreeWall = (preferred: WallId): WallId => {
    const order: WallId[] = [preferred, oppositeWall(nextMain.attachedSide), 'west', 'east', 'south', 'north'];
    for (const w of order) {
      if (!usedMainWalls.has(w)) {
        usedMainWalls.add(w);
        return w;
      }
    }
    return preferred;
  };

  for (const sib of otherMainChildren) {
    const targetWall = pickFreeWall(sib.attachedSide);
    let newCx = 0;
    let newCz = 0;
    if (targetWall === 'east') {
      newCx = Number((nextMain.widthM * 0.5 + T + sib.widthM * 0.5).toFixed(2));
    } else if (targetWall === 'west') {
      newCx = Number(-(nextMain.widthM * 0.5 + T + sib.widthM * 0.5).toFixed(2));
    } else if (targetWall === 'south') {
      newCz = Number((nextMain.depthM * 0.5 + T + sib.depthM * 0.5).toFixed(2));
    } else {
      newCz = Number(-(nextMain.depthM * 0.5 + T + sib.depthM * 0.5).toFixed(2));
    }
    const dx = newCx - sib.centerXM;
    const dz = newCz - sib.centerZM;
    shiftByRoomId.set(sib.id, { dx, dz });
    reattachedMap.set(sib.id, {
      ...sib,
      parentRoomId: 'main',
      attachedSide: targetWall,
      centerXM: newCx,
      centerZM: newCz,
    });
    // Propagate exact same shift to any descendants of this sibling
    const sibSubtree = new Set<string>([sib.id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const r of adj) {
        if (!sibSubtree.has(r.id) && sibSubtree.has(r.parentRoomId)) {
          sibSubtree.add(r.id);
          shiftByRoomId.set(r.id, { dx, dz });
          grew = true;
        }
      }
    }
  }

  for (const r of adj) {
    if (r.id === nextMain.id) continue;
    const reattached = reattachedMap.get(r.id);
    if (reattached) {
      updatedAdj.push(reattached);
      continue;
    }
    const sh = shiftByRoomId.get(r.id) || { dx: baseDx, dz: baseDz };
    updatedAdj.push({
      ...r,
      parentRoomId: r.parentRoomId === nextMain.id ? 'main' : r.parentRoomId,
      centerXM: Number((r.centerXM + sh.dx).toFixed(2)),
      centerZM: Number((r.centerZM + sh.dz).toFixed(2)),
    });
  }

  // Shift all surviving objects with their owning room
  const nextObjects = project.objects
    .filter((o) => ownerByObjId.get(o.id) !== 'main')
    .map((o) => {
      const ownerId = ownerByObjId.get(o.id) || nextMain.id;
      const sh = shiftByRoomId.get(ownerId) || { dx: baseDx, dz: baseDz };
      return {
        ...o,
        x: Number((o.x + sh.dx).toFixed(3)),
        z: Number((o.z + sh.dz).toFixed(3)),
      };
    });

  // Build sensible exterior window / door on unused exterior walls of the promoted 'main' room
  const wallStyle = {
    colorHex: nextMain.wallColorHex,
    pattern: nextMain.wallPattern,
    brandLabel: nextMain.wallBrandLabel,
  };
  const winWallCandidates: WallId[] = [
    ...(nextMain.windowWall ? [nextMain.windowWall] : []),
    'north',
    'east',
    'west',
    'south',
  ];
  const winWall = winWallCandidates.find((w) => !usedMainWalls.has(w)) || null;
  const winSpanCm = winWall === 'west' || winWall === 'east' ? nextMain.depthM * 100 : nextMain.widthM * 100;
  const nextWindows =
    nextMain.hasWindow !== false && winWall
      ? [
          {
            id: `win-prom-${Date.now().toString(36)}`,
            wall: winWall,
            kind: 'double' as const,
            offsetCm: Math.round(winSpanCm * 0.5),
            widthCm: Math.min(200, Math.round(winSpanCm * 0.48)),
            heightCm: 185,
            sillHeightCm: 55,
            frameColorHex: '#26282c',
            hasSill: true,
            curtainStyle: 'none' as const,
            curtainColorHex: '#d9d1c3',
            curtainOpenRatio: 0.72,
          },
        ]
      : [];

  return {
    project: {
      ...project,
      mainRoomName: nextMain.name,
      widthM: nextMain.widthM,
      depthM: nextMain.depthM,
      floorMaterial: nextMain.floorMaterial,
      floorTintHex: nextMain.floorTintHex,
      floorBrandLabel: nextMain.floorBrandLabel,
      baseboardColorHex: nextMain.baseboardColorHex,
      walls: {
        north: { ...wallStyle },
        south: { ...wallStyle },
        west: { ...wallStyle },
        east: { ...wallStyle },
      },
      wallZones: [],
      columns: [],
      beams: [],
      curtainCoves: [],
      mezzanine: undefined,
      windows: nextWindows,
      doors: [],
      adjacentRooms: updatedAdj,
      objects: nextObjects,
    },
    removedNames: [oldMainName],
    nextActiveRoomId: 'main',
    wasResetBlank: false,
  };
}
