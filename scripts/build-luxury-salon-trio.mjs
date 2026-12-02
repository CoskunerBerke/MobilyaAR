import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';

const MODELS_DIR = path.resolve('public/models');
const THUMBS_DIR = path.resolve('public/ikea-thumbs');
fs.mkdirSync(MODELS_DIR, { recursive: true });
fs.mkdirSync(THUMBS_DIR, { recursive: true });

const io = new NodeIO();

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}
function clamp255(v) {
  return clamp(Math.round(v), 0, 255);
}
function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Deterministic fast tileable 2D value noise (100% seamless, zero kaleidoscope/diamond artifacts!) */
function makeTileableNoise(gridW, gridH, seed) {
  let s = seed >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const grid = new Float32Array(gridW * gridH);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();

  return (u, v) => {
    const x = ((u % 1) + 1) % 1 * gridW;
    const y = ((v % 1) + 1) % 1 * gridH;
    const x0 = Math.floor(x) % gridW;
    const y0 = Math.floor(y) % gridH;
    const x1 = (x0 + 1) % gridW;
    const y1 = (y0 + 1) % gridH;
    const fx = x - Math.floor(x);
    const fy = y - Math.floor(y);
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = grid[y0 * gridW + x0];
    const b = grid[y0 * gridW + x1];
    const c = grid[y1 * gridW + x0];
    const d = grid[y1 * gridW + x1];
    return a * (1 - sx) * (1 - sy) + b * sx * (1 - sy) + c * (1 - sx) * sy + d * sx * sy;
  };
}

/**
 * Generates ultra-clean, 100% seamless (zero diamond/kaleidoscope artifact!) 1024x1024 PBR fabric textures
 * tuned to the exact showroom color, velvet nap sheen, and jacquard slub weave of each product!
 */
async function generateLuxuryFabricTextures(opts) {
  const {
    size = 512,
    seed = 42,
    baseRgb = [146, 146, 148],
    sheenRgb = [174, 174, 176],
    mottleStrength = 0.25,
    weaveFreq = 128,
    weaveAmp = 0.08,
    verticalPleatStripes = 0, // >0 adds subtle fine vertical gathered pleat shading
    normalStrength = 1.6,
  } = opts;

  const n1 = makeTileableNoise(8, 8, seed);
  const n2 = makeTileableNoise(24, 24, seed + 17);
  const n3 = makeTileableNoise(64, 64, seed + 53);
  const nSlub = makeTileableNoise(16, 48, seed + 91);

  const rgb = Buffer.alloc(size * size * 3);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      // Soft velvet brush & distressed jacquard metallic slub mottling (completely seamless!)
      const cloud = n1(u, v) * 0.55 + n2(u, v) * 0.30 + n3(u, v) * 0.15;
      const slub = nSlub(u, v) * 0.5 + nSlub(v, u) * 0.5;
      const warp = Math.sin(u * Math.PI * 2 * weaveFreq) * 0.5 + 0.5;
      const weft = Math.sin(v * Math.PI * 2 * weaveFreq) * 0.5 + 0.5;
      const weave = (warp * 0.5 + weft * 0.5 - 0.5) * weaveAmp;

      // Subtle mottled jacquard sheen islands (matches Berke's petrol armchair & champagne sofa!)
      const mottle = smoothstep(0.42, 0.72, cloud * 0.65 + slub * 0.35) * mottleStrength;
      const microTone = (cloud - 0.5) * 0.10 + weave;

      let pleatMul = 1.0;
      let pleatH = 0;
      if (verticalPleatStripes > 0) {
        const pw =
          Math.sin(u * Math.PI * 2 * verticalPleatStripes) * 0.62 +
          Math.sin(u * Math.PI * 4 * verticalPleatStripes + 0.8) * 0.24 +
          Math.cos(u * Math.PI * 2 * (verticalPleatStripes * 0.5) - 0.4) * 0.14;
        pleatMul = 0.88 + pw * 0.12;
        pleatH = pw * 0.28;
      }

      const idx = y * size + x;
      height[idx] = clamp(0.5 + microTone * 1.4 + mottle * 0.25 + pleatH, 0, 1);

      for (let c = 0; c < 3; c++) {
        const col = (baseRgb[c] * (1 - mottle) + sheenRgb[c] * mottle) * (1 + microTone) * pleatMul;
        rgb[idx * 3 + c] = clamp255(col);
      }
    }
  }

  const normal = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * normalStrength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * normalStrength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 3;
      normal[idx] = clamp255((-dx * inv * 0.5 + 0.5) * 255);
      normal[idx + 1] = clamp255((-dy * inv * 0.5 + 0.5) * 255);
      normal[idx + 2] = clamp255((inv * 0.5 + 0.5) * 255);
    }
  }

  return {
    albedoJpg: await sharp(rgb, { raw: { width: size, height: size, channels: 3 } })
      .jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
      .toBuffer(),
    normalJpg: await sharp(normal, { raw: { width: size, height: size, channels: 3 } })
      .jpeg({ quality: 88 })
      .toBuffer(),
  };
}

/** Direct non-mirrored macro photo extraction (ideal for exact 1:1 fur pillows!) */
async function extractMacroPhotoTexture(imgPath, crop, outSize = 1024, opts = {}) {
  const { normalStrength = 3.8, contrast = 1.06, brightness = 1.0, saturation = 1.0 } = opts;
  let pipe = sharp(imgPath).extract(crop);
  if (brightness !== 1.0 || saturation !== 1.0) pipe = pipe.modulate({ brightness, saturation });
  if (contrast !== 1.0) pipe = pipe.linear(contrast, -(128 * contrast - 128));
  const rawRgb = await pipe.resize(outSize, outSize, { fit: 'fill' }).removeAlpha().raw().toBuffer();

  const height = new Float32Array(outSize * outSize);
  for (let i = 0; i < outSize * outSize; i++) {
    height[i] = (0.299 * rawRgb[i * 3] + 0.587 * rawRgb[i * 3 + 1] + 0.114 * rawRgb[i * 3 + 2]) / 255;
  }
  const normal = Buffer.alloc(outSize * outSize * 3);
  for (let y = 0; y < outSize; y++) {
    const ym = (y - 1 + outSize) % outSize;
    const yp = (y + 1) % outSize;
    for (let x = 0; x < outSize; x++) {
      const xm = (x - 1 + outSize) % outSize;
      const xp = (x + 1) % outSize;
      const dx = (height[y * outSize + xp] - height[y * outSize + xm]) * normalStrength;
      const dy = (height[yp * outSize + x] - height[ym * outSize + x]) * normalStrength;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * outSize + x) * 3;
      normal[idx] = clamp255((-dx * inv * 0.5 + 0.5) * 255);
      normal[idx + 1] = clamp255((-dy * inv * 0.5 + 0.5) * 255);
      normal[idx + 2] = clamp255((inv * 0.5 + 0.5) * 255);
    }
  }
  return {
    albedoJpg: await sharp(rawRgb, { raw: { width: outSize, height: outSize, channels: 3 } })
      .sharpen({ sigma: 0.7 })
      .jpeg({ quality: 91, chromaSubsampling: '4:4:4' })
      .toBuffer(),
    normalJpg: await sharp(normal, { raw: { width: outSize, height: outSize, channels: 3 } })
      .jpeg({ quality: 86 })
      .toBuffer(),
  };
}

/** Authentic glossy black Viennese hexagonal cane / rattan lattice ("Siyah Hazeran Örgü") with transparent holes */
async function generateBlackCaneLatticeTextures(size = 512, cellsX = 12, cellsY = 6) {
  const rgba = Buffer.alloc(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = (y / size) * cellsY;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * cellsX;
      const fu = u - Math.floor(u) - 0.5;
      const fv = v - Math.floor(v) - 0.5;

      const dH = Math.abs(fv);
      const dV = Math.abs(fu);
      const dD1 = Math.abs(fu + fv) * 0.7071;
      const dD2 = Math.abs(fu - fv) * 0.7071;

      const wMain = 0.145;
      const wDiag = 0.088;
      const onH = dH < wMain;
      const onV = dV < wMain;
      const onD1 = Math.abs(dD1 - 0.3535) < wDiag;
      const onD2 = Math.abs(dD2 - 0.3535) < wDiag;

      let h = 0;
      let alpha = 0;
      if (onH || onV || onD1 || onD2) {
        alpha = 255;
        const profH = onH ? Math.sqrt(Math.max(0, 1 - (dH / wMain) ** 2)) : 0;
        const profV = onV ? Math.sqrt(Math.max(0, 1 - (dV / wMain) ** 2)) : 0;
        const profD1 = onD1 ? Math.sqrt(Math.max(0, 1 - (Math.abs(dD1 - 0.3535) / wDiag) ** 2)) * 0.85 : 0;
        const profD2 = onD2 ? Math.sqrt(Math.max(0, 1 - (Math.abs(dD2 - 0.3535) / wDiag) ** 2)) * 0.85 : 0;
        h = Math.max(profH, profV, profD1, profD2);
      }
      const idx = y * size + x;
      height[idx] = h;
      const g = 14 + h * 26;
      rgba[idx * 4] = clamp255(g);
      rgba[idx * 4 + 1] = clamp255(g);
      rgba[idx * 4 + 2] = clamp255(g + 3);
      rgba[idx * 4 + 3] = alpha;
    }
  }

  const normal = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * 3.8;
      const dy = (height[yp * size + x] - height[ym * size + x]) * 3.8;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 3;
      normal[idx] = clamp255((-dx * inv * 0.5 + 0.5) * 255);
      normal[idx + 1] = clamp255((-dy * inv * 0.5 + 0.5) * 255);
      normal[idx + 2] = clamp255((inv * 0.5 + 0.5) * 255);
    }
  }
  return {
    albedoPng: await sharp(rgba, { raw: { width: size, height: size, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer(),
    normalJpg: await sharp(normal, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: 88 }).toBuffer(),
  };
}

/** Rich glossy cognac walnut wood grain texture for Sofa 3's lacquered top crown rail */
async function generateGlossWalnutTextures(size = 512) {
  const rgb = Buffer.alloc(size * size * 3);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const grain =
        Math.sin(v * Math.PI * 16 + Math.sin(u * Math.PI * 4) * 1.9 + Math.cos(v * Math.PI * 6) * 0.7) * 0.5 + 0.5;
      const fine = Math.sin(v * Math.PI * 96 + u * Math.PI * 4) * 0.14;
      const t = clamp(grain * 0.8 + fine + 0.1, 0, 1);
      const idx = y * size + x;
      height[idx] = t * 0.25;
      rgb[idx * 3] = clamp255(78 + t * 56);
      rgb[idx * 3 + 1] = clamp255(32 + t * 28);
      rgb[idx * 3 + 2] = clamp255(12 + t * 14);
    }
  }
  const normal = Buffer.alloc(size * size * 3);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * 1.4;
      const dy = (height[yp * size + x] - height[ym * size + x]) * 1.4;
      const inv = 1 / Math.hypot(-dx, -dy, 1);
      const idx = (y * size + x) * 3;
      normal[idx] = clamp255((-dx * inv * 0.5 + 0.5) * 255);
      normal[idx + 1] = clamp255((-dy * inv * 0.5 + 0.5) * 255);
      normal[idx + 2] = clamp255((inv * 0.5 + 0.5) * 255);
    }
  }
  return {
    albedoJpg: await sharp(rgb, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: 90 }).toBuffer(),
    normalJpg: await sharp(normal, { raw: { width: size, height: size, channels: 3 } }).jpeg({ quality: 86 }).toBuffer(),
  };
}

