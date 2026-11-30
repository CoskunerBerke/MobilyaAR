import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import { detectDevicePerf } from '../lib/devicePerf';

type CinemaStepId = 'shell' | 'clay' | 'finished' | 'cinema';

interface CinemaStoryStep {
  id: CinemaStepId;
  no: string;
  label: string;
  mobileLabel: string;
  caption: string;
  startSec: number;
  endSec: number;
}

const TOTAL_CYCLE_SEC = 16.0;

const CINEMA_STEPS: CinemaStoryStep[] = [
  {
    id: 'shell',
    no: '01',
    label: 'Boş Oda',
    mobileLabel: 'Boş Oda',
    caption: 'Boş bir odayla başlarsın — sadece ham duvarlar, zemin ve gün ışığı.',
    startSec: 0.0,
    endSec: 3.0,
  },
  {
    id: 'clay',
    no: '02',
    label: 'Oda Yerleşimi',
    mobileLabel: 'Yerleşim',
    caption: 'Koltuk, sehpa, halı ve parke ölçüye göre yerine oturur.',
    startSec: 3.0,
    endSec: 6.4,
  },
  {
    id: 'finished',
    no: '03',
    label: 'Bitmiş Hali',
    mobileLabel: 'Bitmiş Hali',
    caption: 'Gerçek ahşap, kumaş ve gün ışığıyla evinin bitmiş hali ortaya çıkar.',
    startSec: 6.4,
    endSec: 10.6,
  },
  {
    id: 'cinema',
    no: '04',
    label: 'Canlı Gezinti',
    mobileLabel: 'Canlı Video',
    caption: 'Odanın içinde video gibi gez, beğendiğin koltuğu kameranla kendi evinde gör.',
    startSec: 10.6,
    endSec: TOTAL_CYCLE_SEC,
  },
];

