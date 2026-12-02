import * as THREE from 'three';
import type { FloorMaterialKind, WallPattern } from './types';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [235, 232, 224];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function clamp255(v: number): number {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function shade(rgb: [number, number, number], delta: number): string {
  return `rgb(${clamp255(rgb[0] + delta)}, ${clamp255(rgb[1] + delta)}, ${clamp255(rgb[2] + delta)})`;
}

function seededRand(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) % 10000) / 10000;
  };
}

// Cache the expensive drawn HTMLCanvasElement strictly by (type + color), NOT by room repeat!
// Changing room width/depth/height updates repeat in 0.001 ms with ZERO pixel redrawing!
const CANVAS_CACHE = new Map<string, HTMLCanvasElement>();
const TEXTURE_CACHE = new Map<string, THREE.CanvasTexture>();
const MAX_CANVAS_ENTRIES = 36;
const MAX_TEX_ENTRIES = 64;

function getCachedCanvas(key: string, draw: () => HTMLCanvasElement): HTMLCanvasElement {
  const hit = CANVAS_CACHE.get(key);
  if (hit) {
    CANVAS_CACHE.delete(key);
    CANVAS_CACHE.set(key, hit);
    return hit;
  }
  if (CANVAS_CACHE.size >= MAX_CANVAS_ENTRIES) {
    const oldest = CANVAS_CACHE.keys().next().value;
    if (oldest) CANVAS_CACHE.delete(oldest);
  }
  const c = draw();
  CANVAS_CACHE.set(key, c);
  return c;
}

function getCachedTextureFromCanvas(
  baseKey: string,
  drawCanvas: () => HTMLCanvasElement,
  rx: number,
  ry: number,
  wrap = true
): THREE.CanvasTexture {
  // Share the drawn canvas by baseKey, but isolate CanvasTexture instances by bucketed repeat
  // so multi-room houses with different room sizes (e.g. Salon vs Koridor) never overwrite each other's repeat!
  const texKey = `${baseKey}:${Math.round(rx * 4)}:${Math.round(ry * 4)}`;
  const hit = TEXTURE_CACHE.get(texKey);
  if (hit) {
    hit.repeat.set(rx, ry);
    return hit;
  }
  if (TEXTURE_CACHE.size >= MAX_TEX_ENTRIES) {
    const oldest = TEXTURE_CACHE.keys().next().value;
    if (oldest) {
      TEXTURE_CACHE.get(oldest)?.dispose();
      TEXTURE_CACHE.delete(oldest);
    }
  }
  const canvas = getCachedCanvas(baseKey, drawCanvas);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (wrap) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  TEXTURE_CACHE.set(texKey, tex);
  return tex;
}

