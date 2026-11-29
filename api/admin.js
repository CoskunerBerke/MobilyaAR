/**
 * MekanAR — Sunucu Taraflı IP Kısıtlamalı & Cihaz Kilitli Yönetici Paneli API'si
 *
 * Güvenlik Katmanları:
 *   1) IP Kısıtlaması (Zorunlu):
 *      - Yalnızca izinli Wi-Fi IP adresleri veya CIDR aralıkları (örn. 176.240.152.6 veya 176.240.152.0/24)
 *        /api/admin ve /admin paneline erişebilir.
 *      - İzinli olmayan tüm IP'lere anında HTTP 403 döner; hiçbir ayar, anahtar veya IP listesi sızdırılmaz.
 *      - Vercel ortam değişkeni ADMIN_ALLOWED_IPS (virgülle ayrılmış) kalıcı acil durum / yönetici listesi olarak
 *        her zaman geçerlidir; ek Wi-Fi IP'leri ise doğrudan /admin panelinden Cloudflare R2 / Vercel Blob'a kaydedilir.
 *   2) Bilgisayar Kilidi (Opsiyonel 1 Tıkla Aktifleşir):
 *      - Aktif edildiğinde tarayıcıya HttpOnly + Secure + SameSite=Strict imzalı cihaz çerezi atanır ve
 *        SHA-256 özeti bulut güvenlik dosyasında saklanır.
 *      - Aynı Wi-Fi'daki başka bir telefon/bilgisayar dahi çerez eşleşmediği için HTTP 403 ile engellenir.
 *      - Acil kurtarma: Vercel ortam değişkenine ADMIN_BYPASS_DEVICE_LOCK=true eklenebilir.
 */

import crypto from 'node:crypto';
import { getStorageEnv, r2SignedFetch } from './storage.js';

const DEVICE_COOKIE_NAME = 'mekanar_admin_device';

function getPrivateSecurityKey(env) {
  const secret = env?.r2?.secretAccessKey || env?.blobToken || 'mekanar-admin-sec';
  const suffix = crypto
    .createHmac('sha256', secret)
    .update('mekanar-admin-security-v1')
    .digest('hex')
    .slice(0, 24);
  return `private/admin-security-${suffix}.json`;
}

// İlk kurulumda otomatik izinli varsayılan IP'ler (Berke'nin mevcut Wi-Fi IP'si + yerel geliştirme)
const BOOTSTRAP_ALLOWED_IPS = [
  { ip: '176.240.152.6', label: 'Ana Wi-Fi (Varsayılan)', addedAt: '2026-11-29T00:00:00.000Z' },
  { ip: '127.0.0.1', label: 'Yerel Bilgisayar (IPv4)', addedAt: '2026-11-29T00:00:00.000Z' },
  { ip: '::1', label: 'Yerel Bilgisayar (IPv6)', addedAt: '2026-11-29T00:00:00.000Z' },
];

function setSecurityHeaders(res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Vary', 'Cookie, X-Vercel-Forwarded-For, X-Forwarded-For');
}

export function normalizeIp(raw) {
  let ip = String(raw || '').trim();
  if (!ip) return '';
  // Virgüllü proxy zincirinden ilk gerçek istemci IP'sini al
  if (ip.includes(',')) {
    ip = ip.split(',')[0].trim();
  }
  // [::1]:3000 -> ::1
  if (ip.startsWith('[')) {
    const end = ip.indexOf(']');
    if (end > 0) ip = ip.slice(1, end);
  }
  // IPv4:port -> IPv4
  if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) {
    ip = ip.split(':')[0];
  }
  // ::ffff:176.240.152.6 -> 176.240.152.6
  if (ip.toLowerCase().startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  return ip.toLowerCase();
}

export function extractClientIp(req) {
  const h = req?.headers || {};
  const candidates = [
    h['x-vercel-forwarded-for'],
    h['cf-connecting-ip'],
    h['x-forwarded-for'],
    h['x-real-ip'],
    req?.socket?.remoteAddress,
  ];
  for (const c of candidates) {
    const norm = normalizeIp(Array.isArray(c) ? c[0] : c);
    if (norm) return norm;
  }
  return '';
}