/** Smooth U-shaped floorplan curve with rounded rear corners */
function sampleUPlanCurve(halfW, frontZ, backZ, cornerR, segSide = 14, segArc = 22, segBack = 36) {
  const pts = [];
  const r = Math.min(cornerR, halfW - 0.05, (frontZ - backZ) * 0.55);

  for (let i = 0; i < segSide; i++) {
    const t = i / segSide;
    pts.push({ x: -halfW, z: frontZ + (backZ + r - frontZ) * t, nx: -1, nz: 0 });
  }
  for (let i = 0; i < segArc; i++) {
    const a = Math.PI + (Math.PI * 0.5 * i) / segArc;
    pts.push({ x: -halfW + r + Math.cos(a) * r, z: backZ + r + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) });
  }
  for (let i = 0; i < segBack; i++) {
    const t = i / segBack;
    pts.push({ x: -halfW + r + (2 * halfW - 2 * r) * t, z: backZ, nx: 0, nz: -1 });
  }
  for (let i = 0; i < segArc; i++) {
    const a = Math.PI * 1.5 + (Math.PI * 0.5 * i) / segArc;
    pts.push({ x: halfW - r + Math.cos(a) * r, z: backZ + r + Math.sin(a) * r, nx: Math.cos(a), nz: Math.sin(a) });
  }
  for (let i = 0; i <= segSide; i++) {
    const t = i / segSide;
    pts.push({ x: halfW, z: backZ + r + (frontZ - (backZ + r)) * t, nx: 1, nz: 0 });
  }

  let acc = 0;
  pts[0].s = 0;
  for (let i = 1; i < pts.length; i++) {
    acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
    pts[i].s = acc;
  }
  for (const p of pts) p.u = acc > 0 ? p.s / acc : 0;
  return { pts, totalLen: acc };
}

/** Builds a curved-rear-corner deck/apron block that NEVER pokes out of a rounded U-shaped sofa back! */
function buildRoundedRearDeck(halfW, frontZ, backZ, cornerR, yBottom, yTop) {
  const shape = new THREE.Shape();
  const r = Math.min(cornerR, halfW - 0.04, (frontZ - backZ) * 0.52);
  // Note: Three.js Shape in XY gets rotated X = -PI/2 so +Y maps to -Z!
  // Let's map shapeX = worldX, shapeY = -worldZ so shapeY = -frontZ is front, shapeY = -backZ is back!
  const fy = -frontZ;
  const by = -backZ;
  shape.moveTo(-halfW, fy);
  shape.lineTo(halfW, fy);
  shape.lineTo(halfW, by - r);
  shape.absarc(halfW - r, by - r, r, 0, Math.PI * 0.5, false);
  shape.lineTo(-halfW + r, by);
  shape.absarc(-halfW + r, by - r, r, Math.PI * 0.5, Math.PI, false);
  shape.closePath();

  const extrude = new THREE.ExtrudeGeometry(shape, { depth: yTop - yBottom, bevelEnabled: false, curveSegments: 20 });
  extrude.rotateX(-Math.PI * 0.5);
  extrude.translate(0, yBottom, 0);

  // Clean tri-planar UVs so vertical front apron has crisp non-stretched fabric grain!
  extrude.computeVertexNormals();
  const pos = extrude.attributes.position;
  const norm = extrude.attributes.normal;
  const uv = extrude.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = Math.abs(norm.getY(i));
    const nx = Math.abs(norm.getX(i));
    if (ny > 0.6) uv.setXY(i, x * 1.8, z * 1.8);
    else if (nx > 0.6) uv.setXY(i, z * 1.8, y * 1.8);
    else uv.setXY(i, x * 1.8, y * 1.8);
  }
  return extrude;
}