export function createFloorTexture(
  kind: FloorMaterialKind,
  tintHex: string,
  roomW: number,
  roomD: number
): THREE.CanvasTexture {
  const tileM = kind === 'travertine' || kind === 'marble' ? 1.4 : 1.65;
  const rx = Number(Math.max(1, roomW / tileM).toFixed(2));
  const ry = Number(Math.max(1, roomD / tileM).toFixed(2));
  const baseKey = `floor512:${kind}:${tintHex.toLowerCase()}`;

  return getCachedTextureFromCanvas(
    baseKey,
    () => {
      const size = 512;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d')!;
      const rgb = hexToRgb(tintHex);
      const rand = seededRand(kind.length * 911 + rgb[0] * 17);

      ctx.fillStyle = shade(rgb, 0);
      ctx.fillRect(0, 0, size, size);

      if (kind === 'herringbone_oak') {
        // Rich architectural Chevron / Herringbone parquet with realistic dark-to-warm walnut/oak plank variation
        const cols = 8;
        const rows = 14;
        const cw = size / cols;
        const rh = size / rows;
        for (let r = -2; r < rows + 2; r++) {
          for (let col = 0; col < cols; col++) {
            // Natural wood-board tonal variation (warm honey to rich smoked walnut) + subtle direction sheen shift
            const dirShift = col % 2 === 0 ? 7 : -7;
            const d = dirShift + (rand() - 0.5) * 42;
            const x = col * cw;
            const y = r * rh;
            const up = col % 2 === 0;
            ctx.save();
            ctx.beginPath();
            if (up) {
              ctx.moveTo(x, y);
              ctx.lineTo(x + cw, y + rh);
              ctx.lineTo(x + cw, y + rh * 2);
              ctx.lineTo(x, y + rh);
            } else {
              ctx.moveTo(x, y + rh);
              ctx.lineTo(x + cw, y);
              ctx.lineTo(x + cw, y + rh);
              ctx.lineTo(x, y + rh * 2);
            }
            ctx.closePath();
            ctx.fillStyle = shade(rgb, d);
            ctx.fill();
            ctx.clip();
            // Natural oak/walnut wood-grain fibers & subtle cathedral bands along each chevron plank!
            for (let g = 0; g < 12; g++) {
              const t = (g + 0.5) / 12;
              ctx.strokeStyle = shade(rgb, d + (rand() - 0.5) * 24);
              ctx.globalAlpha = 0.3;
              ctx.lineWidth = 1.0 + rand() * 1.6;
              ctx.beginPath();
              if (up) {
                ctx.moveTo(x, y + t * rh);
                ctx.lineTo(x + cw, y + rh + t * rh);
              } else {
                ctx.moveTo(x, y + rh + t * rh);
                ctx.lineTo(x + cw, y + t * rh);
              }
              ctx.stroke();
            }
            ctx.restore();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = 'rgba(26, 16, 8, 0.34)';
            ctx.lineWidth = 1.3;
            ctx.stroke();
          }
        }
      } else if (kind === 'plank_oak' || kind === 'plank_walnut') {
        const rows = 8;
        const rh = size / rows;
        for (let r = 0; r < rows; r++) {
          const y = r * rh;
          const offset = (r % 2) * (size * 0.45);
          for (let seg = -1; seg <= 2; seg++) {
            const x = seg * (size * 0.65) + offset;
            const pw = size * 0.65;
            const d = (rand() - 0.5) * 28;
            ctx.fillStyle = shade(rgb, d);
            ctx.fillRect(x, y, pw, rh);
            // Wood grain fibers along plank length
            for (let g = 0; g < 16; g++) {
              const gy = y + rand() * rh;
              ctx.strokeStyle = shade(rgb, d + (rand() - 0.5) * 22);
              ctx.globalAlpha = 0.24;
              ctx.lineWidth = 0.9 + rand() * 1.5;
              ctx.beginPath();
              ctx.moveTo(x, gy);
              ctx.bezierCurveTo(x + pw * 0.33, gy + (rand() - 0.5) * 5, x + pw * 0.67, gy + (rand() - 0.5) * 5, x + pw, gy);
              ctx.stroke();
            }
            ctx.globalAlpha = 1;
            ctx.strokeStyle = 'rgba(28, 18, 10, 0.32)';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(x, y, pw, rh);
          }
        }
      } else if (kind === 'travertine' || kind === 'marble') {
        const tiles = 2;
        const tw = size / tiles;
        for (let tx = 0; tx < tiles; tx++) {
          for (let ty = 0; ty < tiles; ty++) {
            ctx.fillStyle = shade(rgb, (rand() - 0.5) * 12);
            ctx.fillRect(tx * tw, ty * tw, tw, tw);
            // Soft cloud mineral depth
            for (let m = 0; m < 10; m++) {
              const mx = tx * tw + rand() * tw;
              const my = ty * tw + rand() * tw;
              const mr = 28 + rand() * 68;
              const md = (rand() - 0.5) * 14;
              const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr);
              mg.addColorStop(0, `rgba(${clamp255(rgb[0] + md)},${clamp255(rgb[1] + md)},${clamp255(rgb[2] + md)},0.22)`);
              mg.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = mg;
              ctx.fillRect(tx * tw, ty * tw, tw, tw);
            }
            const veinCount = kind === 'marble' ? 6 : 8;
            for (let v = 0; v < veinCount; v++) {
              ctx.strokeStyle =
                kind === 'marble'
                  ? `rgba(98, 94, 88, ${0.12 + rand() * 0.16})`
                  : `rgba(122, 108, 90, ${0.08 + rand() * 0.1})`;
              ctx.lineWidth = kind === 'marble' ? 1.2 + rand() * 2.4 : 1.0 + rand() * 1.6;
              ctx.beginPath();
              ctx.moveTo(tx * tw + rand() * tw, ty * tw);
              ctx.bezierCurveTo(
                tx * tw + rand() * tw,
                ty * tw + tw * 0.35,
                tx * tw + rand() * tw,
                ty * tw + tw * 0.7,
                tx * tw + rand() * tw,
                ty * tw + tw
              );
              ctx.stroke();
            }
            ctx.strokeStyle = 'rgba(65, 60, 52, 0.22)';
            ctx.lineWidth = 1.6;
            ctx.strokeRect(tx * tw, ty * tw, tw, tw);
          }
        }
      } else if (kind === 'microcement') {
        for (let i = 0; i < 220; i++) {
          const x = rand() * size;
          const y = rand() * size;
          const r = 14 + rand() * 44;
          const d = (rand() - 0.5) * 18;
          const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
          grad.addColorStop(0, `rgba(${clamp255(rgb[0] + d)},${clamp255(rgb[1] + d)},${clamp255(rgb[2] + d)},0.25)`);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(x - r, y - r, r * 2, r * 2);
        }
      } else if (kind === 'terrazzo') {
        const chipPalette = [
          'rgba(105, 92, 78, 0.52)',
          'rgba(178, 152, 122, 0.55)',
          'rgba(62, 62, 66, 0.45)',
          'rgba(248, 245, 238, 0.65)',
        ];
        for (let i = 0; i < 320; i++) {
          ctx.fillStyle = chipPalette[Math.floor(rand() * chipPalette.length)];
          ctx.fillRect(rand() * size, rand() * size, 4 + rand() * 10, 4 + rand() * 10);
        }
      }
      return c;
    },
    rx,
    ry,
    true
  );
}

