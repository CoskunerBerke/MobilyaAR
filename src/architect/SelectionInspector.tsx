import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  BookmarkPlus,
  Camera,
  Check,
  CopyPlus,
  DoorOpen,
  Layers,
  Loader2,
  Lock,
  Move,
  Plus,
  RotateCcw,
  RotateCw,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { getWorldAABBSpan } from '../lib/collision2d';
import {
  detectArEnvironment,
  exportGlbUrlToUsdzBlobUrl,
  launchAndroidSceneViewer,
  launchIosQuickLook,
} from '../lib/arLauncher';
import { buildShareUrl } from '../lib/server';
import { NumericInput } from './NumericInput';
import { WallCompassPicker } from './WallCompassPicker';
import { findOpenShelvingAt, findSupportUnderObject, getBaseFloorYAt, isOpenShelvingHost } from './surfacePhysics';
import {
  COUNTERTOP_CATALOG,
  DOOR_PANEL_CATALOG,
  FURNITURE_PANEL_CATALOG,
  PARQUET_CATALOG,
  SKIRTING_TRIM_CATALOG,
  SUPPLIER_SHORT,
  WALL_PANEL_CATALOG,
} from './materialCatalogs';
import {
  ARCHITECTURAL_PAINT_SWATCHES,
  DOOR_KIND_LABELS,
  FLOOR_MATERIAL_LABELS,
  FRAME_COLOR_SWATCHES,
  PASSAGE_STYLE_LABELS,
  ROOM_KIND_LABELS,
  WALL_LABELS,
  WALL_SHORT_LABELS,
  WALL_PATTERN_LABELS,
  WINDOW_KIND_LABELS,
  getMainRoomName,
  getWallLengthM,
  type ArchAdjacentRoom,
  type ArchBeam,
  type ArchColumn,
  type ArchDoor,
  type ArchPlacedObject,
  type ArchRoomProject,
  type ArchSelection,
  type ArchWallZone,
  type ArchWindow,
  type CurtainStyle,
  type DoorKind,
  type FloorMaterialKind,
  type PassageStyle,
  type RoomKind,
  type WallId,
  type WallPattern,
  type WindowKind,
} from './types';

interface Props {
  project: ArchRoomProject;
  selection: NonNullable<ArchSelection>;
  onClose: () => void;
  onSelect: (sel: ArchSelection) => void;
  onUpdateProject: (updater: (prev: ArchRoomProject) => ArchRoomProject) => void;
  onAddWindow: (wall: WallId, kind: WindowKind) => void;
  onAddDoor: (wall: WallId, kind: DoorKind) => void;
  onToggleCove: (wall: WallId) => void;
  onAddWallZone: (wall: WallId, pattern?: WallPattern, colorHex?: string) => void;
  onAddTvOnWall: (wall: WallId) => void;
  onSnapObjectToWall: (objId: string, wall: WallId) => void;
  onNudgeObject?: (objId: string, forwardM: number, rightM: number) => void;
  onNudgeObjectVertical?: (objId: string, deltaYM: number) => void;
  onSetObjectElevation?: (objId: string, targetYM: number) => void;
  onSnapObjectToSurface?: (objId: string) => void;
  dragAxis?: 'xz' | 'y';
  onDragAxisChange?: (axis: 'xz' | 'y') => void;
  onMoveOpeningToWall: (kind: 'window' | 'door' | 'wallZone', id: string, wall: WallId) => void;
  onDuplicateObject: (objId: string) => void;
  onAttachRoom?: (parentRoomId: string, side: WallId, roomKind: RoomKind) => void;
  onDeleteRoom?: (roomId: string) => void;
  onClearRoomFurniture?: (roomId: string) => void;
  onSaveToCatalog?: (obj: ArchPlacedObject, thumbDataUrl?: string) => Promise<boolean>;
  onToast: (msg: string) => void;
}

const WALL_IDS: WallId[] = ['north', 'east', 'south', 'west'];
const WALL_SHORT: Record<WallId, string> = WALL_SHORT_LABELS;

const OBJECT_COLOR_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Beyaz', hex: '#f2f0ea' },
  { name: 'Krem', hex: '#e4dccb' },
  { name: 'Taş Bej', hex: '#bfb4a2' },
  { name: 'Açık Meşe', hex: '#c8a376' },
  { name: 'Ceviz', hex: '#6f4e37' },
  { name: 'Hardal Sarı', hex: '#d8a625' },
  { name: 'Güneş Sarısı', hex: '#eab308' },
  { name: 'Taba / Konyak', hex: '#a86032' },
  { name: 'Kiremit', hex: '#a84f3d' },
  { name: 'Adaçayı Yeşil', hex: '#5f7359' },
  { name: 'Zümrüt Yeşil', hex: '#2e513c' },
  { name: 'Mavi', hex: '#2f6699' },
  { name: 'Lacivert', hex: '#1e3557' },
  { name: 'Gri', hex: '#7c7d80' },
  { name: 'Antrasit', hex: '#2c2e33' },
  { name: 'Siyah', hex: '#161618' },
];

