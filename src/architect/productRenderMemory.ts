import type { Product } from '../lib/products';
import { PRODUCTS } from '../lib/products';
import type { ArchPlacedObject, ArchRoomProject } from './types';

export interface ProductMemoryEntry {
  productId: string;
  name: string;
  categoryTr: string;
  dimensionsCm: string;
  /** High-resolution studio reference photo URL (served from public/product-refs or public/ikea-thumbs) */
  refImageUrl?: string;
  /** Short Turkish material highlights shown to the user inside the Mimari Render Studio */
  signatureDetailsTr: string[];
  /** Detailed V-Ray / Corona photorealistic material & geometry specification sent to Gemini */
  vrayMaterialSpecEn: string;
}

export interface RoomProductMemoryItem {
  id: string;
  productId: string;
  name: string;
  categoryTr: string;
  dimensionsCm: string;
  positionNoteTr: string;
  positionNoteEn: string;
  refImageUrl?: string;
  refImageDataUrl?: string;
  signatureDetailsTr: string[];
  materialSpecEn: string;
  isHeroSalonPiece: boolean;
}

/**
 * Complete Visual & Material Memory for ALL 22 built-in MekanAR catalog products.
 * Used by the Mimari Gemini V-Ray Render Studio to guarantee 1:1 catalog fidelity
 * on every upholstery pleat, cane weave, wood grain, metal plinth, and throw pillow.
 */