export function createFloorBumpTexture(
  kind: FloorMaterialKind,
  roomW: number,
  roomD: number
): THREE.CanvasTexture {
  const tileM = kind === 'travertine' || kind === 'marble' ? 1.4 : 1.65;
  const rx = Number(Math.max(1, roomW / tileM).toFixed(2));
  const ry = Number(Math.max(1, roomD / tileM).toFixed(2));
  const baseKey = `floorBump512:${kind}`;
  const texKey = `${baseKey}:${Math.round(rx * 4)}:${Math.round(ry * 4)}`;
  const hit = TEXTURE_CACHE.get(texKey);
  if (hit) {
    hit.repeat.set(rx, ry);
    return hit;
  }
  const canvas = getCachedCanvas(baseKey, () => {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(kind.length * 1301 + 77);
    ctx.fillStyle = '#c8c8c8';
    ctx.fillRect(0, 0, size, size);

    if (kind === 'herringbone_oak') {
      const cols = 8;
      const rows = 14;
      const cw = size / cols;
      const rh = size / rows;
      for (let r = -2; r < rows + 2; r++) {
        for (let col = 0; col < cols; col++) {
          const x = col * cw;
          const y = r * rh;
          const up = col % 2 === 0;
          ctx.beginPath();
          if (up) {
            ctx.moveTo(x, y);
            ctx.lineTo(x + cw, y + rh);
            ctx.lineTo(x + cw, y + rh * 2);
            ctx.lineTo(x, y + rh);
          } else {
            ctx.moveTo(x, y + rh);
            ctx.lineTo(x + cw, y);
            ctx.lineTo(x + cw, y + rh);
            ctx.lineTo(x, y + rh * 2);
          }
          ctx.closePath();
          const v = clamp255(192 + (rand() - 0.5) * 26);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fill();
          ctx.strokeStyle = '#383838';
          ctx.lineWidth = 2.0;
          ctx.stroke();
        }
      }
    } else if (kind === 'plank_oak' || kind === 'plank_walnut') {
      const rows = 8;
      const rh = size / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        const offset = (r % 2) * (size * 0.45);
        for (let seg = -1; seg <= 2; seg++) {
          const x = seg * (size * 0.65) + offset;
          const v = clamp255(196 + (rand() - 0.5) * 24);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, size * 0.65, rh);
          ctx.strokeStyle = '#323232';
          ctx.lineWidth = 2.2;
          ctx.strokeRect(x, y, size * 0.65, rh);
        }
      }
    } else if (kind === 'travertine' || kind === 'marble') {
      const tw = size / 2;
      ctx.strokeStyle = '#555555';
      ctx.lineWidth = 2.4;
      for (let tx = 0; tx < 2; tx++) {
        for (let ty = 0; ty < 2; ty++) {
          ctx.strokeRect(tx * tw, ty * tw, tw, tw);
        }
      }
      for (let i = 0; i < 400; i++) {
        const v = clamp255(188 + (rand() - 0.5) * 36);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * size, rand() * size, 3 + rand() * 8, 2 + rand() * 4);
      }
    } else {
      for (let i = 0; i < 700; i++) {
        const v = clamp255(192 + (rand() - 0.5) * 44);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * size, rand() * size, 3 + rand() * 6, 3 + rand() * 6);
      }
    }
    return c;
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  TEXTURE_CACHE.set(texKey, tex);
  return tex;
}

