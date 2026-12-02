import * as THREE from 'three';
import type { ArchPlacedObject } from './types';
import { createFloorTexture, createWallTexture, createWovenRugTexture } from './textures';

/**
 * Builds crisp, low-overhead procedural 3D architectural furniture & fixtures
 * centered at X=0, Z=0 with bottom resting strictly at Y=0.
 * Cached textures from textures.ts are NEVER disposed here.
 */
export function buildParametricObject3D(
  obj: ArchPlacedObject,
  onTextureReady?: () => void
): { group: THREE.Group; dispose: () => void } {
  const grp = new THREE.Group();
  const disposables: Array<() => void> = [];

  const W = Math.max(0.2, obj.widthM);
  const D = Math.max(0.03, obj.depthM);
  const H = Math.max(0.01, obj.heightM);
  const primaryHex = obj.parametricColorHex || '#ece9e2';
  const accentHex = obj.parametricAccentHex || '#272624';

  const addBox = (
    bw: number,
    bh: number,
    bd: number,
    px: number,
    py: number,
    pz: number,
    mat: THREE.Material,
    castShadow = true
  ) => {
    const geo = new THREE.BoxGeometry(bw, bh, bd);
    disposables.push(() => geo.dispose());
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py, pz);
    m.castShadow = castShadow;
    m.receiveShadow = true;
    grp.add(m);
    return m;
  };

  if (obj.parametricKind === 'linear_fireplace' && H <= 0.25) {
    // Sleek tabletop glass-shielded bioethanol linear burner strip (sits cleanly ON TOP OF floating console/baza!)
    const steelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex || '#242322'),
      roughness: 0.34,
      metalness: 0.65,
    });
    const fireGlowMat = new THREE.MeshStandardMaterial({
      color: 0xff8c2b,
      emissive: 0xff7b1c,
      emissiveIntensity: 2.2,
      roughness: 0.4,
      toneMapped: false,
    });
    const fireCoreMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xffc84d,
      emissiveIntensity: 2.8,
      roughness: 0.3,
      toneMapped: false,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xf4f9ff,
      transparent: true,
      opacity: 0.24,
      roughness: 0.06,
      metalness: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    disposables.push(() => {
      steelMat.dispose();
      fireGlowMat.dispose();
      fireCoreMat.dispose();
      glassMat.dispose();
    });

    const trayH = Math.max(0.032, Math.min(0.06, H * 0.34));
    const glassH = Math.max(0.08, H - trayH * 0.5);
    // Matte-black steel burner base tray + center combustion slot
    addBox(W, trayH, D, 0, trayH * 0.5, 0, steelMat);
    addBox(W * 0.84, 0.012, Math.max(0.03, D * 0.26), 0, trayH + 0.005, 0, fireGlowMat, false);
    // Warm linear bioethanol flame ribbon
    const flames = Math.max(6, Math.min(12, Math.round(W * 10)));
    for (let i = 0; i < flames; i++) {
      const fx = -W * 0.38 + (W * 0.76 * i) / Math.max(1, flames - 1);
      const fh = Math.min(glassH * 0.72, 0.065 + (i % 3) * 0.022);
      const coneGeo = new THREE.ConeGeometry(0.018, fh, 6);
      disposables.push(() => coneGeo.dispose());
      const f = new THREE.Mesh(coneGeo, i % 2 === 0 ? fireGlowMat : fireCoreMat);
      f.position.set(fx, trayH + fh * 0.45, 0);
      grp.add(f);
    }
    // Front & back crystal-clear tempered glass wind-guard shields
    addBox(W * 0.96, glassH, 0.008, 0, trayH * 0.5 + glassH * 0.5, D * 0.44, glassMat, false);
    addBox(W * 0.96, glassH, 0.008, 0, trayH * 0.5 + glassH * 0.5, -D * 0.44, glassMat, false);
    const hearthLight = new THREE.PointLight(0xff9438, 0.85, 2.8, 1.8);
    hearthLight.position.set(0, trayH + glassH * 0.7, D * 0.45);
    grp.add(hearthLight);
  } else if (obj.parametricKind === 'linear_fireplace' || (obj.parametricKind === 'fireplace_marble' && H <= 1.05)) {
    // Modern low horizontal fireplace bench / TV baza (Şömineli Alçak TV Bazası)
    const isStone = /mermer|taş|stone|marble|beton|concrete/i.test(obj.name);
    const bodyTex = isStone ? createFloorTexture('marble', primaryHex, W * 1.2, H * 1.4) : null;
    const bodyMat = new THREE.MeshStandardMaterial({
      ...(bodyTex ? { map: bodyTex } : { color: new THREE.Color(primaryHex) }),
      roughness: isStone ? 0.3 : 0.5,
      metalness: 0.05,
    });
    const darkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#1e1e20'), roughness: 0.36, metalness: 0.55 });
    const fireGlowMat = new THREE.MeshStandardMaterial({
      color: 0xff8c2b,
      emissive: 0xff7b1c,
      emissiveIntensity: 2.2,
      roughness: 0.4,
      toneMapped: false,
    });
    const fireCoreMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xffc84d,
      emissiveIntensity: 2.8,
      roughness: 0.3,
      toneMapped: false,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xfff5e8,
      transparent: true,
      opacity: 0.18,
      roughness: 0.08,
      metalness: 0.2,
      depthWrite: false,
    });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffdca8 });
    disposables.push(() => {
      bodyMat.dispose();
      darkMat.dispose();
      fireGlowMat.dispose();
      fireCoreMat.dispose();
      glassMat.dispose();
      ledMat.dispose();
    });

    const baseH = Math.max(0.08, H * 0.24);
    const topT = Math.max(0.05, H * 0.16);
    const fireH = Math.max(0.14, H - baseH - topT);
    const fireW = Math.min(W * 0.62, Math.max(0.75, W * 0.48));
    const sideW = Math.max(0.12, (W - fireW) * 0.5);

    // Lower hearth plinth + top slab
    addBox(W, baseH, D, 0, baseH * 0.5, 0, bodyMat);
    addBox(W, topT, D, 0, H - topT * 0.5, 0, bodyMat);
    // Flanking cabinet bays left & right of linear fire ribbon
    addBox(sideW, fireH, D, -W * 0.5 + sideW * 0.5, baseH + fireH * 0.5, 0, bodyMat);
    addBox(sideW, fireH, D, W * 0.5 - sideW * 0.5, baseH + fireH * 0.5, 0, bodyMat);
    // Dark recessed burner firebox + glass shield + warm horizontal ribbon flames
    addBox(fireW + 0.02, fireH, D * 0.55, 0, baseH + fireH * 0.5, -D * 0.18, darkMat);
    addBox(fireW * 0.92, 0.03, D * 0.32, 0, baseH + 0.015, D * 0.05, darkMat, false);
    const flames = Math.max(7, Math.min(13, Math.round(fireW * 9)));
    for (let i = 0; i < flames; i++) {
      const fx = -fireW * 0.42 + (fireW * 0.84 * i) / Math.max(1, flames - 1);
      const fh = Math.min(fireH * 0.68, 0.09 + (i % 3) * 0.032);
      const coneGeo = new THREE.ConeGeometry(0.026, fh, 6);
      disposables.push(() => coneGeo.dispose());
      const f = new THREE.Mesh(coneGeo, i % 2 === 0 ? fireGlowMat : fireCoreMat);
      f.position.set(fx, baseH + 0.02 + fh * 0.45, D * 0.08);
      grp.add(f);
    }
    addBox(fireW * 0.94, 0.018, 0.05, 0, baseH + 0.02, D * 0.08, fireGlowMat, false);
    addBox(fireW, fireH * 0.92, 0.01, 0, baseH + fireH * 0.48, D * 0.46, glassMat, false);
    addBox(W * 0.9, 0.012, 0.022, 0, 0.008, D * 0.35, ledMat, false);

    const hearthLight = new THREE.PointLight(0xff9438, 0.95, 3.4, 1.8);
    hearthLight.position.set(0, baseH + fireH * 0.5, D * 0.65);
    grp.add(hearthLight);
  } else if (obj.parametricKind === 'fireplace_marble') {
    // Pure marble fireplace monolith (TV is now a separate movable object!)
    const marbleTex = createFloorTexture('marble', primaryHex, W * 1.4, H * 1.4);
    const marbleMat = new THREE.MeshStandardMaterial({ map: marbleTex, roughness: 0.28, metalness: 0.04 });
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      roughness: 0.42,
      metalness: 0.55,
    });
    const fireGlowMat = new THREE.MeshStandardMaterial({
      color: 0xff8c2b,
      emissive: 0xff7b1c,
      emissiveIntensity: 2.2,
      roughness: 0.4,
      toneMapped: false,
    });
    const fireCoreMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xffc84d,
      emissiveIntensity: 2.8,
      roughness: 0.3,
      toneMapped: false,
    });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xfff5e8,
      transparent: true,
      opacity: 0.16,
      roughness: 0.1,
      metalness: 0.2,
      depthWrite: false,
    });
    disposables.push(() => {
      marbleMat.dispose();
      darkSteelMat.dispose();
      fireGlowMat.dispose();
      fireCoreMat.dispose();
      glassMat.dispose();
    });

    const hearthH = Math.min(0.32, H * 0.14);
    addBox(W, hearthH, D, 0, hearthH * 0.5, 0, marbleMat);

    const bodyW = W * 0.74;
    const bodyD = D * 0.82;
    const bodyZ = -(D - bodyD) * 0.5;
    const fireW = Math.min(bodyW * 0.74, 1.15);
    const fireH = Math.min(0.42, H * 0.22);
    const fireBottom = hearthH + 0.06;
    const fireTop = fireBottom + fireH;

    const pierW = (bodyW - fireW) * 0.5;
    if (pierW > 0.05) {
      addBox(pierW, fireH + 0.06, bodyD, -bodyW * 0.5 + pierW * 0.5, hearthH + (fireH + 0.06) * 0.5, bodyZ, marbleMat);
      addBox(pierW, fireH + 0.06, bodyD, bodyW * 0.5 - pierW * 0.5, hearthH + (fireH + 0.06) * 0.5, bodyZ, marbleMat);
    }
    addBox(fireW + 0.04, fireH + 0.06, bodyD * 0.45, 0, hearthH + (fireH + 0.06) * 0.5, bodyZ - bodyD * 0.25, darkSteelMat);
    addBox(fireW, 0.06, bodyD * 0.92, 0, hearthH + 0.03, bodyZ, darkSteelMat);

    const flameCount = 7;
    for (let i = 0; i < flameCount; i++) {
      const fx = -fireW * 0.38 + (fireW * 0.76 * i) / (flameCount - 1);
      const fh = 0.12 + (i % 3) * 0.04;
      const coneGeo = new THREE.ConeGeometry(0.036, fh, 6);
      disposables.push(() => coneGeo.dispose());
      const f = new THREE.Mesh(coneGeo, i % 2 === 0 ? fireGlowMat : fireCoreMat);
      f.position.set(fx, fireBottom + fh * 0.45, bodyZ + 0.03);
      grp.add(f);
    }
    addBox(fireW * 0.85, 0.025, 0.08, 0, fireBottom + 0.015, bodyZ + 0.03, fireGlowMat, false);
    addBox(fireW, fireH * 0.88, 0.01, 0, fireBottom + fireH * 0.46, bodyZ + bodyD * 0.46, glassMat, false);

    // Single warm hearth PointLight for realistic ambiance
    const hearthLight = new THREE.PointLight(0xff9438, 1.05, 3.8, 1.8);
    hearthLight.position.set(0, fireBottom + fireH * 0.5, bodyZ + bodyD * 0.7);
    grp.add(hearthLight);

    const upperH = Math.max(0.2, H - fireTop);
    addBox(bodyW, upperH, bodyD, 0, fireTop + upperH * 0.5, bodyZ, marbleMat);
  } else if (obj.parametricKind === 'tv_wall_unit') {
    const slatTex = createWallTexture('slats', primaryHex);
    const slatMat = new THREE.MeshStandardMaterial({ map: slatTex, roughness: 0.65 });
    const consoleMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      roughness: 0.48,
      metalness: 0.08,
    });
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.14, metalness: 0.35 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffdca8 });
    disposables.push(() => {
      slatMat.dispose();
      consoleMat.dispose();
      screenMat.dispose();
      ledMat.dispose();
    });

    addBox(W, H, 0.05, 0, H * 0.5, -D * 0.5 + 0.025, slatMat);
    const consH = 0.36;
    addBox(W * 0.94, consH, D - 0.05, 0, 0.22 + consH * 0.5, 0.025, consoleMat);
    addBox(W * 0.88, 0.015, 0.03, 0, 0.215, D * 0.25, ledMat, false);
    const tvW = Math.min(W * 0.64, 1.55);
    const tvH = tvW * 0.5625;
    const tvY = Math.min(H - tvH * 0.5 - 0.2, 1.32);
    addBox(tvW + 0.025, tvH + 0.025, 0.036, 0, tvY, -D * 0.5 + 0.07, consoleMat);
    addBox(tvW, tvH, 0.008, 0, tvY, -D * 0.5 + 0.09, screenMat, false);
  } else if (obj.parametricKind === 'tv_baza') {
    // Sleek modern floating or floor low TV media console / baza with minimalist doors, media niche & warm under-LED
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.48, metalness: 0.04 });
    const seamMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex).multiplyScalar(0.76), roughness: 0.65 });
    const nicheMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#202022'), roughness: 0.52 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffdca8 });
    disposables.push(() => {
      bodyMat.dispose();
      seamMat.dispose();
      nicheMat.dispose();
      ledMat.dispose();
    });

    // Main monolithic body with crisp top chamfer
    addBox(W, H, D - 0.02, 0, H * 0.5, -0.01, bodyMat);
    addBox(W + 0.006, 0.022, D, 0, H - 0.011, 0, bodyMat);

    // 3 or 4 minimalist handleless drawer/door fronts (optionally dark open center media niche if wide)
    const cols = W >= 2.2 ? 4 : W >= 1.45 ? 3 : 2;
    const cw = (W - 0.03) / cols;
    const hasOpenCenter = cols === 3 && /ceviz|ahşap|wood|walnut|meşe|open|açık/i.test(`${obj.name} ${primaryHex}`);
    for (let i = 0; i < cols; i++) {
      const cx = -W * 0.5 + 0.015 + cw * (i + 0.5);
      if (hasOpenCenter && i === 1) {
        addBox(cw - 0.02, H - 0.07, 0.04, cx, H * 0.48, D * 0.5 - 0.025, nicheMat, false);
      } else {
        addBox(cw - 0.01, H - 0.035, 0.02, cx, H * 0.49, D * 0.5 - 0.01, bodyMat);
      }
      if (i > 0) addBox(0.007, H - 0.035, 0.012, cx - cw * 0.5, H * 0.49, D * 0.5 - 0.012, seamMat, false);
    }
    // Subtle warm recessed under-glow strip
    addBox(W * 0.9, 0.012, 0.022, 0, 0.008, D * 0.22, ledMat, false);
  } else if (obj.parametricKind === 'wall_shelf') {
    // Floating wall shelf, open box cubby, or multi-tier architectural wall bookcase (never a pitch-black TV box!)
    const baseCol = new THREE.Color(primaryHex || '#f2f0ec');
    const woodMat = new THREE.MeshStandardMaterial({ color: baseCol, roughness: 0.5 });
    const backCol = baseCol.clone().multiplyScalar(0.92);
    const backMat = new THREE.MeshStandardMaterial({ color: backCol, roughness: 0.76 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffe4b8 });
    disposables.push(() => {
      woodMat.dispose();
      backMat.dispose();
      ledMat.dispose();
    });
    if (H >= 0.42) {
      // Multi-tier recessed / floating wall bookcase with crisp horizontal shelves, books & small framed art prints!
      const t = 0.026;
      const tiers = Math.max(2, Math.min(5, Math.round(H / 0.34)));
      addBox(W, t, D, 0, t * 0.5, 0, woodMat);
      addBox(W, t, D, 0, H - t * 0.5, 0, woodMat);
      addBox(t, H, D, -W * 0.5 + t * 0.5, H * 0.5, 0, woodMat);
      addBox(t, H, D, W * 0.5 - t * 0.5, H * 0.5, 0, woodMat);
      // Soft recessed back panel matching shelf tone (never pitch-black!)
      addBox(W - t * 2, H - t * 2, 0.014, 0, H * 0.5, -D * 0.5 + 0.008, backMat, false);

      const innerH = H - t * 2;
      const tierH = innerH / tiers;
      for (let ti = 1; ti < tiers; ti++) {
        addBox(W - t * 2, 0.022, D - 0.016, 0, t + tierH * ti, 0.004, woodMat);
      }

      // Curated Scandinavian books & leaning small art frames on each shelf tier
      const decorPalette = [0x3b3a38, 0xc8b9a6, 0x8f6b53, 0xded9cf, 0x4c5d54, 0x252422];
      const decorMats = decorPalette.map((hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72 }));
      const paperMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.85 });
      disposables.push(() => {
        decorMats.forEach((m) => m.dispose());
        paperMat.dispose();
      });

      const innerW = Math.max(0.25, W - t * 2 - 0.06);
      const itemsPerTier = Math.max(2, Math.min(6, Math.round(innerW / 0.28)));
      for (let ti = 0; ti < tiers; ti++) {
        const shelfTopY = t + tierH * ti + (ti > 0 ? 0.011 : 0);
        const maxObjH = Math.max(0.12, tierH - 0.065);
        for (let bi = 0; bi < itemsPerTier; bi++) {
          const seed = ti * 11 + bi * 7;
          const frac = (bi + 0.5) / itemsPerTier;
          const bx = -innerW * 0.5 + frac * innerW + (((seed % 5) - 2) * 0.014);
          const isFrame = (seed % 3) !== 0;
          if (isFrame) {
            // Leaning framed art print / cover-out coffee-table book
            const fw = Math.min(innerW / itemsPerTier * 0.76, 0.14 + (seed % 4) * 0.032);
            const fh = Math.min(maxObjH * 0.86, 0.16 + ((seed + 1) % 3) * 0.045);
            const fMat = decorMats[seed % decorMats.length];
            addBox(fw, fh, 0.018, bx, shelfTopY + fh * 0.5, -D * 0.14, fMat, false);
            addBox(fw * 0.76, fh * 0.76, 0.006, bx, shelfTopY + fh * 0.5, -D * 0.14 + 0.011, paperMat, false);
          } else {
            // Small standing book cluster (2-3 books side by side)
            for (let k = 0; k < 3; k++) {
              const bh = Math.min(maxObjH * 0.82, 0.17 + ((seed + k) % 3) * 0.032);
              const bw = 0.024 + ((seed + k) % 2) * 0.008;
              const bd = Math.min(D * 0.72, 0.14);
              addBox(bw, bh, bd, bx + (k - 1) * 0.03, shelfTopY + bh * 0.5, -0.01, decorMats[(seed + k * 2) % decorMats.length], false);
            }
          }
        }
      }
    } else if (H >= 0.16) {
      // Open box cubby shelf
      const t = 0.026;
      addBox(W, t, D, 0, t * 0.5, 0, woodMat);
      addBox(W, t, D, 0, H - t * 0.5, 0, woodMat);
      addBox(t, H, D, -W * 0.5 + t * 0.5, H * 0.5, 0, woodMat);
      addBox(t, H, D, W * 0.5 - t * 0.5, H * 0.5, 0, woodMat);
      addBox(W - t * 2, H - t * 2, 0.016, 0, H * 0.5, -D * 0.5 + 0.01, backMat, false);
      addBox(W * 0.72, 0.008, 0.015, 0, H - t - 0.005, 0, ledMat, false);
    } else {
      // Thick architectural floating plank shelf
      addBox(W, H, D, 0, H * 0.5, 0, woodMat);
      addBox(W * 0.78, 0.008, 0.016, 0, 0.004, -D * 0.12, ledMat, false);
    }
  } else if (obj.parametricKind === 'decorative_vase') {
    const isWovenBasket =
      /sepet|basket|has[ıi]r|rattan|wicker/i.test(obj.name) &&
      !/çiçek|cicek|vazo|vase|buket|bouquet|mum|candle/i.test(obj.name);
    if (isWovenBasket) {
      // Authentic hollow woven rattan / wicker floor basket (open top, braided rim, zero snowballs!)
      const rattanCol = new THREE.Color(primaryHex && primaryHex !== '#e7e2d9' ? primaryHex : '#9c7552');
      const rattanMat = new THREE.MeshStandardMaterial({ color: rattanCol, roughness: 0.88, side: THREE.DoubleSide });
      const innerMat = new THREE.MeshStandardMaterial({ color: rattanCol.clone().multiplyScalar(0.56), roughness: 0.94 });
      const ribMat = new THREE.MeshStandardMaterial({ color: rattanCol.clone().multiplyScalar(0.84), roughness: 0.9 });
      const rTop = Math.min(0.26, Math.max(0.11, Math.min(W, D) * 0.48));
      const rBot = rTop * 0.82;
      const bH = Math.max(0.18, Math.min(0.46, H));
      const wallGeo = new THREE.CylinderGeometry(rTop, rBot, bH, 28, 1, true);
      const baseGeo = new THREE.CylinderGeometry(rBot * 0.98, rBot * 0.98, 0.02, 24);
      const rimGeo = new THREE.TorusGeometry(rTop, 0.016, 10, 28);
      rimGeo.rotateX(Math.PI / 2);
      disposables.push(() => {
        rattanMat.dispose();
        innerMat.dispose();
        ribMat.dispose();
        wallGeo.dispose();
        baseGeo.dispose();
        rimGeo.dispose();
      });
      const wall = new THREE.Mesh(wallGeo, rattanMat);
      wall.position.y = bH * 0.5;
      wall.castShadow = true;
      wall.receiveShadow = true;
      grp.add(wall);
      const base = new THREE.Mesh(baseGeo, innerMat);
      base.position.y = 0.012;
      grp.add(base);
      const rim = new THREE.Mesh(rimGeo, ribMat);
      rim.position.y = bH - 0.008;
      rim.castShadow = true;
      grp.add(rim);
      // Subtle horizontal woven rattan bands
      for (let ri = 1; ri <= 4; ri++) {
        const frac = ri / 5;
        const rr = rBot + (rTop - rBot) * frac + 0.003;
        const ringG = new THREE.TorusGeometry(rr, 0.005, 6, 26);
        ringG.rotateX(Math.PI / 2);
        disposables.push(() => ringG.dispose());
        const ringM = new THREE.Mesh(ringG, ribMat);
        ringM.position.y = bH * frac;
        grp.add(ringM);
      }
    } else {
      // Sculpted stoneware/ceramic tabletop vase + natural airy botanical stems & delicate blossoms (no giant snowballs!)
      const vaseMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(primaryHex || '#a36b43'),
        roughness: 0.42,
        metalness: 0.05,
      });
      const leafCol = (() => {
        const c = new THREE.Color(accentHex || '#476140');
        // Keep foliage genuinely leafy green even if Vision sent white/cream as accentColorHex for white flowers!
        return c.g > c.r * 1.05 && c.g > c.b * 1.02 ? c : new THREE.Color('#476140');
      })();
      const foliageMat = new THREE.MeshStandardMaterial({ color: leafCol, roughness: 0.82 });
      const foliageDarkMat = new THREE.MeshStandardMaterial({ color: leafCol.clone().multiplyScalar(0.78), roughness: 0.85 });
      const bloomMat = new THREE.MeshStandardMaterial({ color: 0xf7f4ec, roughness: 0.68 });
      const stemMat = new THREE.MeshStandardMaterial({ color: 0x3b5235, roughness: 0.88 });
      disposables.push(() => {
        vaseMat.dispose();
        foliageMat.dispose();
        foliageDarkMat.dispose();
        bloomMat.dispose();
        stemMat.dispose();
      });

      const r = Math.min(0.11, Math.max(0.05, Math.min(W, D) * 0.28));
      const vaseH = Math.max(0.1, H * 0.52);
      // Smooth curved pottery silhouette via LatheGeometry (foot -> rounded belly -> shoulder -> tapered neck -> lip)
      const lathePts = [
        new THREE.Vector2(0.001, 0),
        new THREE.Vector2(r * 0.72, 0),
        new THREE.Vector2(r * 0.96, vaseH * 0.22),
        new THREE.Vector2(r * 1.0, vaseH * 0.54),
        new THREE.Vector2(r * 0.84, vaseH * 0.78),
        new THREE.Vector2(r * 0.48, vaseH * 0.92),
        new THREE.Vector2(r * 0.54, vaseH),
        new THREE.Vector2(r * 0.44, vaseH),
      ];
      const bodyGeo = new THREE.LatheGeometry(lathePts, 24);
      disposables.push(() => bodyGeo.dispose());
      const vase = new THREE.Mesh(bodyGeo, vaseMat);
      vase.castShadow = true;
      vase.receiveShadow = true;
      grp.add(vase);

      const isCandleTray = /mum|candle|tepsi|tray/i.test(obj.name);
      if (isCandleTray) {
        const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd580 });
        disposables.push(() => glowMat.dispose());
        addBox(Math.min(0.36, W), 0.016, Math.min(0.26, D), 0, 0.008, 0, vaseMat);
        const flame = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), glowMat);
        flame.position.set(0, vaseH + 0.032, 0);
        disposables.push(() => flame.geometry.dispose());
        grp.add(flame);
      } else {
        // Airy organic bouquet: 9 delicate fanned stems with small layered leaves & crisp white petals
        const bouquetH = Math.max(0.1, H - vaseH);
        const leafGeo = new THREE.SphereGeometry(1, 8, 6);
        const petalGeo = new THREE.IcosahedronGeometry(1, 1);
        disposables.push(() => {
          leafGeo.dispose();
          petalGeo.dispose();
        });
        const stemCount = 9;
        for (let i = 0; i < stemCount; i++) {
          const angle = (i / stemCount) * Math.PI * 2 + (i % 2) * 0.28;
          const spread = r * (0.45 + (i % 3) * 0.42);
          const tipH = bouquetH * (0.58 + (i % 4) * 0.12);
          const tipX = Math.cos(angle) * spread;
          const tipZ = Math.sin(angle) * spread;
          const tipY = vaseH + tipH;

          // Slender tilted stem emerging from vase mouth
          const len = Math.hypot(tipX, tipH + 0.03, tipZ);
          const stemGeo = new THREE.CylinderGeometry(0.0025, 0.0035, len, 6);
          disposables.push(() => stemGeo.dispose());
          const stem = new THREE.Mesh(stemGeo, stemMat);
          stem.position.set(tipX * 0.5, vaseH - 0.02 + (tipH + 0.02) * 0.5, tipZ * 0.5);
          stem.quaternion.setFromUnitVectors(
            new THREE.Vector3(0, 1, 0),
            new THREE.Vector3(tipX, tipH + 0.02, tipZ).normalize()
          );
          grp.add(stem);

          // 2 small flat leaves mid-stem
          for (let li = 0; li < 2; li++) {
            const lf = 0.48 + li * 0.28;
            const leaf = new THREE.Mesh(leafGeo, (i + li) % 2 === 0 ? foliageMat : foliageDarkMat);
            leaf.position.set(
              tipX * lf + Math.cos(angle + 0.8 * (li ? 1 : -1)) * 0.018,
              vaseH + tipH * lf,
              tipZ * lf + Math.sin(angle + 0.8 * (li ? 1 : -1)) * 0.018
            );
            leaf.scale.set(0.024, 0.008, 0.014);
            leaf.rotation.set(0.3, angle + li, 0.4);
            grp.add(leaf);
          }

          // Delicate small flower blossom cluster at stem tip (compact 1.6-2.4cm buds, never giant snowballs!)
          const bl = new THREE.Mesh(petalGeo, bloomMat);
          bl.position.set(tipX, tipY, tipZ);
          const br = 0.016 + (i % 3) * 0.004;
          bl.scale.set(br * 1.15, br * 0.85, br * 1.15);
          bl.castShadow = true;
          grp.add(bl);
        }
      }
    }
  } else if (obj.parametricKind === 'wall_tv') {
    const bezelMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex),
      roughness: 0.34,
      metalness: 0.55,
    });
    const screenMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex || '#0b0c10'),
      roughness: 0.12,
      metalness: 0.4,
    });
    const ledDotMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    disposables.push(() => {
      bezelMat.dispose();
      screenMat.dispose();
      ledDotMat.dispose();
    });
    const thick = Math.max(0.03, Math.min(0.08, D));
    addBox(W, H, thick * 0.72, 0, H * 0.5, 0, bezelMat);
    addBox(W - 0.024, H - 0.024, 0.008, 0, H * 0.5, thick * 0.4, screenMat, false);
    // Subtle slim wall-mount bracket behind TV
    addBox(W * 0.4, H * 0.3, thick * 0.28, 0, H * 0.5, -thick * 0.42, bezelMat, false);
    addBox(0.018, 0.006, 0.006, 0, 0.014, thick * 0.43, ledDotMat, false);
  } else if (obj.parametricKind === 'wardrobe') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.62 });
    const seamMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex).multiplyScalar(0.84), roughness: 0.7 });
    const handleMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.32, metalness: 0.7 });
    disposables.push(() => {
      bodyMat.dispose();
      seamMat.dispose();
      handleMat.dispose();
    });
    addBox(W, H, D - 0.02, 0, H * 0.5, -0.01, bodyMat);
    const doors = Math.max(2, Math.min(6, Math.round(W / 0.52)));
    const dw = (W - 0.02) / doors;
    for (let i = 0; i < doors; i++) {
      const dx = -W * 0.5 + 0.01 + dw * (i + 0.5);
      addBox(dw - 0.012, H - 0.08, 0.022, dx, H * 0.5 + 0.02, D * 0.5 - 0.011, bodyMat);
      // Recessed vertical seam + slim handle
      if (i > 0) addBox(0.008, H - 0.08, 0.01, dx - dw * 0.5, H * 0.5 + 0.02, D * 0.5 - 0.015, seamMat, false);
      const hx = i % 2 === 0 ? dx + dw * 0.36 : dx - dw * 0.36;
      addBox(0.014, Math.min(0.45, H * 0.22), 0.024, hx, Math.min(H * 0.48, 1.15), D * 0.5 + 0.008, handleMat, false);
    }
    // Kick plinth
    addBox(W - 0.04, 0.07, D - 0.05, 0, 0.035, -0.015, seamMat, false);
  } else if (obj.parametricKind === 'dining_table') {
    const topMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.48 });
    const legMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.36, metalness: 0.42 });
    disposables.push(() => {
      topMat.dispose();
      legMat.dispose();
    });
    const topT = 0.045;
    const legH = Math.max(0.3, H - topT);
    const isRound = /yuvarlak|round|oval|daire/i.test(obj.name);
    if (isRound) {
      const r = Math.max(W, D) * 0.5;
      const topGeo = new THREE.CylinderGeometry(r, r, topT, 40);
      const colGeo = new THREE.CylinderGeometry(r * 0.22, r * 0.28, legH, 28);
      const baseGeo = new THREE.CylinderGeometry(r * 0.48, r * 0.5, 0.035, 32);
      disposables.push(() => {
        topGeo.dispose();
        colGeo.dispose();
        baseGeo.dispose();
      });
      const top = new THREE.Mesh(topGeo, topMat);
      top.position.set(0, H - topT * 0.5, 0);
      top.scale.set(W / (r * 2), 1, D / (r * 2));
      top.castShadow = true;
      top.receiveShadow = true;
      grp.add(top);
      const col = new THREE.Mesh(colGeo, legMat);
      col.position.set(0, legH * 0.5, 0);
      col.castShadow = true;
      grp.add(col);
      const base = new THREE.Mesh(baseGeo, legMat);
      base.position.set(0, 0.018, 0);
      grp.add(base);
    } else {
      addBox(W, topT, D, 0, H - topT * 0.5, 0, topMat);
      // Apron frame beneath tabletop for realistic carpentry look
      addBox(W - 0.14, 0.05, D - 0.14, 0, H - topT - 0.025, 0, topMat, false);
      const ix = Math.max(0.12, W * 0.5 - 0.09);
      const iz = Math.max(0.12, D * 0.5 - 0.09);
      for (const sx of [-ix, ix]) {
        for (const sz of [-iz, iz]) {
          addBox(0.055, legH, 0.055, sx, legH * 0.5, sz, legMat);
        }
      }
    }
  } else if (obj.parametricKind === 'dining_chair') {
    const seatMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.78 });
    const legMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.36, metalness: 0.45 });
    disposables.push(() => {
      seatMat.dispose();
      legMat.dispose();
    });
    const seatY = Math.min(0.47, H * 0.56);
    const isCurved = /kavis|yuvarlak|buklet|boucl|kadife|velvet|curved|organic|oval|döşemeli|ahşap/i.test(obj.name);
    if (isCurved) {
      const sr = Math.min(W, D) * 0.46;
      const seatGeo = new THREE.CylinderGeometry(sr, sr * 0.96, 0.068, 28);
      const backH = Math.max(0.18, H - seatY - 0.02);
      const backGeo = new THREE.CylinderGeometry(sr * 1.02, sr * 1.02, backH, 28, 1, true, Math.PI * 0.58, Math.PI * 0.84);
      const backMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentHex),
        roughness: 0.55,
        side: THREE.DoubleSide,
      });
      const legGeo = new THREE.CylinderGeometry(0.017, 0.013, seatY, 12);
      disposables.push(() => {
        seatGeo.dispose();
        backGeo.dispose();
        backMat.dispose();
        legGeo.dispose();
      });
      const seat = new THREE.Mesh(seatGeo, seatMat);
      seat.position.set(0, seatY, 0.02);
      seat.scale.set(W / (sr * 2), 1, D / (sr * 2));
      seat.castShadow = true;
      seat.receiveShadow = true;
      grp.add(seat);
      const back = new THREE.Mesh(backGeo, backMat);
      back.position.set(0, seatY + backH * 0.52, 0.01);
      back.castShadow = true;
      grp.add(back);
      const ix = W * 0.34;
      const iz = D * 0.32;
      for (const sx of [-ix, ix]) {
        for (const sz of [-iz, iz]) {
          const leg = new THREE.Mesh(legGeo, legMat);
          leg.position.set(sx, seatY * 0.5, sz);
          leg.castShadow = true;
          grp.add(leg);
        }
      }
    } else {
      addBox(W * 0.9, 0.065, D * 0.84, 0, seatY, 0.02, seatMat);
      addBox(W * 0.88, H - seatY, 0.065, 0, seatY + (H - seatY) * 0.5, -D * 0.38, seatMat);
      const ix = W * 0.38;
      const iz = D * 0.35;
      for (const sx of [-ix, ix]) {
        for (const sz of [-iz, iz]) {
          addBox(0.032, seatY, 0.032, sx, seatY * 0.5, sz, legMat);
        }
      }
    }
  } else if (obj.parametricKind === 'sofa') {
    const fabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.9 });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex).lerp(new THREE.Color('#ffffff'), 0.06),
      roughness: 0.92,
    });
    const pillowMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.86 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x262422, roughness: 0.38, metalness: 0.55 });
    disposables.push(() => {
      fabMat.dispose();
      cushionMat.dispose();
      pillowMat.dispose();
      legMat.dispose();
    });
    const legH = 0.12;
    const armW = Math.min(0.18, W * 0.11);
    const seatH = Math.min(0.32, Math.max(0.22, H * 0.34));
    const backD = Math.min(0.22, D * 0.24);
    const innerW = Math.max(0.4, W - armW * 2);
    // Base deck
    addBox(W, 0.14, D - 0.04, 0, legH + 0.07, 0, fabMat);
    // Backrest
    addBox(W, H - legH - 0.08, backD, 0, legH + 0.08 + (H - legH - 0.08) * 0.5, -D * 0.5 + backD * 0.5, fabMat);
    // Left & Right Armrests
    const armH = Math.min(H * 0.72, legH + seatH + 0.2);
    addBox(armW, armH - legH, D, -W * 0.5 + armW * 0.5, legH + (armH - legH) * 0.5, 0, fabMat);
    addBox(armW, armH - legH, D, W * 0.5 - armW * 0.5, legH + (armH - legH) * 0.5, 0, fabMat);
    // Seat cushions (2 or 3 distinct tufted sections)
    const seats = W >= 2.0 ? 3 : W >= 1.25 ? 2 : 1;
    const cw = (innerW - 0.02 * (seats - 1)) / seats;
    for (let i = 0; i < seats; i++) {
      const cx = -innerW * 0.5 + cw * (i + 0.5) + i * 0.02;
      addBox(cw, seatH * 0.58, D - backD - 0.03, cx, legH + 0.14 + seatH * 0.29, backD * 0.5 + 0.01, cushionMat);
      addBox(cw - 0.02, H - legH - 0.14 - seatH * 0.55, 0.14, cx, legH + 0.14 + seatH * 0.55 + (H - legH - 0.14 - seatH * 0.55) * 0.48, -D * 0.5 + backD + 0.07, cushionMat);
    }
    // Throw accent pillows on corners
    if (W >= 1.2) {
      addBox(0.32, 0.3, 0.11, -innerW * 0.38, legH + 0.14 + seatH * 0.6 + 0.14, -D * 0.5 + backD + 0.18, pillowMat);
      addBox(0.32, 0.3, 0.11, innerW * 0.38, legH + 0.14 + seatH * 0.6 + 0.14, -D * 0.5 + backD + 0.18, pillowMat);
    }
    // Tapered legs
    const lx = W * 0.5 - 0.12;
    const lz = D * 0.5 - 0.1;
    for (const sx of [-lx, lx]) {
      for (const sz of [-lz, lz]) {
        addBox(0.04, legH, 0.04, sx, legH * 0.5, sz, legMat);
      }
    }
  } else if (obj.parametricKind === 'armchair') {
    const fabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.9 });
    const cushionMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex).lerp(new THREE.Color('#ffffff'), 0.05),
      roughness: 0.92,
    });
    const pillowMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.86 });
    const legMat = new THREE.MeshStandardMaterial({ color: 0x262422, roughness: 0.4, metalness: 0.4 });
    disposables.push(() => {
      fabMat.dispose();
      cushionMat.dispose();
      pillowMat.dispose();
      legMat.dispose();
    });
    const legH = 0.1;
    const armW = Math.min(0.15, W * 0.18);
    const innerW = Math.max(0.36, W - armW * 2);
    const backD = Math.min(0.18, D * 0.24);
    addBox(W, 0.16, D - 0.03, 0, legH + 0.08, 0, fabMat);
    addBox(W, H - legH - 0.08, backD, 0, legH + 0.08 + (H - legH - 0.08) * 0.5, -D * 0.5 + backD * 0.5, fabMat);
    const armH = H * 0.72;
    addBox(armW, armH - legH, D, -W * 0.5 + armW * 0.5, legH + (armH - legH) * 0.5, 0, fabMat);
    addBox(armW, armH - legH, D, W * 0.5 - armW * 0.5, legH + (armH - legH) * 0.5, 0, fabMat);
    addBox(innerW, 0.17, D - backD - 0.03, 0, legH + 0.24, backD * 0.5 + 0.01, cushionMat);
    // Decorative accent pillow
    addBox(Math.min(0.34, innerW * 0.58), 0.28, 0.1, 0, legH + 0.46, -D * 0.5 + backD + 0.12, pillowMat);
    for (const sx of [-W * 0.38, W * 0.38]) {
      for (const sz of [-D * 0.36, D * 0.36]) {
        addBox(0.038, legH, 0.038, sx, legH * 0.5, sz, legMat);
      }
    }
  } else if (obj.parametricKind === 'coffee_table_round') {
    const topMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.42, metalness: 0.08 });
    const baseMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.5, metalness: 0.2 });
    const bookMat = new THREE.MeshStandardMaterial({ color: 0xeae5db, roughness: 0.8 });
    disposables.push(() => {
      topMat.dispose();
      baseMat.dispose();
      bookMat.dispose();
    });
    const r = Math.max(W, D) * 0.5;
    const topT = 0.04;
    const topGeo = new THREE.CylinderGeometry(r, r, topT, 40);
    const pedGeo = new THREE.CylinderGeometry(r * 0.42, r * 0.46, Math.max(0.15, H - topT), 32);
    disposables.push(() => {
      topGeo.dispose();
      pedGeo.dispose();
    });
    const top = new THREE.Mesh(topGeo, topMat);
    top.position.set(0, H - topT * 0.5, 0);
    top.scale.set(W / (r * 2), 1, D / (r * 2));
    top.castShadow = true;
    top.receiveShadow = true;
    grp.add(top);
    const ped = new THREE.Mesh(pedGeo, baseMat);
    ped.position.set(0, (H - topT) * 0.5, 0);
    ped.castShadow = true;
    grp.add(ped);
    // Subtle decorative coffee-table book
    addBox(Math.min(0.26, W * 0.35), 0.028, Math.min(0.2, D * 0.28), -W * 0.1, H + 0.014, 0.02, bookMat, false);
  } else if (obj.parametricKind === 'coffee_table_rect') {
    const topMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.45 });
    const legMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.35, metalness: 0.5 });
    disposables.push(() => {
      topMat.dispose();
      legMat.dispose();
    });
    const topT = 0.042;
    addBox(W, topT, D, 0, H - topT * 0.5, 0, topMat);
    if (H > 0.28) {
      addBox(W - 0.14, 0.022, D - 0.14, 0, H * 0.36, 0, topMat, false);
    }
    const legH = Math.max(0.15, H - topT);
    for (const sx of [-W * 0.44, W * 0.44]) {
      for (const sz of [-D * 0.42, D * 0.42]) {
        addBox(0.036, legH, 0.036, sx, legH * 0.5, sz, legMat);
      }
    }
  } else if (obj.parametricKind === 'desk' || obj.parametricKind === 'vanity_table') {
    const topMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.5 });
    const cabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.58 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x252527, roughness: 0.35, metalness: 0.7 });
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.14, metalness: 0.35 });
    disposables.push(() => {
      topMat.dispose();
      cabMat.dispose();
      metalMat.dispose();
      screenMat.dispose();
    });
    const topT = 0.04;
    const legH = Math.max(0.45, H - topT);
    addBox(W, topT, D, 0, H - topT * 0.5, 0, topMat);
    const isClassroomDesk =
      obj.parametricKind === 'desk' &&
      (/s[ıi]ra|okul|s[ıi]n[ıi]f|student|classroom|school/i.test(obj.name) || (W < 0.98 && D <= 0.68));
    if (isClassroomDesk) {
      // Authentic student / classroom desk: open under-desk book tray + 4 slim steel legs (no vanity knobs, no fake PC!)
      const trayY = H - topT - 0.12;
      addBox(W - 0.14, 0.016, D - 0.14, 0, trayY, 0, metalMat, false);
      addBox(W - 0.14, 0.09, 0.014, 0, trayY + 0.045, -(D - 0.14) * 0.5, metalMat, false);
      addBox(0.014, 0.09, D - 0.14, -(W - 0.14) * 0.5, trayY + 0.045, 0, metalMat, false);
      addBox(0.014, 0.09, D - 0.14, (W - 0.14) * 0.5, trayY + 0.045, 0, metalMat, false);
      for (const sx of [-W * 0.44, W * 0.44]) {
        for (const sz of [-D * 0.42, D * 0.42]) {
          addBox(0.032, legH, 0.032, sx, legH * 0.5, sz, metalMat);
        }
      }
      // Side stretchers connecting front & back legs cleanly
      addBox(0.024, 0.024, D * 0.84, -W * 0.44, legH * 0.28, 0, metalMat, false);
      addBox(0.024, 0.024, D * 0.84, W * 0.44, legH * 0.28, 0, metalMat, false);
    } else if (obj.parametricKind === 'desk' && W >= 1.0) {
      // Right pedestal drawer unit + left slim steel frame legs
      const pedW = Math.min(0.45, W * 0.3);
      addBox(pedW, legH, D - 0.06, W * 0.5 - pedW * 0.5 - 0.03, legH * 0.5, 0, cabMat);
      for (let d = 0; d < 3; d++) {
        const dy = legH * (0.2 + d * 0.3);
        addBox(pedW * 0.35, 0.012, 0.02, W * 0.5 - pedW * 0.5 - 0.03, dy, (D - 0.06) * 0.5 + 0.01, metalMat, false);
      }
      // Left leg pair
      addBox(0.036, legH, 0.036, -W * 0.5 + 0.06, legH * 0.5, -D * 0.5 + 0.06, metalMat);
      addBox(0.036, legH, 0.036, -W * 0.5 + 0.06, legH * 0.5, D * 0.5 - 0.06, metalMat);
      // Slim desktop monitor
      addBox(0.56, 0.34, 0.024, -W * 0.08, H + 0.25, -D * 0.26, screenMat);
      addBox(0.04, 0.12, 0.04, -W * 0.08, H + 0.06, -D * 0.28, metalMat, false);
      addBox(0.18, 0.012, 0.14, -W * 0.08, H + 0.006, -D * 0.26, metalMat, false);
    } else {
      // Vanity / console desk with slim apron drawers & 4 legs
      addBox(W - 0.08, 0.13, D - 0.06, 0, H - topT - 0.065, 0, topMat);
      addBox(0.02, 0.015, 0.02, -W * 0.22, H - topT - 0.065, D * 0.5 - 0.01, metalMat, false);
      addBox(0.02, 0.015, 0.02, W * 0.22, H - topT - 0.065, D * 0.5 - 0.01, metalMat, false);
      for (const sx of [-W * 0.45, W * 0.45]) {
        for (const sz of [-D * 0.42, D * 0.42]) {
          addBox(0.036, legH, 0.036, sx, legH * 0.5, sz, cabMat);
        }
      }
    }
  } else if (obj.parametricKind === 'office_chair') {
    const seatMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.62 });
    const metalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.32, metalness: 0.72 });
    disposables.push(() => {
      seatMat.dispose();
      metalMat.dispose();
    });
    const seatY = Math.min(0.48, H * 0.52);
    // 5-star caster base + gas lift cylinder
    const stemGeo = new THREE.CylinderGeometry(0.025, 0.028, seatY - 0.08, 16);
    disposables.push(() => stemGeo.dispose());
    const stem = new THREE.Mesh(stemGeo, metalMat);
    stem.position.y = 0.08 + (seatY - 0.08) * 0.5;
    grp.add(stem);
    for (let i = 0; i < 5; i++) {
      const ang = (i / 5) * Math.PI * 2;
      const armGeo = new THREE.BoxGeometry(0.03, 0.026, Math.min(0.28, W * 0.45));
      disposables.push(() => armGeo.dispose());
      const arm = new THREE.Mesh(armGeo, metalMat);
      arm.rotation.y = ang;
      arm.position.set(Math.sin(ang) * 0.13, 0.06, Math.cos(ang) * 0.13);
      grp.add(arm);
    }
    // Contoured upholstered seat + backrest + armrests
    addBox(W * 0.82, 0.08, D * 0.78, 0, seatY, 0.02, seatMat);
    addBox(W * 0.78, H - seatY - 0.04, 0.08, 0, seatY + (H - seatY) * 0.5, -D * 0.34, seatMat);
    addBox(0.04, 0.2, D * 0.52, -W * 0.42, seatY + 0.12, 0, metalMat, false);
    addBox(0.04, 0.2, D * 0.52, W * 0.42, seatY + 0.12, 0, metalMat, false);
  } else if (obj.parametricKind === 'nightstand') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.56 });
    const accentMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.36, metalness: 0.65 });
    disposables.push(() => {
      bodyMat.dispose();
      accentMat.dispose();
    });
    const legH = Math.min(0.1, H * 0.18);
    const boxH = Math.max(0.2, H - legH);
    addBox(W, boxH, D, 0, legH + boxH * 0.5, 0, bodyMat);
    addBox(W * 0.34, 0.014, 0.02, 0, legH + boxH * 0.72, D * 0.5 + 0.01, accentMat, false);
    addBox(W * 0.34, 0.014, 0.02, 0, legH + boxH * 0.32, D * 0.5 + 0.01, accentMat, false);
    for (const sx of [-W * 0.42, W * 0.42]) {
      for (const sz of [-D * 0.4, D * 0.4]) {
        addBox(0.028, legH, 0.028, sx, legH * 0.5, sz, accentMat);
      }
    }
  } else if (obj.parametricKind === 'sideboard') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.58 });
    const seamMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex).multiplyScalar(0.82), roughness: 0.65 });
    const handleMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.34, metalness: 0.68 });
    disposables.push(() => {
      bodyMat.dispose();
      seamMat.dispose();
      handleMat.dispose();
    });
    const legH = Math.min(0.14, H * 0.18);
    const cabH = Math.max(0.25, H - legH);
    addBox(W, cabH, D - 0.02, 0, legH + cabH * 0.5, -0.01, bodyMat);
    const doors = Math.max(2, Math.min(5, Math.round(W / 0.48)));
    const dw = (W - 0.02) / doors;
    for (let i = 0; i < doors; i++) {
      const dx = -W * 0.5 + 0.01 + dw * (i + 0.5);
      addBox(dw - 0.012, cabH - 0.04, 0.02, dx, legH + cabH * 0.5, D * 0.5 - 0.01, bodyMat);
      if (i > 0) addBox(0.008, cabH - 0.04, 0.01, dx - dw * 0.5, legH + cabH * 0.5, D * 0.5 - 0.014, seamMat, false);
      addBox(0.02, 0.02, 0.02, dx + (i % 2 === 0 ? dw * 0.34 : -dw * 0.34), legH + cabH * 0.72, D * 0.5 + 0.008, handleMat, false);
    }
    for (const sx of [-W * 0.45, W * 0.45]) {
      for (const sz of [-D * 0.38, D * 0.38]) {
        addBox(0.032, legH, 0.032, sx, legH * 0.5, sz, handleMat);
      }
    }
  } else if (obj.parametricKind === 'ottoman') {
    const fabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.92 });
    const baseMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.5 });
    disposables.push(() => {
      fabMat.dispose();
      baseMat.dispose();
    });
    const r = Math.max(W, D) * 0.5;
    const bodyGeo = new THREE.CylinderGeometry(r, r * 0.96, Math.max(0.18, H - 0.03), 32);
    const rimGeo = new THREE.CylinderGeometry(r * 0.92, r * 0.92, 0.03, 28);
    disposables.push(() => {
      bodyGeo.dispose();
      rimGeo.dispose();
    });
    const body = new THREE.Mesh(bodyGeo, fabMat);
    body.position.set(0, 0.03 + (H - 0.03) * 0.5, 0);
    body.scale.set(W / (r * 2), 1, D / (r * 2));
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);
    const rim = new THREE.Mesh(rimGeo, baseMat);
    rim.position.set(0, 0.015, 0);
    grp.add(rim);
  } else if (obj.parametricKind === 'potted_plant') {
    const isWovenBasketOnly =
      /sepet|basket|has[ıi]r|rattan|wicker/i.test(obj.name) &&
      !/bitki|ağaç|agac|saks[ıi]|çiçek|cicek|plant|tree|ficus|monstera|zeytin/i.test(obj.name);
    if (isWovenBasketOnly) {
      const rattanCol = new THREE.Color(primaryHex && primaryHex !== '#4b6343' ? primaryHex : '#9c7552');
      const rattanMat = new THREE.MeshStandardMaterial({ color: rattanCol, roughness: 0.88, side: THREE.DoubleSide });
      const innerMat = new THREE.MeshStandardMaterial({ color: rattanCol.clone().multiplyScalar(0.56), roughness: 0.94 });
      const ribMat = new THREE.MeshStandardMaterial({ color: rattanCol.clone().multiplyScalar(0.84), roughness: 0.9 });
      const rTop = Math.min(0.28, Math.max(0.12, Math.min(W, D) * 0.46));
      const rBot = rTop * 0.82;
      const bH = Math.max(0.2, Math.min(0.46, H));
      const wallGeo = new THREE.CylinderGeometry(rTop, rBot, bH, 28, 1, true);
      const baseGeo = new THREE.CylinderGeometry(rBot * 0.98, rBot * 0.98, 0.02, 24);
      const rimGeo = new THREE.TorusGeometry(rTop, 0.016, 10, 28);
      rimGeo.rotateX(Math.PI / 2);
      disposables.push(() => {
        rattanMat.dispose();
        innerMat.dispose();
        ribMat.dispose();
        wallGeo.dispose();
        baseGeo.dispose();
        rimGeo.dispose();
      });
      const wall = new THREE.Mesh(wallGeo, rattanMat);
      wall.position.y = bH * 0.5;
      wall.castShadow = true;
      wall.receiveShadow = true;
      grp.add(wall);
      const base = new THREE.Mesh(baseGeo, innerMat);
      base.position.y = 0.012;
      grp.add(base);
      const rim = new THREE.Mesh(rimGeo, ribMat);
      rim.position.y = bH - 0.008;
      rim.castShadow = true;
      grp.add(rim);
    } else if (H <= 0.62) {
      // Compact tabletop / windowsill potted plant (small terracotta/ceramic pot + delicate leafy sprigs!)
      const isGreenish = (() => {
        const c = new THREE.Color(primaryHex);
        return c.g > c.r * 1.06 && c.g > c.b * 1.02;
      })();
      const potColor = isGreenish ? accentHex || '#9f5f42' : primaryHex || '#9f5f42';
      const leafColor = isGreenish ? primaryHex : '#55734a';
      const potMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(potColor), roughness: 0.74 });
      const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.96 });
      const stemMat = new THREE.MeshStandardMaterial({ color: 0x4b6440, roughness: 0.86 });
      const leafMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(leafColor), roughness: 0.8 });
      const potR = Math.min(0.11, Math.max(0.055, Math.min(W, D) * 0.34));
      const potH = Math.min(0.16, Math.max(0.09, H * 0.38));
      const potGeo = new THREE.CylinderGeometry(potR, potR * 0.76, potH, 22);
      const soilGeo = new THREE.CylinderGeometry(potR * 0.9, potR * 0.9, 0.015, 18);
      const leafGeo = new THREE.SphereGeometry(1, 8, 6);
      disposables.push(() => {
        potMat.dispose();
        soilMat.dispose();
        stemMat.dispose();
        leafMat.dispose();
        potGeo.dispose();
        soilGeo.dispose();
        leafGeo.dispose();
      });
      const pot = new THREE.Mesh(potGeo, potMat);
      pot.position.y = potH * 0.5;
      pot.castShadow = true;
      grp.add(pot);
      const soil = new THREE.Mesh(soilGeo, soilMat);
      soil.position.y = potH - 0.008;
      grp.add(soil);
      const sprigH = Math.max(0.1, H - potH);
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2 + 0.3;
        const dx = Math.cos(ang) * potR * (0.7 + (i % 2) * 0.6);
        const dz = Math.sin(ang) * potR * (0.7 + (i % 2) * 0.6);
        const dy = sprigH * (0.65 + (i % 3) * 0.16);
        const len = Math.hypot(dx, dy, dz);
        const sGeo = new THREE.CylinderGeometry(0.003, 0.004, len, 6);
        disposables.push(() => sGeo.dispose());
        const st = new THREE.Mesh(sGeo, stemMat);
        st.position.set(dx * 0.5, potH + dy * 0.5, dz * 0.5);
        st.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, dy, dz).normalize());
        grp.add(st);
        for (let k = 0; k < 2; k++) {
          const lf = new THREE.Mesh(leafGeo, leafMat);
          const tFrac = 0.62 + k * 0.34;
          lf.position.set(dx * tFrac, potH + dy * tFrac, dz * tFrac);
          lf.scale.set(0.026, 0.008, 0.016);
          lf.rotation.set(0.25, ang + k * 0.8, 0.35);
          grp.add(lf);
        }
      }
    } else {
      // Primary color = foliage / pot tint so user can even recolor the pot or foliage!
      const isGreenish = (() => {
        const c = new THREE.Color(primaryHex);
        return c.g > c.r * 1.06 && c.g > c.b * 1.02;
      })();
      const potColor = isGreenish ? accentHex || '#3a3835' : primaryHex;
      const leafColor = isGreenish ? primaryHex : '#4c6444';
      const potMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(potColor), roughness: 0.72 });
      const soilMat = new THREE.MeshStandardMaterial({ color: 0x3b2f26, roughness: 0.96 });
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x624936, roughness: 0.88 });
      const leafMat1 = new THREE.MeshStandardMaterial({ color: new THREE.Color(leafColor), roughness: 0.82 });
      const leafMat2 = new THREE.MeshStandardMaterial({
        color: new THREE.Color(leafColor).multiplyScalar(0.78),
        roughness: 0.85,
      });
      disposables.push(() => {
        potMat.dispose();
        soilMat.dispose();
        trunkMat.dispose();
        leafMat1.dispose();
        leafMat2.dispose();
      });

      const potR = Math.min(0.24, Math.min(W, D) * 0.28);
      const potH = Math.min(0.42, H * 0.23);
      const potGeo = new THREE.CylinderGeometry(potR, potR * 0.78, potH, 28);
      const potRimGeo = new THREE.TorusGeometry(potR * 0.98, 0.016, 10, 28);
      potRimGeo.rotateX(Math.PI / 2);
      const soilGeo = new THREE.CylinderGeometry(potR * 0.92, potR * 0.92, 0.02, 20);
      const trunkH = Math.max(0.24, H * 0.44);
      const trunkGeo = new THREE.CylinderGeometry(0.015, 0.028, trunkH, 10);
      const branchGeo = new THREE.CylinderGeometry(0.007, 0.014, H * 0.3, 8);
      const leafMat3 = new THREE.MeshStandardMaterial({
        color: new THREE.Color(leafColor).multiplyScalar(1.16),
        roughness: 0.8,
      });
      const leafGeo = new THREE.IcosahedronGeometry(1, 1);
      disposables.push(() => {
        potGeo.dispose();
        potRimGeo.dispose();
        soilGeo.dispose();
        trunkGeo.dispose();
        branchGeo.dispose();
        leafMat3.dispose();
        leafGeo.dispose();
      });

      const pot = new THREE.Mesh(potGeo, potMat);
      pot.position.y = potH * 0.5;
      pot.castShadow = true;
      pot.receiveShadow = true;
      grp.add(pot);

      const potRim = new THREE.Mesh(potRimGeo, potMat);
      potRim.position.y = potH - 0.01;
      grp.add(potRim);

      const soil = new THREE.Mesh(soilGeo, soilMat);
      soil.position.y = potH - 0.01;
      grp.add(soil);

      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = potH + trunkH * 0.44;
      trunk.rotation.z = 0.04;
      trunk.castShadow = true;
      grp.add(trunk);

      // 4 architectural wooden branches fanning out organically
      const forkY = potH + trunkH * 0.78;
      const branchAngles: Array<[number, number]> = [
        [0.38, 0.4],
        [-0.42, 2.0],
        [0.35, 3.6],
        [-0.36, 5.1],
      ];
      branchAngles.forEach(([tilt, yaw]) => {
        const b = new THREE.Mesh(branchGeo, trunkMat);
        b.position.set(Math.sin(yaw) * 0.07, forkY + H * 0.1, Math.cos(yaw) * 0.07);
        b.rotation.set(tilt * Math.cos(yaw), 0, -tilt * Math.sin(yaw));
        b.castShadow = true;
        grp.add(b);
      });

      // Airy natural layered olive-tree foliage (18 varied small organic leaf tufts instead of 6 chunky spheres!)
      const canopyR = Math.min(W, D) * 0.48;
      const crownBaseY = forkY + 0.05;
      const crownSpan = Math.max(0.32, H - crownBaseY - 0.08);
      const leafMats = [leafMat1, leafMat2, leafMat3];
      for (let i = 0; i < 18; i++) {
        const frac = i / 18;
        const theta = i * 2.39996; // golden angle natural distribution
        const layerY = crownBaseY + crownSpan * (0.12 + 0.84 * Math.pow(frac, 0.75));
        const radSpread = canopyR * (0.18 + 0.82 * Math.sin(Math.PI * (0.15 + 0.8 * frac)));
        const tuftR = canopyR * (0.19 + (i % 4) * 0.032);
        const m = new THREE.Mesh(leafGeo, leafMats[i % 3]);
        m.position.set(Math.cos(theta) * radSpread * 0.72, layerY, Math.sin(theta) * radSpread * 0.72);
        m.scale.set(tuftR * 1.15, tuftR * 0.72, tuftR * 0.95);
        m.rotation.set(i * 0.6, theta, i * 0.4);
        m.castShadow = true;
        m.receiveShadow = true;
        grp.add(m);
      }
    }
  } else if (obj.parametricKind === 'table_lamp') {
    const baseMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.32, metalness: 0.65 });
    const shadeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex || '#fff4dc'),
      emissive: new THREE.Color(0xffdfa6),
      emissiveIntensity: 0.65,
      roughness: 0.45,
    });
    const r = Math.min(W, D) * 0.46;
    const baseGeo = new THREE.CylinderGeometry(r * 0.42, r * 0.52, H * 0.45, 24);
    const domeGeo = new THREE.SphereGeometry(r, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.62);
    disposables.push(() => {
      baseMat.dispose();
      shadeMat.dispose();
      baseGeo.dispose();
      domeGeo.dispose();
    });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.y = H * 0.225;
    base.castShadow = true;
    grp.add(base);
    const dome = new THREE.Mesh(domeGeo, shadeMat);
    dome.position.y = H - r * 0.62;
    grp.add(dome);
  } else if (obj.parametricKind === 'stairs') {
    const treadMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.56 });
    const steelMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.34, metalness: 0.72 });
    disposables.push(() => {
      treadMat.dispose();
      steelMat.dispose();
    });
    const steps = Math.max(6, Math.min(13, Math.round(H / 0.21)));
    const treadD = (D / steps) * 1.18;
    for (let i = 0; i < steps; i++) {
      const t = (i + 0.5) / steps;
      const sy = H * t;
      // Climbs from +Z (front bottom entry) up toward -Z (back mezzanine landing)!
      const sz = D * 0.5 - D * t;
      addBox(W, 0.046, treadD, 0, sy, sz, treadMat);
    }
    const diagLen = Math.hypot(D, H);
    const angle = Math.atan2(H, D);
    for (const sx of [-W * 0.42, W * 0.42]) {
      const stGeo = new THREE.BoxGeometry(0.048, 0.13, diagLen);
      disposables.push(() => stGeo.dispose());
      const st = new THREE.Mesh(stGeo, steelMat);
      st.position.set(sx, H * 0.5 - 0.06, 0);
      st.rotation.x = angle;
      st.castShadow = true;
      grp.add(st);
    }
  } else if (obj.parametricKind === 'bookshelf') {
    const baseCol = new THREE.Color(primaryHex || '#f2f0ec');
    const woodMat = new THREE.MeshStandardMaterial({ color: baseCol, roughness: 0.56 });
    // Soft architectural recessed back matching shelf tone (never a harsh pitch-black TV void!)
    const backMat = new THREE.MeshStandardMaterial({ color: baseCol.clone().multiplyScalar(0.92), roughness: 0.8 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffe4b8 });
    const decorPalette = [0x3b3a38, 0xc8b9a6, 0x8f6b53, 0xded9cf, 0x4c5d54, 0x252422];
    const decorMats = decorPalette.map((hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72 }));
    const paperMat = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.85 });
    disposables.push(() => {
      woodMat.dispose();
      backMat.dispose();
      ledMat.dispose();
      decorMats.forEach((m) => m.dispose());
      paperMat.dispose();
    });
    const th = 0.028;
    addBox(W, H, 0.018, 0, H * 0.5, -D * 0.5 + 0.009, backMat, false);
    addBox(th, H, D, -W * 0.5 + th * 0.5, H * 0.5, 0, woodMat);
    addBox(th, H, D, W * 0.5 - th * 0.5, H * 0.5, 0, woodMat);
    const shelves = Math.max(3, Math.min(7, Math.round(H / 0.36)));
    const innerW = Math.max(0.28, W - th * 2 - 0.06);
    const itemsPerTier = Math.max(2, Math.min(6, Math.round(innerW / 0.3)));
    for (let i = 0; i <= shelves; i++) {
      const sy = (H - th) * (i / shelves) + th * 0.5;
      addBox(W - th * 2, th, D, 0, sy, 0, woodMat);
      if (i > 0 && i < shelves) {
        addBox(W - th * 2.4, 0.006, 0.01, 0, sy - th * 0.6, -D * 0.5 + 0.03, ledMat, false);
      }
      if (i < shelves) {
        const tierH = (H - th) / shelves;
        const shelfTopY = sy + th * 0.5;
        const maxObjH = Math.max(0.12, tierH - th - 0.045);
        for (let bi = 0; bi < itemsPerTier; bi++) {
          const seed = i * 13 + bi * 7;
          const frac = (bi + 0.5) / itemsPerTier;
          const bx = -innerW * 0.5 + frac * innerW + (((seed % 5) - 2) * 0.015);
          if ((seed % 3) !== 0) {
            const fw = Math.min((innerW / itemsPerTier) * 0.74, 0.14 + (seed % 4) * 0.032);
            const fh = Math.min(maxObjH * 0.86, 0.16 + ((seed + 1) % 3) * 0.045);
            addBox(fw, fh, 0.018, bx, shelfTopY + fh * 0.5, -D * 0.14, decorMats[seed % decorMats.length], false);
            addBox(fw * 0.76, fh * 0.76, 0.006, bx, shelfTopY + fh * 0.5, -D * 0.14 + 0.011, paperMat, false);
          } else {
            for (let k = 0; k < 3; k++) {
              const bh = Math.min(maxObjH * 0.82, 0.17 + ((seed + k) % 3) * 0.032);
              const bw = 0.024 + ((seed + k) % 2) * 0.008;
              const bd = Math.min(D * 0.72, 0.14);
              addBox(bw, bh, bd, bx + (k - 1) * 0.03, shelfTopY + bh * 0.5, -0.01, decorMats[(seed + k * 2) % decorMats.length], false);
            }
          }
        }
      }
    }
  } else if (obj.parametricKind === 'bed_frame') {
    const duvetMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.86 });
    const frameWoodMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#b9936c'), roughness: 0.72 });
    const sheetMat = new THREE.MeshStandardMaterial({ color: 0xf5f3ee, roughness: 0.88 });
    const pillowAccentMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex).lerp(new THREE.Color(accentHex || '#b9936c'), 0.35),
      roughness: 0.86,
    });
    disposables.push(() => {
      duvetMat.dispose();
      frameWoodMat.dispose();
      sheetMat.dispose();
      pillowAccentMat.dispose();
    });
    const isLowPallet = H < 0.72;
    const hbH = isLowPallet ? Math.max(0.45, H) : Math.max(0.88, H);
    // Clean wood or vertical fluted upholstered headboard at -Z
    const isFlutedUpholstered = /oluklu|kadife|döşemeli|dosemeli|kiremit|terracotta|fluted|velvet|upholstered|tufted|yeşil|yesil/i.test(
      obj.name
    );
    if (!isLowPallet) {
      if (isFlutedUpholstered) {
        const hbMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.88 });
        disposables.push(() => hbMat.dispose());
        addBox(W + 0.1, hbH, 0.08, 0, hbH * 0.5, -D * 0.5 + 0.04, hbMat);
        const channels = Math.max(8, Math.min(16, Math.round(W / 0.14)));
        const chW = (W + 0.04) / channels;
        const fluteGeo = new THREE.CylinderGeometry(chW * 0.46, chW * 0.46, hbH - 0.06, 12);
        disposables.push(() => fluteGeo.dispose());
        for (let i = 0; i < channels; i++) {
          const fx = -(W + 0.04) * 0.5 + chW * (i + 0.5);
          const fl = new THREE.Mesh(fluteGeo, hbMat);
          fl.position.set(fx, hbH * 0.5, -D * 0.5 + 0.085);
          fl.scale.set(1, 1, 0.45);
          fl.castShadow = true;
          grp.add(fl);
        }
      } else {
        addBox(W + 0.08, hbH, 0.09, 0, hbH * 0.5, -D * 0.5 + 0.045, frameWoodMat);
        addBox(W * 0.45, hbH * 0.5, 0.045, -W * 0.24, hbH * 0.64, -D * 0.5 + 0.105, sheetMat);
        addBox(W * 0.45, hbH * 0.5, 0.045, W * 0.24, hbH * 0.64, -D * 0.5 + 0.105, sheetMat);
      }
    }
    // Natural wood bed/pallet base frame (uses accentHex instead of harsh black!)
    addBox(W + 0.04, 0.2, D - 0.04, 0, 0.1, 0.02, frameWoodMat);
    // Crisp white mattress
    addBox(W - 0.04, 0.22, D - 0.12, 0, 0.31, 0.03, sheetMat);
    // Quilted plush duvet grid (3x3 soft puff segments in true duvet color primaryHex!)
    const duvZ0 = -D * 0.08;
    const duvD = D * 0.58;
    const cols = 3;
    const rows = 3;
    const cellW = (W + 0.02) / cols;
    const cellD = duvD / rows;
    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        addBox(
          cellW - 0.025,
          0.14,
          cellD - 0.025,
          -W * 0.5 + cellW * (cx + 0.5),
          0.44,
          duvZ0 + cellD * (cz + 0.5),
          duvetMat
        );
      }
    }
    // Folded sheet collar above duvet
    addBox(W + 0.01, 0.1, 0.2, 0, 0.44, duvZ0 - 0.1, sheetMat);
    // Sleeping pillows + front accent cushions
    const pw = Math.min(0.68, W * 0.42);
    addBox(pw, 0.16, 0.34, -W * 0.24, 0.5, -D * 0.5 + 0.32, sheetMat);
    if (W > 1.2) {
      addBox(pw, 0.16, 0.34, W * 0.24, 0.5, -D * 0.5 + 0.32, sheetMat);
      addBox(pw * 0.68, 0.15, 0.2, -W * 0.2, 0.52, -D * 0.5 + 0.52, pillowAccentMat);
      addBox(pw * 0.68, 0.15, 0.2, W * 0.2, 0.52, -D * 0.5 + 0.52, pillowAccentMat);
    }
  } else if (obj.parametricKind === 'ac_unit') {
    const shellMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.32, metalness: 0.08 });
    const ventMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.5 });
    disposables.push(() => {
      shellMat.dispose();
      ventMat.dispose();
    });
    addBox(W, H, D, 0, H * 0.5, 0, shellMat);
    addBox(W * 0.88, H * 0.18, 0.02, 0, H * 0.18, D * 0.5 + 0.002, ventMat, false);
    addBox(W * 0.94, 0.012, 0.01, 0, H * 0.52, D * 0.5 + 0.003, ventMat, false);
  } else if (obj.parametricKind === 'wall_mirror') {
    const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.3, metalness: 0.65 });
    const mirrorMat = new THREE.MeshStandardMaterial({
      color: 0xe3ecf4,
      emissive: 0x3b4856,
      emissiveIntensity: 0.18,
      roughness: 0.12,
      metalness: 0.62,
    });
    disposables.push(() => {
      frameMat.dispose();
      mirrorMat.dispose();
    });
    // Arched/organic/wavy full-length mirror, round mirror, or crisp rectangular mirror
    const isArchedMirror = /kemer|arched|kavis|ark|kubbe|dalga|organik|wavy|organic|asimetrik|kaps[üu]l/i.test(obj.name);
    const isTallRect = !isArchedMirror && (H / Math.max(0.2, W) > 1.45 || /boy|dikdörtgen|köşeli|full.?length|zemin/i.test(obj.name));
    const isRoundMirror = !isArchedMirror && !isTallRect && /yuvarlak|round|daire|circular|oval/i.test(obj.name);
    if (isArchedMirror) {
      const r = W * 0.5;
      const rectH = Math.max(0.2, H - r);
      const border = 0.024;
      // Lower rectangular section
      addBox(W, rectH, D, 0, rectH * 0.5, 0, frameMat);
      addBox(Math.max(0.08, W - border * 2), Math.max(0.1, rectH - border), 0.01, 0, rectH * 0.5 + border * 0.5, D * 0.5 + 0.003, mirrorMat, false);
      // Upper semi-circular arch crown
      const archFrameGeo = new THREE.CylinderGeometry(r, r, D, 36, 1, false, 0, Math.PI);
      archFrameGeo.rotateX(Math.PI / 2);
      archFrameGeo.rotateZ(-Math.PI / 2);
      const archGlassGeo = new THREE.CylinderGeometry(Math.max(0.06, r - border), Math.max(0.06, r - border), 0.01, 36, 1, false, 0, Math.PI);
      archGlassGeo.rotateX(Math.PI / 2);
      archGlassGeo.rotateZ(-Math.PI / 2);
      disposables.push(() => {
        archFrameGeo.dispose();
        archGlassGeo.dispose();
      });
      const archFrame = new THREE.Mesh(archFrameGeo, frameMat);
      archFrame.position.set(0, rectH, 0);
      archFrame.castShadow = true;
      grp.add(archFrame);
      const archGlass = new THREE.Mesh(archGlassGeo, mirrorMat);
      archGlass.position.set(0, rectH, D * 0.5 + 0.003);
      grp.add(archGlass);
    } else if (isRoundMirror) {
      const r = Math.min(W, H) * 0.5;
      const rx = W * 0.5;
      const ry = H * 0.5;
      const rimGeo = new THREE.CylinderGeometry(r, r, D, 40);
      rimGeo.rotateX(Math.PI / 2);
      const glassGeo = new THREE.CylinderGeometry(Math.max(0.05, r - 0.025), Math.max(0.05, r - 0.025), 0.008, 40);
      glassGeo.rotateX(Math.PI / 2);
      disposables.push(() => {
        rimGeo.dispose();
        glassGeo.dispose();
      });
      const rim = new THREE.Mesh(rimGeo, frameMat);
      rim.position.set(0, H * 0.5, 0);
      rim.scale.set(rx / r, ry / r, 1);
      rim.castShadow = true;
      grp.add(rim);
      const glass = new THREE.Mesh(glassGeo, mirrorMat);
      glass.position.set(0, H * 0.5, D * 0.5 + 0.003);
      glass.scale.set(rx / r, ry / r, 1);
      grp.add(glass);
    } else {
      // Sleek architectural thin-frame rectangular mirror (great for Boy Aynası & wall mirrors!)
      const border = 0.028;
      addBox(W, H, D, 0, H * 0.5, 0, frameMat);
      addBox(Math.max(0.1, W - border * 2), Math.max(0.1, H - border * 2), 0.01, 0, H * 0.5, D * 0.5 + 0.003, mirrorMat, false);
    }
  } else if (obj.parametricKind === 'wall_art') {
    const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.45 });
    disposables.push(() => frameMat.dispose());
    addBox(W, H, D, 0, H * 0.5, 0, frameMat);
    if (obj.thumbUrl) {
      const tex = new THREE.TextureLoader().load(obj.thumbUrl, () => onTextureReady?.());
      tex.colorSpace = THREE.SRGBColorSpace;
      const artMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78, metalness: 0.02 });
      disposables.push(() => {
        tex.dispose();
        artMat.dispose();
      });
      addBox(Math.max(0.1, W - 0.05), Math.max(0.1, H - 0.05), 0.01, 0, H * 0.5, D * 0.5 + 0.003, artMat, false);
    } else {
      const canvasMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.85 });
      const accentBlock = new THREE.MeshStandardMaterial({ color: 0xb67d65, roughness: 0.85 });
      disposables.push(() => {
        canvasMat.dispose();
        accentBlock.dispose();
      });
      addBox(W - 0.07, H - 0.07, 0.012, 0, H * 0.5, D * 0.5 + 0.002, canvasMat, false);
      addBox(W * 0.42, H * 0.52, 0.014, -W * 0.12, H * 0.48, D * 0.5 + 0.005, accentBlock, false);
    }
  } else if (obj.parametricKind === 'kitchen_counter') {
    // Realistic Architectural Lower Kitchen Cabinet & Countertop Assembly:
    // Contract: primaryHex = cabinet doors (e.g. white or matte taupe), accentHex = countertop surface (e.g. light oak wood or white quartz)
    // When manual countertop catalog override is set (obj.countertopSurface), primaryHex = countertop & accentHex = cabinet!
    const topHex = obj.countertopSurface ? primaryHex : accentHex || '#f3f2ee';
    const cabHex = obj.countertopSurface ? accentHex : primaryHex || '#f2f0ec';
    const topCol = new THREE.Color(topHex || '#f3f2ee');
    const isWarmWoodTop =
      !obj.countertopSurface &&
      ((topCol.r > topCol.b * 1.14 && topCol.g > topCol.b * 1.04 && topCol.r > 0.35 && topCol.r < 0.9) ||
        /ahşap|ahsap|meşe|mese|ceviz|wood|oak|butcher/i.test(obj.name));
    const surfKind = obj.countertopSurface || (isWarmWoodTop ? 'plank_oak' : 'marble');
    const topTex = createFloorTexture(surfKind, topHex || '#f2f0ec', W * 1.1, D * 1.4);
    const topMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: surfKind === 'marble' ? 0.22 : surfKind === 'travertine' ? 0.42 : 0.56,
      metalness: surfKind === 'marble' ? 0.04 : 0.02,
    });
    const cabMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cabHex || '#f2f0ec'),
      roughness: 0.44,
      metalness: 0.04,
    });
    const seamMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(cabHex || '#f2f0ec').multiplyScalar(0.68),
      roughness: 0.68,
    });
    const steelMat = new THREE.MeshStandardMaterial({
      color: 0xd4d8de,
      roughness: 0.22,
      metalness: 0.86,
    });
    const glassCookMat = new THREE.MeshStandardMaterial({
      color: 0x16171a,
      roughness: 0.12,
      metalness: 0.45,
    });
    const sinkMat = new THREE.MeshStandardMaterial({
      color: 0x3a3d42,
      roughness: 0.3,
      metalness: 0.6,
    });
    disposables.push(() => {
      topMat.dispose();
      cabMat.dispose();
      seamMat.dispose();
      steelMat.dispose();
      glassCookMat.dispose();
      sinkMat.dispose();
    });

    const plinthH = 0.1;
    const topT = 0.042;
    const cabH = Math.max(0.45, H - plinthH - topT);
    // Recessed dark toe-kick plinth
    addBox(W - 0.04, plinthH, D - 0.08, 0, plinthH * 0.5, -0.02, seamMat, false);
    // Main lower cabinet carcass
    addBox(W - 0.015, cabH, D - 0.03, 0, plinthH + cabH * 0.5, -0.01, cabMat);
    // Handleless Gola-profile flush doors
    const doors = Math.max(2, Math.min(6, Math.round(W / 0.56)));
    const dw = (W - 0.02) / doors;
    for (let i = 0; i < doors; i++) {
      const dx = -W * 0.5 + 0.01 + dw * (i + 0.5);
      addBox(dw - 0.008, cabH - 0.016, 0.022, dx, plinthH + cabH * 0.5, D * 0.5 - 0.012, cabMat);
      if (i > 0) addBox(0.006, cabH - 0.016, 0.014, dx - dw * 0.5, plinthH + cabH * 0.5, D * 0.5 - 0.014, seamMat, false);
    }
    // Recessed horizontal Gola finger-pull channel right beneath countertop
    addBox(W - 0.02, 0.022, 0.02, 0, H - topT - 0.011, D * 0.5 - 0.014, seamMat, false);
    // Crisp countertop slab
    addBox(W + 0.016, topT, D + 0.024, 0, H - topT * 0.5, 0.008, topMat);
    // Architectural rear backsplash panel (only for stone/marble counters; skip on warm butcher-block wood under windows!)
    if (!isWarmWoodTop) {
      addBox(W + 0.01, 0.46, 0.018, 0, H + 0.23, -D * 0.5 + 0.009, topMat, false);
    }
    // Integrated undermount sink + arched chrome gooseneck mixer faucet
    if (W >= 1.0) {
      const sinkX = W * 0.22;
      addBox(0.54, 0.01, 0.4, sinkX, H + 0.005, 0.02, sinkMat, false);
      const neckGeo = new THREE.CylinderGeometry(0.013, 0.016, 0.24, 14);
      const archGeo = new THREE.TorusGeometry(0.075, 0.011, 10, 18, Math.PI);
      disposables.push(() => {
        neckGeo.dispose();
        archGeo.dispose();
      });
      const neck = new THREE.Mesh(neckGeo, steelMat);
      neck.position.set(sinkX, H + 0.12, -D * 0.34);
      grp.add(neck);
      const arch = new THREE.Mesh(archGeo, steelMat);
      arch.position.set(sinkX, H + 0.24, -D * 0.34 + 0.075);
      arch.rotation.y = Math.PI / 2;
      grp.add(arch);
    }
    // Sleek flush black glass induction cooktop on opposite side when counter is wide enough
    if (W >= 1.65) {
      const cookX = -W * 0.24;
      addBox(0.58, 0.008, 0.48, cookX, H + 0.004, 0.01, glassCookMat, false);
    }
  } else if (obj.parametricKind === 'kitchen_upper_cabinet') {
    // Architectural handleless kitchen upper wall cabinets (supports 2-tier full-to-ceiling split + warm under-cabinet LED!)
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#8d8882'), roughness: 0.42, metalness: 0.05 });
    const seamMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#8d8882').multiplyScalar(0.58), roughness: 0.72 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffebc2 });
    disposables.push(() => {
      bodyMat.dispose();
      seamMat.dispose();
      ledMat.dispose();
    });
    addBox(W, H, D - 0.02, 0, H * 0.5, -0.01, bodyMat);
    const doors = Math.max(2, Math.min(7, Math.round(W / 0.52)));
    const dw = (W - 0.016) / doors;
    const isTwoTier = H >= 0.92;
    for (let i = 0; i < doors; i++) {
      const dx = -W * 0.5 + 0.008 + dw * (i + 0.5);
      if (isTwoTier) {
        const lowerH = H * 0.58;
        const upperH = H - lowerH - 0.008;
        addBox(dw - 0.007, lowerH, 0.022, dx, lowerH * 0.5 + 0.004, D * 0.5 - 0.01, bodyMat);
        addBox(dw - 0.007, upperH, 0.022, dx, lowerH + 0.008 + upperH * 0.5, D * 0.5 - 0.01, bodyMat);
      } else {
        addBox(dw - 0.007, H - 0.012, 0.022, dx, H * 0.5, D * 0.5 - 0.01, bodyMat);
      }
      if (i > 0) addBox(0.006, H - 0.01, 0.012, dx - dw * 0.5, H * 0.5, D * 0.5 - 0.013, seamMat, false);
    }
    if (isTwoTier) {
      addBox(W - 0.01, 0.008, 0.014, 0, H * 0.58 + 0.004, D * 0.5 - 0.012, seamMat, false);
    }
    // Warm architectural under-cabinet task LED strip
    addBox(W - 0.04, 0.01, 0.026, 0, 0.005, -D * 0.16, ledMat, false);
  } else if (obj.parametricKind === 'kitchen_island') {
    // Sleek waterfall-side kitchen breakfast bar / peninsula / island with knee-space overhang for bar stools!
    const topMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#99948e'), roughness: 0.36, metalness: 0.06 });
    const sideMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex && accentHex !== '#262524' ? accentHex : primaryHex || '#87827c'),
      roughness: 0.44,
      metalness: 0.05,
    });
    const seamMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#87827c').multiplyScalar(0.62), roughness: 0.7 });
    disposables.push(() => {
      topMat.dispose();
      sideMat.dispose();
      seamMat.dispose();
    });
    const slabT = 0.068;
    const legH = Math.max(0.5, H - slabT);
    // Thick architectural countertop bridge slab
    addBox(W, slabT, D, 0, H - slabT * 0.5, 0, topMat);
    // Solid waterfall gable panel on the open right side (flush full depth!)
    const gableT = 0.065;
    addBox(gableT, legH, D, W * 0.5 - gableT * 0.5, legH * 0.5, 0, sideMat);
    // Rear modesty/storage support panel recessed back 30cm so bar stools tuck comfortably under front overhang!
    const rearD = Math.max(0.18, D - 0.34);
    addBox(W - gableT - 0.02, legH, rearD, -gableT * 0.5, legH * 0.5, -D * 0.5 + rearD * 0.5, sideMat);
    // Recessed dark toe-kick shadow strip at floor
    addBox(W - 0.08, 0.07, rearD - 0.02, -gableT * 0.5, 0.035, -D * 0.5 + rearD * 0.5 + 0.01, seamMat, false);
  } else if (obj.parametricKind === 'bar_stool') {
    // Modern sculptural chrome pedestal bar stool with footrest ring & contoured low-back shell (like contemporary kitchens!)
    const isWooden4Leg = /ahşap|ahsap|wood|meşe|mese|ceviz/i.test(obj.name);
    const seatMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#f2f0eb'), roughness: 0.38, metalness: 0.04 });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(isWooden4Leg ? accentHex || '#8b684c' : '#d8dce2'),
      roughness: isWooden4Leg ? 0.55 : 0.16,
      metalness: isWooden4Leg ? 0.06 : 0.92,
    });
    disposables.push(() => {
      seatMat.dispose();
      chromeMat.dispose();
    });
    const seatY = Math.min(0.74, Math.max(0.58, H * 0.84));
    const seatR = Math.min(0.21, Math.max(0.15, Math.min(W, D) * 0.45));
    const seatGeo = new THREE.CylinderGeometry(seatR, seatR * 0.88, 0.055, 28);
    const backH = Math.max(0.08, Math.min(0.18, H - seatY));
    const backGeo = new THREE.CylinderGeometry(seatR * 1.02, seatR * 0.98, backH, 26, 1, true, Math.PI * 0.62, Math.PI * 0.76);
    const backMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#f2f0eb'), roughness: 0.38, side: THREE.DoubleSide });
    disposables.push(() => {
      seatGeo.dispose();
      backGeo.dispose();
      backMat.dispose();
    });

    const seat = new THREE.Mesh(seatGeo, seatMat);
    seat.position.set(0, seatY, 0);
    seat.castShadow = true;
    seat.receiveShadow = true;
    grp.add(seat);

    const back = new THREE.Mesh(backGeo, backMat);
    back.position.set(0, seatY + backH * 0.48, 0);
    back.castShadow = true;
    grp.add(back);

    if (isWooden4Leg) {
      const legGeo = new THREE.CylinderGeometry(0.015, 0.012, seatY, 10);
      disposables.push(() => legGeo.dispose());
      const off = seatR * 0.72;
      for (const sx of [-off, off]) {
        for (const sz of [-off, off]) {
          const leg = new THREE.Mesh(legGeo, chromeMat);
          leg.position.set(sx, seatY * 0.5, sz);
          leg.castShadow = true;
          grp.add(leg);
        }
      }
      addBox(off * 2, 0.018, 0.018, 0, seatY * 0.32, off, chromeMat, false);
    } else {
      const baseGeo = new THREE.CylinderGeometry(seatR * 0.92, seatR * 1.02, 0.022, 32);
      const colGeo = new THREE.CylinderGeometry(0.022, 0.024, seatY - 0.02, 20);
      const footRingGeo = new THREE.TorusGeometry(seatR * 0.68, 0.009, 10, 28);
      footRingGeo.rotateX(Math.PI / 2);
      disposables.push(() => {
        baseGeo.dispose();
        colGeo.dispose();
        footRingGeo.dispose();
      });
      const base = new THREE.Mesh(baseGeo, chromeMat);
      base.position.y = 0.011;
      base.castShadow = true;
      base.receiveShadow = true;
      grp.add(base);
      const col = new THREE.Mesh(colGeo, chromeMat);
      col.position.y = seatY * 0.5;
      col.castShadow = true;
      grp.add(col);
      const foot = new THREE.Mesh(footRingGeo, chromeMat);
      foot.position.y = seatY * 0.36;
      grp.add(foot);
      addBox(seatR * 1.32, 0.014, 0.014, 0, seatY * 0.36, 0, chromeMat, false);
    }
  } else if (obj.parametricKind === 'kitchen_appliance') {
    // Sleek countertop small kitchen appliance (Espresso/Coffee Maker, Kettle, Toaster — NEVER flower blossoms!)
    const isKettle = /kettle|su\s*[ıi]s[ıi]t|çaydanl|caydanl/i.test(obj.name);
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#eceae5'), roughness: 0.28, metalness: 0.12 });
    const darkMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#1e1f22'), roughness: 0.32, metalness: 0.45 });
    const steelMat = new THREE.MeshStandardMaterial({ color: 0xd0d5dc, roughness: 0.2, metalness: 0.88 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xdce8f0, transparent: true, opacity: 0.45, roughness: 0.08, metalness: 0.12 });
    disposables.push(() => {
      bodyMat.dispose();
      darkMat.dispose();
      steelMat.dispose();
      glassMat.dispose();
    });
    if (isKettle) {
      const r = Math.min(0.095, Math.max(0.06, Math.min(W, D) * 0.36));
      const kh = Math.min(0.26, Math.max(0.18, H));
      const baseGeo = new THREE.CylinderGeometry(r * 1.02, r * 1.06, 0.025, 24);
      const cylGeo = new THREE.CylinderGeometry(r * 0.84, r * 0.96, kh - 0.055, 24);
      const lidGeo = new THREE.CylinderGeometry(r * 0.84, r * 0.84, 0.028, 24);
      disposables.push(() => {
        baseGeo.dispose();
        cylGeo.dispose();
        lidGeo.dispose();
      });
      const base = new THREE.Mesh(baseGeo, darkMat);
      base.position.y = 0.0125;
      grp.add(base);
      const cyl = new THREE.Mesh(cylGeo, glassMat);
      cyl.position.y = 0.025 + (kh - 0.055) * 0.5;
      cyl.castShadow = true;
      grp.add(cyl);
      const lid = new THREE.Mesh(lidGeo, darkMat);
      lid.position.y = kh - 0.015;
      grp.add(lid);
      // Curved D-handle on side
      addBox(0.018, kh * 0.58, 0.02, r + 0.025, kh * 0.52, 0, darkMat);
      addBox(0.036, 0.018, 0.02, r + 0.01, kh * 0.8, 0, darkMat, false);
      addBox(0.036, 0.018, 0.02, r + 0.01, kh * 0.24, 0, darkMat, false);
    } else {
      // Modern espresso / coffee maker housing + recessed brew bay + chrome drip grid + mug
      const mw = Math.min(0.28, Math.max(0.16, W));
      const md = Math.min(0.3, Math.max(0.18, D));
      const mh = Math.min(0.36, Math.max(0.24, H));
      // Base + chrome drip tray
      addBox(mw, 0.035, md, 0, 0.0175, 0, darkMat);
      addBox(mw * 0.72, 0.008, md * 0.42, 0, 0.038, md * 0.24, steelMat, false);
      // Rear vertical body
      addBox(mw, mh - 0.035, md * 0.54, 0, 0.035 + (mh - 0.035) * 0.5, -md * 0.23, bodyMat);
      // Upper overhanging brew head
      addBox(mw * 0.94, mh * 0.28, md * 0.95, 0, mh - mh * 0.14, 0.004, bodyMat);
      addBox(mw * 0.5, 0.028, 0.04, 0, mh - mh * 0.3, md * 0.24, steelMat, false);
    }
  } else if (obj.parametricKind === 'fridge') {
    const isBuiltInTower =
      /ankastre|g[öo]mme|dolap|built.?in|integrated|kiler|boy/i.test(obj.name) ||
      !/inox|çelik|celik|metal|steel|silver|gümüş/i.test(obj.name);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex || '#8d8882'),
      roughness: isBuiltInTower ? 0.42 : 0.24,
      metalness: isBuiltInTower ? 0.05 : 0.68,
    });
    const seamMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex || '#8d8882').multiplyScalar(isBuiltInTower ? 0.45 : 0.72),
      roughness: isBuiltInTower ? 0.78 : 0.32,
      metalness: isBuiltInTower ? 0.05 : 0.75,
    });
    disposables.push(() => {
      bodyMat.dispose();
      seamMat.dispose();
    });
    if (isBuiltInTower) {
      // Sleek European integrated handleless built-in refrigerator tower (3-tier horizontal doors + recessed plinth!)
      const plinthH = 0.09;
      const bodyH = H - plinthH;
      addBox(W - 0.03, plinthH, D - 0.06, 0, plinthH * 0.5, -0.02, seamMat, false);
      addBox(W, bodyH, D - 0.025, 0, plinthH + bodyH * 0.5, -0.012, bodyMat);
      const h1 = bodyH * 0.58;
      const h2 = bodyH * 0.18;
      const h3 = bodyH - h1 - h2 - 0.016;
      addBox(W - 0.008, h1, 0.024, 0, plinthH + h1 * 0.5, D * 0.5 - 0.012, bodyMat);
      addBox(W - 0.008, h2, 0.024, 0, plinthH + h1 + 0.008 + h2 * 0.5, D * 0.5 - 0.012, bodyMat);
      addBox(W - 0.008, h3, 0.024, 0, plinthH + h1 + h2 + 0.016 + h3 * 0.5, D * 0.5 - 0.012, bodyMat);
      addBox(W - 0.01, 0.009, 0.016, 0, plinthH + h1 + 0.004, D * 0.5 - 0.014, seamMat, false);
      addBox(W - 0.01, 0.009, 0.016, 0, plinthH + h1 + h2 + 0.012, D * 0.5 - 0.014, seamMat, false);
    } else {
      addBox(W, H, D - 0.04, 0, H * 0.5, -0.02, bodyMat);
      addBox(W - 0.015, H * 0.63, 0.04, 0, H * 0.675, D * 0.5 - 0.02, bodyMat);
      addBox(W - 0.015, H * 0.33, 0.04, 0, H * 0.175, D * 0.5 - 0.02, bodyMat);
      addBox(W - 0.02, 0.014, 0.02, 0, H * 0.35, D * 0.5 - 0.015, seamMat, false);
      addBox(0.02, H * 0.34, 0.032, -W * 0.4, H * 0.58, D * 0.5 + 0.012, seamMat, false);
      addBox(0.02, H * 0.2, 0.032, -W * 0.4, H * 0.2, D * 0.5 + 0.012, seamMat, false);
    }
  } else if (obj.parametricKind === 'toilet_wc') {
    // VitrA Wall-Hung Toilet + Concealed Cistern Panel
    const ceramicMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.16, metalness: 0.04 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.22, metalness: 0.85 });
    const wallBoxMat = new THREE.MeshStandardMaterial({ color: 0xeae7e0, roughness: 0.75 });
    disposables.push(() => {
      ceramicMat.dispose();
      chromeMat.dispose();
      wallBoxMat.dispose();
    });
    // Concealed flush cistern box against wall
    addBox(W + 0.16, Math.max(1.05, H), 0.16, 0, Math.max(1.05, H) * 0.5, -D * 0.5 + 0.08, wallBoxMat);
    // Chrome dual-flush actuator plate
    addBox(0.22, 0.14, 0.012, 0, 0.92, -D * 0.5 + 0.165, chromeMat, false);
    // Wall-hung ceramic bowl + seat lid
    const bowlGeo = new THREE.CylinderGeometry(W * 0.44, W * 0.32, 0.32, 24);
    disposables.push(() => bowlGeo.dispose());
    const bowl = new THREE.Mesh(bowlGeo, ceramicMat);
    bowl.position.set(0, 0.28, 0.04);
    bowl.scale.set(1, 1, 1.32);
    bowl.castShadow = true;
    bowl.receiveShadow = true;
    grp.add(bowl);
    addBox(W * 0.86, 0.036, D * 0.72, 0, 0.45, 0.05, ceramicMat);
  } else if (obj.parametricKind === 'bathroom_vanity') {
    const cabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.48 });
    const basinMat = new THREE.MeshStandardMaterial({ color: 0xf7f6f2, roughness: 0.16, metalness: 0.05 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.24, metalness: 0.85 });
    const mirrorMat = new THREE.MeshStandardMaterial({ color: 0xe3ecf4, roughness: 0.1, metalness: 0.65 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xfff0d4 });
    disposables.push(() => {
      cabMat.dispose();
      basinMat.dispose();
      chromeMat.dispose();
      mirrorMat.dispose();
      ledMat.dispose();
    });
    // Floating vanity cabinet
    addBox(W, 0.52, D - 0.02, 0, 0.54, 0, cabMat);
    addBox(W * 0.44, 0.016, 0.022, 0, 0.72, D * 0.5 + 0.004, chromeMat, false);
    // White ceramic countertop basin + recessed sink + faucet
    addBox(W + 0.02, 0.05, D + 0.02, 0, 0.825, 0.01, basinMat);
    addBox(Math.min(0.5, W * 0.56), 0.02, D * 0.6, 0, 0.855, 0.02, chromeMat, false);
    addBox(0.024, 0.18, 0.024, 0, 0.94, -D * 0.34, chromeMat, false);
    addBox(0.02, 0.02, 0.12, 0, 1.02, -D * 0.28, chromeMat, false);
    // Backlit bathroom mirror above basin
    addBox(W * 0.92, 0.78, 0.024, 0, 1.56, -D * 0.5 + 0.02, ledMat, false);
    addBox(W * 0.88, 0.74, 0.016, 0, 1.56, -D * 0.5 + 0.036, mirrorMat, false);
  } else if (obj.parametricKind === 'shower_cabin') {
    const trayMat = new THREE.MeshStandardMaterial({ color: 0xf4f2ec, roughness: 0.28 });
    const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.32, metalness: 0.72 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xdcf0ff,
      transparent: true,
      opacity: 0.26,
      roughness: 0.08,
      metalness: 0.18,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const chromeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.22, metalness: 0.86 });
    disposables.push(() => {
      trayMat.dispose();
      frameMat.dispose();
      glassMat.dispose();
      chromeMat.dispose();
    });
    // Low-profile architectural shower tray
    addBox(W, 0.06, D, 0, 0.03, 0, trayMat);
    // Matte-black/chrome corner profiles + 2 glass enclosure walls (front & right)
    const gh = Math.max(1.85, H - 0.06);
    addBox(W, gh, 0.012, 0, 0.06 + gh * 0.5, D * 0.5 - 0.01, glassMat, false);
    addBox(0.012, gh, D, W * 0.5 - 0.01, 0.06 + gh * 0.5, 0, glassMat, false);
    addBox(W, 0.028, 0.028, 0, 0.06 + gh, D * 0.5 - 0.01, frameMat);
    addBox(0.028, 0.028, D, W * 0.5 - 0.01, 0.06 + gh, 0, frameMat);
    addBox(0.028, gh, 0.028, W * 0.5 - 0.01, 0.06 + gh * 0.5, D * 0.5 - 0.01, frameMat);
    addBox(0.028, gh, 0.028, -W * 0.5 + 0.01, 0.06 + gh * 0.5, D * 0.5 - 0.01, frameMat);
    addBox(0.028, gh, 0.028, W * 0.5 - 0.01, 0.06 + gh * 0.5, -D * 0.5 + 0.01, frameMat);
    // Rain shower riser column & overhead head
    addBox(0.024, 1.35, 0.024, 0, 1.35, -D * 0.5 + 0.05, chromeMat, false);
    addBox(0.24, 0.022, 0.24, 0, 2.02, -D * 0.5 + 0.26, chromeMat, false);
  } else if (obj.parametricKind === 'washer') {
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.28, metalness: 0.18 });
    const drumMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.2, metalness: 0.72 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1e2228, roughness: 0.12, metalness: 0.55 });
    disposables.push(() => {
      bodyMat.dispose();
      drumMat.dispose();
      glassMat.dispose();
    });
    addBox(W, H, D, 0, H * 0.5, 0, bodyMat);
    addBox(W - 0.04, 0.12, 0.02, 0, H - 0.09, D * 0.5 + 0.005, drumMat, false);
    const doorGeo = new THREE.CylinderGeometry(W * 0.34, W * 0.34, 0.035, 28);
    doorGeo.rotateX(Math.PI / 2);
    const innerGeo = new THREE.CylinderGeometry(W * 0.24, W * 0.24, 0.04, 24);
    innerGeo.rotateX(Math.PI / 2);
    disposables.push(() => {
      doorGeo.dispose();
      innerGeo.dispose();
    });
    const dRing = new THREE.Mesh(doorGeo, drumMat);
    dRing.position.set(0, H * 0.45, D * 0.5 + 0.012);
    grp.add(dRing);
    const dGlass = new THREE.Mesh(innerGeo, glassMat);
    dGlass.position.set(0, H * 0.45, D * 0.5 + 0.015);
    grp.add(dGlass);
  } else if (obj.parametricKind === 'console_table') {
    const woodMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.54 });
    const legMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex), roughness: 0.36, metalness: 0.65 });
    disposables.push(() => {
      woodMat.dispose();
      legMat.dispose();
    });
    const cabH = H * 0.66;
    const legH = H - cabH;
    addBox(W, cabH, D, 0, legH + cabH * 0.5, 0, woodMat);
    const ix = W * 0.5 - 0.08;
    const iz = D * 0.5 - 0.06;
    for (const sx of [-ix, ix]) {
      for (const sz of [-iz, iz]) {
        addBox(0.032, legH, 0.032, sx, legH * 0.5, sz, legMat);
      }
    }
  } else if (obj.parametricKind === 'floor_lamp') {
    const poleMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex), roughness: 0.32, metalness: 0.72 });
    const shadeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex),
      emissive: new THREE.Color(0xffdfa8),
      emissiveIntensity: 0.45,
      roughness: 0.8,
    });
    const baseGeo = new THREE.CylinderGeometry(Math.min(W, D) * 0.45, Math.min(W, D) * 0.48, 0.035, 24);
    const poleGeo = new THREE.CylinderGeometry(0.014, 0.014, H - 0.25, 12);
    const shadeGeo = new THREE.CylinderGeometry(Math.min(W, D) * 0.34, Math.min(W, D) * 0.48, 0.34, 24, 1, true);
    disposables.push(() => {
      poleMat.dispose();
      shadeMat.dispose();
      baseGeo.dispose();
      poleGeo.dispose();
      shadeGeo.dispose();
    });
    const base = new THREE.Mesh(baseGeo, poleMat);
    base.position.y = 0.018;
    base.castShadow = true;
    grp.add(base);
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = (H - 0.25) * 0.5;
    grp.add(pole);
    const shade = new THREE.Mesh(shadeGeo, shadeMat);
    shade.position.y = H - 0.17;
    grp.add(shade);
  } else if (obj.parametricKind === 'rug_custom') {
    const isRoundRug = /yuvarlak|round|daire/i.test(obj.name);
    // Always use clean woven architectural rug texture tinted to the rug's true colors (no warped camera crop legs + live recolorable!)
    const rugTex = createWovenRugTexture(primaryHex, accentHex);
    const rugMat = new THREE.MeshStandardMaterial({ map: rugTex, roughness: 0.94, metalness: 0.01 });
    disposables.push(() => {
      rugMat.dispose();
    });
    const rugH = Math.max(0.012, Math.min(0.025, H));
    if (isRoundRug) {
      const r = Math.max(W, D) * 0.5;
      const geo = new THREE.CylinderGeometry(r, r, rugH, 48);
      disposables.push(() => geo.dispose());
      const m = new THREE.Mesh(geo, rugMat);
      m.position.set(0, rugH * 0.5, 0);
      m.scale.set(W / (r * 2), 1, D / (r * 2));
      m.receiveShadow = true;
      grp.add(m);
    } else {
      addBox(W, rugH, D, 0, rugH * 0.5, 0, rugMat, false);
    }
  } else if (obj.parametricKind === 'chandelier') {
    const primaryLum = (() => {
      const c = new THREE.Color(primaryHex || '#c9a66b');
      return 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
    })();
    const isPaperLantern =
      /fener|ka[ğg][ıi]t|paper|lantern|kubbe|dome|kuma[şs]|has[ıi]r|rattan|akari|japon|abajur|linen|keten/i.test(
        obj.name
      ) ||
      (primaryLum > 0.72 && !/halka|ring|kristal|crystal|tel|wire|kafes|çoklu|coklu|cluster/i.test(obj.name));
    const isPendantCluster =
      !isPaperLantern && /tel|kablo|çoklu|coklu|wire|cluster|kafes/i.test(obj.name);
    const isSingleGlassGlobe =
      !isPaperLantern &&
      !isPendantCluster &&
      (/cam|glass|şeffaf|seffaf|bar.*sark|ada.*sark|tekli.*sark|globe|küre|kure|pirinç|pirinc|gold|alt[ıi]n.*sark/i.test(
        obj.name
      ) ||
        (W <= 0.48 && D <= 0.48 && !/halka|ring/i.test(obj.name)));
    const brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex || '#c7a462'),
      roughness: 0.24,
      metalness: 0.85,
    });
    const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(accentHex || '#fff2d2') });
    const wireMat = new THREE.MeshBasicMaterial({ color: 0x222224 });
    disposables.push(() => {
      brassMat.dispose();
      glowMat.dispose();
      wireMat.dispose();
    });

    const canGeo = new THREE.CylinderGeometry(isSingleGlassGlobe ? 0.055 : 0.09, isSingleGlassGlobe ? 0.055 : 0.09, 0.025, 20);
    disposables.push(() => canGeo.dispose());
    const can = new THREE.Mesh(
      canGeo,
      isPaperLantern ? new THREE.MeshStandardMaterial({ color: 0xf4f2ed, roughness: 0.75 }) : brassMat
    );
    can.position.set(0, H - 0.015, 0);
    grp.add(can);
    if (isPaperLantern) disposables.push(() => (can.material as THREE.Material).dispose());

    if (isSingleGlassGlobe) {
      // Sleek minimalist brushed-brass rod + translucent clear glass globe pendant (modern bar & island lights!)
      const globeR = Math.min(0.18, Math.max(0.11, Math.min(W, D) * 0.46));
      const globeY = Math.max(globeR + 0.02, 0.16);
      const rodTopY = H - 0.025;
      const rodBotY = globeY;
      const rodLen = Math.max(0.12, rodTopY - rodBotY);
      const cordLen = rodLen * 0.42;
      const brassStemLen = rodLen * 0.58;
      const cordGeo = new THREE.CylinderGeometry(0.004, 0.004, cordLen, 8);
      const stemGeo = new THREE.CylinderGeometry(0.0085, 0.0085, brassStemLen, 12);
      const puckGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.022, 18);
      const ledLensGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.008, 18);
      const glassGeo = new THREE.SphereGeometry(globeR, 28, 22);
      const glassMat = new THREE.MeshStandardMaterial({
        color: 0xf4f8fc,
        transparent: true,
        opacity: 0.3,
        roughness: 0.06,
        metalness: 0.15,
        depthWrite: false,
      });
      disposables.push(() => {
        cordGeo.dispose();
        stemGeo.dispose();
        puckGeo.dispose();
        ledLensGeo.dispose();
        glassGeo.dispose();
        glassMat.dispose();
      });
      const cord = new THREE.Mesh(cordGeo, brassMat);
      cord.position.y = rodTopY - cordLen * 0.5;
      grp.add(cord);
      const stem = new THREE.Mesh(stemGeo, brassMat);
      stem.position.y = rodBotY + brassStemLen * 0.5;
      grp.add(stem);
      const puck = new THREE.Mesh(puckGeo, brassMat);
      puck.position.y = globeY;
      grp.add(puck);
      const lens = new THREE.Mesh(ledLensGeo, glowMat);
      lens.position.y = globeY - 0.012;
      grp.add(lens);
      const globe = new THREE.Mesh(glassGeo, glassMat);
      globe.position.y = globeY;
      grp.add(globe);
    } else if (isPaperLantern) {
      // Sculptural Scandinavian / Japanese two-tier ribbed rice-paper lantern pendant!
      const shadeColor = primaryLum > 0.5 ? new THREE.Color(primaryHex) : new THREE.Color('#f4f1ea');
      const paperMat = new THREE.MeshStandardMaterial({
        color: shadeColor,
        emissive: new THREE.Color(0xfff1d6),
        emissiveIntensity: 0.24,
        roughness: 0.92,
        metalness: 0.0,
        side: THREE.DoubleSide,
      });
      const ribMat = new THREE.MeshStandardMaterial({
        color: shadeColor.clone().multiplyScalar(0.86),
        roughness: 0.9,
      });
      const collarMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(accentHex && accentHex !== '#fff2d2' ? accentHex : '#2a221d'),
        roughness: 0.45,
        metalness: 0.15,
      });
      const cordMat = new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.8 });
      const rMain = Math.min(0.42, Math.max(0.18, Math.min(W, D) * 0.48));
      const upperH = rMain * 0.88;
      const lowerR = rMain * 0.68;
      const lowerH = rMain * 0.46;
      const upperCenterY = Math.max(lowerH + upperH * 0.48, H * 0.56);
      const collarY = upperCenterY - upperH * 0.42;
      const lowerCenterY = collarY - lowerH * 0.32;
      const cordTopY = H - 0.03;
      const cordBotY = upperCenterY + upperH * 0.4;
      const cordLen = Math.max(0.08, cordTopY - cordBotY);

      const cordGeo = new THREE.CylinderGeometry(0.006, 0.006, cordLen, 8);
      const upperGeo = new THREE.SphereGeometry(rMain, 32, 20);
      const collarGeo = new THREE.CylinderGeometry(rMain * 0.46, rMain * 0.46, 0.045, 28);
      const lowerGeo = new THREE.SphereGeometry(lowerR, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.62);
      const innerBulbGeo = new THREE.SphereGeometry(rMain * 0.22, 16, 12);
      disposables.push(() => {
        paperMat.dispose();
        ribMat.dispose();
        collarMat.dispose();
        cordMat.dispose();
        cordGeo.dispose();
        upperGeo.dispose();
        collarGeo.dispose();
        lowerGeo.dispose();
        innerBulbGeo.dispose();
      });

      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.y = (cordTopY + cordBotY) * 0.5;
      grp.add(cord);

      const upper = new THREE.Mesh(upperGeo, paperMat);
      upper.scale.set(1, upperH / (rMain * 2), 1);
      upper.position.y = upperCenterY;
      upper.castShadow = true;
      grp.add(upper);

      // Subtle horizontal bamboo paper-lantern rib rings
      for (const latFrac of [-0.55, -0.2, 0.15, 0.5]) {
        const rr = rMain * Math.sqrt(Math.max(0.08, 1 - latFrac * latFrac)) + 0.002;
        const ribG = new THREE.TorusGeometry(rr, 0.0022, 6, 32);
        ribG.rotateX(Math.PI / 2);
        disposables.push(() => ribG.dispose());
        const rib = new THREE.Mesh(ribG, ribMat);
        rib.position.y = upperCenterY + latFrac * (upperH * 0.5);
        grp.add(rib);
      }

      const collar = new THREE.Mesh(collarGeo, collarMat);
      collar.position.y = collarY;
      grp.add(collar);

      const lower = new THREE.Mesh(lowerGeo, paperMat);
      lower.scale.set(1, lowerH / lowerR, 1);
      lower.position.y = lowerCenterY;
      lower.castShadow = true;
      grp.add(lower);

      const bulb = new THREE.Mesh(innerBulbGeo, glowMat);
      bulb.position.y = lowerCenterY + lowerH * 0.28;
      grp.add(bulb);
    } else if (isPendantCluster) {
      // Sculptural multi-drop architectural wire/globe pendant cluster!
      const drops: Array<[number, number, number, number]> = [
        [0, 0, 0.14, 0.13],
        [-W * 0.28, -D * 0.14, 0.34, 0.1],
        [W * 0.26, D * 0.16, 0.24, 0.11],
        [-W * 0.16, D * 0.26, 0.44, 0.09],
        [W * 0.18, -D * 0.24, 0.38, 0.095],
      ];
      const cageMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(primaryHex || '#1e1e20'),
        roughness: 0.32,
        metalness: 0.78,
        wireframe: true,
      });
      disposables.push(() => cageMat.dispose());
      drops.forEach(([dx, dz, yBottom, r]) => {
        const dropY = Math.min(H - 0.18, Math.max(0.08, yBottom));
        const cordPts = [new THREE.Vector3(dx * 0.3, H - 0.02, dz * 0.3), new THREE.Vector3(dx, dropY + r, dz)];
        const cordGeo = new THREE.BufferGeometry().setFromPoints(cordPts);
        const cageGeo = new THREE.IcosahedronGeometry(r, 1);
        const bulbGeo = new THREE.SphereGeometry(r * 0.42, 14, 12);
        disposables.push(() => {
          cordGeo.dispose();
          cageGeo.dispose();
          bulbGeo.dispose();
        });
        const cord = new THREE.Line(cordGeo, wireMat);
        cord.raycast = () => {};
        grp.add(cord);
        const cage = new THREE.Mesh(cageGeo, cageMat);
        cage.position.set(dx, dropY + r * 0.6, dz);
        grp.add(cage);
        const bulb = new THREE.Mesh(bulbGeo, glowMat);
        bulb.position.set(dx, dropY + r * 0.6, dz);
        grp.add(bulb);
      });
    } else {
      const outerR = Math.min(W, D) * 0.48;
      const innerR = outerR * 0.62;
      const ring1Geo = new THREE.TorusGeometry(outerR, 0.016, 10, 36);
      ring1Geo.rotateX(Math.PI / 2);
      const ring2Geo = new THREE.TorusGeometry(innerR, 0.013, 10, 32);
      ring2Geo.rotateX(Math.PI / 2);
      const glow1Geo = new THREE.TorusGeometry(outerR - 0.008, 0.008, 8, 36);
      glow1Geo.rotateX(Math.PI / 2);
      const glow2Geo = new THREE.TorusGeometry(innerR - 0.007, 0.007, 8, 32);
      glow2Geo.rotateX(Math.PI / 2);

      disposables.push(() => {
        ring1Geo.dispose();
        ring2Geo.dispose();
        glow1Geo.dispose();
        glow2Geo.dispose();
      });

      const ring1 = new THREE.Mesh(ring1Geo, brassMat);
      ring1.position.y = 0.06;
      grp.add(ring1);
      const glow1 = new THREE.Mesh(glow1Geo, glowMat);
      glow1.position.y = 0.052;
      grp.add(glow1);

      const ring2 = new THREE.Mesh(ring2Geo, brassMat);
      ring2.position.y = 0.17;
      grp.add(ring2);
      const glow2 = new THREE.Mesh(glow2Geo, glowMat);
      glow2.position.y = 0.163;
      grp.add(glow2);

      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const pts = [
          new THREE.Vector3(Math.cos(a) * 0.06, H - 0.02, Math.sin(a) * 0.06),
          new THREE.Vector3(Math.cos(a) * outerR, 0.06, Math.sin(a) * outerR),
        ];
        const wGeo = new THREE.BufferGeometry().setFromPoints(pts);
        disposables.push(() => wGeo.dispose());
        const wire = new THREE.Line(wGeo, wireMat);
        wire.raycast = () => {};
        grp.add(wire);
      }
    }
  } else if (obj.parametricKind === 'wall_clock') {
    // Realistic Architectural Round Wall Clock (bezel + dial + 12 hour markers + hour/minute/second hands!)
    const r = Math.min(0.45, Math.max(0.14, Math.min(W, H) * 0.48));
    const depth = Math.min(0.065, Math.max(0.032, D));
    const rimMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#1e1f22'), roughness: 0.32, metalness: 0.55 });
    const dialMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex && accentHex !== '#1e1f22' ? accentHex : '#f7f5f0'),
      roughness: 0.72,
    });
    const handMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#1b1c1e'), roughness: 0.28, metalness: 0.6 });
    const brassCapMat = new THREE.MeshStandardMaterial({ color: 0xc6a35e, roughness: 0.24, metalness: 0.85 });
    const rimGeo = new THREE.CylinderGeometry(r, r, depth, 40);
    rimGeo.rotateX(Math.PI / 2);
    const dialGeo = new THREE.CylinderGeometry(r * 0.89, r * 0.89, depth * 0.42, 36);
    dialGeo.rotateX(Math.PI / 2);
    const bezelGeo = new THREE.TorusGeometry(r * 0.94, r * 0.06, 12, 40);
    const capGeo = new THREE.CylinderGeometry(r * 0.055, r * 0.055, 0.018, 16);
    capGeo.rotateX(Math.PI / 2);
    disposables.push(() => {
      rimMat.dispose();
      dialMat.dispose();
      handMat.dispose();
      brassCapMat.dispose();
      rimGeo.dispose();
      dialGeo.dispose();
      bezelGeo.dispose();
      capGeo.dispose();
    });
    const cy = H * 0.5;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.set(0, cy, 0);
    rim.castShadow = true;
    grp.add(rim);
    const dial = new THREE.Mesh(dialGeo, dialMat);
    dial.position.set(0, cy, depth * 0.34);
    grp.add(dial);
    const bezel = new THREE.Mesh(bezelGeo, rimMat);
    bezel.position.set(0, cy, depth * 0.48);
    grp.add(bezel);
    const faceZ = depth * 0.57;
    // 12 hour index ticks around clock face
    for (let h = 0; h < 12; h++) {
      const ang = (h / 12) * Math.PI * 2;
      const isQuarter = h % 3 === 0;
      const tickLen = isQuarter ? r * 0.16 : r * 0.095;
      const tickW = isQuarter ? r * 0.042 : r * 0.022;
      const tickGeo = new THREE.BoxGeometry(tickW, tickLen, 0.004);
      disposables.push(() => tickGeo.dispose());
      const tick = new THREE.Mesh(tickGeo, handMat);
      const tr = r * 0.75;
      tick.position.set(Math.sin(ang) * tr, cy + Math.cos(ang) * tr, faceZ);
      tick.rotation.z = -ang;
      grp.add(tick);
    }
    // Hour hand (~10:10 aesthetic)
    const hrLen = r * 0.46;
    const hrGeo = new THREE.BoxGeometry(r * 0.048, hrLen, 0.006);
    hrGeo.translate(0, hrLen * 0.38, 0);
    const minLen = r * 0.68;
    const minGeo = new THREE.BoxGeometry(r * 0.034, minLen, 0.006);
    minGeo.translate(0, minLen * 0.42, 0);
    disposables.push(() => {
      hrGeo.dispose();
      minGeo.dispose();
    });
    const hrHand = new THREE.Mesh(hrGeo, handMat);
    hrHand.position.set(0, cy, faceZ + 0.005);
    hrHand.rotation.z = 0.92; // ~10 o'clock
    grp.add(hrHand);
    const minHand = new THREE.Mesh(minGeo, handMat);
    minHand.position.set(0, cy, faceZ + 0.01);
    minHand.rotation.z = -0.96; // ~2 o'clock
    grp.add(minHand);
    const cap = new THREE.Mesh(capGeo, brassCapMat);
    cap.position.set(0, cy, faceZ + 0.012);
    grp.add(cap);
  } else if (obj.parametricKind === 'wall_sconce') {
    // Architectural Wall Sconce Fixture (backplate + brass/black stem + warm frosted opal glass globe!)
    const metalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#c6a260'), roughness: 0.24, metalness: 0.85 });
    const glowMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex || '#fff5e0'),
      emissive: new THREE.Color(0xffdfa6),
      emissiveIntensity: 0.72,
      roughness: 0.35,
    });
    const plateR = Math.min(0.075, Math.max(0.042, W * 0.28));
    const globeR = Math.min(0.11, Math.max(0.055, W * 0.36));
    const plateGeo = new THREE.CylinderGeometry(plateR, plateR, 0.022, 24);
    plateGeo.rotateX(Math.PI / 2);
    const stemGeo = new THREE.CylinderGeometry(0.01, 0.01, Math.max(0.12, H * 0.62), 14);
    const globeGeo = new THREE.SphereGeometry(globeR, 24, 18);
    disposables.push(() => {
      metalMat.dispose();
      glowMat.dispose();
      plateGeo.dispose();
      stemGeo.dispose();
      globeGeo.dispose();
    });
    const plate = new THREE.Mesh(plateGeo, metalMat);
    plate.position.set(0, H * 0.42, -D * 0.5 + 0.012);
    grp.add(plate);
    addBox(0.018, 0.018, Math.max(0.06, D * 0.48), 0, H * 0.42, -D * 0.5 + D * 0.28, metalMat, false);
    const stem = new THREE.Mesh(stemGeo, metalMat);
    stem.position.set(0, H * 0.42, 0.01);
    grp.add(stem);
    const globe = new THREE.Mesh(globeGeo, glowMat);
    globe.position.set(0, H * 0.76, 0.02);
    grp.add(globe);
  } else if (obj.parametricKind === 'radiator') {
    // European Ribbed / Flat-Panel Wall Radiator with top convector grille & thermostatic valve
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#f3f3f1'), roughness: 0.28, metalness: 0.22 });
    const grooveMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#f3f3f1').multiplyScalar(0.82), roughness: 0.45 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd0d5dc, roughness: 0.2, metalness: 0.88 });
    disposables.push(() => {
      bodyMat.dispose();
      grooveMat.dispose();
      chromeMat.dispose();
    });
    const radD = Math.min(0.14, Math.max(0.07, D));
    addBox(W - 0.04, H - 0.02, radD * 0.7, 0, H * 0.5, -radD * 0.08, bodyMat);
    addBox(W - 0.03, 0.018, radD * 0.85, 0, H - 0.01, 0, grooveMat, false);
    const ribs = Math.max(8, Math.min(28, Math.round(W / 0.055)));
    const rw = (W - 0.05) / ribs;
    for (let i = 0; i < ribs; i++) {
      const rx = -(W - 0.05) * 0.5 + rw * (i + 0.5);
      addBox(rw * 0.72, H - 0.04, radD * 0.28, rx, H * 0.5, radD * 0.32, bodyMat, false);
    }
    // Thermostatic valve on right end
    addBox(0.055, 0.036, 0.036, W * 0.5 + 0.012, H - 0.08, 0, chromeMat, false);
  } else if (obj.parametricKind === 'l_sofa') {
    // Plush Architectural L-Shaped Corner / Sectional Sofa (main 3-seater + deep chaise longue return!)
    const fabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#cbc3b6'), roughness: 0.9, metalness: 0.02 });
    const legMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#2c2926'), roughness: 0.45, metalness: 0.35 });
    const pillowMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex || '#cbc3b6').lerp(new THREE.Color(accentHex || '#8d6e52'), 0.45),
      roughness: 0.92,
    });
    disposables.push(() => {
      fabMat.dispose();
      legMat.dispose();
      pillowMat.dispose();
    });
    const isLeftChaise = /sol|left/i.test(obj.name);
    const legH = 0.08;
    const baseH = 0.22;
    const seatH = 0.16;
    const backD = 0.24;
    const armW = 0.18;
    const mainD = Math.min(1.02, Math.max(0.84, D * 0.48));
    const chaiseW = Math.min(1.12, Math.max(0.82, W * 0.36));
    const chaiseX = isLeftChaise ? -W * 0.5 + chaiseW * 0.5 : W * 0.5 - chaiseW * 0.5;
    const mainZ = -D * 0.5 + mainD * 0.5;
    // Main sofa base + backrest along -Z
    addBox(W, baseH, mainD, 0, legH + baseH * 0.5, mainZ, fabMat);
    addBox(W, H - legH - baseH, backD, 0, legH + baseH + (H - legH - baseH) * 0.5, -D * 0.5 + backD * 0.5, fabMat);
    // Chaise longue forward return base + seat cushion
    const chaiseRemD = Math.max(0.5, D - mainD);
    addBox(chaiseW, baseH, chaiseRemD, chaiseX, legH + baseH * 0.5, -D * 0.5 + mainD + chaiseRemD * 0.5, fabMat);
    addBox(chaiseW - 0.04, seatH, D - backD - 0.04, chaiseX, legH + baseH + seatH * 0.5, backD * 0.5, fabMat);
    // Outer armrests
    const mainArmX = isLeftChaise ? W * 0.5 - armW * 0.5 : -W * 0.5 + armW * 0.5;
    const armH = Math.min(H * 0.72, 0.56);
    addBox(armW, armH - legH, mainD, mainArmX, legH + (armH - legH) * 0.5, mainZ, fabMat);
    const chaiseArmX = isLeftChaise ? -W * 0.5 + armW * 0.5 : W * 0.5 - armW * 0.5;
    addBox(armW, armH - legH, mainD * 0.95, chaiseArmX, legH + (armH - legH) * 0.5, mainZ, fabMat);
    // Segmented seat & back cushions along main section
    const mainSpanW = Math.max(0.6, W - chaiseW - armW);
    const mainSpanStart = isLeftChaise ? -W * 0.5 + chaiseW : -W * 0.5 + armW;
    const segs = Math.max(2, Math.min(4, Math.round(mainSpanW / 0.72)));
    const sw = mainSpanW / segs;
    for (let i = 0; i < segs; i++) {
      const cx = mainSpanStart + sw * (i + 0.5);
      addBox(sw - 0.03, seatH, mainD - backD - 0.02, cx, legH + baseH + seatH * 0.5, -D * 0.5 + backD + (mainD - backD) * 0.5, fabMat);
      addBox(sw - 0.04, H - legH - baseH - seatH + 0.06, 0.16, cx, legH + baseH + seatH + 0.18, -D * 0.5 + backD + 0.09, fabMat);
    }
    // Corner accent throw pillows
    addBox(0.36, 0.34, 0.12, chaiseX, legH + baseH + seatH + 0.16, -D * 0.5 + backD + 0.14, pillowMat, false);
    addBox(0.34, 0.32, 0.12, mainArmX + (isLeftChaise ? -0.24 : 0.24), legH + baseH + seatH + 0.15, mainZ, pillowMat, false);
    // Corner legs
    const legCoords: Array<[number, number]> = [
      [-W * 0.5 + 0.08, -D * 0.5 + 0.08],
      [W * 0.5 - 0.08, -D * 0.5 + 0.08],
      [mainArmX, -D * 0.5 + mainD - 0.08],
      [chaiseX - chaiseW * 0.42, D * 0.5 - 0.08],
      [chaiseX + chaiseW * 0.42, D * 0.5 - 0.08],
    ];
    for (const [lx, lz] of legCoords) addBox(0.045, legH, 0.045, lx, legH * 0.5, lz, legMat, false);
  } else if (obj.parametricKind === 'dresser') {
    // Bedroom Multi-Drawer Chest / Şifonyer (4-6 drawers + recessed pulls + slim legs)
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#d9d2c7'), roughness: 0.46, metalness: 0.04 });
    const seamMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#d9d2c7').multiplyScalar(0.66), roughness: 0.72 });
    const pullMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#2a2927'), roughness: 0.3, metalness: 0.72 });
    disposables.push(() => {
      bodyMat.dispose();
      seamMat.dispose();
      pullMat.dispose();
    });
    const legH = H >= 0.75 ? 0.12 : 0.08;
    const cabH = H - legH;
    addBox(W, cabH, D - 0.02, 0, legH + cabH * 0.5, -0.01, bodyMat);
    addBox(W + 0.016, 0.026, D + 0.016, 0, H - 0.013, 0, bodyMat);
    const rows = Math.max(3, Math.min(5, Math.round(cabH / 0.2)));
    const cols = W >= 1.15 ? 2 : 1;
    const rowH = (cabH - 0.04) / rows;
    const colW = (W - 0.03) / cols;
    for (let r = 0; r < rows; r++) {
      const ry = legH + 0.015 + rowH * (r + 0.5);
      for (let c = 0; c < cols; c++) {
        const cx = -(W - 0.03) * 0.5 + colW * (c + 0.5);
        addBox(colW - 0.01, rowH - 0.01, 0.022, cx, ry, D * 0.5 - 0.011, bodyMat);
        addBox(Math.min(0.18, colW * 0.32), 0.014, 0.02, cx, ry + rowH * 0.16, D * 0.5 + 0.008, pullMat, false);
      }
      if (r > 0) addBox(W - 0.02, 0.006, 0.014, 0, legH + 0.015 + rowH * r, D * 0.5 - 0.012, seamMat, false);
    }
    const lx = W * 0.5 - 0.06;
    const lz = D * 0.5 - 0.06;
    for (const sx of [-lx, lx]) for (const sz of [-lz, lz]) addBox(0.034, legH, 0.034, sx, legH * 0.5, sz, pullMat, false);
  } else if (obj.parametricKind === 'coat_rack') {
    // Entryway Vestiyer / Portmanto (acoustic wood slats + coat hooks + hat shelf + bench + shoe cabinet)
    const woodMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#b48c62'), roughness: 0.54 });
    const cabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#edeae3'), roughness: 0.45 });
    const hookMat = new THREE.MeshStandardMaterial({ color: 0x222326, roughness: 0.32, metalness: 0.78 });
    const cushMat = new THREE.MeshStandardMaterial({ color: 0xdfd8cd, roughness: 0.9 });
    disposables.push(() => {
      woodMat.dispose();
      cabMat.dispose();
      hookMat.dispose();
      cushMat.dispose();
    });
    const benchH = 0.44;
    // Lower shoe bench cabinet + seat cushion
    addBox(W, benchH, D, 0, benchH * 0.5, 0, cabMat);
    addBox(W - 0.04, 0.05, D - 0.04, 0, benchH + 0.025, 0, cushMat);
    // Rear vertical slatted coat panel rising to full height
    addBox(W, H - benchH, 0.025, 0, benchH + (H - benchH) * 0.5, -D * 0.5 + 0.014, hookMat, false);
    const slats = Math.max(6, Math.min(20, Math.round(W / 0.075)));
    const sw = (W - 0.04) / slats;
    for (let i = 0; i < slats; i++) {
      const sx = -(W - 0.04) * 0.5 + sw * (i + 0.5);
      addBox(sw * 0.58, H - benchH - 0.04, 0.026, sx, benchH + (H - benchH) * 0.5, -D * 0.5 + 0.035, woodMat, false);
    }
    // Upper hat shelf & row of black coat hooks
    addBox(W, 0.032, Math.min(0.3, D * 0.72), 0, H - 0.28, -D * 0.5 + Math.min(0.3, D * 0.72) * 0.5, cabMat);
    const hooks = Math.max(3, Math.min(7, Math.round(W / 0.24)));
    for (let i = 0; i < hooks; i++) {
      const hx = -W * 0.4 + ((W * 0.8) * i) / Math.max(1, hooks - 1);
      addBox(0.018, 0.055, 0.045, hx, Math.min(H - 0.48, 1.52), -D * 0.5 + 0.065, hookMat, false);
    }
  } else if (obj.parametricKind === 'range_hood') {
    // Wall-Mounted Kitchen Extractor Hood / Davlumbaz (T-box stainless or angled matte black glass + chimney + LED spots!)
    const isAngledGlass = /cam|e[ğg]ik|siyah|black|glass/i.test(obj.name);
    const hoodMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex || (isAngledGlass ? '#1e1f22' : '#c9cdd3')),
      roughness: isAngledGlass ? 0.14 : 0.26,
      metalness: isAngledGlass ? 0.48 : 0.82,
    });
    const flueMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accentHex || primaryHex || '#2c2e32'),
      roughness: 0.3,
      metalness: 0.72,
    });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xfff3d4 });
    disposables.push(() => {
      hoodMat.dispose();
      flueMat.dispose();
      ledMat.dispose();
    });
    const flueW = Math.min(0.32, W * 0.4);
    const flueD = Math.min(0.28, D * 0.58);
    if (isAngledGlass) {
      // Angled black glass hood face + rear chimney
      addBox(flueW, H * 0.68, flueD, 0, H - H * 0.34, -D * 0.5 + flueD * 0.5, flueMat);
      const faceGeo = new THREE.BoxGeometry(W, H * 0.48, 0.032);
      disposables.push(() => faceGeo.dispose());
      const face = new THREE.Mesh(faceGeo, hoodMat);
      face.position.set(0, H * 0.28, 0.02);
      face.rotation.x = -0.34;
      face.castShadow = true;
      grp.add(face);
      addBox(W * 0.88, 0.022, D * 0.44, 0, 0.04, -D * 0.18, flueMat, false);
    } else {
      // Classic architectural T-box extractor canopy + tall vertical chimney
      const canopyH = Math.min(0.14, Math.max(0.075, H * 0.16));
      addBox(W, canopyH, D, 0, canopyH * 0.5, 0, hoodMat);
      addBox(flueW, Math.max(0.25, H - canopyH), flueD, 0, canopyH + (H - canopyH) * 0.5, -D * 0.5 + flueD * 0.5 + 0.02, flueMat);
    }
    // Dual warm LED cooktop task spots underneath
    addBox(0.08, 0.008, 0.05, -W * 0.28, 0.005, -D * 0.1, ledMat, false);
    addBox(0.08, 0.008, 0.05, W * 0.28, 0.005, -D * 0.1, ledMat, false);
  } else if (obj.parametricKind === 'built_in_oven') {
    // Built-In Oven / Tall Appliance Column OR Freestanding Range Stove
    const isTallColumn = H >= 1.5;
    const cabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#8d8882'), roughness: 0.42, metalness: 0.06 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.1, metalness: 0.62 });
    const steelMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#cfd4dc'), roughness: 0.22, metalness: 0.88 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd28a });
    disposables.push(() => {
      cabMat.dispose();
      glassMat.dispose();
      steelMat.dispose();
      glowMat.dispose();
    });
    if (isTallColumn) {
      addBox(W, H, D - 0.02, 0, H * 0.5, -0.01, cabMat);
      // Lower cabinet drawer
      addBox(W - 0.016, 0.72, 0.022, 0, 0.42, D * 0.5 - 0.01, cabMat);
      // Eye-level dark glass built-in oven (60cm tall)
      const ovenY = 1.12;
      addBox(W - 0.02, 0.58, 0.028, 0, ovenY, D * 0.5 - 0.006, glassMat);
      addBox(W * 0.72, 0.022, 0.036, 0, ovenY + 0.16, D * 0.5 + 0.018, steelMat, false);
      addBox(W * 0.22, 0.028, 0.01, 0, ovenY + 0.24, D * 0.5 + 0.01, glowMat, false);
      // Upper built-in microwave bay (38cm tall)
      const mwY = 1.62;
      addBox(W - 0.02, 0.36, 0.026, 0, mwY, D * 0.5 - 0.006, glassMat);
      addBox(W * 0.68, 0.018, 0.03, 0, mwY + 0.1, D * 0.5 + 0.015, steelMat, false);
      // Top cupboard door up to ceiling
      const topH = Math.max(0.2, H - 1.84);
      addBox(W - 0.016, topH, 0.022, 0, 1.84 + topH * 0.5, D * 0.5 - 0.01, cabMat);
    } else {
      // Standalone 60cm kitchen stove / oven with cooktop burners
      addBox(W, H, D - 0.02, 0, H * 0.5, -0.01, steelMat);
      addBox(W - 0.05, H * 0.64, 0.026, 0, H * 0.42, D * 0.5 - 0.006, glassMat);
      addBox(W * 0.76, 0.022, 0.036, 0, H * 0.68, D * 0.5 + 0.018, steelMat, false);
      addBox(W - 0.04, 0.11, 0.022, 0, H - 0.08, D * 0.5 - 0.004, glassMat, false);
      addBox(W - 0.04, 0.014, D - 0.06, 0, H + 0.007, 0, glassMat, false);
    }
  } else if (obj.parametricKind === 'dishwasher') {
    // 60x60x85cm Stainless / White Kitchen Dishwasher
    const bodyMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#d0d4da'), roughness: 0.26, metalness: 0.68 });
    const panelMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#24262b'), roughness: 0.22, metalness: 0.52 });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc });
    disposables.push(() => {
      bodyMat.dispose();
      panelMat.dispose();
      ledMat.dispose();
    });
    const plinthH = 0.09;
    addBox(W - 0.03, plinthH, D - 0.08, 0, plinthH * 0.5, -0.02, panelMat, false);
    addBox(W, H - plinthH, D - 0.02, 0, plinthH + (H - plinthH) * 0.5, -0.01, bodyMat);
    // Upper dark control fascia + recessed pull handle + digital LED display
    addBox(W - 0.012, 0.11, 0.024, 0, H - 0.06, D * 0.5 - 0.006, panelMat, false);
    addBox(W * 0.36, 0.036, 0.018, 0, H - 0.06, D * 0.5 + 0.006, bodyMat, false);
    addBox(0.08, 0.024, 0.008, W * 0.28, H - 0.06, D * 0.5 + 0.008, ledMat, false);
  } else if (obj.parametricKind === 'kitchen_pantry') {
    // Glass-Front Kitchen Vitrine / Display Pantry Cabinet with warm lit shelves & tableware
    const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#2a2928'), roughness: 0.38, metalness: 0.35 });
    const backMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#dcd6cc'), roughness: 0.68 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0xe2eff8,
      transparent: true,
      opacity: 0.24,
      roughness: 0.08,
      metalness: 0.22,
      depthWrite: false,
    });
    const ledMat = new THREE.MeshBasicMaterial({ color: 0xffe8bf });
    const dishMat = new THREE.MeshStandardMaterial({ color: 0xf4f2ed, roughness: 0.35 });
    disposables.push(() => {
      frameMat.dispose();
      backMat.dispose();
      glassMat.dispose();
      ledMat.dispose();
      dishMat.dispose();
    });
    const lowerH = Math.min(0.75, H * 0.34);
    const upperH = H - lowerH;
    addBox(W, lowerH, D, 0, lowerH * 0.5, 0, frameMat);
    // Upper display carcass
    addBox(W, upperH, 0.02, 0, lowerH + upperH * 0.5, -D * 0.5 + 0.01, backMat, false);
    addBox(0.032, upperH, D, -W * 0.5 + 0.016, lowerH + upperH * 0.5, 0, frameMat);
    addBox(0.032, upperH, D, W * 0.5 - 0.016, lowerH + upperH * 0.5, 0, frameMat);
    addBox(W, 0.032, D, 0, H - 0.016, 0, frameMat);
    // Lit interior shelves + stacked ceramic dishware
    const tiers = Math.max(3, Math.min(5, Math.round(upperH / 0.34)));
    for (let i = 1; i < tiers; i++) {
      const sy = lowerH + (upperH * i) / tiers;
      addBox(W - 0.06, 0.02, D - 0.05, 0, sy, -0.01, frameMat, false);
      addBox(W - 0.08, 0.006, 0.012, 0, sy - 0.014, -D * 0.5 + 0.04, ledMat, false);
      addBox(0.16, 0.07, 0.16, -W * 0.22, sy + 0.045, 0, dishMat, false);
      addBox(0.11, 0.14, 0.11, W * 0.2, sy + 0.08, 0, dishMat, false);
    }
    // Framed clear glass double doors
    addBox(W - 0.06, upperH - 0.04, 0.01, 0, lowerH + upperH * 0.5, D * 0.5 - 0.01, glassMat, false);
    addBox(0.022, upperH - 0.04, 0.024, 0, lowerH + upperH * 0.5, D * 0.5 - 0.01, frameMat, false);
  } else if (obj.parametricKind === 'dining_bench') {
    // Modern Upholstered or Solid-Wood Dining / Entryway Bench
    const seatMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#c9b8a3'), roughness: 0.78 });
    const legMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#4e3b2c'), roughness: 0.52 });
    disposables.push(() => {
      seatMat.dispose();
      legMat.dispose();
    });
    const topT = Math.min(0.1, Math.max(0.055, H * 0.2));
    const legH = Math.max(0.25, H - topT);
    addBox(W, topT, D, 0, legH + topT * 0.5, 0, seatMat);
    addBox(W - 0.16, 0.04, D - 0.14, 0, legH - 0.02, 0, legMat, false);
    const lx = W * 0.5 - 0.1;
    const lz = D * 0.5 - 0.07;
    for (const sx of [-lx, lx]) for (const sz of [-lz, lz]) addBox(0.042, legH, 0.042, sx, legH * 0.5, sz, legMat);
  } else if (obj.parametricKind === 'bathtub') {
    // Sculptural Freestanding Oval / Rectangular Soaking Tub + Floor-Mounted Bath Filler Faucet!
    const tubMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#f7f6f2'), roughness: 0.16, metalness: 0.05 });
    const innerMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#f7f6f2').multiplyScalar(0.92), roughness: 0.22 });
    const metalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#242528'), roughness: 0.22, metalness: 0.86 });
    disposables.push(() => {
      tubMat.dispose();
      innerMat.dispose();
      metalMat.dispose();
    });
    const isRect = /köşe|kose|dikdörtgen|dikdortgen|gömme|gomme|built|rect/i.test(obj.name);
    const tubH = Math.min(0.66, Math.max(0.48, H));
    if (isRect) {
      addBox(W, tubH, D, 0, tubH * 0.5, 0, tubMat);
      addBox(W - 0.14, 0.04, D - 0.14, 0, tubH - 0.015, 0, innerMat, false);
    } else {
      // Smooth elliptical freestanding soaking tub (extruded oval outer shell + rolled lip + recessed inner floor)
      const outerGeo = new THREE.CylinderGeometry(0.5, 0.42, tubH, 40);
      const rimGeo = new THREE.TorusGeometry(0.49, 0.032, 12, 40);
      rimGeo.rotateX(Math.PI / 2);
      const basinGeo = new THREE.CylinderGeometry(0.43, 0.38, 0.04, 32);
      disposables.push(() => {
        outerGeo.dispose();
        rimGeo.dispose();
        basinGeo.dispose();
      });
      const outer = new THREE.Mesh(outerGeo, tubMat);
      outer.scale.set(W, 1, D);
      outer.position.set(0, tubH * 0.5, 0);
      outer.castShadow = true;
      outer.receiveShadow = true;
      grp.add(outer);
      const rim = new THREE.Mesh(rimGeo, tubMat);
      rim.scale.set(W, 1, D);
      rim.position.set(0, tubH - 0.01, 0);
      grp.add(rim);
      const basin = new THREE.Mesh(basinGeo, innerMat);
      basin.scale.set(W, 1, D);
      basin.position.set(0, tubH - 0.03, 0);
      grp.add(basin);
    }
    // Sleek floor-mounted tall gooseneck bath filler faucet beside tub
    const fx = W * 0.34;
    const fz = -D * 0.5 - 0.06;
    const colGeo = new THREE.CylinderGeometry(0.018, 0.024, tubH + 0.34, 16);
    const spoutGeo = new THREE.TorusGeometry(0.09, 0.013, 10, 20, Math.PI);
    disposables.push(() => {
      colGeo.dispose();
      spoutGeo.dispose();
    });
    const fCol = new THREE.Mesh(colGeo, metalMat);
    fCol.position.set(fx, (tubH + 0.34) * 0.5, fz);
    fCol.castShadow = true;
    grp.add(fCol);
    const spout = new THREE.Mesh(spoutGeo, metalMat);
    spout.position.set(fx, tubH + 0.34, fz + 0.09);
    spout.rotation.y = Math.PI / 2;
    grp.add(spout);
  } else if (obj.parametricKind === 'shower_set') {
    // Wall-Mounted Rainfall Shower Set / Duş Başlığı + Thermostatic Mixer + Overhead Rain Head + Handheld Wand!
    const finishMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(primaryHex || '#242528'),
      roughness: 0.22,
      metalness: 0.88,
    });
    const nozzleMat = new THREE.MeshStandardMaterial({ color: 0x45484e, roughness: 0.6 });
    disposables.push(() => {
      finishMat.dispose();
      nozzleMat.dispose();
    });
    const setH = Math.max(0.85, Math.min(1.55, H));
    const backZ = -D * 0.5 + 0.035;
    // Thermostatic mixer bar at bottom + twin wall rosettes
    const mixGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.28, 20);
    mixGeo.rotateZ(Math.PI / 2);
    const riserGeo = new THREE.CylinderGeometry(0.011, 0.011, setH - 0.08, 16);
    const armLen = Math.min(0.38, Math.max(0.24, D * 0.78));
    const armGeo = new THREE.CylinderGeometry(0.011, 0.011, armLen, 14);
    armGeo.rotateX(Math.PI / 2);
    const headR = Math.min(0.15, Math.max(0.1, W * 0.34));
    const headGeo = new THREE.CylinderGeometry(headR, headR, 0.018, 28);
    const faceGeo = new THREE.CylinderGeometry(headR * 0.9, headR * 0.9, 0.008, 24);
    const wandGeo = new THREE.CylinderGeometry(0.012, 0.01, 0.22, 14);
    const wandHeadGeo = new THREE.CylinderGeometry(0.045, 0.04, 0.016, 20);
    wandHeadGeo.rotateX(Math.PI * 0.35);
    disposables.push(() => {
      mixGeo.dispose();
      riserGeo.dispose();
      armGeo.dispose();
      headGeo.dispose();
      faceGeo.dispose();
      wandGeo.dispose();
      wandHeadGeo.dispose();
    });
    const mixer = new THREE.Mesh(mixGeo, finishMat);
    mixer.position.set(0, 0.1, backZ + 0.04);
    mixer.castShadow = true;
    grp.add(mixer);
    const riser = new THREE.Mesh(riserGeo, finishMat);
    riser.position.set(0, 0.1 + (setH - 0.08) * 0.5, backZ + 0.035);
    riser.castShadow = true;
    grp.add(riser);
    // Overhead horizontal arm + wide rainfall showerhead
    const arm = new THREE.Mesh(armGeo, finishMat);
    arm.position.set(0, setH, backZ + 0.035 + armLen * 0.5);
    arm.castShadow = true;
    grp.add(arm);
    const head = new THREE.Mesh(headGeo, finishMat);
    head.position.set(0, setH - 0.025, backZ + 0.035 + armLen);
    head.castShadow = true;
    grp.add(head);
    const face = new THREE.Mesh(faceGeo, nozzleMat);
    face.position.set(0, setH - 0.035, backZ + 0.035 + armLen);
    grp.add(face);
    // Handheld shower wand clipped to slider bracket
    const wand = new THREE.Mesh(wandGeo, finishMat);
    wand.position.set(0.09, setH * 0.48, backZ + 0.075);
    wand.rotation.x = 0.25;
    grp.add(wand);
    const wHead = new THREE.Mesh(wandHeadGeo, finishMat);
    wHead.position.set(0.09, setH * 0.48 + 0.11, backZ + 0.1);
    grp.add(wHead);
  } else if (obj.parametricKind === 'towel_warmer') {
    // Bathroom Ladder Towel Warmer / Havlupan + Draped Folded Towel!
    const metalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#27292c'), roughness: 0.22, metalness: 0.86 });
    const towelMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex && accentHex !== '#27292c' ? accentHex : '#ebe5da'), roughness: 0.94 });
    const railGeo = new THREE.CylinderGeometry(0.016, 0.016, H, 16);
    const rungGeo = new THREE.CylinderGeometry(0.01, 0.01, W - 0.04, 14);
    rungGeo.rotateZ(Math.PI / 2);
    disposables.push(() => {
      metalMat.dispose();
      towelMat.dispose();
      railGeo.dispose();
      rungGeo.dispose();
    });
    for (const sx of [-W * 0.5 + 0.02, W * 0.5 - 0.02]) {
      const rail = new THREE.Mesh(railGeo, metalMat);
      rail.position.set(sx, H * 0.5, 0.01);
      rail.castShadow = true;
      grp.add(rail);
    }
    const rungs = Math.max(6, Math.min(16, Math.round(H / 0.095)));
    for (let i = 0; i < rungs; i++) {
      const ry = 0.07 + ((H - 0.14) * i) / Math.max(1, rungs - 1);
      const rung = new THREE.Mesh(rungGeo, metalMat);
      rung.position.set(0, ry, 0.01);
      grp.add(rung);
    }
    // Neatly draped folded bath towel over middle-upper rung
    addBox(W * 0.62, Math.min(0.32, H * 0.3), 0.048, -W * 0.06, H * 0.62, 0.022, towelMat);
  } else if (obj.parametricKind === 'bathroom_mirror') {
    // Backlit LED Halo Bathroom Mirror (round, pill/capsule, or rectangular with warm architectural halo!)
    const isRect = /dikdörtgen|dikdortgen|kare|rect|square/i.test(obj.name);
    const glassMat = new THREE.MeshStandardMaterial({ color: 0xdce6f0, roughness: 0.06, metalness: 0.85 });
    const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#242528'), roughness: 0.3, metalness: 0.72 });
    const haloMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(accentHex || '#ffefc8') });
    disposables.push(() => {
      glassMat.dispose();
      frameMat.dispose();
      haloMat.dispose();
    });
    if (isRect) {
      addBox(W + 0.025, H + 0.025, 0.014, 0, H * 0.5, -0.008, haloMat, false);
      addBox(W, H, 0.024, 0, H * 0.5, 0.006, frameMat);
      addBox(W - 0.024, H - 0.024, 0.01, 0, H * 0.5, 0.018, glassMat, false);
    } else {
      const r = Math.min(W, H) * 0.5;
      const haloGeo = new THREE.CylinderGeometry(r + 0.024, r + 0.024, 0.012, 40);
      haloGeo.rotateX(Math.PI / 2);
      const bodyGeo = new THREE.CylinderGeometry(r, r, 0.022, 40);
      bodyGeo.rotateX(Math.PI / 2);
      const faceGeo = new THREE.CylinderGeometry(r - 0.01, r - 0.01, 0.008, 40);
      faceGeo.rotateX(Math.PI / 2);
      disposables.push(() => {
        haloGeo.dispose();
        bodyGeo.dispose();
        faceGeo.dispose();
      });
      const sx = W / (r * 2);
      const sy = H / (r * 2);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.scale.set(sx, sy, 1);
      halo.position.set(0, H * 0.5, -0.008);
      grp.add(halo);
      const body = new THREE.Mesh(bodyGeo, frameMat);
      body.scale.set(sx, sy, 1);
      body.position.set(0, H * 0.5, 0.006);
      body.castShadow = true;
      grp.add(body);
      const face = new THREE.Mesh(faceGeo, glassMat);
      face.scale.set(sx, sy, 1);
      face.position.set(0, H * 0.5, 0.017);
      grp.add(face);
    }
  } else if (obj.parametricKind === 'bathroom_shelf') {
    // Slim Bathroom Linen Tower / Niche Storage Cabinet with rolled towels & amber bottles!
    const cabMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#b6906a'), roughness: 0.48 });
    const towelMat = new THREE.MeshStandardMaterial({ color: 0xf2eee7, roughness: 0.94 });
    const bottleMat = new THREE.MeshStandardMaterial({ color: 0x7b4c26, roughness: 0.2, metalness: 0.15 });
    const rollGeo = new THREE.CylinderGeometry(0.042, 0.042, Math.min(0.24, D * 0.72), 14);
    rollGeo.rotateX(Math.PI / 2);
    const botGeo = new THREE.CylinderGeometry(0.028, 0.03, 0.14, 14);
    disposables.push(() => {
      cabMat.dispose();
      towelMat.dispose();
      bottleMat.dispose();
      rollGeo.dispose();
      botGeo.dispose();
    });
    const lowerH = Math.min(0.68, H * 0.4);
    addBox(W, lowerH, D, 0, lowerH * 0.5, 0, cabMat);
    const upperH = Math.max(0.4, H - lowerH);
    addBox(0.024, upperH, D, -W * 0.5 + 0.012, lowerH + upperH * 0.5, 0, cabMat);
    addBox(0.024, upperH, D, W * 0.5 - 0.012, lowerH + upperH * 0.5, 0, cabMat);
    addBox(W, upperH, 0.018, 0, lowerH + upperH * 0.5, -D * 0.5 + 0.009, cabMat, false);
    addBox(W, 0.024, D, 0, H - 0.012, 0, cabMat);
    const shelves = Math.max(2, Math.min(4, Math.round(upperH / 0.34)));
    for (let i = 0; i < shelves; i++) {
      const sy = lowerH + (upperH * i) / shelves;
      if (i > 0) addBox(W - 0.048, 0.02, D - 0.02, 0, sy, 0, cabMat, false);
      if (i % 2 === 0) {
        for (let r = -1; r <= 1; r++) {
          const roll = new THREE.Mesh(rollGeo, towelMat);
          roll.position.set(r * 0.09, sy + 0.055, 0);
          grp.add(roll);
        }
      } else {
        const b1 = new THREE.Mesh(botGeo, bottleMat);
        b1.position.set(-W * 0.18, sy + 0.08, 0);
        grp.add(b1);
        const b2 = new THREE.Mesh(botGeo, bottleMat);
        b2.position.set(W * 0.14, sy + 0.08, 0);
        grp.add(b2);
      }
    }
  } else if (obj.parametricKind === 'laundry_basket') {
    // Tall Woven / Linen Bathroom Laundry Hamper with lid & handles
    const weaveMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#c6b194'), roughness: 0.92 });
    const lidMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#f2efe9'), roughness: 0.88 });
    const r = Math.min(0.24, Math.max(0.15, Math.min(W, D) * 0.48));
    const bodyGeo = new THREE.CylinderGeometry(r, r * 0.84, H - 0.04, 28);
    const lidGeo = new THREE.CylinderGeometry(r * 1.02, r * 1.02, 0.036, 28);
    disposables.push(() => {
      weaveMat.dispose();
      lidMat.dispose();
      bodyGeo.dispose();
      lidGeo.dispose();
    });
    const body = new THREE.Mesh(bodyGeo, weaveMat);
    body.position.y = (H - 0.04) * 0.5;
    body.castShadow = true;
    body.receiveShadow = true;
    grp.add(body);
    const lid = new THREE.Mesh(lidGeo, lidMat);
    lid.position.y = H - 0.018;
    lid.castShadow = true;
    grp.add(lid);
  } else if (obj.parametricKind === 'sink_faucet') {
    // Sculptural Countertop Ceramic Vessel Basin + Tall Single-Lever Faucet
    const cerMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#f7f6f2'), roughness: 0.14, metalness: 0.05 });
    const metalMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#242528'), roughness: 0.22, metalness: 0.86 });
    const bowlR = Math.min(0.24, Math.max(0.16, Math.min(W, D) * 0.44));
    const bowlH = Math.min(0.18, Math.max(0.11, H * 0.45));
    const bowlGeo = new THREE.CylinderGeometry(bowlR, bowlR * 0.72, bowlH, 32);
    const lipGeo = new THREE.TorusGeometry(bowlR * 0.94, 0.014, 10, 32);
    lipGeo.rotateX(Math.PI / 2);
    const stemGeo = new THREE.CylinderGeometry(0.018, 0.02, Math.max(0.24, H * 0.85), 16);
    disposables.push(() => {
      cerMat.dispose();
      metalMat.dispose();
      bowlGeo.dispose();
      lipGeo.dispose();
      stemGeo.dispose();
    });
    const bowl = new THREE.Mesh(bowlGeo, cerMat);
    bowl.position.set(0, bowlH * 0.5, 0.03);
    bowl.castShadow = true;
    grp.add(bowl);
    const lip = new THREE.Mesh(lipGeo, cerMat);
    lip.position.set(0, bowlH, 0.03);
    grp.add(lip);
    const stemH = Math.max(0.24, H * 0.85);
    const stem = new THREE.Mesh(stemGeo, metalMat);
    stem.position.set(0, stemH * 0.5, -bowlR - 0.025);
    grp.add(stem);
    addBox(0.02, 0.02, 0.13, 0, stemH - 0.02, -bowlR + 0.03, metalMat, false);
  } else if (obj.parametricKind === 'window_seat_bench') {
    // Built-in Reading Nook / Window-Seat Storage Bench: paneled cabinet base + knobs + thick seat mattress + wainscot backrest
    const cabCol = new THREE.Color(primaryHex || '#1e3148');
    const cabMat = new THREE.MeshStandardMaterial({ color: cabCol, roughness: 0.42, metalness: 0.05 });
    const trimMat = new THREE.MeshStandardMaterial({ color: cabCol.clone().multiplyScalar(0.82), roughness: 0.48 });
    const cushionMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#d8cbba'), roughness: 0.9 });
    const knobMat = new THREE.MeshStandardMaterial({ color: 0xc9b48a, roughness: 0.28, metalness: 0.85 });
    const knobGeo = new THREE.SphereGeometry(0.012, 12, 10);
    disposables.push(() => {
      cabMat.dispose();
      trimMat.dispose();
      cushionMat.dispose();
      knobMat.dispose();
      knobGeo.dispose();
    });
    const baseH = Math.min(0.46, Math.max(0.36, H * 0.52));
    const cushionH = Math.min(0.14, Math.max(0.09, H * 0.14));
    const backH = Math.max(0.22, H - baseH - cushionH);
    // Main lower cabinet box & recessed kickplate
    addBox(W - 0.04, 0.07, D - 0.05, 0, 0.035, -0.02, trimMat);
    addBox(W, baseH - 0.07, D, 0, 0.07 + (baseH - 0.07) * 0.5, 0, cabMat);
    // Recessed Shaker cupboard doors + brass/nickel knobs along front face
    const doorCount = Math.max(2, Math.min(4, Math.round(W / 0.48)));
    const doorW = (W - 0.06) / doorCount;
    for (let i = 0; i < doorCount; i++) {
      const dx = -W * 0.5 + 0.03 + doorW * (i + 0.5);
      addBox(doorW - 0.025, baseH - 0.13, 0.014, dx, 0.07 + (baseH - 0.07) * 0.5, D * 0.5 + 0.005, trimMat, false);
      addBox(doorW - 0.08, baseH - 0.19, 0.01, dx, 0.07 + (baseH - 0.07) * 0.5, D * 0.5 + 0.01, cabMat, false);
      const knob = new THREE.Mesh(knobGeo, knobMat);
      const knobSide = i % 2 === 0 ? 1 : -1;
      knob.position.set(dx + knobSide * (doorW * 0.32), baseH * 0.58, D * 0.5 + 0.022);
      grp.add(knob);
    }
    // Overhanging wood seat lip + plush tailored upholstered cushion/mattress
    addBox(W + 0.02, 0.025, D + 0.02, 0, baseH + 0.012, 0.005, trimMat);
    addBox(W - 0.02, cushionH, D - 0.04, 0, baseH + 0.025 + cushionH * 0.5, 0.01, cushionMat);
    // Subtle piping seam along front edge of cushion
    addBox(W - 0.01, 0.012, 0.012, 0, baseH + 0.025 + cushionH, D * 0.5 - 0.015, trimMat, false);
    // Vertical wainscot wood backrest against wall
    if (backH > 0.15) {
      addBox(W, backH, 0.04, 0, baseH + cushionH + backH * 0.5, -D * 0.5 + 0.02, cabMat);
      addBox(W + 0.02, 0.035, 0.06, 0, H - 0.018, -D * 0.5 + 0.025, trimMat);
      const grooves = Math.max(4, Math.round(W / 0.14));
      for (let g = 1; g < grooves; g++) {
        const gx = -W * 0.5 + (W * g) / grooves;
        addBox(0.008, backH - 0.06, 0.008, gx, baseH + cushionH + backH * 0.5, -D * 0.5 + 0.042, trimMat, false);
      }
    }
  } else if (obj.parametricKind === 'throw_pillow') {
    // Realistic Tailored Rounded-Square 3D Decorative Throw Pillow / Cushion with flush vertical stripes
    const pilMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#e5dfd4'), roughness: 0.94 });
    const stripeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#2b3d52'), roughness: 0.92 });
    const pw = Math.max(0.32, Math.min(0.62, W));
    const ph = Math.max(0.32, Math.min(0.62, H));
    const pd = Math.max(0.08, Math.min(0.18, D * 0.65));
    const rad = Math.min(pw, ph) * 0.14;
    const hw = pw * 0.5 - rad;
    const hh = ph * 0.5 - rad;
    const pShape = new THREE.Shape();
    pShape.moveTo(-hw, -hh - rad);
    pShape.lineTo(hw, -hh - rad);
    pShape.quadraticCurveTo(hw + rad, -hh - rad, hw + rad, -hh);
    pShape.lineTo(hw + rad, hh);
    pShape.quadraticCurveTo(hw + rad, hh + rad, hw, hh + rad);
    pShape.lineTo(-hw, hh + rad);
    pShape.quadraticCurveTo(-hw - rad, hh + rad, -hw - rad, hh);
    pShape.lineTo(-hw - rad, -hh);
    pShape.quadraticCurveTo(-hw - rad, -hh - rad, -hw, -hh - rad);
    const pilGeo = new THREE.ExtrudeGeometry(pShape, {
      depth: pd * 0.48,
      bevelEnabled: true,
      bevelThickness: pd * 0.28,
      bevelSize: Math.min(pw, ph) * 0.045,
      bevelSegments: 4,
    });
    pilGeo.center();
    disposables.push(() => {
      pilMat.dispose();
      stripeMat.dispose();
      pilGeo.dispose();
    });
    const pWrap = new THREE.Group();
    const body = new THREE.Mesh(pilGeo, pilMat);
    body.castShadow = true;
    body.receiveShadow = true;
    pWrap.add(body);
    // Clean tailored vertical woven stripes hugging front face if accent color contrasts
    if (accentHex && accentHex.toLowerCase() !== (primaryHex || '').toLowerCase()) {
      const faceZ = pd * 0.52 + 0.003;
      for (let s = -2; s <= 2; s++) {
        const sx = s * (pw * 0.16);
        const stGeo = new THREE.BoxGeometry(0.011, ph * 0.84, 0.005);
        disposables.push(() => stGeo.dispose());
        const st = new THREE.Mesh(stGeo, stripeMat);
        st.position.set(sx, 0, faceZ);
        pWrap.add(st);
      }
    }
    pWrap.position.set(0, ph * 0.48, 0);
    pWrap.rotation.x = -0.18;
    grp.add(pWrap);
  } else if (obj.parametricKind === 'built_in_bookcase' || obj.parametricKind === 'upper_bookcase') {
    // Architectural Built-In Bookcase (Full-Height or Overhead Bridge) packed with colorful hardcover books!
    const isUpper = obj.parametricKind === 'upper_bookcase';
    const cabCol = new THREE.Color(primaryHex || '#1e3148');
    const cabMat = new THREE.MeshStandardMaterial({ color: cabCol, roughness: 0.42, metalness: 0.05 });
    const backMat = new THREE.MeshStandardMaterial({ color: cabCol.clone().multiplyScalar(0.75), roughness: 0.55 });
    const bookPalette = [0x8b4532, 0xd4c3a3, 0x2c475e, 0x5c6b54, 0x9b6b3a, 0xc7a36a, 0x3b3a3e, 0xa85842];
    const bookMats = bookPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 }));
    disposables.push(() => {
      cabMat.dispose();
      backMat.dispose();
      bookMats.forEach((m) => m.dispose());
    });
    const thick = 0.032;
    // Outer millwork casing + back panel + top crown molding
    addBox(W, H, 0.018, 0, H * 0.5, -D * 0.5 + 0.009, backMat, false);
    addBox(thick, H, D, -W * 0.5 + thick * 0.5, H * 0.5, 0, cabMat);
    addBox(thick, H, D, W * 0.5 - thick * 0.5, H * 0.5, 0, cabMat);
    addBox(W + 0.03, 0.055, D + 0.025, 0, H - 0.027, 0.008, cabMat);
    addBox(W, thick, D, 0, thick * 0.5, 0, cabMat);

    // Optional lower base cabinet section on full-height bookcases
    const shelfStartY = isUpper ? thick : Math.min(0.62, H * 0.22);
    if (!isUpper && shelfStartY > 0.25) {
      addBox(W - thick * 2, 0.03, D, 0, shelfStartY, 0, cabMat);
    }

    // Interior vertical bays
    const bays = Math.max(1, Math.min(4, Math.round(W / 0.62)));
    const bayW = (W - thick * (bays + 1)) / bays;
    for (let b = 1; b < bays; b++) {
      const bx = -W * 0.5 + thick * (b + 0.5) + bayW * b;
      addBox(thick * 0.85, H - thick * 2, D - 0.02, bx, H * 0.5, 0, cabMat);
    }

    // Horizontal shelves packed tightly with realistic varied-height books!
    const availH = H - 0.06 - shelfStartY;
    const shelfRows = isUpper ? Math.max(2, Math.min(3, Math.round(availH / 0.3))) : Math.max(4, Math.min(6, Math.round(availH / 0.34)));
    const rowH = availH / shelfRows;
    for (let r = 0; r < shelfRows; r++) {
      const sy = shelfStartY + r * rowH;
      if (r > 0) addBox(W - thick * 2, 0.024, D - 0.015, 0, sy, 0, cabMat);
      for (let b = 0; b < bays; b++) {
        const bayLeft = -W * 0.5 + thick * (b + 1) + bayW * b + 0.015;
        const bayRight = bayLeft + bayW - 0.03;
        let cx = bayLeft;
        let bookIdx = r * 17 + b * 7;
        while (cx + 0.035 < bayRight) {
          const bw = 0.022 + ((bookIdx * 13) % 16) * 0.0012;
          const bh = Math.min(rowH - 0.055, 0.17 + ((bookIdx * 29) % 11) * 0.011);
          const bd = Math.min(D - 0.06, 0.15 + ((bookIdx * 7) % 5) * 0.012);
          if (cx + bw > bayRight) break;
          addBox(
            bw,
            bh,
            bd,
            cx + bw * 0.5,
            sy + 0.012 + bh * 0.5,
            -D * 0.5 + 0.03 + bd * 0.5,
            bookMats[bookIdx % bookMats.length],
            false
          );
          cx += bw + 0.004;
          bookIdx++;
        }
      }
    }
  } else if (obj.parametricKind === 'arched_niche') {
    // Architectural Oval / Semicircular Arched Alcove Portal Frame with recessed warm soffit spotlights
    const trimCol = new THREE.Color(primaryHex || '#1e3148');
    const trimMat = new THREE.MeshStandardMaterial({ color: trimCol, roughness: 0.4, metalness: 0.06 });
    const innerMat = new THREE.MeshStandardMaterial({ color: trimCol.clone().multiplyScalar(0.72), roughness: 0.5 });
    const spotMat = new THREE.MeshStandardMaterial({
      color: 0xfff3d4,
      emissive: 0xffd996,
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    const pilasterW = Math.min(0.22, Math.max(0.11, W * 0.095));
    const openW = Math.max(0.4, W - pilasterW * 2);
    const archR = openW * 0.5;
    const springY = Math.max(0.6, H - archR - 0.16);
    const shape = new THREE.Shape();
    shape.moveTo(-W * 0.5, 0);
    shape.lineTo(W * 0.5, 0);
    shape.lineTo(W * 0.5, H);
    shape.lineTo(-W * 0.5, H);
    shape.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-archR, 0);
    hole.lineTo(-archR, springY);
    hole.absarc(0, springY, archR, Math.PI, 0, true);
    hole.lineTo(archR, 0);
    hole.closePath();
    shape.holes.push(hole);
    const extrudeDepth = Math.max(0.12, Math.min(0.48, D));
    const archGeo = new THREE.ExtrudeGeometry(shape, { depth: extrudeDepth, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.01, bevelSegments: 2 });
    const spotGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.012, 16);
    disposables.push(() => {
      trimMat.dispose();
      innerMat.dispose();
      spotMat.dispose();
      archGeo.dispose();
      spotGeo.dispose();
    });
    const archMesh = new THREE.Mesh(archGeo, trimMat);
    archMesh.position.set(0, 0, -extrudeDepth * 0.5);
    archMesh.castShadow = true;
    archMesh.receiveShadow = true;
    grp.add(archMesh);
    // Top architectural crown cornice + 2 recessed soffit spotlights
    addBox(W + 0.05, 0.065, extrudeDepth + 0.05, 0, H - 0.03, 0.01, innerMat);
    for (const sx of [-openW * 0.22, openW * 0.22]) {
      const sp = new THREE.Mesh(spotGeo, spotMat);
      sp.position.set(sx, Math.min(H - 0.14, springY + archR * 0.88), 0);
      grp.add(sp);
    }
  } else if (obj.parametricKind === 'storage_basket') {
    // Natural Woven Rattan / Seagrass Storage Basket with braided rim & side cutout handles
    const weaveCol = new THREE.Color(primaryHex || '#b68c5a');
    const weaveMat = new THREE.MeshStandardMaterial({ color: weaveCol, roughness: 0.92 });
    const bandMat = new THREE.MeshStandardMaterial({ color: weaveCol.clone().multiplyScalar(0.84), roughness: 0.95 });
    const handleMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#7d5c36'), roughness: 0.85 });
    disposables.push(() => {
      weaveMat.dispose();
      bandMat.dispose();
      handleMat.dispose();
    });
    const t = 0.022;
    addBox(W, t, D, 0, t * 0.5, 0, weaveMat);
    addBox(W, H, t, 0, H * 0.5, D * 0.5 - t * 0.5, weaveMat);
    addBox(W, H, t, 0, H * 0.5, -D * 0.5 + t * 0.5, weaveMat);
    addBox(t, H, D, -W * 0.5 + t * 0.5, H * 0.5, 0, weaveMat);
    addBox(t, H, D, W * 0.5 - t * 0.5, H * 0.5, 0, weaveMat);
    // Woven horizontal ribbing & braided top rim
    const rows = Math.max(3, Math.min(7, Math.round(H / 0.055)));
    for (let i = 1; i < rows; i++) {
      const ry = (H * i) / rows;
      addBox(W + 0.008, 0.012, D + 0.008, 0, ry, 0, bandMat, false);
    }
    addBox(W + 0.02, 0.024, D + 0.02, 0, H - 0.012, 0, bandMat);
    // Side handles
    addBox(0.08, 0.024, 0.024, 0, H + 0.018, D * 0.5 - 0.01, handleMat, false);
    addBox(0.08, 0.024, 0.024, 0, H + 0.018, -D * 0.5 + 0.01, handleMat, false);
  } else if (obj.parametricKind === 'corner_wardrobe') {
    // Built-In / Corner Sliding Barn-Door Wardrobe with black iron track, open interior hanging clothes & upper shelf!
    const doorCol = new THREE.Color(primaryHex || '#cf7c89');
    const doorMat = new THREE.MeshStandardMaterial({ color: doorCol, roughness: 0.48 });
    const trimMat = new THREE.MeshStandardMaterial({ color: doorCol.clone().multiplyScalar(0.84), roughness: 0.52 });
    const insideMat = new THREE.MeshStandardMaterial({ color: 0xf0e9e0, roughness: 0.85 });
    const ironMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#202124'), roughness: 0.35, metalness: 0.82 });
    const clothPalette = [0xf5efe6, 0xead6cf, 0xd8c3b8, 0xf2e4d8, 0xc9b5a6];
    const clothMats = clothPalette.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
    const rodGeo = new THREE.CylinderGeometry(0.012, 0.012, W - 0.14, 12);
    rodGeo.rotateZ(Math.PI / 2);
    disposables.push(() => {
      doorMat.dispose();
      trimMat.dispose();
      insideMat.dispose();
      ironMat.dispose();
      clothMats.forEach((m) => m.dispose());
      rodGeo.dispose();
    });
    // Carcass sides, back, crown header & upper storage shelf
    addBox(W, H, 0.025, 0, H * 0.5, -D * 0.5 + 0.012, insideMat, false);
    addBox(0.04, H, D, -W * 0.5 + 0.02, H * 0.5, 0, doorMat);
    addBox(0.04, H, D, W * 0.5 - 0.02, H * 0.5, 0, doorMat);
    const headerH = Math.min(0.45, H * 0.18);
    addBox(W, headerH, D, 0, H - headerH * 0.5, 0, doorMat);
    addBox(W + 0.04, 0.055, D + 0.03, 0, H - 0.028, 0.01, trimMat);
    const shelfY = H - headerH - 0.28;
    addBox(W - 0.08, 0.028, D - 0.06, 0, shelfY, -0.02, insideMat);
    // Hanging rod + garments visible through parted sliding barn doors
    const rod = new THREE.Mesh(rodGeo, ironMat);
    rod.position.set(0, shelfY - 0.12, -0.02);
    grp.add(rod);
    const garmentCount = Math.max(4, Math.min(8, Math.round((W - 0.35) / 0.11)));
    for (let i = 0; i < garmentCount; i++) {
      const gx = -W * 0.24 + (i / Math.max(1, garmentCount - 1)) * (W * 0.48);
      addBox(0.042, 0.78, 0.34, gx, shelfY - 0.54, -0.02, clothMats[i % clothMats.length], false);
    }
    // Two parted sliding barn doors (left & right wings) + heavy black overhead iron track & straps
    const doorH = H - headerH - 0.02;
    const wingW = W * 0.26;
    for (const side of [-1, 1]) {
      const wx = side * (W * 0.5 - wingW * 0.5);
      addBox(wingW, doorH, 0.032, wx, doorH * 0.5, D * 0.5 + 0.018, doorMat);
      addBox(wingW - 0.05, doorH - 0.08, 0.012, wx, doorH * 0.5, D * 0.5 + 0.034, trimMat, false);
      // Black barn-door hanger strap + roller wheel + handle
      addBox(0.03, 0.16, 0.016, wx - side * (wingW * 0.24), doorH - 0.03, D * 0.5 + 0.042, ironMat, false);
      addBox(0.018, 0.14, 0.024, wx - side * (wingW * 0.36), doorH * 0.46, D * 0.5 + 0.044, ironMat, false);
    }
    // Full-width black sliding rail bar across front top
    addBox(W + 0.06, 0.036, 0.026, 0, doorH + 0.05, D * 0.5 + 0.04, ironMat);
  } else if (obj.parametricKind === 'book_stack') {
    // Curated Row / Stack of Hardcover Books
    const cols = [
      new THREE.Color(primaryHex || '#2c475e'),
      new THREE.Color(accentHex || '#c7a36a'),
      new THREE.Color('#8b4532'),
      new THREE.Color('#d8cbb8'),
      new THREE.Color('#4d5f4a'),
    ];
    const mats = cols.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.78 }));
    disposables.push(() => mats.forEach((m) => m.dispose()));
    const count = Math.max(4, Math.min(12, Math.round(W / 0.04)));
    const bw = (W - 0.02) / count;
    for (let i = 0; i < count; i++) {
      const bh = H * (0.76 + ((i * 19) % 5) * 0.06);
      const bx = -W * 0.5 + 0.01 + bw * (i + 0.5);
      addBox(bw - 0.004, bh, D * 0.92, bx, bh * 0.5, 0, mats[i % mats.length]);
    }
  } else if (obj.parametricKind === 'shoe_bench') {
    // Entryway Cushioned Bench with Lower Slatted Shoe Shelf
    const woodMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#9b744d'), roughness: 0.55 });
    const padMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#dcd4c6'), roughness: 0.9 });
    disposables.push(() => {
      woodMat.dispose();
      padMat.dispose();
    });
    const padH = 0.07;
    const legH = H - padH;
    for (const lx of [-W * 0.45, W * 0.45]) {
      for (const lz of [-D * 0.42, D * 0.42]) {
        addBox(0.04, legH, 0.04, lx, legH * 0.5, lz, woodMat);
      }
    }
    addBox(W, 0.03, D, 0, legH - 0.015, 0, woodMat);
    addBox(W - 0.02, padH, D - 0.02, 0, legH + padH * 0.5, 0, padMat);
    // Lower slatted shoe rack
    const slats = 4;
    for (let s = 0; s < slats; s++) {
      const sz = -D * 0.34 + (s / (slats - 1)) * (D * 0.68);
      addBox(W - 0.08, 0.018, 0.04, 0, 0.14, sz, woodMat, false);
    }
  } else if (obj.parametricKind === 'bunk_bed') {
    // Two-Story Bunk Bed with mattresses, pillows, safety rail & front ladder
    const frameMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#b68f64'), roughness: 0.52 });
    const mattMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#f2efe9'), roughness: 0.9 });
    const pilMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd3, roughness: 0.92 });
    disposables.push(() => {
      frameMat.dispose();
      mattMat.dispose();
      pilMat.dispose();
    });
    for (const lx of [-W * 0.47, W * 0.47]) {
      for (const lz of [-D * 0.47, D * 0.47]) {
        addBox(0.065, H, 0.065, lx, H * 0.5, lz, frameMat);
      }
    }
    const y1 = 0.32;
    const y2 = Math.max(1.18, H * 0.64);
    for (const by of [y1, y2]) {
      addBox(W - 0.06, 0.08, D - 0.06, 0, by, 0, frameMat);
      addBox(W - 0.12, 0.16, D - 0.12, 0, by + 0.12, 0, mattMat);
      addBox(W * 0.55, 0.1, 0.36, 0, by + 0.24, -D * 0.3, pilMat, false);
    }
    // Upper guardrail
    addBox(W - 0.1, 0.05, 0.03, 0, y2 + 0.42, D * 0.47, frameMat);
    addBox(W - 0.1, 0.05, 0.03, 0, y2 + 0.42, -D * 0.47, frameMat);
    // Front climbing ladder
    const ladX = W * 0.34;
    addBox(0.035, y2 + 0.35, 0.035, ladX - 0.16, (y2 + 0.35) * 0.5, D * 0.49, frameMat);
    addBox(0.035, y2 + 0.35, 0.035, ladX + 0.16, (y2 + 0.35) * 0.5, D * 0.49, frameMat);
    for (let r = 1; r <= 4; r++) {
      addBox(0.32, 0.025, 0.03, ladX, r * (y2 * 0.24), D * 0.49, frameMat, false);
    }
  } else if (obj.parametricKind === 'crib') {
    // Slatted Baby Crib with raised mattress
    const woodMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#d8bfa0'), roughness: 0.5 });
    const mattMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#f6f4ef'), roughness: 0.92 });
    disposables.push(() => {
      woodMat.dispose();
      mattMat.dispose();
    });
    for (const lx of [-W * 0.47, W * 0.47]) {
      for (const lz of [-D * 0.47, D * 0.47]) {
        addBox(0.04, H, 0.04, lx, H * 0.5, lz, woodMat);
      }
    }
    const deckY = H * 0.36;
    addBox(W - 0.06, 0.14, D - 0.06, 0, deckY + 0.07, 0, mattMat);
    // Top & bottom rails + vertical spindles on front & back
    for (const rz of [-D * 0.47, D * 0.47]) {
      addBox(W, 0.04, 0.03, 0, H - 0.02, rz, woodMat);
      addBox(W, 0.04, 0.03, 0, deckY - 0.02, rz, woodMat);
      const cnt = Math.max(6, Math.round(W / 0.11));
      for (let i = 1; i < cnt; i++) {
        const sx = -W * 0.46 + (i / cnt) * (W * 0.92);
        addBox(0.016, H - deckY, 0.016, sx, deckY + (H - deckY) * 0.5, rz, woodMat, false);
      }
    }
    for (const rx of [-W * 0.47, W * 0.47]) {
      addBox(0.03, 0.04, D, rx, H - 0.02, 0, woodMat);
      addBox(0.03, 0.04, D, rx, deckY - 0.02, 0, woodMat);
    }
  } else if (obj.parametricKind === 'hanging_chair') {
    // Woven Rattan Hanging Egg Chair with curved C-stand and seat cushion
    const standMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(accentHex || '#242528'), roughness: 0.35, metalness: 0.78 });
    const rattanMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(primaryHex || '#c29b6c'), roughness: 0.85, side: THREE.DoubleSide });
    const cushMat = new THREE.MeshStandardMaterial({ color: 0xf2ede4, roughness: 0.94 });
    const baseRing = new THREE.TorusGeometry(Math.min(W, D) * 0.44, 0.022, 12, 32);
    baseRing.rotateX(Math.PI / 2);
    const poleGeo = new THREE.CylinderGeometry(0.022, 0.026, H * 0.96, 16);
    const eggGeo = new THREE.SphereGeometry(Math.min(W, D) * 0.42, 22, 18, 0, Math.PI * 1.45, 0.25, Math.PI * 0.78);
    eggGeo.rotateY(-Math.PI * 0.22);
    const cushGeo = new THREE.SphereGeometry(Math.min(W, D) * 0.32, 18, 12);
    disposables.push(() => {
      standMat.dispose();
      rattanMat.dispose();
      cushMat.dispose();
      baseRing.dispose();
      poleGeo.dispose();
      eggGeo.dispose();
      cushGeo.dispose();
    });
    const base = new THREE.Mesh(baseRing, standMat);
    base.position.y = 0.022;
    grp.add(base);
    const pole = new THREE.Mesh(poleGeo, standMat);
    pole.position.set(0, H * 0.48, -D * 0.36);
    grp.add(pole);
    addBox(0.035, 0.035, D * 0.44, 0, H - 0.04, -D * 0.16, standMat);
    addBox(0.012, H * 0.18, 0.012, 0, H - H * 0.13, 0.02, standMat, false);
    const egg = new THREE.Mesh(eggGeo, rattanMat);
    egg.scale.set(1, 1.22, 0.92);
    egg.position.set(0, H * 0.5, 0.04);
    egg.castShadow = true;
    grp.add(egg);
    const cush = new THREE.Mesh(cushGeo, cushMat);
    cush.scale.set(1, 0.38, 0.95);
    cush.position.set(0, H * 0.34, 0.06);
    grp.add(cush);
  }

  return {
    group: grp,
    dispose: () => disposables.forEach((fn) => fn()),
  };
}