export const PRODUCT_RENDER_MEMORY: Record<string, ProductMemoryEntry> = {
  'hazeran-gri-kadife-kanepe': {
    productId: 'hazeran-gri-kadife-kanepe',
    name: 'Hazeranlı Siyah Lake & Gri Kadife 3’lü Kanepe',
    categoryTr: 'Salon · Kanepe',
    dimensionsCm: '241 × 93 × 87 cm',
    refImageUrl: '/product-refs/hazeran-gri-kadife-kanepe.jpg',
    signatureDetailsTr: [
      'Parlak piyano siyahı kavisli lake çerçeve',
      'Üst kemerde açık dokulu doğal hazeran örgü',
      'Füme gümüş-gri kadife + 4 biyeli kırlent',
      'Ortada çizgili vizon-krem kürk rulo yastık',
      'Ön ayaklarda parlak krom/pirinç pabuç',
    ],
    vrayMaterialSpecEn:
      'Luxury Italian 3-seater arched sofa (241x93x87cm): glossy jet piano-black curved lacquer perimeter frame with an open-weave natural honey-tan hexagonal French rattan cane (hazeran) arch band along the upper backrest, plush smoked silver-grey velvet seat cushions (two wide cushions) and subtly channel-tufted grey velvet inner back with soft V-Ray Falloff sheen, 4 matching piped grey velvet square throw pillows (two stacked on each end), 1 horizontal plush striped taupe-brown and cream faux-fur lumbar bolster pillow centered in the middle, tapered piano-black lacquer legs tipped with gleaming metallic ferrules.',
  },
  'piliseli-fume-kadife-berjer': {
    productId: 'piliseli-fume-kadife-berjer',
    name: 'Piliseli Petrol-Füme Kadife Pirinç Bazalı Berjer',
    categoryTr: 'Salon · Berjer',
    dimensionsCm: '83 × 82 × 77 cm',
    refImageUrl: '/product-refs/piliseli-fume-kadife-berjer.jpg',
    signatureDetailsTr: [
      'Derin petrol-füme mavi-gri kadife kumaş',
      '360° dikey 3B kanal piliseli silindir gövde',
      'İç kavisli sırtlık & dolgun yuvarlak oturum',
      'Fırçalanmış şampanya pirinç yuvarlak baza',
    ],
    vrayMaterialSpecEn:
      'Luxury sculptural round barrel accent armchair / berjer (83x82x77cm): deep smoked petrol-blue / dark slate-navy velvet upholstery (rich blue-charcoal tone, never greenish) with crisp 3D vertical channel-pleating wrapping around the curved outer barrel base and inner horseshoe backrest, thick plush circular seat cushion with delicate velvet nap falloff sheen, resting on a recessed brushed champagne-brass circular metal plinth base.',
  },
  'ceviz-cerceveli-krem-piliseli-kanepe': {
    productId: 'ceviz-cerceveli-krem-piliseli-kanepe',
    name: 'Ceviz Çerçeveli Krem Piliseli 3’lü Kanepe',
    categoryTr: 'Salon · Kanepe',
    dimensionsCm: '245 × 96 × 88 cm',
    refImageUrl: '/product-refs/ceviz-cerceveli-krem-piliseli-kanepe.jpg',
    signatureDetailsTr: [
      'Sıcak krem-ekru kadife & 150 ince dikey iç pilise',
      'Üst kavis boyunca parlak konyak ceviz çerçeve',
      '2 koyu espresso-vizon kürk kırlent + 18K altın zincir',
      'Ortada krem bel yastığı & fırçalanmış bronz baza',
    ],
    vrayMaterialSpecEn:
      'Luxury curved Italian 3-seater salon sofa (245x96x88cm): warm ivory-cream fine velvet/bouclé upholstery with finely gathered vertical micro-pleating along the entire sweeping curved interior backrest and curved outer sides, topped by a continuous glossy dark cognac American walnut wood sculpted top rim molding, two wide plush cream seat cushions, resting on a recessed brushed dark antique-bronze plinth base. Styled with: two large plush dark espresso-chocolate and chestnut long-pile mink fur throw pillows (one on each side) each accented with a gleaming 18K gold metallic curb chain draped vertically across the fur, backed by white-cream square pillows, plus one crisp cream rectangular lumbar pillow centered in the middle.',
  },
  'hasagac-lilac-sandalye': {
    productId: 'hasagac-lilac-sandalye',
    name: 'HASAĞAÇ Lilac Modern Sandalye',
    categoryTr: 'Sandalye',
    dimensionsCm: '64 × 62 × 82 cm',
    refImageUrl: '/ikea-thumbs/hasagac-lilac-sandalye.jpg',
    signatureDetailsTr: [
      'Kavisli ergonomik modern sırt & kolçak formu',
      'Yumuşak dokuma kumaş döşeme',
      'Masif torna ahşap ince ayaklar',
    ],
    vrayMaterialSpecEn:
      'HASAĞAÇ Lilac modern dining/accent chair (64x62x82cm): sculptural wraparound curved upholstered backrest and plush cushioned seat in fine textured woven fabric, supported by slender tapered solid hardwood legs with satin clear-coat finish.',
  },
  'ikea-landskrona-sofa': {
    productId: 'ikea-landskrona-sofa',
    name: 'LANDSKRONA 3’lü Kanepe',
    categoryTr: 'Kanepe',
    dimensionsCm: '205 × 91 × 78 cm',
    refImageUrl: '/ikea-thumbs/ikea-landskrona-sofa.jpg',
    signatureDetailsTr: [
      'Düğme kapitoneli sırt minderleri',
      'Net geometrik kolçak & modern siluet',
      'İnce konik meşe/metal ayaklar',
    ],
    vrayMaterialSpecEn:
      'IKEA LANDSKRONA mid-century modern 3-seater sofa (205x91x78cm): clean rectilinear silhouette, thin tailored armrests, button-tufted backrest cushions and smooth box seat cushions in refined matte woven fabric or supple leather, elevated on slim angled solid wood or brushed chrome legs.',
  },
  'ikea-uppland-sofa': {
    productId: 'ikea-uppland-sofa',
    name: 'UPPLAND / EKTORP 3’lü Beyaz Kanepe',
    categoryTr: 'Kanepe',
    dimensionsCm: '220 × 93 × 91 cm',
    refImageUrl: '/ikea-thumbs/ikea-uppland-sofa.jpg',
    signatureDetailsTr: [
      'Klasik yumuşak yuvarlatılmış kolçaklar',
      'Etekli doğal beyaz pamuk-keten kılıf',
      'Derin konforlu üçlü sırt minderleri',
    ],
    vrayMaterialSpecEn:
      'IKEA UPPLAND / EKTORP classic coastal 3-seater sofa (220x93x91cm): soft rolled armrests, tailored floor-length pleated slipcover skirt in natural matte off-white cotton-linen weave with realistic natural fabric folds, plush deep seat and reversible back cushions.',
  },
  'ikea-morabo-chaise': {
    productId: 'ikea-morabo-chaise',
    name: 'LANDSKRONA Uzanma Koltuklu L-Kanepe',
    categoryTr: 'Kanepe',
    dimensionsCm: '281 × 157 × 78 cm',
    refImageUrl: '/ikea-thumbs/ikea-morabo-chaise.jpg',
    signatureDetailsTr: [
      'Geniş uzanma modüllü L-kanepe formu',
      'Kapitoneli sırt & ince İskandinav ayaklar',
    ],
    vrayMaterialSpecEn:
      'IKEA LANDSKRONA / MORABO L-shaped 3-seater sofa with chaise longue (281x157x78cm): clean mid-century tailoring, subtle tufted backrest cushions, crisp piped seams, elevated on slim tapered wood/metal legs.',
  },
  'ikea-kivik-sofa': {
    productId: 'ikea-kivik-sofa',
    name: 'KIVIK 3’lü Kanepe',
    categoryTr: 'Kanepe',
    dimensionsCm: '229 × 94 × 85 cm',
    refImageUrl: '/ikea-thumbs/ikea-kivik-sofa.jpg',
    signatureDetailsTr: [
      'Geniş alçak blok kolçaklar',
      'Derin yüksek konforlu minderler',
      'Mat dokulu İskandinav döşemelik kumaş',
    ],
    vrayMaterialSpecEn:
      'IKEA KIVIK deep contemporary 3-seater sofa (229x94x85cm): signature wide low padded block armrests, generous deep memory-foam seat cushions and plush back pillows upholstered in matte textured Scandinavian woven fabric.',
  },
  'ikea-friheten-corner': {
    productId: 'ikea-friheten-corner',
    name: 'FRIHETEN Köşe Yataklı L-Kanepe',
    categoryTr: 'Kanepe',
    dimensionsCm: '231 × 156 × 93 cm',
    refImageUrl: '/ikea-thumbs/ikea-friheten-corner.jpg',
    signatureDetailsTr: [
      'Kompakt yataklı L-köşe koltuk',
      '3 büyük serbest sırt yastığı',
      'Dokulu dayanıklı keten/polyester kumaş',
    ],
    vrayMaterialSpecEn:
      'IKEA FRIHETEN corner sleeper L-sofa (231x156x93cm): compact architectural L-shaped base with integrated pull-out bed seam, three loose voluminous square back cushions, crisp matte heathered woven upholstery.',
  },
  'ikea-strandmon-chair': {
    productId: 'ikea-strandmon-chair',
    name: 'STRANDMON Kulaklı Berjer',
    categoryTr: 'Berjer',
    dimensionsCm: '81 × 97 × 101 cm',
    refImageUrl: '/ikea-thumbs/ikea-strandmon-chair.jpg',
    signatureDetailsTr: [
      'Yüksek kulaklı klasik berjer sırtlığı',
      'Düğme kapitoneli sırt & yuvarlak kolçak',
      'Koyu cilalı torna ahşap ayaklar',
    ],
    vrayMaterialSpecEn:
      'IKEA STRANDMON classic high-back wingback armchair (81x97x101cm): iconic sculpted side wings, deep button-tufted high backrest, rolled arms, plush seat cushion in rich matte woven fabric/velvet, dark stained turned wooden legs.',
  },
  'ph-armchair-modern': {
    productId: 'ph-armchair-modern',
    name: 'NORDIC Keten & Meşe Tekli Koltuk',
    categoryTr: 'Berjer',
    dimensionsCm: '82 × 99 × 102 cm',
    signatureDetailsTr: [
      'Doğal mat keten döşeme minderler',
      'Açık meşe masif İskandinav iskelet',
    ],
    vrayMaterialSpecEn:
      'Nordic solid natural oak & woven linen lounge armchair (82x99x102cm): exposed satin-oiled light Scandinavian oak wooden frame with clean joinery, thick tailored natural warm-beige linen seat and angled backrest cushions.',
  },
  'ph-chair-lounge': {
    productId: 'ph-chair-lounge',
    name: 'OSLO Deri & Masif Dinlenme Koltuğu',
    categoryTr: 'Berjer',
    dimensionsCm: '101 × 119 × 117 cm',
    signatureDetailsTr: [
      'Dolgun doğal konyak/siyah deri döşeme',
      'Masif kavisli ahşap kabuk gövde',
    ],
    vrayMaterialSpecEn:
      'OSLO luxury mid-century leather & molded walnut/oak lounge chair (101x119x117cm): bent wood veneer shell with warm satin wood grain, supple full-grain leather tufted cushions with subtle specular sheen and natural crease highlights.',
  },
  'ph-ottoman': {
    productId: 'ph-ottoman',
    name: 'OSLO Kare Dokuma Puf',
    categoryTr: 'Berjer',
    dimensionsCm: '89 × 62 × 62 cm',
    signatureDetailsTr: [
      'Dokuma kumaş kaplı geniş kare puf',
      'Sade ahşap/metal alçak ayak profili',
    ],
    vrayMaterialSpecEn:
      'OSLO tailored rectangular upholstered ottoman pouf (89x62x62cm): crisp piped edges, tactile heavy woven bouclé/linen fabric upholstery, slender recessed dark wood legs.',
  },
  'ikea-lisabo-table': {
    productId: 'ikea-lisabo-table',
    name: 'LISABO Masif Meşe Yemek Masası',
    categoryTr: 'Masa',
    dimensionsCm: '140 × 78 × 74 cm',
    refImageUrl: '/ikea-thumbs/ikea-lisabo-table.jpg',
    signatureDetailsTr: [
      'Doğal dişbudak/meşe kaplama mat tabla',
      'Yumuşak pahlı kenar & ince konik ayaklar',
    ],
    vrayMaterialSpecEn:
      'IKEA LISABO Scandinavian ash/oak veneer dining table (140x78x74cm): ultra-matte natural blonde wood grain tabletop with soft beveled perimeter edge and slender splayed solid birch/oak legs.',
  },
  'ikea-stockholm-coffee': {
    productId: 'ikea-stockholm-coffee',
    name: 'STOCKHOLM Ceviz Orta Sehpa',
    categoryTr: 'Sehpa',
    dimensionsCm: '180 × 59 × 40 cm',
    refImageUrl: '/ikea-thumbs/ikea-stockholm-coffee.jpg',
    signatureDetailsTr: [
      'Uzun oval formlu doğal ceviz tabla',
      'Alt çıtalı dergi/kitap rafı',
      'Zarif konik ceviz ayaklar',
    ],
    vrayMaterialSpecEn:
      'IKEA STOCKHOLM iconic surfboard oval walnut veneer coffee table (180x59x40cm): warm satin-matte American walnut wood grain oval top, lower slatted magazine shelf, tapered round walnut legs.',
  },
  'ikea-alex-desk': {
    productId: 'ikea-alex-desk',
    name: 'ALEX Çekmeceli Çalışma Masası',
    categoryTr: 'Masa',
    dimensionsCm: '131 × 58 × 76 cm',
    refImageUrl: '/ikea-thumbs/ikea-alex-desk.jpg',
    signatureDetailsTr: [
      'Minimalist düz çalışma tablası & entegre çekmeceler',
      'İnce mat metal yan ayak çerçeveleri',
    ],
    vrayMaterialSpecEn:
      'IKEA ALEX minimalist home-office desk (131x58x76cm): smooth matte satin white/anthracite laminated desktop with two flush integrated handle-cutout drawers and crisp powder-coated steel side trestle legs.',
  },
  'ikea-odger-chair': {
    productId: 'ikea-odger-chair',
    name: 'ODGER Antrasit Sandalye',
    categoryTr: 'Sandalye',
    dimensionsCm: '45 × 51 × 80 cm',
    refImageUrl: '/ikea-thumbs/ikea-odger-chair.jpg',
    signatureDetailsTr: [
      'Kalıplı mat antrasit ahşap-polimer kabuk',
      'Organik kavisli ergonomik sırt',
    ],
    vrayMaterialSpecEn:
      'IKEA ODGER sculpted matte charcoal-anthracite dining chair (45x51x80cm): molded wood-plastic composite shell with tactile matte micro-grain finish, smooth rounded cup seat and gently flared integral legs.',
  },
  'ph-table-coffee': {
    productId: 'ph-table-coffee',
    name: 'ZEN Cam & Masif Meşe Orta Sehpa',
    categoryTr: 'Sehpa',
    dimensionsCm: '120 × 120 × 37 cm',
    signatureDetailsTr: [
      'Temperli şeffaf/füme cam kare üst tabla',
      'Mimarî masif meşe alt konstrüksiyon',
    ],
    vrayMaterialSpecEn:
      'ZEN architectural square glass & solid oak coffee table (120x120x37cm): thick beveled clear tempered glass tabletop with crisp physical refractions and specular reflections, supported by an interlocking sculptural solid oak wooden base.',
  },
  'ikea-hemnes-tv': {
    productId: 'ikea-hemnes-tv',
    name: 'HEMNES TV Ünitesi',
    categoryTr: 'TV Ünitesi',
    dimensionsCm: '148 × 49 × 57 cm',
    signatureDetailsTr: [
      'Masif çam gövde & sıcak ahşap üst tabla',
      '3 açık medya bölmesi + 3 klasik çekmece',
    ],
    vrayMaterialSpecEn:
      'IKEA HEMNES classic solid pine TV bench (148x49x57cm): satin-painted crisp wood body with warm natural stained wood top panel, three open media cubbies above three paneled drawers with dark bronze knobs.',
  },
  'ikea-billy-bookcase': {
    productId: 'ikea-billy-bookcase',
    name: 'BILLY Kitaplık',
    categoryTr: 'Kitaplık',
    dimensionsCm: '80 × 28 × 205 cm',
    refImageUrl: '/ikea-thumbs/ikea-billy-bookcase.jpg',
    signatureDetailsTr: [
      'Yüksek 6 raflı ince mimari kitaplık',
      'Mat lake / ahşap kaplama gövde',
    ],
    vrayMaterialSpecEn:
      'IKEA BILLY tall architectural bookcase (80x28x205cm): crisp matte satin white or oak veneer shelving unit with 6 evenly spaced shelves, recessed plinth toe-kick, clean rectilinear framing.',
  },
  'ikea-kallax-shelf': {
    productId: 'ikea-kallax-shelf',
    name: 'KALLAX 8 Bölmeli Raf Ünitesi',
    categoryTr: 'Raf',
    dimensionsCm: '77 × 40 × 147 cm',
    refImageUrl: '/ikea-thumbs/ikea-kallax-shelf.jpg',
    signatureDetailsTr: [
      'Kalın çerçeveli 2×4 simetrik küp bölmeler',
      'Mat modern laminat yüzey',
    ],
    vrayMaterialSpecEn:
      'IKEA KALLAX 8-cube shelving unit (77x40x147cm): bold thick outer frame surrounding 8 crisp symmetric square cubbies in smooth satin matte finish.',
  },
  'ikea-brimnes-bed': {
    productId: 'ikea-brimnes-bed',
    name: 'BRIMNES Çekmeceli Çift Kişilik Karyola',
    categoryTr: 'Yatak',
    dimensionsCm: '151 × 205 × 47 cm',
    refImageUrl: '/ikea-thumbs/ikea-brimnes-bed.jpg',
    signatureDetailsTr: [
      'Altı çekmeceli modern çift kişilik karyola',
      'Temiz mat beyaz/antrasit kasa & yumuşak nevresim',
    ],
    vrayMaterialSpecEn:
      'IKEA BRIMNES double storage bed frame (151x205x47cm): clean modern matte frame with 4 recessed under-bed storage drawers, dressed with crisp natural linen bedding, layered throw blanket, and plump hotel pillows.',
  },
};

