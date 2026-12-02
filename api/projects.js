/**
 * MekanAR Mimari Stüdyo — Cloudflare R2 Bulut Proje Senkronizasyonu & Canlı Müşteri Sunum Linki API'si
 *
 * Mevcut R2 ortam değişkenlerini (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL)
 * doğrudan kullanır — ek servis veya ücret gerektirmez.
 *
 * Uç noktalar:
 *   GET  /api/projects?action=status              -> Bulut R2 aktif mi?
 *   GET  /api/projects?action=list                -> Buluttaki tüm müşteri projeleri indeksi
 *   GET  /api/projects?action=get&id=<id>         -> Tekil müşteri projesinin tam 3B verisi
 *   POST /api/projects?action=save                -> Müşteri projesini buluta kaydet / güncelle
 *   POST /api/projects?action=delete              -> Müşteri projesini buluttan sil
 *   POST /api/projects?action=publishShare        -> Salt-okunur canlı müşteri sunumu (/sunum/<id>) yayınla
 *   GET  /api/projects?action=getShare&id=<id>    -> Canlı müşteri sunum paketini getir
 */

import crypto from 'node:crypto';
import { getStorageEnv, r2SignedFetch } from './storage.js';

const INDEX_KEY = 'projects/index.json';
const MAX_SHARE_BYTES = 3_900_000;
const MAX_PHONE_PHOTO_LEN = 2_800_000;

function getMemoryPhoneStore() {
  if (!globalThis.__mekanarPhoneUploads) {
    globalThis.__mekanarPhoneUploads = new Map();
  }
  return globalThis.__mekanarPhoneUploads;
}