/** Extruded curved shell along U-plan curve with optional 3D vertical pleating */
function buildCurvedShellGeo(curvePts, opts) {
  const {
    yBottomFn,
    yTopFn,
    offsetOutFn = () => 0,
    thickness = 0.04,
    vSteps = 16,
    uRepeat = 4,
    vRepeat = 1,
    pleatFn = null,
    aoFn = null,
    doubleSidedThin = false,
  } = opts;

  const nU = curvePts.length;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const pushStrip = (isOuter) => {
    const baseIdx = positions.length / 3;
    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      for (let iu = 0; iu < nU; iu++) {
        const p = curvePts[iu];
        const y0 = yBottomFn(p);
        const y1 = yTopFn(p);
        const y = y0 + (y1 - y0) * v;
        let off = offsetOutFn(p, v) + (isOuter ? thickness * 0.5 : -thickness * 0.5);
        if (pleatFn) {
          const disp = pleatFn(p.s, v, p.u, isOuter);
          off += isOuter ? disp : -disp;
        }
        positions.push(p.x + p.nx * off, y, p.z + p.nz * off);
        uvs.push(p.u * uRepeat, v * vRepeat);
        const ao = aoFn ? aoFn(p.s, v, p.u, isOuter) : 1.0;
        colors.push(ao, ao, ao);
      }
    }
    for (let iv = 0; iv < vSteps; iv++) {
      for (let iu = 0; iu < nU - 1; iu++) {
        const a = baseIdx + iv * nU + iu;
        const b = baseIdx + iv * nU + iu + 1;
        const c = baseIdx + (iv + 1) * nU + iu;
        const d = baseIdx + (iv + 1) * nU + iu + 1;
        if (isOuter) indices.push(a, c, b, b, c, d);
        else indices.push(a, b, c, b, d, c);
      }
    }
    return baseIdx;
  };

  if (doubleSidedThin) {
    pushStrip(true);
  } else {
    const outerBase = pushStrip(true);
    const innerBase = pushStrip(false);

    const topCapBase = positions.length / 3;
    for (let side = 0; side < 2; side++) {
      const srcBase = side === 0 ? outerBase : innerBase;
      for (let iu = 0; iu < nU; iu++) {
        const idx = srcBase + vSteps * nU + iu;
        positions.push(positions[idx * 3], positions[idx * 3 + 1], positions[idx * 3 + 2]);
        uvs.push(curvePts[iu].u * uRepeat, side * 0.18);
        colors.push(1, 1, 1);
      }
    }
    for (let iu = 0; iu < nU - 1; iu++) {
      const a = topCapBase + iu;
      const b = topCapBase + iu + 1;
      const c = topCapBase + nU + iu;
      const d = topCapBase + nU + iu + 1;
      indices.push(a, c, b, b, c, d);
    }

    const botCapBase = positions.length / 3;
    for (let side = 0; side < 2; side++) {
      const srcBase = side === 0 ? outerBase : innerBase;
      for (let iu = 0; iu < nU; iu++) {
        const idx = srcBase + iu;
        positions.push(positions[idx * 3], positions[idx * 3 + 1], positions[idx * 3 + 2]);
        uvs.push(curvePts[iu].u * uRepeat, side * 0.18);
        colors.push(0.88, 0.88, 0.88);
      }
    }
    for (let iu = 0; iu < nU - 1; iu++) {
      const a = botCapBase + iu;
      const b = botCapBase + iu + 1;
      const c = botCapBase + nU + iu;
      const d = botCapBase + nU + iu + 1;
      indices.push(a, b, c, b, d, c);
    }

    for (const endIu of [0, nU - 1]) {
      const capStart = positions.length / 3;
      for (let iv = 0; iv <= vSteps; iv++) {
        const oi = outerBase + iv * nU + endIu;
        const ii = innerBase + iv * nU + endIu;
        positions.push(positions[oi * 3], positions[oi * 3 + 1], positions[oi * 3 + 2]);
        uvs.push(0, iv / vSteps);
        colors.push(0.95, 0.95, 0.95);
        positions.push(positions[ii * 3], positions[ii * 3 + 1], positions[ii * 3 + 2]);
        uvs.push(0.2, iv / vSteps);
        colors.push(0.95, 0.95, 0.95);
      }
      for (let iv = 0; iv < vSteps; iv++) {
        const a = capStart + iv * 2;
        const b = capStart + iv * 2 + 1;
        const c = capStart + (iv + 1) * 2;
        const d = capStart + (iv + 1) * 2 + 1;
        if (endIu === 0) indices.push(a, b, c, b, d, c);
        else indices.push(a, c, b, b, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth rounded rectangular rail along U-curve */
function buildRoundedRailAlongU(curvePts, yCenterFn, width, height, radialOffset = 0, profileSegs = 12) {
  const nU = curvePts.length;
  const prof = [];
  const hw = width * 0.5;
  const hh = height * 0.5;
  for (let i = 0; i <= profileSegs; i++) {
    const a = (i / profileSegs) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    prof.push([Math.sign(ca) * Math.pow(Math.abs(ca), 0.58) * hw, Math.sign(sa) * Math.pow(Math.abs(sa), 0.58) * hh]);
  }

  const positions = [];
  const uvs = [];
  const indices = [];
  const stride = profileSegs + 1;

  for (let iu = 0; iu < nU; iu++) {
    const p = curvePts[iu];
    const yc = yCenterFn(p);
    for (let ip = 0; ip < stride; ip++) {
      const [po, py] = prof[ip];
      const off = radialOffset + po;
      positions.push(p.x + p.nx * off, yc + py, p.z + p.nz * off);
      uvs.push(p.u * 6, ip / profileSegs);
    }
  }
  for (let iu = 0; iu < nU - 1; iu++) {
    for (let ip = 0; ip < profileSegs; ip++) {
      const a = iu * stride + ip;
      const b = (iu + 1) * stride + ip;
      const c = iu * stride + ip + 1;
      const d = (iu + 1) * stride + ip + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  for (const endIu of [0, nU - 1]) {
    const p = curvePts[endIu];
    const yc = yCenterFn(p);
    const centerIdx = positions.length / 3;
    positions.push(p.x + p.nx * radialOffset, yc, p.z + p.nz * radialOffset);
    uvs.push(0.5, 0.5);
    const ringStart = positions.length / 3;
    for (let ip = 0; ip < stride; ip++) {
      const [po, py] = prof[ip];
      const off = radialOffset + po;
      positions.push(p.x + p.nx * off, yc + py, p.z + p.nz * off);
      uvs.push(0.5 + po / width, 0.5 + py / height);
    }
    for (let ip = 0; ip < profileSegs; ip++) {
      if (endIu === 0) indices.push(centerIdx, ringStart + ip + 1, ringStart + ip);
      else indices.push(centerIdx, ringStart + ip, ringStart + ip + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Soft plush sofa seat cushion with TRI-PLANAR UVs (zero front-face texture stretching!) */
function buildPlushSeatCushion(w, h, d, uvScale = 2.0) {
  const geo = new THREE.BoxGeometry(w, h, d, 24, 10, 20);
  const pos = geo.attributes.position;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const nx = x / hw;
    const ny = y / hh;
    const nz = z / hd;

    const r2 = Math.pow(Math.abs(nx), 4.5) + Math.pow(Math.abs(ny), 3.6) + Math.pow(Math.abs(nz), 4.5);
    const factor = r2 > 1e-6 ? Math.pow(r2, -1 / 14) : 1;
    const edgeRound = 0.89 + 0.11 * clamp(factor, 0.72, 1.0);
    x *= edgeRound;
    z *= edgeRound;

    const crown = Math.max(0, 1 - nx * nx * 0.85) * Math.max(0, 1 - nz * nz * 0.85);
    if (ny > 0) y += crown * h * 0.14 * ny;
    else y -= crown * h * 0.04 * (-ny);
    if (nz > 0.7) z += (1 - ny * ny) * 0.014 * ((nz - 0.7) / 0.3);

    pos.setXYZ(i, x, y, z);
  }
  geo.computeVertexNormals();

  // Proper tri-planar UVs so front/side cushion faces never stretch!
  const norm = geo.attributes.normal;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ax = Math.abs(norm.getX(i));
    const ay = Math.abs(norm.getY(i));
    if (ay >= ax && ay >= Math.abs(norm.getZ(i))) {
      uv.setXY(i, (x + hw) * uvScale, (z + hd) * uvScale);
    } else if (ax >= Math.abs(norm.getZ(i))) {
      uv.setXY(i, (z + hd) * uvScale, (y + hh) * uvScale);
    } else {
      uv.setXY(i, (x + hw) * uvScale, (y + hh) * uvScale);
    }
  }
  return geo;
}

function buildRectPipingTube(w, d, yOffset, radius = 0.0075, cornerR = 0.036) {
  const hw = w * 0.5 - 0.006;
  const hd = d * 0.5 - 0.006;
  const r = Math.min(cornerR, hw * 0.4, hd * 0.4);
  const pts = [];
  const corners = [
    [hw - r, hd - r, 0, Math.PI * 0.5],
    [-hw + r, hd - r, Math.PI * 0.5, Math.PI],
    [-hw + r, -hd + r, Math.PI, Math.PI * 1.5],
    [hw - r, -hd + r, Math.PI * 1.5, Math.PI * 2],
  ];
  for (const [cx, cz, a0, a1] of corners) {
    for (let i = 0; i <= 6; i++) {
      const a = a0 + ((a1 - a0) * i) / 6;
      pts.push(new THREE.Vector3(cx + Math.cos(a) * r, yOffset, cz + Math.sin(a) * r));
    }
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 88, radius, 8, true);
}

function buildSculptedPillow(w, h, d, opts = {}) {
  const { furStripes = false, fluffyFurLobes = false, uvMode = 'full', segX = 32, segY = 28 } = opts;
  const geo = new THREE.SphereGeometry(1, segX, segY);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const hw = w * 0.5;
  const hh = h * 0.5;
  const hd = d * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);
    const rad = Math.hypot(sx, sy);
    let px = sx;
    let py = sy;
    if (rad > 1e-5) {
      const maxAxis = Math.max(Math.abs(sx), Math.abs(sy));
      const sqScale = Math.pow(rad / maxAxis, 0.72);
      px = sx * sqScale;
      py = sy * sqScale;
    }
    const cornerFlare = 1 + 0.065 * Math.pow(Math.abs(px * py), 1.4);
    px *= cornerFlare;
    py *= cornerFlare;

    const edgeDist = Math.max(0, 1 - Math.pow(Math.max(Math.abs(px), Math.abs(py)), 2.8));
    let pz = Math.sign(sz) * Math.pow(Math.abs(sz), 0.72) * (0.06 + 0.94 * Math.pow(edgeDist, 0.55));
    const slump = 1 + (py < 0 ? -py * 0.14 : -py * 0.04);
    pz *= slump;
    pz += Math.sin(px * 9.5 + py * 4.2) * 0.025 * edgeDist;

    let x = px * hw;
    let y = py * hh;
    let z = pz * hd;

    if (furStripes) {
      const stripes = Math.sin(px * Math.PI * 14) * 0.5 + 0.5;
      const shaggy = Math.sin(px * 43 + py * 29) * Math.cos(py * 19);
      const lift = (stripes * 0.017 + shaggy * 0.007) * (0.35 + 0.65 * edgeDist);
      z += Math.sign(sz || 1) * lift;
      x += Math.sin(py * 37) * 0.005 * (1 - edgeDist);
      y += Math.cos(px * 41) * 0.005 * (1 - edgeDist);
    } else if (fluffyFurLobes) {
      const lobe =
        Math.sin(px * 7.2 + 0.4) * Math.cos(py * 6.8 - 0.3) * 0.020 +
        Math.sin(px * 19.5 - py * 14.3) * 0.010 +
        Math.cos(px * 31 + py * 23) * 0.005;
      if (sz >= -0.05) z += Math.max(0, lobe + 0.012);
      const rim = 1 - edgeDist;
      x += Math.sign(px) * rim * (0.012 + 0.010 * Math.sin(py * 23));
      y += Math.sign(py) * rim * (0.012 + 0.010 * Math.cos(px * 21));
    }

    pos.setXYZ(i, x, y, z);
    if (uvMode === 'full') {
      uv.setXY(i, clamp(px * 0.46 + 0.5, 0.02, 0.98), clamp(py * 0.46 + 0.5, 0.02, 0.98));
    } else {
      uv.setXY(i, (px * 0.5 + 0.5) * 1.3, (py * 0.5 + 0.5) * 1.3);
    }
  }
  geo.computeVertexNormals();

  const seamPts = [];
  const N = 64;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const maxAxis = Math.max(Math.abs(ca), Math.abs(sa));
    const sqScale = Math.pow(1 / maxAxis, 0.72);
    const px = ca * sqScale;
    const py = sa * sqScale;
    const flare = 1 + 0.065 * Math.pow(Math.abs(px * py), 1.4);
    seamPts.push(new THREE.Vector3(px * flare * hw, py * flare * hh, 0));
  }
  return { geo, seamCurve: new THREE.CatmullRomCurve3(seamPts, true) };
}

/** Real 3D interlocking polished gold curb-link chain wrapping tightly around Sofa 3's fur pillows! */
function build3DGoldChainOnPillow(w, h, d) {
  const hw = w * 0.5 + 0.004;
  const hh = h * 0.5 + 0.004;
  const hd = d * 0.5 + 0.010;
  const baseLink = new THREE.TorusGeometry(0.0115, 0.0033, 7, 14);
  const parts = [];

  const addChainLoop = (sampleFn, linkCount, axis) => {
    const tmp = new THREE.Object3D();
    for (let i = 0; i < linkCount; i++) {
      const p0 = sampleFn(i / linkCount);
      const p1 = sampleFn((i + 0.5) / linkCount);
      const dir = p1.clone().sub(p0).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
      const twist = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(1, 0, 0),
        (i % 2 === 0 ? 0.52 : -0.52) + (axis === 'x' ? Math.PI * 0.5 : 0)
      );
      tmp.position.copy(p0);
      tmp.quaternion.copy(q).multiply(twist);
      tmp.scale.set(1.22, 0.80, 0.80);
      tmp.updateMatrix();
      const cloned = baseLink.clone();
      cloned.applyMatrix4(tmp.matrix);
      parts.push(cloned);
    }
  };

  addChainLoop(
    (t) => {
      const a = t * Math.PI * 2;
      const sy = Math.sin(a);
      const cz = Math.cos(a);
      return new THREE.Vector3(
        0.032 + Math.sin(a * 2) * 0.005,
        Math.sign(sy) * Math.pow(Math.abs(sy), 0.72) * hh,
        Math.sign(cz) * Math.pow(Math.abs(cz), 0.78) * hd
      );
    },
    52,
    'x'
  );
  addChainLoop(
    (t) => {
      const a = t * Math.PI * 2;
      const sx = Math.sin(a);
      const cz = Math.cos(a);
      return new THREE.Vector3(
        Math.sign(sx) * Math.pow(Math.abs(sx), 0.72) * hw,
        -0.01 + Math.cos(a * 2) * 0.004,
        Math.sign(cz) * Math.pow(Math.abs(cz), 0.78) * (hd + 0.003)
      );
    },
    52,
    'y'
  );
  return mergeBufferGeometriesSimple(parts);
}

function mergeBufferGeometriesSimple(geos) {
  let totalVerts = 0;
  let totalIdx = 0;
  const hasColors = geos.some((g) => Boolean(g.attributes.color));

  const normalized = geos.map((orig) => {
    const g = orig.index ? orig : orig.clone();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    }
    totalVerts += g.attributes.position.count;
    totalIdx += g.index ? g.index.count : g.attributes.position.count;
    return g;
  });

  const posOut = new Float32Array(totalVerts * 3);
  const normOut = new Float32Array(totalVerts * 3);
  const uvOut = new Float32Array(totalVerts * 2);
  const colOut = hasColors ? new Float32Array(totalVerts * 3) : null;
  const idxOut = totalVerts > 65535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);

  let vOff = 0;
  let iOff = 0;
  for (const g of normalized) {
    const vc = g.attributes.position.count;
    posOut.set(g.attributes.position.array, vOff * 3);
    normOut.set(g.attributes.normal.array, vOff * 3);
    uvOut.set(g.attributes.uv.array, vOff * 2);
    if (colOut) {
      if (g.attributes.color) colOut.set(g.attributes.color.array, vOff * 3);
      else colOut.fill(1, vOff * 3, (vOff + vc) * 3);
    }
    if (g.index) {
      const arr = g.index.array;
      for (let i = 0; i < arr.length; i++) idxOut[iOff + i] = arr[i] + vOff;
      iOff += arr.length;
    } else {
      for (let i = 0; i < vc; i++) idxOut[iOff + i] = vOff + i;
      iOff += vc;
    }
    vOff += vc;
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(posOut, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normOut, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uvOut, 2));
  if (colOut) out.setAttribute('color', new THREE.BufferAttribute(colOut, 3));
  out.setIndex(new THREE.BufferAttribute(idxOut, 1));
  return out;
}

function placeGeo(geo, [x, y, z] = [0, 0, 0], [rx, ry, rz] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1]) {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')),
    new THREE.Vector3(sx, sy, sz)
  );
  g.applyMatrix4(m);
  return g;
}