const HERO_SALON_IDS = new Set([
  'hazeran-gri-kadife-kanepe',
  'piliseli-fume-kadife-berjer',
  'ceviz-cerceveli-krem-piliseli-kanepe',
]);

/** Returns all memorized catalog entries (built-in 22 + any dynamically added custom/RunPod catalog products). */
export function getAllCatalogMemoryEntries(catalogProducts: Product[] = PRODUCTS): ProductMemoryEntry[] {
  const map = new Map<string, ProductMemoryEntry>();
  for (const entry of Object.values(PRODUCT_RENDER_MEMORY)) {
    map.set(entry.productId, entry);
  }
  for (const prod of catalogProducts) {
    if (map.has(prod.id)) continue;
    map.set(prod.id, {
      productId: prod.id,
      name: prod.name,
      categoryTr: prod.category || 'Özel Ürün',
      dimensionsCm: prod.dimensionsCm || 'Özel Ölçü',
      refImageUrl: prod.thumbUrl,
      signatureDetailsTr: [
        `${prod.category || 'Özel 3B Katalog Ürünü'} (${prod.dimensionsCm || '1:1 Ölçek'})`,
        prod.cloudStored ? 'Bulut 3B PBR Katalog Modeli' : 'Özel 3B PBR Model',
      ],
      vrayMaterialSpecEn: `Custom catalog ${prod.category || 'furniture piece'} "${prod.name}" (${prod.dimensionsCm || '1:1 scale'}): preserve its exact 3D silhouette, proportions, upholstery/wood/metal colors and surface details from the 3D viewport and attached product reference photo with photorealistic V-Ray PBR material quality.`,
    });
  }
  return Array.from(map.values());
}

