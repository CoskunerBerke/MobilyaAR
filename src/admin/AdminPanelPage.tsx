import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Check,
  HardDrive,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Unlock,
  Wifi,
} from 'lucide-react';
import {
  RUNPOD_GPU_TIERS,
  getMembershipState,
  update3DEngineCredentials,
  type ActiveAiEngine,
  type MembershipState,
  type RunpodGpuTierId,
} from '../lib/membership';
import { getSavedStoragePin, saveStoragePin } from '../lib/storageClient';
import { getSavedGeminiKey, saveGeminiKey } from '../architect/pinterestClient';

interface AllowedIpEntry {
  ip: string;
  label: string;
  source: 'env' | 'panel';
  addedAt: string;
}

interface AuthorizedDevice {
  id: string;
  label: string;
  ip: string;
  createdAt: string;
  lastSeenAt: string;
  isCurrent: boolean;
}

interface AdminApiState {
  ok: boolean;
  allowed: boolean;
  reason?: string;
  error?: string;
  currentIp: string;
  allowedIps: AllowedIpEntry[];
  deviceLockEnabled: boolean;
  currentDeviceAuthorized: boolean;
  currentDeviceId: string | null;
  devices: AuthorizedDevice[];
  persistenceReady: boolean;
  storageStatus: {
    configured: boolean;
    provider: 'r2' | 'vercel-blob' | 'none';
    providerLabel: string;
    requiresPin: boolean;
  };
  engineStatus: {
    runpod3dConfigured: boolean;
    falConfigured: boolean;
    geminiConfigured: boolean;
    groqConfigured: boolean;
    openaiConfigured: boolean;
    openrouterConfigured: boolean;
    defaultRunpodTier: string;
    visionModel: string;
    imageModel: string;
  };
}

function guessDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Yönetici Bilgisayarı';
  const ua = navigator.userAgent;
  const os = /Windows/i.test(ua)
    ? 'Windows'
    : /Mac OS X/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Cihaz';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua)
    ? 'Chrome'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : /Safari\//i.test(ua)
    ? 'Safari'
    : 'Tarayıcı';
  return `Yönetici Bilgisayarı (${os} · ${browser})`;
}