export const SelectionInspector: React.FC<Props> = ({
  project,
  selection,
  onClose,
  onSelect,
  onUpdateProject,
  onAddWindow,
  onAddDoor,
  onToggleCove,
  onAddWallZone,
  onAddTvOnWall,
  onSnapObjectToWall,
  onNudgeObject,
  onNudgeObjectVertical,
  onSetObjectElevation,
  onSnapObjectToSurface,
  dragAxis = 'xz',
  onDragAxisChange,
  onMoveOpeningToWall,
  onDuplicateObject,
  onAttachRoom,
  onDeleteRoom,
  onClearRoomFurniture,
  onSaveToCatalog,
  onToast,
}) => {
  const [savingToCatalog, setSavingToCatalog] = useState(false);
  const [savedIds, setSavedIds] = useState<Record<string, boolean>>({});
  const [nudgeStepCm, setNudgeStepCm] = useState<number>(15);
  const headerBar = (title: string, subtitle: string, onDelete?: () => void) => (
    <div className="px-3.5 py-2.5 border-b border-stone-200 bg-[#faf9f6] flex items-center justify-between gap-2 shrink-0">
      <div className="min-w-0">
        <p className="font-display text-xs font-bold text-stone-950 truncate">{title}</p>
        <p className="text-[10px] font-mono text-stone-500 truncate">{subtitle}</p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="p-1.5 border border-red-200 hover:border-red-600 bg-red-50 text-red-700"
            title="Sil"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 text-stone-500 hover:text-stone-950"
          aria-label="Kapat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );

  // 1) SELECTED WALL -> Paint, pattern, partial wall zones, quick add openings/TV!
  if (selection.type === 'wall') {
    const wall = selection.wall;
    const finish = project.walls[wall];
    const wallLenCm = Math.round(getWallLengthM(wall, project.widthM, project.depthM) * 100);
    const zones = (project.wallZones || []).filter((z) => z.wall === wall);
    const hasCove = project.curtainCoves.some((c) => c.wall === wall);

    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(WALL_LABELS[wall], `${wallLenCm} × ${Math.round(project.ceilingM * 100)} cm · Dokunarak seçildi`)}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          {/* Partial Wall Zone (Duvarın Sadece Bir Kısmını Boya / Kapla!) */}
          <div className="border border-stone-900/20 bg-[#faf9f6] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-1">
              <span className="text-[10px] font-mono uppercase tracking-wider font-bold text-stone-900">
                Duvarın Bir Kısmını Kapla / Boya
              </span>
            </div>
            <p className="text-[11px] text-stone-600 leading-snug">
              Bu duvarın sadece seçtiğin cm aralığına ahşap çıta, mermer, ayna veya farklı boya bölgesi ekle.
            </p>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => onAddWallZone(wall, 'slats', '#b9936c')}
                className="px-2 py-1.5 bg-stone-950 hover:bg-stone-800 text-white text-[10px] font-semibold flex items-center justify-center gap-1"
              >
                <Plus className="w-3 h-3" /> Ahşap Çıta Bölge
              </button>
              <button
                type="button"
                onClick={() => onAddWallZone(wall, 'smooth', '#6f7c6b')}
                className="px-2 py-1.5 border border-stone-950 hover:bg-stone-950 hover:text-white text-stone-950 text-[10px] font-semibold flex items-center justify-center gap-1"
              >
                <Plus className="w-3 h-3" /> Kısmi Boya / Panel
              </button>
            </div>
            {zones.length > 0 && (
              <div className="space-y-1 pt-1 border-t border-stone-200">
                {zones.map((z) => (
                  <button
                    key={z.id}
                    type="button"
                    onClick={() => onSelect({ type: 'wallZone', id: z.id })}
                    className="w-full px-2 py-1 border border-stone-200 hover:border-stone-950 bg-white flex items-center justify-between text-[11px]"
                  >
                    <span className="truncate font-medium">
                      {WALL_PATTERN_LABELS[z.pattern]} ({z.widthCm} cm)
                    </span>
                    <span className="w-3 h-3 border border-black/20 shrink-0" style={{ backgroundColor: z.colorHex }} />
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Full Wall Color & Pattern */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Tüm Duvar Rengi</span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={finish.colorHex}
                  onChange={(e) =>
                    onUpdateProject((p) => ({
                      ...p,
                      walls: { ...p.walls, [wall]: { ...p.walls[wall], colorHex: e.target.value } },
                    }))
                  }
                  className="w-6 h-5 border border-stone-300 cursor-pointer"
                />
                <button
                  type="button"
                  onClick={() => {
                    onUpdateProject((p) => ({
                      ...p,
                      walls: { north: { ...finish }, east: { ...finish }, south: { ...finish }, west: { ...finish } },
                    }));
                    onToast('Bu renk ve kaplama 4 duvara birden uygulandı.');
                  }}
                  className="text-[10px] font-semibold underline text-stone-600 hover:text-stone-950"
                >
                  Tüm Duvarlara
                </button>
              </div>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {ARCHITECTURAL_PAINT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={() =>
                    onUpdateProject((p) => ({
                      ...p,
                      walls: { ...p.walls, [wall]: { ...p.walls[wall], colorHex: sw.hex } },
                    }))
                  }
                  className={`h-6 border ${
                    finish.colorHex.toLowerCase() === sw.hex.toLowerCase()
                      ? 'border-stone-950 ring-1 ring-stone-950'
                      : 'border-stone-300'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>

          {/* 4-Brand Official Wall Panels & AGT Wall Profiles */}
          <div className="space-y-1.5 border-t border-stone-200 pt-3">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              AGT · Kastamonu · Yıldız · Starwood Duvar
            </span>
            {finish.brandLabel && (
              <p className="text-[10px] font-semibold text-stone-800 truncate">{finish.brandLabel}</p>
            )}
            <div className="grid grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-0.5">
              {WALL_PANEL_CATALOG.slice(0, 12).map((wp) => (
                <button
                  key={wp.id}
                  type="button"
                  onClick={() =>
                    onUpdateProject((p) => ({
                      ...p,
                      walls: {
                        ...p.walls,
                        [wall]: {
                          colorHex: wp.hex,
                          pattern: wp.pattern,
                          brandLabel: `${SUPPLIER_SHORT[wp.brand]} ${wp.code} · ${wp.name}`,
                        },
                      },
                    }))
                  }
                  className="px-1.5 py-1 border border-stone-200 hover:border-stone-950 bg-white flex items-center gap-1.5 text-left"
                  title={`${wp.brand} ${wp.series} (${wp.code})`}
                >
                  <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: wp.hex }} />
                  <span className="truncate text-[10px] font-medium">
                    <strong className="font-mono">{wp.code.split(' ')[0]}</strong> {wp.name}
                  </span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Duvar Kaplaması</span>
            <div className="grid grid-cols-2 gap-1">
              {(Object.keys(WALL_PATTERN_LABELS) as WallPattern[]).map((pat) => (
                <button
                  key={pat}
                  type="button"
                  onClick={() =>
                    onUpdateProject((p) => ({
                      ...p,
                      walls: { ...p.walls, [wall]: { ...p.walls[wall], pattern: pat } },
                    }))
                  }
                  className={`px-2 py-1.5 border text-[11px] font-medium text-left truncate ${
                    finish.pattern === pat ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white hover:border-stone-500'
                  }`}
                >
                  {WALL_PATTERN_LABELS[pat]}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Actions Right On This Wall */}
          <div className="border-t border-stone-200 pt-3 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Bu Duvara Hızlı Ekle</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onAddWindow(wall, 'double')}
                className="px-2 py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-[11px] font-semibold"
              >
                + Pencere
              </button>
              <button
                type="button"
                onClick={() => onAddDoor(wall, 'single')}
                className="px-2 py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-[11px] font-semibold"
              >
                + Kapı
              </button>
              <button
                type="button"
                onClick={() => onToggleCove(wall)}
                className={`px-2 py-1.5 border text-[11px] font-semibold ${
                  hasCove ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-300 bg-white hover:border-stone-950'
                }`}
              >
                {hasCove ? '✓ Perde Havuzu' : '+ Perde Havuzu'}
              </button>
              <button
                type="button"
                onClick={() => onAddTvOnWall(wall)}
                className="px-2 py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-[11px] font-semibold"
              >
                + Duvar TV
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2) SELECTED PARTIAL WALL ZONE -> Resize, slide, recolor, swap material (wood slats, marble, mirror, paint...)
  if (selection.type === 'wallZone') {
    const zone = (project.wallZones || []).find((z) => z.id === selection.id);
    if (!zone) return null;
    const wallLenCm = Math.round(getWallLengthM(zone.wall, project.widthM, project.depthM) * 100);
    const ceilCm = Math.round(project.ceilingM * 100);
    const patchZone = (patch: Partial<ArchWallZone>) =>
      onUpdateProject((p) => ({
        ...p,
        wallZones: (p.wallZones || []).map((z) => (z.id === zone.id ? { ...z, ...patch } : z)),
      }));

    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(
          `Duvar Bölgesi · ${WALL_PATTERN_LABELS[zone.pattern]}`,
          `${WALL_LABELS[zone.wall]} · ${zone.widthCm} × ${zone.heightCm} cm`,
          () => {
            onUpdateProject((p) => ({ ...p, wallZones: (p.wallZones || []).filter((z) => z.id !== zone.id) }));
            onSelect({ type: 'wall', wall: zone.wall });
          }
        )}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Başka Duvara Taşı</span>
            <WallCompassPicker
              value={zone.wall}
              onChange={(wId) => onMoveOpeningToWall('wallZone', zone.id, wId)}
              project={project}
              centerLabel="Bölge Konumu"
              compact
            />
          </div>

          <div className="space-y-2">
            <label className="block text-[10px] text-stone-600">
              Soldan Konum: <strong className="font-mono">{Math.round(zone.offsetCm)} cm</strong>
              <input
                type="range"
                min={Math.round(zone.widthCm / 2)}
                max={Math.max(Math.round(zone.widthCm / 2) + 5, wallLenCm - Math.round(zone.widthCm / 2))}
                value={zone.offsetCm}
                onChange={(e) => patchZone({ offsetCm: Number(e.target.value) })}
                className="w-full accent-stone-950"
              />
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <label className="text-[10px] text-stone-600">
                Genişlik
                <NumericInput
                  min={20}
                  max={wallLenCm}
                  step={5}
                  value={zone.widthCm}
                  onChange={(v) => patchZone({ widthCm: v })}
                  className="w-full px-1.5 py-1 border border-stone-300 font-mono text-[11px]"
                />
              </label>
              <label className="text-[10px] text-stone-600">
                Yükseklik
                <NumericInput
                  min={20}
                  max={ceilCm}
                  step={5}
                  value={zone.heightCm}
                  onChange={(v) => patchZone({ heightCm: v })}
                  className="w-full px-1.5 py-1 border border-stone-300 font-mono text-[11px]"
                />
              </label>
              <label className="text-[10px] text-stone-600">
                Yerden Y
                <NumericInput
                  min={0}
                  max={Math.max(0, ceilCm - 20)}
                  step={5}
                  value={zone.bottomCm}
                  onChange={(v) => patchZone({ bottomCm: v })}
                  className="w-full px-1.5 py-1 border border-stone-300 font-mono text-[11px]"
                />
              </label>
            </div>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => patchZone({ bottomCm: 0, heightCm: ceilCm })}
                className="flex-1 py-1 border border-stone-300 hover:border-stone-950 bg-[#faf9f6] text-[10px] font-semibold"
              >
                Tam Tavan Boyu
              </button>
              <button
                type="button"
                onClick={() => patchZone({ bottomCm: 0, heightCm: 115, widthCm: wallLenCm, offsetCm: Math.round(wallLenCm / 2) })}
                className="flex-1 py-1 border border-stone-300 hover:border-stone-950 bg-[#faf9f6] text-[10px] font-semibold"
              >
                Yarım Lambri (115 cm)
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Bölge Kaplaması</span>
            <div className="grid grid-cols-2 gap-1">
              {(Object.keys(WALL_PATTERN_LABELS) as WallPattern[]).map((pat) => (
                <button
                  key={pat}
                  type="button"
                  onClick={() => patchZone({ pattern: pat })}
                  className={`px-2 py-1.5 border text-[11px] font-medium text-left truncate ${
                    zone.pattern === pat ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white hover:border-stone-500'
                  }`}
                >
                  {WALL_PATTERN_LABELS[pat]}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Bölge Rengi</span>
              <input
                type="color"
                value={zone.colorHex}
                onChange={(e) => patchZone({ colorHex: e.target.value })}
                className="w-6 h-5 border border-stone-300 cursor-pointer"
              />
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {ARCHITECTURAL_PAINT_SWATCHES.map((sw) => (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={() => patchZone({ colorHex: sw.hex })}
                  className={`h-6 border ${
                    zone.colorHex.toLowerCase() === sw.hex.toLowerCase()
                      ? 'border-stone-950 ring-1 ring-stone-950'
                      : 'border-stone-300'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 3) SELECTED FLOOR -> Instant floor material, tint & primary room controls
  if (selection.type === 'floor') {
    const mainName = getMainRoomName(project);
    const hasExtraRooms = (project.adjacentRooms?.length || 0) > 0;
    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(
          mainName,
          `${project.widthM.toFixed(1)}×${project.depthM.toFixed(1)} m (${(project.widthM * project.depthM).toFixed(1)} m²)`,
          onDeleteRoom ? () => onDeleteRoom('main') : undefined
        )}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Oda Adı</span>
            <input
              type="text"
              value={mainName}
              onChange={(e) => onUpdateProject((p) => ({ ...p, mainRoomName: e.target.value }))}
              className="w-full px-2 py-1.5 border border-stone-300 bg-[#faf9f6] text-xs font-semibold"
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Zemin Malzemesi</span>
              <input
                type="color"
                value={project.floorTintHex}
                onChange={(e) => onUpdateProject((p) => ({ ...p, floorTintHex: e.target.value }))}
                title="Özel Zemin Rengi"
                className="w-6 h-5 border border-stone-300 cursor-pointer"
              />
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {(Object.keys(FLOOR_MATERIAL_LABELS) as FloorMaterialKind[]).map((fm) => {
                const info = FLOOR_MATERIAL_LABELS[fm];
                const active = project.floorMaterial === fm;
                return (
                  <button
                    key={fm}
                    type="button"
                    onClick={() => onUpdateProject((p) => ({ ...p, floorMaterial: fm, floorTintHex: info.defaultTint }))}
                    className={`px-2.5 py-2 border flex items-center gap-2 text-[11px] font-semibold ${
                      active ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white hover:border-stone-500'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: info.defaultTint }} />
                    <span>{info.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Floorpan · VarioClic · AGT Laminat Parke
            </span>
            {project.floorBrandLabel && (
              <p className="text-[10px] font-semibold text-stone-900 truncate">{project.floorBrandLabel}</p>
            )}
            <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto pr-0.5">
              {PARQUET_CATALOG.slice(0, 12).map((pq) => {
                const active = project.floorBrandLabel?.includes(pq.code);
                return (
                  <button
                    key={pq.id}
                    type="button"
                    onClick={() =>
                      onUpdateProject((p) => ({
                        ...p,
                        floorMaterial: pq.floorMaterial,
                        floorTintHex: pq.hex,
                        floorBrandLabel: `${SUPPLIER_SHORT[pq.brand]} ${pq.series} ${pq.code} · ${pq.name}`,
                      }))
                    }
                    className={`px-1.5 py-1 border flex items-center gap-1.5 text-left ${
                      active ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white hover:border-stone-950'
                    }`}
                    title={`${pq.brand} ${pq.series} (${pq.code})`}
                  >
                    <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: pq.hex }} />
                    <span className="truncate text-[10px]">
                      <strong className="font-mono">{pq.code}</strong> {pq.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Süpürgelik &amp; Köşelik Profili
              </span>
              <div className="flex gap-1">
                {[8, 10, 12, 15].map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    onClick={() => onUpdateProject((p) => ({ ...p, showBaseboard: true, baseboardHeightCm: cm }))}
                    className={`px-1 py-0.5 border font-mono text-[9px] font-semibold ${
                      (project.baseboardHeightCm ?? 10) === cm ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'
                    }`}
                  >
                    {cm}cm
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {SKIRTING_TRIM_CATALOG.slice(0, 8).map((sk) => (
                <button
                  key={sk.id}
                  type="button"
                  onClick={() =>
                    onUpdateProject((p) => ({
                      ...p,
                      showBaseboard: true,
                      baseboardColorHex: sk.hex,
                      baseboardBrandLabel: `${SUPPLIER_SHORT[sk.brand]} ${sk.code} · ${sk.name}`,
                      cornerTrimColorHex: sk.hex,
                      cornerTrimBrandLabel: `${SUPPLIER_SHORT[sk.brand]} ${sk.code} · Köşelik`,
                    }))
                  }
                  className="px-1.5 py-1 border border-stone-200 hover:border-stone-950 bg-white flex items-center gap-1.5 text-left"
                >
                  <span className="w-3 h-3 border border-black/20 shrink-0" style={{ backgroundColor: sk.hex }} />
                  <span className="truncate text-[10px]">
                    <strong className="font-mono">{sk.code}</strong> {sk.name}
                  </span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5 pt-1">
              <label className="flex items-center justify-between border border-stone-200 px-1.5 py-1 bg-[#faf9f6]">
                <span className="text-[9px] text-stone-600">Tavan</span>
                <input
                  type="color"
                  value={project.ceilingColorHex}
                  onChange={(e) => onUpdateProject((p) => ({ ...p, ceilingColorHex: e.target.value }))}
                  className="w-5 h-4 border border-stone-300 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between border border-stone-200 px-1.5 py-1 bg-[#faf9f6]">
                <span className="text-[9px] text-stone-600">Süpürgelik</span>
                <input
                  type="color"
                  value={project.baseboardColorHex}
                  onChange={(e) => onUpdateProject((p) => ({ ...p, baseboardColorHex: e.target.value }))}
                  className="w-5 h-4 border border-stone-300 cursor-pointer"
                />
              </label>
              <label className="flex items-center justify-between border border-stone-200 px-1.5 py-1 bg-[#faf9f6]">
                <span className="text-[9px] text-stone-600">Köşelik</span>
                <input
                  type="color"
                  value={project.cornerTrimColorHex || project.baseboardColorHex}
                  onChange={(e) => onUpdateProject((p) => ({ ...p, showCornerTrim: true, cornerTrimColorHex: e.target.value }))}
                  className="w-5 h-4 border border-stone-300 cursor-pointer"
                />
              </label>
            </div>
          </div>

          {(onClearRoomFurniture || onDeleteRoom) && (
            <div className="border-t border-stone-200 pt-3 space-y-1.5">
              {onClearRoomFurniture && (
                <button
                  type="button"
                  onClick={() => onClearRoomFurniture('main')}
                  className="w-full py-2 border border-stone-300 hover:border-stone-950 bg-white text-stone-800 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Bu Odanın Eşyalarını Temizle</span>
                </button>
              )}
              {onDeleteRoom && (
                <button
                  type="button"
                  onClick={() => onDeleteRoom('main')}
                  className="w-full py-2 border border-red-200 text-red-700 hover:bg-red-50 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{hasExtraRooms ? 'Bu Odayı Sil' : 'Odayı Sıfırla (Boşalt)'}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // 4) SELECTED WINDOW (clicked directly in 3D!)
  if (selection.type === 'window') {
    const win = project.windows.find((w) => w.id === selection.id);
    if (!win) return null;
    const wallLenCm = Math.round(getWallLengthM(win.wall, project.widthM, project.depthM) * 100);
    const patchWin = (patch: Partial<ArchWindow>) =>
      onUpdateProject((p) => ({ ...p, windows: p.windows.map((w) => (w.id === win.id ? { ...w, ...patch } : w)) }));

    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(
          WINDOW_KIND_LABELS[win.kind],
          `${WALL_LABELS[win.wall]} · ${win.widthCm} × ${win.heightCm} cm`,
          () => {
            onUpdateProject((p) => ({ ...p, windows: p.windows.filter((w) => w.id !== win.id) }));
            onClose();
          }
        )}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Pencereyi Başka Duvara Taşı
            </span>
            <WallCompassPicker
              value={win.wall}
              onChange={(wId) => onMoveOpeningToWall('window', win.id, wId)}
              project={project}
              centerLabel="Pencere Duvarı"
              compact
            />
          </div>

          <label className="block space-y-1">
            <span className="text-[10px] font-mono uppercase text-stone-500">Pencere Tipi</span>
            <select
              value={win.kind}
              onChange={(e) => patchWin({ kind: e.target.value as WindowKind })}
              className="w-full px-2 py-1.5 border border-stone-300 bg-white font-semibold text-xs"
            >
              {(Object.keys(WINDOW_KIND_LABELS) as WindowKind[]).map((k) => (
                <option key={k} value={k}>
                  {WINDOW_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-[10px] text-stone-600">
            Soldan Konum: <strong className="font-mono">{Math.round(win.offsetCm)} cm</strong>
            <input
              type="range"
              min={Math.round(win.widthCm * 0.5) + 10}
              max={Math.max(Math.round(win.widthCm * 0.5) + 12, wallLenCm - Math.round(win.widthCm * 0.5) - 10)}
              value={win.offsetCm}
              onChange={(e) => patchWin({ offsetCm: Number(e.target.value) })}
              className="w-full accent-stone-950"
            />
          </label>

          <label className="block text-[10px] text-stone-600">
            Pencere Yüksekliği (Yerden): <strong className="font-mono">{Math.round(win.sillHeightCm)} cm</strong>
            <input
              type="range"
              min={0}
              max={Math.max(10, Math.round(project.ceilingM * 100 - win.heightCm - 10))}
              value={win.sillHeightCm}
              onChange={(e) => patchWin({ sillHeightCm: Number(e.target.value) })}
              className="w-full accent-stone-950"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-stone-600">
              Genişlik (cm)
              <NumericInput
                min={40}
                max={wallLenCm - 20}
                step={5}
                value={win.widthCm}
                onChange={(v) => patchWin({ widthCm: v })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
            <label className="text-[10px] text-stone-600">
              Yükseklik (cm)
              <NumericInput
                min={40}
                max={Math.round(project.ceilingM * 100) - 12}
                step={5}
                value={win.heightCm}
                onChange={(v) => patchWin({ heightCm: v })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-1.5">
              {FRAME_COLOR_SWATCHES.map((fc) => (
                <button
                  key={fc.hex}
                  type="button"
                  title={fc.name}
                  onClick={() => patchWin({ frameColorHex: fc.hex })}
                  className={`w-5 h-5 border ${win.frameColorHex === fc.hex ? 'border-stone-950 ring-1 ring-stone-950' : 'border-stone-300'}`}
                  style={{ backgroundColor: fc.hex }}
                />
              ))}
            </div>
            <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
              <input
                type="checkbox"
                checked={win.hasSill}
                onChange={(e) => patchWin({ hasSill: e.target.checked })}
                className="accent-stone-950"
              />
              <span>Denizlik</span>
            </label>
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-2">
            <span className="text-[10px] font-mono uppercase text-stone-500">Perde</span>
            <div className="flex gap-1.5">
              <select
                value={win.curtainStyle}
                onChange={(e) => patchWin({ curtainStyle: e.target.value as CurtainStyle })}
                className="flex-1 px-2 py-1.5 border border-stone-300 bg-white text-[11px] font-semibold"
              >
                <option value="none">Perde Yok</option>
                <option value="sheer_and_drape">Tül + Fon Perde</option>
                <option value="sheer_only">Sadece Tül</option>
                <option value="roman_blind">Stor Perde</option>
              </select>
              {win.curtainStyle !== 'none' && (
                <input
                  type="color"
                  value={win.curtainColorHex}
                  onChange={(e) => patchWin({ curtainColorHex: e.target.value })}
                  className="w-7 h-7 border border-stone-300 cursor-pointer"
                />
              )}
            </div>
            {win.curtainStyle !== 'none' && (
              <label className="block text-[10px] text-stone-600">
                Perde Açıklığı: <strong className="font-mono">{Math.round(win.curtainOpenRatio * 100)}%</strong>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={win.curtainOpenRatio}
                  onChange={(e) => patchWin({ curtainOpenRatio: Number(e.target.value) })}
                  className="w-full accent-stone-950"
                />
              </label>
            )}
          </div>
        </div>
      </div>
    );
  }

  // 5) SELECTED DOOR (clicked directly in 3D!)
  if (selection.type === 'door') {
    const door = project.doors.find((d) => d.id === selection.id);
    if (!door) return null;
    const wallLenCm = Math.round(getWallLengthM(door.wall, project.widthM, project.depthM) * 100);
    const patchDoor = (patch: Partial<ArchDoor>) =>
      onUpdateProject((p) => ({ ...p, doors: p.doors.map((d) => (d.id === door.id ? { ...d, ...patch } : d)) }));

    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(
          DOOR_KIND_LABELS[door.kind],
          `${WALL_LABELS[door.wall]} · ${door.widthCm} × ${door.heightCm} cm`,
          () => {
            onUpdateProject((p) => ({ ...p, doors: p.doors.filter((d) => d.id !== door.id) }));
            onClose();
          }
        )}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Kapıyı Başka Duvara Taşı
            </span>
            <WallCompassPicker
              value={door.wall}
              onChange={(wId) => onMoveOpeningToWall('door', door.id, wId)}
              project={project}
              centerLabel="Kapı Duvarı"
              compact
            />
          </div>

          <select
            value={door.kind}
            onChange={(e) => patchDoor({ kind: e.target.value as DoorKind })}
            className="w-full px-2 py-1.5 border border-stone-300 bg-white font-semibold text-xs"
          >
            {(Object.keys(DOOR_KIND_LABELS) as DoorKind[]).map((k) => (
              <option key={k} value={k}>
                {DOOR_KIND_LABELS[k]}
              </option>
            ))}
          </select>

          {door.kind !== 'archway' && (
            <div className="space-y-1.5">
              {door.kind !== 'sliding' && (
                <div className="grid grid-cols-2 border border-stone-300 bg-white">
                  <button
                    type="button"
                    onClick={() => patchDoor({ swing: 'inward' })}
                    className={`py-1.5 text-[11px] font-semibold ${door.swing === 'inward' ? 'bg-stone-950 text-white' : 'text-stone-700'}`}
                  >
                    İçeri Açılır
                  </button>
                  <button
                    type="button"
                    onClick={() => patchDoor({ swing: 'outward' })}
                    className={`py-1.5 text-[11px] font-semibold ${door.swing === 'outward' ? 'bg-stone-950 text-white' : 'text-stone-700'}`}
                  >
                    Dışarı Açılır
                  </button>
                </div>
              )}
              {door.kind !== 'double' && (
                <div className="grid grid-cols-2 border border-stone-300 bg-white">
                  <button
                    type="button"
                    onClick={() => patchDoor({ hinge: 'left' })}
                    className={`py-1.5 text-[11px] font-semibold ${door.hinge === 'left' ? 'bg-stone-950 text-white' : 'text-stone-700'}`}
                  >
                    Sol Menteşe
                  </button>
                  <button
                    type="button"
                    onClick={() => patchDoor({ hinge: 'right' })}
                    className={`py-1.5 text-[11px] font-semibold ${door.hinge === 'right' ? 'bg-stone-950 text-white' : 'text-stone-700'}`}
                  >
                    Sağ Menteşe
                  </button>
                </div>
              )}
              <label className="block text-[10px] text-stone-600 pt-1">
                Açılış Açısı: <strong className="font-mono">{Math.round(door.openAngleDeg)}°</strong>
                <input
                  type="range"
                  min={0}
                  max={110}
                  value={door.openAngleDeg}
                  onChange={(e) => patchDoor({ openAngleDeg: Number(e.target.value) })}
                  className="w-full accent-stone-950"
                />
              </label>
            </div>
          )}

          <label className="block text-[10px] text-stone-600">
            Soldan Konum: <strong className="font-mono">{Math.round(door.offsetCm)} cm</strong>
            <input
              type="range"
              min={Math.round(door.widthCm * 0.5) + 10}
              max={Math.max(Math.round(door.widthCm * 0.5) + 12, wallLenCm - Math.round(door.widthCm * 0.5) - 10)}
              value={door.offsetCm}
              onChange={(e) => patchDoor({ offsetCm: Number(e.target.value) })}
              className="w-full accent-stone-950"
            />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-stone-600">
              Genişlik (cm)
              <NumericInput
                min={70}
                max={260}
                step={5}
                value={door.widthCm}
                onChange={(v) => patchDoor({ widthCm: v })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
            <label className="text-[10px] text-stone-600">
              Kanat Rengi
              <div className="flex items-center gap-1.5 mt-1">
                <input
                  type="color"
                  value={door.colorHex}
                  onChange={(e) => patchDoor({ colorHex: e.target.value })}
                  className="w-7 h-6 border border-stone-300 cursor-pointer"
                />
                <span className="font-mono text-[10px]">{door.colorHex}</span>
              </div>
            </label>
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Doorpan · VarioDor · AGT Kapı Paneli
            </span>
            {door.brandLabel && <p className="text-[10px] font-semibold text-stone-900 truncate">{door.brandLabel}</p>}
            <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto pr-0.5">
              {DOOR_PANEL_CATALOG.map((dp) => {
                const active = door.brandLabel?.includes(dp.code);
                return (
                  <button
                    key={dp.id}
                    type="button"
                    onClick={() =>
                      patchDoor({
                        colorHex: dp.hex,
                        handleColorHex: dp.handleHex,
                        panelStyle: dp.panelStyle,
                        brandLabel: `${SUPPLIER_SHORT[dp.brand]} ${dp.code} · ${dp.name}`,
                      })
                    }
                    className={`px-1.5 py-1 border flex items-center gap-1.5 text-left ${
                      active ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white hover:border-stone-950'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: dp.hex }} />
                    <span className="truncate text-[10px]">
                      <strong className="font-mono">{dp.code}</strong> {dp.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 6) SELECTED COLUMN
  if (selection.type === 'column') {
    const col = project.columns.find((c) => c.id === selection.id);
    if (!col) return null;
    const halfW = Math.round(project.widthM * 50);
    const halfD = Math.round(project.depthM * 50);
    const patchCol = (patch: Partial<ArchColumn>) =>
      onUpdateProject((p) => ({ ...p, columns: p.columns.map((c) => (c.id === col.id ? { ...c, ...patch } : c)) }));

    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(
          col.shape === 'round' ? 'Yuvarlak / Oval Kolon' : 'Kare / Dikdörtgen Kolon',
          `${col.widthCm} × ${col.depthCm} cm`,
          () => {
            onUpdateProject((p) => ({ ...p, columns: p.columns.filter((c) => c.id !== col.id) }));
            onClose();
          }
        )}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
          <div className="grid grid-cols-2 border border-stone-300">
            <button
              type="button"
              onClick={() => patchCol({ shape: 'rect' })}
              className={`py-1.5 text-[11px] font-semibold ${col.shape === 'rect' ? 'bg-stone-950 text-white' : 'bg-white'}`}
            >
              Dikdörtgen
            </button>
            <button
              type="button"
              onClick={() => patchCol({ shape: 'round' })}
              className={`py-1.5 text-[11px] font-semibold ${col.shape === 'round' ? 'bg-stone-950 text-white' : 'bg-white'}`}
            >
              Yuvarlak / Oval
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-stone-600">
              En (cm)
              <NumericInput
                min={15}
                max={160}
                step={5}
                value={col.widthCm}
                onChange={(v) => patchCol({ widthCm: v })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
            <label className="text-[10px] text-stone-600">
              Derinlik (cm)
              <NumericInput
                min={15}
                max={160}
                step={5}
                value={col.depthCm}
                onChange={(v) => patchCol({ depthCm: v })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
          </div>
          <label className="block text-[10px] text-stone-600">
            X Konum: <strong className="font-mono">{col.xCm} cm</strong>
            <input
              type="range"
              min={-halfW + 15}
              max={halfW - 15}
              value={col.xCm}
              onChange={(e) => patchCol({ xCm: Number(e.target.value) })}
              className="w-full accent-stone-950"
            />
          </label>
          <label className="block text-[10px] text-stone-600">
            Z Konum: <strong className="font-mono">{col.zCm} cm</strong>
            <input
              type="range"
              min={-halfD + 15}
              max={halfD - 15}
              value={col.zCm}
              onChange={(e) => patchCol({ zCm: Number(e.target.value) })}
              className="w-full accent-stone-950"
            />
          </label>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[10px] text-stone-600">Kolon Rengi</span>
            <input
              type="color"
              value={col.colorHex}
              onChange={(e) => patchCol({ colorHex: e.target.value })}
              className="w-7 h-6 border border-stone-300 cursor-pointer"
            />
          </div>
        </div>
      </div>
    );
  }

  // 7) SELECTED BEAM
  if (selection.type === 'beam') {
    const beam = project.beams.find((b) => b.id === selection.id);
    if (!beam) return null;
    const spanHalf = Math.round((beam.axis === 'x' ? project.depthM : project.widthM) * 50);
    const patchBeam = (patch: Partial<ArchBeam>) =>
      onUpdateProject((p) => ({ ...p, beams: p.beams.map((b) => (b.id === beam.id ? { ...b, ...patch } : b)) }));

    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(
          beam.axis === 'x' ? 'Yatay Tavan Kirişi' : 'Dikey Tavan Kirişi',
          `${beam.widthCm} × ${beam.dropCm} cm sarkma`,
          () => {
            onUpdateProject((p) => ({ ...p, beams: p.beams.filter((b) => b.id !== beam.id) }));
            onClose();
          }
        )}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
          <label className="block text-[10px] text-stone-600">
            Konum: <strong className="font-mono">{beam.positionCm} cm</strong>
            <input
              type="range"
              min={-spanHalf + 15}
              max={spanHalf - 15}
              value={beam.positionCm}
              onChange={(e) => patchBeam({ positionCm: Number(e.target.value) })}
              className="w-full accent-stone-950"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-stone-600">
              Genişlik (cm)
              <NumericInput
                min={15}
                max={80}
                step={5}
                value={beam.widthCm}
                onChange={(v) => patchBeam({ widthCm: v })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
            <label className="text-[10px] text-stone-600">
              Sarkma (cm)
              <NumericInput
                min={10}
                max={80}
                step={5}
                value={beam.dropCm}
                onChange={(v) => patchBeam({ dropCm: v })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
          </div>
          <div className="flex items-center justify-between pt-1">
            <span className="text-[10px] text-stone-600">Kiriş Rengi</span>
            <input
              type="color"
              value={beam.colorHex}
              onChange={(e) => patchBeam({ colorHex: e.target.value })}
              className="w-7 h-6 border border-stone-300 cursor-pointer"
            />
          </div>
        </div>
      </div>
    );
  }

  // 7.5) SELECTED ADJACENT ROOM (Sims-style connected room)
  if (selection.type === 'adjacentRoom') {
    const room = (project.adjacentRooms || []).find((r) => r.id === selection.id);
    if (!room) return null;

    const patchRoom = (patch: Partial<ArchAdjacentRoom>) =>
      onUpdateProject((p) => ({
        ...p,
        adjacentRooms: (p.adjacentRooms || []).map((r) => {
          if (r.id !== room.id) return r;
          let nextCx = patch.centerXM ?? r.centerXM;
          let nextCz = patch.centerZM ?? r.centerZM;
          if (typeof patch.widthM === 'number' && patch.widthM !== r.widthM) {
            const dw = patch.widthM - r.widthM;
            if (r.attachedSide === 'east') nextCx = Number((r.centerXM + dw * 0.5).toFixed(2));
            else if (r.attachedSide === 'west') nextCx = Number((r.centerXM - dw * 0.5).toFixed(2));
          }
          if (typeof patch.depthM === 'number' && patch.depthM !== r.depthM) {
            const dd = patch.depthM - r.depthM;
            if (r.attachedSide === 'south') nextCz = Number((r.centerZM + dd * 0.5).toFixed(2));
            else if (r.attachedSide === 'north') nextCz = Number((r.centerZM - dd * 0.5).toFixed(2));
          }
          return { ...r, ...patch, centerXM: nextCx, centerZM: nextCz };
        }),
      }));

    const deleteRoom = () => {
      if (onDeleteRoom) {
        onDeleteRoom(room.id);
        return;
      }
      const minX = room.centerXM - room.widthM * 0.5;
      const maxX = room.centerXM + room.widthM * 0.5;
      const minZ = room.centerZM - room.depthM * 0.5;
      const maxZ = room.centerZM + room.depthM * 0.5;
      onUpdateProject((p) => ({
        ...p,
        adjacentRooms: (p.adjacentRooms || []).filter((r) => r.id !== room.id),
        objects: p.objects.filter((o) => !(o.x >= minX && o.x <= maxX && o.z >= minZ && o.z <= maxZ)),
      }));
      onClose();
      onToast(`${room.name} kaldırıldı.`);
    };

    const areaM2 = (room.widthM * room.depthM).toFixed(1);

    return (
      <div className="flex flex-col h-full text-xs">
        {headerBar(room.name, `${ROOM_KIND_LABELS[room.roomKind]} · ${room.widthM.toFixed(1)}×${room.depthM.toFixed(1)} m (${areaM2} m²)`, deleteRoom)}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
          <div className="space-y-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Oda Adı &amp; Ölçüleri</span>
            <input
              type="text"
              value={room.name}
              onChange={(e) => patchRoom({ name: e.target.value })}
              className="w-full px-2 py-1.5 border border-stone-300 bg-[#faf9f6] text-xs font-semibold"
            />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-[10px] text-stone-600">
                En (m)
                <NumericInput
                  min={1.4}
                  max={10}
                  step={0.2}
                  decimals={2}
                  value={room.widthM}
                  onChange={(v) => patchRoom({ widthM: v })}
                  className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
                />
              </label>
              <label className="text-[10px] text-stone-600">
                Derinlik (m)
                <NumericInput
                  min={1.4}
                  max={10}
                  step={0.2}
                  decimals={2}
                  value={room.depthM}
                  onChange={(v) => patchRoom({ depthM: v })}
                  className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
                />
              </label>
            </div>
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Bağlantı Geçişi &amp; Pencere</span>
            <div className="grid grid-cols-3 gap-1">
              {(['door', 'open_arch', 'open_wide'] as PassageStyle[]).map((ps) => (
                <button
                  key={ps}
                  type="button"
                  onClick={() => patchRoom({ passageStyle: ps })}
                  className={`py-1.5 px-1 border text-[10px] font-semibold truncate ${
                    room.passageStyle === ps ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white'
                  }`}
                >
                  {PASSAGE_STYLE_LABELS[ps].split(' ')[0]}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[11px] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={room.hasWindow}
                onChange={(e) => patchRoom({ hasWindow: e.target.checked })}
                className="accent-stone-950"
              />
              <span>Dış cephede pencere aç</span>
            </label>
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Zemin Parke / Seramik (10 Marka)
            </span>
            {room.floorBrandLabel && <p className="text-[10px] font-semibold text-stone-900 truncate">{room.floorBrandLabel}</p>}
            <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto pr-0.5">
              {PARQUET_CATALOG.map((pq) => {
                const active = room.floorBrandLabel?.includes(pq.code);
                return (
                  <button
                    key={pq.id}
                    type="button"
                    onClick={() => {
                      patchRoom({
                        floorMaterial: pq.floorMaterial,
                        floorTintHex: pq.hex,
                        floorBrandLabel: `${SUPPLIER_SHORT[pq.brand]} ${pq.code} · ${pq.name}`,
                      });
                      onToast(`${room.name} zemini: ${pq.name}`);
                    }}
                    className={`px-1.5 py-1 border flex items-center gap-1.5 text-left ${
                      active ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white hover:border-stone-950'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: pq.hex }} />
                    <span className="truncate text-[10px]">{pq.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="border-t border-stone-200 pt-3 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Duvar Boya / Panel (Filli · Jotun · VitrA · AGT)
            </span>
            {room.wallBrandLabel && <p className="text-[10px] font-semibold text-stone-900 truncate">{room.wallBrandLabel}</p>}
            <div className="grid grid-cols-2 gap-1 max-h-40 overflow-y-auto pr-0.5">
              {WALL_PANEL_CATALOG.map((wp) => {
                const active = room.wallBrandLabel?.includes(wp.code);
                return (
                  <button
                    key={wp.id}
                    type="button"
                    onClick={() => {
                      patchRoom({
                        wallColorHex: wp.hex,
                        wallPattern: wp.pattern,
                        wallBrandLabel: `${SUPPLIER_SHORT[wp.brand]} ${wp.code} · ${wp.name}`,
                      });
                      onToast(`${room.name} duvarı: ${wp.name}`);
                    }}
                    className={`px-1.5 py-1 border flex items-center gap-1.5 text-left ${
                      active ? 'border-stone-950 bg-stone-950 text-white' : 'border-stone-200 bg-white hover:border-stone-950'
                    }`}
                  >
                    <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: wp.hex }} />
                    <span className="truncate text-[10px]">{wp.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {onAttachRoom && (
            <div className="border-t border-stone-200 pt-3 space-y-1.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Bu Odanın Yanına Oda Bağla
              </span>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    { kind: 'bedroom' as RoomKind, lbl: '+ Yatak Odası' },
                    { kind: 'bathroom' as RoomKind, lbl: '+ Banyo / WC' },
                    { kind: 'kitchen' as RoomKind, lbl: '+ Mutfak' },
                    { kind: 'balcony' as RoomKind, lbl: '+ Balkon' },
                  ]
                ).map((btn) => (
                  <button
                    key={btn.kind}
                    type="button"
                    onClick={() => onAttachRoom(room.id, room.attachedSide, btn.kind)}
                    className="py-1.5 px-2 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white text-[10px] font-semibold transition"
                  >
                    {btn.lbl}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="border-t border-stone-200 pt-3 space-y-1.5">
            {onClearRoomFurniture && (
              <button
                type="button"
                onClick={() => onClearRoomFurniture(room.id)}
                className="w-full py-2 border border-stone-300 hover:border-stone-950 bg-white text-stone-800 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Bu Odanın Eşyalarını Temizle</span>
              </button>
            )}
            <button
              type="button"
              onClick={deleteRoom}
              className="w-full py-2 border border-red-200 text-red-700 hover:bg-red-50 font-semibold text-[11px] flex items-center justify-center gap-1.5 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Bu Odayı Sil</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 8) SELECTED 3D OBJECT (TV, Fireplace, Sofa, Wardrobe, Chandelier, etc.)
  const obj = project.objects.find((o) => o.id === selection.id);
  if (!obj) return null;

  const { extX, extZ } = getWorldAABBSpan(obj.rot, obj.widthM * 0.5, obj.depthM * 0.5);
  const clrLeft = Math.max(0, Math.round((obj.x - extX + project.widthM * 0.5) * 100));
  const clrRight = Math.max(0, Math.round((project.widthM * 0.5 - (obj.x + extX)) * 100));
  const clrNorth = Math.max(0, Math.round((obj.z - extZ + project.depthM * 0.5) * 100));
  const lockedParent = obj.lockedParentId ? project.objects.find((o) => o.id === obj.lockedParentId) || null : null;
  const shelvingHostBelow = findOpenShelvingAt(project, obj, obj.x, obj.z);
  const supportBelow = findSupportUnderObject(project, obj, obj.x, obj.z, obj.y, undefined, false);
  const candidateParent = lockedParent || shelvingHostBelow || supportBelow?.host || null;
  const baseFloorY = getBaseFloorYAt(project, obj, obj.x, obj.z, obj.y);
  const elevCm = Math.round(obj.y * 100);

  const patchObj = (patch: Partial<ArchPlacedObject>) =>
    onUpdateProject((p) => ({
      ...p,
      objects: p.objects.map((o) => {
        if (o.id !== obj.id) return o;
        const next = { ...o, ...patch };
        next.dimensionsCm = `${Math.round(next.widthM * 100)} × ${Math.round(next.depthM * 100)} × ${Math.round(
          next.heightM * 100
        )} cm`;
        return next;
      }),
    }));

  return (
    <div className="flex flex-col h-full text-xs">
      {headerBar(obj.name, `${obj.dimensionsCm} · Sol ${clrLeft} · Üst ${clrNorth} cm`, () => {
        onUpdateProject((p) => ({ ...p, objects: p.objects.filter((o) => o.id !== obj.id) }));
        onClose();
      })}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
        {/* Exact cm dimensions + elevation Y */}
        <div className="space-y-2">
          <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Ölçü &amp; Yükseklik (cm)</span>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-[10px] text-stone-600">
              En (cm)
              <NumericInput
                min={20}
                max={600}
                step={5}
                value={Math.round(obj.widthM * 100)}
                onChange={(v) => patchObj({ widthM: v / 100 })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
            <label className="text-[10px] text-stone-600">
              Derinlik (cm)
              <NumericInput
                min={3}
                max={500}
                step={5}
                value={Math.round(obj.depthM * 100)}
                onChange={(v) => patchObj({ depthM: v / 100 })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
            <label className="text-[10px] text-stone-600">
              Yükseklik (cm)
              <NumericInput
                min={2}
                max={450}
                step={5}
                value={Math.round(obj.heightM * 100)}
                onChange={(v) => patchObj({ heightM: v / 100 })}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
            <label className="text-[10px] text-stone-600">
              Yerden Y (cm)
              <NumericInput
                min={0}
                max={Math.round(Math.max(0.05, project.ceilingM - obj.heightM) * 100)}
                step={5}
                value={elevCm}
                onChange={(v) => (onSetObjectElevation ? onSetObjectElevation(obj.id, v / 100) : patchObj({ y: v / 100 }))}
                className="w-full px-2 py-1 border border-stone-300 font-mono text-xs"
              />
            </label>
          </div>
          <p className="text-[10px] font-mono text-stone-500">
            Duvar boşlukları: Sol {clrLeft} cm · Sağ {clrRight} cm · Üst {clrNorth} cm
          </p>
          <p className="text-[10px] font-mono text-stone-600">
            Alt yüzey:{' '}
            {shelvingHostBelow ? (
              <strong className="text-stone-900">{shelvingHostBelow.name} (iç raf)</strong>
            ) : supportBelow ? (
              <strong className="text-stone-900">{supportBelow.host.name} üstü</strong>
            ) : (
              <span>Zemin ({Math.round(baseFloorY * 100)} cm)</span>
            )}{' '}
            · Yükseklik: <strong className="text-stone-900">{elevCm} cm</strong>
          </p>
        </div>

        {/* Position Nudge (Horizontal X/Z + Vertical Y + Direct 3D Drag Axis Toggle) */}
        {onNudgeObject && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Konum (Yatay &amp; Yükseklik)
              </span>
              <div className="flex gap-1">
                {[5, 15, 30].map((cm) => (
                  <button
                    key={cm}
                    type="button"
                    onClick={() => setNudgeStepCm(cm)}
                    className={`px-1.5 py-0.5 border font-mono text-[9px] font-semibold transition ${
                      nudgeStepCm === cm
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-200 bg-white text-stone-600 hover:border-stone-500'
                    }`}
                  >
                    {cm}cm
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-4 gap-1">
              <button
                type="button"
                onClick={() => onNudgeObject(obj.id, 0, -nudgeStepCm / 100)}
                className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white flex items-center justify-center gap-0.5 text-[10px] font-semibold transition"
                title={`Sola kaydır (${nudgeStepCm} cm)`}
              >
                <ArrowLeft className="w-3 h-3" />
                <span>Sol</span>
              </button>
              <button
                type="button"
                onClick={() => onNudgeObject(obj.id, nudgeStepCm / 100, 0)}
                className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white flex items-center justify-center gap-0.5 text-[10px] font-semibold transition"
                title={`İleri it (${nudgeStepCm} cm)`}
              >
                <ArrowUp className="w-3 h-3" />
                <span>İleri</span>
              </button>
              <button
                type="button"
                onClick={() => onNudgeObject(obj.id, -nudgeStepCm / 100, 0)}
                className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white flex items-center justify-center gap-0.5 text-[10px] font-semibold transition"
                title={`Geri çek (${nudgeStepCm} cm)`}
              >
                <ArrowDown className="w-3 h-3" />
                <span>Geri</span>
              </button>
              <button
                type="button"
                onClick={() => onNudgeObject(obj.id, 0, nudgeStepCm / 100)}
                className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white flex items-center justify-center gap-0.5 text-[10px] font-semibold transition"
                title={`Sağa kaydır (${nudgeStepCm} cm)`}
              >
                <ArrowRight className="w-3 h-3" />
                <span>Sağ</span>
              </button>
            </div>

            {/* Vertical Elevation Controls (Yukarı / Aşağı / Yüzeye Oturt) */}
            {onNudgeObjectVertical && (
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  onClick={() => onNudgeObjectVertical(obj.id, nudgeStepCm / 100)}
                  className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white flex items-center justify-center gap-1 text-[10px] font-semibold transition"
                  title={`Yukarı kaldır (${nudgeStepCm} cm)`}
                >
                  <ArrowUp className="w-3 h-3" />
                  <span>Yukarı</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNudgeObjectVertical(obj.id, -nudgeStepCm / 100)}
                  className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-white flex items-center justify-center gap-1 text-[10px] font-semibold transition"
                  title={`Aşağı indir (${nudgeStepCm} cm) — altındaki eşyanın üstünde durur`}
                >
                  <ArrowDown className="w-3 h-3" />
                  <span>Aşağı</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSnapObjectToSurface?.(obj.id)}
                  className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-[#faf9f6] flex items-center justify-center gap-1 text-[10px] font-semibold transition whitespace-nowrap"
                  title={supportBelow ? `${supportBelow.host.name} üstüne oturt` : 'Zemine sıfır indir'}
                >
                  <ArrowDownToLine className="w-3 h-3 shrink-0" />
                  <span>{supportBelow ? 'Üste Oturt' : 'Zemine İndir'}</span>
                </button>
              </div>
            )}

            {/* Direct 3D Canvas Drag Axis Selector */}
            {onDragAxisChange && (
              <div className="pt-0.5 space-y-1">
                <div className="grid grid-cols-2 border border-stone-300">
                  <button
                    type="button"
                    onClick={() => onDragAxisChange('xz')}
                    className={`py-1.5 flex items-center justify-center gap-1 text-[10px] font-semibold transition ${
                      dragAxis === 'xz' ? 'bg-stone-950 text-white' : 'bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <Move className="w-3 h-3" />
                    <span>Yatay Sürükle</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDragAxisChange('y')}
                    className={`py-1.5 flex items-center justify-center gap-1 text-[10px] font-semibold transition ${
                      dragAxis === 'y' ? 'bg-stone-950 text-white' : 'bg-white text-stone-700 hover:bg-stone-50'
                    }`}
                  >
                    <ArrowUpDown className="w-3 h-3" />
                    <span>Yukarı / Aşağı Sürükle</span>
                  </button>
                </div>
                <p className="text-[10px] text-stone-500">
                  Açık kitaplık/raf içine sürükleyebilir; yastık/lambayı yatağa ve masaya oturtabilirsiniz.
                </p>
              </div>
            )}

            {/* Parent-Child Lock ("İçinde Kilitle / Serbest Bırak") + Collision Boundary Override */}
            <div className="pt-1 border-t border-stone-100 space-y-1.5">
              {lockedParent ? (
                <div className="flex items-center justify-between gap-1.5 bg-stone-950 text-white px-2 py-1.5">
                  <span className="text-[10px] font-semibold truncate flex items-center gap-1">
                    <Lock className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {isOpenShelvingHost(lockedParent) ? 'İçinde' : 'Üstünde'} kilitli: {lockedParent.name}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      patchObj({ lockedParentId: undefined });
                      onToast(`${obj.name} serbest bırakıldı — dışarı çıkarabilirsiniz.`);
                    }}
                    className="px-2 py-0.5 bg-white text-stone-950 hover:bg-stone-200 text-[10px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 transition"
                  >
                    <Unlock className="w-2.5 h-2.5" />
                    <span>Serbest Bırak</span>
                  </button>
                </div>
              ) : (
                candidateParent && (
                  <button
                    type="button"
                    onClick={() => {
                      patchObj({ lockedParentId: candidateParent.id });
                      onToast(
                        `${obj.name}, ${candidateParent.name} ${
                          isOpenShelvingHost(candidateParent) ? 'içinde' : 'üstünde'
                        } kilitlendi — birlikte taşınır, dışarı çıkmaz.`
                      );
                    }}
                    className="w-full py-1.5 px-2 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-[#faf9f6] flex items-center justify-center gap-1.5 text-[10px] font-semibold transition"
                  >
                    <Lock className="w-3 h-3 shrink-0" />
                    <span className="truncate">
                      {candidateParent.name} {isOpenShelvingHost(candidateParent) ? 'İçinde' : 'Üstünde'} Kilitle
                    </span>
                  </button>
                )
              )}

              <div className="grid grid-cols-2 border border-stone-300">
                <button
                  type="button"
                  onClick={() => patchObj({ allowOverlap: false })}
                  className={`py-1 text-[10px] font-semibold transition ${
                    !obj.allowOverlap ? 'bg-stone-950 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                  title="Mobilyalar birbirinin içine/altına geçmez; yastık ve raf yuvaları otomatik çalışır"
                >
                  Sınır: Korumalı
                </button>
                <button
                  type="button"
                  onClick={() => patchObj({ allowOverlap: true })}
                  className={`py-1 text-[10px] font-semibold transition ${
                    obj.allowOverlap ? 'bg-stone-950 text-white' : 'bg-white text-stone-600 hover:bg-stone-50'
                  }`}
                  title="Özel iç içe geçme için bu ürünün çakışma sınırını kaldır"
                >
                  Sınır: Serbest (İç İçe)
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Rotate & Duplicate */}
        <div className="space-y-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Yön &amp; İşlem</span>
          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              onClick={() => patchObj({ rot: obj.rot - Math.PI / 12 })}
              className="py-1.5 border border-stone-300 hover:border-stone-950 bg-white flex items-center justify-center"
              title="-15°"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => patchObj({ rot: obj.rot + Math.PI / 12 })}
              className="py-1.5 border border-stone-300 hover:border-stone-950 bg-white flex items-center justify-center"
              title="+15°"
            >
              <RotateCw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => patchObj({ rot: obj.rot + Math.PI / 2 })}
              className="py-1.5 border border-stone-300 hover:border-stone-950 bg-white font-mono text-[11px] font-bold"
            >
              90°
            </button>
            <button
              type="button"
              onClick={() => onDuplicateObject(obj.id)}
              className="py-1.5 border border-stone-300 hover:border-stone-950 bg-white flex items-center justify-center"
              title="Çoğalt"
            >
              <CopyPlus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Floor Level quick-switcher when 2-story mezzanine is active */}
        {project.mezzanine?.enabled && (
          <div className="space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Kat Seçimi (2 Katlı Loft)</span>
            <div className="grid grid-cols-2 gap-1">
              <button
                type="button"
                onClick={() => patchObj({ y: 0, floorLevel: 0 })}
                className={`py-1.5 border text-[10px] font-semibold transition ${
                  obj.y < (project.mezzanine.heightM || 2.0) * 0.65
                    ? 'border-stone-950 bg-stone-950 text-white'
                    : 'border-stone-300 bg-white text-stone-800 hover:border-stone-950'
                }`}
              >
                1. Kat (Zemin · 0 cm)
              </button>
              <button
                type="button"
                onClick={() => patchObj({ y: project.mezzanine?.heightM || 2.05, floorLevel: 1 })}
                className={`py-1.5 border text-[10px] font-semibold transition ${
                  obj.y >= (project.mezzanine.heightM || 2.0) * 0.65
                    ? 'border-stone-950 bg-stone-950 text-white'
                    : 'border-stone-300 bg-white text-stone-800 hover:border-stone-950'
                }`}
              >
                2. Kat ({Math.round((project.mezzanine?.heightM || 2.05) * 100)} cm)
              </button>
            </div>
          </div>
        )}

        {/* Snap to Wall */}
        <div className="space-y-1.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">Duvara Sıfır Yasla</span>
          <div className="grid grid-cols-4 gap-1">
            {WALL_IDS.map((wId) => (
              <button
                key={wId}
                type="button"
                onClick={() => onSnapObjectToWall(obj.id, wId)}
                title={WALL_LABELS[wId]}
                className="py-1.5 border border-stone-300 hover:border-stone-950 hover:bg-stone-950 hover:text-white bg-[#faf9f6] text-[10px] font-semibold transition"
              >
                {WALL_SHORT[wId]}
              </button>
            ))}
          </div>
        </div>

        {/* Live Material / Color Editor for EVERY 3D object (Instant Pinterest, Parametric, Catalog GLB, RunPod GLB!) */}
        <div className="border-t border-stone-200 pt-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Ürün Rengini Değiştir
            </span>
            {!obj.parametricKind && obj.tintHex && (
              <button
                type="button"
                onClick={() => patchObj({ tintHex: undefined })}
                className="text-[10px] font-semibold underline text-stone-600 hover:text-stone-950"
              >
                Orijinal Renk
              </button>
            )}
          </div>

          <div className="grid grid-cols-8 gap-1">
            {OBJECT_COLOR_SWATCHES.map((sw) => {
              const current = (obj.parametricKind ? obj.parametricColorHex || '' : obj.tintHex || '').toLowerCase();
              const active = current === sw.hex.toLowerCase();
              return (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={() =>
                    obj.parametricKind
                      ? patchObj({ parametricColorHex: sw.hex })
                      : patchObj({ tintHex: sw.hex })
                  }
                  className={`h-6 border transition ${
                    active ? 'border-stone-950 ring-1 ring-stone-950 scale-105' : 'border-stone-300 hover:border-stone-700'
                  }`}
                  style={{ backgroundColor: sw.hex }}
                />
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex items-center justify-between border border-stone-200 px-2 py-1.5 bg-[#faf9f6] cursor-pointer">
              <span className="text-[10px] text-stone-700 font-medium">Özel Ana Renk</span>
              <input
                type="color"
                value={(obj.parametricKind ? obj.parametricColorHex : obj.tintHex) || '#d8a625'}
                onChange={(e) =>
                  obj.parametricKind
                    ? patchObj({ parametricColorHex: e.target.value })
                    : patchObj({ tintHex: e.target.value })
                }
                className="w-6 h-5 border border-stone-300 cursor-pointer"
              />
            </label>
            {obj.parametricKind ? (
              <label className="flex items-center justify-between border border-stone-200 px-2 py-1.5 bg-[#faf9f6] cursor-pointer">
                <span className="text-[10px] text-stone-700 font-medium">Ayak / Detay</span>
                <input
                  type="color"
                  value={obj.parametricAccentHex || '#272624'}
                  onChange={(e) => patchObj({ parametricAccentHex: e.target.value })}
                  className="w-6 h-5 border border-stone-300 cursor-pointer"
                />
              </label>
            ) : (
              <div className="flex items-center justify-center border border-stone-200 px-2 py-1.5 bg-[#faf9f6] text-[10px] text-stone-500">
                3B Mesh Tonlama
              </div>
            )}
          </div>

          {/* Official 4-Brand Supplier Panel / Countertop Swatches right in Object Inspector */}
          <div className="pt-2 border-t border-stone-200 space-y-1.5">
            <span className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              {obj.parametricKind === 'kitchen_counter'
                ? 'Technotop · AGT · Starwood Laminat Tezgah'
                : 'Kastamonu · Yıldız · Starwood · AGT Kartela'}
            </span>
            {obj.materialBrandLabel && (
              <p className="text-[10px] font-semibold text-stone-900 truncate">{obj.materialBrandLabel}</p>
            )}
            <div className="grid grid-cols-2 gap-1 max-h-36 overflow-y-auto pr-0.5">
              {obj.parametricKind === 'kitchen_counter'
                ? COUNTERTOP_CATALOG.map((ct) => (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() =>
                        patchObj({
                          parametricColorHex: ct.hex,
                          countertopSurface: ct.surfaceKind,
                          parametricAccentHex: ct.recommendedCabinetHex,
                          materialBrandLabel: `${SUPPLIER_SHORT[ct.brand]} ${ct.code} · ${ct.name}`,
                        })
                      }
                      className="px-1.5 py-1 border border-stone-200 hover:border-stone-950 bg-white flex items-center gap-1.5 text-left"
                    >
                      <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: ct.hex }} />
                      <span className="truncate text-[10px]">
                        <strong className="font-mono">{ct.code}</strong> {ct.name}
                      </span>
                    </button>
                  ))
                : FURNITURE_PANEL_CATALOG.slice(0, 12).map((fp) => (
                    <button
                      key={fp.id}
                      type="button"
                      onClick={() =>
                        obj.parametricKind
                          ? patchObj({
                              parametricColorHex: fp.hex,
                              parametricAccentHex: fp.accentHex,
                              materialBrandLabel: `${SUPPLIER_SHORT[fp.brand]} ${fp.code} · ${fp.name}`,
                            })
                          : patchObj({
                              tintHex: fp.hex,
                              materialBrandLabel: `${SUPPLIER_SHORT[fp.brand]} ${fp.code} · ${fp.name}`,
                            })
                      }
                      className="px-1.5 py-1 border border-stone-200 hover:border-stone-950 bg-white flex items-center gap-1.5 text-left"
                    >
                      <span className="w-3.5 h-3.5 border border-black/20 shrink-0" style={{ backgroundColor: fp.hex }} />
                      <span className="truncate text-[10px]">
                        <strong className="font-mono">{fp.code}</strong> {fp.name}
                      </span>
                    </button>
                  ))}
            </div>
          </div>
        </div>

        {/* Direct Native AR Launch (iPad/iPhone Apple ARKit Quick Look, Android ARCore Scene Viewer, Desktop QR Page) */}
        {obj.glbUrl && (
          <button
            type="button"
            onClick={async () => {
              const env = detectArEnvironment();
              const glb = obj.glbUrl!;
              const staticUsdz =
                glb.startsWith('/models/') && glb.endsWith('.glb') ? glb.replace(/\.glb$/i, '.usdz') : undefined;

              if (env.isInAppBrowser) {
                onToast(
                  `${env.inAppBrowserName || 'Uygulama içi tarayıcı'} AR'ı engelliyor — bağlantıyı ${
                    env.isIOS ? 'Safari' : 'Chrome'
                  } ile açın.`
                );
                return;
              }
              if (env.isIOS) {
                if (staticUsdz) {
                  launchIosQuickLook(staticUsdz, { allowScaling: false, posterUrl: obj.thumbUrl });
                  return;
                }
                onToast('iPad / iPhone ARKit (1:1 USDZ) hazırlanıyor...');
                try {
                  const blobUrl = await exportGlbUrlToUsdzBlobUrl(glb, { tintHex: obj.tintHex });
                  launchIosQuickLook(blobUrl, { allowScaling: false, posterUrl: obj.thumbUrl });
                } catch {
                  onToast('USDZ dönüştürülemedi — ürün sayfasından AR deneyin.');
                }
                return;
              }
              if (env.isAndroid && !glb.startsWith('blob:')) {
                launchAndroidSceneViewer(glb, obj.name, { allowScaling: false });
                return;
              }
              const shareUrl = buildShareUrl({
                productId: obj.productRef?.id || obj.id,
                glbUrl: glb,
                remoteGlbUrl: glb.startsWith('http') ? glb : obj.productRef?.remoteGlbUrl,
                cloudStored: obj.productRef?.cloudStored,
                productName: obj.name,
                dimensionsCm: obj.dimensionsCm,
                mode: 'ar',
                colorHex: obj.tintHex,
              });
              window.open(shareUrl, '_blank', 'noopener,noreferrer');
            }}
            className="w-full py-2 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Gerçek Odada Canlı AR Gör (1:1)</span>
          </button>
        )}

        {/* Prominent 1-Click Remove Action (e.g. "Saksıyı kaldırın!") */}
        <button
          type="button"
          onClick={() => {
            onUpdateProject((p) => ({ ...p, objects: p.objects.filter((o) => o.id !== obj.id) }));
            onToast(`"${obj.name}" odadan kaldırıldı.`);
            onClose();
          }}
          className="w-full py-2 border border-red-200 hover:border-red-700 bg-red-50 hover:bg-red-700 text-red-700 hover:text-white text-[11px] font-semibold flex items-center justify-center gap-1.5 transition"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>Bu Eşyayı Odadan Kaldır</span>
        </button>

        {onSaveToCatalog && (
          <button
            type="button"
            disabled={savingToCatalog}
            onClick={async () => {
              setSavingToCatalog(true);
              try {
                const ok = await onSaveToCatalog(obj, obj.thumbUrl);
                if (ok) setSavedIds((prev) => ({ ...prev, [obj.id]: true }));
              } finally {
                setSavingToCatalog(false);
              }
            }}
            className={`w-full py-2 border font-semibold flex items-center justify-center gap-1.5 transition ${
              savedIds[obj.id]
                ? 'border-emerald-700 bg-emerald-700 text-white'
                : 'border-stone-950 bg-white hover:bg-stone-950 text-stone-950 hover:text-white'
            }`}
          >
            {savingToCatalog ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : savedIds[obj.id] ? (
              <Check className="w-3.5 h-3.5" />
            ) : (
              <BookmarkPlus className="w-3.5 h-3.5" />
            )}
            <span>
              {savedIds[obj.id]
                ? 'Ürün Kataloğuna Kaydedildi'
                : obj.glbUrl
                ? '2K PBR Modeli Kataloğa Kaydet'
                : 'Ürün Kataloğuna Kaydet (.GLB)'}
            </span>
          </button>
        )}

        {obj.glbUrl && (
          <a
            href={
              obj.productRef?.id
                ? `/?urun=${encodeURIComponent(obj.productRef.id)}&mod=ar`
                : `/?glb=${encodeURIComponent(obj.glbUrl)}&name=${encodeURIComponent(obj.name)}&mod=ar`
            }
            target="_blank"
            rel="noreferrer"
            className="w-full py-2 bg-stone-950 hover:bg-stone-800 text-white font-semibold flex items-center justify-center gap-1.5"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>Bu Ürünü Canlı AR&apos;da Aç</span>
          </a>
        )}
      </div>
    </div>
  );
};

// Keep lucide icon imports clean
export const _unusedIcons = { DoorOpen, Layers };