/**
 * Generates a realistic architectural floor roughness map (plank-to-plank satin sheen variation
 * + matte micro-grooves) so sunlit window glare glides realistically across chevron wood & marble!
 */
export function createFloorRoughnessTexture(
  kind: FloorMaterialKind,
  roomW: number,
  roomD: number
): THREE.CanvasTexture {
  const tileM = kind === 'travertine' || kind === 'marble' ? 1.4 : 1.65;
  const rx = Number(Math.max(1, roomW / tileM).toFixed(2));
  const ry = Number(Math.max(1, roomD / tileM).toFixed(2));
  const baseKey = `floorRough512:${kind}`;
  const texKey = `${baseKey}:${Math.round(rx * 4)}:${Math.round(ry * 4)}`;
  const hit = TEXTURE_CACHE.get(texKey);
  if (hit) {
    hit.repeat.set(rx, ry);
    return hit;
  }
  const canvas = getCachedCanvas(baseKey, () => {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(kind.length * 1609 + 53);

    if (kind === 'herringbone_oak') {
      ctx.fillStyle = 'rgb(88,88,88)'; // ~0.34 satin wood base
      ctx.fillRect(0, 0, size, size);
      const cols = 8;
      const rows = 14;
      const cw = size / cols;
      const rh = size / rows;
      for (let r = -2; r < rows + 2; r++) {
        for (let col = 0; col < cols; col++) {
          const x = col * cw;
          const y = r * rh;
          const up = col % 2 === 0;
          ctx.beginPath();
          if (up) {
            ctx.moveTo(x, y);
            ctx.lineTo(x + cw, y + rh);
            ctx.lineTo(x + cw, y + rh * 2);
            ctx.lineTo(x, y + rh);
          } else {
            ctx.moveTo(x, y + rh);
            ctx.lineTo(x + cw, y);
            ctx.lineTo(x + cw, y + rh);
            ctx.lineTo(x, y + rh * 2);
          }
          ctx.closePath();
          // Alternate plank angle slight satin variation (0.25..0.40) -> catches window specular streaks!
          const v = clamp255((up ? 74 : 92) + (rand() - 0.5) * 26);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fill();
          ctx.strokeStyle = 'rgb(218,218,218)'; // matte seam groove
          ctx.lineWidth = 2.0;
          ctx.stroke();
        }
      }
    } else if (kind === 'plank_oak' || kind === 'plank_walnut') {
      ctx.fillStyle = 'rgb(96,96,96)';
      ctx.fillRect(0, 0, size, size);
      const rows = 8;
      const rh = size / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        const offset = (r % 2) * (size * 0.45);
        for (let seg = -1; seg <= 2; seg++) {
          const x = seg * (size * 0.65) + offset;
          const v = clamp255(84 + (rand() - 0.5) * 26);
          ctx.fillStyle = `rgb(${v},${v},${v})`;
          ctx.fillRect(x, y, size * 0.65, rh);
          ctx.strokeStyle = 'rgb(215,215,215)';
          ctx.lineWidth = 2.2;
          ctx.strokeRect(x, y, size * 0.65, rh);
        }
      }
    } else if (kind === 'marble') {
      ctx.fillStyle = 'rgb(36,36,36)'; // polished marble ~0.14
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 60; i++) {
        const v = clamp255(34 + rand() * 34);
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(rand() * size, rand() * size, 24 + rand() * 64, 14 + rand() * 48);
      }
      ctx.strokeStyle = 'rgb(185,185,185)';
      ctx.lineWidth = 2.4;
      ctx.strokeRect(0, 0, size / 2, size / 2);
      ctx.strokeRect(size / 2, size / 2, size / 2, size / 2);
    } else {
      const base = kind === 'terrazzo' ? 76 : kind === 'travertine' ? 105 : 138;
      ctx.fillStyle = `rgb(${base},${base},${base})`;
      ctx.fillRect(0, 0, size, size);
      for (let i = 0; i < 160; i++) {
        const v = clamp255(base + (rand() - 0.5) * 38);
        ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
        ctx.fillRect(rand() * size, rand() * size, 12 + rand() * 36, 12 + rand() * 36);
      }
    }
    return c;
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  TEXTURE_CACHE.set(texKey, tex);
  return tex;
}

