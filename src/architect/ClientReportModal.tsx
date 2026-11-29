import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Calculator,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Printer,
  QrCode,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { StudioRenderItem } from './RenderStudioModal';
import {
  compressDataUrlForShare,
  loadStudioOfficeBranding,
  publishClientPresentation,
  saveStudioOfficeBranding,
  type BudgetQuoteRow,
  type PublishedBudgetSummary,
  type StudioOfficeBranding,
} from './cloudProjectsClient';
import {
  FLOOR_MATERIAL_LABELS,
  WALL_PATTERN_LABELS,
  getMainRoomName,
  type ArchPlacedObject,
  type ArchRoomProject,
  type FloorMaterialKind,
  type WallPattern,
} from './types';

interface ClientReportModalProps {
  open: boolean;
  project: ArchRoomProject;
  clientName?: string | null;
  renderHistory: StudioRenderItem[];
  onCaptureViewport: () => string | null;
  onClose: () => void;
  onToast: (msg: string) => void;
}

interface RoomMetrajRow {
  no: string;
  id: string;
  name: string;
  widthM: number;
  depthM: number;
  floorM2: number;
  wallNetM2: number;
  perimeterM: number;
  floorLabel: string;
  floorHex: string;
  wallLabel: string;
  wallHex: string;
  cx: number;
  cz: number;
}

function escapeHtml(s: string): string {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatTl(n: number): string {
  return `${Math.round(n || 0).toLocaleString('tr-TR')} ₺`;
}

function resolveRoomForObject(obj: ArchPlacedObject, rooms: RoomMetrajRow[]): string {
  for (const r of rooms) {
    if (
      obj.x >= r.cx - r.widthM * 0.5 - 0.15 &&
      obj.x <= r.cx + r.widthM * 0.5 + 0.15 &&
      obj.z >= r.cz - r.depthM * 0.5 - 0.15 &&
      obj.z <= r.cz + r.depthM * 0.5 + 0.15
    ) {
      return r.name;
    }
  }
  return rooms[0]?.name || 'Ana Salon';
}

function estimateDefaultFurniturePriceTl(obj: ArchPlacedObject): number {
  const k = obj.parametricKind || '';
  if (k === 'kitchen_counter') return Math.round(obj.widthM * 14500);
  if (k === 'kitchen_upper_cabinet') return Math.round(obj.widthM * 8500);
  if (k === 'kitchen_island') return 26000;
  if (k === 'kitchen_pantry' || k === 'wardrobe' || k === 'corner_wardrobe') return 28500;
  if (k === 'built_in_bookcase' || k === 'upper_bookcase') return 18500;
  if (k === 'window_seat_bench') return 16500;
  if (k === 'l_sofa') return 42000;
  if (k === 'sofa') return 29500;
  if (k === 'bed_frame') return 26000;
  if (k === 'bunk_bed') return 24000;
  if (k === 'dining_table') return 18500;
  if (k === 'tv_wall_unit') return 19500;
  if (k === 'fireplace_marble' || k === 'linear_fireplace') return 32000;
  if (k === 'fridge' || k === 'built_in_oven' || k === 'dishwasher' || k === 'washer') return 24500;
  if (k === 'bathroom_vanity' || k === 'shower_cabin' || k === 'bathtub') return 19000;
  if (k === 'armchair' || k === 'hanging_chair') return 12500;
  if (k === 'coffee_table_rect' || k === 'coffee_table_round' || k === 'sideboard' || k === 'dresser' || k === 'desk') return 9800;
  if (k === 'rug_custom') return 6800;
  if (k === 'chandelier' || k === 'floor_lamp') return 5400;
  if (k === 'dining_chair' || k === 'bar_stool' || k === 'office_chair') return 4200;
  if (k === 'throw_pillow' || k === 'decorative_vase' || k === 'book_stack' || k === 'storage_basket') return 950;
  return 4500;
}

function buildFloorPlanSvgString(project: ArchRoomProject, rooms: RoomMetrajRow[]): string {
  let minX = -project.widthM * 0.5;
  let maxX = project.widthM * 0.5;
  let minZ = -project.depthM * 0.5;
  let maxZ = project.depthM * 0.5;

  for (const r of rooms) {
    minX = Math.min(minX, r.cx - r.widthM * 0.5);
    maxX = Math.max(maxX, r.cx + r.widthM * 0.5);
    minZ = Math.min(minZ, r.cz - r.depthM * 0.5);
    maxZ = Math.max(maxZ, r.cz + r.depthM * 0.5);
  }

  const spanX = Math.max(2, maxX - minX);
  const spanZ = Math.max(2, maxZ - minZ);
  const pad = 42;
  const vbW = 680;
  const vbH = Math.max(260, Math.min(420, Math.round((spanZ / spanX) * (vbW - pad * 2) + pad * 2)));
  const scale = Math.min((vbW - pad * 2) / spanX, (vbH - pad * 2) / spanZ);
  const offX = (vbW - spanX * scale) * 0.5;
  const offY = (vbH - spanZ * scale) * 0.5;

  const toX = (wx: number) => offX + (wx - minX) * scale;
  const toY = (wz: number) => offY + (wz - minZ) * scale;

  const parts: string[] = [];
  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vbW} ${vbH}" width="100%" style="display:block;background:#faf9f6;border:1px solid #d6d3d1;">`
  );

  for (let gx = Math.ceil(minX); gx <= Math.floor(maxX); gx++) {
    const x = toX(gx);
    parts.push(`<line x1="${x.toFixed(1)}" y1="${pad - 12}" x2="${x.toFixed(1)}" y2="${vbH - pad + 12}" stroke="#ece9e2" stroke-width="1"/>`);
  }
  for (let gz = Math.ceil(minZ); gz <= Math.floor(maxZ); gz++) {
    const y = toY(gz);
    parts.push(`<line x1="${pad - 12}" y1="${y.toFixed(1)}" x2="${vbW - pad + 12}" y2="${y.toFixed(1)}" stroke="#ece9e2" stroke-width="1"/>`);
  }

  for (const r of rooms) {
    const rx = toX(r.cx - r.widthM * 0.5);
    const ry = toY(r.cz - r.depthM * 0.5);
    const rw = r.widthM * scale;
    const rh = r.depthM * scale;
    parts.push(`<rect x="${rx.toFixed(1)}" y="${ry.toFixed(1)}" width="${rw.toFixed(1)}" height="${rh.toFixed(1)}" fill="#ffffff" stroke="#1c1917" stroke-width="3"/>`);
    parts.push(`<text x="${(rx + rw * 0.5).toFixed(1)}" y="${(ry - 8).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" fill="#57534e">${r.widthM.toFixed(2)} m</text>`);
    parts.push(`<text x="${(rx + rw * 0.5).toFixed(1)}" y="${(ry + 16).toFixed(1)}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="700" fill="#1c1917">${escapeHtml(r.name)}</text>`);
    parts.push(`<text x="${(rx + rw * 0.5).toFixed(1)}" y="${(ry + 29).toFixed(1)}" text-anchor="middle" font-family="ui-monospace,monospace" font-size="9.5" fill="#78716c">${r.floorM2.toFixed(1)} m² · ${r.widthM.toFixed(1)}×${r.depthM.toFixed(1)} m</text>`);
  }

  const mw = project.widthM;
  const md = project.depthM;
  for (const w of project.windows || []) {
    const lenM = w.wall === 'north' || w.wall === 'south' ? mw : md;
    const u = w.offsetCm / 100 - lenM * 0.5;
    const halfW = (w.widthCm / 100) * 0.5;
    if (w.wall === 'north' || w.wall === 'south') {
      const y = toY(w.wall === 'north' ? -md * 0.5 : md * 0.5);
      parts.push(`<line x1="${toX(u - halfW).toFixed(1)}" y1="${y.toFixed(1)}" x2="${toX(u + halfW).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#0284c7" stroke-width="5"/>`);
    } else {
      const x = toX(w.wall === 'west' ? -mw * 0.5 : mw * 0.5);
      parts.push(`<line x1="${x.toFixed(1)}" y1="${toY(u - halfW).toFixed(1)}" x2="${x.toFixed(1)}" y2="${toY(u + halfW).toFixed(1)}" stroke="#0284c7" stroke-width="5"/>`);
    }
  }

  for (const d of project.doors || []) {
    const lenM = d.wall === 'north' || d.wall === 'south' ? mw : md;
    const u = d.offsetCm / 100 - lenM * 0.5;
    const halfW = (d.widthCm / 100) * 0.5;
    if (d.wall === 'north' || d.wall === 'south') {
      const y = toY(d.wall === 'north' ? -md * 0.5 : md * 0.5);
      parts.push(`<line x1="${toX(u - halfW).toFixed(1)}" y1="${y.toFixed(1)}" x2="${toX(u + halfW).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#b45309" stroke-width="5"/>`);
    } else {
      const x = toX(d.wall === 'west' ? -mw * 0.5 : mw * 0.5);
      parts.push(`<line x1="${x.toFixed(1)}" y1="${toY(u - halfW).toFixed(1)}" x2="${x.toFixed(1)}" y2="${toY(u + halfW).toFixed(1)}" stroke="#b45309" stroke-width="5"/>`);
    }
  }

  const planObjs = (project.objects || []).filter((o) => o.mountMode !== 'ceiling');
  planObjs.forEach((obj, idx) => {
    const px = toX(obj.x);
    const py = toY(obj.z);
    const fw = Math.max(10, obj.widthM * scale);
    const fd = Math.max(8, obj.depthM * scale);
    const deg = ((-obj.rot * 180) / Math.PI).toFixed(1);
    const isRug = obj.mountMode === 'rug';
    const fill = isRug ? '#f5f5f4' : '#e7e5e4';
    const stroke = isRug ? '#a8a29e' : '#44403c';
    const dash = isRug ? ' stroke-dasharray="4 3"' : '';
    parts.push(
      `<g transform="translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${deg})">` +
        `<rect x="${(-fw * 0.5).toFixed(1)}" y="${(-fd * 0.5).toFixed(1)}" width="${fw.toFixed(1)}" height="${fd.toFixed(1)}" fill="${fill}" stroke="${stroke}" stroke-width="1.2"${dash}/>` +
        `${
          !isRug
            ? `<text x="0" y="3.5" text-anchor="middle" font-family="ui-monospace,monospace" font-size="8.5" font-weight="700" fill="#1c1917">${String(idx + 1).padStart(2, '0')}</text>`
            : ''
        }` +
        `</g>`
    );
  });

  parts.push(
    `<g transform="translate(${vbW - 34} 32)">` +
      `<circle cx="0" cy="0" r="14" fill="#ffffff" stroke="#1c1917" stroke-width="1.2"/>` +
      `<text x="0" y="4" text-anchor="middle" font-family="ui-monospace,monospace" font-size="10" font-weight="700" fill="#1c1917">K</text>` +
      `</g>`
  );
  parts.push('</svg>');
  return parts.join('');
}