function describeObjectPosition(
  obj: ArchPlacedObject,
  roomCenterX: number,
  roomCenterZ: number,
  roomW: number,
  roomD: number
): { tr: string; en: string } {
  const dx = obj.x - roomCenterX;
  const dz = obj.z - roomCenterZ;
  const nx = roomW > 0.1 ? dx / (roomW * 0.5) : 0;
  const nz = roomD > 0.1 ? dz / (roomD * 0.5) : 0;

  const hTr = nx < -0.28 ? 'sol tarafta' : nx > 0.28 ? 'sağ tarafta' : 'orta aksta';
  const vTr = nz < -0.28 ? 'arka duvar önünde' : nz > 0.28 ? 'ön bölümde' : 'orta hatta';
  const hEn = nx < -0.28 ? 'left side' : nx > 0.28 ? 'right side' : 'center axis';
  const vEn = nz < -0.28 ? 'near back wall' : nz > 0.28 ? 'foreground zone' : 'mid-room';

  if (Math.abs(nx) < 0.28 && Math.abs(nz) < 0.28) {
    return { tr: 'Odanın merkezinde', en: 'center of room' };
  }
  if (Math.abs(nx) < 0.3 && nz < -0.35) {
    return { tr: 'Arka köşe / orta arka eksende', en: 'back corner / rear center' };
  }
  return { tr: `${hTr}, ${vTr}`, en: `${hEn}, ${vEn}` };
}

