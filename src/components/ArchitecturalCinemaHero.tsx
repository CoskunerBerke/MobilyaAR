import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Compass,
  Hammer,
  Layers,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  playBuildSequenceSound,
  playModeSwitchSound,
  playPinClickSound,
} from '../lib/architecturalSound';

export type HeroCinemaMode = 'build' | 'cutaway' | 'video';
type BuildPhase = 'idle' | 'scanning' | 'modeling' | 'rendering' | 'built';

interface CutawayRoom {
  id: string;
  code: string;
  pinNo: string;
  name: string;
  subtitle: string;
  areaM2: number;
  pieces: number;
  finishSpec: string;
  previewImg: string;
  productId: string;
  /** Exact percentage coordinates on cutaway-apartment-3d.jpg (16:9) */
  pinX: number;
  pinY: number;
  /** Highlight zone box on cutaway-apartment-3d.jpg (16:9) */
  zone: { left: number; top: number; width: number; height: number };
}

interface LivingPin {
  no: string;
  title: string;
  subtitle: string;
  dims: string;
  material: string;
  productId?: string;
  x: number;
  y: number;
}

const CUTAWAY_ROOMS: CutawayRoom[] = [
  {
    id: 'salon',
    code: 'S1',
    pinNo: '101',
    name: 'Ana Salon',
    subtitle: 'Bukle L Koltuk · Traverten Sehpa · Meşe Parke',
    areaM2: 28,
    pieces: 12,
    finishSpec: 'Balıksırtı Meşe · Jotun Kum Beji',
    previewImg: '/rooms/hero-luxury-showroom.jpg',
    productId: 'ikea-morabo-chaise',
    pinX: 45,
    pinY: 57,
    zone: { left: 33, top: 44, width: 24, height: 29 },
  },
  {
    id: 'mutfak',
    code: 'M2',
    pinNo: '102',
    name: 'Modern Mutfak',
    subtitle: 'Kulpsuz Mat Vizon Dolap · Mermer Şelale Ada',
    areaM2: 16,
    pieces: 9,
    finishSpec: 'Kuvars Tezgah · Gizli LED Şerit',
    previewImg: '/showcase/kitchen-sunlit-vray.jpg',
    productId: 'ikea-lisabo-table',
    pinX: 34,
    pinY: 32,
    zone: { left: 19, top: 10, width: 28, height: 34 },
  },
  {
    id: 'yatak',
    code: 'Y3',
    pinNo: '103',
    name: 'Süit Yatak Odası',
    subtitle: '3B Ceviz Akustik Lambri · Keten Başlık',
    areaM2: 20,
    pieces: 8,
    finishSpec: 'AGT Ceviz Çıta · Tavan Cove Işık',
    previewImg: '/showcase/bedroom-sunlit-vray.jpg',
    productId: 'ikea-brimnes-bed',
    pinX: 72,
    pinY: 34,
    zone: { left: 57, top: 11, width: 27, height: 35 },
  },
  {
    id: 'banyo',
    code: 'B4',
    pinNo: '104',
    name: 'Traverten Spa Banyo',
    subtitle: 'Serbest Oval Küvet · Cam Duş · LED Ayna',
    areaM2: 11,
    pieces: 6,
    finishSpec: 'Doğal Traverten · Mat Siyah Armatür',
    previewImg: '/showcase/bathroom-sunlit-vray.jpg',
    productId: 'hasagac-lilac-sandalye',
    pinX: 77,
    pinY: 67,
    zone: { left: 66, top: 47, width: 25, height: 39 },
  },
  {
    id: 'teras',
    code: 'T5',
    pinNo: '105',
    name: 'Ahşap Teras',
    subtitle: 'Tik Deck Zemin · Dış Mekân Oturma & Peyzaj',
    areaM2: 14,
    pieces: 5,
    finishSpec: 'Thermo Ahşap · Sıcak Peyzaj Spotu',
    previewImg: '/showcase/dining-sunlit-vray.jpg',
    productId: 'ikea-strandmon-chair',
    pinX: 25,
    pinY: 78,
    zone: { left: 11, top: 53, width: 47, height: 36 },
  },
];

const LIVING_PINS: LivingPin[] = [
  {
    no: '01',
    title: 'Bukle Modüler L Koltuk',
    subtitle: 'Krem Dokulu Kumaş · 1:1 AR Hazır',
    dims: '286 × 162 × 78 cm',
    material: 'Doğal Bukle · Masif Gürgen İskelet',
    productId: 'ikea-morabo-chaise',
    x: 34,
    y: 66,
  },
  {
    no: '02',
    title: 'Traverten Blok Orta Sehpa',
    subtitle: 'Honlanmış Doğal Taş · 1:1 AR Hazır',
    dims: '120 × 100 × 34 cm',
    material: 'İtalyan Traverten · Mat Cila',
    productId: 'ikea-stockholm-coffee',
    x: 52,
    y: 69,
  },
  {
    no: '03',
    title: 'Pirinç Keten Lambader',
    subtitle: 'Sıcak 2700K Atmosfer Aydınlatma',
    dims: '44 × 44 × 168 cm',
    material: 'Fırçalanmış Pirinç · Ham Keten',
    productId: 'hasagac-lilac-sandalye',
    x: 21.5,
    y: 42,
  },
  {
    no: '04',
    title: 'Balıksırtı Meşe & Kireç Sıva',
    subtitle: '10 Marka Gerçek Malzeme Kütüphanesi',
    dims: '5.40 × 4.80 m · 25.9 m²',
    material: 'AGT Meşe Parke · Jotun Mineral',
    x: 68,
    y: 80,
  },
];