async function exportPartsToGLB(outPath, modelName, parts, materialsBuilder) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const scene = doc.createScene(modelName);
  const rootNode = doc.createNode(modelName);
  scene.addChild(rootNode);

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const part of parts) {
    const pos = part.geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
      if (vx < minX) minX = vx;
      if (vx > maxX) maxX = vx;
      if (vy < minY) minY = vy;
      if (vy > maxY) maxY = vy;
      if (vz < minZ) minZ = vz;
      if (vz > maxZ) maxZ = vz;
    }
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const shiftY = -minY;

  const mats = await materialsBuilder(doc);

  const byMat = new Map();
  for (const part of parts) {
    const shifted = part.geo.clone();
    shifted.translate(-cx, shiftY, -cz);
    if (!byMat.has(part.mat)) byMat.set(part.mat, []);
    byMat.get(part.mat).push(shifted);
  }

  for (const [matKey, geoList] of byMat.entries()) {
    const merged = mergeBufferGeometriesSimple(geoList);
    const prim = doc.createPrimitive();
    prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(merged.attributes.position.array)).setBuffer(buf));
    prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(merged.attributes.normal.array)).setBuffer(buf));
    prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(merged.attributes.uv.array)).setBuffer(buf));
    if (merged.attributes.color) {
      prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(new Float32Array(merged.attributes.color.array)).setBuffer(buf));
    }
    if (merged.index) {
      const idxArr = merged.index.array instanceof Uint32Array ? new Uint32Array(merged.index.array) : new Uint16Array(merged.index.array);
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buf));
    }
    prim.setMaterial(mats[matKey]);
    const mesh = doc.createMesh(`${modelName}_${matKey}`).addPrimitive(prim);
    rootNode.addChild(doc.createNode(`${modelName}_${matKey}`).setMesh(mesh));
  }

  await io.write(outPath, doc);
  const wCm = Math.round((maxX - minX) * 100);
  const dCm = Math.round((maxZ - minZ) * 100);
  const hCm = Math.round((maxY - minY) * 100);
  const sizeKb = Math.round(fs.statSync(outPath).size / 1024);
  console.log(`✓ Built ${path.basename(outPath)} (${sizeKb} KB) | Exact 1:1 dims: ${wCm} × ${dCm} × ${hCm} cm`);
  return { wCm, dCm, hCm, sizeKb };
}

/**
 * ============================================================================
 * PRODUCT 1: HAZERANLI SİYAH LAKE & GRİ KADİFE 3'LÜ KANEPE (benim fotolar)
 * ============================================================================
 */