export const ClientReportModal: React.FC<ClientReportModalProps> = ({
  open,
  project,
  clientName,
  renderHistory,
  onCaptureViewport,
  onClose,
  onToast,
}) => {
  const [snap3dUrl, setSnap3dUrl] = useState<string | null>(null);
  const [branding, setBranding] = useState<StudioOfficeBranding>(() => loadStudioOfficeBranding());
  const [activeConfigTab, setActiveConfigTab] = useState<'none' | 'branding' | 'budget' | 'share'>('none');
  const [includeBudget, setIncludeBudget] = useState<boolean>(true);
  const [includeKdv, setIncludeKdv] = useState<boolean>(true);
  const [priceOverrides, setPriceOverrides] = useState<Record<string, number>>({});
  const [publishingShare, setPublishingShare] = useState<boolean>(false);
  const [liveShareUrl, setLiveShareUrl] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState<boolean>(false);
  const qrWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const snap = onCaptureViewport();
    setSnap3dUrl(snap);
  }, [open, onCaptureViewport]);

  const updateBranding = (patch: Partial<StudioOfficeBranding>) => {
    setBranding((prev) => {
      const next = { ...prev, ...patch };
      saveStudioOfficeBranding(next);
      return next;
    });
  };

  const handleLogoUpload = async (file: File | null) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const raw = String(reader.result || '');
      const compact = await compressDataUrlForShare(raw, 360, 0.85);
      updateBranding({ logoDataUrl: compact });
      onToast('Ofis logosu kaydedildi.');
    };
    reader.readAsDataURL(file);
  };

  const rooms = useMemo<RoomMetrajRow[]>(() => {
    const mainWinArea = (project.windows || []).reduce((s, w) => s + (w.widthCm * w.heightCm) / 10000, 0);
    const mainDoorArea = (project.doors || []).reduce((s, d) => s + (d.widthCm * d.heightCm) / 10000, 0);
    const mainPerim = 2 * (project.widthM + project.depthM);
    const mainGrossWall = mainPerim * project.ceilingM;
    const mainWallNet = Math.max(4, mainGrossWall - mainWinArea - mainDoorArea);

    const rows: RoomMetrajRow[] = [
      {
        no: '01',
        id: 'main',
        name: getMainRoomName(project),
        widthM: project.widthM,
        depthM: project.depthM,
        floorM2: project.widthM * project.depthM,
        wallNetM2: mainWallNet,
        perimeterM: mainPerim,
        floorLabel: FLOOR_MATERIAL_LABELS[project.floorMaterial as FloorMaterialKind]?.label || project.floorMaterial,
        floorHex: project.floorTintHex || '#cbb392',
        wallLabel: WALL_PATTERN_LABELS[project.walls.north.pattern as WallPattern] || 'Düz Mat Boya',
        wallHex: project.walls.north.colorHex || '#ecebe7',
        cx: 0,
        cz: 0,
      },
    ];

    (project.adjacentRooms || []).forEach((r, idx) => {
      const perim = 2 * (r.widthM + r.depthM);
      const gross = perim * project.ceilingM;
      const net = Math.max(3, gross - 2.1);
      rows.push({
        no: String(idx + 2).padStart(2, '0'),
        id: r.id,
        name: r.name,
        widthM: r.widthM,
        depthM: r.depthM,
        floorM2: r.widthM * r.depthM,
        wallNetM2: net,
        perimeterM: perim,
        floorLabel: FLOOR_MATERIAL_LABELS[r.floorMaterial as FloorMaterialKind]?.label || r.floorMaterial,
        floorHex: r.floorTintHex || '#cbb392',
        wallLabel: WALL_PATTERN_LABELS[r.wallPattern as WallPattern] || 'Düz Mat Boya',
        wallHex: r.wallColorHex || '#ecebe7',
        cx: r.centerXM,
        cz: r.centerZM,
      });
    });
    return rows;
  }, [project]);

  const totals = useMemo(() => {
    const floorM2 = rooms.reduce((s, r) => s + r.floorM2, 0);
    const wallNetM2 = rooms.reduce((s, r) => s + r.wallNetM2, 0);
    const perimeterM = Math.round(rooms.reduce((s, r) => s + r.perimeterM, 0));
    const paintLiters = Math.max(2, Math.ceil(wallNetM2 / 4.5));
    const parquetOrderM2 = Number((floorM2 * 1.1).toFixed(1));
    const wallZonesM2 = Number(
      (project.wallZones || [])
        .reduce((s, z) => s + (z.widthCm / 100) * (z.heightCm / 100), 0)
        .toFixed(1)
    );
    return { floorM2, wallNetM2, perimeterM, paintLiters, parquetOrderM2, wallZonesM2 };
  }, [rooms, project.wallZones]);

  // Unique latest V-Ray render per room/label (so all 3 rooms appear neatly without duplicates!)
  const reportRenders = useMemo(() => {
    const seen = new Set<string>();
    const list: StudioRenderItem[] = [];
    for (const r of renderHistory) {
      const key = `${r.roomId}:${r.label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(r);
      if (list.length >= 8) break;
    }
    return list;
  }, [renderHistory]);

  // Auto-built editable budget quote rows (Materials + Grouped Furniture)
  const budgetRows = useMemo<BudgetQuoteRow[]>(() => {
    const rows: BudgetQuoteRow[] = [
      {
        id: 'mat-parquet',
        group: 'malzeme',
        label: 'Zemin Kaplama / Laminat Parke (+%10 Fire)',
        roomName: 'Tüm Odalar',
        qty: totals.parquetOrderM2,
        unit: 'm²',
        unitPriceTl: priceOverrides['mat-parquet'] ?? 780,
      },
      {
        id: 'mat-paint',
        group: 'malzeme',
        label: 'İç Cephe Duvar Boyası (2 Kat + Astar)',
        roomName: 'Tüm Odalar',
        qty: totals.paintLiters,
        unit: 'L',
        unitPriceTl: priceOverrides['mat-paint'] ?? 420,
      },
      {
        id: 'mat-skirting',
        group: 'malzeme',
        label: 'Süpürgelik & Köşelik Profili',
        roomName: 'Tüm Odalar',
        qty: totals.perimeterM,
        unit: 'mtül',
        unitPriceTl: priceOverrides['mat-skirting'] ?? 195,
      },
    ];
    if (totals.wallZonesM2 > 0) {
      rows.push({
        id: 'mat-wallzones',
        group: 'malzeme',
        label: 'Özel Duvar Paneli / Ahşap Çıta / Taş Kaplama',
        roomName: getMainRoomName(project),
        qty: totals.wallZonesM2,
        unit: 'm²',
        unitPriceTl: priceOverrides['mat-wallzones'] ?? 1650,
      });
    }

    // Group identical furniture by (room + name) for clean executive offer rows
    const grouped = new Map<string, { obj: ArchPlacedObject; roomName: string; qty: number }>();
    for (const o of project.objects || []) {
      const rn = resolveRoomForObject(o, rooms);
      const gk = `${rn}::${o.name}`;
      const ex = grouped.get(gk);
      if (ex) ex.qty++;
      else grouped.set(gk, { obj: o, roomName: rn, qty: 1 });
    }
    grouped.forEach(({ obj, roomName, qty }, gk) => {
      const id = `furn-${gk}`;
      rows.push({
        id,
        group: 'mobilya',
        label: obj.name,
        roomName,
        qty,
        unit: 'Adet',
        unitPriceTl: priceOverrides[id] ?? estimateDefaultFurniturePriceTl(obj),
      });
    });
    return rows;
  }, [totals, project, rooms, priceOverrides]);

  const budgetSummary = useMemo<PublishedBudgetSummary>(() => {
    const subtotalTl = budgetRows.reduce((s, r) => s + r.qty * r.unitPriceTl, 0);
    const kdvTl = includeKdv ? subtotalTl * 0.2 : 0;
    const grandTotalTl = subtotalTl + kdvTl;
    return { includeKdv, subtotalTl, kdvTl, grandTotalTl, rows: budgetRows };
  }, [budgetRows, includeKdv]);

  const qrTargetUrl = useMemo(() => {
    if (liveShareUrl) return liveShareUrl;
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}/#katalog`;
    }
    return 'https://mobilya-ar.vercel.app/#katalog';
  }, [liveShareUrl]);

  const floorPlanSvg = useMemo(() => buildFloorPlanSvgString(project, rooms), [project, rooms]);

  const dateLabel = useMemo(
    () =>
      new Date().toLocaleDateString('tr-TR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }),
    []
  );

  const projectTitle = clientName
    ? `${clientName} · ${project.projectName || 'Mimari Tasarım'}`
    : project.projectName || 'Mimari Tasarım Projesi';

  const handlePublishLiveLink = async () => {
    if (publishingShare) return;
    setPublishingShare(true);
    try {
      const res = await publishClientPresentation({
        project,
        clientName,
        title: projectTitle,
        branding: branding.officeName || branding.logoDataUrl || branding.phone ? branding : null,
        renders: reportRenders,
        budget: includeBudget ? budgetSummary : null,
      });
      if (!res.ok) {
        onToast(res.error);
        return;
      }
      setLiveShareUrl(res.shareUrl);
      setActiveConfigTab('share');
      try {
        await navigator.clipboard.writeText(res.shareUrl);
        setCopiedShare(true);
        setTimeout(() => setCopiedShare(false), 3000);
        onToast('Canlı 3B Müşteri Sunum Linki oluşturuldu ve panoya kopyalandı!');
      } catch {
        onToast('Canlı 3B Müşteri Sunum Linki oluşturuldu!');
      }
    } finally {
      setPublishingShare(false);
    }
  };

  const buildStandaloneHtml = () => {
    const qrSvgHtml = qrWrapRef.current?.querySelector('svg')?.outerHTML || '';
    const officeHeaderHtml = branding.officeName || branding.logoDataUrl
      ? `<div style="display:flex;align-items:center;gap:12px;margin-bottom:6px;">
          ${branding.logoDataUrl ? `<img src="${branding.logoDataUrl}" alt="Ofis Logosu" style="height:38px;max-width:120px;object-fit:contain;"/>` : ''}
          <div>
            ${branding.officeName ? `<div style="font-size:13px;font-weight:800;color:#1c1917;">${escapeHtml(branding.officeName)}</div>` : ''}
            <div style="font-size:10px;color:#57534e;">${[branding.phone, branding.email, branding.website].filter(Boolean).map(escapeHtml).join(' · ')}</div>
          </div>
        </div>`
      : '';

    const roomRowsHtml = rooms
      .map(
        (r) => `
        <tr>
          <td style="font-family:monospace;color:#78716c;">${escapeHtml(r.no)}</td>
          <td style="font-weight:700;">${escapeHtml(r.name)}</td>
          <td style="font-family:monospace;">${r.widthM.toFixed(1)} × ${r.depthM.toFixed(1)} m</td>
          <td style="font-family:monospace;font-weight:700;">${r.floorM2.toFixed(1)} m²</td>
          <td style="font-family:monospace;font-weight:700;">${r.wallNetM2.toFixed(1)} m²</td>
          <td><span style="display:inline-block;width:10px;height:10px;border:1px solid #a8a29e;background:${escapeHtml(r.floorHex)};vertical-align:middle;margin-right:5px;"></span>${escapeHtml(r.floorLabel)}</td>
          <td><span style="display:inline-block;width:10px;height:10px;border:1px solid #a8a29e;background:${escapeHtml(r.wallHex)};vertical-align:middle;margin-right:5px;"></span>${escapeHtml(r.wallLabel)} (${escapeHtml(r.wallHex.toUpperCase())})</td>
        </tr>`
      )
      .join('');

    const itemRowsHtml = (project.objects || [])
      .map(
        (o, idx) => `
        <tr>
          <td style="font-family:monospace;color:#78716c;">${String(idx + 1).padStart(2, '0')}</td>
          <td style="font-weight:600;">${escapeHtml(o.name)}</td>
          <td>${escapeHtml(o.category || 'Mobilya')}</td>
          <td>${escapeHtml(resolveRoomForObject(o, rooms))}</td>
          <td style="font-family:monospace;">${Math.round(o.widthM * 100)} × ${Math.round(o.depthM * 100)} × ${Math.round(o.heightM * 100)} cm</td>
          <td>${o.glbUrl ? 'Yüksek Detay 3B' : 'Mimari 3B'}</td>
        </tr>`
      )
      .join('');

    const visualsHtml =
      reportRenders.length > 0
        ? `<h2>V-Ray Fotogerçekçi Oda Renderları (${reportRenders.length} Görsel)</h2>
           <div style="display:grid;grid-template-columns:${reportRenders.length === 1 ? '1fr' : '1fr 1fr'};gap:12px;margin-top:8px;">
             ${reportRenders
               .map(
                 (r, i) => `
               <div style="border:1px solid #d6d3d1;background:#faf9f6;page-break-inside:avoid;">
                 <img src="${r.renderImageDataUrl}" alt="${escapeHtml(r.label)}" style="width:100%;height:${reportRenders.length === 1 ? '320px' : '220px'};object-fit:cover;display:block;"/>
                 <div style="padding:6px 10px;font-size:10px;font-family:monospace;color:#57534e;border-top:1px solid #e7e5e4;display:flex;justify-content:space-between;">
                   <span>${String(i + 1).padStart(2, '0')} · ${escapeHtml(r.label.toUpperCase())}</span>
                   <span>${escapeHtml(r.presetLabel)}</span>
                 </div>
               </div>`
               )
               .join('')}
           </div>`
        : snap3dUrl
        ? `<div style="border:1px solid #d6d3d1;background:#faf9f6;margin-top:12px;">
            <img src="${snap3dUrl}" alt="3B Sahne" style="width:100%;max-height:320px;object-fit:cover;display:block;"/>
            <div style="padding:6px 10px;font-size:10px;font-family:monospace;color:#57534e;border-top:1px solid #e7e5e4;">01 · CANLI 3B MİMARİ SAHNE</div>
          </div>`
        : '';

    const budgetHtml = includeBudget
      ? `<h2>04 / Tahmini Malzeme &amp; Mobilya Bütçe Teklifi</h2>
         <table>
           <thead>
             <tr>
               <th>Kalem</th><th>Oda</th><th>Miktar</th><th style="text-align:right;">Birim Fiyat</th><th style="text-align:right;">Tutar</th>
             </tr>
           </thead>
           <tbody>
             ${budgetSummary.rows
               .map(
                 (row) => `
               <tr>
                 <td style="font-weight:600;">${escapeHtml(row.label)}</td>
                 <td>${escapeHtml(row.roomName)}</td>
                 <td style="font-family:monospace;">${row.qty} ${escapeHtml(row.unit)}</td>
                 <td style="font-family:monospace;text-align:right;">${formatTl(row.unitPriceTl)}</td>
                 <td style="font-family:monospace;font-weight:700;text-align:right;">${formatTl(row.qty * row.unitPriceTl)}</td>
               </tr>`
               )
               .join('')}
             <tr style="background:#faf9f6;">
               <td colspan="4" style="text-align:right;font-weight:700;">Ara Toplam</td>
               <td style="font-family:monospace;font-weight:700;text-align:right;">${formatTl(budgetSummary.subtotalTl)}</td>
             </tr>
             ${
               budgetSummary.includeKdv
                 ? `<tr style="background:#faf9f6;">
                     <td colspan="4" style="text-align:right;">KDV (%20)</td>
                     <td style="font-family:monospace;text-align:right;">${formatTl(budgetSummary.kdvTl)}</td>
                   </tr>`
                 : ''
             }
             <tr style="background:#1c1917;color:#ffffff;">
               <td colspan="4" style="text-align:right;font-weight:800;">GENEL TOPLAM</td>
               <td style="font-family:monospace;font-weight:800;text-align:right;">${formatTl(budgetSummary.grandTotalTl)}</td>
             </tr>
           </tbody>
         </table>`
      : '';

    return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(projectTitle)} — Mimari Sunum &amp; Teklif</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Inter', 'Segoe UI', system-ui, sans-serif; color: #1c1917; background: #f5f5f4; line-height: 1.45; }
  .sheet { max-width: 820px; margin: 20px auto; background: #ffffff; border: 1px solid #d6d3d1; padding: 28px 32px; }
  .topbar { display:flex; justify-content:space-between; align-items:flex-end; border-bottom:2px solid #1c1917; padding-bottom:14px; gap:16px; }
  h1 { margin:4px 0 0; font-size:22px; letter-spacing:-0.02em; }
  h2 { margin:22px 0 8px; font-size:12px; font-family:ui-monospace,monospace; text-transform:uppercase; letter-spacing:0.12em; color:#57534e; border-bottom:1px solid #e7e5e4; padding-bottom:5px; }
  .kpis { display:grid; grid-template-columns:repeat(4,1fr); border-top:1px solid #d6d3d1; border-left:1px solid #d6d3d1; margin-top:14px; }
  .kpi { padding:10px 12px; border-right:1px solid #d6d3d1; border-bottom:1px solid #d6d3d1; background:#faf9f6; }
  .kpi .lbl { font-size:10px; color:#78716c; text-transform:uppercase; font-family:ui-monospace,monospace; }
  .kpi .val { font-size:16px; font-weight:800; margin-top:2px; }
  table { width:100%; border-collapse:collapse; font-size:11px; margin-top:6px; }
  th { text-align:left; font-size:10px; text-transform:uppercase; font-family:ui-monospace,monospace; color:#57534e; background:#faf9f6; border:1px solid #d6d3d1; padding:7px 8px; }
  td { border:1px solid #e7e5e4; padding:7px 8px; vertical-align:middle; }
  .footer { margin-top:22px; padding-top:14px; border-top:1px solid #d6d3d1; display:flex; justify-content:space-between; align-items:center; gap:16px; page-break-inside:avoid; }
  .print-bar { max-width:820px; margin:16px auto 0; display:flex; justify-content:flex-end; gap:8px; }
  .print-btn { background:#1c1917; color:#fff; border:none; padding:10px 18px; font-size:12px; font-weight:700; cursor:pointer; }
  @media print {
    body { background: #ffffff; }
    .print-bar { display: none !important; }
    .sheet { margin: 0; border: none; padding: 0; max-width: none; }
    tr { page-break-inside: avoid; }
  }
</style>
</head>
<body>
  <div class="print-bar">
    <button class="print-btn" onclick="window.print()">PDF Olarak Kaydet / Yazdır</button>
  </div>
  <div class="sheet">
    <div class="topbar">
      <div>
        ${officeHeaderHtml}
        <div style="font-family:ui-monospace,monospace;font-size:10px;letter-spacing:0.16em;text-transform:uppercase;color:#78716c;">${escapeHtml(branding.officeName || 'MEKANAR')} · MİMARİ SUNUM &amp; METRAJ RAPORU</div>
        <h1>${escapeHtml(projectTitle)}</h1>
      </div>
      <div style="text-align:right;font-size:11px;color:#57534e;">
        <div><strong>Tarih:</strong> ${escapeHtml(dateLabel)}</div>
        <div><strong>Tavan Yüksekliği:</strong> ${(project.ceilingM * 100).toFixed(0)} cm</div>
        ${includeBudget ? `<div><strong>Tahmini Toplam:</strong> ${formatTl(budgetSummary.grandTotalTl)}</div>` : ''}
      </div>
    </div>

    <div class="kpis">
      <div class="kpi"><div class="lbl">Toplam Alan</div><div class="val">${totals.floorM2.toFixed(1)} m²</div></div>
      <div class="kpi"><div class="lbl">Oda Sayısı</div><div class="val">${rooms.length} Oda</div></div>
      <div class="kpi"><div class="lbl">Tahmini Parke (+%10)</div><div class="val">${totals.parquetOrderM2} m²</div></div>
      <div class="kpi"><div class="lbl">Net Boya / Tahmini</div><div class="val">${totals.wallNetM2.toFixed(0)} m² (~${totals.paintLiters} L)</div></div>
    </div>

    ${visualsHtml}

    <h2>01 / Ölçülü 2D Mimari Kroki</h2>
    ${floorPlanSvg}

    <h2>02 / Oda Bazlı Metraj &amp; Malzeme Özeti</h2>
    <table>
      <thead>
        <tr>
          <th>No</th><th>Oda</th><th>Ölçü</th><th>Zemin</th><th>Net Duvar</th><th>Zemin Malzemesi</th><th>Duvar Kaplama / Boya</th>
        </tr>
      </thead>
      <tbody>${roomRowsHtml}</tbody>
    </table>

    <h2>03 / Mobilya &amp; Aksesuar Ölçü Listesi (${project.objects.length} Parça)</h2>
    <table>
      <thead>
        <tr>
          <th>No</th><th>Eşya Adı</th><th>Kategori</th><th>Oda</th><th>Ölçüler (En × Der × Yük)</th><th>Model</th>
        </tr>
      </thead>
      <tbody>${itemRowsHtml || '<tr><td colspan="6" style="text-align:center;color:#78716c;">Henüz mobilya eklenmedi.</td></tr>'}</tbody>
    </table>

    ${budgetHtml}

    <div class="footer">
      <div style="font-size:11px;color:#57534e;max-width:520px;">
        <div style="font-weight:700;color:#1c1917;margin-bottom:3px;">${escapeHtml(branding.officeName || 'MekanAR Canlı 1:1 AR & Mimari 3B Stüdyo')}</div>
        <div>${
          liveShareUrl
            ? `Yan taraftaki QR kodu telefon kamerasıyla okutarak bu ${rooms.length} odalı evi canlı 3B olarak gezebilir, V-Ray renderları karşılaştırabilir ve mobilyaları kendi odanızda AR ile görebilirsiniz: ${escapeHtml(liveShareUrl)}`
            : 'Bu rapor, gerçek santimetre ölçekli 3B mimari sahneden otomatik hesaplanmıştır. Yan taraftaki QR kodu okutarak mobilyaları telefon kameranızda 1:1 canlı AR ile inceleyebilirsiniz.'
        }</div>
      </div>
      <div style="text-align:center;border:1px solid #d6d3d1;padding:8px;background:#ffffff;">
        ${qrSvgHtml}
        <div style="font-size:9px;font-family:ui-monospace,monospace;margin-top:4px;color:#57534e;">${liveShareUrl ? 'CANLI 3B SUNUM' : 'TELEFONDA AR'}</div>
      </div>
    </div>
  </div>
</body>
</html>`;
  };

  const handlePrintPdf = () => {
    const html = buildStandaloneHtml();
    const w = window.open('', '_blank', 'width=940,height=920');
    if (w) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      w.focus();
      setTimeout(() => {
        try {
          w.print();
        } catch {
          /* user can click print button inside opened window */
        }
      }, 450);
      onToast('A4 PDF yazdırma ekranı açıldı — hedef olarak "PDF olarak kaydet" seçebilirsiniz.');
    } else {
      handleDownloadHtml();
      onToast('Tarayıcı yeni pencereyi engelledi; offline sunum dosyası indirildi.');
    }
  };

  const handleDownloadHtml = () => {
    const html = buildStandaloneHtml();
    const slug = (projectTitle || 'mekanar-sunum')
      .toLowerCase()
      .replace(/[^a-z0-9çğıöşü]+/gi, '-')
      .replace(/^-+|-+$/g, '');
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'mekanar'}-Musteri-Sunumu.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    onToast('Offline Müşteri Sunumu (.HTML) indirildi — WhatsApp veya e-posta ile paylaşabilirsiniz.');
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
      <div className="w-full max-w-6xl max-h-[94dvh] bg-white border border-stone-300 shadow-2xl flex flex-col overflow-hidden text-stone-950">
        {/* Executive Modal Header */}
        <div className="px-4 sm:px-6 py-3 border-b border-stone-200 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-stone-950 text-white flex items-center justify-center shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-stone-500">
                MekanAR · Müşteri Sunumu, Teklif &amp; Canlı 3B Link
              </p>
              <h2 className="text-sm sm:text-base font-bold text-stone-950 truncate">{projectTitle}</h2>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setActiveConfigTab((t) => (t === 'branding' ? 'none' : 'branding'))}
              className={`px-2.5 py-1.5 border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                activeConfigTab === 'branding'
                  ? 'border-stone-950 bg-stone-950 text-white'
                  : 'border-stone-300 hover:border-stone-950 bg-white text-stone-800'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              <span>Ofis Kimliği</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveConfigTab((t) => (t === 'budget' ? 'none' : 'budget'))}
              className={`px-2.5 py-1.5 border text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition ${
                activeConfigTab === 'budget'
                  ? 'border-stone-950 bg-stone-950 text-white'
                  : 'border-stone-300 hover:border-stone-950 bg-white text-stone-800'
              }`}
            >
              <Calculator className="w-3.5 h-3.5" />
              <span>Teklif / Bütçe</span>
            </button>
            <button
              type="button"
              disabled={publishingShare}
              onClick={() => (liveShareUrl ? setActiveConfigTab((t) => (t === 'share' ? 'none' : 'share')) : void handlePublishLiveLink())}
              className="px-3 py-1.5 border border-emerald-700 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap transition"
            >
              {publishingShare ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>{liveShareUrl ? 'Canlı 3B Linki' : 'Canlı 3B Link Oluştur'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadHtml}
              className="px-2.5 py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">.HTML</span>
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="px-3.5 py-1.5 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>PDF Kaydet</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 border border-stone-200 hover:border-stone-950 text-stone-700 hover:text-stone-950 transition"
              aria-label="Kapat"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Collapsible Customization Drawers: Branding / Editable Budget / Live Share Link */}
        {activeConfigTab === 'branding' && (
          <div className="px-4 sm:px-6 py-3.5 border-b border-stone-200 bg-[#faf9f6] grid grid-cols-1 sm:grid-cols-12 gap-3 text-xs shrink-0">
            <div className="sm:col-span-3 space-y-1">
              <span className="text-[10px] font-mono uppercase text-stone-500 block">Ofis / Firma Adı</span>
              <input
                type="text"
                value={branding.officeName}
                onChange={(e) => updateBranding({ officeName: e.target.value })}
                placeholder="Örn: Studio Kuzey İç Mimarlık"
                className="w-full px-2.5 py-1.5 border border-stone-300 bg-white text-xs"
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <span className="text-[10px] font-mono uppercase text-stone-500 block">Telefon</span>
              <input
                type="text"
                value={branding.phone}
                onChange={(e) => updateBranding({ phone: e.target.value })}
                placeholder="05XX XXX XX XX"
                className="w-full px-2.5 py-1.5 border border-stone-300 bg-white text-xs"
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <span className="text-[10px] font-mono uppercase text-stone-500 block">E-posta / Web</span>
              <input
                type="text"
                value={branding.email}
                onChange={(e) => updateBranding({ email: e.target.value })}
                placeholder="info@ofisiniz.com"
                className="w-full px-2.5 py-1.5 border border-stone-300 bg-white text-xs"
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <span className="text-[10px] font-mono uppercase text-stone-500 block">Ofis Logosu</span>
              <div className="flex items-center gap-1.5">
                <label className="flex-1 px-2.5 py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{branding.logoDataUrl ? 'Logo Değiştir' : 'Logo Yükle'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e.target.files?.[0] || null)}
                  />
                </label>
                {branding.logoDataUrl && (
                  <button
                    type="button"
                    onClick={() => updateBranding({ logoDataUrl: '' })}
                    className="p-1.5 border border-red-200 text-red-700 hover:bg-red-50 bg-white"
                    title="Logoyu kaldır"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {activeConfigTab === 'budget' && (
          <div className="px-4 sm:px-6 py-3.5 border-b border-stone-200 bg-[#faf9f6] space-y-2.5 text-xs shrink-0 max-h-60 overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 font-semibold text-stone-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBudget}
                    onChange={(e) => setIncludeBudget(e.target.checked)}
                    className="accent-stone-950"
                  />
                  <span>Rapora Bütçe &amp; Teklif Tablosu Ekle</span>
                </label>
                <label className="flex items-center gap-2 text-stone-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeKdv}
                    onChange={(e) => setIncludeKdv(e.target.checked)}
                    className="accent-stone-950"
                  />
                  <span>KDV (%20) Dahil</span>
                </label>
              </div>
              <span className="font-mono font-extrabold text-sm text-stone-950">
                Genel Toplam: {formatTl(budgetSummary.grandTotalTl)}
              </span>
            </div>

            {includeBudget && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
                {budgetRows.map((row) => (
                  <div
                    key={row.id}
                    className="px-2.5 py-1.5 border border-stone-200 bg-white flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-stone-950 truncate">{row.label}</p>
                      <p className="text-[10px] font-mono text-stone-500">
                        {row.qty} {row.unit} · {row.roomName}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="number"
                        min={0}
                        step={50}
                        value={row.unitPriceTl}
                        onChange={(e) =>
                          setPriceOverrides((prev) => ({
                            ...prev,
                            [row.id]: Math.max(0, Number(e.target.value) || 0),
                          }))
                        }
                        className="w-20 px-1.5 py-1 border border-stone-300 font-mono text-[11px] text-right bg-[#faf9f6] focus:bg-white focus:border-stone-950 focus:outline-none"
                      />
                      <span className="text-[10px] font-mono text-stone-500">₺</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeConfigTab === 'share' && liveShareUrl && (
          <div className="px-4 sm:px-6 py-3 border-b border-emerald-200 bg-emerald-50/70 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-mono uppercase tracking-wider text-emerald-800 font-bold">
                Canlı 3B + V-Ray Müşteri Sunum Linki Hazır (PDF QR Kodu Otomatik Güncellendi)
              </p>
              <p className="font-mono text-xs text-stone-950 truncate mt-0.5">{liveShareUrl}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(liveShareUrl);
                    setCopiedShare(true);
                    setTimeout(() => setCopiedShare(false), 2500);
                    onToast('Canlı sunum linki kopyalandı.');
                  } catch {
                    onToast('Linki yukarıdan seçip kopyalayabilirsiniz.');
                  }
                }}
                className="px-3 py-1.5 bg-stone-950 hover:bg-stone-800 text-white text-[11px] font-bold flex items-center gap-1.5 transition"
              >
                {copiedShare ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedShare ? 'Kopyalandı' : 'Linki Kopyala'}</span>
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${projectTitle} — Canlı 3B ev sunumunuz hazır: ${liveShareUrl}`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3 py-1.5 border border-emerald-700 bg-white hover:bg-emerald-700 hover:text-white text-emerald-800 text-[11px] font-bold transition"
              >
                WhatsApp&apos;tan Gönder
              </a>
              <a
                href={liveShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-[11px] font-semibold flex items-center gap-1 transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Aç</span>
              </a>
            </div>
          </div>
        )}

        {/* Scrollable Live A4 Architectural Sheet Preview */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-[#eceae4] p-3 sm:p-6">
          <div className="max-w-[820px] mx-auto bg-white border border-stone-300 shadow-sm p-5 sm:p-8 space-y-6">
            {/* Sheet Title, Branding & Date */}
            <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b-2 border-stone-950">
              <div className="space-y-1.5">
                {(branding.logoDataUrl || branding.officeName) && (
                  <div className="flex items-center gap-3 pb-1">
                    {branding.logoDataUrl && (
                      <img src={branding.logoDataUrl} alt="Ofis Logosu" className="h-9 max-w-[130px] object-contain" />
                    )}
                    <div>
                      {branding.officeName && (
                        <p className="text-xs font-extrabold text-stone-950">{branding.officeName}</p>
                      )}
                      {(branding.phone || branding.email) && (
                        <p className="text-[10px] text-stone-500">
                          {[branding.phone, branding.email].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </div>
                  </div>
                )}
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-stone-500">
                  MİMARİ SUNUM, METRAJ &amp; TEKLİF DOSYASI
                </p>
                <h3 className="text-xl font-extrabold text-stone-950 tracking-tight">{projectTitle}</h3>
              </div>
              <div className="text-right text-xs text-stone-600 space-y-0.5">
                <p>
                  <strong className="text-stone-900">Tarih:</strong> {dateLabel}
                </p>
                <p>
                  <strong className="text-stone-900">Tavan Yüksekliği:</strong> {Math.round(project.ceilingM * 100)} cm
                </p>
                {includeBudget && (
                  <p>
                    <strong className="text-stone-950">Tahmini Teklif:</strong> {formatTl(budgetSummary.grandTotalTl)}
                  </p>
                )}
              </div>
            </div>

            {/* 4 Architectural KPI Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-l border-stone-300 bg-[#faf9f6]">
              <div className="p-3 border-r border-b border-stone-300">
                <p className="text-[10px] font-mono uppercase text-stone-500">Toplam Alan</p>
                <p className="text-lg font-extrabold text-stone-950">{totals.floorM2.toFixed(1)} m²</p>
              </div>
              <div className="p-3 border-r border-b border-stone-300">
                <p className="text-[10px] font-mono uppercase text-stone-500">Oda Sayısı</p>
                <p className="text-lg font-extrabold text-stone-950">{rooms.length} Oda</p>
              </div>
              <div className="p-3 border-r border-b border-stone-300">
                <p className="text-[10px] font-mono uppercase text-stone-500">Parke Sipariş (+%10)</p>
                <p className="text-lg font-extrabold text-stone-950">{totals.parquetOrderM2} m²</p>
              </div>
              <div className="p-3 border-r border-b border-stone-300">
                <p className="text-[10px] font-mono uppercase text-stone-500">Net Boya Alanı</p>
                <p className="text-lg font-extrabold text-stone-950">
                  {totals.wallNetM2.toFixed(0)} m²{' '}
                  <span className="text-xs font-mono font-normal text-stone-500">(~{totals.paintLiters} L)</span>
                </p>
              </div>
            </div>

            {/* Multi-Room V-Ray Renders Showcase (ALL rendered rooms!) */}
            {reportRenders.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-stone-500 border-b border-stone-200 pb-1">
                  V-Ray Fotogerçekçi Oda Renderları ({reportRenders.length} Görsel)
                </p>
                <div className={`grid grid-cols-1 ${reportRenders.length > 1 ? 'sm:grid-cols-2' : ''} gap-3`}>
                  {reportRenders.map((r, i) => (
                    <div key={r.id} className="border border-stone-300 bg-[#faf9f6]">
                      <img
                        src={r.renderImageDataUrl}
                        alt={r.label}
                        className={`w-full ${reportRenders.length === 1 ? 'h-72' : 'h-52'} object-cover block`}
                      />
                      <div className="px-3 py-1.5 text-[10px] font-mono uppercase text-stone-600 border-t border-stone-200 flex items-center justify-between gap-2">
                        <span className="truncate">
                          {String(i + 1).padStart(2, '0')} · {r.label}
                        </span>
                        <span className="shrink-0">{r.presetLabel}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : snap3dUrl ? (
              <div className="border border-stone-300 bg-[#faf9f6]">
                <img src={snap3dUrl} alt="3B Mimari Sahne" className="w-full h-64 object-cover block" />
                <p className="px-3 py-1.5 text-[10px] font-mono uppercase text-stone-600 border-t border-stone-200">
                  01 · Canlı 3B Mimari Sahne
                </p>
              </div>
            ) : null}

            {/* 01 · Scaled 2D Floor Plan SVG */}
            <div className="space-y-2">
              <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-stone-500 border-b border-stone-200 pb-1">
                01 / Ölçülü 2D Mimari Kroki
              </p>
              <div dangerouslySetInnerHTML={{ __html: floorPlanSvg }} />
            </div>

            {/* 02 · Per-Room Metraj Table */}
            <div className="space-y-2">
              <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-stone-500 border-b border-stone-200 pb-1">
                02 / Oda Bazlı Metraj &amp; Malzeme Özeti
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#faf9f6] text-[10px] font-mono uppercase text-stone-600">
                      <th className="border border-stone-300 px-2.5 py-2 text-left">No</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Oda</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Ölçü</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Zemin</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Net Duvar</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Zemin Malzemesi</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Duvar Boyası</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rooms.map((r) => (
                      <tr key={r.id} className="text-stone-800">
                        <td className="border border-stone-200 px-2.5 py-2 font-mono text-stone-500">{r.no}</td>
                        <td className="border border-stone-200 px-2.5 py-2 font-bold text-stone-950">{r.name}</td>
                        <td className="border border-stone-200 px-2.5 py-2 font-mono whitespace-nowrap">
                          {r.widthM.toFixed(1)}×{r.depthM.toFixed(1)} m
                        </td>
                        <td className="border border-stone-200 px-2.5 py-2 font-mono font-bold whitespace-nowrap">
                          {r.floorM2.toFixed(1)} m²
                        </td>
                        <td className="border border-stone-200 px-2.5 py-2 font-mono font-bold whitespace-nowrap">
                          {r.wallNetM2.toFixed(1)} m²
                        </td>
                        <td className="border border-stone-200 px-2.5 py-2">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 border border-black/20 shrink-0" style={{ backgroundColor: r.floorHex }} />
                            <span>{r.floorLabel}</span>
                          </span>
                        </td>
                        <td className="border border-stone-200 px-2.5 py-2">
                          <span className="inline-flex items-center gap-1.5">
                            <span className="w-3 h-3 border border-black/20 shrink-0" style={{ backgroundColor: r.wallHex }} />
                            <span>
                              {r.wallLabel} <span className="font-mono text-[10px] text-stone-500">{r.wallHex.toUpperCase()}</span>
                            </span>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 03 · Numbered Furniture & Measurements Table */}
            <div className="space-y-2">
              <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-stone-500 border-b border-stone-200 pb-1">
                03 / Mobilya &amp; Aksesuar Listesi ({project.objects.length} Parça)
              </p>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#faf9f6] text-[10px] font-mono uppercase text-stone-600">
                      <th className="border border-stone-300 px-2.5 py-2 text-left">No</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Eşya Adı</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Kategori</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Oda</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Ölçüler (En × Der × Yük)</th>
                      <th className="border border-stone-300 px-2.5 py-2 text-left">Detay</th>
                    </tr>
                  </thead>
                  <tbody>
                    {project.objects.length > 0 ? (
                      project.objects.map((o, idx) => (
                        <tr key={o.id} className="text-stone-800">
                          <td className="border border-stone-200 px-2.5 py-1.5 font-mono text-stone-500">
                            {String(idx + 1).padStart(2, '0')}
                          </td>
                          <td className="border border-stone-200 px-2.5 py-1.5 font-semibold text-stone-950">{o.name}</td>
                          <td className="border border-stone-200 px-2.5 py-1.5 text-stone-600">{o.category || 'Mobilya'}</td>
                          <td className="border border-stone-200 px-2.5 py-1.5 text-stone-600">
                            {resolveRoomForObject(o, rooms)}
                          </td>
                          <td className="border border-stone-200 px-2.5 py-1.5 font-mono whitespace-nowrap">
                            {Math.round(o.widthM * 100)} × {Math.round(o.depthM * 100)} × {Math.round(o.heightM * 100)} cm
                          </td>
                          <td className="border border-stone-200 px-2.5 py-1.5 text-[11px] text-stone-600">
                            {o.glbUrl ? 'Yüksek Detay 3B' : 'Mimari 3B'}
                          </td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="border border-stone-200 px-3 py-4 text-center text-stone-500">
                          Henüz mobilya eklenmedi.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* 04 · Editable Budget & Pricing Quote Table */}
            {includeBudget && (
              <div className="space-y-2">
                <div className="flex items-center justify-between border-b border-stone-200 pb-1">
                  <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-stone-500">
                    04 / Tahmini Malzeme &amp; Mobilya Bütçe Teklifi
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveConfigTab('budget')}
                    className="text-[10px] font-semibold text-stone-700 hover:text-stone-950 underline"
                  >
                    Birim Fiyatları Düzenle
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#faf9f6] text-[10px] font-mono uppercase text-stone-600">
                        <th className="border border-stone-300 px-2.5 py-2 text-left">Kalem</th>
                        <th className="border border-stone-300 px-2.5 py-2 text-left">Oda</th>
                        <th className="border border-stone-300 px-2.5 py-2 text-left">Miktar</th>
                        <th className="border border-stone-300 px-2.5 py-2 text-right">Birim Fiyat</th>
                        <th className="border border-stone-300 px-2.5 py-2 text-right">Tutar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {budgetSummary.rows.map((row) => (
                        <tr key={row.id} className="text-stone-800">
                          <td className="border border-stone-200 px-2.5 py-1.5 font-semibold text-stone-950">{row.label}</td>
                          <td className="border border-stone-200 px-2.5 py-1.5 text-stone-600">{row.roomName}</td>
                          <td className="border border-stone-200 px-2.5 py-1.5 font-mono whitespace-nowrap">
                            {row.qty} {row.unit}
                          </td>
                          <td className="border border-stone-200 px-2.5 py-1.5 font-mono text-right whitespace-nowrap">
                            {formatTl(row.unitPriceTl)}
                          </td>
                          <td className="border border-stone-200 px-2.5 py-1.5 font-mono font-bold text-right whitespace-nowrap">
                            {formatTl(row.qty * row.unitPriceTl)}
                          </td>
                        </tr>
                      ))}
                      <tr className="bg-[#faf9f6]">
                        <td colSpan={4} className="border border-stone-300 px-2.5 py-1.5 text-right font-bold text-stone-800">
                          Ara Toplam
                        </td>
                        <td className="border border-stone-300 px-2.5 py-1.5 font-mono font-bold text-right whitespace-nowrap">
                          {formatTl(budgetSummary.subtotalTl)}
                        </td>
                      </tr>
                      {budgetSummary.includeKdv && (
                        <tr className="bg-[#faf9f6]">
                          <td colSpan={4} className="border border-stone-300 px-2.5 py-1.5 text-right text-stone-600">
                            KDV (%20)
                          </td>
                          <td className="border border-stone-300 px-2.5 py-1.5 font-mono text-right whitespace-nowrap">
                            {formatTl(budgetSummary.kdvTl)}
                          </td>
                        </tr>
                      )}
                      <tr className="bg-stone-950 text-white">
                        <td colSpan={4} className="border border-stone-950 px-2.5 py-2 text-right font-extrabold uppercase tracking-wider">
                          Genel Toplam
                        </td>
                        <td className="border border-stone-950 px-2.5 py-2 font-mono font-extrabold text-right whitespace-nowrap">
                          {formatTl(budgetSummary.grandTotalTl)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Footer with Live 3D / AR QR Code */}
            <div className="pt-4 border-t border-stone-300 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1 max-w-lg">
                <p className="text-xs font-bold text-stone-950 flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{branding.officeName || 'MekanAR Canlı 1:1 AR & Mimari Sunum'}</span>
                </p>
                <p className="text-[11px] text-stone-600 leading-relaxed">
                  {liveShareUrl
                    ? `Sağdaki QR kodu telefon kameranızla okutarak bu ${rooms.length} odalı projeyi canlı 3B gezebilir, V-Ray renderları karşılaştırabilir ve mobilyaları kendi odanızda AR ile görebilirsiniz.`
                    : 'Tüm metrajlar santimetre ölçekli 3B sahneden otomatik hesaplanmıştır. Üstteki "Canlı 3B Link Oluştur" butonuyla müşteriye özel 3B gezinti linki ve QR kodu üretebilirsiniz.'}
                </p>
              </div>
              <div ref={qrWrapRef} className="p-2.5 border border-stone-300 bg-white text-center shrink-0">
                <QRCodeSVG value={qrTargetUrl} size={78} bgColor="#ffffff" fgColor="#1c1917" level="M" />
                <p className="text-[9px] font-mono text-stone-500 mt-1">
                  {liveShareUrl ? 'CANLI 3B SUNUM' : 'TELEFONDA AR'}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