function sanitizeCameraSession(raw) {
  const clean = sanitizeId(raw);
  return /^cam-[a-z0-9_-]{6,36}$/.test(clean) ? clean : '';
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sanitizeId(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
}

async function r2ReadJson(r2, key) {
  const resp = await r2SignedFetch(r2, 'GET', key);
  if (resp.status === 404) return null;
  if (!resp.ok) {
    throw new Error(`R2 okuma hatası (${resp.status})`);
  }
  const text = await resp.text();
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function r2WriteJson(r2, key, obj, cacheControl = 'no-store') {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  if (body.length > MAX_SHARE_BYTES) {
    throw new Error('Paket boyutu sınırı aştı (maks 3.8 MB). Daha az render ile tekrar deneyin.');
  }
  const resp = await r2SignedFetch(r2, 'PUT', key, {
    body,
    contentType: 'application/json; charset=utf-8',
    cacheControl,
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`R2 yazma hatası (${resp.status}): ${errText.slice(0, 120)}`);
  }
}

async function r2Delete(r2, key) {
  const resp = await r2SignedFetch(r2, 'DELETE', key);
  if (!resp.ok && resp.status !== 404) {
    throw new Error(`R2 silme hatası (${resp.status})`);
  }
}

function buildIndexEntry(rec) {
  const p = rec.project || {};
  const adj = Array.isArray(p.adjacentRooms) ? p.adjacentRooms : [];
  let totalAreaM2 = Number(p.widthM || 5) * Number(p.depthM || 4.4);
  for (const r of adj) {
    totalAreaM2 += Number(r.widthM || 3) * Number(r.depthM || 3);
  }
  return {
    id: rec.id,
    clientName: String(rec.clientName || 'Müşteri').slice(0, 120),
    roomTitle: String(rec.roomTitle || 'Proje').slice(0, 120),
    phone: rec.phone ? String(rec.phone).slice(0, 40) : undefined,
    note: rec.note ? String(rec.note).slice(0, 240) : undefined,
    roomCount: 1 + adj.length,
    totalAreaM2: Math.round(totalAreaM2),
    objectCount: Array.isArray(p.objects) ? p.objects.length : 0,
    createdAt: rec.createdAt || new Date().toISOString(),
    updatedAt: rec.updatedAt || new Date().toISOString(),
  };
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = String(req.query?.action || 'status').trim();
  const env = getStorageEnv();
  const r2 = env.provider === 'r2' ? env.r2 : null;

  try {
    if (action === 'status') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({
        ok: true,
        configured: Boolean(r2),
        provider: env.provider,
        providerLabel: env.providerLabel,
      });
    }

    // PC <-> Telefon QR Kamera Fotoğraf Köprüsü (R2 varsa kalıcı bulut, yoksa bellek yedeği)
    if (action === 'uploadPhonePhoto' && req.method === 'POST') {
      res.setHeader('Cache-Control', 'no-store');
      const session = sanitizeCameraSession(req.body?.session || req.query?.session);
      const dataUrl = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl.trim() : '';
      if (!session) {
        return res.status(400).json({ ok: false, error: 'Geçersiz kamera oturum kodu.' });
      }
      if (!/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(dataUrl)) {
        return res.status(400).json({ ok: false, error: 'Geçerli bir fotoğraf verisi gönderilmedi.' });
      }
      if (dataUrl.length > MAX_PHONE_PHOTO_LEN) {
        return res.status(413).json({ ok: false, error: 'Fotoğraf boyutu çok büyük.' });
      }

      const key = `phone-uploads/${session}.json`;
      let existing = null;
      if (r2) {
        existing = await r2ReadJson(r2, key);
      } else {
        existing = getMemoryPhoneStore().get(session) || null;
      }

      const prevPhotos = Array.isArray(existing?.photos) ? existing.photos : [];
      const photoId = `ph-${crypto.randomBytes(4).toString('hex')}`;
      const nextPhotos = [
        ...prevPhotos.slice(-5),
        {
          id: photoId,
          dataUrl,
          uploadedAt: new Date().toISOString(),
        },
      ];
      const payload = {
        version: 1,
        session,
        updatedAt: new Date().toISOString(),
        photos: nextPhotos,
      };

      if (r2) {
        await r2WriteJson(r2, key, payload, 'no-store');
      } else {
        const mem = getMemoryPhoneStore();
        mem.set(session, payload);
        if (mem.size > 40) {
          const oldestKey = mem.keys().next().value;
          if (oldestKey) mem.delete(oldestKey);
        }
      }

      return res.status(200).json({
        ok: true,
        session,
        photoId,
        total: nextPhotos.length,
        storage: r2 ? 'r2' : 'memory',
      });
    }

    if (action === 'pollPhonePhoto' && req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      const session = sanitizeCameraSession(req.query?.session);
      if (!session) {
        return res.status(400).json({ ok: false, error: 'Geçersiz kamera oturum kodu.' });
      }
      const key = `phone-uploads/${session}.json`;
      let existing = null;
      if (r2) {
        existing = await r2ReadJson(r2, key);
      } else {
        existing = getMemoryPhoneStore().get(session) || null;
      }
      const photos = Array.isArray(existing?.photos) ? existing.photos : [];
      return res.status(200).json({
        ok: true,
        session,
        photos,
        updatedAt: existing?.updatedAt || null,
      });
    }

    if (!r2) {
      return res.status(200).json({
        ok: false,
        configured: false,
        error: 'Cloudflare R2 bulut depolama henüz aktif değil.',
      });
    }

    if (action === 'list' && req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      const idx = await r2ReadJson(r2, INDEX_KEY);
      const list = Array.isArray(idx?.projects) ? idx.projects : [];
      return res.status(200).json({ ok: true, configured: true, projects: list });
    }

    if (action === 'get' && req.method === 'GET') {
      res.setHeader('Cache-Control', 'no-store');
      const id = sanitizeId(req.query?.id);
      if (!id) return res.status(400).json({ ok: false, error: 'Proje kimliği eksik.' });
      const rec = await r2ReadJson(r2, `projects/rec-${id}.json`);
      if (!rec) return res.status(404).json({ ok: false, error: 'Bulutta proje bulunamadı.' });
      return res.status(200).json({ ok: true, record: rec });
    }

    if (action === 'save' && req.method === 'POST') {
      const rec = req.body?.record;
      if (!rec || !rec.id || !rec.project) {
        return res.status(400).json({ ok: false, error: 'Geçersiz proje kaydı.' });
      }
      const id = sanitizeId(rec.id);
      if (!id) return res.status(400).json({ ok: false, error: 'Geçersiz proje kimliği.' });

      const cleanRecord = {
        ...rec,
        id,
        updatedAt: new Date().toISOString(),
        createdAt: rec.createdAt || new Date().toISOString(),
      };
      await r2WriteJson(r2, `projects/rec-${id}.json`, cleanRecord);

      const curIndex = await r2ReadJson(r2, INDEX_KEY);
      const curList = Array.isArray(curIndex?.projects) ? curIndex.projects : [];
      const entry = buildIndexEntry(cleanRecord);
      const nextList = [entry, ...curList.filter((item) => item && item.id !== id)].slice(0, 120);
      await r2WriteJson(r2, INDEX_KEY, { version: 1, updatedAt: new Date().toISOString(), projects: nextList });

      return res.status(200).json({ ok: true, id, entry, total: nextList.length });
    }

    if (action === 'delete' && req.method === 'POST') {
      const id = sanitizeId(req.body?.id || req.query?.id);
      if (!id) return res.status(400).json({ ok: false, error: 'Proje kimliği eksik.' });
      await r2Delete(r2, `projects/rec-${id}.json`);
      const curIndex = await r2ReadJson(r2, INDEX_KEY);
      const curList = Array.isArray(curIndex?.projects) ? curIndex.projects : [];
      const nextList = curList.filter((item) => item && item.id !== id);
      await r2WriteJson(r2, INDEX_KEY, { version: 1, updatedAt: new Date().toISOString(), projects: nextList });
      return res.status(200).json({ ok: true, id });
    }

    if (action === 'publishShare' && req.method === 'POST') {
      const { project, clientName, title, branding, renders, budget } = req.body || {};
      if (!project || typeof project.widthM !== 'number') {
        return res.status(400).json({ ok: false, error: 'Paylaşılacak 3B proje bulunamadı.' });
      }
      const shareId = `s-${crypto.randomBytes(5).toString('hex')}`;
      const cleanRenders = Array.isArray(renders)
        ? renders.slice(0, 8).map((r) => ({
            id: String(r.id || ''),
            label: String(r.label || 'Oda'),
            roomId: String(r.roomId || 'main'),
            presetLabel: String(r.presetLabel || 'V-Ray'),
            createdAt: String(r.createdAt || ''),
            renderImageDataUrl: typeof r.renderImageDataUrl === 'string' ? r.renderImageDataUrl : '',
            snapshotDataUrl: typeof r.snapshotDataUrl === 'string' ? r.snapshotDataUrl : '',
          }))
        : [];

      const payload = {
        version: 1,
        shareId,
        createdAt: new Date().toISOString(),
        title: String(title || project.projectName || 'Mimari 3B Sunum').slice(0, 140),
        clientName: clientName ? String(clientName).slice(0, 120) : '',
        branding: branding
          ? {
              officeName: String(branding.officeName || '').slice(0, 120),
              phone: String(branding.phone || '').slice(0, 50),
              email: String(branding.email || '').slice(0, 100),
              website: String(branding.website || '').slice(0, 120),
              logoDataUrl:
                typeof branding.logoDataUrl === 'string' && branding.logoDataUrl.length < 180_000
                  ? branding.logoDataUrl
                  : '',
            }
          : null,
        project,
        renders: cleanRenders,
        budget: budget || null,
      };

      await r2WriteJson(r2, `shares/${shareId}.json`, payload, 'public, max-age=300');
      return res.status(200).json({
        ok: true,
        shareId,
        sharePath: `/sunum/${shareId}`,
      });
    }

    if (action === 'getShare' && req.method === 'GET') {
      const id = sanitizeId(req.query?.id);
      if (!id) return res.status(400).json({ ok: false, error: 'Sunum kodu geçersiz.' });
      res.setHeader('Cache-Control', 'public, max-age=60');
      const share = await r2ReadJson(r2, `shares/${id}.json`);
      if (!share) return res.status(404).json({ ok: false, error: 'Bu canlı sunum bulunamadı veya süresi doldu.' });
      return res.status(200).json({ ok: true, share });
    }

    return res.status(400).json({ ok: false, error: `Bilinmeyen işlem: ${action}` });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Bulut proje servisinde beklenmeyen hata oluştu.',
    });
  }
}