async function buildProduct1HazeranSofa() {
  const W = 2.40;
  const D = 0.94;
  const H = 0.84;
  const halfW = W * 0.5;
  const frontZ = D * 0.5;
  const backZ = -D * 0.5;
  const cornerR = 0.34;
  const legH = 0.155;
  const baseRailH = 0.052;
  const armTopY = 0.625;
  const backTopY = H;
  const caneBottomY = 0.675;

  const { pts } = sampleUPlanCurve(halfW - 0.025, frontZ - 0.04, backZ + 0.025, cornerR, 14, 24, 38);
  const armCornerTransition = (p) => smoothstep(frontZ - 0.14, backZ + cornerR * 0.72, p.z);
  const topRailY = (p) => armTopY + (backTopY - armTopY) * armCornerTransition(p);
  const lowerCaneRailY = (p) => armTopY - 0.015 + (caneBottomY - (armTopY - 0.015)) * Math.pow(armCornerTransition(p), 0.72);

  const parts = [];

  // 1) Smooth curved dove-grey velvet outer shell inset cleanly inside piano-black frame
  parts.push({
    mat: 'greyVelvet',
    geo: buildCurvedShellGeo(pts, {
      yBottomFn: () => legH + baseRailH - 0.005,
      yTopFn: (p) => lowerCaneRailY(p) + 0.004,
      offsetOutFn: () => -0.015,
      thickness: 0.042,
      vSteps: 10,
      uRepeat: 5,
      vRepeat: 1.3,
    }),
  });

  // 2) Continuous Glossy Piano-Black Lacquer Frame Rails
  parts.push({ mat: 'pianoBlack', geo: buildRoundedRailAlongU(pts, () => legH + baseRailH * 0.5, 0.048, baseRailH, 0.005, 14) });
  parts.push({ mat: 'pianoBlack', geo: buildRoundedRailAlongU(pts, topRailY, 0.046, 0.036, 0.004, 14) });
  parts.push({ mat: 'pianoBlack', geo: buildRoundedRailAlongU(pts, lowerCaneRailY, 0.042, 0.026, 0.004, 12) });
  parts.push({
    mat: 'pianoBlack',
    geo: placeGeo(new THREE.BoxGeometry(W - 0.04, baseRailH, 0.046), [0, legH + baseRailH * 0.5, frontZ - 0.04]),
  });
  for (const sx of [-1, 1]) {
    const stileH = armTopY - legH;
    parts.push({
      mat: 'pianoBlack',
      geo: placeGeo(new THREE.BoxGeometry(0.046, stileH, 0.048), [sx * (halfW - 0.025), legH + stileH * 0.5, frontZ - 0.04]),
    });
  }

  // 3) Open Hexagonal Black Viennese Cane Lattice Band + 3 Mirror-Chrome Vertical Divider Clips
  const canePts = pts.filter((p) => topRailY(p) - lowerCaneRailY(p) > 0.022);
  if (canePts.length > 4) {
    parts.push({
      mat: 'blackCane',
      geo: buildCurvedShellGeo(canePts, {
        yBottomFn: (p) => lowerCaneRailY(p) + 0.004,
        yTopFn: (p) => topRailY(p) - 0.006,
        offsetOutFn: () => 0.004,
        thickness: 0.008,
        vSteps: 6,
        uRepeat: 5.5,
        vRepeat: 1.0,
        doubleSidedThin: true,
      }),
    });
    for (const frac of [0.23, 0.50, 0.77]) {
      const cp = canePts[Math.min(canePts.length - 1, Math.round(frac * (canePts.length - 1)))];
      const y0 = lowerCaneRailY(cp);
      const y1 = topRailY(cp);
      const ch = Math.max(0.05, y1 - y0 - 0.01);
      const yaw = Math.atan2(cp.nx, cp.nz);
      parts.push({
        mat: 'chromeMetal',
        geo: placeGeo(new THREE.BoxGeometry(0.036, ch, 0.024), [cp.x + cp.nx * 0.004, (y0 + y1) * 0.5, cp.z + cp.nz * 0.004], [0, yaw, 0]),
      });
    }
  }

  // 4) 14 Vertical Channel-Tufted Plump Velvet Backrest Flutes (tucked cleanly UNDER the lower cane rail — zero peek!)
  const innerFluteCount = 14;
  const backInnerSpan = W - 0.34;
  const fluteW = backInnerSpan / innerFluteCount;
  const fluteH = 0.365;
  const fluteBaseY = legH + baseRailH + 0.085;
  for (let i = 0; i < innerFluteCount; i++) {
    const t = (i + 0.5) / innerFluteCount;
    const x = -backInnerSpan * 0.5 + t * backInnerSpan;
    const edgeBend = Math.pow(Math.abs(t - 0.5) * 2, 3.0);
    const z = backZ + 0.13 + edgeBend * 0.11;
    const yaw = (t < 0.5 ? 1 : -1) * edgeBend * 0.48;
    parts.push({
      mat: 'greyVelvet',
      geo: placeGeo(buildPlushSeatCushion(fluteW * 0.96, fluteH, 0.13, 1.8), [x, fluteBaseY + fluteH * 0.5, z], [-0.10, yaw, 0]),
    });
  }
  for (const sx of [-1, 1]) {
    const afW = 0.46 / 3;
    for (let i = 0; i < 3; i++) {
      const z = frontZ - 0.12 - (i + 0.5) * afW;
      parts.push({
        mat: 'greyVelvet',
        geo: placeGeo(buildPlushSeatCushion(afW * 0.96, 0.28, 0.09, 1.8), [sx * (halfW - 0.095), legH + baseRailH + 0.25, z], [0, -sx * Math.PI * 0.5, 0]),
      });
    }
  }

  // 5) Rounded-Rear-Corner Upholstered Deck Base (ZERO square corner poking out of curved back!) + 2 Plush Piped Seat Cushions
  const deckH = 0.085;
  parts.push({
    mat: 'greyVelvetDark',
    geo: buildRoundedRearDeck(halfW - 0.055, frontZ - 0.05, backZ + 0.06, cornerR - 0.04, legH + baseRailH - 0.004, legH + baseRailH + deckH - 0.004),
  });

  const seatW = (W - 0.18) * 0.5 - 0.005;
  const seatD = D - 0.22;
  const seatH = 0.155;
  const seatY = legH + baseRailH + deckH + seatH * 0.5 - 0.015;
  const seatZ = 0.085;
  for (const sx of [-1, 1]) {
    const cx = sx * (seatW * 0.5 + 0.006);
    parts.push({ mat: 'greyVelvet', geo: placeGeo(buildPlushSeatCushion(seatW, seatH, seatD, 1.8), [cx, seatY, seatZ]) });
    parts.push({ mat: 'greyPiping', geo: placeGeo(buildRectPipingTube(seatW, seatD, seatH * 0.45, 0.007, 0.04), [cx, seatY, seatZ]) });
    parts.push({ mat: 'greyPiping', geo: placeGeo(buildRectPipingTube(seatW, seatD, -seatH * 0.45, 0.0065, 0.04), [cx, seatY, seatZ]) });
  }

  // 6) 4 Square Dove-Grey Velvet Pillows with Deep Midnight-Navy Piping + 1 Striped Faux-Fur Center Lumbar Pillow!
  const squarePillowSpecs = [
    { pos: [-0.88, seatY + 0.26, -0.05], rot: [-0.14, 0.42, 0.06], size: [0.46, 0.45, 0.14] },
    { pos: [-0.71, seatY + 0.25, 0.07], rot: [-0.20, 0.34, 0.09], size: [0.45, 0.44, 0.14] },
    { pos: [0.88, seatY + 0.26, -0.05], rot: [-0.14, -0.42, -0.06], size: [0.46, 0.45, 0.14] },
    { pos: [0.71, seatY + 0.25, 0.07], rot: [-0.20, -0.34, -0.09], size: [0.45, 0.44, 0.14] },
  ];
  for (const sp of squarePillowSpecs) {
    const { geo, seamCurve } = buildSculptedPillow(sp.size[0], sp.size[1], sp.size[2], { uvMode: 'tile' });
    parts.push({ mat: 'greyVelvet', geo: placeGeo(geo, sp.pos, sp.rot) });
    parts.push({ mat: 'navyPiping', geo: placeGeo(new THREE.TubeGeometry(seamCurve, 80, 0.0085, 8, true), sp.pos, sp.rot) });
  }

  const furLumbar = buildSculptedPillow(0.64, 0.32, 0.15, { furStripes: true, uvMode: 'full', segX: 40, segY: 28 });
  parts.push({ mat: 'stripedFur', geo: placeGeo(furLumbar.geo, [0, seatY + 0.20, -0.05], [-0.18, 0, 0]) });

  // 7) 4 Curved Tapered Piano-Black Legs (Front 2 with Chrome Ferrules, Rear 2 Pure Black) + Center Support Leg
  const makeTaperedLeg = (topR, botR, h, curveZ = 0) => {
    const g = new THREE.CylinderGeometry(topR, botR, h, 14, 6);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = (h * 0.5 - pos.getY(i)) / h;
      pos.setZ(i, pos.getZ(i) + curveZ * t * t);
    }
    g.computeVertexNormals();
    return g;
  };
  const ferruleH = 0.056;
  const upperLegH = legH - ferruleH;
  for (const sx of [-1, 1]) {
    parts.push({
      mat: 'pianoBlack',
      geo: placeGeo(makeTaperedLeg(0.024, 0.017, upperLegH, 0.008), [sx * (halfW - 0.045), ferruleH + upperLegH * 0.5, frontZ - 0.048], [0.05, 0, sx * -0.04]),
    });
    parts.push({
      mat: 'chromeMetal',
      geo: placeGeo(makeTaperedLeg(0.0175, 0.013, ferruleH, 0.004), [sx * (halfW - 0.042), ferruleH * 0.5, frontZ - 0.042], [0.05, 0, sx * -0.04]),
    });
    parts.push({
      mat: 'pianoBlack',
      geo: placeGeo(makeTaperedLeg(0.025, 0.015, legH, -0.032), [sx * (halfW - 0.24), legH * 0.5, backZ + 0.14], [-0.08, 0, 0]),
    });
  }
  parts.push({ mat: 'pianoBlack', geo: placeGeo(new THREE.CylinderGeometry(0.016, 0.014, legH, 10), [0, legH * 0.5, 0.04]) });

  // Zero-diamond pure dove-grey velvet PBR + real macro striped fur pillow photo + open black cane!
  const greyVelvetTex = await generateLuxuryFabricTextures({
    size: 512,
    seed: 101,
    baseRgb: [148, 149, 150],
    sheenRgb: [176, 177, 178],
    mottleStrength: 0.22,
    weaveFreq: 140,
    weaveAmp: 0.05,
    normalStrength: 1.2,
  });
  const stripedFurTex = await extractMacroPhotoTexture(
    'benim fotolar/WhatsApp Image 2026-12-02 at 18.31.22.jpeg',
    { left: 220, top: 240, width: 1120, height: 560 },
    1024,
    { normalStrength: 4.0, contrast: 1.08 }
  );
  const caneTex = await generateBlackCaneLatticeTextures(512, 12, 6);

  await sharp('benim fotolar/WhatsApp Image 2026-12-02 at 18.31.14.jpeg')
    .extract({ left: 100, top: 210, width: 1400, height: 940 })
    .resize(960, 720, { fit: 'cover', position: 'center' })
    .sharpen({ sigma: 0.7 })
    .jpeg({ quality: 90 })
    .toFile(path.join(THUMBS_DIR, 'hazeran-gri-kadife-kanepe.jpg'));

  return exportPartsToGLB(path.join(MODELS_DIR, 'hazeran-gri-kadife-kanepe.glb'), 'HazeranGriKadifeKanepe', parts, async (doc) => {
    const mkTex = (buf, mime) => doc.createTexture().setImage(new Uint8Array(buf)).setMimeType(mime);
    const gvBase = mkTex(greyVelvetTex.albedoJpg, 'image/jpeg');
    const gvNorm = mkTex(greyVelvetTex.normalJpg, 'image/jpeg');
    const furBase = mkTex(stripedFurTex.albedoJpg, 'image/jpeg');
    const furNorm = mkTex(stripedFurTex.normalJpg, 'image/jpeg');
    const caneBase = mkTex(caneTex.albedoPng, 'image/png');
    const caneNorm = mkTex(caneTex.normalJpg, 'image/jpeg');

    return {
      greyVelvet: doc.createMaterial('DoveGreyVelvet').setBaseColorTexture(gvBase).setNormalTexture(gvNorm).setNormalScale(0.55).setRoughnessFactor(0.86).setMetallicFactor(0.02).setDoubleSided(true),
      greyVelvetDark: doc.createMaterial('DoveGreyVelvetBase').setBaseColorTexture(gvBase).setBaseColorFactor([0.84, 0.84, 0.85, 1]).setRoughnessFactor(0.90).setMetallicFactor(0.0),
      greyPiping: doc.createMaterial('GreyPiping').setBaseColorFactor([0.55, 0.55, 0.56, 1]).setRoughnessFactor(0.78).setMetallicFactor(0.04),
      navyPiping: doc.createMaterial('MidnightNavyPiping').setBaseColorFactor([0.032, 0.048, 0.19, 1]).setRoughnessFactor(0.72).setMetallicFactor(0.04),
      stripedFur: doc.createMaterial('StripedFauxFur').setBaseColorTexture(furBase).setNormalTexture(furNorm).setNormalScale(1.6).setRoughnessFactor(0.92).setMetallicFactor(0.0),
      pianoBlack: doc.createMaterial('PianoBlackLacquer').setBaseColorFactor([0.022, 0.022, 0.026, 1]).setRoughnessFactor(0.09).setMetallicFactor(0.14),
      blackCane: doc.createMaterial('BlackVienneseCane').setBaseColorTexture(caneBase).setNormalTexture(caneNorm).setNormalScale(1.3).setRoughnessFactor(0.16).setMetallicFactor(0.15).setAlphaMode('MASK').setAlphaCutoff(0.42).setDoubleSided(true),
      chromeMetal: doc.createMaterial('PolishedChrome').setBaseColorFactor([0.86, 0.88, 0.90, 1]).setRoughnessFactor(0.08).setMetallicFactor(0.96),
    };
  });
}

