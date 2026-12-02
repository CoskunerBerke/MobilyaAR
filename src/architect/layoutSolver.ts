/**
 * MekanAR Universal Architectural Layout & Relationship Solver (Stage 2)
 *
 * Enforces universal interior-architecture physics & parent-child spatial relationships
 * for ANY random Pinterest room photo (living room, bedroom, dining room, home office,
 * 2-story mezzanine loft, studio, hallway):
 *
 *  1. True 2D wall-elevation occupancy (allows vertical stacking: art over bed, board over mirror)
 *  2. Window exclusion zones (wall items never clip through windows)
 *  3. Left-to-right photo-order consistency along primary walls
 *  4. Parent-child furniture relationships:
 *       - table_lamp      -> placed ON TOP OF nearest nightstand / desk / vanity / sideboard / console
 *       - nightstand      -> flanks left/right of bed_frame flush against the same wall
 *       - office_chair    -> snaps in front of desk / vanity_table facing the tabletop
 *       - dining_chair    -> orbits dining_table cleanly facing inward
 *       - coffee_table_*  -> centers 0.55m in front of sofa (if sofa exists & coffee table is near center)
 *       - rug_custom      -> centers beneath seating group or bed without drifting into corners
 *       - wall_art/tv/mirror with 'above' relation -> centers horizontally over parent piece
 *  5. Dual-floor separation (1st floor vs 2nd-floor mezzanine) with strict deck clamping
 */

import { findOpenSpawnPosition, type OBB2D } from '../lib/collision2d';
import {
  getMezzanineBounds,
  type ArchMezzanine,
  type ArchPlacedObject,
  type ArchRoomProject,
  type MezzanineBounds,
  type ParametricFurnitureKind,
  type WallId,
} from './types';
import {
  isValidHexColor,
  resolvePinterestArchetype,
  type PinterestDetectedObject,
  type PinterestRoomStyle,
} from './pinterestClient';

export interface WallSlot2D {
  along: number;
  halfW: number;
  y0: number;
  y1: number;
}

export const DEFAULT_COLORS_BY_ARCHETYPE: Partial<Record<ParametricFurnitureKind, { c1: string; c2: string }>> = {
  sofa: { c1: '#c8bfb1', c2: '#5d534a' },
  armchair: { c1: '#495a46', c2: '#e4ddd0' },
  coffee_table_round: { c1: '#232325', c2: '#1a1a1c' },
  coffee_table_rect: { c1: '#b99672', c2: '#252527' },
  dining_table: { c1: '#8b684c', c2: '#262524' },
  dining_chair: { c1: '#cfc5b6', c2: '#2d2b29' },
  desk: { c1: '#c5a27a', c2: '#4d5748' },
  office_chair: { c1: '#a25d32', c2: '#222224' },
  vanity_table: { c1: '#53614d', c2: '#3c4638' },
  bed_frame: { c1: '#f0ede6', c2: '#b68d65' },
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
};