export function createLambriWoodTextures(colorHex: string): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const keyBase = `lambriWood:${colorHex.toLowerCase()}`;
  const mapKey = `${keyBase}:map`;
  const bumpKey = `${keyBase}:bump`;
  const hitMap = TEXTURE_CACHE.get(mapKey);
  const hitBump = TEXTURE_CACHE.get(bumpKey);
  if (hitMap && hitBump) return { map: hitMap, bumpMap: hitBump };

  const rgb = hexToRgb(colorHex);
  const lum = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
  const isLightLacquer = lum > 205;

  const mapCanvas = getCachedCanvas(mapKey, () => {
    const w = 512;
    const h = 512;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(rgb[0] * 19 + rgb[1] * 37 + rgb[2] * 53 + 911);

    ctx.fillStyle = shade(rgb, 0);
    ctx.fillRect(0, 0, w, h);

    // Rich vertical timber grain fibers & subtle cathedral wood streaks (soft satin for light lacquer)
    const grainStrength = isLightLacquer ? 5 : 18;
    const streaks = isLightLacquer ? 110 : 260;
    for (let i = 0; i < streaks; i++) {
      const x = rand() * w;
      const sw = 0.8 + rand() * 3.4;
      const delta = (rand() - 0.5) * grainStrength * 2;
      ctx.fillStyle = shade(rgb, delta);
      ctx.globalAlpha = isLightLacquer ? 0.18 : 0.26 + rand() * 0.22;
      ctx.fillRect(x, 0, sw, h);
    }
    if (!isLightLacquer) {
      // Fine elongated wood pores & organic wavy growth-ring veins
      for (let i = 0; i < 42; i++) {
        const bx = rand() * w;
        ctx.strokeStyle = shade(rgb, -24 + (rand() - 0.5) * 14);
        ctx.globalAlpha = 0.14 + rand() * 0.14;
        ctx.lineWidth = 0.8 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(bx, 0);
        const sway = (rand() - 0.5) * 14;
        ctx.bezierCurveTo(bx + sway, h * 0.33, bx - sway, h * 0.67, bx + sway * 0.4, h);
        ctx.stroke();
      }
      for (let i = 0; i < 240; i++) {
        ctx.fillStyle = shade(rgb, -30);
        ctx.globalAlpha = 0.18;
        ctx.fillRect(rand() * w, rand() * h, 1, 8 + rand() * 24);
      }
    }
    ctx.globalAlpha = 1;
    return c;
  });

  const bumpCanvas = getCachedCanvas(bumpKey, () => {
    const w = 256;
    const h = 256;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(rgb[0] * 17 + 409);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    const amp = isLightLacquer ? 10 : 34;
    for (let i = 0; i < 190; i++) {
      const v = clamp255(128 + (rand() - 0.5) * amp * 2);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rand() * w, 0, 1 + rand() * 2.5, h);
    }
    return c;
  });

  const map = new THREE.CanvasTexture(mapCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  TEXTURE_CACHE.set(mapKey, map);
  TEXTURE_CACHE.set(bumpKey, bumpMap);
  return { map, bumpMap };
}