/**
 * ============================================================================
 * PRODUCT 2: PİLİSELİ PETROL-FÜME KADİFE PİRİNÇ BAZALI BERJER (benim fotolar 2)
 * ============================================================================
 */
async function buildProduct2PleatedArmchair() {
  const plinthH = 0.055;
  const plinthR = 0.342;
  const seatRimY = 0.425;
  const armFrontY = 0.65;
  const backPeakY = 0.76;

  const parts = [];

  // 1) Brushed Champagne-Gold Circular Plinth Ring Base
  parts.push({ mat: 'champagneGold', geo: placeGeo(new THREE.CylinderGeometry(plinthR, plinthR * 1.008, plinthH, 72, 1), [0, plinthH * 0.5, 0]) });
  parts.push({ mat: 'champagneGold', geo: placeGeo(new THREE.TorusGeometry(plinthR, 0.005, 8, 72), [0, plinthH, 0], [Math.PI * 0.5, 0, 0]) });

  // 2) Signature 360° Hand-Gathered Fine Vertical Pleated Exterior Shell (flaring cleanly OUTSIDE seat & barrel!)
  const nTheta = 320;
  const nV = 28;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  const outerTopY = (theta) => {
    const absT = Math.abs(theta);
    const armStep = smoothstep(0.98, 1.14, absT);
    const backRise = smoothstep(1.14, Math.PI, absT);
    return seatRimY + armStep * (armFrontY - seatRimY) + backRise * (backPeakY - armFrontY);
  };

  for (let iv = 0; iv <= nV; iv++) {
    const v = iv / nV;
    for (let it = 0; it <= nTheta; it++) {
      const frac = it / nTheta;
      const theta = (frac - 0.5) * Math.PI * 2;
      const topY = outerTopY(theta);
      const y = plinthH + (topY - plinthH) * v;

      const heightRatio = (y - plinthH) / (backPeakY - plinthH);
      // Clean continuous chalice flare: 0.352m at plinth -> 0.422m at top rim (guaranteed > inner seat radius 0.345!)
      let r = 0.352 + Math.pow(heightRatio, 0.85) * 0.070 + Math.cos(theta) * 0.012 * (1 - heightRatio * 0.5);

      const pleatWave =
        Math.sin(theta * 84) * 0.58 +
        Math.sin(theta * 168 + 0.7) * 0.24 +
        Math.cos(theta * 42 - 0.4) * 0.22 +
        Math.sin(theta * 126 + 1.3) * 0.14;
      const vertEnv = Math.sin(v * Math.PI * 0.92 + 0.08);
      r += pleatWave * 0.013 * (0.42 + 0.58 * vertEnv);

      positions.push(Math.sin(theta) * r, y, Math.cos(theta) * r);
      uvs.push(frac * 5.0, v * 1.4);
      const ao = clamp(0.76 + pleatWave * 0.22 - (1 - v) * 0.08, 0.48, 1.0);
      colors.push(ao, ao, ao);
    }
  }
  const stride = nTheta + 1;
  for (let iv = 0; iv < nV; iv++) {
    for (let it = 0; it < nTheta; it++) {
      const a = iv * stride + it;
      const b = iv * stride + it + 1;
      const c = (iv + 1) * stride + it;
      const d = (iv + 1) * stride + it + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  const pleatedShellGeo = new THREE.BufferGeometry();
  pleatedShellGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  pleatedShellGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  pleatedShellGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  pleatedShellGeo.setIndex(indices);
  pleatedShellGeo.computeVertexNormals();
  parts.push({ mat: 'petrolVelvet', geo: pleatedShellGeo });

  // 3) Smooth 3-Panel Curved Inner Barrel Backrest with 2 Recessed Vertical Panel Seams
  const inThetaMin = 1.02;
  const inSteps = 96;
  const inVSteps = 18;
  const inPos = [];
  const inUvs = [];
  const inCols = [];
  const inIdx = [];

  for (let iv = 0; iv <= inVSteps; iv++) {
    const v = iv / inVSteps;
    for (let it = 0; it <= inSteps; it++) {
      const frac = it / inSteps;
      const theta = inThetaMin + frac * (Math.PI * 2 - inThetaMin * 2);
      const signedT = theta > Math.PI ? theta - Math.PI * 2 : theta;
      const absT = Math.abs(signedT);
      const topY = armFrontY + smoothstep(1.06, Math.PI, absT) * (backPeakY - armFrontY);
      const y = seatRimY - 0.04 + (topY - (seatRimY - 0.04)) * v;

      const hFrac = (y - (seatRimY - 0.04)) / (backPeakY - (seatRimY - 0.04));
      let r = 0.295 + Math.pow(hFrac, 0.82) * 0.065;
      const seamDist = Math.abs(absT - 2.46);
      const groove = Math.exp(-Math.pow(seamDist / 0.042, 2));
      r += groove * 0.014;

      inPos.push(Math.sin(signedT) * r, y, Math.cos(signedT) * r);
      inUvs.push(frac * 3.0, v * 1.2);
      const ao = clamp(0.98 - groove * 0.34 - (1 - v) * 0.12, 0.52, 1.0);
      inCols.push(ao, ao, ao);
    }
  }
  const inStride = inSteps + 1;
  for (let iv = 0; iv < inVSteps; iv++) {
    for (let it = 0; it < inSteps; it++) {
      const a = iv * inStride + it;
      const b = iv * inStride + it + 1;
      const c = (iv + 1) * inStride + it;
      const d = (iv + 1) * inStride + it + 1;
      inIdx.push(a, c, b, b, c, d);
    }
  }
  const innerBarrelGeo = new THREE.BufferGeometry();
  innerBarrelGeo.setAttribute('position', new THREE.Float32BufferAttribute(inPos, 3));
  innerBarrelGeo.setAttribute('uv', new THREE.Float32BufferAttribute(inUvs, 2));
  innerBarrelGeo.setAttribute('color', new THREE.Float32BufferAttribute(inCols, 3));
  innerBarrelGeo.setIndex(inIdx);
  innerBarrelGeo.computeVertexNormals();
  parts.push({ mat: 'petrolVelvet', geo: innerBarrelGeo });

  // 4) Tailored Top Rim Cap + Dark-Slate Piping Cords
  const rimPos = [];
  const rimUvs = [];
  const rimIdx = [];
  const rimPtsOuter = [];
  for (let it = 0; it <= inSteps; it++) {
    const frac = it / inSteps;
    const theta = inThetaMin + frac * (Math.PI * 2 - inThetaMin * 2);
    const signedT = theta > Math.PI ? theta - Math.PI * 2 : theta;
    const absT = Math.abs(signedT);
    const topY = armFrontY + smoothstep(1.06, Math.PI, absT) * (backPeakY - armFrontY);
    const hRatio = (topY - plinthH) / (backPeakY - plinthH);
    const rOut = 0.352 + Math.pow(hRatio, 0.85) * 0.070 + Math.cos(signedT) * 0.012 * (1 - hRatio * 0.5);
    const rIn = 0.295 + 0.065;
    const pOut = new THREE.Vector3(Math.sin(signedT) * rOut, topY, Math.cos(signedT) * rOut);
    const pIn = new THREE.Vector3(Math.sin(signedT) * rIn, topY, Math.cos(signedT) * rIn);
    const pMid = new THREE.Vector3(Math.sin(signedT) * (rOut + rIn) * 0.5, topY + 0.011, Math.cos(signedT) * (rOut + rIn) * 0.5);
    rimPtsOuter.push(pOut);
    rimPos.push(pOut.x, pOut.y, pOut.z, pMid.x, pMid.y, pMid.z, pIn.x, pIn.y, pIn.z);
    rimUvs.push(frac * 3, 0, frac * 3, 0.5, frac * 3, 1);
  }
  for (let it = 0; it < inSteps; it++) {
    const a0 = it * 3, b0 = (it + 1) * 3;
    rimIdx.push(a0, a0 + 1, b0, b0, a0 + 1, b0 + 1, a0 + 1, a0 + 2, b0 + 1, b0 + 1, a0 + 2, b0 + 2);
  }
  const topRimGeo = new THREE.BufferGeometry();
  topRimGeo.setAttribute('position', new THREE.Float32BufferAttribute(rimPos, 3));
  topRimGeo.setAttribute('uv', new THREE.Float32BufferAttribute(rimUvs, 2));
  topRimGeo.setIndex(rimIdx);
  topRimGeo.computeVertexNormals();
  parts.push({ mat: 'petrolVelvet', geo: topRimGeo });

  parts.push({ mat: 'petrolPiping', geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rimPtsOuter, false), 90, 0.0055, 7, false) });

  for (const seamSign of [-1, 1]) {
    const signedT = seamSign * 2.46;
    const sPts = [];
    for (let iv = 0; iv <= 12; iv++) {
      const v = iv / 12;
      const topY = armFrontY + smoothstep(1.06, Math.PI, 2.46) * (backPeakY - armFrontY);
      const y = seatRimY - 0.02 + (topY - (seatRimY - 0.02)) * v;
      const hFrac = (y - (seatRimY - 0.04)) / (backPeakY - (seatRimY - 0.04));
      const r = 0.295 + Math.pow(hFrac, 0.82) * 0.065 + 0.006;
      sPts.push(new THREE.Vector3(Math.sin(signedT) * r, y, Math.cos(signedT) * r));
    }
    parts.push({ mat: 'petrolPiping', geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(sPts, false), 24, 0.005, 7, false) });
  }

  for (const sign of [-1, 1]) {
    const signedT = sign * 1.05;
    const ap = [], au = [], ai = [];
    for (let iv = 0; iv <= 10; iv++) {
      const v = iv / 10;
      const y = seatRimY + (armFrontY - seatRimY) * v;
      const hRatio = (y - plinthH) / (backPeakY - plinthH);
      const rOut = 0.352 + Math.pow(hRatio, 0.85) * 0.070;
      const rIn = 0.295 + ((y - (seatRimY - 0.04)) / (backPeakY - (seatRimY - 0.04))) * 0.065;
      ap.push(Math.sin(signedT) * rOut, y, Math.cos(signedT) * rOut, Math.sin(signedT) * rIn, y, Math.cos(signedT) * rIn);
      au.push(0, v, 0.3, v);
    }
    for (let iv = 0; iv < 10; iv++) {
      const a = iv * 2, b = iv * 2 + 1, c = (iv + 1) * 2, d = (iv + 1) * 2 + 1;
      if (sign > 0) ai.push(a, c, b, b, c, d);
      else ai.push(a, b, c, b, d, c);
    }
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.Float32BufferAttribute(ap, 3));
    ag.setAttribute('uv', new THREE.Float32BufferAttribute(au, 2));
    ag.setIndex(ai);
    ag.computeVertexNormals();
    parts.push({ mat: 'petrolVelvet', geo: ag });
  }

  // 5) Domed Circular Seat Cushion tucked cleanly INSIDE the pleated outer rim (ZERO side/back poke-through!)
  const seatR = 0.362;
  const seatGeo = new THREE.CylinderGeometry(seatR, seatR * 0.94, 0.055, 64, 1, false);
  const sPos = seatGeo.attributes.position;
  const sUv = seatGeo.attributes.uv;
  for (let i = 0; i < sPos.count; i++) {
    let x = sPos.getX(i);
    const y = sPos.getY(i);
    let z = sPos.getZ(i);
    // Keep rear half safely tucked inside inner barrel (r <= 0.33), while front half meets front pleated apron cleanly!
    const theta = Math.atan2(x, z);
    const frontFactor = smoothstep(1.3, 0.7, Math.abs(theta));
    const radScale = 0.88 + 0.14 * frontFactor;
    x *= radScale;
    z *= radScale;
    const rn = clamp(Math.hypot(x, z) / seatR, 0, 1);
    const ny = y > 0 ? y + (1 - rn * rn) * 0.048 : y;
    sPos.setXYZ(i, x, ny, z);
    sUv.setXY(i, (x / 0.72 + 0.5) * 1.6, (z / 0.72 + 0.5) * 1.6);
  }
  seatGeo.computeVertexNormals();
  parts.push({ mat: 'petrolVelvet', geo: placeGeo(seatGeo, [0, seatRimY - 0.025, 0.012]) });

  // Continuous subtle dark-petrol piping cord encircling the front seat edge
  const seatPipePts = [];
  for (let i = 0; i <= 48; i++) {
    const a = -1.04 + (2.08 * i) / 48;
    const hRatio = (seatRimY - plinthH) / (backPeakY - plinthH);
    const r = 0.352 + Math.pow(hRatio, 0.85) * 0.070 + Math.cos(a) * 0.012 * (1 - hRatio * 0.5) + 0.002;
    seatPipePts.push(new THREE.Vector3(Math.sin(a) * r, seatRimY + 0.002, Math.cos(a) * r));
  }
  parts.push({ mat: 'petrolPiping', geo: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seatPipePts, false), 64, 0.006, 8, false) });

  // Seamless mottled smoky slate-blue / petrol distressed jacquard velvet (exact 18.32.09 (2) color, ZERO diamonds!)
  const petrolTex = await generateLuxuryFabricTextures({
    size: 512,
    seed: 202,
    baseRgb: [86, 102, 120],
    sheenRgb: [148, 152, 156],
    mottleStrength: 0.42,
    weaveFreq: 132,
    weaveAmp: 0.08,
    normalStrength: 1.8,
  });

  await sharp('benim fotolar 2/WhatsApp Image 2026-12-02 at 18.32.09 (2).jpeg')
    .extract({ left: 110, top: 20, width: 1380, height: 1160 })
    .resize(960, 720, { fit: 'cover', position: 'center' })
    .sharpen({ sigma: 0.7 })
    .jpeg({ quality: 90 })
    .toFile(path.join(THUMBS_DIR, 'piliseli-fume-kadife-berjer.jpg'));

  return exportPartsToGLB(path.join(MODELS_DIR, 'piliseli-fume-kadife-berjer.glb'), 'PiliseliFumeKadifeBerjer', parts, async (doc) => {
    const mkTex = (buf, mime) => doc.createTexture().setImage(new Uint8Array(buf)).setMimeType(mime);
    const pvBase = mkTex(petrolTex.albedoJpg, 'image/jpeg');
    const pvNorm = mkTex(petrolTex.normalJpg, 'image/jpeg');
    return {
      petrolVelvet: doc.createMaterial('PetrolMottledVelvet').setBaseColorTexture(pvBase).setNormalTexture(pvNorm).setNormalScale(0.85).setRoughnessFactor(0.84).setMetallicFactor(0.05).setDoubleSided(true),
      petrolPiping: doc.createMaterial('PetrolSeamPiping').setBaseColorFactor([0.13, 0.16, 0.21, 1]).setRoughnessFactor(0.86).setMetallicFactor(0.03),
      champagneGold: doc.createMaterial('BrushedChampagneBrass').setBaseColorFactor([0.82, 0.68, 0.42, 1]).setRoughnessFactor(0.22).setMetallicFactor(0.92),
    };
  });
}