function ipv4ToUint32(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let out = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    out = (out << 8) | n;
  }
  return out >>> 0;
}

export function isValidIpOrCidr(entry) {
  const s = String(entry || '').trim().toLowerCase();
  if (!s) return false;
  if (s === '::1') return true;
  if (s.includes('/')) {
    const [base, bitsStr] = s.split('/');
    if (!base || !bitsStr || !/^\d{1,2}$/.test(bitsStr)) return false;
    const bits = Number(bitsStr);
    if (ipv4ToUint32(base) === null) return false;
    return bits >= 8 && bits <= 32;
  }
  if (ipv4ToUint32(s) !== null) return true;
  // Basit IPv6 kontrolü
  return /^[0-9a-f:]{2,45}$/.test(s) && s.includes(':');
}

export function matchesIpRule(clientIp, rule) {
  const c = normalizeIp(clientIp);
  const r = String(rule || '').trim().toLowerCase();
  if (!c || !r) return false;
  if (c === r) return true;
  if (r.includes('/')) {
    const [base, bitsStr] = r.split('/');
    const bits = Number(bitsStr);
    const cNum = ipv4ToUint32(c);
    const bNum = ipv4ToUint32(base);
    if (cNum === null || bNum === null || !Number.isInteger(bits) || bits < 0 || bits > 32) {
      return false;
    }
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (cNum & mask) === (bNum & mask);
  }
  return false;
}

function parseEnvAllowedIps() {
  const raw = String(process.env.ADMIN_ALLOWED_IPS || '').trim();
  if (!raw) return [];
  return raw
    .split(/[,\n;]+/)
    .map((s) => s.trim())
    .filter((s) => isValidIpOrCidr(s))
    .map((ip) => ({
      ip: ip.toLowerCase(),
      label: 'Vercel Ortam Değişkeni (ADMIN_ALLOWED_IPS)',
      source: 'env',
      addedAt: '',
    }));
}

function parseCookies(req) {
  const raw = String(req?.headers?.cookie || '');
  const map = {};
  if (!raw) return map;
  for (const pair of raw.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    if (k) {
      try {
        map[k] = decodeURIComponent(v);
      } catch {
        map[k] = v;
      }
    }
  }
  return map;
}

function sha256Hex(str) {
  return crypto.createHash('sha256').update(String(str || ''), 'utf8').digest('hex');
}

function defaultSecurityConfig() {
  return {
    version: 1,
    allowedIps: BOOTSTRAP_ALLOWED_IPS.map((e) => ({ ...e })),
    deviceLockEnabled: false,
    devices: [],
    updatedAt: new Date().toISOString(),
  };
}