export function createWallTexture(pattern: WallPattern, colorHex: string, repeatX?: number, repeatY?: number): THREE.CanvasTexture {
  const perMeter = pattern === 'slats' ? 1.15 : pattern === 'boiserie' ? 0.68 : 0.72;
  const rx = Number((repeatX ?? perMeter).toFixed(2));
  const ry = Number((repeatY ?? perMeter).toFixed(2));
  const canvasKey = `wallCanvas:${pattern}:${colorHex.toLowerCase()}`;
  // Bucket repeat slightly for zones so dragging sliders reuses cached canvas instantaneously!
  const texKey = `${canvasKey}:${Math.round(rx * 2)}:${Math.round(ry * 2)}`;

  const hit = TEXTURE_CACHE.get(texKey);
  if (hit) return hit;

  if (TEXTURE_CACHE.size >= MAX_TEX_ENTRIES) {
    const oldest = TEXTURE_CACHE.keys().next().value;
    if (oldest) {
      TEXTURE_CACHE.get(oldest)?.dispose();
      TEXTURE_CACHE.delete(oldest);
    }
  }

  const canvas = getCachedCanvas(canvasKey, () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const rgb = hexToRgb(colorHex);
    const rand = seededRand(pattern.length * 733 + rgb[0] * 31 + rgb[1] * 13);

    ctx.fillStyle = shade(rgb, 0);
    ctx.fillRect(0, 0, size, size);

    if (pattern === 'smooth') {
      // Silky architectural limewash matte plaster: subtle micro-grain & whisper-soft vertical trowel sheen (ZERO blotchy circles!)
      const img = ctx.getImageData(0, 0, size, size);
      const data = img.data;
      for (let i = 0; i < data.length; i += 4) {
        const n = (rand() - 0.5) * 4.5;
        data[i] = clamp255(rgb[0] + n);
        data[i + 1] = clamp255(rgb[1] + n);
        data[i + 2] = clamp255(rgb[2] + n);
        data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      // Whisper-soft seamless horizontal gradient band (+/- 2 RGB) for subtle natural mineral limewash depth
      const lg = ctx.createLinearGradient(0, 0, 0, size);
      lg.addColorStop(0, `rgba(${clamp255(rgb[0] + 3)},${clamp255(rgb[1] + 3)},${clamp255(rgb[2] + 2)},0.18)`);
      lg.addColorStop(0.5, `rgba(${clamp255(rgb[0] - 2)},${clamp255(rgb[1] - 2)},${clamp255(rgb[2] - 2)},0.14)`);
      lg.addColorStop(1, `rgba(${clamp255(rgb[0] + 3)},${clamp255(rgb[1] + 3)},${clamp255(rgb[2] + 2)},0.18)`);
      ctx.fillStyle = lg;
      ctx.fillRect(0, 0, size, size);
    } else if (pattern === 'boiserie') {
      const pad = 18;
      ctx.strokeStyle = shade(rgb, -24);
      ctx.lineWidth = 6;
      ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);
      ctx.strokeStyle = shade(rgb, 18);
      ctx.lineWidth = 2.5;
      ctx.strokeRect(pad + 3, pad + 3, size - (pad + 3) * 2, size - (pad + 3) * 2);
      ctx.strokeStyle = shade(rgb, -14);
      ctx.lineWidth = 2;
      ctx.strokeRect(pad + 10, pad + 10, size - (pad + 10) * 2, size - (pad + 10) * 2);
    } else if (pattern === 'slats') {
      ctx.fillStyle = '#232220';
      ctx.fillRect(0, 0, size, size);
      const slats = 12;
      const pitch = size / slats;
      const slatW = pitch * 0.64;
      for (let i = 0; i < slats; i++) {
        const x = i * pitch + pitch * 0.18;
        const d = (rand() - 0.5) * 16;
        const grad = ctx.createLinearGradient(x, 0, x + slatW, 0);
        grad.addColorStop(0, shade(rgb, d - 16));
        grad.addColorStop(0.25, shade(rgb, d + 8));
        grad.addColorStop(1, shade(rgb, d - 20));
        ctx.fillStyle = grad;
        ctx.fillRect(x, 0, slatW, size);
      }
    } else if (pattern === 'marble') {
      for (let v = 0; v < 7; v++) {
        ctx.strokeStyle = `rgba(110, 104, 96, ${0.1 + rand() * 0.15})`;
        ctx.lineWidth = 1 + rand() * 2;
        ctx.beginPath();
        ctx.moveTo(rand() * size, 0);
        ctx.bezierCurveTo(rand() * size, size * 0.35, rand() * size, size * 0.7, rand() * size, size);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(80,75,68,0.14)';
      ctx.lineWidth = 1;
      ctx.strokeRect(1, 1, size - 2, size - 2);
    } else if (pattern === 'mirror') {
      const grad = ctx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, '#dde6ed');
      grad.addColorStop(0.35, '#f6f9fc');
      grad.addColorStop(0.6, '#c8d4de');
      grad.addColorStop(1, '#e8eff5');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      ctx.strokeStyle = 'rgba(30,30,30,0.22)';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, size - 4, size - 4);
    } else if (pattern === 'concrete') {
      for (let i = 0; i < 120; i++) {
        const x = rand() * size;
        const y = rand() * size;
        const r = 8 + rand() * 24;
        const d = (rand() - 0.5) * 24;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, `rgba(${clamp255(rgb[0] + d)},${clamp255(rgb[1] + d)},${clamp255(rgb[2] + d)},0.3)`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
      }
      ctx.strokeStyle = 'rgba(40,40,40,0.16)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(1, 1, size - 2, size - 2);
    } else if (pattern === 'stone') {
      const rows = 6;
      const rh = size / rows;
      for (let r = 0; r < rows; r++) {
        const y = r * rh;
        const off = (r % 2) * 58;
        for (let cIdx = -1; cIdx <= 3; cIdx++) {
          const bw = 96 + (cIdx % 2) * 20;
          const x = cIdx * 108 + off;
          ctx.fillStyle = shade(rgb, (rand() - 0.5) * 20);
          ctx.fillRect(x, y, bw, rh);
          ctx.strokeStyle = 'rgba(50,45,38,0.22)';
          ctx.lineWidth = 1.2;
          ctx.strokeRect(x, y, bw, rh);
        }
      }
    } else if (pattern === 'wallpaper') {
      for (let x = 0; x < size; x += 4) {
        ctx.fillStyle = x % 8 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.04)';
        ctx.fillRect(x, 0, 2, size);
      }
    }
    return c;
  });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 6;
  tex.needsUpdate = true;
  TEXTURE_CACHE.set(texKey, tex);
  return tex;
}

