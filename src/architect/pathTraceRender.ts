import * as THREE from 'three';
import { GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';

/**
 * REAL physically-based path-traced render of the LIVE 3D scene.
 *
 * Unlike a generative image model, this renders the exact same triangles, camera and furniture
 * coordinates the user sees in the 3D viewport, so NOTHING can move, change shape or be re-invented.
 * Lighting = real global illumination (sun + sky through the windows + LED coves), soft contact shadows,
 * true bounced light and PBR materials (velvet, walnut, chrome, glass).
 */
export interface PathTraceContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  /** Objects that must NOT appear in a final render (selection boxes, guides, sun orb, sky dome mesh, ...) */
  hideObjects: THREE.Object3D[];
  /** Raster-only helper lights (hemisphere / fake bounce) that the path tracer replaces with real GI */
  rasterOnlyLights: THREE.Light[];
}

export interface PathTraceQuality {
  id: 'draft' | 'balanced' | 'high';
  label: string;
  heightPx: number;
  samples: number;
  bounces: number;
  textureSize: number;
}

export const PATH_TRACE_QUALITIES: PathTraceQuality[] = [
  { id: 'draft', label: 'Hızlı Önizleme', heightPx: 720, samples: 96, bounces: 4, textureSize: 1024 },
  { id: 'balanced', label: 'Dengeli', heightPx: 1080, samples: 300, bounces: 5, textureSize: 1536 },
  { id: 'high', label: 'Yüksek Kalite', heightPx: 1440, samples: 800, bounces: 6, textureSize: 2048 },
];

export interface PathTraceProgress {
  phase: 'preparing' | 'building' | 'sampling' | 'done';
  samples: number;
  targetSamples: number;
  previewDataUrl?: string;
}

export interface PathTraceOptions {
  quality: PathTraceQuality;
  /** Aspect ratio (w / h) of the live viewport so the render frames exactly like the 3D view */
  aspect: number;
  /** Exposure of the final photo */
  exposure?: number;
  signal?: AbortSignal;
  onProgress?: (p: PathTraceProgress) => void;
}

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export function isPathTracingSupported(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    return Boolean(gl);
  } catch {
    return false;
  }
}