async function readSecurityConfig(env) {
  if (!env.configured) {
    return { config: defaultSecurityConfig(), persisted: false };
  }
  const securityKey = getPrivateSecurityKey(env);
  try {
    if (env.provider === 'r2' && env.r2) {
      const r = await r2SignedFetch(env.r2, 'GET', securityKey);
      if (r.status === 404) {
        return { config: defaultSecurityConfig(), persisted: true };
      }
      if (!r.ok) {
        return { config: defaultSecurityConfig(), persisted: false };
      }
      const parsed = await r.json().catch(() => null);
      if (!parsed || !Array.isArray(parsed.allowedIps)) {
        return { config: defaultSecurityConfig(), persisted: true };
      }
      return {
        config: {
          version: 1,
          allowedIps: parsed.allowedIps.filter((x) => x && isValidIpOrCidr(x.ip)),
          deviceLockEnabled: Boolean(parsed.deviceLockEnabled),
          devices: Array.isArray(parsed.devices) ? parsed.devices : [],
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        },
        persisted: true,
      };
    }

    if (env.provider === 'vercel-blob') {
      const { list } = await import('@vercel/blob');
      const found = await list({ prefix: securityKey, token: env.blobToken });
      const exact = found.blobs.find((b) => b.pathname === securityKey) || found.blobs[0];
      if (!exact) return { config: defaultSecurityConfig(), persisted: true };
      const r = await fetch(`${exact.url}?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) return { config: defaultSecurityConfig(), persisted: false };
      const parsed = await r.json().catch(() => null);
      if (!parsed || !Array.isArray(parsed.allowedIps)) {
        return { config: defaultSecurityConfig(), persisted: true };
      }
      return {
        config: {
          version: 1,
          allowedIps: parsed.allowedIps.filter((x) => x && isValidIpOrCidr(x.ip)),
          deviceLockEnabled: Boolean(parsed.deviceLockEnabled),
          devices: Array.isArray(parsed.devices) ? parsed.devices : [],
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        },
        persisted: true,
      };
    }
  } catch {
    return { config: defaultSecurityConfig(), persisted: false };
  }
  return { config: defaultSecurityConfig(), persisted: false };
}

async function writeSecurityConfig(env, config) {
  if (!env.configured) {
    throw new Error('Kalıcı bulut deposu (Cloudflare R2 veya Vercel Blob) bağlı değil.');
  }
  const securityKey = getPrivateSecurityKey(env);
  const payload = JSON.stringify(
    {
      version: 1,
      allowedIps: config.allowedIps,
      deviceLockEnabled: Boolean(config.deviceLockEnabled),
      devices: config.devices || [],
      updatedAt: new Date().toISOString(),
    },
    null,
    2
  );

  if (env.provider === 'r2' && env.r2) {
    const r = await r2SignedFetch(env.r2, 'PUT', securityKey, {
      body: Buffer.from(payload, 'utf8'),
      contentType: 'application/json; charset=utf-8',
      cacheControl: 'no-store, max-age=0',
    });
    if (!r.ok) {
      const txt = await r.text().catch(() => '');
      throw new Error(`Güvenlik ayarları R2'ye kaydedilemedi (${r.status}): ${txt.slice(0, 140)}`);
    }
    return;
  }

  if (env.provider === 'vercel-blob') {
    const { put } = await import('@vercel/blob');
    await put(securityKey, payload, {
      access: 'public',
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: 'application/json; charset=utf-8',
      cacheControlMaxAge: 0,
      token: env.blobToken,
    });
  }
}

function getEngineStatus() {
  const runpodKey = String(process.env.RUNPOD_API_KEY || '').trim();
  const runpodEp = String(
    process.env.RUNPOD_ENDPOINT_ID || process.env.RUNPOD_3D_ENDPOINT_ID || ''
  ).trim();
  const falKey = String(process.env.FAL_KEY || process.env.FAL_API_KEY || '').trim();
  const geminiKey = String(process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '').trim();
  const groqKey = String(process.env.GROQ_API_KEY || '').trim();
  const openaiKey = String(process.env.OPENAI_API_KEY || '').trim();
  const openrouterKey = String(process.env.OPENROUTER_API_KEY || '').trim();

  return {
    runpod3dConfigured: Boolean(runpodKey && runpodEp),
    falConfigured: Boolean(falKey),
    geminiConfigured: Boolean(geminiKey),
    groqConfigured: Boolean(groqKey),
    openaiConfigured: Boolean(openaiKey),
    openrouterConfigured: Boolean(openrouterKey),
    defaultRunpodTier: String(process.env.RUNPOD_GPU_TIER || 'RTX4090').trim(),
    visionModel: String(process.env.GEMINI_VISION_MODEL || 'gemini-2.5-flash').trim(),
    imageModel: String(process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image-preview').trim(),
  };
}

function buildCombinedAllowedList(config, envIps) {
  const map = new Map();
  for (const item of envIps) {
    map.set(item.ip, item);
  }
  for (const item of config.allowedIps || []) {
    const norm = String(item.ip || '').trim().toLowerCase();
    if (!norm) continue;
    if (!map.has(norm)) {
      map.set(norm, {
        ip: norm,
        label: String(item.label || 'İzinli Wi-Fi').slice(0, 60),
        source: 'panel',
        addedAt: item.addedAt || '',
      });
    }
  }
  return Array.from(map.values());
}

function isLocalhostRequest(req) {
  const host = String(req?.headers?.host || '').toLowerCase();
  return host.startsWith('localhost') || host.startsWith('127.0.0.1');
}

function buildCookieHeader(token, isLocal) {
  const parts = [
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=31536000',
  ];
  if (!isLocal) parts.push('Secure');
  return parts.join('; ');
}

function evaluateAccess(req, config, envIps) {
  const clientIp = extractClientIp(req);
  const combinedIps = buildCombinedAllowedList(config, envIps);
  const ipMatched = combinedIps.some((entry) => matchesIpRule(clientIp, entry.ip));

  if (!ipMatched) {
    return { allowed: false, reason: 'ip_blocked', clientIp, matchedDevice: null, combinedIps };
  }

  const bypassDevice = String(process.env.ADMIN_BYPASS_DEVICE_LOCK || '').trim().toLowerCase() === 'true';
  const cookies = parseCookies(req);
  const cookieToken = cookies[DEVICE_COOKIE_NAME] || '';
  const cookieHash = cookieToken ? sha256Hex(cookieToken) : '';
  const matchedDevice =
    cookieHash && Array.isArray(config.devices)
      ? config.devices.find((d) => d && d.tokenHash === cookieHash) || null
      : null;

  if (config.deviceLockEnabled && !bypassDevice && !matchedDevice) {
    return { allowed: false, reason: 'device_blocked', clientIp, matchedDevice: null, combinedIps };
  }

  return { allowed: true, reason: 'ok', clientIp, matchedDevice, combinedIps };
}

function sanitizeResponsePayload(access, env, config, persisted) {
  return {
    ok: true,
    allowed: true,
    currentIp: access.clientIp,
    allowedIps: access.combinedIps,
    deviceLockEnabled: Boolean(config.deviceLockEnabled),
    currentDeviceAuthorized: Boolean(access.matchedDevice),
    currentDeviceId: access.matchedDevice?.id || null,
    devices: (config.devices || []).map((d) => ({
      id: d.id,
      label: d.label,
      ip: d.ip,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      isCurrent: Boolean(access.matchedDevice && d.id === access.matchedDevice.id),
    })),
    persistenceReady: persisted && env.configured,
    storageStatus: {
      configured: env.configured,
      provider: env.provider,
      providerLabel: env.providerLabel,
      requiresPin: env.requiresPin,
    },
    engineStatus: getEngineStatus(),
  };
}

export default async function handler(req, res) {
  setSecurityHeaders(res);

  if (req.method === 'OPTIONS') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return res.status(200).end();
  }

  const env = getStorageEnv();
  const envIps = parseEnvAllowedIps();
  const { config, persisted } = await readSecurityConfig(env);
  const access = evaluateAccess(req, config, envIps);

  if (!access.allowed) {
    // Yetkisiz ağ veya cihaz: hiçbir ayar/IP listesi/durum bilgisi sızdırılmaz
    return res.status(403).json({
      ok: false,
      allowed: false,
      reason: access.reason,
      error:
        access.reason === 'device_blocked'
          ? 'Bu ağ izinli ancak bu bilgisayar yönetici cihazı olarak yetkilendirilmemiş.'
          : 'Bu yönetim paneline yalnızca izinli Wi-Fi ağlarından erişilebilir.',
    });
  }

  if (req.method === 'GET') {
    return res.status(200).json(sanitizeResponsePayload(access, env, config, persisted));
  }

  if (req.method === 'POST') {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch {
        return res.status(400).json({ ok: false, error: 'Geçersiz JSON isteği.' });
      }
    }

    const action = String(body?.action || '').trim();

    try {
      if (action === 'add_ip') {
        const ip = normalizeIp(body?.ip || '');
        const label = String(body?.label || 'İzinli Wi-Fi').trim().slice(0, 60) || 'İzinli Wi-Fi';
        if (!isValidIpOrCidr(ip)) {
          return res.status(400).json({
            ok: false,
            error: 'Geçerli bir IP adresi (örn. 176.240.152.6) veya CIDR aralığı (örn. 176.240.152.0/24) girin.',
          });
        }
        const exists = config.allowedIps.some((x) => x.ip.toLowerCase() === ip);
        if (!exists) {
          config.allowedIps.push({ ip, label, addedAt: new Date().toISOString() });
          await writeSecurityConfig(env, config);
        }
        const refreshedAccess = evaluateAccess(req, config, envIps);
        return res.status(200).json(sanitizeResponsePayload(refreshedAccess, env, config, true));
      }

      if (action === 'remove_ip') {
        const targetIp = normalizeIp(body?.ip || '');
        const remaining = config.allowedIps.filter((x) => x.ip.toLowerCase() !== targetIp);
        const testCombined = buildCombinedAllowedList({ ...config, allowedIps: remaining }, envIps);
        const stillMatchesMe = testCombined.some((entry) => matchesIpRule(access.clientIp, entry.ip));
        if (!stillMatchesMe) {
          return res.status(400).json({
            ok: false,
            error: 'Şu anda bağlı olduğunuz Wi-Fi IP adresini silemezsiniz (kendinizi kilitlememeniz için engellendi).',
          });
        }
        config.allowedIps = remaining;
        await writeSecurityConfig(env, config);
        const refreshedAccess = evaluateAccess(req, config, envIps);
        return res.status(200).json(sanitizeResponsePayload(refreshedAccess, env, config, true));
      }

      if (action === 'lock_this_device') {
        const label =
          String(body?.label || 'Yönetici Bilgisayarı').trim().slice(0, 60) ||
          'Yönetici Bilgisayarı';
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = sha256Hex(rawToken);
        const nowIso = new Date().toISOString();
        const newDevice = {
          id: `dev-${crypto.randomBytes(6).toString('hex')}`,
          tokenHash,
          label,
          ip: access.clientIp,
          createdAt: nowIso,
          lastSeenAt: nowIso,
        };

        const nextDevices = Array.isArray(config.devices) ? [...config.devices] : [];
        // Aynı cihaz zaten kayıtlıysa eski kaydı yenisiyle değiştir
        const filtered = access.matchedDevice
          ? nextDevices.filter((d) => d.id !== access.matchedDevice.id)
          : nextDevices;
        filtered.unshift(newDevice);

        config.devices = filtered.slice(0, 10);
        config.deviceLockEnabled = true;
        await writeSecurityConfig(env, config);

        res.setHeader('Set-Cookie', buildCookieHeader(rawToken, isLocalhostRequest(req)));

        const updatedAccess = {
          ...access,
          matchedDevice: newDevice,
        };
        return res.status(200).json(sanitizeResponsePayload(updatedAccess, env, config, true));
      }

      if (action === 'unlock_device_lock') {
        config.deviceLockEnabled = false;
        await writeSecurityConfig(env, config);
        const refreshedAccess = evaluateAccess(req, config, envIps);
        return res.status(200).json(sanitizeResponsePayload(refreshedAccess, env, config, true));
      }

      if (action === 'revoke_device') {
        const id = String(body?.id || '').trim();
        if (!id) {
          return res.status(400).json({ ok: false, error: 'Cihaz kimliği eksik.' });
        }
        if (config.deviceLockEnabled && access.matchedDevice && access.matchedDevice.id === id) {
          return res.status(400).json({
            ok: false,
            error: 'Bilgisayar kilidi aktifken şu anki aktif cihazı silemezsiniz. Önce kilidi kapatın.',
          });
        }
        config.devices = (config.devices || []).filter((d) => d.id !== id);
        if (config.devices.length === 0) {
          config.deviceLockEnabled = false;
        }
        await writeSecurityConfig(env, config);
        const refreshedAccess = evaluateAccess(req, config, envIps);
        return res.status(200).json(sanitizeResponsePayload(refreshedAccess, env, config, true));
      }

      return res.status(400).json({ ok: false, error: 'Bilinmeyen yönetici işlemi.' });
    } catch (err) {
      return res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Yönetici güvenlik ayarları güncellenemedi.',
      });
    }
  }

  res.setHeader('Allow', 'GET, POST, OPTIONS');
  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