export function createWallBumpTexture(pattern: WallPattern, repeatX?: number, repeatY?: number): THREE.CanvasTexture {
  const perMeter = pattern === 'slats' ? 1.15 : pattern === 'boiserie' ? 0.68 : 0.72;
  const rx = Number((repeatX ?? perMeter).toFixed(2));
  const ry = Number((repeatY ?? perMeter).toFixed(2));
  const canvasKey = `wallBump:${pattern}`;
  const texKey = `${canvasKey}:${Math.round(rx * 2)}:${Math.round(ry * 2)}`;
  const hit = TEXTURE_CACHE.get(texKey);
  if (hit) return hit;

  const canvas = getCachedCanvas(canvasKey, () => {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(pattern.length * 1013 + 31);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, size, size);

    if (pattern === 'boiserie') {
      const pad = 18;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 7;
      ctx.strokeRect(pad, pad, size - pad * 2, size - pad * 2);
      ctx.strokeStyle = '#383838';
      ctx.lineWidth = 2;
      ctx.strokeRect(pad + 8, pad + 8, size - (pad + 8) * 2, size - (pad + 8) * 2);
    } else if (pattern === 'stone' || pattern === 'concrete') {
      for (let i = 0; i < 450; i++) {
        const v = clamp255(128 + (rand() - 0.5) * 90);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * size, rand() * size, 3 + rand() * 8, 3 + rand() * 8);
      }
    } else {
      // Fine architectural matte plaster grain
      for (let i = 0; i < 600; i++) {
        const v = clamp255(128 + (rand() - 0.5) * 34);
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 3, 2 + rand() * 3);
      }
    }
    return c;
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 6;
  tex.needsUpdate = true;
  TEXTURE_CACHE.set(texKey, tex);
  return tex;
}

export function createWovenRugTexture(baseHex: string, borderHex: string): THREE.CanvasTexture {
  const key = `rug:${baseHex.toLowerCase()}:${borderHex.toLowerCase()}`;
  return getCachedTextureFromCanvas(
    key,
    () => {
      const size = 256;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d')!;
      const rgb = hexToRgb(baseHex);
      const rand = seededRand(rgb[0] * 19 + 42);

      ctx.fillStyle = shade(rgb, 0);
      ctx.fillRect(0, 0, size, size);

      for (let y = 0; y < size; y += 3) {
        for (let x = 0; x < size; x += 6) {
          ctx.fillStyle = shade(rgb, (rand() - 0.5) * 14);
          ctx.fillRect(x, y, 5, 2);
        }
      }

      ctx.strokeStyle = borderHex;
      ctx.lineWidth = 6;
      ctx.strokeRect(14, 14, size - 28, size - 28);
      ctx.lineWidth = 1.5;
      ctx.strokeRect(24, 24, size - 48, size - 48);
      return c;
    },
    1,
    1,
    false
  );
}