/**
 * ============================================================================
 * PRODUCT 3: CEVİZ ÇERÇEVELİ KREM PİLİSELİ & ALTIN ZİNCİRLİ KANEPE (benim fotolar 3)
 * ============================================================================
 */
async function buildProduct3WalnutCreamSofa() {
  const W = 2.45;
  const D = 0.96;
  const H = 0.80;
  const halfW = W * 0.5;
  const frontZ = D * 0.5;
  const backZ = -D * 0.5;
  const cornerR = 0.39;
  const plinthH = 0.052;
  const railH = 0.046;
  const bodyTopY = H - railH;

  const { pts } = sampleUPlanCurve(halfW - 0.03, frontZ - 0.03, backZ + 0.03, cornerR, 18, 28, 48);
  const parts = [];

  // 1) Continuous Curved Brushed Bronze Metal Plinth Base
  parts.push({
    mat: 'brushedBronze',
    geo: buildCurvedShellGeo(pts, {
      yBottomFn: () => 0,
      yTopFn: () => plinthH,
      offsetOutFn: () => -0.006,
      thickness: 0.042,
      vSteps: 2,
      uRepeat: 6,
      vRepeat: 0.3,
    }),
  });
  parts.push({
    mat: 'brushedBronze',
    geo: buildRoundedRearDeck(halfW - 0.04, frontZ - 0.04, backZ + 0.05, cornerR - 0.02, 0, plinthH),
  });

  // 2) Smooth Curved Wraparound Champagne-Ivory Shimmer Outer Shell
  parts.push({
    mat: 'creamShimmerOuter',
    geo: buildCurvedShellGeo(pts, {
      yBottomFn: () => plinthH,
      yTopFn: () => bodyTopY + 0.006,
      offsetOutFn: () => 0.0,
      thickness: 0.052,
      vSteps: 10,
      uRepeat: 5.5,
      vRepeat: 1.4,
    }),
  });

  // 3) High-Gloss Cognac Walnut Curved Top Crown Wood Rail + Front Vertical Trim
  parts.push({ mat: 'glossWalnut', geo: buildRoundedRailAlongU(pts, () => bodyTopY + railH * 0.48, 0.072, railH, -0.006, 14) });
  for (const sx of [-1, 1]) {
    parts.push({
      mat: 'glossWalnut',
      geo: placeGeo(new THREE.BoxGeometry(0.032, bodyTopY - plinthH + 0.01, 0.044), [sx * (halfW - 0.018), plinthH + (bodyTopY - plinthH) * 0.5, frontZ - 0.022]),
    });
  }

  // 4) Ultra-Fine 110+ Hand-Gathered Vertical Pleated Cream Velvet Inner Wall
  const innerCurve = sampleUPlanCurve(halfW - 0.082, frontZ - 0.045, backZ + 0.082, cornerR - 0.05, 36, 46, 92);
  parts.push({
    mat: 'creamPleated',
    geo: buildCurvedShellGeo(innerCurve.pts, {
      yBottomFn: () => plinthH + 0.24,
      yTopFn: () => bodyTopY - 0.002,
      offsetOutFn: () => 0.0,
      thickness: 0.046,
      vSteps: 18,
      uRepeat: 7,
      vRepeat: 1.2,
      pleatFn: (s, v, _u, isOuter) => {
        if (isOuter) return 0;
        const env = Math.sin(v * Math.PI * 0.94 + 0.06);
        const wave = Math.sin(s * 165) * 0.55 + Math.sin(s * 330 + 0.6) * 0.24 + Math.cos(s * 82 - 0.5) * 0.22;
        return wave * 0.012 * (0.45 + 0.55 * env);
      },
      aoFn: (s, v, _u, isOuter) => {
        if (isOuter) return 0.95;
        const wave = Math.sin(s * 165) * 0.55 + Math.cos(s * 82 - 0.5) * 0.22;
        return clamp(0.84 + wave * 0.18 - (1 - v) * 0.1, 0.58, 1.0);
      },
    }),
  });
  parts.push({ mat: 'creamPiping', geo: buildRoundedRailAlongU(innerCurve.pts, () => bodyTopY - 0.003, 0.014, 0.014, -0.022, 8) });

  // 5) Rounded-Rear-Corner Upholstered Champagne Apron Deck (ZERO corner poke-through!) + 2 Plush Piped Seat Cushions!
  const apronH = 0.23;
  parts.push({
    mat: 'creamVelvet',
    geo: buildRoundedRearDeck(halfW - 0.075, frontZ - 0.045, backZ + 0.08, cornerR - 0.04, plinthH, plinthH + apronH),
  });

  const seatW = (W - 0.24) * 0.5 - 0.006;
  const seatD = D - 0.23;
  const seatH = 0.165;
  const seatY = plinthH + apronH + seatH * 0.5 - 0.012;
  const seatZ = 0.095;
  for (const sx of [-1, 1]) {
    const cx = sx * (seatW * 0.5 + 0.007);
    parts.push({ mat: 'creamVelvet', geo: placeGeo(buildPlushSeatCushion(seatW, seatH, seatD, 1.8), [cx, seatY, seatZ]) });
    parts.push({ mat: 'creamPiping', geo: placeGeo(buildRectPipingTube(seatW, seatD, seatH * 0.45, 0.007, 0.042), [cx, seatY, seatZ]) });
    parts.push({ mat: 'creamPiping', geo: placeGeo(buildRectPipingTube(seatW, seatD, -seatH * 0.45, 0.0065, 0.042), [cx, seatY, seatZ]) });
  }

  // 6) 5 Exact Throw Pillows (2 Cream Corner + 2 Smoky Fox-Fur WITH 3D GOLD CURB-LINK CHAINS + 1 Cream Center Lumbar)
  for (const sx of [-1, 1]) {
    const cp = buildSculptedPillow(0.47, 0.45, 0.135, { uvMode: 'tile' });
    const cpPos = [sx * 0.88, seatY + 0.26, -0.04];
    const cpRot = [-0.14, -sx * 0.52, -sx * 0.06];
    parts.push({ mat: 'creamVelvet', geo: placeGeo(cp.geo, cpPos, cpRot) });
    parts.push({ mat: 'creamPiping', geo: placeGeo(new THREE.TubeGeometry(cp.seamCurve, 76, 0.007, 7, true), cpPos, cpRot) });

    const fp = buildSculptedPillow(0.48, 0.46, 0.16, { fluffyFurLobes: true, uvMode: 'full', segX: 38, segY: 34 });
    const chainGeo = build3DGoldChainOnPillow(0.48, 0.46, 0.16);
    const fpPos = [sx * 0.69, seatY + 0.26, 0.07];
    const fpRot = [-0.21, -sx * 0.36, -sx * 0.10];
    parts.push({ mat: 'smokyFoxFur', geo: placeGeo(fp.geo, fpPos, fpRot) });
    parts.push({ mat: 'polishedGoldChain', geo: placeGeo(chainGeo, fpPos, fpRot) });
  }

  const centerLumbar = buildSculptedPillow(0.64, 0.31, 0.13, { uvMode: 'tile' });
  parts.push({ mat: 'creamVelvet', geo: placeGeo(centerLumbar.geo, [0, seatY + 0.20, -0.09], [-0.16, 0, 0]) });
  parts.push({ mat: 'creamPiping', geo: placeGeo(new THREE.TubeGeometry(centerLumbar.seamCurve, 76, 0.0065, 7, true), [0, seatY + 0.20, -0.09], [-0.16, 0, 0]) });

  // Zero-stripe luminous champagne-ivory metallic jacquard shimmer velvet + fine pleated cream + real fox-fur crop!
  const creamShimmerTex = await generateLuxuryFabricTextures({
    size: 512,
    seed: 303,
    baseRgb: [212, 206, 190],
    sheenRgb: [236, 232, 220],
    mottleStrength: 0.45,
    weaveFreq: 136,
    weaveAmp: 0.07,
    normalStrength: 1.6,
  });
  const creamPleatedTex = await generateLuxuryFabricTextures({
    size: 512,
    seed: 309,
    baseRgb: [214, 208, 193],
    sheenRgb: [232, 227, 214],
    mottleStrength: 0.20,
    weaveFreq: 148,
    weaveAmp: 0.06,
    verticalPleatStripes: 24,
    normalStrength: 2.2,
  });
  const foxFurTex = await extractMacroPhotoTexture(
    'benim fotolar 3/WhatsApp Image 2026-12-02 at 18.32.18 (2).jpeg',
    { left: 190, top: 430, width: 780, height: 780 },
    1024,
    { normalStrength: 4.2, contrast: 1.08 }
  );
  const walnutTex = await generateGlossWalnutTextures(512);

  await sharp('benim fotolar 3/WhatsApp Image 2026-12-02 at 18.32.18.jpeg')
    .extract({ left: 20, top: 280, width: 1560, height: 880 })
    .resize(960, 720, { fit: 'cover', position: 'center' })
    .sharpen({ sigma: 0.7 })
    .jpeg({ quality: 90 })
    .toFile(path.join(THUMBS_DIR, 'ceviz-cerceveli-krem-piliseli-kanepe.jpg'));

  return exportPartsToGLB(path.join(MODELS_DIR, 'ceviz-cerceveli-krem-piliseli-kanepe.glb'), 'CevizCerceveliKremPiliseliKanepe', parts, async (doc) => {
    const mkTex = (buf, mime) => doc.createTexture().setImage(new Uint8Array(buf)).setMimeType(mime);
    const csBase = mkTex(creamShimmerTex.albedoJpg, 'image/jpeg');
    const csNorm = mkTex(creamShimmerTex.normalJpg, 'image/jpeg');
    const cpBase = mkTex(creamPleatedTex.albedoJpg, 'image/jpeg');
    const cpNorm = mkTex(creamPleatedTex.normalJpg, 'image/jpeg');
    const ffBase = mkTex(foxFurTex.albedoJpg, 'image/jpeg');
    const ffNorm = mkTex(foxFurTex.normalJpg, 'image/jpeg');
    const wnBase = mkTex(walnutTex.albedoJpg, 'image/jpeg');
    const wnNorm = mkTex(walnutTex.normalJpg, 'image/jpeg');

    return {
      creamShimmerOuter: doc.createMaterial('ChampagneShimmerOuter').setBaseColorTexture(csBase).setNormalTexture(csNorm).setNormalScale(0.85).setRoughnessFactor(0.74).setMetallicFactor(0.08).setDoubleSided(true),
      creamVelvet: doc.createMaterial('ChampagneCreamVelvet').setBaseColorTexture(csBase).setNormalTexture(csNorm).setNormalScale(0.60).setRoughnessFactor(0.80).setMetallicFactor(0.05).setDoubleSided(true),
      creamPleated: doc.createMaterial('CreamFinePleatedInner').setBaseColorTexture(cpBase).setNormalTexture(cpNorm).setNormalScale(1.1).setRoughnessFactor(0.84).setMetallicFactor(0.04).setDoubleSided(true),
      creamPiping: doc.createMaterial('CreamPiping').setBaseColorFactor([0.82, 0.79, 0.72, 1]).setRoughnessFactor(0.78).setMetallicFactor(0.04),
      glossWalnut: doc.createMaterial('GlossCognacWalnut').setBaseColorTexture(wnBase).setNormalTexture(wnNorm).setNormalScale(0.35).setRoughnessFactor(0.11).setMetallicFactor(0.06),
      brushedBronze: doc.createMaterial('BrushedBronzePlinth').setBaseColorFactor([0.66, 0.56, 0.40, 1]).setRoughnessFactor(0.24).setMetallicFactor(0.90),
      smokyFoxFur: doc.createMaterial('SmokyTaupeFoxFur').setBaseColorTexture(ffBase).setNormalTexture(ffNorm).setNormalScale(1.7).setRoughnessFactor(0.92).setMetallicFactor(0.0),
      polishedGoldChain: doc.createMaterial('PolishedGoldChain').setBaseColorFactor([0.96, 0.78, 0.30, 1]).setRoughnessFactor(0.14).setMetallicFactor(0.97),
    };
  });
}

async function main() {
  console.log('=== Polishing 3 Custom Luxury Salon 3D Models (V2 Clean Seamless PBR + Zero Rear Protrusion) ===');
  const m1 = await buildProduct1HazeranSofa();
  const m2 = await buildProduct2PleatedArmchair();
  const m3 = await buildProduct3WalnutCreamSofa();
  console.log('=== ALL 3 POLISHED MODELS COMPLETE ===', { m1, m2, m3 });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