export default function AdminPanelPage() {
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState<{ reason: string; message: string } | null>(null);
  const [adminData, setAdminData] = useState<AdminApiState | null>(null);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [securityFeedback, setSecurityFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // IP Ekleme Formu
  const [newIpInput, setNewIpInput] = useState('');
  const [newIpLabel, setNewIpLabel] = useState('');
  const [deviceLabelInput, setDeviceLabelInput] = useState(() => guessDeviceLabel());

  // 3B Üretim & Kalıcı Depo Ayarları (Ana Sayfa Motorları)
  const [memberState, setMemberState] = useState<MembershipState>(() => getMembershipState());
  const [cfgAdminPin, setCfgAdminPin] = useState(() => getSavedStoragePin());
  const [cfgFalKey, setCfgFalKey] = useState(() => getMembershipState().falApiKey);
  const [cfgRpEp, setCfgRpEp] = useState(() => getMembershipState().runpod3dEndpointId);
  const [cfgRpKey, setCfgRpKey] = useState(() => getMembershipState().runpodApiKey);
  const [cfgRpTier, setCfgRpTier] = useState<RunpodGpuTierId>(
    () => getMembershipState().runpodGpuTier
  );
  const [cfgEngine, setCfgEngine] = useState<ActiveAiEngine>(
    () => getMembershipState().preferredAiEngine
  );
  const [saved3dMsg, setSaved3dMsg] = useState<string | null>(null);

  // Mimari Stüdyo (/mimari) Vision & V-Ray Render API Anahtarı
  const [aiApiKey, setAiApiKey] = useState(() => getSavedGeminiKey());
  const [testingAiKey, setTestingAiKey] = useState(false);
  const [aiKeyResult, setAiKeyResult] = useState<string | null>(null);

  const loadAdminStatus = async () => {
    setLoading(true);
    setBlocked(null);
    try {
      const r = await fetch('/api/admin', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await r.json().catch(() => null);
      if (r.status === 403 || !data?.allowed) {
        setBlocked({
          reason: data?.reason || 'ip_blocked',
          message:
            data?.error ||
            'Bu yönetim paneline yalnızca izinli Wi-Fi ağları ve yetkili cihazlar erişebilir.',
        });
        setAdminData(null);
      } else if (r.ok && data?.ok) {
        setAdminData(data as AdminApiState);
      } else {
        setBlocked({
          reason: 'error',
          message: data?.error || 'Yönetim paneli doğrulanamadı.',
        });
      }
    } catch {
      setBlocked({
        reason: 'network',
        message: 'Sunucu doğrulaması yapılamadı. Lütfen bağlantınızı kontrol edin.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminStatus();
  }, []);

  const runSecurityAction = async (payload: Record<string, unknown>, okText: string) => {
    setSecurityBusy(true);
    setSecurityFeedback(null);
    try {
      const r = await fetch('/api/admin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await r.json().catch(() => null);
      if (r.status === 403) {
        setBlocked({
          reason: data?.reason || 'ip_blocked',
          message: data?.error || 'Erişim reddedildi.',
        });
        return;
      }
      if (!r.ok || !data?.ok) {
        setSecurityFeedback({
          type: 'err',
          text: data?.error || 'İşlem tamamlanamadı.',
        });
        return;
      }
      setAdminData(data as AdminApiState);
      setSecurityFeedback({ type: 'ok', text: okText });
    } catch {
      setSecurityFeedback({ type: 'err', text: 'Sunucu bağlantı hatası.' });
    } finally {
      setSecurityBusy(false);
    }
  };

  const handleAddIp = async (e: React.FormEvent) => {
    e.preventDefault();
    const ip = newIpInput.trim();
    if (!ip) return;
    await runSecurityAction(
      { action: 'add_ip', ip, label: newIpLabel.trim() || 'İzinli Wi-Fi' },
      `${ip} izinli Wi-Fi listesine eklendi.`
    );
    setNewIpInput('');
    setNewIpLabel('');
  };

  const handleSave3DEngine = (e: React.FormEvent) => {
    e.preventDefault();
    saveStoragePin(cfgAdminPin);
    const next = update3DEngineCredentials({
      falApiKey: cfgFalKey,
      runpod3dEndpointId: cfgRpEp,
      runpodApiKey: cfgRpKey,
      runpodGpuTier: cfgRpTier,
      preferredAiEngine: cfgEngine,
    });
    setMemberState(next);
    setSaved3dMsg('3B motor ve depo ayarları bu tarayıcı için kaydedildi.');
    setTimeout(() => setSaved3dMsg(null), 4000);
  };

  const handleSaveAndTestAiKey = async () => {
    const clean = aiApiKey.trim();
    saveGeminiKey(clean);
    if (!clean) {
      setAiKeyResult('Oturum API anahtarı temizlendi (Vercel ortam anahtarları kullanılacak).');
      return;
    }
    setTestingAiKey(true);
    setAiKeyResult('Bağlantı test ediliyor...');
    try {
      if (clean.startsWith('gsk_')) {
        const r = await fetch('https://api.groq.com/openai/v1/models', {
          headers: { Authorization: `Bearer ${clean}` },
        });
        setAiKeyResult(
          r.ok
            ? '✓ Groq Llama-4 Vision doğrulandı ve kaydedildi.'
            : 'Hata: Groq API anahtarı geçersiz.'
        );
      } else if (clean.startsWith('sk-or-')) {
        const r = await fetch('https://openrouter.ai/api/v1/auth/key', {
          headers: { Authorization: `Bearer ${clean}` },
        });
        setAiKeyResult(
          r.ok ? '✓ OpenRouter Vision doğrulandı ve kaydedildi.' : 'Hata: OpenRouter anahtarı geçersiz.'
        );
      } else if (clean.startsWith('sk-')) {
        const r = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${clean}` },
        });
        setAiKeyResult(
          r.ok ? '✓ OpenAI Vision doğrulandı ve kaydedildi.' : 'Hata: OpenAI anahtarı geçersiz.'
        );
      } else {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?pageSize=5&key=${encodeURIComponent(clean)}`
        );
        setAiKeyResult(
          r.ok
            ? '✓ Google Gemini Vision & V-Ray Render bağlantısı doğrulandı ve kaydedildi.'
            : 'Hata: Google Gemini anahtarı geçersiz.'
        );
      }
    } catch {
      setAiKeyResult('Kaydedildi (bağlantı doğrulaması ağ nedeniyle atlandı).');
    } finally {
      setTestingAiKey(false);
    }
  };

  // Yükleniyor ekranı
  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#0c0b0a] text-stone-200 flex flex-col items-center justify-center gap-3 p-6">
        <Loader2 className="w-5 h-5 animate-spin text-[#c9a277]" />
        <p className="text-xs font-mono uppercase tracking-[0.2em] text-stone-400">
          Ağ ve cihaz yetkisi doğrulanıyor
        </p>
      </div>
    );
  }

  // 403 — Yetkisiz IP veya Yetkisiz Bilgisayar (Sıfır bilgi sızıntısı)
  if (blocked || !adminData) {
    return (
      <div className="min-h-[100dvh] bg-[#0c0b0a] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-stone-800 bg-[#131210] p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 border border-stone-700 bg-stone-900 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-5 h-5 text-[#c9a277]" />
            </div>
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-stone-400">
                HTTP 403 · Erişim Kısıtlı
              </p>
              <h1 className="font-display text-xl font-bold text-white mt-0.5">Yetkisiz Erişim</h1>
            </div>
          </div>

          <p className="text-xs text-stone-300 leading-relaxed border-t border-stone-800 pt-4">
            {blocked?.message ||
              'Bu yönetim paneline yalnızca izinli Wi-Fi ağları ve yetkili cihazlar erişebilir.'}
          </p>

          <div className="flex items-center justify-between gap-3 pt-2">
            <a
              href="/"
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-white hover:bg-stone-200 text-stone-950 text-xs font-bold transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Ana Sayfaya Dön</span>
            </a>
            <button
              type="button"
              onClick={loadAdminStatus}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-stone-700 hover:border-stone-400 text-stone-300 text-xs font-medium transition"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Tekrar Kontrol Et</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const runpod3dReady =
    adminData.engineStatus.runpod3dConfigured ||
    Boolean(memberState.runpod3dEndpointId && memberState.runpodApiKey);
  const falReady = adminData.engineStatus.falConfigured || Boolean(memberState.falApiKey);

  return (
    <div className="min-h-[100dvh] bg-[#faf8f4] text-stone-950">
      {/* Üst Yönetici Başlık Çubuğu */}
      <header className="sticky top-0 z-30 h-16 bg-[#0c0b0a] text-white border-b border-stone-800 px-4 lg:px-10 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0 shrink-0">
          <div className="w-8 h-8 border border-[#c9a277]/60 bg-stone-900 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-[#c9a277]" />
          </div>
          <div className="min-w-0">
            <p className="font-display text-sm font-bold tracking-tight text-white whitespace-nowrap">
              MekanAR Yönetici Paneli
            </p>
            <p className="text-[10px] font-mono text-stone-400 whitespace-nowrap">
              IP Korumalı · Bağlı Ağ: {adminData.currentIp}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <a
            href="/"
            className="px-3.5 py-2 border border-white/20 hover:border-white text-xs font-semibold text-stone-200 hover:text-white transition whitespace-nowrap"
          >
            Ana Sayfa
          </a>
          <a
            href="/mimari"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white hover:bg-[#efe9df] text-stone-950 text-xs font-bold transition whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Mimari Stüdyo</span>
          </a>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 lg:px-10 py-10 space-y-10">
        {/* Özet Durum Şeridi */}
        <section className="grid grid-cols-1 md:grid-cols-4 border border-stone-300 bg-white divide-y md:divide-y-0 md:divide-x divide-stone-200">
          <div className="p-5 space-y-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Bağlı Wi-Fi IP Adresin
            </p>
            <p className="font-mono text-base font-bold text-stone-950">{adminData.currentIp}</p>
            <p className="text-[11px] text-emerald-700 font-medium">● İzinli Ağ Doğrulandı</p>
          </div>
          <div className="p-5 space-y-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Bilgisayar Kilidi
            </p>
            <p className="text-base font-bold text-stone-950">
              {adminData.deviceLockEnabled ? 'Aktif (Sadece Bu PC)' : 'Açık (Yalnızca IP)'}
            </p>
            <p className="text-[11px] text-stone-500">
              {adminData.devices.length} kayıtlı yetkili cihaz
            </p>
          </div>
          <div className="p-5 space-y-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              Kalıcı Dosya Deposu
            </p>
            <p className="text-base font-bold text-stone-950">
              {adminData.storageStatus.configured
                ? adminData.storageStatus.provider === 'r2'
                  ? 'Cloudflare R2'
                  : 'Vercel Blob'
                : 'Bağlı Değil'}
            </p>
            <p className="text-[11px] text-stone-500">
              {adminData.storageStatus.configured ? '● Aktif' : 'Ortam değişkeni gerekli'}
            </p>
          </div>
          <div className="p-5 space-y-1">
            <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
              3B &amp; Mimari Motorlar
            </p>
            <p className="text-base font-bold text-stone-950">
              {runpod3dReady ? 'RunPod Aktif' : 'RunPod Kapalı'}
            </p>
            <p className="text-[11px] text-stone-500">
              Vision AI: {adminData.engineStatus.geminiConfigured || aiApiKey ? 'Hazır' : 'Anahtar Yok'}
            </p>
          </div>
        </section>

        {/* BÖLÜM 01: IP KISITLAMASI VE BİLGİSAYAR KİLİDİ */}
        <section className="border border-stone-300 bg-white">
          <div className="px-6 py-5 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-stone-500">
                01 · Erişim Güvenliği
              </p>
              <h2 className="font-display text-lg font-bold text-stone-950 mt-0.5">
                Wi-Fi IP Kısıtlaması &amp; Bilgisayar Kilidi
              </h2>
            </div>
            <button
              type="button"
              onClick={loadAdminStatus}
              disabled={securityBusy}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-stone-300 hover:border-stone-950 text-xs font-semibold text-stone-800 transition self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${securityBusy ? 'animate-spin' : ''}`} />
              <span>Yenile</span>
            </button>
          </div>

          <div className="p-6 space-y-6">
            {securityFeedback && (
              <div
                className={`px-4 py-3 border text-xs font-medium flex items-center gap-2 ${
                  securityFeedback.type === 'ok'
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                    : 'border-red-300 bg-red-50 text-red-900'
                }`}
              >
                {securityFeedback.type === 'ok' ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                )}
                <span>{securityFeedback.text}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Sol: İzinli Wi-Fi IP Adresleri */}
              <div className="border border-stone-200 bg-[#faf8f4] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-stone-950 flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-stone-800" />
                    <span>İzinli Wi-Fi IP Adresleri ({adminData.allowedIps.length})</span>
                  </h3>
                  <span className="text-[10px] font-mono text-stone-500">IPv4 / CIDR / IPv6</span>
                </div>

                <p className="text-[11px] text-stone-600 leading-relaxed">
                  Burada yer almayan tüm IP adresleri <code className="font-mono">/admin</code> ve{' '}
                  <code className="font-mono">/api/admin</code> adreslerinde sunucu tarafında{' '}
                  <strong>HTTP 403</strong> ile engellenir. Dinamik Wi-Fi IP&apos;si için istersen{' '}
                  <code className="font-mono">176.240.152.0/24</code> gibi alt ağ da ekleyebilirsin.
                </p>

                <div className="divide-y divide-stone-200 border border-stone-200 bg-white">
                  {adminData.allowedIps.map((entry) => {
                    const isMine = entry.ip === adminData.currentIp;
                    return (
                      <div
                        key={`${entry.source}-${entry.ip}`}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs font-bold text-stone-950">
                              {entry.ip}
                            </span>
                            {isMine && (
                              <span className="text-[10px] font-mono text-emerald-700 font-semibold">
                                (Şu an bağlı)
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-stone-500 truncate">{entry.label}</p>
                        </div>
                        {entry.source === 'env' ? (
                          <span className="text-[10px] font-mono text-stone-500 shrink-0">
                            Vercel Env
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={securityBusy || isMine}
                            onClick={() =>
                              runSecurityAction(
                                { action: 'remove_ip', ip: entry.ip },
                                `${entry.ip} izinli listeden kaldırıldı.`
                              )
                            }
                            title={
                              isMine
                                ? 'Şu anda bağlı olduğunuz IP silinemez'
                                : 'Bu IP adresini listeden kaldır'
                            }
                            className="p-1.5 text-stone-400 hover:text-red-700 disabled:opacity-30 transition shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <form onSubmit={handleAddIp} className="space-y-2.5 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      value={newIpInput}
                      onChange={(e) => setNewIpInput(e.target.value)}
                      placeholder="Örn: 85.105.42.18 veya 176.240.152.0/24"
                      className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                    />
                    <input
                      value={newIpLabel}
                      onChange={(e) => setNewIpLabel(e.target.value)}
                      placeholder="Etiket (Örn: Ofis Wi-Fi, Hüseyin Ev)"
                      className="w-full px-3 py-2 bg-white border border-stone-300 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={securityBusy || !newIpInput.trim() || !adminData.persistenceReady}
                    className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 transition"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>İzinli Wi-Fi IP Ekle</span>
                  </button>
                </form>

                <p className="text-[10.5px] text-stone-500 font-mono leading-relaxed">
                  Acil Durum Yedeği: Wi-Fi IP&apos;n değişirse Vercel → Settings → Environment
                  Variables içine <strong className="text-stone-800">ADMIN_ALLOWED_IPS</strong>{' '}
                  ekleyerek anında yeni IP tanımlayabilirsin.
                </p>
              </div>

              {/* Sağ: Sadece Bu Bilgisayar Kilidi */}
              <div className="border border-stone-200 bg-[#faf8f4] p-5 space-y-4 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-stone-950 flex items-center gap-2">
                      <Laptop className="w-4 h-4 text-stone-800" />
                      <span>Bilgisayar Kilidi (Yalnızca Bu Bilgisayar)</span>
                    </h3>
                    <span
                      className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                        adminData.deviceLockEnabled
                          ? 'border-stone-950 bg-stone-950 text-white'
                          : 'border-stone-300 bg-white text-stone-600'
                      }`}
                    >
                      {adminData.deviceLockEnabled ? 'KİLİTLİ' : 'PASİF'}
                    </span>
                  </div>

                  <p className="text-[11px] text-stone-600 leading-relaxed">
                    Bu kilidi açtığında yalnızca <strong>izinli Wi-Fi IP&apos;si + bu bilgisayarın</strong>{' '}
                    şifreli <code className="font-mono">HttpOnly</code> oturum anahtarı birlikte
                    doğrulanır. Aynı Wi-Fi ağına bağlı başka bir telefon veya bilgisayar bile panele
                    giremez.
                  </p>

                  <div className="space-y-2">
                    <label className="block text-[11px] font-semibold text-stone-700">
                      Bu Bilgisayarın Etiketi
                    </label>
                    <input
                      value={deviceLabelInput}
                      onChange={(e) => setDeviceLabelInput(e.target.value)}
                      placeholder="Örn: Berke Ana Bilgisayar"
                      className="w-full px-3 py-2 bg-white border border-stone-300 text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={securityBusy || !adminData.persistenceReady}
                      onClick={() =>
                        runSecurityAction(
                          { action: 'lock_this_device', label: deviceLabelInput },
                          'Bilgisayar kilidi aktif! Artık yalnızca izinli Wi-Fi + bu yetkili bilgisayar panele girebilir.'
                        )
                      }
                      className="flex-1 py-2.5 px-3 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 transition"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {adminData.currentDeviceAuthorized && adminData.deviceLockEnabled
                          ? 'Bu Bilgisayarı Yeniden Kilitle'
                          : 'Bu Bilgisayara Kilitle'}
                      </span>
                    </button>

                    {adminData.deviceLockEnabled && (
                      <button
                        type="button"
                        disabled={securityBusy}
                        onClick={() =>
                          runSecurityAction(
                            { action: 'unlock_device_lock' },
                            'Bilgisayar kilidi kapatıldı (Wi-Fi IP kısıtlaması devam ediyor).'
                          )
                        }
                        className="py-2.5 px-3 border border-stone-400 hover:border-stone-950 bg-white text-stone-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <Unlock className="w-3.5 h-3.5" />
                        <span>Kilidi Kapat</span>
                      </button>
                    )}
                  </div>

                  {adminData.devices.length > 0 && (
                    <div className="border border-stone-200 bg-white divide-y divide-stone-200">
                      {adminData.devices.map((d) => (
                        <div
                          key={d.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-stone-950 truncate">
                              {d.label}{' '}
                              {d.isCurrent && (
                                <span className="text-[10px] font-mono text-emerald-700">
                                  (Bu PC)
                                </span>
                              )}
                            </p>
                            <p className="text-[10px] font-mono text-stone-500">
                              IP: {d.ip} · {new Date(d.createdAt).toLocaleDateString('tr-TR')}
                            </p>
                          </div>
                          {!d.isCurrent && (
                            <button
                              type="button"
                              disabled={securityBusy}
                              onClick={() =>
                                runSecurityAction(
                                  { action: 'revoke_device', id: d.id },
                                  `${d.label} yetkisi kaldırıldı.`
                                )
                              }
                              className="p-1.5 text-stone-400 hover:text-red-700 transition"
                              title="Cihaz yetkisini kaldır"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <p className="text-[10.5px] text-stone-500 font-mono leading-relaxed pt-2">
                  Tarayıcı çerezlerini silersen Vercel ortam değişkenlerine{' '}
                  <strong className="text-stone-800">ADMIN_BYPASS_DEVICE_LOCK=true</strong> ekleyip
                  kilidi sıfırlayabilirsin.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* BÖLÜM 02 & 03: 3B ÜRETİM / KALICI DEPO & MİMARİ STÜDYO AI API AYARLARI */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Sol 7 Sütun: 3B Üretim & Kalıcı Dosya Deposu Ayarları */}
          <section className="lg:col-span-7 border border-stone-300 bg-white">
            <div className="px-6 py-5 border-b border-stone-200">
              <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-stone-500">
                02 · Ana Sayfa &amp; Katalog Altyapısı
              </p>
              <h2 className="font-display text-lg font-bold text-stone-950 mt-0.5 flex items-center gap-2">
                <Server className="w-4 h-4" />
                <span>3B Üretim &amp; Kalıcı Depo Ayarları</span>
              </h2>
            </div>

            <form onSubmit={handleSave3DEngine} className="p-6 space-y-5">
              {/* 0) Kalıcı Dosya Deposu */}
              <div className="space-y-2.5 border border-stone-950 p-4 bg-[#faf8f4]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-950 flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5" />
                    <span>0) Kalıcı Dosya Deposu (GPU Kullanmaz)</span>
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                      adminData.storageStatus.configured
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-300 bg-white text-stone-600'
                    }`}
                  >
                    {adminData.storageStatus.configured
                      ? adminData.storageStatus.provider === 'r2'
                        ? 'R2 Aktif'
                        : 'Blob Aktif'
                      : 'Bağlı Değil'}
                  </span>
                </div>
                <p className="text-[11px] text-stone-600 leading-relaxed">
                  Üretilen 3B model buraya <strong>yalnızca 1 kez</strong> kaydedilir. Tüm müşteriler
                  QR kodla doğrudan buradan indirip telefonun kendi AR özelliğiyle görüntüler;
                  RunPod hiç çalışmaz.
                </p>
                <div className="p-2.5 bg-white border border-stone-200 text-[10.5px] text-stone-700 space-y-1 font-mono leading-relaxed">
                  <p className="font-sans font-bold text-stone-950 text-[11px]">
                    Vercel Ortam Değişkenleri (İkisinden Biri Yeterli):
                  </p>
                  <p className="text-stone-800">
                    Cloudflare R2 (Önerilen): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
                    R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME, R2_PUBLIC_URL
                  </p>
                  <p className="text-stone-500">veya Vercel Blob: BLOB_READ_WRITE_TOKEN</p>
                </div>
                {adminData.storageStatus.requiresPin && (
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                      Yönetici Depolama PIN Kodu (STORAGE_ADMIN_PIN)
                    </label>
                    <input
                      type="password"
                      value={cfgAdminPin}
                      onChange={(e) => setCfgAdminPin(e.target.value)}
                      placeholder="Yükleme ve silme için yönetici PIN"
                      className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              {/* 1) RunPod Serverless */}
              <div className="space-y-3 border border-stone-950 p-4 bg-[#faf8f4]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-950">
                    1) RunPod Serverless Flex (Hunyuan3D 2.1 Full PBR · 2K)
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                      runpod3dReady
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-300 bg-white text-stone-600'
                    }`}
                  >
                    {adminData.engineStatus.runpod3dConfigured
                      ? 'Vercel Env Aktif'
                      : memberState.runpod3dEndpointId
                      ? 'Bağlı'
                      : 'Kapalı'}
                  </span>
                </div>

                <div className="p-2.5 bg-white border border-stone-200 text-[11px] text-stone-700 space-y-1 leading-relaxed">
                  <p className="font-bold text-stone-950">RunPod Endpoint İmajı &amp; Ölçek Ayarı:</p>
                  <p className="font-mono text-[10px] text-stone-700 break-all">
                    ghcr.io/coskunerberke/mobilya-ar-worker:ar3d
                  </p>
                  <p className="font-mono text-[10px] text-stone-500">
                    Active Workers: 0 · Max Workers: 2 · Idle Timeout: 5 sn · FlashBoot: Açık
                  </p>
                </div>

                <div className="space-y-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                      RunPod GPU Sınıfı
                    </label>
                    <select
                      value={cfgRpTier}
                      onChange={(e) => setCfgRpTier(e.target.value as RunpodGpuTierId)}
                      className="w-full px-3 py-2 bg-white border border-stone-300 text-xs"
                    >
                      {Object.values(RUNPOD_GPU_TIERS).map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.consoleName} ({t.cards})
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    value={cfgRpEp}
                    onChange={(e) => setCfgRpEp(e.target.value)}
                    placeholder="Endpoint ID (boşsa Vercel RUNPOD_ENDPOINT_ID kullanılır)"
                    className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                  />
                  <input
                    type="password"
                    value={cfgRpKey}
                    onChange={(e) => setCfgRpKey(e.target.value)}
                    placeholder="RUNPOD_API_KEY (rpa_...)"
                    className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                  />
                </div>
              </div>

              {/* 2) Opsiyonel fal.ai */}
              <div className="space-y-2.5 border border-stone-200 p-4 bg-[#faf8f4]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-stone-950">
                    2) Opsiyonel Harici API · fal.ai
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                      falReady
                        ? 'border-stone-950 bg-stone-950 text-white'
                        : 'border-stone-300 bg-white text-stone-600'
                    }`}
                  >
                    {adminData.engineStatus.falConfigured
                      ? 'Vercel Env Aktif'
                      : memberState.falApiKey
                      ? 'Bağlı'
                      : 'Opsiyonel'}
                  </span>
                </div>
                <input
                  type="password"
                  value={cfgFalKey}
                  onChange={(e) => setCfgFalKey(e.target.value)}
                  placeholder="FAL_KEY (fal_...)"
                  className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                  Varsayılan Fotoğraftan 3B Motoru
                </label>
                <select
                  value={cfgEngine}
                  onChange={(e) => setCfgEngine(e.target.value as ActiveAiEngine)}
                  className="w-full px-3 py-2 bg-white border border-stone-300 text-xs"
                >
                  <option value="runpod">RunPod Serverless · Hunyuan3D 2.1 Full PBR (2K)</option>
                  <option value="trellis">fal.ai · TRELLIS</option>
                  <option value="hunyuan">fal.ai · Hunyuan3D v2</option>
                </select>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold transition"
              >
                3B Motor &amp; Depo Ayarlarını Kaydet
              </button>

              {saved3dMsg && (
                <p className="text-xs text-emerald-700 font-medium flex items-center gap-1.5">
                  <Check className="w-4 h-4" />
                  <span>{saved3dMsg}</span>
                </p>
              )}
            </form>
          </section>

          {/* Sağ 5 Sütun: Mimari Stüdyo (/mimari) API Anahtarları */}
          <section className="lg:col-span-5 border border-stone-300 bg-white flex flex-col">
            <div className="px-6 py-5 border-b border-stone-200">
              <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-stone-500">
                03 · MekanAR Mimari (/mimari)
              </p>
              <h2 className="font-display text-lg font-bold text-stone-950 mt-0.5 flex items-center gap-2">
                <KeyRound className="w-4 h-4" />
                <span>Yapay Zekâ &amp; V-Ray API Ayarları</span>
              </h2>
            </div>

            <div className="p-6 space-y-5 flex-1">
              <div className="border border-stone-200 bg-[#faf8f4] p-4 space-y-2.5">
                <p className="text-[11px] font-bold text-stone-950">Sunucu Ortam Değişkenleri Durumu</p>
                <div className="grid grid-cols-2 gap-2 text-[11px] font-mono">
                  {[
                    { name: 'Gemini AI', ok: adminData.engineStatus.geminiConfigured },
                    { name: 'Groq Vision', ok: adminData.engineStatus.groqConfigured },
                    { name: 'OpenAI Vision', ok: adminData.engineStatus.openaiConfigured },
                    { name: 'OpenRouter', ok: adminData.engineStatus.openrouterConfigured },
                    { name: 'RunPod 2K PBR', ok: adminData.engineStatus.runpod3dConfigured },
                    { name: 'Cloudflare R2', ok: adminData.storageStatus.provider === 'r2' },
                  ].map((s) => (
                    <div
                      key={s.name}
                      className="px-2.5 py-2 bg-white border border-stone-200 flex items-center justify-between gap-2"
                    >
                      <span className="text-stone-700 truncate">{s.name}</span>
                      <span
                        className={
                          s.ok ? 'text-emerald-700 font-bold' : 'text-stone-400 font-normal'
                        }
                      >
                        {s.ok ? 'AKTİF' : 'YOK'}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] font-mono text-stone-500 pt-1">
                  Vision: {adminData.engineStatus.visionModel} · Render:{' '}
                  {adminData.engineStatus.imageModel}
                </p>
              </div>

              <div className="border border-stone-950 bg-[#faf8f4] p-4 space-y-3">
                <div>
                  <label className="block text-xs font-bold text-stone-950">
                    Oturum API Anahtarı (İsteğe Bağlı Geçersiz Kılma)
                  </label>
                  <p className="text-[11px] text-stone-600 mt-1 leading-relaxed">
                    Mimari Stüdyo&apos;daki (<code className="font-mono">/mimari</code>) Foto 3B ve
                    V-Ray Render ekranlarından tamamen kaldırılan API kutusu artık yalnızca burada
                    görünür.
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="block text-[10px] font-mono uppercase tracking-wider text-stone-500">
                    Gemini (AIza...) · Groq (gsk_...) · OpenAI (sk-...) · OpenRouter (sk-or-...)
                  </label>
                  <input
                    type="password"
                    value={aiApiKey}
                    onChange={(e) => {
                      setAiApiKey(e.target.value);
                      setAiKeyResult(null);
                    }}
                    placeholder="AIzaSy... / gsk_... / sk-..."
                    className="w-full px-3 py-2 bg-white border border-stone-300 font-mono text-xs"
                  />
                  <button
                    type="button"
                    disabled={testingAiKey}
                    onClick={handleSaveAndTestAiKey}
                    className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold disabled:opacity-50 transition"
                  >
                    {testingAiKey ? 'Doğrulanıyor...' : 'API Anahtarını Kaydet & Test Et'}
                  </button>
                </div>

                {aiKeyResult && (
                  <p
                    className={`text-[11px] font-mono leading-relaxed ${
                      aiKeyResult.startsWith('✓') ? 'text-emerald-700 font-semibold' : 'text-amber-800'
                    }`}
                  >
                    {aiKeyResult}
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