function resolveObjectMemory(
  obj: ArchPlacedObject,
  catalogMap: Map<string, Product>
): ProductMemoryEntry {
  const pid = obj.productRef?.id || '';
  if (pid && PRODUCT_RENDER_MEMORY[pid]) {
    return PRODUCT_RENDER_MEMORY[pid];
  }
  // Match by glbUrl slug if productRef is absent
  if (obj.glbUrl) {
    const slug = obj.glbUrl.split('/').pop()?.replace(/\.glb$/i, '') || '';
    if (slug && PRODUCT_RENDER_MEMORY[slug]) {
      return PRODUCT_RENDER_MEMORY[slug];
    }
  }
  const prod = obj.productRef || (pid ? catalogMap.get(pid) : undefined);
  const dimsText =
    obj.dimensionsCm ||
    `${Math.round((obj.widthM || 1) * 100)} × ${Math.round((obj.depthM || 0.8) * 100)} × ${Math.round((obj.heightM || 0.8) * 100)} cm`;
  const customHex = obj.tintHex || obj.parametricColorHex || '';

  if (prod) {
    return {
      productId: prod.id,
      name: prod.name,
      categoryTr: prod.category || obj.category || 'Katalog Ürünü',
      dimensionsCm: prod.dimensionsCm || dimsText,
      refImageUrl: prod.thumbUrl || obj.thumbUrl,
      signatureDetailsTr: [
        `${prod.category || 'Katalog'} · ${prod.dimensionsCm || dimsText}`,
        obj.materialBrandLabel
          ? `Malzeme: ${obj.materialBrandLabel}`
          : customHex
          ? `Seçili renk tonu: ${customHex}`
          : 'Orijinal katalog dokusu',
      ],
      vrayMaterialSpecEn: `Catalog furniture "${prod.name}" (${prod.dimensionsCm || dimsText})${obj.materialBrandLabel ? ` in ${obj.materialBrandLabel}` : customHex ? ` finished in color ${customHex}` : ''}: render with photorealistic V-Ray materials matching its exact 3D form and reference thumbnail.`,
    };
  }

  // Parametric / built-in architectural furniture object fallback
  const colorNote = obj.materialBrandLabel
    ? ` finished in ${obj.materialBrandLabel}${customHex ? ` (${customHex})` : ''}`
    : customHex
    ? ` in ${customHex}`
    : '';
  return {
    productId: obj.id,
    name: obj.name || 'Mimari Mobilya',
    categoryTr: obj.category || (obj.parametricKind ? 'Mimari Modül' : 'Mobilya'),
    dimensionsCm: dimsText,
    refImageUrl: obj.thumbUrl,
    signatureDetailsTr: [
      dimsText,
      obj.materialBrandLabel || (customHex ? `Renk: ${customHex}` : 'Sahne materyali'),
    ],
    vrayMaterialSpecEn: `Architectural furniture piece "${obj.name || obj.parametricKind || 'furniture'}" (${dimsText})${colorNote}: upgrade to photorealistic V-Ray physical materials, micro-bevels, fabric/wood grain, and soft contact shadows while preserving exact 3D placement and scale.`,
  };
}

