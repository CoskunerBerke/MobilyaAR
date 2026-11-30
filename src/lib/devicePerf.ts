// Adaptive device & GPU tier detection for Phone, iPad/Tablet, Smart TV, and Desktop.
// Keeps the landing page locked at smooth 60fps across every screen without melting mobile/TV GPUs.

export type DeviceFormFactor = 'phone' | 'tablet' | 'tv' | 'desktop';
export type PerfTier = 'low' | 'balanced' | 'high';

export interface DevicePerfProfile {
  formFactor: DeviceFormFactor;
  tier: PerfTier;
  isTouch: boolean;
  isSmartTv: boolean;
  prefersReducedMotion: boolean;
  maxDpr: number;
  shadowMapSize: number;
  antialias: boolean;
  targetFps: number;
  maxAniso: number;
  useEnvMap: boolean;
}

const SMART_TV_UA =
  /SmartTV|SMART-TV|Tizen|Web0S|WebOS|BRAVIA|HbbTV|VIDAA|NetCast|Viera|GoogleTV|Android TV|AFT[A-Z0-9]|AppleTV|Xbox|PlayStation|CrKey|Roku|Opera TV/i;

export function detectDevicePerf(): DevicePerfProfile {
  if (typeof window === 'undefined') {
    return {
      formFactor: 'desktop',
      tier: 'balanced',
      isTouch: false,
      isSmartTv: false,
      prefersReducedMotion: false,
      maxDpr: 1.5,
      shadowMapSize: 1024,
      antialias: true,
      targetFps: 60,
      maxAniso: 4,
      useEnvMap: true,
    };
  }

  const ua = navigator.userAgent || '';
  const w = window.innerWidth || 1280;
  const h = window.innerHeight || 720;
  const dpr = window.devicePixelRatio || 1;
  const cores = navigator.hardwareConcurrency || 4;
  const memGb = (navigator as unknown as { deviceMemory?: number }).deviceMemory || 4;
  const isSmartTv = SMART_TV_UA.test(ua);
  const isTouch =
    window.matchMedia?.('(pointer: coarse)')?.matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0;
  const prefersReducedMotion = Boolean(
    window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
  );

  // Detect iPadOS 13+ which reports Macintosh UA with touch points
  const isIpad =
    /iPad/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1);

  let formFactor: DeviceFormFactor = 'desktop';
  if (isSmartTv) {
    formFactor = 'tv';
  } else if (isIpad || (isTouch && Math.min(w, h) >= 600)) {
    formFactor = 'tablet';
  } else if (isTouch || w < 768) {
    formFactor = 'phone';
  }

  let tier: PerfTier = 'high';
  if (isSmartTv || cores <= 2 || memGb <= 2) {
    tier = 'low';
  } else if (formFactor === 'phone' || formFactor === 'tablet' || cores <= 4 || memGb <= 4) {
    tier = 'balanced';
  }

  if (tier === 'low') {
    return {
      formFactor,
      tier,
      isTouch,
      isSmartTv,
      prefersReducedMotion,
      maxDpr: 1,
      shadowMapSize: 512,
      antialias: false,
      targetFps: 30,
      maxAniso: 1,
      useEnvMap: false,
    };
  }

  if (tier === 'balanced') {
    return {
      formFactor,
      tier,
      isTouch,
      isSmartTv,
      prefersReducedMotion,
      maxDpr: Math.min(dpr, formFactor === 'phone' ? 1.25 : 1.35),
      shadowMapSize: 512,
      antialias: true,
      targetFps: 60,
      maxAniso: 2,
      useEnvMap: true,
    };
  }

  return {
    formFactor,
    tier,
    isTouch,
    isSmartTv,
    prefersReducedMotion,
    maxDpr: Math.min(dpr, 1.5),
    shadowMapSize: 1024,
    antialias: true,
    targetFps: 60,
    maxAniso: 4,
    useEnvMap: true,
  };
}
