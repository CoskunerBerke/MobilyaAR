import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Columns,
  Footprints,
  Grid3X3,
  Image as ImageIcon,
  Layers,
  Loader2,
  Phone,
  Smartphone,
} from 'lucide-react';
import { ArchViewport3D, type ArchCameraMode, type ArchViewportHandle } from './ArchViewport3D';
import { fetchPublishedPresentation, type PublishedClientPresentation } from './cloudProjectsClient';
import { getHouseBounds, getMainRoomName } from './types';

function formatTl(n: number): string {
  return `${Math.round(n || 0).toLocaleString('tr-TR')} ₺`;
}

export const ClientPresentationPage: React.FC<{ shareId: string }> = ({ shareId }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<PublishedClientPresentation | null>(null);
  const [cameraMode, setCameraMode] = useState<ArchCameraMode>('free');
  const [activeRoomId, setActiveRoomId] = useState<string>('all');
  const [activeRenderIdx, setActiveRenderIdx] = useState<number>(0);
  const [splitPct, setSplitPct] = useState<number>(52);
  const [viewMode, setViewMode] = useState<'split' | 'render'>('split');

  const viewportRef = useRef<ArchViewportHandle | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchPublishedPresentation(shareId).then((res) => {
      if (cancelled) return;
      if (!res.ok) {
        setError(res.error);
      } else {
        setData(res.share);
        document.title = `${res.share.title} · Canlı 3B Sunum`;
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  const rooms = useMemo(() => {
    if (!data) return [];
    const p = data.project;
    return [
      { id: 'main', name: getMainRoomName(p), widthM: p.widthM, depthM: p.depthM },
      ...(p.adjacentRooms || []).map((r) => ({ id: r.id, name: r.name, widthM: r.widthM, depthM: r.depthM })),
    ];
  }, [data]);

  const houseBounds = useMemo(() => (data ? getHouseBounds(data.project) : null), [data]);

  const updateSliderFromClientX = (clientX: number) => {
    const el = sliderRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setSplitPct(Math.max(4, Math.min(96, ((clientX - rect.left) / Math.max(1, rect.width)) * 100)));
  };

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#f6f5f1] flex flex-col items-center justify-center gap-3 text-stone-700">
        <Loader2 className="w-7 h-7 animate-spin text-stone-900" />
        <p className="text-xs font-mono uppercase tracking-wider">Canlı 3B mimari sunum yükleniyor...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-[100dvh] bg-[#f6f5f1] flex flex-col items-center justify-center px-6 text-center space-y-4">
        <h1 className="font-display text-xl font-extrabold text-stone-950">Sunum Bulunamadı</h1>
        <p className="text-sm text-stone-600 max-w-md">{error || 'Bu sunum bağlantısı geçersiz veya kaldırılmış.'}</p>
        <a
          href="/"
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-stone-950 text-white text-xs font-bold uppercase tracking-wider"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>MekanAR Ana Sayfaya Dön</span>
        </a>
      </div>
    );
  }

  const activeRender = data.renders[activeRenderIdx] || data.renders[0] || null;
  const brandName = data.branding?.officeName || 'MekanAR Mimari Stüdyo';

  return (
    <div className="min-h-[100dvh] bg-[#f6f5f1] text-stone-950 flex flex-col">
      {/* Minimal Luxury Presentation Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-stone-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {data.branding?.logoDataUrl && (
            <img
              src={data.branding.logoDataUrl}
              alt={brandName}
              className="h-9 max-w-[110px] object-contain shrink-0"
            />
          )}
          <div className="min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-stone-500 truncate">{brandName}</p>
            <h1 className="font-display text-sm sm:text-base font-extrabold text-stone-950 truncate">{data.title}</h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {data.branding?.phone && (
            <a
              href={`tel:${data.branding.phone.replace(/\s+/g, '')}`}
              className="px-3 py-2 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <Phone className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{data.branding.phone}</span>
            </a>
          )}
          <a
            href="/#katalog"
            className="px-3.5 py-2 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap transition"
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Odanda AR Gör</span>
          </a>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-8 flex-1">
        {/* 01 · Interactive Live 3B Apartment Explorer */}
        <section className="border border-stone-300 bg-white overflow-hidden">
          <div className="px-4 py-3 border-b border-stone-200 bg-[#faf9f6] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {rooms.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveRoomId('all');
                    setCameraMode('free');
                    viewportRef.current?.resetCamera('free');
                  }}
                  className={`px-2.5 py-1 border text-[11px] font-bold whitespace-nowrap transition ${
                    activeRoomId === 'all'
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-stone-300 bg-white text-stone-800 hover:border-stone-950'
                  }`}
                >
                  Tüm Ev ({rooms.length} Oda)
                </button>
              )}
              {rooms.map((rm, idx) => (
                <button
                  key={rm.id}
                  type="button"
                  onClick={() => {
                    setActiveRoomId(rm.id);
                    setCameraMode('free');
                    viewportRef.current?.focusRoom(rm.id, 'eye');
                  }}
                  className={`px-2.5 py-1 border text-[11px] font-semibold whitespace-nowrap transition ${
                    activeRoomId === rm.id
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-stone-200 bg-white text-stone-800 hover:border-stone-950'
                  }`}
                >
                  <span className="font-mono text-[9px] opacity-65 mr-1">{String(idx + 1).padStart(2, '0')}</span>
                  {rm.name}
                </button>
              ))}
            </div>

            <div className="flex items-center border border-stone-300 bg-white shrink-0">
              {(
                [
                  { id: 'free' as const, label: '3B', icon: Layers },
                  { id: 'plan' as const, label: '2D Plan', icon: Grid3X3 },
                  { id: 'inside' as const, label: 'İçinde Gez', icon: Footprints },
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setCameraMode(m.id);
                      if (m.id === 'inside') viewportRef.current?.enterFromDoor();
                      else viewportRef.current?.resetCamera(m.id);
                    }}
                    className={`px-2.5 py-1.5 text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap transition ${
                      cameraMode === m.id ? 'bg-stone-950 text-white' : 'text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="h-[58vh] min-h-[380px] max-h-[620px] relative bg-[#e8e5de]">
            <ArchViewport3D
              ref={viewportRef}
              project={data.project}
              cameraMode={cameraMode}
              showGrid={false}
              showSunOrb={false}
              showDoorArcs={cameraMode === 'plan'}
              readOnly
              selection={null}
              onSelect={() => {}}
              onMoveObject={() => {}}
              onExitWalkthrough={() => setCameraMode('free')}
            />
            <div className="absolute bottom-3 left-3 px-3 py-1.5 bg-white/90 border border-stone-300 text-[11px] text-stone-700 pointer-events-none">
              Döndürmek için sürükleyin · Yakınlaştırmak için kaydırın ·{' '}
              <strong className="text-stone-950">
                {rooms.length} Oda · {houseBounds ? Math.round(houseBounds.totalAreaM2) : 0} m²
              </strong>
            </div>
          </div>
        </section>

        {/* 02 · Interactive V-Ray Before / After Gallery */}
        {activeRender && (
          <section className="border border-stone-300 bg-[#121110] text-white overflow-hidden">
            <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#e0c09a]">
                  02 / V-Ray Fotogerçekçi Sunum
                </p>
                <h2 className="font-display text-sm sm:text-base font-bold">{activeRender.label}</h2>
              </div>
              {activeRender.snapshotDataUrl && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setViewMode('split')}
                    className={`px-2.5 py-1 text-[11px] font-semibold border inline-flex items-center gap-1 ${
                      viewMode === 'split' ? 'border-white bg-white text-stone-950' : 'border-white/25 text-stone-300'
                    }`}
                  >
                    <Columns className="w-3 h-3" />
                    <span>Önce / Sonra</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('render')}
                    className={`px-2.5 py-1 text-[11px] font-semibold border inline-flex items-center gap-1 ${
                      viewMode === 'render' ? 'border-white bg-white text-stone-950' : 'border-white/25 text-stone-300'
                    }`}
                  >
                    <ImageIcon className="w-3 h-3" />
                    <span>Tam Render</span>
                  </button>
                </div>
              )}
            </div>

            <div className="p-4">
              {viewMode === 'split' && activeRender.snapshotDataUrl ? (
                <div
                  ref={sliderRef}
                  onPointerDown={(e) => {
                    draggingRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateSliderFromClientX(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (draggingRef.current) updateSliderFromClientX(e.clientX);
                  }}
                  onPointerUp={() => {
                    draggingRef.current = false;
                  }}
                  className="relative aspect-video w-full border border-white/15 overflow-hidden select-none cursor-ew-resize bg-black"
                >
                  <img
                    src={activeRender.renderImageDataUrl}
                    alt={activeRender.label}
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-contain"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                  >
                    <img
                      src={activeRender.snapshotDataUrl}
                      alt="3B Sahne"
                      draggable={false}
                      className="absolute inset-0 w-full h-full object-contain"
                    />
                  </div>
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none"
                    style={{ left: `${splitPct}%` }}
                  >
                    <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-8 h-8 bg-white text-stone-950 border border-stone-950 flex items-center justify-center text-[10px] font-mono font-bold">
                      ↔
                    </div>
                  </div>
                  <span className="absolute top-3 left-3 px-2 py-0.5 bg-black/75 border border-white/20 text-[10px] font-mono uppercase">
                    3B Sahne
                  </span>
                  <span className="absolute top-3 right-3 px-2 py-0.5 bg-white text-stone-950 text-[10px] font-mono font-bold uppercase">
                    V-Ray · {activeRender.presetLabel}
                  </span>
                </div>
              ) : (
                <img
                  src={activeRender.renderImageDataUrl}
                  alt={activeRender.label}
                  className="w-full max-h-[540px] object-contain border border-white/15 bg-black"
                />
              )}

              {data.renders.length > 1 && (
                <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1">
                  {data.renders.map((r, i) => (
                    <button
                      key={r.id || i}
                      type="button"
                      onClick={() => setActiveRenderIdx(i)}
                      className={`shrink-0 w-36 border text-left transition ${
                        i === activeRenderIdx ? 'border-white ring-1 ring-white' : 'border-white/20 hover:border-white/50'
                      }`}
                    >
                      <img src={r.renderImageDataUrl} alt={r.label} className="w-full h-20 object-cover" />
                      <p className="px-2 py-1 text-[10px] font-semibold truncate bg-[#1a1917]">{r.label}</p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* 03 · Room Summary & Optional Budget Offer */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className={`${data.budget ? 'lg:col-span-6' : 'lg:col-span-12'} border border-stone-300 bg-white p-5 space-y-3`}>
            <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-stone-500">
              03 / Oda Ölçüleri &amp; Yerleştirilen Parçalar
            </p>
            <div className="divide-y divide-stone-200 text-xs">
              {rooms.map((rm, idx) => (
                <div key={rm.id} className="py-2 flex items-center justify-between gap-2">
                  <span className="font-bold text-stone-950">
                    <span className="font-mono text-stone-400 mr-2">{String(idx + 1).padStart(2, '0')}</span>
                    {rm.name}
                  </span>
                  <span className="font-mono text-stone-600">
                    {rm.widthM.toFixed(1)}×{rm.depthM.toFixed(1)} m · {(rm.widthM * rm.depthM).toFixed(1)} m²
                  </span>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-stone-500 pt-1">
              Projede toplam <strong className="text-stone-900">{data.project.objects.length} parça</strong> gerçek santimetre ölçülü mobilya ve mimari modül bulunmaktadır.
            </p>
          </div>

          {data.budget && (
            <div className="lg:col-span-6 border border-stone-300 bg-white p-5 space-y-3">
              <p className="text-[10px] font-mono uppercase tracking-[0.16em] text-stone-500">
                04 / Tahmini Bütçe &amp; Teklif Özeti
              </p>
              <div className="divide-y divide-stone-200 text-xs max-h-60 overflow-y-auto pr-1">
                {data.budget.rows.map((row) => (
                  <div key={row.id} className="py-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-stone-950 truncate">{row.label}</p>
                      <p className="text-[10px] font-mono text-stone-500">
                        {row.qty} {row.unit} · {row.roomName}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-stone-950 shrink-0">
                      {formatTl(row.qty * row.unitPriceTl)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="pt-2 border-t-2 border-stone-950 flex items-center justify-between text-sm font-extrabold">
                <span>GENEL TOPLAM {data.budget.includeKdv ? '(KDV Dahil)' : ''}</span>
                <span className="font-mono">{formatTl(data.budget.grandTotalTl)}</span>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
};

export default ClientPresentationPage;