/** Browser-side helper: loads a local public image URL and compresses to a crisp compact JPEG data URL for Gemini multimodal input. */
export async function loadProductRefDataUrl(
  url: string,
  maxDim = 768,
  quality = 0.85
): Promise<string | undefined> {
  if (!url) return undefined;
  if (url.startsWith('data:image/')) return url;
  if (typeof window === 'undefined' || typeof Image === 'undefined') return undefined;

  return new Promise<string | undefined>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(undefined), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const w0 = img.naturalWidth || img.width || 512;
        const h0 = img.naturalHeight || img.height || 512;
        const scale = Math.min(1, maxDim / Math.max(w0, h0));
        const cw = Math.max(64, Math.round(w0 * scale));
        const ch = Math.max(64, Math.round(h0 * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(undefined);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cw, ch);
        ctx.drawImage(img, 0, 0, cw, ch);
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(undefined);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(undefined);
    };
    img.src = url;
  });
}

/**
 * Collects all placed products in the active room (or entire apartment if roomId === 'current' / 'all'),
 * enriches each with exact catalog V-Ray material memory, spatial placement, and (optionally)
 * compressed base64 studio reference images (capped at max 4 unique hero/catalog references to keep payloads fast).
 */
export async function collectRoomProductMemory(
  project: ArchRoomProject,
  catalogProducts: Product[] = PRODUCTS,
  roomId: string = 'current',
  attachReferenceImages = true
): Promise<RoomProductMemoryItem[]> {
  const catalogMap = new Map<string, Product>();
  for (const p of PRODUCTS) catalogMap.set(p.id, p);
  for (const p of catalogProducts) catalogMap.set(p.id, p);

  // Determine target room bounds for filtering & relative position descriptions
  let centerX = 0;
  let centerZ = 0;
  let roomW = project.widthM || 5.6;
  let roomD = project.depthM || 5.0;
  let objects = project.objects || [];

  if (roomId && roomId !== 'current' && roomId !== 'all') {
    if (roomId === 'main') {
      const halfW = roomW * 0.5 + 0.25;
      const halfD = roomD * 0.5 + 0.25;
      objects = objects.filter((o) => Math.abs(o.x) <= halfW && Math.abs(o.z) <= halfD);
    } else {
      const adj = (project.adjacentRooms || []).find((r) => r.id === roomId);
      if (adj) {
        centerX = adj.centerXM;
        centerZ = adj.centerZM;
        roomW = adj.widthM;
        roomD = adj.depthM;
        const halfW = roomW * 0.5 + 0.25;
        const halfD = roomD * 0.5 + 0.25;
        objects = objects.filter(
          (o) => Math.abs(o.x - centerX) <= halfW && Math.abs(o.z - centerZ) <= halfD
        );
      }
    }
  }

  // Sort hero salon pieces & catalog GLBs first so they always get priority for multimodal image slots
  const items: RoomProductMemoryItem[] = objects.map((obj) => {
    const mem = resolveObjectMemory(obj, catalogMap);
    const posNote = describeObjectPosition(obj, centerX, centerZ, roomW, roomD);
    const customHex = obj.tintHex || obj.parametricColorHex;
    const colorOverrideEn =
      customHex && !HERO_SALON_IDS.has(mem.productId)
        ? ` Note: user customized its finish tint to ${customHex}.`
        : '';
    return {
      id: obj.id,
      productId: mem.productId,
      name: obj.name || mem.name,
      categoryTr: mem.categoryTr,
      dimensionsCm: mem.dimensionsCm,
      positionNoteTr: posNote.tr,
      positionNoteEn: posNote.en,
      refImageUrl: mem.refImageUrl,
      signatureDetailsTr: mem.signatureDetailsTr,
      materialSpecEn: `${mem.vrayMaterialSpecEn}${colorOverrideEn}`,
      isHeroSalonPiece: HERO_SALON_IDS.has(mem.productId),
    };
  });

  if (!attachReferenceImages || items.length === 0) {
    return items;
  }

  // Deduplicate studio reference URLs (prioritize hero salon pieces, then catalog pieces with ref images, max 4 images total)
  const prioritized = [...items].sort((a, b) => {
    if (a.isHeroSalonPiece !== b.isHeroSalonPiece) return a.isHeroSalonPiece ? -1 : 1;
    if (Boolean(a.refImageUrl) !== Boolean(b.refImageUrl)) return a.refImageUrl ? -1 : 1;
    return 0;
  });

  const uniqueUrls: string[] = [];
  for (const item of prioritized) {
    if (item.refImageUrl && !uniqueUrls.includes(item.refImageUrl) && uniqueUrls.length < 4) {
      uniqueUrls.push(item.refImageUrl);
    }
  }

  const loadedMap = new Map<string, string>();
  await Promise.all(
    uniqueUrls.map(async (u) => {
      const dataUrl = await loadProductRefDataUrl(u, 768, 0.85);
      if (dataUrl) loadedMap.set(u, dataUrl);
    })
  );

  // Attach each unique reference data URL once (on the first matching placed item) so Gemini gets clean 1-to-1 labels
  const attachedUrlOnce = new Set<string>();
  return items.map((item) => {
    if (item.refImageUrl && loadedMap.has(item.refImageUrl) && !attachedUrlOnce.has(item.refImageUrl)) {
      attachedUrlOnce.add(item.refImageUrl);
      return { ...item, refImageDataUrl: loadedMap.get(item.refImageUrl) };
    }
    return item;
  });
}

/** Builds a dense, readable English V-Ray specification block for every placed product (also works as backward-compatible fallback text). */
export function buildProductMemoryTextBlock(items: RoomProductMemoryItem[]): string {
  if (!items.length) return '';
  return items
    .slice(0, 14)
    .map(
      (it, idx) =>
        `[ITEM ${idx + 1}: ${it.name} | ${it.dimensionsCm} | Placement: ${it.positionNoteEn}] ${it.materialSpecEn}`
    )
    .join('\n');
}