export async function renderPathTracedScene(
  ctx: PathTraceContext,
  opts: PathTraceOptions
): Promise<{ dataUrl: string; samples: number; width: number; height: number }> {
  const { scene, camera } = ctx;
  const q = opts.quality;
  const height = q.heightPx;
  const width = Math.max(320, Math.round(height * Math.max(0.5, Math.min(3, opts.aspect))));

  opts.onProgress?.({ phase: 'preparing', samples: 0, targetSamples: q.samples });
  // Let React paint the "hazırlanıyor" state FIRST. The live viewport's render loop re-toggles object visibility
  // (e.g. the exterior sky dome) every frame, so ALL scene edits below must run synchronously with no awaits
  // until the BVH is built.
  await nextFrame();
  await nextFrame();

  // --- 1) Temporarily turn the live raster scene into a clean path-trace scene (always restored in finally) ---
  const hidden: Array<{ obj: THREE.Object3D; visible: boolean }> = [];
  const hide = (obj: THREE.Object3D) => {
    if (!obj.visible) return;
    hidden.push({ obj, visible: obj.visible });
    obj.visible = false;
  };
  for (const o of ctx.hideObjects) hide(o);
  scene.traverse((obj) => {
    const anyObj = obj as THREE.Object3D & { isLine?: boolean; isSprite?: boolean; isPoints?: boolean };
    if (
      anyObj.isLine ||
      anyObj.isSprite ||
      anyObj.isPoints ||
      obj.userData?.isShadowGhost ||
      obj.userData?.isSkyDome ||
      obj.userData?.isContactShadow
    ) {
      hide(obj);
    }
  });

  // Path tracer reads many PBR fields (color / emissive / sheenColor / specularColor ...). The live scene mixes custom,
  // shader-patched and glTF materials, so every mesh gets a CLEAN physical-material twin built only from the
  // standard fields we trust (originals restored in finally). Shadow-catcher decals are hidden.
  const swappedMaterials: Array<{ mesh: THREE.Mesh; original: THREE.Material | THREE.Material[] }> = [];
  const twinCache = new Map<THREE.Material, THREE.Material>();
  const createdTwins: THREE.Material[] = [];
  const makeTwin = (src: THREE.Material | undefined): THREE.Material => {
    const key = src as THREE.Material;
    if (src && twinCache.has(key)) return twinCache.get(key)!;
    const s = (src || {}) as Record<string, unknown>;
    const isCol = (c: unknown): c is THREE.Color => Boolean(c && (c as THREE.Color).isColor);
    const isTex = (t: unknown): t is THREE.Texture => Boolean(t && (t as THREE.Texture).isTexture);
    const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    const twin = new THREE.MeshPhysicalMaterial({
      color: isCol(s.color) ? s.color.clone() : new THREE.Color(0xd8d2c6),
      roughness: num(s.roughness, 0.85),
      metalness: num(s.metalness, 0),
      opacity: num(s.opacity, 1),
      transparent: Boolean(s.transparent),
      side: typeof s.side === 'number' ? (s.side as THREE.Side) : THREE.FrontSide,
      alphaTest: num(s.alphaTest, 0),
    });
    if (isTex(s.map)) twin.map = s.map;
    if (isTex(s.roughnessMap)) twin.roughnessMap = s.roughnessMap;
    if (isTex(s.metalnessMap)) twin.metalnessMap = s.metalnessMap;
    if (isTex(s.normalMap)) {
      twin.normalMap = s.normalMap;
      if (s.normalScale && (s.normalScale as THREE.Vector2).isVector2) {
        twin.normalScale = (s.normalScale as THREE.Vector2).clone();
      }
    }
    if (isTex(s.alphaMap)) twin.alphaMap = s.alphaMap;
    if (isCol(s.emissive)) {
      twin.emissive = s.emissive.clone();
      twin.emissiveIntensity = num(s.emissiveIntensity, 1);
      if (isTex(s.emissiveMap)) twin.emissiveMap = s.emissiveMap;
    }
    const transmission = num(s.transmission, 0);
    if (transmission > 0) {
      twin.transmission = transmission;
      twin.ior = num(s.ior, 1.5);
      twin.thickness = num(s.thickness, 0.02);
    }
    createdTwins.push(twin);
    if (src) twinCache.set(key, twin);
    return twin;
  };
  scene.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.length && mats.every((m) => m && (m as THREE.Material & { isShadowMaterial?: boolean }).isShadowMaterial)) {
      hide(mesh);
      return;
    }
    swappedMaterials.push({ mesh, original: mesh.material });
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(makeTwin) : makeTwin(mesh.material);
  });

  const lightRestore = ctx.rasterOnlyLights.map((l) => ({ l, intensity: l.intensity, visible: l.visible }));
  for (const r of lightRestore) {
    r.l.intensity = 0;
    r.l.visible = false;
  }

  const prevEnv = scene.environment;
  const prevBg = scene.background;
  const prevEnvIntensity = (scene as THREE.Scene & { environmentIntensity?: number }).environmentIntensity;
  const prevBgIntensity = (scene as THREE.Scene & { backgroundIntensity?: number }).backgroundIntensity;

  // Bright natural sky seen through the windows & lighting the room (soft sky dome + warm horizon)
  const sky = new GradientEquirectTexture(32);
  sky.topColor.set(0x6fa8e8);
  sky.bottomColor.set(0xf2ece2);
  sky.exponent = 1.6;
  sky.update();
  scene.environment = sky;
  scene.background = sky;
  (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = 1.35;
  (scene as THREE.Scene & { backgroundIntensity: number }).backgroundIntensity = 1.0;

  const renderer = new THREE.WebGLRenderer({
    antialias: false,
    preserveDrawingBuffer: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.exposure ?? 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const ptCamera = camera.clone() as THREE.PerspectiveCamera;
  ptCamera.aspect = width / height;
  ptCamera.updateProjectionMatrix();
  ptCamera.updateMatrixWorld(true);

  const tracer = new WebGLPathTracer(renderer);
  tracer.bounces = q.bounces;
  tracer.transmissiveBounces = 8;
  tracer.filterGlossyFactor = 0.5;
  tracer.rasterizeScene = false;
  tracer.dynamicLowRes = false;
  tracer.renderScale = 1;
  tracer.minSamples = 0;
  tracer.fadeDuration = 0;
  tracer.textureSize.set(q.textureSize, q.textureSize);
  tracer.tiles.set(2, 2);

  let finalUrl = '';
  let finalSamples = 0;
  try {
    opts.onProgress?.({ phase: 'building', samples: 0, targetSamples: q.samples });
    // Diagnostic validation: every material the tracer will read must expose real THREE.Color fields
    const offenders: string[] = [];
    let meshCount = 0;
    scene.traverseVisible((obj) => {
      const holder = obj as THREE.Object3D & { material?: THREE.Material | THREE.Material[] };
      if (!holder.material) return;
      if ((obj as THREE.Mesh).isMesh) meshCount++;
      const mats = Array.isArray(holder.material) ? holder.material : [holder.material];
      mats.forEach((m, i) => {
        const mm = m as unknown as Record<string, { r?: number } | undefined> | undefined;
        const bad = ['color', 'emissive', 'sheenColor', 'specularColor', 'attenuationColor'].filter((k) => {
          if (!mm) return true;
          const present = k in (mm as object);
          if (k === 'color') return !present || typeof mm[k]?.r !== 'number';
          return present && typeof mm[k]?.r !== 'number';
        });
        if (bad.length) {
          offenders.push(
            `${obj.name || obj.type}#${i}<${(m as THREE.Material | undefined)?.type}${(obj as THREE.Mesh).isMesh ? '' : '/nonmesh:' + obj.type}>:${bad.join('+')}`
          );
        }
      });
    });
    if (offenders.length) {
      throw new Error(`Uyumsuz malzeme (${meshCount} mesh): ${offenders.slice(0, 8).join(', ')}`);
    }
    // Synchronous BVH build (a few seconds for ~400k triangles); the UI already shows "hazırlanıyor"
    tracer.setScene(scene, ptCamera);

    // --- 2) Progressive sampling ---
    let perFrame = 1;
    let lastT = performance.now();
    let lastPreview = 0;
    while (tracer.samples < q.samples) {
      if (opts.signal?.aborted) break;
      for (let i = 0; i < perFrame; i++) tracer.renderSample();
      await nextFrame();
      const now = performance.now();
      const dt = now - lastT;
      lastT = now;
      if (dt < 22 && perFrame < 8) perFrame += 1;
      else if (dt > 70 && perFrame > 1) perFrame -= 1;

      let preview: string | undefined;
      if (tracer.samples - lastPreview >= 24) {
        lastPreview = tracer.samples;
        preview = renderer.domElement.toDataURL('image/jpeg', 0.7);
      }
      opts.onProgress?.({
        phase: 'sampling',
        samples: Math.floor(tracer.samples),
        targetSamples: q.samples,
        previewDataUrl: preview,
      });
    }

    finalSamples = Math.floor(tracer.samples);
    finalUrl = renderer.domElement.toDataURL('image/jpeg', 0.95);
    opts.onProgress?.({ phase: 'done', samples: finalSamples, targetSamples: q.samples, previewDataUrl: finalUrl });
  } catch (err) {
    const e = err as Error;
    const frames = (e?.stack || '')
      .split('\n')
      .slice(1, 5)
      .map((s) => s.trim().replace(/\(?https?:\/\/[^/]+\/assets\//, '('))
      .join(' | ');
    console.error('[PathTrace] failed', err);
    throw new Error(`${e?.message || 'Path tracing hatası'} [${frames}]`);
  } finally {
    try {
      tracer.dispose();
    } catch {
      /* ignore */
    }
    try {
      sky.dispose();
    } catch {
      /* ignore */
    }
    renderer.dispose();
    renderer.forceContextLoss();

    scene.environment = prevEnv;
    scene.background = prevBg;
    if (prevEnvIntensity !== undefined) {
      (scene as THREE.Scene & { environmentIntensity: number }).environmentIntensity = prevEnvIntensity;
    }
    if (prevBgIntensity !== undefined) {
      (scene as THREE.Scene & { backgroundIntensity: number }).backgroundIntensity = prevBgIntensity;
    }
    for (const r of lightRestore) {
      r.l.intensity = r.intensity;
      r.l.visible = r.visible;
    }
    for (const h of hidden) h.obj.visible = h.visible;
    for (const s of swappedMaterials) s.mesh.material = s.original;
    for (const t of createdTwins) t.dispose();
  }

  if (!finalUrl) throw new Error('Render iptal edildi.');
  return { dataUrl: finalUrl, samples: finalSamples, width, height };
}
