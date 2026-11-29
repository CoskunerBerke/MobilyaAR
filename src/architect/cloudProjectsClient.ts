import type { ClientProjectRecord } from './clientProjects';
import type { StudioRenderItem } from './RenderStudioModal';
import type { ArchRoomProject } from './types';

export interface StudioOfficeBranding {
  officeName: string;
  phone: string;
  email: string;
  website: string;
  logoDataUrl: string;
}

export interface BudgetQuoteRow {
  id: string;
  group: 'malzeme' | 'mobilya';
  label: string;
  roomName: string;
  qty: number;
  unit: string;
  unitPriceTl: number;
}

export interface PublishedBudgetSummary {
  includeKdv: boolean;
  subtotalTl: number;
  kdvTl: number;
  grandTotalTl: number;
  rows: BudgetQuoteRow[];
}

export interface CloudProjectSummary {
  id: string;
  clientName: string;
  roomTitle: string;
  phone?: string;
  note?: string;
  roomCount: number;
  totalAreaM2: number;
  objectCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublishedClientPresentation {
  version: 1;
  shareId: string;
  createdAt: string;
  title: string;
  clientName: string;
  branding: StudioOfficeBranding | null;
  project: ArchRoomProject;
  renders: Array<{
    id: string;
    label: string;
    roomId: string;
    presetLabel: string;
    createdAt: string;
    renderImageDataUrl: string;
    snapshotDataUrl: string;
  }>;
  budget: PublishedBudgetSummary | null;
}

const BRANDING_STORAGE_KEY = 'mekanar_office_branding_v1';

export function loadStudioOfficeBranding(): StudioOfficeBranding {
  try {
    const raw = localStorage.getItem(BRANDING_STORAGE_KEY);
    if (!raw) return { officeName: '', phone: '', email: '', website: '', logoDataUrl: '' };
    const parsed = JSON.parse(raw);
    return {
      officeName: String(parsed?.officeName || ''),
      phone: String(parsed?.phone || ''),
      email: String(parsed?.email || ''),
      website: String(parsed?.website || ''),
      logoDataUrl: String(parsed?.logoDataUrl || ''),
    };
  } catch {
    return { officeName: '', phone: '', email: '', website: '', logoDataUrl: '' };
  }
}

export function saveStudioOfficeBranding(b: StudioOfficeBranding): void {
  try {
    localStorage.setItem(BRANDING_STORAGE_KEY, JSON.stringify(b));
  } catch {
    /* ignore storage quota */
  }
}

/** Downscales a dataURL image to compact JPEG so multi-room renders upload cleanly under Vercel body limits */
export async function compressDataUrlForShare(dataUrl: string, maxW = 1024, quality = 0.78): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return '';
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxW / Math.max(1, img.width));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const ctx = cv.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(cv.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

export async function fetchCloudProjectList(): Promise<{ configured: boolean; projects: CloudProjectSummary[] }> {
  try {
    const resp = await fetch('/api/projects?action=list', { cache: 'no-store' });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) return { configured: Boolean(data?.configured), projects: [] };
    return {
      configured: Boolean(data.configured),
      projects: Array.isArray(data.projects) ? data.projects : [],
    };
  } catch {
    return { configured: false, projects: [] };
  }
}

export async function fetchCloudProjectRecord(id: string): Promise<ClientProjectRecord | null> {
  try {
    const resp = await fetch(`/api/projects?action=get&id=${encodeURIComponent(id)}`, { cache: 'no-store' });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok || !data.record) return null;
    return data.record as ClientProjectRecord;
  } catch {
    return null;
  }
}

export async function saveCloudProjectRecord(record: ClientProjectRecord): Promise<{ ok: boolean; error?: string }> {
  try {
    const resp = await fetch('/api/projects?action=save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok) return { ok: false, error: data?.error || 'Bulut kaydı başarısız.' };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Ağ hatası.' };
  }
}

export async function deleteCloudProjectRecord(id: string): Promise<boolean> {
  try {
    const resp = await fetch('/api/projects?action=delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    const data = await resp.json().catch(() => null);
    return Boolean(resp.ok && data?.ok);
  } catch {
    return false;
  }
}

export async function publishClientPresentation(params: {
  project: ArchRoomProject;
  clientName?: string | null;
  title?: string;
  branding?: StudioOfficeBranding | null;
  renders: StudioRenderItem[];
  budget?: PublishedBudgetSummary | null;
}): Promise<{ ok: true; shareId: string; shareUrl: string } | { ok: false; error: string }> {
  try {
    // Compress up to 6 most recent renders cleanly so payload stays fast & strictly < 3.5 MB
    const compressedRenders = await Promise.all(
      params.renders.slice(0, 6).map(async (r) => ({
        id: r.id,
        label: r.label,
        roomId: r.roomId,
        presetLabel: r.presetLabel,
        createdAt: r.createdAt,
        renderImageDataUrl: await compressDataUrlForShare(r.renderImageDataUrl, 1080, 0.78),
        snapshotDataUrl: await compressDataUrlForShare(r.snapshotDataUrl, 840, 0.72),
      }))
    );

    const resp = await fetch('/api/projects?action=publishShare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project: params.project,
        clientName: params.clientName || '',
        title: params.title || params.project.projectName || 'Mimari 3B Sunum',
        branding: params.branding || null,
        renders: compressedRenders,
        budget: params.budget || null,
      }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok || !data.shareId) {
      return { ok: false, error: data?.error || `Sunum linki oluşturulamadı (HTTP ${resp.status}).` };
    }
    const origin = typeof window !== 'undefined' && window.location?.origin ? window.location.origin : 'https://mobilya-ar.vercel.app';
    return {
      ok: true,
      shareId: data.shareId,
      shareUrl: `${origin}/sunum/${data.shareId}`,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Sunum linki oluşturulamadı.' };
  }
}

export async function fetchPublishedPresentation(
  shareId: string
): Promise<{ ok: true; share: PublishedClientPresentation } | { ok: false; error: string }> {
  try {
    const resp = await fetch(`/api/projects?action=getShare&id=${encodeURIComponent(shareId)}`, {
      cache: 'no-store',
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data?.ok || !data.share) {
      return { ok: false, error: data?.error || 'Canlı sunum bulunamadı.' };
    }
    return { ok: true, share: data.share as PublishedClientPresentation };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Sunum yüklenemedi.' };
  }
}