function easeInOutCubic(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function smoothstep(x: number): number {
  const c = Math.max(0, Math.min(1, x));
  return c * c * (3 - 2 * c);
}

interface FullRoomCinemaHeroProps {
  onStartLiveAR: (productId: string) => void;
  onOpenBuilder: () => void;
}

export function FullRoomCinemaHero({
  onStartLiveAR,
  onOpenBuilder,
}: FullRoomCinemaHeroProps) {
  const sectionRef = useRef<HTMLElement | null>(null);
  const stageDriftRef = useRef<HTMLDivElement | null>(null);
  const clayMaskRef = useRef<HTMLDivElement | null>(null);
  const finishedMaskRef = useRef<HTMLDivElement | null>(null);
  const videoLayerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanBeamRef = useRef<HTMLDivElement | null>(null);

  const desktopBarRefs = useRef<(HTMLDivElement | null)[]>([]);
  const mobileBarRefs = useRef<(HTMLDivElement | null)[]>([]);

  const perf = useMemo(() => detectDevicePerf(), []);
  const [activeStepIdx, setActiveStepIdx] = useState<number>(0);

  const inViewRef = useRef<boolean>(true);
  const activeStepIdxRef = useRef<number>(0);

  useEffect(() => {
    let rafId = 0;
    let lastNow = performance.now();
    let elapsedSec = 0;

    const syncVideoPlayback = () => {
      const vid = videoRef.current;
      if (!vid) return;
      const shouldPlay = inViewRef.current && !document.hidden;
      if (shouldPlay) {
        if (vid.paused) {
          void vid.play().catch(() => {});
        }
      } else if (!vid.paused) {
        vid.pause();
      }
    };

    const el = sectionRef.current;
    let observer: IntersectionObserver | null = null;
    if (el && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries[0]?.isIntersecting ?? true;
          inViewRef.current = visible;
          syncVideoPlayback();
        },
        { threshold: 0.05 }
      );
      observer.observe(el);
    }

    const onVisibilityChange = () => {
      syncVideoPlayback();
      if (!document.hidden) {
        lastNow = performance.now();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    syncVideoPlayback();

    const applyFrame = (t: number) => {
      // Determine current step index (only triggers React update 4x per 16s)
      let nextIdx = 0;
      if (t >= 10.6) nextIdx = 3;
      else if (t >= 6.4) nextIdx = 2;
      else if (t >= 3.0) nextIdx = 1;
      if (nextIdx !== activeStepIdxRef.current) {
        activeStepIdxRef.current = nextIdx;
        setActiveStepIdx(nextIdx);
      }

      // Layer 2: Clay architectural draft wipe (3.0s -> 4.25s), silently reset at >= 11.6s behind full-opacity video
      const clayEl = clayMaskRef.current;
      if (clayEl) {
        if (t < 3.0 || t >= 11.6) {
          clayEl.style.clipPath = 'inset(0 100% 0 0)';
        } else if (t < 4.25) {
          const p = easeInOutCubic((t - 3.0) / 1.25);
          clayEl.style.clipPath = `inset(0 ${(100 - p * 100).toFixed(2)}% 0 0)`;
        } else {
          clayEl.style.clipPath = 'inset(0 0% 0 0)';
        }
      }

      // Layer 3: Finished sunlit luxury salon wipe (6.4s -> 7.75s), silently reset at >= 11.6s behind video
      const finEl = finishedMaskRef.current;
      if (finEl) {
        if (t < 6.4 || t >= 11.6) {
          finEl.style.clipPath = 'inset(0 100% 0 0)';
        } else if (t < 7.75) {
          const p = easeInOutCubic((t - 6.4) / 1.35);
          finEl.style.clipPath = `inset(0 ${(100 - p * 100).toFixed(2)}% 0 0)`;
        } else {
          finEl.style.clipPath = 'inset(0 0% 0 0)';
        }
      }

      // Layer 4: Full-bleed live showroom walkthrough video crossfade (10.6s -> 11.45s in, 15.15s -> 16.0s out)
      const vidLayer = videoLayerRef.current;
      if (vidLayer) {
        let vidOpacity = 0;
        if (t >= 10.6 && t < 11.45) {
          vidOpacity = smoothstep((t - 10.6) / 0.85);
          const vid = videoRef.current;
          if (vid && vid.paused && inViewRef.current && !document.hidden) {
            void vid.play().catch(() => {});
          }
        } else if (t >= 11.45 && t < 15.15) {
          vidOpacity = 1;
        } else if (t >= 15.15) {
          vidOpacity = 1 - smoothstep((t - 15.15) / 0.85);
        }
        vidLayer.style.opacity = vidOpacity.toFixed(3);
      }

      // Optical scan beam following the active wipe edge cleanly
      const beam = scanBeamRef.current;
      if (beam) {
        if (t >= 3.0 && t < 4.25) {
          const p = easeInOutCubic((t - 3.0) / 1.25);
          beam.style.left = `${(p * 100).toFixed(2)}%`;
          beam.style.opacity = Math.sin(p * Math.PI).toFixed(3);
        } else if (t >= 6.4 && t < 7.75) {
          const p = easeInOutCubic((t - 6.4) / 1.35);
          beam.style.left = `${(p * 100).toFixed(2)}%`;
          beam.style.opacity = Math.sin(p * Math.PI).toFixed(3);
        } else {
          beam.style.opacity = '0';
        }
      }

      // Unified pixel-locked slow architectural drift across Layers 1–3 (resets invisibly behind full-opacity video)
      const drift = stageDriftRef.current;
      if (drift) {
        if (perf.prefersReducedMotion || t >= 11.6) {
          drift.style.transform = 'scale3d(1, 1, 1) translate3d(0, 0, 0)';
        } else {
          const k = t / 11.6;
          const sc = 1 + k * 0.036;
          const tx = -k * 0.6;
          const ty = -k * 0.25;
          drift.style.transform = `scale3d(${sc.toFixed(4)}, ${sc.toFixed(4)}, 1) translate3d(${tx.toFixed(2)}%, ${ty.toFixed(2)}%, 0)`;
        }
      }

      // Smooth 60fps progress bars (both desktop and mobile)
      for (let i = 0; i < CINEMA_STEPS.length; i++) {
        const st = CINEMA_STEPS[i];
        let pct = 0;
        if (t >= st.endSec) pct = 100;
        else if (t > st.startSec) pct = ((t - st.startSec) / (st.endSec - st.startSec)) * 100;
        const w = `${pct.toFixed(1)}%`;
        const dBar = desktopBarRefs.current[i];
        if (dBar) dBar.style.width = w;
        const mBar = mobileBarRefs.current[i];
        if (mBar) mBar.style.width = w;
      }
    };

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (!inViewRef.current || document.hidden) {
        lastNow = now;
        return;
      }
      const dt = Math.min(0.05, Math.max(0, (now - lastNow) / 1000));
      lastNow = now;
      elapsedSec = (elapsedSec + dt) % TOTAL_CYCLE_SEC;
      applyFrame(elapsedSec);
    };

    applyFrame(0);
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [perf.prefersReducedMotion]);

  const currentStep = CINEMA_STEPS[activeStepIdx] || CINEMA_STEPS[0];

  return (
    <section
      ref={sectionRef}
      id="hero-vitrin"
      className="relative w-full bg-[#0b0b0a] text-white border-b border-stone-800 overflow-hidden"
    >
      {/* TAM EKRAN, GÖZ HİZASINDAN GERÇEK ODA DÖNÜŞÜM SAHNESİ (Hiçbir dokunuşla durmaz, kesintisiz akar) */}
      <div className="relative w-full h-[50svh] min-h-[340px] max-h-[460px] sm:h-[58svh] sm:min-h-[440px] sm:max-h-[580px] lg:h-[calc(100svh-4rem)] lg:min-h-[600px] lg:max-h-[860px] bg-[#0e0e0d] overflow-hidden select-none">
        {/* Piksel Hizalı 3 Mimari Katman: Boş Oda -> Oda Yerleşimi -> Bitmiş Lüks Salon */}
        <div
          ref={stageDriftRef}
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none will-change-transform"
        >
          {/* Katman 1: Ham Boş Oda */}
          <img
            src="/showcase/hero-raw-shell.jpg"
            alt="Tasarım öncesi ham duvarları ve gün ışığıyla boş salon"
            fetchPriority="high"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover object-[58%_54%]"
          />

          {/* Katman 2: Beyaz Taslak Yerleşim (Sola -> Sağa Işık Çizgisiyle Açılır) */}
          <div
            ref={clayMaskRef}
            style={{ clipPath: 'inset(0 100% 0 0)' }}
            className="absolute inset-0 overflow-hidden will-change-[clip-path]"
          >
            <img
              src="/showcase/salon-sunlit-3b.jpg"
              alt="Koltuk, sehpa, halı ve parke yerleşiminin taslak görünümü"
              decoding="async"
              className="w-full h-full object-cover object-[58%_54%]"
            />
          </div>

          {/* Katman 3: Gün Işığında Tamamlanmış Gerçek Salon */}
          <div
            ref={finishedMaskRef}
            style={{ clipPath: 'inset(0 100% 0 0)' }}
            className="absolute inset-0 overflow-hidden will-change-[clip-path]"
          >
            <img
              src="/rooms/hero-luxury-showroom.jpg"
              alt="Meşe parke, bukle L-koltuk ve doğal ışıkla tamamlanmış lüks salon"
              fetchPriority="high"
              decoding="async"
              className="w-full h-full object-cover object-[58%_54%]"
            />
          </div>
        </div>

        {/* Katman 4: Canlı Gezinti — Kesintisiz Sessiz Sektör Videosu */}
        <div
          ref={videoLayerRef}
          aria-hidden="true"
          style={{ opacity: 0 }}
          className="absolute inset-0 overflow-hidden pointer-events-none will-change-[opacity]"
        >
          <video
            ref={videoRef}
            src="/rooms/hero-showroom.mp4"
            poster="/rooms/hero-luxury-showroom.jpg"
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            className="w-full h-full object-cover object-center"
          />
        </div>

        {/* İnce Optik Geçiş Işık Çizgisi */}
        <div
          ref={scanBeamRef}
          aria-hidden="true"
          style={{ opacity: 0, left: '0%' }}
          className="absolute inset-y-0 z-10 w-20 -translate-x-1/2 pointer-events-none"
        >
          <div className="absolute inset-y-0 left-1/2 -translate-x-1/2 w-[2px] bg-[#fff5e4] shadow-[0_0_24px_4px_rgba(255,214,150,0.85)]" />
          <div className="absolute inset-0 bg-gradient-to-r from-transparent via-amber-100/25 to-transparent" />
        </div>

        {/* Sinematik Kenar Karartmaları (Ağır siyah kutular yok; sadece metin okunurluğu için yumuşak geçiş) */}
        <div
          aria-hidden="true"
          className="hidden lg:block absolute inset-0 z-10 pointer-events-none"
          style={{
            background:
              'linear-gradient(96deg, rgba(10,10,9,0.74) 0%, rgba(10,10,9,0.44) 28%, rgba(10,10,9,0.10) 52%, rgba(10,10,9,0) 72%)',
          }}
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 z-10 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(10,10,9,0.18) 0%, rgba(10,10,9,0) 22%, rgba(10,10,9,0) 56%, rgba(10,10,9,0.84) 100%)',
          }}
        />

        {/* MASAÜSTÜ, YATAY iPAD & TV (lg+): Kutusuz, Dergi Kapağı Editoryal Tipografi & Alt Çizgi Şeridi */}
        <div className="hidden lg:flex absolute inset-0 z-20 pointer-events-none">
          <div className="w-full max-w-7xl mx-auto px-10 flex flex-col justify-between py-10 xl:py-12">
            {/* Sol Editoryal Başlık Alanı — Kutusuz, Çerçevesiz, Doğrudan Sahne Üzerinde */}
            <div className="my-auto max-w-[520px] pb-6 pointer-events-auto">
              <div className="flex items-center gap-3 mb-4">
                <span className="h-[1px] w-8 bg-[#e2c297]" />
                <span className="text-[11px] font-mono uppercase tracking-[0.22em] text-[#ebd2b0] [text-shadow:0_1px_10px_rgba(0,0,0,0.6)]">
                  Evini ve Mobilyanı Önceden Gör
                </span>
              </div>

              <h1 className="font-condensed text-[60px] xl:text-[74px] font-extrabold uppercase tracking-[-0.015em] leading-[0.91] text-white [text-shadow:0_4px_26px_rgba(0,0,0,0.48)]">
                EVİNİN YENİ HALİNİ
                <br />
                BAŞLAMADAN ÖNCE GÖR.
              </h1>

              <p className="mt-4 text-sm xl:text-[15px] text-stone-100/95 leading-relaxed max-w-[440px] [text-shadow:0_2px_14px_rgba(0,0,0,0.65)]">
                Odanın fotoğrafını yükle; duvar boyasını, parkeyi ve mobilyaları ekranda dene.
                Beğendiğin koltuğu telefon kameranla kendi salonunda gerçek boyutunda gör.
              </p>

              <div className="mt-7 flex items-center gap-6">
                <a
                  href="/mimari"
                  className="px-6 py-3.5 bg-[#d14933] hover:bg-[#e1553e] text-white text-xs font-bold uppercase tracking-[0.14em] inline-flex items-center gap-2.5 transition whitespace-nowrap shadow-[0_12px_30px_rgba(0,0,0,0.38)]"
                >
                  <span>Odanı Tasarlamaya Başla</span>
                  <ArrowRight className="w-4 h-4" />
                </a>

                <a
                  href="#katalog"
                  className="text-xs font-semibold uppercase tracking-[0.14em] text-white/95 hover:text-[#ebd2b0] border-b border-white/55 hover:border-[#ebd2b0] pb-1 transition whitespace-nowrap [text-shadow:0_2px_10px_rgba(0,0,0,0.65)]"
                >
                  Mobilyaları Gör
                </a>
              </div>
            </div>

            {/* Alt 4 Aşamalı Otomatik İlerleme Çizgisi (Kutusuz, Tamamen Pasif, Kesintisiz Akar) */}
            <div className="w-full max-w-4xl space-y-2.5 pointer-events-none">
              <div className="grid grid-cols-4 gap-5">
                {CINEMA_STEPS.map((st, idx) => {
                  const isActive = idx === activeStepIdx;
                  return (
                    <div key={st.id} className="space-y-2">
                      <div className="h-[2px] w-full bg-white/25 overflow-hidden">
                        <div
                          ref={(node) => {
                            desktopBarRefs.current[idx] = node;
                          }}
                          style={{ width: '0%' }}
                          className="h-full bg-[#e86f4c]"
                        />
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-mono [text-shadow:0_1px_10px_rgba(0,0,0,0.85)]">
                        <span
                          className={
                            isActive ? 'text-[#f0c796] font-bold' : 'text-white/50'
                          }
                        >
                          {st.no}
                        </span>
                        <span
                          className={
                            isActive ? 'text-white font-semibold' : 'text-white/60'
                          }
                        >
                          {st.label}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <p className="text-xs xl:text-[13px] text-stone-100/90 [text-shadow:0_1px_10px_rgba(0,0,0,0.85)]">
                {currentStep.caption}
              </p>
            </div>
          </div>
        </div>

        {/* TELEFON & DİKEY iPAD (< lg): Sahne Altında Sade İnce İlerleme Şeridi (Odayı Kapatmaz) */}
        <div className="lg:hidden absolute inset-x-0 bottom-0 z-20 px-4 sm:px-6 pb-3.5 pt-8 pointer-events-none">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono [text-shadow:0_1px_8px_rgba(0,0,0,0.85)]">
              <span className="text-[#f0c796] font-semibold">
                {currentStep.no} · {currentStep.label}
              </span>
              <span className="text-white/70">0{activeStepIdx + 1} / 04</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {CINEMA_STEPS.map((st, idx) => (
                <div key={`mob-bar-${st.id}`} className="h-[2px] w-full bg-white/25 overflow-hidden">
                  <div
                    ref={(node) => {
                      mobileBarRefs.current[idx] = node;
                    }}
                    style={{ width: '0%' }}
                    className="h-full bg-[#e86f4c]"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* TELEFON & DİKEY iPAD (< lg) TEMİZ BAŞLIK & YÖNLENDİRME ALANI */}
      <div className="lg:hidden bg-[#0e0e0d] border-t border-white/10 px-4 sm:px-6 py-5 space-y-4">
        <div className="space-y-2">
          <p className="text-[10px] font-mono uppercase tracking-[0.2em] text-[#e2c297]">
            Evini ve Mobilyanı Önceden Gör
          </p>
          <h1 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase leading-[0.94] text-white">
            EVİNİN YENİ HALİNİ BAŞLAMADAN ÖNCE GÖR.
          </h1>
          <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
            {currentStep.caption}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <a
            href="/mimari"
            className="py-3.5 bg-[#d14933] hover:bg-[#e1553e] text-white text-xs font-bold uppercase tracking-wider text-center transition"
          >
            Odanı Tasarla
          </a>
          <a
            href="#katalog"
            className="py-3.5 border border-white/25 hover:border-white text-white text-xs font-bold uppercase tracking-wider text-center transition"
          >
            Mobilyaları Gör
          </a>
        </div>
      </div>

      {/* ALT 3 NET YÖNLENDİRME KARTI */}
      <div className="bg-[#0b0b0a] border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-6">
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-stone-400 mb-3">
            Ne yapmak istersin? Aşağıdan seçip hemen başla
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 border border-white/15 bg-[#121210] divide-y md:divide-y-0 md:divide-x divide-white/15">
            <a
              href="/mimari"
              className="group p-5 flex flex-col justify-between gap-3.5 hover:bg-white/[0.05] transition"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#d9b88c]">01</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white transition" />
                </div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Kendi Odanı Tasarla
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Odanın fotoğrafını veya beğendiğin bir örnek fotoğrafı yükle; duvar boyasını,
                  parkeyi ve eşyaları değiştirip evinin bitmiş halini gör.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Odanı Tasarlamaya Başla</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </a>

            <button
              type="button"
              onClick={() => onStartLiveAR('hasagac-lilac-sandalye')}
              className="group p-5 text-left flex flex-col justify-between gap-3.5 hover:bg-white/[0.05] transition"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#d9b88c]">02</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white transition" />
                </div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Mobilyayı Evinde Gör
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Hiçbir uygulama indirmeden telefonunun kamerasını aç; koltuk, masa ya da
                  sandalyeyi kendi salonunda gerçek boyutunda yerleştirip bak.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Telefon Kamerasıyla Dene</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={onOpenBuilder}
              className="group p-5 text-left flex flex-col justify-between gap-3.5 hover:bg-white/[0.05] transition"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#d9b88c]">03</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white transition" />
                </div>
                <h2 className="font-display text-sm sm:text-base font-bold text-white">
                  Kendi Mobilyanı Ekle
                </h2>
                <p className="text-xs text-stone-400 leading-relaxed">
                  Mobilya mağazan veya atölyen varsa sadece ürün fotoğrafını yükle; müşterilerin
                  QR kod okutup o ürünü kendi evinde canlı denesin.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white group-hover:text-[#dfc29e] transition">
                <span>Mobilya Yükle</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