const BUILD_STEPS = [
  { key: 'scanning', no: '01', label: 'Lazer Ölçüm' },
  { key: 'modeling', no: '02', label: '3B Mimari Model' },
  { key: 'rendering', no: '03', label: 'V-Ray Işık & Doku' },
] as const;

interface ArchitecturalCinemaHeroProps {
  onStartLiveAR: (productId?: string) => void;
  onOpenBuilder: () => void;
}

export function ArchitecturalCinemaHero({
  onStartLiveAR,
  onOpenBuilder,
}: ArchitecturalCinemaHeroProps) {
  const [mode, setMode] = useState<HeroCinemaMode>('build');
  const [buildPhase, setBuildPhase] = useState<BuildPhase>('idle');
  const [buildPct, setBuildPct] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [unit, setUnit] = useState<'m2' | 'ft2'>('m2');
  const [activeRoomId, setActiveRoomId] = useState<string>('salon');
  const [hoveredRoomId, setHoveredRoomId] = useState<string | null>(null);
  const [activeLivingPin, setActiveLivingPin] = useState<LivingPin | null>(null);

  const timersRef = useRef<number[]>([]);

  const clearTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  useEffect(() => {
    return () => clearTimers();
  }, []);

  const formatArea = (m2: number) =>
    unit === 'm2' ? `${m2} m²` : `${Math.round(m2 * 10.7639)} ft²`;

  const triggerBuildSequence = () => {
    clearTimers();
    setActiveLivingPin(null);
    setMode('build');
    setBuildPhase('scanning');
    setBuildPct(14);
    playBuildSequenceSound(soundEnabled);

    const schedule = (ms: number, fn: () => void) => {
      const id = window.setTimeout(fn, ms);
      timersRef.current.push(id);
    };

    schedule(380, () => setBuildPct(36));
    schedule(1150, () => {
      setBuildPhase('modeling');
      setBuildPct(62);
    });
    schedule(1750, () => setBuildPct(78));
    schedule(2350, () => {
      setBuildPhase('rendering');
      setBuildPct(94);
    });
    schedule(3650, () => {
      setBuildPhase('built');
      setBuildPct(100);
    });
  };

  const resetBuildToRaw = () => {
    clearTimers();
    playModeSwitchSound(soundEnabled);
    setActiveLivingPin(null);
    setBuildPhase('idle');
    setBuildPct(0);
  };

  const switchMode = (next: HeroCinemaMode) => {
    if (next === mode) return;
    playModeSwitchSound(soundEnabled);
    setMode(next);
  };

  const selectCutawayRoom = (roomId: string) => {
    playPinClickSound(soundEnabled);
    setActiveRoomId(roomId);
  };

  const activeRoom =
    CUTAWAY_ROOMS.find((r) => r.id === activeRoomId) || CUTAWAY_ROOMS[0];
  const highlightedRoomId = hoveredRoomId || activeRoomId;
  const isBuilding =
    buildPhase === 'scanning' ||
    buildPhase === 'modeling' ||
    buildPhase === 'rendering';
  const showClayLayer =
    buildPhase === 'modeling' || buildPhase === 'rendering' || buildPhase === 'built';
  const showFinalLayer = buildPhase === 'rendering' || buildPhase === 'built';

  return (
    <section
      id="hero-vitrin"
      className="relative bg-[#0a0a09] text-white border-b border-stone-800 overflow-hidden"
    >
      {/* ÜST MİMARİ HUD KONTROL ŞERİDİ (Snowdon Towers Tarzı — Masaüstü ve Mobilde Tek Satır, Çakışmasız) */}
      <div className="relative z-20 max-w-7xl mx-auto px-4 lg:px-10 pt-3.5 pb-3 flex items-center justify-between gap-2">
        {/* Sol: Mimari Pusula + Proje Konumu */}
        <div className="hidden lg:flex items-center gap-3">
          <div
            className="w-8 h-8 rounded-full border border-white/20 bg-white/[0.04] flex items-center justify-center text-[#dfc29e]"
            aria-hidden="true"
          >
            <Compass
              className="w-4 h-4 transition-transform duration-700"
              style={{
                transform:
                  mode === 'cutaway'
                    ? `rotate(${CUTAWAY_ROOMS.findIndex((r) => r.id === activeRoomId) * 32}deg)`
                    : mode === 'video'
                    ? 'rotate(45deg)'
                    : 'rotate(0deg)',
              }}
            />
          </div>
          <div className="leading-tight">
            <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#d9b88c]">
              MekanAR · 3B &amp; Canlı AR
            </p>
            <p className="text-[11px] text-stone-400">
              {mode === 'build'
                ? buildPhase === 'built'
                  ? 'Salon 01 · Tamamlanmış V-Ray Sahne'
                  : 'Salon 01 · Ham Mimari Kabuk'
                : mode === 'cutaway'
                ? `${activeRoom.pinNo} · ${activeRoom.name} (${formatArea(activeRoom.areaM2)})`
                : 'Canlı Mimari Showroom Akışı'}
            </p>
          </div>
        </div>

        {/* Orta: Snowdon-Stili 3'lü Mod Seçici */}
        <div
          role="tablist"
          aria-label="Hero görünüm modu"
          className="inline-flex items-center p-0.5 sm:p-1 bg-white/[0.08] border border-white/15 backdrop-blur-md shrink-0"
        >
          {(
            [
              { id: 'build' as const, label: 'İNŞA ET', icon: Hammer },
              { id: 'cutaway' as const, label: '3B KESİT', icon: Layers },
              { id: 'video' as const, label: 'VİDEO', icon: Play },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => switchMode(tab.id)}
                className={`px-2.5 sm:px-4 py-1.5 text-[10px] sm:text-[11px] font-mono font-semibold tracking-[0.1em] sm:tracking-[0.14em] inline-flex items-center gap-1 sm:gap-1.5 transition whitespace-nowrap ${
                  active
                    ? 'bg-white text-stone-950 shadow-sm'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Sağ: m² / ft² Ölçü Birimi + Ses Efekti Kontrolü */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="inline-flex items-center border border-white/15 bg-white/[0.05] text-[10px] font-mono">
            <button
              type="button"
              onClick={() => setUnit('m2')}
              className={`px-2 py-1.5 transition ${
                unit === 'm2' ? 'bg-white text-stone-950 font-bold' : 'text-stone-300 hover:text-white'
              }`}
            >
              m²
            </button>
            <button
              type="button"
              onClick={() => setUnit('ft2')}
              className={`px-2 py-1.5 transition ${
                unit === 'ft2' ? 'bg-white text-stone-950 font-bold' : 'text-stone-300 hover:text-white'
              }`}
            >
              ft²
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? 'Ses efektlerini kapat' : 'Ses efektlerini aç'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-white/15 bg-white/[0.05] hover:border-white/40 text-[10px] font-mono text-stone-200 transition whitespace-nowrap"
          >
            {soundEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-[#d9b88c]" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-stone-500" />
            )}
            <span className="hidden sm:inline">{soundEnabled ? 'Ses Açık' : 'Sessiz'}</span>
          </button>
        </div>
      </div>

      {/* ANA SİNEMATİK SAHNE ÇERÇEVESİ (16:9 Oran Korumalı — Pinler Mobilde de Milimetrik Hizalı!) */}
      <div className="relative max-w-7xl mx-auto px-4 lg:px-10 pb-8 lg:pb-12">
        <div className="relative border border-white/15 bg-[#0e0f12] overflow-hidden shadow-[0_24px_80px_rgba(0,0,0,0.65)]">
          {/* GÖRSEL SAHNE (Tam 16:9 Oranlı — Tüm Cihazlarda Sıfır Kayma) */}
          <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] max-h-[680px] overflow-hidden bg-[#0c0d10]">
            {/* HER ZAMAN YÜKLÜ ARKA PLAN VİDEOSU (Video Modunda & Canlı Showroom Akışında) */}
            <video
              src="/rooms/hero-showroom.mp4"
              poster="/rooms/hero-luxury-showroom.jpg"
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 pointer-events-none select-none ${
                mode === 'video' ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {/* MOD 1: İNŞA ET (TWELVE HOMES STİLİ 4 AŞAMALI DÖNÜŞÜM) */}
            {mode === 'build' && (
              <div className="absolute inset-0">
                {/* Katman 0: Ham Beton Kabuk */}
                <img
                  src="/showcase/hero-raw-shell.jpg"
                  alt="Ham beton mimari oda kabuğu"
                  className={`absolute inset-0 w-full h-full object-cover object-center select-none pointer-events-none transition-transform duration-1000 ${
                    buildPhase === 'idle' ? 'animate-arch-drift' : 'scale-[1.01]'
                  }`}
                />

                {/* Katman 1: 3B Beyaz Kil Mimari Model (Soldan Sağa Mimari Perde Geçişi) */}
                <div
                  className="absolute inset-0 pointer-events-none transition-[clip-path,opacity] duration-[1050ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    clipPath: showClayLayer ? 'inset(0 0% 0 0)' : 'inset(0 100% 0 0)',
                    opacity: showClayLayer ? 1 : 0,
                  }}
                >
                  <img
                    src="/showcase/salon-sunlit-3b.jpg"
                    alt="MekanAR 3B mimari kil model aşaması"
                    className="w-full h-full object-cover object-center"
                  />
                </div>

                {/* Katman 2: Gün Işığı V-Ray Fotogerçekçi Final İç Mekân */}
                <div
                  className="absolute inset-0 pointer-events-none transition-[clip-path,opacity] duration-[1150ms] ease-[cubic-bezier(0.16,1,0.3,1)]"
                  style={{
                    clipPath: showFinalLayer ? 'inset(0 0% 0 0)' : 'inset(0 100% 0 0)',
                    opacity: showFinalLayer ? 1 : 0,
                  }}
                >
                  <img
                    src="/rooms/hero-luxury-showroom.jpg"
                    alt="MekanAR tamamlanmış gün ışığı V-Ray salon sahnesi"
                    className={`w-full h-full object-cover object-center ${
                      buildPhase === 'built' ? 'animate-arch-drift' : ''
                    }`}
                  />
                </div>

                {/* Faz 1 Efekt: Lazer Tarama Işını + Ölçü Çizgileri */}
                {buildPhase === 'scanning' && (
                  <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
                    <div
                      className="absolute inset-0 opacity-35"
                      style={{
                        backgroundImage:
                          'linear-gradient(to right, rgba(255,255,255,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.12) 1px, transparent 1px)',
                        backgroundSize: '48px 48px',
                      }}
                    />
                    <div className="animate-arch-scan absolute inset-y-0 w-24 bg-gradient-to-r from-transparent via-[#e86f4c]/55 to-transparent border-r-2 border-[#ffaa85] shadow-[0_0_32px_rgba(232,111,76,0.85)]" />
                    <div className="absolute top-6 left-6 hidden sm:flex items-center gap-4 text-[10px] font-mono text-white/90 bg-black/65 px-3 py-1.5 border border-white/20 backdrop-blur">
                      <span>EN: 5.40 m</span>
                      <span>·</span>
                      <span>DERİNLİK: 4.80 m</span>
                      <span>·</span>
                      <span>TAVAN: 3.40 m</span>
                    </div>
                  </div>
                )}

                {/* Faz 3 Efekt: Altın Gün Işığı Geçiş Parlaması */}
                {buildPhase === 'rendering' && (
                  <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
                    <div className="animate-arch-flare absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-amber-200/45 to-transparent blur-md" />
                  </div>
                )}

                {/* Tamamlandığında: Tıklanabilir 1:1 Mobilya Pinleri (01–04 — Her Zaman Üstte & Tıklanabilir) */}
                {buildPhase === 'built' && (
                  <div className="absolute inset-0 z-30 pointer-events-none">
                    {LIVING_PINS.map((pin) => {
                      const isSelected = activeLivingPin?.no === pin.no;
                      return (
                        <button
                          key={pin.no}
                          type="button"
                          onClick={() => {
                            playPinClickSound(soundEnabled);
                            setActiveLivingPin(isSelected ? null : pin);
                          }}
                          style={{ left: `${pin.x}%`, top: `${pin.y}%` }}
                          aria-label={`${pin.title} detayını gör`}
                          className="pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 group focus:outline-none"
                        >
                          <span className="animate-arch-pin-ring absolute inset-0 rounded-full border border-white/80" />
                          <span
                            className={`relative w-7 h-7 sm:w-9 sm:h-9 rounded-full flex items-center justify-center text-[10px] sm:text-xs font-mono font-bold border shadow-xl transition-transform duration-200 group-hover:scale-110 ${
                              isSelected
                                ? 'bg-[#d14933] text-white border-white scale-110'
                                : 'bg-stone-950/88 text-white border-white/90 backdrop-blur-md hover:bg-white hover:text-stone-950'
                            }`}
                          >
                            {pin.no}
                          </span>
                          <span className="hidden md:block absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-0.5 bg-stone-950/90 border border-white/20 text-[10px] font-mono text-white whitespace-nowrap opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity">
                            {pin.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Masaüstü Okunabilirlik Degradesi (Kurulum Tamamlanınca Hafifler, Oda ve Pinler Tam Parlar) */}
                <div
                  className="absolute inset-0 pointer-events-none z-10 transition-opacity duration-700"
                  style={{
                    background:
                      buildPhase === 'built'
                        ? 'linear-gradient(180deg, rgba(10,10,9,0.22) 0%, rgba(10,10,9,0.0) 35%, rgba(10,10,9,0.32) 100%)'
                        : 'linear-gradient(180deg, rgba(10,10,9,0.22) 0%, rgba(10,10,9,0.04) 44%, rgba(10,10,9,0.82) 100%)',
                  }}
                />
                {buildPhase !== 'built' && (
                  <div
                    className="hidden md:block absolute inset-0 pointer-events-none z-10"
                    style={{
                      background:
                        'linear-gradient(94deg, rgba(10,10,9,0.72) 0%, rgba(10,10,9,0.28) 42%, rgba(10,10,9,0.02) 72%)',
                    }}
                  />
                )}

                {/* İlerleme Çubuğu (Kurulum Sırasında) */}
                {isBuilding && (
                  <div className="absolute top-3 left-3 right-3 sm:top-5 sm:left-6 sm:right-6 z-30 flex items-center justify-between gap-4 bg-black/70 backdrop-blur-md border border-white/15 px-3.5 py-2.5">
                    <div className="flex items-center gap-3 overflow-x-auto">
                      {BUILD_STEPS.map((st, idx) => {
                        const phaseIdx =
                          buildPhase === 'scanning' ? 0 : buildPhase === 'modeling' ? 1 : 2;
                        const active = idx === phaseIdx;
                        const done = idx < phaseIdx;
                        return (
                          <span
                            key={st.key}
                            className={`text-[10px] sm:text-[11px] font-mono whitespace-nowrap transition ${
                              active
                                ? 'text-white font-bold'
                                : done
                                ? 'text-[#d9b88c]'
                                : 'text-stone-500'
                            }`}
                          >
                            {st.no} {st.label}
                          </span>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div className="w-20 sm:w-28 h-1 bg-white/15 overflow-hidden">
                        <div
                          className="h-full bg-[#d14933] transition-all duration-500"
                          style={{ width: `${buildPct}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-mono text-white w-8 text-right">
                        %{buildPct}
                      </span>
                    </div>
                  </div>
                )}

                {/* Masaüstü Ham / Kurulum Overlay: Anıtsal Başlık + "ODAYI KUR" CTA (Twelve Homes Tarzı) */}
                {buildPhase !== 'built' && (
                  <div className="hidden md:flex absolute inset-x-0 bottom-0 z-20 p-7 lg:p-10 items-end justify-between gap-6 pointer-events-none">
                    <div className="max-w-xl space-y-3.5 pointer-events-auto">
                      <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-[#e8cfa9]">
                        {isBuilding
                          ? 'MİMARİ KURULUM SÜRÜYOR'
                          : '01 · HAM MEKÂNDAN 3B SAHNEYE · 15 SANİYEDE'}
                      </p>
                      <h1 className="font-condensed text-5xl lg:text-[66px] font-extrabold uppercase tracking-[-0.01em] leading-[0.92] text-white drop-shadow-[0_4px_24px_rgba(0,0,0,0.6)]">
                        BOŞ MEKÂN.
                        <br />
                        HENÜZ HİÇBİRİ BURADA DEĞİL.
                      </h1>
                      <p className="text-xs lg:text-sm text-stone-200 max-w-md leading-relaxed">
                        Sadece tek bir oda fotoğrafı veya ham mekânla başla. &ldquo;Odayı Kur&rdquo;
                        tuşuna bas; 3B geometri, malzeme ve V-Ray ışığı gözünün önünde oluşsun.
                      </p>

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          disabled={isBuilding}
                          onClick={triggerBuildSequence}
                          className="px-6 py-3.5 bg-[#d14933] hover:bg-[#e1553e] disabled:opacity-70 text-white text-xs font-bold uppercase tracking-[0.16em] inline-flex items-center gap-2.5 shadow-[0_10px_30px_rgba(209,73,51,0.45)] transition whitespace-nowrap"
                        >
                          <Hammer className="w-4 h-4" />
                          <span>{isBuilding ? 'Kuruluyor...' : 'Odayı Kur'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => switchMode('cutaway')}
                          className="px-4 py-3.5 bg-black/55 hover:bg-black/80 border border-white/25 text-white text-xs font-semibold uppercase tracking-[0.1em] inline-flex items-center gap-2 backdrop-blur transition whitespace-nowrap"
                        >
                          <Layers className="w-3.5 h-3.5 text-[#d9b88c]" />
                          <span>3B Kat Kesiti</span>
                        </button>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-stone-300">
                          {soundEnabled ? 'Ses efektli · 4 sn' : 'Sessiz · 4 sn'}
                        </span>
                      </div>
                    </div>

                    <div className="hidden lg:grid grid-cols-3 gap-6 bg-black/50 backdrop-blur-md border border-white/15 px-5 py-3.5 shrink-0 pointer-events-auto">
                      <div>
                        <p className="font-condensed text-2xl font-bold text-white leading-none">
                          15 sn
                        </p>
                        <p className="text-[10px] font-mono text-stone-300 mt-1">
                          Fotoğraftan 3B oda
                        </p>
                      </div>
                      <div className="border-l border-white/15 pl-5">
                        <p className="font-condensed text-2xl font-bold text-white leading-none">
                          {formatArea(89)}
                        </p>
                        <p className="text-[10px] font-mono text-stone-300 mt-1">
                          5 odalı örnek kesit
                        </p>
                      </div>
                      <div className="border-l border-white/15 pl-5">
                        <p className="font-condensed text-2xl font-bold text-white leading-none">
                          1:1 AR
                        </p>
                        <p className="text-[10px] font-mono text-stone-300 mt-1">
                          iPhone &amp; Android
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Masaüstü Tamamlandı: Sağ Üstte Açılan Pin Detay Kartı (Hiçbir Mobilya Pinini Örtmez!) */}
                {buildPhase === 'built' && activeLivingPin && (
                  <div className="hidden md:block absolute top-5 right-5 z-40 w-72 bg-stone-950/90 backdrop-blur-xl border border-white/20 p-4 space-y-3 shadow-2xl">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#d9b88c]">
                          • PARÇA {activeLivingPin.no}
                        </p>
                        <h2 className="font-display text-sm font-bold text-white mt-0.5">
                          {activeLivingPin.title}
                        </h2>
                        <p className="text-[11px] text-stone-400 mt-0.5">
                          {activeLivingPin.subtitle}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveLivingPin(null)}
                        aria-label="Kapat"
                        className="text-stone-400 hover:text-white p-0.5"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                    <div className="border-t border-white/10 pt-2.5 text-[11px] space-y-1 text-stone-300">
                      <p className="font-mono text-white">{activeLivingPin.dims}</p>
                      <p className="text-stone-400">{activeLivingPin.material}</p>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      {activeLivingPin.productId ? (
                        <button
                          type="button"
                          onClick={() => onStartLiveAR(activeLivingPin.productId)}
                          className="flex-1 py-2 px-3 bg-white hover:bg-[#efe9df] text-stone-950 text-[11px] font-bold uppercase tracking-wider inline-flex items-center justify-center gap-1.5 transition"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>AR&apos;da 1:1 Gör</span>
                        </button>
                      ) : (
                        <a
                          href="/mimari"
                          className="flex-1 py-2 px-3 bg-white hover:bg-[#efe9df] text-stone-950 text-[11px] font-bold uppercase tracking-wider text-center transition"
                        >
                          Stüdyoda Değiştir
                        </a>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* MOD 2: 3B KESİT (SNOWDON TOWERS STİLİ İNTERAKTİF KAT PLANI + PİNLER) */}
            {mode === 'cutaway' && (
              <div className="absolute inset-0">
                <img
                  src="/showcase/cutaway-apartment-3d.jpg"
                  alt="MekanAR 5 odalı izometrik 3B kat kesiti"
                  className="w-full h-full object-cover object-center select-none pointer-events-none"
                />

                {/* Oda Vurgu Bölgeleri (Hover & Seçili Oda İçin Sıcak Kehribar Mimari Işıma) */}
                {CUTAWAY_ROOMS.map((room) => {
                  const isHighlighted = highlightedRoomId === room.id;
                  return (
                    <button
                      key={`zone-${room.id}`}
                      type="button"
                      onMouseEnter={() => setHoveredRoomId(room.id)}
                      onMouseLeave={() => setHoveredRoomId(null)}
                      onClick={() => selectCutawayRoom(room.id)}
                      aria-label={`${room.name} odasını seç`}
                      style={{
                        left: `${room.zone.left}%`,
                        top: `${room.zone.top}%`,
                        width: `${room.zone.width}%`,
                        height: `${room.zone.height}%`,
                      }}
                      className={`absolute transition-all duration-300 focus:outline-none ${
                        isHighlighted
                          ? 'bg-amber-400/20 border border-amber-300/80 shadow-[inset_0_0_24px_rgba(251,191,36,0.28),0_0_24px_rgba(245,158,11,0.3)]'
                          : 'bg-transparent border border-transparent hover:bg-amber-400/10'
                      }`}
                    />
                  );
                })}

                {/* Numaralı Daire/Oda Pinleri (101–105) */}
                {CUTAWAY_ROOMS.map((room) => {
                  const isSelected = activeRoomId === room.id;
                  return (
                    <button
                      key={`pin-${room.id}`}
                      type="button"
                      onMouseEnter={() => setHoveredRoomId(room.id)}
                      onMouseLeave={() => setHoveredRoomId(null)}
                      onClick={() => selectCutawayRoom(room.id)}
                      style={{ left: `${room.pinX}%`, top: `${room.pinY}%` }}
                      aria-label={`Oda ${room.pinNo} ${room.name}`}
                      className="absolute -translate-x-1/2 -translate-y-1/2 z-20 group focus:outline-none"
                    >
                      {isSelected && (
                        <span className="animate-arch-pin-ring absolute inset-0 rounded-full border border-amber-300" />
                      )}
                      <span
                        className={`relative w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-[10px] sm:text-xs font-mono font-bold border shadow-xl transition-all duration-200 ${
                          isSelected
                            ? 'bg-white text-stone-950 border-amber-300 scale-110'
                            : 'bg-stone-950/85 text-white border-white/60 backdrop-blur-md group-hover:bg-white group-hover:text-stone-950 group-hover:scale-105'
                        }`}
                      >
                        {room.pinNo}
                      </span>
                      {/* Masaüstü Hover Etiketi */}
                      <span
                        className={`hidden md:block absolute left-1/2 -translate-x-1/2 -top-8 px-2 py-0.5 bg-stone-950/90 border border-white/20 text-[10px] font-mono text-white whitespace-nowrap pointer-events-none transition-opacity ${
                          hoveredRoomId === room.id ? 'opacity-100' : 'opacity-0'
                        }`}
                      >
                        {room.name} · {formatArea(room.areaM2)}
                      </span>
                    </button>
                  );
                })}

                {/* Sağ Kenar Dikey Kat/Oda Seçici Rayı (Masaüstü — Birebir Snowdon Towers) */}
                <div className="hidden md:flex flex-col gap-2 absolute right-5 top-1/2 -translate-y-1/2 z-30">
                  {CUTAWAY_ROOMS.map((room) => {
                    const active = activeRoomId === room.id;
                    return (
                      <button
                        key={`rail-${room.id}`}
                        type="button"
                        onClick={() => selectCutawayRoom(room.id)}
                        title={`${room.name} (${formatArea(room.areaM2)})`}
                        className={`w-10 h-10 rounded-full text-[11px] font-mono font-bold border transition-all duration-200 flex items-center justify-center ${
                          active
                            ? 'bg-white text-stone-950 border-white shadow-[0_0_20px_rgba(255,255,255,0.45)] scale-105'
                            : 'bg-stone-950/75 text-stone-200 border-white/25 backdrop-blur-md hover:border-white hover:text-white'
                        }`}
                      >
                        {room.code}
                      </button>
                    );
                  })}
                </div>

                {/* Masaüstü Sağ Kenar: Snowdon Towers Dikey Oda Seçici Rayı (Pinler 101–105 Tamamen Açık!) */}
              </div>
            )}

            {/* MOD 3: CANLI VİDEO SHOWROOM */}
            {mode === 'video' && (
              <div className="absolute inset-0 z-10 flex flex-col justify-end p-5 sm:p-8 lg:p-10 bg-gradient-to-t from-black/80 via-black/25 to-black/20">
                <div className="max-w-xl space-y-3">
                  <p className="text-[10px] font-mono uppercase tracking-[0.22em] text-[#e8cfa9]">
                    Canlı Mimari Vitrin
                  </p>
                  <h2 className="font-condensed text-3xl sm:text-5xl lg:text-6xl font-extrabold uppercase leading-[0.94] text-white">
                    ODAYI 3B TASARLA.
                    <br />
                    GERÇEK MEKÂNDA 1:1 GÖSTER.
                  </h2>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    <a
                      href="/mimari"
                      className="px-5 py-3 bg-white hover:bg-[#efe9df] text-stone-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition"
                    >
                      <span>Mimari Stüdyoyu Aç</span>
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => triggerBuildSequence()}
                      className="px-4 py-3 bg-[#d14933] hover:bg-[#e1553e] text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-1.5 transition"
                    >
                      <Hammer className="w-3.5 h-3.5" />
                      <span>Odayı Kur Deneyimi</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* MASAÜSTÜ TAMAMLANDI ALT KONSOLU (İNŞA ET Tamamlanınca Pinlerin Hiçbirini Örtmeden Temiz Kontrol Barı) */}
          {mode === 'build' && buildPhase === 'built' && (
            <div className="hidden md:flex items-center justify-between gap-6 px-7 py-5 bg-[#111110] border-t border-white/15">
              <div className="space-y-1 min-w-0">
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#d9b88c]">
                  01 · V-RAY &amp; 1:1 CANLI AR HAZIR · YUKARIDAKİ PİNLERE (01–04) TIKLA
                </p>
                <h1 className="font-condensed text-3xl lg:text-4xl font-extrabold uppercase tracking-[-0.01em] leading-none text-white">
                  TEK FOTOĞRAF. TÜM MEKÂN BURADA.
                </h1>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <a
                  href="/mimari"
                  className="px-5 py-3 bg-white hover:bg-[#efe9df] text-stone-950 text-xs font-bold uppercase tracking-[0.12em] inline-flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <span>Mimari Stüdyoyu Aç</span>
                  <ArrowUpRight className="w-4 h-4" />
                </a>
                <button
                  type="button"
                  onClick={() => switchMode('cutaway')}
                  className="px-4 py-3 bg-white/[0.06] hover:bg-white/[0.12] border border-white/25 text-white text-xs font-semibold uppercase tracking-[0.1em] inline-flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 text-[#d9b88c]" />
                  <span>3B Kat Kesiti</span>
                </button>
                <button
                  type="button"
                  onClick={resetBuildToRaw}
                  className="px-3.5 py-3 text-xs font-mono text-stone-300 hover:text-white inline-flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Tekrar İzle</span>
                </button>
              </div>
            </div>
          )}

          {/* MASAÜSTÜ 3B KESİT ALT DETAY KONSOLU (Snowdon Towers Kartı — Pin 105 Dahil Hiçbir Odayı Örtmez!) */}
          {mode === 'cutaway' && (
            <div className="hidden md:flex items-center justify-between gap-6 px-7 py-4 bg-[#111110] border-t border-white/15">
              <div className="flex items-center gap-4 min-w-0">
                <img
                  src={activeRoom.previewImg}
                  alt={activeRoom.name}
                  className="w-24 h-16 object-cover border border-white/15 shrink-0"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-amber-300">
                    • ODA {activeRoom.pinNo} · {activeRoom.code}
                  </p>
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-condensed text-3xl font-bold leading-none text-white">
                      {activeRoom.pinNo}
                    </span>
                    <span className="font-display text-base font-bold text-white truncate">
                      {activeRoom.name}
                    </span>
                    <span className="text-xs font-mono text-stone-400">
                      · {formatArea(activeRoom.areaM2)} · {activeRoom.pieces} Parça
                    </span>
                  </div>
                  <p className="text-xs text-stone-400 truncate">{activeRoom.subtitle}</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5 shrink-0">
                <a
                  href="/mimari"
                  className="px-5 py-2.5 bg-white hover:bg-[#efe9df] text-stone-950 text-xs font-bold uppercase tracking-[0.12em] inline-flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <span>Stüdyoda Aç</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => onStartLiveAR(activeRoom.productId)}
                  className="px-4 py-2.5 border border-white/30 hover:border-white text-white text-xs font-semibold uppercase tracking-wider transition whitespace-nowrap"
                >
                  AR&apos;da Gör
                </button>
              </div>
            </div>
          )}

          {/* MOBİL ÖZEL ALT PANEL (Görseli Asla Kapatmaz — iPhone & Android İçin Temiz Dokunmatik Düzen) */}
          {mode === 'build' && (
            <div className="md:hidden p-5 bg-[#111110] border-t border-white/10 space-y-4">
              <div className="space-y-2">
                <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#d9b88c]">
                  {buildPhase === 'built'
                    ? '01 · TAMAMLANDI · PİNLERE DOKUN'
                    : '01 · HAM MEKÂNDAN 3B SAHNEYE'}
                </p>
                <h1 className="font-condensed text-4xl font-extrabold uppercase leading-[0.94] text-white">
                  {buildPhase === 'built'
                    ? 'TEK FOTOĞRAF. TÜM MEKÂN BURADA.'
                    : 'BOŞ MEKÂN. HENÜZ HİÇBİRİ BURADA DEĞİL.'}
                </h1>
                <p className="text-xs text-stone-300 leading-relaxed">
                  {buildPhase === 'built'
                    ? '3B geometri, parke ve 1:1 ölçülü mobilyalar kuruldu. Yukarıdaki numaralı pinlere dokunup AR’da incele.'
                    : 'Tek dokunuşla ham mekânın 3B modele ve gün ışığı V-Ray sahneye dönüşümünü izle.'}
                </p>
              </div>

              {activeLivingPin && (
                <div className="p-3.5 bg-white/[0.06] border border-white/15 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-mono text-[#d9b88c]">
                        • PARÇA {activeLivingPin.no} · {activeLivingPin.dims}
                      </p>
                      <p className="text-sm font-bold text-white">{activeLivingPin.title}</p>
                      <p className="text-[11px] text-stone-400">{activeLivingPin.material}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveLivingPin(null)}
                      aria-label="Kapat"
                      className="text-stone-400 hover:text-white p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  {activeLivingPin.productId && (
                    <button
                      type="button"
                      onClick={() => onStartLiveAR(activeLivingPin.productId)}
                      className="w-full py-2.5 bg-white text-stone-950 text-xs font-bold uppercase tracking-wider"
                    >
                      AR&apos;da 1:1 Gör
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                {buildPhase === 'built' ? (
                  <>
                    <a
                      href="/mimari"
                      className="py-3 bg-white text-stone-950 text-xs font-bold uppercase tracking-wider text-center"
                    >
                      Stüdyoyu Aç
                    </a>
                    <button
                      type="button"
                      onClick={resetBuildToRaw}
                      className="py-3 border border-white/25 text-white text-xs font-semibold uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Tekrar İzle</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isBuilding}
                      onClick={triggerBuildSequence}
                      className="py-3.5 bg-[#d14933] hover:bg-[#e1553e] disabled:opacity-70 text-white text-xs font-bold uppercase tracking-[0.14em] inline-flex items-center justify-center gap-2"
                    >
                      <Hammer className="w-4 h-4" />
                      <span>{isBuilding ? 'Kuruluyor...' : 'Odayı Kur'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode('cutaway')}
                      className="py-3.5 border border-white/25 text-white text-xs font-semibold uppercase tracking-wider inline-flex items-center justify-center gap-1.5"
                    >
                      <Layers className="w-3.5 h-3.5 text-[#d9b88c]" />
                      <span>3B Kesit</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {mode === 'cutaway' && (
            <div className="md:hidden p-4 bg-[#111110] border-t border-white/10 space-y-3.5">
              {/* Mobil Yatay Kat/Oda Seçici */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {CUTAWAY_ROOMS.map((room) => {
                  const active = activeRoomId === room.id;
                  return (
                    <button
                      key={`mob-${room.id}`}
                      type="button"
                      onClick={() => selectCutawayRoom(room.id)}
                      className={`px-3 py-1.5 text-[11px] font-mono font-bold border whitespace-nowrap shrink-0 transition ${
                        active
                          ? 'bg-white text-stone-950 border-white'
                          : 'bg-white/[0.05] text-stone-300 border-white/15'
                      }`}
                    >
                      {room.code} · {room.name}
                    </button>
                  );
                })}
              </div>

              {/* Mobil Seçili Oda Kartı */}
              <div className="flex items-center gap-3.5 border border-white/15 bg-white/[0.04] p-3">
                <img
                  src={activeRoom.previewImg}
                  alt={activeRoom.name}
                  className="w-20 h-20 object-cover border border-white/15 shrink-0"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-amber-300">
                    • ODA {activeRoom.pinNo} · {formatArea(activeRoom.areaM2)}
                  </p>
                  <p className="font-display text-sm font-bold text-white truncate">
                    {activeRoom.name}
                  </p>
                  <p className="text-[11px] text-stone-400 truncate">{activeRoom.subtitle}</p>
                  <div className="flex items-center gap-2 pt-1">
                    <a
                      href="/mimari"
                      className="px-3 py-1.5 bg-white text-stone-950 text-[10px] font-bold uppercase tracking-wider"
                    >
                      Stüdyoda Aç
                    </a>
                    <button
                      type="button"
                      onClick={() => onStartLiveAR(activeRoom.productId)}
                      className="px-2.5 py-1.5 border border-white/25 text-white text-[10px] font-semibold uppercase tracking-wider"
                    >
                      AR&apos;da Gör
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ALT HERO: 3 ANA MİMARİ ARAÇ — TEK TIKLA DOĞRUDAN BAŞLANGIÇ */}
        <div className="mt-5 grid grid-cols-1 md:grid-cols-3 border border-white/15 bg-[#121210] divide-y md:divide-y-0 md:divide-x divide-white/15">
          <a
            href="/mimari"
            className="group p-5 lg:p-6 flex flex-col justify-between gap-4 hover:bg-white/[0.05] transition"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-[#d9b88c]">01</span>
                <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
              </div>
              <h2 className="font-display text-base font-bold text-white">
                Mimari 3B Oda Stüdyosu
              </h2>
              <p className="text-xs text-stone-300 leading-relaxed">
                Pinterest oda fotoğrafını 3B kur, duvar boyası ve parke değiştir, tek tıkla V-Ray
                render, 3ds Max ve müşteri PDF&apos;i al.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
              <span>Stüdyoyu Aç</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </a>

          <button
            type="button"
            onClick={() => onStartLiveAR()}
            className="group p-5 lg:p-6 text-left flex flex-col justify-between gap-4 hover:bg-white/[0.05] transition"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-[#d9b88c]">02</span>
                <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
              </div>
              <h2 className="font-display text-base font-bold text-white">
                Canlı AR ile Odanda Gör
              </h2>
              <p className="text-xs text-stone-300 leading-relaxed">
                Uygulama indirmeden iPhone ve Android kamerasında koltuk, sandalye ve masaları 1:1
                gerçek santimetre ölçüsüyle zemine yerleştir.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
              <span>Canlı AR&apos;ı Başlat</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenBuilder}
            className="group p-5 lg:p-6 text-left flex flex-col justify-between gap-4 hover:bg-white/[0.05] transition"
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-[#d9b88c]">03</span>
                <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
              </div>
              <h2 className="font-display text-base font-bold text-white">
                Fotoğraftan 3B Ürün &amp; CAD
              </h2>
              <p className="text-xs text-stone-300 leading-relaxed">
                Kendi mobilyanın fotoğrafını ya da hazır 3B dosyanı yükle; mağaza etiketleri ve web
                siten için anında QR kodlu 1:1 AR modeli üret.
              </p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
              <span>Ürün Oluştur</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