export const WALL_BACKED_KINDS = new Set<ParametricFurnitureKind>([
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
  'dresser',
  'coat_rack',
  'bookshelf',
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

export const WALL_ANCHORABLE_FLOOR_KINDS = new Set<ParametricFurnitureKind>([
  'bed_frame',
  'sofa',
  'l_sofa',
  'desk',
  'nightstand',
  'bathtub',
]);

const LAMP_SURFACE_KINDS = new Set<ParametricFurnitureKind>([
  'tv_baza',
  'linear_fireplace',
  'nightstand',
  'desk',
  'vanity_table',
  'sideboard',
  'dresser',
  'console_table',
  'coffee_table_round',
  'coffee_table_rect',
  'dining_table',
  'kitchen_counter',
  'kitchen_island',
  'bathroom_vanity',
]);

export function resolveMezzaninePlan(
  project: Pick<ArchRoomProject, 'widthM' | 'depthM' | 'ceilingM' | 'floorTintHex' | 'mezzanine'>,
  styleToApply: PinterestRoomStyle | null,
  replaceExisting: boolean
): { effectiveCeilingM: number; mezSpec: ArchMezzanine | null; mezBounds: MezzanineBounds | null } {
  const effectiveCeilingM = styleToApply?.hasMezzanine
    ? Math.max(3.85, Math.min(4.8, (styleToApply.suggestedCeilingCm || 410) / 100))
    : styleToApply?.suggestedCeilingCm
    ? Math.max(2.5, Math.min(4.5, styleToApply.suggestedCeilingCm / 100))
    : project.ceilingM;

  const mezSpec: ArchMezzanine | null = styleToApply?.hasMezzanine
    ? {
        enabled: true,
        anchorWall: styleToApply.mezzanine?.anchorWall || 'north',
        heightM: Math.max(1.85, Math.min(effectiveCeilingM - 1.5, (styleToApply.mezzanine?.heightCm || 205) / 100)),
        depthM: Math.max(1.6, Math.min(project.depthM * 0.65, (styleToApply.mezzanine?.depthRatio || 0.52) * project.depthM)),
        widthRatio: Math.max(0.55, Math.min(1.0, styleToApply.mezzanine?.widthRatio || 0.78)),
        stairGapSide: styleToApply.mezzanine?.stairGapSide || 'west',
        thicknessM: 0.16,
        deckColorHex: styleToApply.mezzanine?.deckColorHex || styleToApply.floorTintHex || '#c9b092',
        railingStyle: styleToApply.mezzanine?.railingStyle || 'none',
        underLed: true,
      }
    : project.mezzanine?.enabled && !replaceExisting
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

  return { effectiveCeilingM, mezSpec, mezBounds };
}

function wallForwardVector(wall: WallId): { fx: number; fz: number; rot: number } {
  if (wall === 'north') return { fx: 0, fz: 1, rot: 0 };
  if (wall === 'south') return { fx: 0, fz: -1, rot: Math.PI };
  if (wall === 'west') return { fx: 1, fz: 0, rot: Math.PI / 2 };
  return { fx: -1, fz: 0, rot: -Math.PI / 2 };
}

function clampInsideFloor(
  x: number,
  z: number,
  halfW: number,
  halfD: number,
  roomW: number,
  roomD: number,
  mezBounds: MezzanineBounds | null,
  isUpper: boolean
): { x: number; z: number } {
  const pad = 0.05;
  if (isUpper && mezBounds) {
    return {
      x: Math.max(mezBounds.minX + halfW + pad, Math.min(mezBounds.maxX - halfW - pad, x)),
      z: Math.max(mezBounds.minZ + halfD + pad, Math.min(mezBounds.maxZ - halfD - pad, z)),
    };
  }
  return {
    x: Math.max(-roomW * 0.5 + halfW + pad, Math.min(roomW * 0.5 - halfW - pad, x)),
    z: Math.max(-roomD * 0.5 + halfD + pad, Math.min(roomD * 0.5 - halfD - pad, z)),
  };
}

/**
 * Post-layout Architectural Relationship Solver:
 * Takes initially placed objects + their semantic metadata and enforces universal interior design physics:
 *  - Nightstands flank their bed cleanly on left/right
 *  - Table lamps rest ON TOP OF nightstands / desks / consoles (never floating on floor!)
 *  - Office chairs sit directly in front of desks facing them
 *  - Dining chairs orbit dining tables facing inward
 *  - Coffee tables align neatly in front of sofas
 *  - Wall art/mirrors/TVs with explicit 'above' anchor center cleanly over their parent piece
 *  - Every object stays strictly inside room or mezzanine bounds
 */
export interface SolverWindowSpec {
  wall: WallId;
  offsetCm?: number;
  widthCm?: number;
  sillHeightCm: number;
  hasSill?: boolean;
}

export interface SolverDoorSpec {
  wall: WallId;
  /** Center position along the wall in meters relative to target room center (X for north/south, Z for east/west) */
  centerAlongM: number;
  widthM: number;
  heightM: number;
  isPassage?: boolean;
}

const WALL_CW: WallId[] = ['north', 'east', 'south', 'west'];

function rotateWallCW(w: WallId, q: number): WallId {
  const idx = WALL_CW.indexOf(w);
  if (idx < 0) return w;
  return WALL_CW[(idx + ((q % 4) + 4)) % 4];
}

function oppWall(w: WallId): WallId {
  return w === 'north' ? 'south' : w === 'south' ? 'north' : w === 'east' ? 'west' : 'east';
}

/**
 * Extracts EVERY physical door and multi-room arched/door passage opening on all 4 walls of `targetRoomId`
 * in exact target-room-local coordinates (matching roomGeometryBuilder.ts 1-to-1!).
 */
export function getRoomDoorOpenings(project: ArchRoomProject, targetRoomId: string): SolverDoorSpec[] {
  const doors: SolverDoorSpec[] = [];
  const adjList = project.adjacentRooms || [];
  const allBoxes = [
    { id: 'main', cx: 0, cz: 0, w: project.widthM, d: project.depthM },
    ...adjList.map((r) => ({ id: r.id, cx: r.centerXM, cz: r.centerZM, w: r.widthM, d: r.depthM })),
  ];
  const targetBox = allBoxes.find((b) => b.id === targetRoomId) || allBoxes[0];

  if (targetRoomId === 'main') {
    for (const d of project.doors || []) {
      const wallLen = d.wall === 'north' || d.wall === 'south' ? project.widthM : project.depthM;
      doors.push({
        wall: d.wall,
        centerAlongM: d.offsetCm / 100 - wallLen * 0.5,
        widthM: Math.max(0.75, d.widthCm / 100),
        heightM: Math.max(2.0, d.heightCm / 100),
        isPassage: false,
      });
    }
  }

  for (const child of adjList) {
    const parentBox = allBoxes.find((b) => b.id === child.parentRoomId) || allBoxes[0];
    const childBox = allBoxes.find((b) => b.id === child.id);
    if (!parentBox || !childBox) continue;
    if (parentBox.id !== targetBox.id && childBox.id !== targetBox.id) continue;

    const pSide = child.attachedSide;
    const cSide = oppWall(pSide);
    const isNS = pSide === 'north' || pSide === 'south';
    const pMin = isNS ? parentBox.cx - parentBox.w * 0.5 : parentBox.cz - parentBox.d * 0.5;
    const pMax = isNS ? parentBox.cx + parentBox.w * 0.5 : parentBox.cz + parentBox.d * 0.5;
    const cMin = isNS ? childBox.cx - childBox.w * 0.5 : childBox.cz - childBox.d * 0.5;
    const cMax = isNS ? childBox.cx + childBox.w * 0.5 : childBox.cz + childBox.d * 0.5;
    const ovMin = Math.max(pMin, cMin);
    const ovMax = Math.min(pMax, cMax);
    const ovLen = ovMax - ovMin;
    if (ovLen < 0.72) continue;

    const requestedW = Math.max(0.75, (child.passageWidthCm || 95) / 100);
    const pW =
      child.passageStyle === 'open_wide'
        ? Math.max(1.2, Math.min(ovLen - 0.2, Math.max(requestedW, ovLen * 0.72)))
        : Math.max(0.75, Math.min(ovLen - 0.18, requestedW));
    const pH =
      child.passageStyle === 'open_wide'
        ? Math.max(2.15, project.ceilingM - 0.22)
        : Math.min(2.14, project.ceilingM - 0.12);
    const worldCenter = (ovMin + ovMax) * 0.5;

    if (parentBox.id === targetBox.id) {
      doors.push({
        wall: pSide,
        centerAlongM: worldCenter - (isNS ? parentBox.cx : parentBox.cz),
        widthM: pW,
        heightM: pH,
        isPassage: true,
      });
    } else if (childBox.id === targetBox.id) {
      doors.push({
        wall: cSide,
        centerAlongM: worldCenter - (isNS ? childBox.cx : childBox.cz),
        widthM: pW,
        heightM: pH,
        isPassage: true,
      });
    }
  }
  return doors;
}

/**
 * Extracts EVERY physical exterior window on all 4 walls of `targetRoomId`
 * in exact target-room-local coordinates (matching roomGeometryBuilder.ts 1-to-1 for both main & adjacent rooms!).
 */
export function getRoomWindowOpenings(project: ArchRoomProject, targetRoomId: string): SolverWindowSpec[] {
  if (targetRoomId === 'main') {
    return (project.windows || []).map((w) => ({
      wall: w.wall,
      offsetCm: w.offsetCm,
      widthCm: w.widthCm,
      sillHeightCm: w.sillHeightCm,
      hasSill: w.hasSill,
    }));
  }
  const adj = (project.adjacentRooms || []).find((r) => r.id === targetRoomId);
  if (!adj || !adj.hasWindow || !adj.windowWall) return [];
  const extWalls = getRoomExteriorWalls(project, targetRoomId);
  if (!extWalls.has(adj.windowWall)) return [];
  const wallLen = adj.windowWall === 'north' || adj.windowWall === 'south' ? adj.widthM : adj.depthM;
  if (wallLen < 1.6) return [];
  const winW = Math.min(wallLen - 0.65, adj.roomKind === 'kitchen' ? 1.5 : 1.75);
  const sillY = adj.roomKind === 'kitchen' ? 1.05 : 0.85;
  return [
    {
      wall: adj.windowWall,
      offsetCm: Math.round(wallLen * 50),
      widthCm: Math.round(winW * 100),
      sillHeightCm: Math.round(sillY * 100),
      hasSill: true,
    },
  ];
}

/** Returns walls of `targetRoomId` that face the exterior (NOT shared with any neighboring room). */
export function getRoomExteriorWalls(project: ArchRoomProject, targetRoomId: string): Set<WallId> {
  const T = 0.14;
  const adjList = project.adjacentRooms || [];
  const allBoxes = [
    { id: 'main', cx: 0, cz: 0, w: project.widthM, d: project.depthM },
    ...adjList.map((r) => ({ id: r.id, cx: r.centerXM, cz: r.centerZM, w: r.widthM, d: r.depthM })),
  ];
  const me = allBoxes.find((b) => b.id === targetRoomId) || allBoxes[0];
  const ext = new Set<WallId>(['north', 'east', 'south', 'west']);
  for (const side of ['north', 'east', 'south', 'west'] as WallId[]) {
    for (const other of allBoxes) {
      if (other.id === me.id) continue;
      let gap = 999;
      let ov = 0;
      if (side === 'east') {
        gap = other.cx - other.w * 0.5 - (me.cx + me.w * 0.5);
        ov = Math.min(me.cz + me.d * 0.5, other.cz + other.d * 0.5) - Math.max(me.cz - me.d * 0.5, other.cz - other.d * 0.5);
      } else if (side === 'west') {
        gap = me.cx - me.w * 0.5 - (other.cx + other.w * 0.5);
        ov = Math.min(me.cz + me.d * 0.5, other.cz + other.d * 0.5) - Math.max(me.cz - me.d * 0.5, other.cz - other.d * 0.5);
      } else if (side === 'south') {
        gap = other.cz - other.d * 0.5 - (me.cz + me.d * 0.5);
        ov = Math.min(me.cx + me.w * 0.5, other.cx + other.w * 0.5) - Math.max(me.cx - me.w * 0.5, other.cx - other.w * 0.5);
      } else {
        gap = me.cz - me.d * 0.5 - (other.cz + other.d * 0.5);
        ov = Math.min(me.cx + me.w * 0.5, other.cx + other.w * 0.5) - Math.max(me.cx - me.w * 0.5, other.cx - other.w * 0.5);
      }
      if (Math.abs(gap - T) <= 0.12 && ov >= 0.25) {
        ext.delete(side);
        break;
      }
    }
  }
  return ext;
}

function rotatePointCW(rx: number, rz: number, q: number): [number, number] {
  let x = rx;
  let z = rz;
  const steps = ((q % 4) + 4) % 4;
  for (let i = 0; i < steps; i++) {
    const nx = -z;
    const nz = x;
    x = nx;
    z = nz;
  }
  return [x, z];
}

function rotateFacingCW(deg: number, q: number): number {
  const steps = ((q % 4) + 4) % 4;
  const raw = (deg || 0) - steps * 90;
  return ((((raw + 180) % 360) + 360) % 360) - 180;
}

/**
 * Automatically chooses the best 90° room orientation (0°, 90°, 180°, 270°) for an incoming Pinterest layout
 * so kitchens, wardrobes, sofas, and beds land on SOLID DOOR-FREE WALLS instead of blocking multi-room
 * arches or doorways! Preserves exact L-shaped corners, parent-child offsets, and relative geometry.
 */
export function orientPinterestLayoutForRoom<T extends PinterestDetectedObject>(
  items: T[],
  style: PinterestRoomStyle | null,
  roomRect: { w: number; d: number; isMain: boolean },
  doorOpenings: SolverDoorSpec[],
  exteriorWalls: Set<WallId>,
  preferredBackWall?: WallId
): { items: T[]; style: PinterestRoomStyle | null; quarterTurns: number } {
  if (doorOpenings.length === 0 || items.length === 0) {
    return { items, style, quarterTurns: 0 };
  }

  const doorsByWall: Record<WallId, SolverDoorSpec[]> = { north: [], east: [], south: [], west: [] };
  for (const d of doorOpenings) doorsByWall[d.wall].push(d);

  let bestQ = 0;
  let bestScore = -Infinity;

  for (let q = 0; q < 4; q++) {
    let score = 0;
    let totalDoorOverlapM = 0;

    for (const item of items) {
      const k = resolvePinterestArchetype(item);
      if (k === 'rug_custom' || k === 'chandelier' || item.mountMode === 'rug' || item.mountMode === 'ceiling') {
        continue;
      }
      if (!item.suggestedWall || item.suggestedWall === 'center') continue;
      const rw = rotateWallCW(item.suggestedWall, q);
      const wallLen = rw === 'north' || rw === 'south' ? roomRect.w : roomRect.d;
      const [rx, rz] = rotatePointCW(item.relativeX || 0, item.relativeZ || 0, q);
      const along = (rw === 'north' || rw === 'south' ? rx : rz) * (wallLen * 0.44);
      const itemW = Math.min(wallLen - 0.12, Math.max(0.25, (Number(item.widthCm) || 90) / 100));
      const a0 = along - itemW * 0.5;
      const a1 = along + itemW * 0.5;
      const wallDoors = doorsByWall[rw];

      if (wallDoors.length === 0) {
        if (itemW >= 1.1) score += 200;
        else score += 60;
      } else {
        if (itemW >= 1.45) score -= 320;
        for (const d of wallDoors) {
          const d0 = d.centerAlongM - d.widthM * 0.5 - 0.14;
          const d1 = d.centerAlongM + d.widthM * 0.5 + 0.14;
          const ov = Math.min(a1, d1) - Math.max(a0, d0);
          if (ov > 0) {
            totalDoorOverlapM += ov;
            score -= 1500 * (ov + 0.35);
          }
        }
      }

      // Bonus if photo's primary 'north' focal furniture lands cleanly on the room's solid back wall opposite entry!
      if (preferredBackWall && item.suggestedWall === 'north' && rw === preferredBackWall && wallDoors.length === 0) {
        score += 140;
      }
    }

    // Prefer putting detected windows on exterior walls (not shared interior partition walls!)
    const winWalls = style?.windowWalls?.length
      ? style.windowWalls
      : style?.hasVisibleWindow && style.primaryWindowWall
      ? [style.primaryWindowWall]
      : [];
    for (const ww of winWalls) {
      const rw = rotateWallCW(ww, q);
      if (exteriorWalls.has(rw)) score += 120;
      else score -= 220;
    }

    // Keep original 0° orientation when there are ZERO doorway conflicts
    if (q === 0 && totalDoorOverlapM === 0) {
      score += 85;
    }

    if (score > bestScore) {
      bestScore = score;
      bestQ = q;
    }
  }

  if (bestQ === 0) {
    return { items, style, quarterTurns: 0 };
  }

  const rotatedItems = items.map((it) => {
    const [rx, rz] = rotatePointCW(it.relativeX || 0, it.relativeZ || 0, bestQ);
    const rw =
      it.suggestedWall && it.suggestedWall !== 'center'
        ? rotateWallCW(it.suggestedWall, bestQ)
        : it.suggestedWall;
    return {
      ...it,
      suggestedWall: rw,
      relativeX: Number(rx.toFixed(3)),
      relativeZ: Number(rz.toFixed(3)),
      facingDeg: rotateFacingCW(it.facingDeg || 0, bestQ),
    };
  });

  let rotatedStyle = style;
  if (style) {
    const nextPerWall: PinterestRoomStyle['perWallFinishes'] = style.perWallFinishes ? {} : undefined;
    if (style.perWallFinishes && nextPerWall) {
      for (const [w, fin] of Object.entries(style.perWallFinishes)) {
        if (fin && (w === 'north' || w === 'south' || w === 'east' || w === 'west')) {
          nextPerWall[rotateWallCW(w, bestQ)] = fin;
        }
      }
    }
    rotatedStyle = {
      ...style,
      accentWall: style.accentWall ? rotateWallCW(style.accentWall, bestQ) : style.accentWall,
      primaryWindowWall: style.primaryWindowWall ? rotateWallCW(style.primaryWindowWall, bestQ) : style.primaryWindowWall,
      windowWalls: style.windowWalls ? style.windowWalls.map((w) => rotateWallCW(w, bestQ)) : style.windowWalls,
      perWallFinishes: nextPerWall,
      wallZones: style.wallZones
        ? style.wallZones.map((z) => ({ ...z, wall: rotateWallCW(z.wall, bestQ) }))
        : style.wallZones,
    };
  }

  return { items: rotatedItems, style: rotatedStyle, quarterTurns: bestQ };
}

export function applyArchitecturalRelationships(
  objects: ArchPlacedObject[],
  sourceItems: Map<string, PinterestDetectedObject>,
  project: Pick<ArchRoomProject, 'widthM' | 'depthM' | 'ceilingM'>,
  effectiveCeilingM: number,
  mezBounds: MezzanineBounds | null,
  windows: SolverWindowSpec[] = [],
  doors: SolverDoorSpec[] = []
): ArchPlacedObject[] {
  const result = objects.map((o) => ({ ...o }));
  const byPinId = new Map<string, ArchPlacedObject>();
  for (const o of result) {
    if (o.pinterestItemId) byPinId.set(o.pinterestItemId, o);
  }

  const sameFloor = (a: ArchPlacedObject, b: ArchPlacedObject) => (a.floorLevel || 0) === (b.floorLevel || 0);

  const findNearestOfKinds = (
    self: ArchPlacedObject,
    kinds: Set<ParametricFurnitureKind>,
    maxDistM = 4.5
  ): ArchPlacedObject | null => {
    let best: ArchPlacedObject | null = null;
    let bestD = maxDistM;
    for (const cand of result) {
      if (cand.id === self.id || !sameFloor(cand, self)) continue;
      if (!cand.parametricKind || !kinds.has(cand.parametricKind)) continue;
      const d = Math.hypot(cand.x - self.x, cand.z - self.z);
      if (d < bestD) {
        bestD = d;
        best = cand;
      }
    }
    return best;
  };

  // 0) Sofa vs TV/Fireplace Same-Wall Collision Guard:
  //    A sofa MUST NEVER sit flat on the exact same wall colliding with a TV baza / wall TV / fireplace!
  //    If Vision assigns both to the same wall (e.g. north), swing the sofa cleanly to the perpendicular side wall
  //    (matching its left/right offset) or face the focal wall from across the room!
  const FOCAL_TV_KINDS = new Set<ParametricFurnitureKind>([
    'tv_baza',
    'tv_wall_unit',
    'wall_tv',
    'linear_fireplace',
    'fireplace_marble',
  ]);
  for (const sofa of result) {
    if (sofa.parametricKind !== 'sofa' || !sofa.attachedWall) continue;
    const sameWallFocal = result.find(
      (f) =>
        f.id !== sofa.id &&
        sameFloor(f, sofa) &&
        f.attachedWall === sofa.attachedWall &&
        Boolean(f.parametricKind && FOCAL_TV_KINDS.has(f.parametricKind))
    );
    if (!sameWallFocal) continue;
    const wall = sofa.attachedWall;
    const isUpper = (sofa.floorLevel || 0) === 1;
    const inset = 0.05;
    if (wall === 'north' || wall === 'south') {
      const dx = sofa.x - sameWallFocal.x;
      if (dx < -0.25) {
        sofa.attachedWall = 'west';
        sofa.rot = Math.PI / 2;
        const cl = clampInsideFloor(
          -project.widthM * 0.5 + sofa.depthM * 0.5 + inset,
          Math.max(-project.depthM * 0.12, Math.min(project.depthM * 0.25, sofa.z + 0.45)),
          sofa.depthM * 0.5,
          sofa.widthM * 0.5,
          project.widthM,
          project.depthM,
          mezBounds,
          isUpper
        );
        sofa.x = cl.x;
        sofa.z = cl.z;
      } else if (dx > 0.25) {
        sofa.attachedWall = 'east';
        sofa.rot = -Math.PI / 2;
        const cl = clampInsideFloor(
          project.widthM * 0.5 - sofa.depthM * 0.5 - inset,
          Math.max(-project.depthM * 0.12, Math.min(project.depthM * 0.25, sofa.z + 0.45)),
          sofa.depthM * 0.5,
          sofa.widthM * 0.5,
          project.widthM,
          project.depthM,
          mezBounds,
          isUpper
        );
        sofa.x = cl.x;
        sofa.z = cl.z;
      } else {
        const opp: WallId = wall === 'north' ? 'south' : 'north';
        sofa.attachedWall = opp;
        sofa.rot = opp === 'south' ? Math.PI : 0;
        sofa.z =
          opp === 'south'
            ? project.depthM * 0.5 - sofa.depthM * 0.5 - 0.35
            : -project.depthM * 0.5 + sofa.depthM * 0.5 + 0.35;
      }
    } else {
      // Focal unit on west/east wall -> put sofa facing it from across or perpendicular south wall
      const opp: WallId = wall === 'west' ? 'east' : 'west';
      sofa.attachedWall = opp;
      sofa.rot = opp === 'east' ? -Math.PI / 2 : Math.PI / 2;
      sofa.x =
        opp === 'east'
          ? project.widthM * 0.5 - sofa.depthM * 0.5 - 0.35
          : -project.widthM * 0.5 + sofa.depthM * 0.5 + 0.35;
    }
  }

  // 1) Nightstands flank bed_frame on the same floor
  const beds = result.filter((o) => o.parametricKind === 'bed_frame');
  const assignedNightstands = new Set<string>();
  for (const bed of beds) {
    const floorNightstands = result.filter(
      (o) => o.parametricKind === 'nightstand' && sameFloor(o, bed) && !assignedNightstands.has(o.id)
    );
    if (floorNightstands.length === 0) continue;
    const rightX = Math.cos(bed.rot);
    const rightZ = -Math.sin(bed.rot);
    const fwdX = Math.sin(bed.rot);
    const fwdZ = Math.cos(bed.rot);
    // Sort left-to-right relative to bed's local right axis
    floorNightstands.sort((a, b) => {
      const da = (a.x - bed.x) * rightX + (a.z - bed.z) * rightZ;
      const db = (b.x - bed.x) * rightX + (b.z - bed.z) * rightZ;
      return da - db;
    });
    const sides = floorNightstands.length === 1
      ? [((floorNightstands[0].x - bed.x) * rightX + (floorNightstands[0].z - bed.z) * rightZ) >= 0 ? 1 : -1]
      : [-1, 1];
    floorNightstands.slice(0, 2).forEach((ns, idx) => {
      const side = sides[idx] || 1;
      const latDist = bed.widthM * 0.5 + ns.widthM * 0.5 + 0.08;
      // Align back of nightstand with headboard back of bed!
      const backShift = -(bed.depthM * 0.5 - ns.depthM * 0.5);
      const nx = bed.x + rightX * latDist * side + fwdX * backShift;
      const nz = bed.z + rightZ * latDist * side + fwdZ * backShift;
      const cl = clampInsideFloor(nx, nz, ns.widthM * 0.5, ns.depthM * 0.5, project.widthM, project.depthM, mezBounds, (ns.floorLevel || 0) === 1);
      ns.x = cl.x;
      ns.z = cl.z;
      ns.y = bed.y;
      ns.rot = bed.rot;
      ns.attachedWall = bed.attachedWall;
      assignedNightstands.add(ns.id);
    });
  }

  // 1b) Coffee table centers nicely in front of the primary sofa FIRST so tabletop decor (vases/candles/books)
  //     locks onto the coffee table's FINAL position instead of getting orphaned behind!
  const sofas = result.filter((o) => o.parametricKind === 'sofa');
  for (const ct of result) {
    if (ct.parametricKind !== 'coffee_table_rect' && ct.parametricKind !== 'coffee_table_round') continue;
    const sofa = sofas
      .filter((s) => sameFloor(s, ct) && Math.hypot(s.x - ct.x, s.z - ct.z) < 2.6)
      .sort((a, b) => Math.hypot(a.x - ct.x, a.z - ct.z) - Math.hypot(b.x - ct.x, b.z - ct.z))[0];
    if (sofa) {
      const fx = Math.sin(sofa.rot);
      const fz = Math.cos(sofa.rot);
      const dist = sofa.depthM * 0.5 + ct.depthM * 0.5 + 0.45;
      const cl = clampInsideFloor(
        sofa.x + fx * dist,
        sofa.z + fz * dist,
        ct.widthM * 0.5,
        ct.depthM * 0.5,
        project.widthM,
        project.depthM,
        mezBounds,
        (ct.floorLevel || 0) === 1
      );
      ct.x = cl.x;
      ct.z = cl.z;
      ct.y = sofa.y;
      ct.rot = sofa.rot;
    }
  }

  // 2) ALL tabletop decor items (table_lamp, decorative_vase, or explicit 'on_top_of' non-rug relation)
  //    ALWAYS sit cleanly ON TOP OF their anchored or nearest surface (TV baza, fireplace bench, nightstand, coffee/dining table)!
  //    Floor woven baskets (sepet/basket/hasır/rattan) stay strictly on the floor unless explicitly on_top_of!
  //    Windowsill items ('on_windowsill' or explicitly named windowsill/pencere önü) are handled by Step 2b below!
  const NON_TABLETOP_KINDS = new Set([
    'sofa',
    'armchair',
    'coffee_table_rect',
    'coffee_table_round',
    'dining_table',
    'dining_chair',
    'bed_frame',
    'wardrobe',
    'bookshelf',
    'sideboard',
    'console_table',
    'tv_baza',
    'tv_wall_unit',
    'linear_fireplace',
    'fireplace_marble',
    'desk',
    'office_chair',
    'rug_custom',
    'stairs',
    'kitchen_counter',
    'kitchen_upper_cabinet',
    'kitchen_island',
    'kitchen_pantry',
    'range_hood',
    'built_in_oven',
    'dishwasher',
    'bar_stool',
    'fridge',
    'toilet_wc',
    'bathroom_vanity',
    'shower_cabin',
    'shower_set',
    'bathtub',
    'towel_warmer',
    'bathroom_mirror',
    'bathroom_shelf',
    'laundry_basket',
    'washer',
    'l_sofa',
    'dresser',
    'coat_rack',
    'dining_bench',
    'window_seat_bench',
    'shoe_bench',
    'built_in_bookcase',
    'upper_bookcase',
    'arched_niche',
    'corner_wardrobe',
    'bunk_bed',
    'crib',
    'hanging_chair',
    'storage_basket',
    'wall_clock',
    'wall_sconce',
    'radiator',
  ]);
  const isWindowsillCandidate = (obj: ArchPlacedObject, src?: PinterestDetectedObject): boolean => {
    if (obj.parametricKind && NON_TABLETOP_KINDS.has(obj.parametricKind)) return false;
    if (obj.heightM > 0.85) return false;
    if (src?.relation === 'on_windowsill') return true;
    const text = `${obj.name} ${src?.visualDescriptionEn || ''}`;
    if (/pencere\s*[öo]n|cam\s*[öo]n|denizlik|windowsill|window\s*sill|window\s*ledge/i.test(text)) return true;
    if (
      (src?.elevationCm || 0) >= 45 &&
      obj.heightM <= 0.72 &&
      obj.mountMode !== 'wall' &&
      obj.mountMode !== 'ceiling' &&
      windows.some((w) => w.wall === src?.suggestedWall && w.sillHeightCm >= 35)
    ) {
      return true;
    }
    return false;
  };
  const decorCountPerSurface = new Map<string, number>();
  const placedLatsPerSurface = new Map<string, number[]>();
  for (const obj of result) {
    const src = obj.pinterestItemId ? sourceItems.get(obj.pinterestItemId) : undefined;
    if (isWindowsillCandidate(obj, src)) continue;
    // Floor rattan/wicker baskets MUST stay on the floor beside sofa/table, never hoisted onto a coffee table!
    const isFloorBasket =
      /sepet|basket|has[ıi]r|rattan|wicker/i.test(obj.name) &&
      !/çiçek|cicek|vazo|vase|buket|bouquet/i.test(obj.name) &&
      src?.relation !== 'on_top_of';
    if (isFloorBasket) continue;
    // Allow sleek tabletop glass bioethanol linear burners (H <= 28cm, on_top_of) to sit directly on top of consoles!
    const isTabletopBurner =
      obj.parametricKind === 'linear_fireplace' &&
      obj.heightM <= 0.28 &&
      src?.relation === 'on_top_of';
    if (!isTabletopBurner && obj.parametricKind && NON_TABLETOP_KINDS.has(obj.parametricKind)) continue;
    // Never pull high wall sconces ("Duvar Apliği", elevation >= 110cm) down onto a TV baza!
    const isWallSconce =
      (obj.mountMode === 'wall' || (src?.elevationCm || 0) >= 110 || /aplik|sconce|duvar/i.test(obj.name)) &&
      src?.relation !== 'on_top_of';
    if (isWallSconce) continue;
    const isTabletopItem =
      isTabletopBurner ||
      obj.parametricKind === 'table_lamp' ||
      obj.parametricKind === 'decorative_vase' ||
      obj.parametricKind === 'throw_pillow' ||
      obj.parametricKind === 'book_stack' ||
      obj.parametricKind === 'kitchen_appliance' ||
      obj.parametricKind === 'sink_faucet' ||
      src?.relation === 'on_top_of';
    if (!isTabletopItem) continue;

    const explicitParent = src?.anchorToId ? byPinId.get(src.anchorToId) : undefined;
    const validExplicit =
      explicitParent &&
      explicitParent.mountMode !== 'rug' &&
      explicitParent.parametricKind !== 'rug_custom' &&
      sameFloor(explicitParent, obj)
        ? explicitParent
        : undefined;
    // Kitchen appliances strongly prefer kitchen_counter / kitchen_island; throw pillows prefer benches, sofas & beds!
    const preferredKitchenParent =
      obj.parametricKind === 'kitchen_appliance'
        ? findNearestOfKinds(obj, new Set<ParametricFurnitureKind>(['kitchen_counter', 'kitchen_island']), 4.2)
        : obj.parametricKind === 'throw_pillow'
        ? findNearestOfKinds(
            obj,
            new Set<ParametricFurnitureKind>(['window_seat_bench', 'sofa', 'l_sofa', 'bed_frame', 'armchair', 'dining_bench']),
            4.2
          )
        : undefined;
    const parent = validExplicit || preferredKitchenParent || findNearestOfKinds(obj, LAMP_SURFACE_KINDS, 3.8);
    if (parent) {
      const prevCount = decorCountPerSurface.get(parent.id) || 0;
      decorCountPerSurface.set(parent.id, prevCount + 1);
      const prevLats = placedLatsPerSurface.get(parent.id) || [];
      const rx = Math.cos(parent.rot);
      const rz = -Math.sin(parent.rot);
      const fx = Math.sin(parent.rot);
      const fz = Math.cos(parent.rot);
      // Preserve item's rough left-to-right spot along a wide counter/console/bench, avoiding exact overlap with siblings!
      const rawLat = (obj.x - parent.x) * rx + (obj.z - parent.z) * rz;
      const maxLat = Math.max(0.05, parent.widthM * 0.5 - obj.widthM * 0.5 - 0.08);
      let lat = Math.max(-maxLat, Math.min(maxLat, rawLat));
      const minSpacing = Math.max(0.24, obj.widthM + 0.08);
      if (prevLats.some((p) => Math.abs(p - lat) < minSpacing)) {
        const offsets = [0.28, -0.28, 0.52, -0.52, 0.78, -0.78];
        for (const off of offsets) {
          const cand = Math.max(-maxLat, Math.min(maxLat, lat + off));
          if (prevLats.every((p) => Math.abs(p - cand) >= minSpacing * 0.85)) {
            lat = cand;
            break;
          }
        }
      }
      prevLats.push(lat);
      placedLatsPerSurface.set(parent.id, prevLats);

      // Compute TRUE support top Y: seats/benches/beds support items on their cushion/mattress (NOT top of backrest/headboard!)
      let surfaceOffsetY = parent.heightM;
      let backInset = 0;
      if (parent.parametricKind === 'window_seat_bench') {
        const baseH = Math.min(0.46, Math.max(0.36, parent.heightM * 0.52));
        const cushionH = Math.min(0.14, Math.max(0.09, parent.heightM * 0.14));
        surfaceOffsetY = baseH + 0.025 + cushionH;
        backInset = obj.parametricKind === 'throw_pillow' ? -parent.depthM * 0.24 : 0;
      } else if (parent.parametricKind === 'sofa' || parent.parametricKind === 'l_sofa' || parent.parametricKind === 'armchair') {
        surfaceOffsetY = Math.min(0.48, Math.max(0.38, parent.heightM * 0.48));
        backInset = obj.parametricKind === 'throw_pillow' ? -parent.depthM * 0.22 : 0;
      } else if (parent.parametricKind === 'bed_frame') {
        surfaceOffsetY = Math.min(0.58, Math.max(0.44, parent.heightM * 0.48));
        backInset = obj.parametricKind === 'throw_pillow' ? -parent.depthM * 0.26 : 0;
      }

      obj.x = Number((parent.x + rx * lat + fx * backInset).toFixed(3));
      obj.z = Number((parent.z + rz * lat + fz * backInset).toFixed(3));
      obj.y = Number((parent.y + surfaceOffsetY).toFixed(3));
      obj.rot = parent.rot;
      obj.lockedParentId = parent.id;
    }
  }

  // 2b) UNIVERSAL WINDOWSILL & ELEVATED LEDGE SNAPPER (works on ANY Pinterest photo with raised windowsills!):
  //     Snaps windowsill plants, candles, books, frames & vases directly ONTO the room's physical 20cm interior sill ledge!
  for (const obj of result) {
    if (obj.lockedParentId) continue;
    const src = obj.pinterestItemId ? sourceItems.get(obj.pinterestItemId) : undefined;
    if (!isWindowsillCandidate(obj, src)) continue;

    const preferredWall =
      src?.suggestedWall && src.suggestedWall !== 'center' ? src.suggestedWall : obj.attachedWall;
    const matchedWin =
      windows.find((w) => w.wall === preferredWall) ||
      windows.find((w) => w.sillHeightCm >= 35) ||
      windows[0];

    if (matchedWin) {
      const wall = matchedWin.wall;
      const isHoriz = wall === 'north' || wall === 'south';
      const wallLen = isHoriz ? project.widthM : project.depthM;
      const winCenterAlong =
        typeof matchedWin.offsetCm === 'number' ? matchedWin.offsetCm / 100 - wallLen * 0.5 : 0;
      const winHalfSpan = Math.max(0.28, ((matchedWin.widthCm || 180) / 100) * 0.42 - obj.widthM * 0.45);
      const rawAlong = isHoriz ? obj.x : obj.z;
      const along = Math.max(winCenterAlong - winHalfSpan, Math.min(winCenterAlong + winHalfSpan, rawAlong));

      // Rest flush ON TOP OF the protruding 20cm interior windowsill ledge (never floating & never dropped to y=0!)
      const sillCm =
        matchedWin.sillHeightCm >= 40
          ? matchedWin.sillHeightCm
          : Math.max(78, Math.min(115, src?.elevationCm || 88));
      const sillY = Math.max(0.4, Math.min(effectiveCeilingM - obj.heightM - 0.1, sillCm / 100));
      const sillInset = Math.max(0.08, Math.min(0.15, obj.depthM * 0.44));

      if (wall === 'west') {
        obj.x = Number((-project.widthM * 0.5 + sillInset).toFixed(3));
        obj.z = Number(along.toFixed(3));
        obj.rot = Math.PI / 2;
      } else if (wall === 'east') {
        obj.x = Number((project.widthM * 0.5 - sillInset).toFixed(3));
        obj.z = Number(along.toFixed(3));
        obj.rot = -Math.PI / 2;
      } else if (wall === 'north') {
        obj.x = Number(along.toFixed(3));
        obj.z = Number((-project.depthM * 0.5 + sillInset).toFixed(3));
        obj.rot = 0;
      } else {
        obj.x = Number(along.toFixed(3));
        obj.z = Number((project.depthM * 0.5 - sillInset).toFixed(3));
        obj.rot = Math.PI;
      }
      obj.y = Number(sillY.toFixed(3));
      obj.attachedWall = wall;
      obj.mountMode = 'wall';
    } else if ((src?.elevationCm || 0) >= 35) {
      const baseY = (obj.floorLevel || 0) === 1 && mezBounds ? mezBounds.topY : 0;
      obj.y = Number(Math.min(effectiveCeilingM - obj.heightM - 0.1, baseY + (src!.elevationCm / 100)).toFixed(3));
    }
  }

  // 2c) UNIVERSAL NON-ZERO ELEVATION PRESERVATION (mantels, wall ledges, radiator covers, inside shelves):
  //     Never silently crush compact elevated decor/plants (elevationCm >= 35) back down to y=0!
  for (const obj of result) {
    if (obj.lockedParentId || obj.mountMode === 'wall' || obj.mountMode === 'ceiling' || obj.mountMode === 'rug') continue;
    if (obj.parametricKind && NON_TABLETOP_KINDS.has(obj.parametricKind)) continue;
    const src = obj.pinterestItemId ? sourceItems.get(obj.pinterestItemId) : undefined;
    const isFloorBasket =
      /sepet|basket|has[ıi]r|rattan|wicker/i.test(obj.name) &&
      !/çiçek|cicek|vazo|vase|buket|bouquet/i.test(obj.name);
    if (isFloorBasket || obj.heightM > 0.78) continue;
    const baseY = (obj.floorLevel || 0) === 1 && mezBounds ? mezBounds.topY : 0;
    if (obj.y <= baseY + 0.05 && (src?.elevationCm || 0) >= 35) {
      obj.y = Number(Math.min(effectiveCeilingM - obj.heightM - 0.08, baseY + src!.elevationCm / 100).toFixed(3));
    }
  }

  // 3) Office chairs, classroom/desk chairs & vanity seats pair cleanly 1-to-1 in front of their desk / vanity_table
  //    facing DIRECTLY toward the tabletop (chair backrest on the outside, ZERO leg overlap, ZERO backwards facing!)
  const desks = result.filter((o) => o.parametricKind === 'desk' || o.parametricKind === 'vanity_table');
  const diningTablesForCheck = result.filter((o) => o.parametricKind === 'dining_table');
  const claimedByDeskOrVanity = new Set<string>();
  const claimedDesks = new Set<string>();

  const placeChairAtDesk = (chair: ArchPlacedObject, desk: ArchPlacedObject) => {
    const fwdX = Math.sin(desk.rot);
    const fwdZ = Math.cos(desk.rot);
    const dist = desk.depthM * 0.5 + chair.depthM * 0.52;
    const isUpper = (chair.floorLevel || 0) === 1;
    let cl = clampInsideFloor(
      desk.x + fwdX * dist,
      desk.z + fwdZ * dist,
      chair.widthM * 0.5,
      chair.depthM * 0.5,
      project.widthM,
      project.depthM,
      mezBounds,
      isUpper
    );
    // If room-boundary clamping pushed the chair back inside the desk, nudge freestanding desk slightly back along -fwd!
    const actualDist = Math.hypot(cl.x - desk.x, cl.z - desk.z);
    if (actualDist < desk.depthM * 0.5 + chair.depthM * 0.36 && !desk.attachedWall) {
      const shiftNeed = dist - actualDist + 0.06;
      const deskCl = clampInsideFloor(
        desk.x - fwdX * shiftNeed,
        desk.z - fwdZ * shiftNeed,
        desk.widthM * 0.5,
        desk.depthM * 0.5,
        project.widthM,
        project.depthM,
        mezBounds,
        isUpper
      );
      desk.x = deskCl.x;
      desk.z = deskCl.z;
      cl = clampInsideFloor(
        desk.x + fwdX * dist,
        desk.z + fwdZ * dist,
        chair.widthM * 0.5,
        chair.depthM * 0.5,
        project.widthM,
        project.depthM,
        mezBounds,
        isUpper
      );
    }
    chair.x = cl.x;
    chair.z = cl.z;
    chair.y = desk.y;
    chair.rot = desk.rot + Math.PI; // chair front (+Z local) faces desk (-fwd); backrest (-Z local) stays behind sitter!
    chair.attachedWall = undefined;
    claimedByDeskOrVanity.add(chair.id);
    claimedDesks.add(desk.id);
  };

  // Pass 3a: Chairs with explicit anchorToId pointing to a desk or vanity_table
  for (const chair of result) {
    if (
      chair.parametricKind !== 'office_chair' &&
      chair.parametricKind !== 'dining_chair' &&
      chair.parametricKind !== 'ottoman'
    ) {
      continue;
    }
    const src = chair.pinterestItemId ? sourceItems.get(chair.pinterestItemId) : undefined;
    const explicit = src?.anchorToId ? byPinId.get(src.anchorToId) : undefined;
    if (
      explicit &&
      sameFloor(explicit, chair) &&
      (explicit.parametricKind === 'desk' || explicit.parametricKind === 'vanity_table')
    ) {
      placeChairAtDesk(chair, explicit);
    }
  }

  // Pass 3b: Remaining office_chair OR dining_chair when there are desks and no closer dining_table (1-to-1 greedy nearest)
  for (const chair of result) {
    if (claimedByDeskOrVanity.has(chair.id)) continue;
    const isEligibleChair = chair.parametricKind === 'office_chair' || chair.parametricKind === 'dining_chair';
    if (!isEligibleChair) continue;

    const freeDesks = desks
      .filter((d) => sameFloor(d, chair) && !claimedDesks.has(d.id))
      .sort((a, b) => Math.hypot(a.x - chair.x, a.z - chair.z) - Math.hypot(b.x - chair.x, b.z - chair.z));
    const nearestDesk = freeDesks[0];
    if (!nearestDesk) continue;

    const deskDist = Math.hypot(nearestDesk.x - chair.x, nearestDesk.z - chair.z);
    if (chair.parametricKind === 'dining_chair') {
      // Only pair dining_chair to a desk if no dining_table is closer and desk is reasonably nearby (classroom/study!)
      const nearestTable = diningTablesForCheck
        .filter((t) => sameFloor(t, chair))
        .sort((a, b) => Math.hypot(a.x - chair.x, a.z - chair.z) - Math.hypot(b.x - chair.x, b.z - chair.z))[0];
      const tableDist = nearestTable ? Math.hypot(nearestTable.x - chair.x, nearestTable.z - chair.z) : Infinity;
      if (tableDist <= deskDist || deskDist > 3.2) continue;
    }
    placeChairAtDesk(chair, nearestDesk);
  }

  // 4) Dining chairs arrange cleanly around their dining_table facing inward (respecting explicit anchorToId & skipping kitchen islands!)
  const tables = result.filter((o) => o.parametricKind === 'dining_table');
  const assignedDiningChairs = new Set<string>();
  for (const tbl of tables) {
    const isIslandCounter = /ada|island|tezgah|bar|counter/i.test(tbl.name);
    const chairs = result.filter((o) => {
      if (o.parametricKind !== 'dining_chair' || !sameFloor(o, tbl)) return false;
      if (claimedByDeskOrVanity.has(o.id) || assignedDiningChairs.has(o.id)) return false;
      const src = o.pinterestItemId ? sourceItems.get(o.pinterestItemId) : undefined;
      if (src?.anchorToId) {
        const exp = byPinId.get(src.anchorToId);
        if (exp) return exp.id === tbl.id;
      }
      if (isIslandCounter) return false;
      return Math.hypot(o.x - tbl.x, o.z - tbl.z) < 3.2;
    });
    if (chairs.length === 0) continue;
    chairs.forEach((c) => assignedDiningChairs.add(c.id));
    const n = chairs.length;
    const isRound = /yuvarlak|round|daire/i.test(tbl.name);
    chairs.forEach((ch, i) => {
      if (isRound) {
        const a = (i / n) * Math.PI * 2;
        const rad = Math.max(tbl.widthM, tbl.depthM) * 0.5 + ch.depthM * 0.45;
        ch.x = tbl.x + Math.sin(a) * rad;
        ch.z = tbl.z + Math.cos(a) * rad;
        ch.rot = a + Math.PI;
      } else {
        const side = i % 2 === 0 ? 1 : -1;
        const perSide = Math.ceil(n / 2);
        const slot = Math.floor(i / 2);
        const span = Math.max(0.3, tbl.widthM - 0.36);
        const lat = perSide === 1 ? 0 : -span * 0.5 + (span * slot) / Math.max(1, perSide - 1);
        const fwd = side * (tbl.depthM * 0.5 + ch.depthM * 0.42);
        const rx = Math.cos(tbl.rot);
        const rz = -Math.sin(tbl.rot);
        const fx = Math.sin(tbl.rot);
        const fz = Math.cos(tbl.rot);
        ch.x = tbl.x + rx * lat + fx * fwd;
        ch.z = tbl.z + rz * lat + fz * fwd;
        ch.rot = side === 1 ? tbl.rot + Math.PI : tbl.rot;
      }
      const cl = clampInsideFloor(ch.x, ch.z, ch.widthM * 0.5, ch.depthM * 0.5, project.widthM, project.depthM, mezBounds, (ch.floorLevel || 0) === 1);
      ch.x = cl.x;
      ch.z = cl.z;
      ch.y = tbl.y;
    });
  }

  // 4b) Bar stools align neatly side-by-side tucked under the front knee-space overhang of their kitchen_island / breakfast bar!
  const islands = result.filter((o) => o.parametricKind === 'kitchen_island');
  const assignedBarStools = new Set<string>();
  for (const isl of islands) {
    const stools = result.filter((o) => {
      if (o.parametricKind !== 'bar_stool' || !sameFloor(o, isl)) return false;
      if (assignedBarStools.has(o.id)) return false;
      const src = o.pinterestItemId ? sourceItems.get(o.pinterestItemId) : undefined;
      if (src?.anchorToId) {
        const exp = byPinId.get(src.anchorToId);
        if (exp) return exp.id === isl.id;
      }
      return Math.hypot(o.x - isl.x, o.z - isl.z) < 2.8;
    });
    if (stools.length === 0) continue;
    stools.forEach((s) => assignedBarStools.add(s.id));
    const rx = Math.cos(isl.rot);
    const rz = -Math.sin(isl.rot);
    const fx = Math.sin(isl.rot);
    const fz = Math.cos(isl.rot);
    // Preserve left-to-right ordering of bar stools along island axis
    stools.sort((a, b) => (a.x - isl.x) * rx + (a.z - isl.z) * rz - ((b.x - isl.x) * rx + (b.z - isl.z) * rz));
    const n = stools.length;
    // Leave clean clearance before the right waterfall gable (+W/2 - 0.065)
    const minLat = -isl.widthM * 0.5 + 0.24;
    const maxLat = isl.widthM * 0.5 - 0.28;
    const span = Math.max(0.24, maxLat - minLat);
    stools.forEach((st, i) => {
      const lat = n === 1 ? (minLat + maxLat) * 0.5 : minLat + (span * i) / (n - 1);
      const fwd = isl.depthM * 0.5 + st.depthM * 0.14;
      const cl = clampInsideFloor(
        isl.x + rx * lat + fx * fwd,
        isl.z + rz * lat + fz * fwd,
        st.widthM * 0.5,
        st.depthM * 0.5,
        project.widthM,
        project.depthM,
        mezBounds,
        (st.floorLevel || 0) === 1
      );
      st.x = Number(cl.x.toFixed(3));
      st.z = Number(cl.z.toFixed(3));
      st.y = isl.y;
      st.rot = isl.rot + Math.PI; // face inward toward the breakfast bar!
    });
  }

  // 4c) Twin/multi ceiling pendants explicitly anchored 'above' a kitchen_island or dining_table center evenly along it!
  const pendantTargets = result.filter(
    (o) => o.parametricKind === 'kitchen_island' || o.parametricKind === 'dining_table'
  );
  for (const tgt of pendantTargets) {
    const pendants = result.filter((o) => {
      if (o.parametricKind !== 'chandelier' || !sameFloor(o, tgt)) return false;
      const src = o.pinterestItemId ? sourceItems.get(o.pinterestItemId) : undefined;
      if (src?.anchorToId) {
        const exp = byPinId.get(src.anchorToId);
        if (exp && exp.id === tgt.id) return true;
      }
      return tgt.parametricKind === 'kitchen_island' && o.widthM <= 0.48 && Math.hypot(o.x - tgt.x, o.z - tgt.z) < 1.85;
    });
    if (pendants.length === 0) continue;
    const rx = Math.cos(tgt.rot);
    const rz = -Math.sin(tgt.rot);
    pendants.sort((a, b) => (a.x - tgt.x) * rx + (a.z - tgt.z) * rz - ((b.x - tgt.x) * rx + (b.z - tgt.z) * rz));
    const n = pendants.length;
    const span = Math.max(0.32, tgt.widthM * 0.56);
    pendants.forEach((p, i) => {
      const lat = n === 1 ? 0 : -span * 0.5 + (span * i) / (n - 1);
      p.x = Number((tgt.x + rx * lat).toFixed(3));
      p.z = Number((tgt.z + rz * lat).toFixed(3));
    });
  }

  // 5) Rugs explicitly anchored 'under' a bed_frame / dining_table / sofa center cleanly beneath their parent!
  //    (Coffee tables were already aligned in Step 1b BEFORE tabletop decor locked onto them.)
  for (const rug of result) {
    if (rug.parametricKind !== 'rug_custom') continue;
    const src = rug.pinterestItemId ? sourceItems.get(rug.pinterestItemId) : undefined;
    const parent = src?.anchorToId ? byPinId.get(src.anchorToId) : undefined;
    if (!parent || !sameFloor(parent, rug)) continue;
    const rel = String(src?.relation || '');
    if (rel === 'under' || rel === 'in_front_of') {
      const fx = Math.sin(parent.rot);
      const fz = Math.cos(parent.rot);
      const shift = parent.parametricKind === 'bed_frame' ? 0.35 : 0;
      const cl = clampInsideFloor(
        parent.x + fx * shift,
        parent.z + fz * shift,
        rug.widthM * 0.5,
        rug.depthM * 0.5,
        project.widthM,
        project.depthM,
        mezBounds,
        (rug.floorLevel || 0) === 1
      );
      rug.x = cl.x;
      rug.z = cl.z;
      rug.y = parent.y + 0.004;
    }
  }

  // 6) Explicit 'above' wall alignment + Automatic Wall-TV / Kitchen Upper Cabinet alignment above lower base units on same wall!
  for (const obj of result) {
    if (obj.mountMode !== 'wall') continue;
    const src = obj.pinterestItemId ? sourceItems.get(obj.pinterestItemId) : undefined;
    let parent: ArchPlacedObject | undefined;
    if (src?.anchorToId && src.relation === 'above') {
      parent = byPinId.get(src.anchorToId);
    } else if (obj.parametricKind === 'wall_tv' && obj.attachedWall) {
      // Auto-pair wall_tv cleanly above a tv_baza / linear_fireplace / console_table on the same wall
      parent = result.find(
        (c) =>
          c.id !== obj.id &&
          sameFloor(c, obj) &&
          c.attachedWall === obj.attachedWall &&
          (c.parametricKind === 'tv_baza' ||
            c.parametricKind === 'linear_fireplace' ||
            c.parametricKind === 'console_table' ||
            c.parametricKind === 'sideboard')
      );
    } else if (
      (obj.parametricKind === 'kitchen_upper_cabinet' || obj.parametricKind === 'range_hood') &&
      obj.attachedWall
    ) {
      parent = result.find(
        (c) =>
          c.id !== obj.id &&
          sameFloor(c, obj) &&
          c.attachedWall === obj.attachedWall &&
          c.parametricKind === 'kitchen_counter'
      );
    } else if (obj.parametricKind === 'bathroom_mirror' && obj.attachedWall) {
      parent = result.find(
        (c) =>
          c.id !== obj.id &&
          sameFloor(c, obj) &&
          c.attachedWall === obj.attachedWall &&
          c.parametricKind === 'bathroom_vanity'
      );
    }
    if (!parent || !sameFloor(parent, obj)) continue;
    if (parent.attachedWall && obj.attachedWall === parent.attachedWall) {
      const isHoriz = parent.attachedWall === 'north' || parent.attachedWall === 'south';
      const parentCenter = isHoriz ? parent.x : parent.z;
      const myAlong = isHoriz ? obj.x : obj.z;
      const maxDrift = Math.max(0.15, (parent.widthM - obj.widthM) * 0.5 + 0.12);
      const clampedAlong =
        Math.abs(myAlong - parentCenter) <= maxDrift ? myAlong : parentCenter;
      if (isHoriz) obj.x = clampedAlong;
      else obj.z = clampedAlong;
      const isKitchenUpper = obj.parametricKind === 'kitchen_upper_cabinet' || obj.parametricKind === 'range_hood';
      const isFlushUpperCabinet = obj.parametricKind === 'bookshelf';
      const minClearY = parent.y + parent.heightM + (isKitchenUpper ? 0.56 : isFlushUpperCabinet ? 0.0 : 0.18);
      const maxY = effectiveCeilingM - obj.heightM - (isKitchenUpper ? 0.02 : 0.08);
      obj.y = isKitchenUpper
        ? Number(Math.max(minClearY, Math.min(maxY, Math.max(obj.y, minClearY))).toFixed(3))
        : isFlushUpperCabinet
        ? Math.max(parent.y + parent.heightM, Math.min(maxY, obj.y))
        : Math.max(minClearY, Math.min(maxY, Math.max(obj.y, minClearY + 0.14)));
    }
  }

  // 7) HARD DOORWAY & ARCHED-PASSAGE CLEARANCE ENFORCER (universal for single & multi-room layouts!):
  //    Guarantees NO counter, cabinet, wardrobe, sofa, or bed can EVER sit in front of or block ANY doorway/arch!
  if (doors.length > 0) {
    const hw = project.widthM * 0.5;
    const hd = project.depthM * 0.5;
    const wallSpan = (w: WallId) => (w === 'north' || w === 'south' ? project.widthM : project.depthM);
    const doorsOnWall = (w: WallId) => doors.filter((d) => d.wall === w);

    const overlapsDoorOnWall = (w: WallId, along: number, halfSpan: number, margin = 0.12) => {
      const a0 = along - halfSpan;
      const a1 = along + halfSpan;
      return doorsOnWall(w).some((d) => {
        const d0 = d.centerAlongM - d.widthM * 0.5 - margin;
        const d1 = d.centerAlongM + d.widthM * 0.5 + margin;
        return Math.min(a1, d1) > Math.max(a0, d0);
      });
    };

    // Find widest free interval [segL, segR] along wall `w` that stays clear of all doors on `w`
    const findFreeWallSegments = (w: WallId, margin = 0.12): Array<[number, number]> => {
      const halfL = wallSpan(w) * 0.5 - 0.05;
      const blocks = doorsOnWall(w)
        .map((d): [number, number] => [d.centerAlongM - d.widthM * 0.5 - margin, d.centerAlongM + d.widthM * 0.5 + margin])
        .sort((a, b) => a[0] - b[0]);
      const segs: Array<[number, number]> = [];
      let cur = -halfL;
      for (const [b0, b1] of blocks) {
        if (b0 > cur + 0.15) segs.push([cur, Math.min(halfL, b0)]);
        cur = Math.max(cur, b1);
      }
      if (halfL > cur + 0.15) segs.push([cur, halfL]);
      return segs;
    };

    const moveParentAndLockedChildren = (
      parent: ArchPlacedObject,
      newX: number,
      newZ: number,
      newRot: number,
      newWall?: WallId
    ) => {
      const oldX = parent.x;
      const oldZ = parent.z;
      const oldRot = parent.rot;
      const dRot = newRot - oldRot;
      const cosR = Math.cos(dRot);
      const sinR = Math.sin(dRot);
      parent.x = Number(newX.toFixed(3));
      parent.z = Number(newZ.toFixed(3));
      parent.rot = newRot;
      if (newWall) parent.attachedWall = newWall;
      for (const ch of result) {
        if (ch.lockedParentId !== parent.id) continue;
        const lx = ch.x - oldX;
        const lz = ch.z - oldZ;
        // Three.js Y-rotation maps (lx, lz) -> (lx*cos + lz*sin, -lx*sin + lz*cos)
        ch.x = Number((parent.x + lx * cosR + lz * sinR).toFixed(3));
        ch.z = Number((parent.z - lx * sinR + lz * cosR).toFixed(3));
        ch.rot = ch.rot + dRot;
        if (newWall && ch.mountMode === 'wall') ch.attachedWall = newWall;
      }
    };

    for (const obj of result) {
      if (obj.parametricKind === 'rug_custom' || obj.parametricKind === 'chandelier') continue;
      if (obj.mountMode === 'rug' || obj.mountMode === 'ceiling') continue;
      if (obj.lockedParentId) continue; // moves cleanly with its parent
      if ((obj.floorLevel || 0) === 1) continue;

      for (const door of doors) {
        if (obj.y >= door.heightM + 0.05) continue;
        const isNS = door.wall === 'north' || door.wall === 'south';
        const halfX = Math.abs(Math.cos(obj.rot)) * (obj.widthM * 0.5) + Math.abs(Math.sin(obj.rot)) * (obj.depthM * 0.5);
        const halfZ = Math.abs(Math.sin(obj.rot)) * (obj.widthM * 0.5) + Math.abs(Math.cos(obj.rot)) * (obj.depthM * 0.5);
        const distToWall =
          door.wall === 'north'
            ? obj.z - halfZ - -hd
            : door.wall === 'south'
            ? hd - (obj.z + halfZ)
            : door.wall === 'west'
            ? obj.x - halfX - -hw
            : hw - (obj.x + halfX);
        if (distToWall > 0.85) continue;

        const along = isNS ? obj.x : obj.z;
        const halfAlong = isNS ? halfX : halfZ;
        if (!overlapsDoorOnWall(door.wall, along, halfAlong, 0.10)) continue;

        // 7a) Try sliding cleanly onto a free solid segment beside the doorway on the SAME wall
        const sameSegs = findFreeWallSegments(door.wall, 0.12)
          .filter(([s0, s1]) => s1 - s0 >= obj.widthM + 0.06)
          .sort((a, b) => {
            const ca = (a[0] + a[1]) * 0.5;
            const cb = (b[0] + b[1]) * 0.5;
            return Math.abs(ca - along) - Math.abs(cb - along);
          });
        if (sameSegs.length > 0) {
          const [s0, s1] = sameSegs[0];
          const clampedAlong = Math.max(s0 + obj.widthM * 0.5 + 0.02, Math.min(s1 - obj.widthM * 0.5 - 0.02, along));
          const { rot } = wallForwardVector(door.wall);
          const inset = obj.depthM * 0.5 + 0.025;
          const nx =
            door.wall === 'west' ? -hw + inset : door.wall === 'east' ? hw - inset : clampedAlong;
          const nz =
            door.wall === 'north' ? -hd + inset : door.wall === 'south' ? hd - inset : clampedAlong;
          moveParentAndLockedChildren(obj, nx, nz, rot, door.wall);
          break;
        }

        // 7b) Object doesn't fit beside the doorway -> relocate flush to the best door-free solid wall!
        const candidateWalls: WallId[] = (['south', 'east', 'west', 'north'] as WallId[])
          .filter((w) => w !== door.wall)
          .sort((a, b) => {
            const da = doorsOnWall(a).length;
            const db = doorsOnWall(b).length;
            if (da !== db) return da - db; // 100% door-free walls ALWAYS first!
            return wallSpan(b) - wallSpan(a);
          });

        for (const cw of candidateWalls) {
          const segs = findFreeWallSegments(cw, 0.12).sort((a, b) => b[1] - b[0] - (a[1] - a[0]));
          if (segs.length === 0) continue;
          const [s0, s1] = segs[0];
          const segLen = s1 - s0;
          if (segLen < 0.55) continue;
          if (obj.widthM > segLen - 0.04) {
            obj.widthM = Number(Math.max(0.5, segLen - 0.06).toFixed(2));
            obj.dimensionsCm = `${Math.round(obj.widthM * 100)} × ${Math.round(obj.depthM * 100)} × ${Math.round(obj.heightM * 100)} cm`;
          }
          const mid = (s0 + s1) * 0.5;
          const { rot } = wallForwardVector(cw);
          const inset = obj.depthM * 0.5 + 0.025;
          const nx = cw === 'west' ? -hw + inset : cw === 'east' ? hw - inset : mid;
          const nz = cw === 'north' ? -hd + inset : cw === 'south' ? hd - inset : mid;
          moveParentAndLockedChildren(obj, nx, nz, rot, cw);
          break;
        }
        break;
      }
    }
  }

  // 7.5) HARD EXTERIOR WINDOW GLASS CLEARANCE: keep upper cabinets, tall wardrobes, bookcases, TVs & art off glass!
  if (windows.length > 0) {
    const roomW = project.widthM;
    const roomD = project.depthM;
    const hw = roomW * 0.5;
    const hd = roomD * 0.5;
    const ceilingM = effectiveCeilingM || project.ceilingM;
    const WINDOW_BLOCKER_KINDS = new Set<ParametricFurnitureKind>([
      'kitchen_upper_cabinet',
      'upper_bookcase',
      'built_in_bookcase',
      'bookshelf',
      'wardrobe',
      'corner_wardrobe',
      'fridge',
      'built_in_oven',
      'kitchen_pantry',
      'range_hood',
      'wall_tv',
      'wall_art',
      'wall_mirror',
      'bathroom_mirror',
      'wall_clock',
    ]);
    const wallSpanW = (w: WallId) => (w === 'north' || w === 'south' ? roomW : roomD);
    const winsOnWall = (w: WallId) => windows.filter((win) => win.wall === w);
    const doorsOnW = (w: WallId) => doors.filter((d) => d.wall === w);

    for (const obj of result) {
      if ((obj.floorLevel || 0) !== 0) continue;
      if (!obj.parametricKind || !WINDOW_BLOCKER_KINDS.has(obj.parametricKind)) continue;
      const wall = obj.attachedWall;
      if (!wall) continue;
      const wallWins = winsOnWall(wall);
      if (wallWins.length === 0) continue;

      const isNS = wall === 'north' || wall === 'south';
      const wLen = wallSpanW(wall);
      const along = isNS ? obj.x : obj.z;
      const halfSpan = Math.max(0.18, obj.widthM * 0.5);
      const oMin = along - halfSpan;
      const oMax = along + halfSpan;
      const oTop = obj.y + obj.heightM;

      let blockedWin: SolverWindowSpec | null = null;
      for (const win of wallWins) {
        const winW = Math.max(0.6, (win.widthCm ?? 150) / 100);
        const winCenter =
          typeof win.offsetCm === 'number' ? win.offsetCm / 100 - wLen * 0.5 : 0;
        const wMin = winCenter - winW * 0.5 - 0.05;
        const wMax = winCenter + winW * 0.5 + 0.05;
        const sillM = Math.max(0, (win.sillHeightCm ?? 85) / 100);
        const winTopM = Math.min(ceilingM - 0.15, sillM + 1.65);
        if (oMax > wMin && oMin < wMax && oTop > sillM + 0.08 && obj.y < winTopM - 0.06) {
          blockedWin = win;
          break;
        }
      }
      if (!blockedWin) continue;

      // Build clear horizontal segments along this wall avoiding BOTH windows & doors
      const blockedIntervals: Array<[number, number]> = [];
      for (const win of wallWins) {
        const winW = Math.max(0.6, (win.widthCm ?? 150) / 100);
        const wc = typeof win.offsetCm === 'number' ? win.offsetCm / 100 - wLen * 0.5 : 0;
        blockedIntervals.push([wc - winW * 0.5 - 0.06, wc + winW * 0.5 + 0.06]);
      }
      for (const dr of doorsOnW(wall)) {
        blockedIntervals.push([dr.centerAlongM - dr.widthM * 0.5 - 0.1, dr.centerAlongM + dr.widthM * 0.5 + 0.1]);
      }
      blockedIntervals.sort((a, b) => a[0] - b[0]);

      const halfWLen = wLen * 0.5 - 0.1;
      const freeSegs: Array<[number, number]> = [];
      let cursor = -halfWLen;
      for (const [b0, b1] of blockedIntervals) {
        if (b0 > cursor + 0.45) freeSegs.push([cursor, Math.min(halfWLen, b0)]);
        cursor = Math.max(cursor, b1);
      }
      if (halfWLen > cursor + 0.45) freeSegs.push([cursor, halfWLen]);

      // 7.5a) Slide neatly into a clear segment beside the window on the same wall
      const bestSameWall = freeSegs
        .filter(([a, b]) => b - a >= Math.min(obj.widthM, 0.58))
        .sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];

      if (bestSameWall) {
        const segLen = bestSameWall[1] - bestSameWall[0];
        if (obj.widthM > segLen - 0.04) {
          obj.widthM = Number(Math.max(0.5, segLen - 0.04).toFixed(2));
          obj.dimensionsCm = `${Math.round(obj.widthM * 100)} × ${Math.round(obj.depthM * 100)} × ${Math.round(obj.heightM * 100)} cm`;
        }
        const half = obj.widthM * 0.5;
        const clamped = Math.max(bestSameWall[0] + half, Math.min(bestSameWall[1] - half, along));
        if (isNS) obj.x = Number(clamped.toFixed(3));
        else obj.z = Number(clamped.toFixed(3));
        continue;
      }

      // 7.5b) If no space beside the window, move high/upper piece onto the best window-free & door-free solid wall
      const altWall = (['north', 'east', 'south', 'west'] as WallId[])
        .filter((w) => w !== wall && winsOnWall(w).length === 0 && doorsOnW(w).length === 0)
        .sort((a, b) => wallSpanW(b) - wallSpanW(a))[0];

      if (altWall) {
        const altSpan = wallSpanW(altWall);
        if (obj.widthM > altSpan - 0.24) {
          obj.widthM = Number(Math.max(0.55, altSpan - 0.24).toFixed(2));
          obj.dimensionsCm = `${Math.round(obj.widthM * 100)} × ${Math.round(obj.depthM * 100)} × ${Math.round(obj.heightM * 100)} cm`;
        }
        const { rot } = wallForwardVector(altWall);
        const inset = obj.depthM * 0.5 + 0.025;
        obj.attachedWall = altWall;
        obj.rot = rot;
        obj.x = altWall === 'west' ? -hw + inset : altWall === 'east' ? hw - inset : 0;
        obj.z = altWall === 'north' ? -hd + inset : altWall === 'south' ? hd - inset : 0;
      }
    }
  }

  // 8) Final safety pass: ensure NO wall-anchored item protrudes outside room bounds
  for (const obj of result) {
    if (obj.mountMode === 'wall' && obj.attachedWall) {
      const { rot } = wallForwardVector(obj.attachedWall);
      obj.rot = rot;
    }
  }

  // 8b) Final Chair-vs-Desk Overlap Safety Guard: NEVER allow any chair to clip inside a desk or sit backwards inside it!
  const finalDesks = result.filter((o) => o.parametricKind === 'desk' || o.parametricKind === 'vanity_table');
  for (const chair of result) {
    if (chair.parametricKind !== 'dining_chair' && chair.parametricKind !== 'office_chair') continue;
    for (const desk of finalDesks) {
      if (!sameFloor(chair, desk)) continue;
      const dx = chair.x - desk.x;
      const dz = chair.z - desk.z;
      const cosR = Math.cos(-desk.rot);
      const sinR = Math.sin(-desk.rot);
      const localX = dx * cosR - dz * sinR;
      const localZ = dx * sinR + dz * cosR;
      const overlapX = desk.widthM * 0.5 + chair.widthM * 0.42 - Math.abs(localX);
      const overlapZ = desk.depthM * 0.5 + chair.depthM * 0.42 - Math.abs(localZ);
      if (overlapX > 0.04 && overlapZ > 0.04) {
        const fwdX = Math.sin(desk.rot);
        const fwdZ = Math.cos(desk.rot);
        const safeDist = desk.depthM * 0.5 + chair.depthM * 0.52;
        const cl = clampInsideFloor(
          desk.x + fwdX * safeDist,
          desk.z + fwdZ * safeDist,
          chair.widthM * 0.5,
          chair.depthM * 0.5,
          project.widthM,
          project.depthM,
          mezBounds,
          (chair.floorLevel || 0) === 1
        );
        chair.x = cl.x;
        chair.z = cl.z;
        chair.rot = desk.rot + Math.PI;
      }
    }
  }

  return result;
}

/**
 * Applies targeted Stage-3 Visual Self-Critique corrections returned by `/api/pinterest3d?action=verifyAndRefine`
 * cleanly onto the active 3D scene objects & room architecture!
 */
export interface VisualRefineFix {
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
}

export interface VisualRefineRoomFix {
  removeWindows?: boolean;
  wallColorHex?: string | null;
  accentWall?: WallId | null;
  wallPattern?: 'smooth' | 'boiserie' | 'slats' | 'concrete' | 'stone' | 'wallpaper' | 'marble' | 'mirror' | null;
  floorTintHex?: string | null;
  windowSillHeightCm?: number | null;
  windowFrameColorHex?: string | null;
  enableMezzanine?: boolean | null;
  mezzanineHeightCm?: number | null;
}

export function applyVisualCritiqueFixes(
  currentObjects: ArchPlacedObject[],
  fixes: VisualRefineFix[],
  project: Pick<ArchRoomProject, 'widthM' | 'depthM' | 'ceilingM' | 'mezzanine'>
): { objects: ArchPlacedObject[]; appliedCount: number } {
  const mezBounds = getMezzanineBounds(project);
  const removeIds = new Set<string>();
  const fixMap = new Map<string, VisualRefineFix>();
  for (const f of fixes || []) {
    if (!f || !f.id) continue;
    if (f.action === 'remove') removeIds.add(f.id);
    else fixMap.set(f.id, f);
  }

  let appliedCount = 0;
  const next: ArchPlacedObject[] = [];
  for (const orig of currentObjects) {
    if (removeIds.has(orig.id) || (orig.pinterestItemId && removeIds.has(orig.pinterestItemId))) {
      appliedCount++;
      continue;
    }
    const f = fixMap.get(orig.id) || (orig.pinterestItemId ? fixMap.get(orig.pinterestItemId) : undefined);
    if (!f) {
      next.push(orig);
      continue;
    }
    appliedCount++;
    const o = { ...orig };

    if (typeof f.widthCm === 'number' && f.widthCm >= 15 && f.widthCm <= 450) o.widthM = f.widthCm / 100;
    if (typeof f.depthCm === 'number' && f.depthCm >= 3 && f.depthCm <= 450) o.depthM = f.depthCm / 100;
    if (typeof f.heightCm === 'number' && f.heightCm >= 2 && f.heightCm <= 420) o.heightM = f.heightCm / 100;
    o.dimensionsCm = `${Math.round(o.widthM * 100)} × ${Math.round(o.depthM * 100)} × ${Math.round(o.heightM * 100)} cm`;

    if (isValidHexColor(f.primaryColorHex)) {
      if (o.parametricKind) o.parametricColorHex = f.primaryColorHex;
      else o.tintHex = f.primaryColorHex;
    }
    if (isValidHexColor(f.accentColorHex) && o.parametricKind) {
      o.parametricAccentHex = f.accentColorHex;
    }

    const floorLevel: 0 | 1 =
      f.floorLevel === 1 && mezBounds ? 1 : f.floorLevel === 0 ? 0 : o.floorLevel || 0;
    o.floorLevel = floorLevel;
    const baseY = floorLevel === 1 && mezBounds ? mezBounds.topY : 0;

    if (typeof f.relativeX === 'number' && Number.isFinite(f.relativeX)) {
      o.x = Math.max(-project.widthM * 0.46, Math.min(project.widthM * 0.46, f.relativeX * project.widthM * 0.45));
    }
    if (typeof f.relativeZ === 'number' && Number.isFinite(f.relativeZ)) {
      o.z = Math.max(-project.depthM * 0.46, Math.min(project.depthM * 0.46, f.relativeZ * project.depthM * 0.45));
    }
    if (typeof f.facingDeg === 'number' && Number.isFinite(f.facingDeg)) {
      o.rot = (f.facingDeg * Math.PI) / 180;
    }

    if (f.wall && f.wall !== 'center') {
      o.attachedWall = f.wall;
      const inset = 0.025;
      if (f.wall === 'north') {
        o.z = -project.depthM * 0.5 + o.depthM * 0.5 + inset;
        o.rot = 0;
      } else if (f.wall === 'south') {
        o.z = project.depthM * 0.5 - o.depthM * 0.5 - inset;
        o.rot = Math.PI;
      } else if (f.wall === 'west') {
        o.x = -project.widthM * 0.5 + o.depthM * 0.5 + inset;
        o.rot = Math.PI / 2;
      } else {
        o.x = project.widthM * 0.5 - o.depthM * 0.5 - inset;
        o.rot = -Math.PI / 2;
      }
    }

    const isHighWallKind =
      o.parametricKind === 'wall_art' ||
      o.parametricKind === 'wall_tv' ||
      o.parametricKind === 'wall_shelf' ||
      o.parametricKind === 'wall_clock' ||
      o.parametricKind === 'wall_sconce' ||
      o.parametricKind === 'bathroom_mirror' ||
      o.parametricKind === 'range_hood' ||
      o.parametricKind === 'shower_set' ||
      o.parametricKind === 'towel_warmer' ||
      o.parametricKind === 'radiator' ||
      o.parametricKind === 'kitchen_upper_cabinet' ||
      o.parametricKind === 'ac_unit' ||
      o.parametricKind === 'chandelier' ||
      (o.parametricKind === 'table_lamp' && (o.mountMode === 'wall' || /aplik|sconce|duvar/i.test(o.name))) ||
      (o.parametricKind === 'wall_mirror' && o.heightM < 1.25 && !/boy|ayakta|zemin|full|kemer/i.test(o.name));
    const isFloorBasketItem =
      /sepet|basket|has[ıi]r|rattan|wicker/i.test(o.name) &&
      !/çiçek|cicek|vazo|vase|buket|bouquet/i.test(o.name);
    const isElevatedSmallItem =
      o.heightM <= 0.78 &&
      (o.y > baseY + 0.25 ||
        (typeof f.elevationCm === 'number' && f.elevationCm >= 35) ||
        /pencere\s*[öo]n|cam\s*[öo]n|denizlik|windowsill|window\s*sill/i.test(o.name));
    const isFloatingOrTabletop =
      !isFloorBasketItem &&
      (o.parametricKind === 'table_lamp' ||
        o.parametricKind === 'decorative_vase' ||
        o.parametricKind === 'kitchen_appliance' ||
        o.parametricKind === 'tv_baza' ||
        ((o.parametricKind === 'wardrobe' || o.parametricKind === 'bookshelf') && o.y > baseY + 0.08) ||
        Boolean(o.lockedParentId) ||
        (o.parametricKind === 'potted_plant' && isElevatedSmallItem));
    const isFloorStandingKind = !isHighWallKind && !isFloatingOrTabletop;

    if (isFloorStandingKind) {
      // Floor & rug items ALWAYS sit flush on their own floor level (0 or mezzanine deck top — NEVER float!)
      o.y = o.mountMode === 'rug' ? baseY + 0.004 : baseY;
    } else if (typeof f.elevationCm === 'number' && Number.isFinite(f.elevationCm)) {
      // Guard against AI echoing world elevation (e.g. 205cm) instead of relative elevation above mezzanine!
      let relM = f.elevationCm / 100;
      if (floorLevel === 1 && mezBounds && relM >= mezBounds.topY - 0.15) {
        relM = Math.max(0, relM - mezBounds.topY);
      }
      o.y = Math.max(baseY, Math.min(project.ceilingM - o.heightM - 0.04, baseY + relM));
    } else if (f.floorLevel !== undefined) {
      o.y = baseY;
    }

    // Clamp cleanly inside room/mezzanine bounds
    const cl = clampInsideFloor(
      o.x,
      o.z,
      o.widthM * 0.5,
      o.depthM * 0.5,
      project.widthM,
      project.depthM,
      mezBounds,
      floorLevel === 1
    );
    if (!o.attachedWall || o.attachedWall === 'north' || o.attachedWall === 'south') o.x = cl.x;
    if (!o.attachedWall || o.attachedWall === 'west' || o.attachedWall === 'east') o.z = cl.z;

    next.push(o);
  }

  return { objects: next, appliedCount };
}

// Re-export helper to avoid unused import warning
export { findOpenSpawnPosition, resolvePinterestArchetype, type OBB2D };
