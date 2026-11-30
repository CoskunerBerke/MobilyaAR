import React, { Suspense, lazy, useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRight,
  ArrowUpRight,
  Box,
  Camera,
  Check,
  Copy,
  Download,
  Loader2,
  Plus,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PRODUCTS, findProduct, resolveStaticUsdzUrl, type Product } from './lib/products';
import { buildShareUrl, getPublicOrigin } from './lib/server';
import type { DemoStudioPresetId } from './lib/demoRooms';
import {
  getMembershipState,
  recordGeneratedProduct3D,
  type ActiveAiEngine,
  type MembershipState,
} from './lib/membership';
import {
  fetchProduct3DConfig,
  generateFurniture3DServerless,
  type Product3DServerConfig,
} from './lib/product3dClient';
import {
  deleteCloudProduct,
  fetchCloudCatalog,
  fetchCloudProductById,
  fetchStorageConfig,
  getSavedStoragePin,
  loadLocalCustomCatalog,
  registerPreUploadedR2Product,
  saveProductToCloudStorage,
  type CloudStorageConfig,
} from './lib/storageClient';
import { LiveRoom3DHero } from './components/LiveRoom3DHero';

// Lazy-load ProductPage (+ @google/model-viewer & RoomPlanner3D) so landing page loads ultra-fast on phones, iPads & Smart TVs!
const ProductPage = lazy(() =>
  import('./components/ProductPage').then((m) => ({ default: m.ProductPage }))
);

function preprocessPhotoFor3D(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 1024;
        const c = document.createElement('canvas');
        c.width = size;
        c.height = size;
        const ctx = c.getContext('2d');
        if (!ctx) {
          resolve(reader.result as string);
          return;
        }
        ctx.fillStyle = '#f5f4f0';
        ctx.fillRect(0, 0, size, size);
        const pad = Math.round(size * 0.04);
        const avail = size - pad * 2;
        const sc = Math.min(avail / img.width, avail / img.height);
        const dw = Math.round(img.width * sc);
        const dh = Math.round(img.height * sc);
        ctx.drawImage(img, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
        resolve(c.toDataURL('image/jpeg', 0.9));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function getOrientationGuide(dimensionsCm: string): 'landscape' | 'portrait' {
  const m = dimensionsCm.match(/(\d+(?:[.,]\d+)?)/);
  const w = m ? parseFloat(m[1].replace(',', '.')) : 120;
  return Number.isFinite(w) && w >= 135 ? 'landscape' : 'portrait';
}

const EDITORIAL_THUMB_IDS = new Set([
  'hasagac-lilac-sandalye',
  'ikea-landskrona-sofa',
  'ikea-uppland-sofa',
  'ikea-morabo-chaise',
  'ikea-kivik-sofa',
  'ikea-friheten-corner',
  'ikea-strandmon-chair',
  'ikea-lisabo-table',
  'ikea-stockholm-coffee',
]);

const SECTOR_REVIEWS = [
  {
    name: 'Kerem Yalçın',
    role: 'Mobilya Üreticisi · İnegöl',
    quote:
      'Müşteri mağazada beğendiği köşe takımının QR kodunu okutup akşam kendi salonunda telefon kamerasıyla gerçek boyutunda gördüğünde karar süresi yarı yarıya kısaldı.',
  },
  {
    name: 'Selin Demirtaş',
    role: 'İç Mimar · Modoko',
    quote:
      'Müşteriye evinin duvar boyasını, parkesini ve yeni koltuklarını tek ekranda gösterebilmek hem sunum süremizi dakikalara indirdi hem de yanlış renk riskini tamamen bitirdi.',
  },
  {
    name: 'Hakan Karaca',
    role: 'Mağaza Yöneticisi · Masko',
    quote:
      'Telefonuna hiçbir uygulama indirmesi gerekmediği için müşterilerimiz internet sitemizden tek dokunuşla ürünü kendi odasında görüyor. Yanlış ölçü kaynaklı iadelerimiz ciddi oranda düştü.',
  },
  {
    name: 'Burcu Arslan',
    role: 'Mağaza Direktörü · Ankara Siteler',
    quote:
      'Yeni koleksiyonumuzun yalnızca ürün fotoğraflarını yükleyip tüm mağaza etiketlerine müşterilerin evinde deneyebileceği QR kodları saniyeler içinde hazırladık.',
  },
  {
    name: 'Mert Özkan',
    role: 'Satış Sorumlusu · Kayseri',
    quote:
      'Yurt içi ve yurt dışı bayilerimizle yaptığımız görüşmelerde müşteriler koltuk ve masalarımızı ofislerinde kamerayla yere yerleştirip gerçek ölçüsünü anında test ediyor.',
  },
  {
    name: 'Deniz Aksoy',
    role: 'Tasarım Ofisi Kurucusu · İzmir',
    quote:
      'Müşterinin gerçek salon ölçülerini girip koltuk, sehpa ve TV ünitesini yan yana dizip bitmiş fotoğraf gibi göstermek satış masasında hemen sonuç veriyor.',
  },
];

type ActiveViewState = {
  product: Product;
  mode: 'preview' | 'ar' | 'planner';
  studioPreset?: DemoStudioPresetId;
  colorHex?: string;
};

export function App() {
  const [products, setProducts] = useState<Product[]>(PRODUCTS);
  const [stageProductId, setStageProductId] = useState<string>('hasagac-lilac-sandalye');
  const [stageBackdrop, setStageBackdrop] = useState<'gallery' | 'obsidian'>('gallery');

  const [activeState, setActiveState] = useState<ActiveViewState | null>(() => {
    const q = new URLSearchParams(window.location.search);
    const glb = q.get('glb');
    const urun = q.get('urun') || q.get('product');
    const mod = q.get('mod') || q.get('mode');
    const oda = q.get('oda');
    const renk = q.get('renk') || undefined;
    const w = Number(q.get('w') || 0);
    const d = Number(q.get('d') || 0);
    const h = Number(q.get('h') || 0);

    const startMode: 'preview' | 'ar' | 'planner' =
      mod === 'planner' || mod === 'studio'
        ? 'planner'
        : mod === 'ar'
        ? 'ar'
        : 'preview';
    const studioPreset = oda === 'living' || oda === 'bedroom' || oda === 'grand' ? oda : undefined;

    if (glb) {
      return {
        product: {
          id: urun || 'custom-ar',
          name: q.get('name') || 'Mağaza Ürünü',
          category: 'Özel Üretim',
          dimensionsCm: q.get('dim') || (w && d && h ? `${w} × ${d} × ${h} cm` : '1:1 Ölçü'),
          glbUrl: glb,
          remoteGlbUrl: glb,
          dimsTargetCm: w > 1 && d > 1 && h > 1 ? { w, d, h } : undefined,
          source: 'ozel-cad',
        },
        mode: startMode === 'preview' ? 'ar' : startMode,
        studioPreset,
        colorHex: renk,
      };
    }
    const found = findProduct(urun);
    if (found) {
      return {
        product: found,
        mode: startMode,
        studioPreset,
        colorHex: renk,
      };
    }
    // Eğer ?urun=<bulut-id> geldiyse yerleşik katalogda olmayabilir; alttaki bulut sorgusu onu açacak!
    if (!urun && (mod === 'ar' || mod === 'planner' || mod === 'studio')) {
      return {
        product: PRODUCTS[0],
        mode: startMode,
        studioPreset,
        colorHex: renk,
      };
    }
    return null;
  });
  const [resolvingCloudLink, setResolvingCloudLink] = useState<boolean>(() => {
    const q = new URLSearchParams(window.location.search);
    const urun = q.get('urun');
    const glb = q.get('glb');
    return Boolean(urun && !glb && !findProduct(urun));
  });

  const [qrFor, setQrFor] = useState<Product | null>(null);
  const [qrMode, setQrMode] = useState<'ar' | 'planner'>('ar');
  const [showBuilder, setShowBuilder] = useState(false);
  const [builderTab, setBuilderTab] = useState<'ai' | 'cad'>('ai');
  const [filterTab, setFilterTab] = useState<
    'all' | 'seating' | 'table-chair' | 'storage-bed' | 'custom'
  >('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showAllCatalog, setShowAllCatalog] = useState(false);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [showcaseTab, setShowcaseTab] = useState<'compare' | 'kitchen' | 'bedroom' | 'product3d'>('compare');
  const [showcaseSplitPct, setShowcaseSplitPct] = useState(50);

  // Kurumsal Demo Talep Formu
  const [demoCompany, setDemoCompany] = useState('');
  const [demoContact, setDemoContact] = useState('');
  const [demoNote, setDemoNote] = useState('');
  const [demoSubmitted, setDemoSubmitted] = useState(false);

  // Dahili 3B Motor & Kalıcı Dosya Deposu Ayarları
  const [memberState, setMemberState] = useState<MembershipState>(() => getMembershipState());
  const [server3dCfg, setServer3dCfg] = useState<Product3DServerConfig>({
    falConfigured: false,
    runpod3dConfigured: false,
    defaultRunpodTier: 'RTX4090',
  });
  const [storageCfg, setStorageCfg] = useState<CloudStorageConfig>({
    configured: false,
    provider: 'none',
    providerLabel: 'Bağlı Değil (Geçici Oturum)',
    publicBaseUrl: '',
    requiresPin: false,
    maxDirectUploadMb: 3.5,
  });
  const [cfgAdminPin, setCfgAdminPin] = useState<string>(() => getSavedStoragePin());

  // CAD & AI 3B Ürün Oluşturucu
  const [cadFile, setCadFile] = useState<File | null>(null);
  const [cadWidthCm, setCadWidthCm] = useState('');
  const [cadZUp, setCadZUp] = useState(false);

  const [aiEngineChoice, setAiEngineChoice] = useState<ActiveAiEngine>(
    () => getMembershipState().preferredAiEngine
  );
  const [slots, setSlots] = useState<{
    front: string | null;
    back: string | null;
    left: string | null;
    right: string | null;
  }>({ front: null, back: null, left: null, right: null });
  const [newName, setNewName] = useState('');
  const [newW, setNewW] = useState('210');
  const [newD, setNewD] = useState('92');
  const [newH, setNewH] = useState('82');
  const [generating, setGenerating] = useState(false);
  const [genMsg, setGenMsg] = useState<string | null>(null);
  const [generatedGlb, setGeneratedGlb] = useState<{ url: string; filename: string } | null>(null);

  // Açılışta yerel kaydedilen 2K PBR ürünleri + kalıcı bulut ürünlerini (R2 / Blob) yükle ve varsa ?urun=<bulut-id> QR linkini aç
  useEffect(() => {
    const localSaved = loadLocalCustomCatalog();
    if (localSaved.length > 0) {
      setProducts((prev) => {
        const seen = new Set(localSaved.map((p) => p.id));
        return [...localSaved, ...prev.filter((p) => !seen.has(p.id))];
      });
    }
    let cancelled = false;
    fetchStorageConfig().then((cfg) => {
      if (!cancelled) setStorageCfg(cfg);
    });
    fetchCloudCatalog().then((cloudList) => {
      if (cancelled || cloudList.length === 0) return;
      setProducts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        const extraCloud = cloudList.filter((c) => c.id !== 'hasagac-lilac-sandalye' && !seen.has(c.id));
        // Keep curated showroom catalog cleanly first; append cloud-uploaded custom items after (and highlight in "Özel Üretim")
        return [...prev, ...extraCloud];
      });
    });

    const q = new URLSearchParams(window.location.search);
    const urun = q.get('urun');
    const glb = q.get('glb');
    if (urun && !glb && !findProduct(urun)) {
      const mod = q.get('mod');
      const oda = q.get('oda');
      const renk = q.get('renk') || undefined;
      const startMode: 'preview' | 'ar' | 'planner' =
        mod === 'planner' || mod === 'studio'
          ? 'planner'
          : mod === 'ar'
          ? 'ar'
          : 'preview';
      const studioPreset =
        oda === 'living' || oda === 'bedroom' || oda === 'grand' ? oda : undefined;

      fetchCloudProductById(urun)
        .then((foundCloud) => {
          if (cancelled) return;
          if (foundCloud) {
            setProducts((prev) => [
              foundCloud,
              ...prev.filter((p) => p.id !== foundCloud.id),
            ]);
            setActiveState({
              product: foundCloud,
              mode: startMode,
              studioPreset,
              colorHex: renk,
            });
          } else if (mod === 'ar' || mod === 'planner' || mod === 'studio') {
            setActiveState({
              product: PRODUCTS[0],
              mode: startMode,
              studioPreset,
              colorHex: renk,
            });
          }
        })
        .finally(() => {
          if (!cancelled) setResolvingCloudLink(false);
        });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const st = getMembershipState();
    setMemberState(st);
    setAiEngineChoice(st.preferredAiEngine);
    setCfgAdminPin(getSavedStoragePin());
    fetchProduct3DConfig().then(setServer3dCfg);
    fetchStorageConfig().then(setStorageCfg);
  }, [showBuilder]);

  useEffect(() => {
    if (showcaseTab === 'product3d') {
      void import('@google/model-viewer');
    }
  }, [showcaseTab]);

  useEffect(() => {
    if (activeState || resolvingCloudLink) return;
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.arch-reveal'));
    if (nodes.length === 0) return;
    if (typeof IntersectionObserver === 'undefined') {
      nodes.forEach((n) => n.classList.add('arch-reveal-in'));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('arch-reveal-in');
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -36px 0px' }
    );
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [activeState, resolvingCloudLink]);

  useEffect(() => {
    if (resolvingCloudLink) return;
    if (!activeState) {
      if (window.location.search) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      return;
    }
    const share = buildShareUrl({
      productId: activeState.product.id,
      glbUrl: activeState.product.glbUrl,
      remoteGlbUrl: activeState.product.remoteGlbUrl,
      cloudStored: activeState.product.cloudStored,
      productName: activeState.product.name,
      dimensionsCm: activeState.product.dimensionsCm,
      dimsTargetCm: activeState.product.dimsTargetCm,
      mode: activeState.mode,
      oda: activeState.studioPreset,
      colorHex: activeState.colorHex,
    });
    const nextSearch = new URL(share).search;
    if (window.location.search !== nextSearch) {
      window.history.replaceState({}, '', `${window.location.pathname}${nextSearch}`);
    }
  }, [activeState, resolvingCloudLink]);

  const qrUrl = (p: Product, mode: 'ar' | 'planner' = 'ar') =>
    buildShareUrl({
      productId: p.id,
      glbUrl: p.glbUrl,
      remoteGlbUrl: p.remoteGlbUrl,
      cloudStored: p.cloudStored,
      productName: p.name,
      dimensionsCm: p.dimensionsCm,
      dimsTargetCm: p.dimsTargetCm,
      mode,
    });

  const falReady = server3dCfg.falConfigured || Boolean(memberState.falApiKey);
  const runpod3dReady =
    server3dCfg.runpod3dConfigured ||
    Boolean(memberState.runpod3dEndpointId && memberState.runpodApiKey);
  const selectedAiReady = aiEngineChoice === 'runpod' ? runpod3dReady : falReady;

  const handleGenerate3D = async () => {
    if (!slots.front) return;
    setGenerating(true);
    setGeneratedGlb(null);
    setGenMsg('Ürün fotoğrafları 3B üretim motoruna gönderiliyor...');
    try {
      const w = parseFloat(newW) || 210;
      const d = parseFloat(newD) || 92;
      const h = parseFloat(newH) || 82;
      const cleanName = newName.trim() || 'Özel Mağaza Ürünü';

      const out = await generateFurniture3DServerless({
        engine: aiEngineChoice,
        images: {
          front: slots.front,
          back: slots.back,
          left: slots.left,
          right: slots.right,
        },
        name: cleanName,
        widthCm: w,
        depthCm: d,
        heightCm: h,
        falApiKey: memberState.falApiKey || undefined,
        runpodApiKey: memberState.runpodApiKey || undefined,
        runpod3dEndpointId: memberState.runpod3dEndpointId || undefined,
        runpodGpuTier: memberState.runpodGpuTier,
        adminPin: cfgAdminPin || undefined,
        onProgress: (m) => setGenMsg(m),
      });

      let finalProduct: Product = {
        id: out.productId || `ai-${Date.now()}`,
        name: cleanName,
        category: 'Özel 3B',
        dimensionsCm: out.dimensionsCm,
        glbUrl: out.localBlobUrl,
        remoteGlbUrl: out.remoteGlbUrl,
        dimsTargetCm: { w: out.widthCm, d: out.depthCm, h: out.heightCm },
        source: 'ozel-cad',
      };

      // 2. Aşama: RunPod 2K PBR .GLB'yi doğrudan R2'ye yüklediyse sadece kataloğa kaydet; değilse tarayıcıdan yükle!
      if (out.r2DirectSaved && out.productId && out.remoteGlbUrl) {
        try {
          finalProduct = await registerPreUploadedR2Product({
            productId: out.productId,
            name: cleanName,
            category: 'Özel 3B',
            dimensionsCm: out.dimensionsCm,
            dimsTargetCm: { w: out.widthCm, d: out.depthCm, h: out.heightCm },
            glbPublicUrl: out.remoteGlbUrl,
            thumbnailDataUrl: slots.front,
            adminPin: cfgAdminPin,
            onProgress: (m) => setGenMsg(m),
          });
        } catch (regErr) {
          finalProduct.cloudStored = true;
          setGenMsg(
            `3B model buluta kaydedildi ancak katalog kaydı uyarısı: ${
              regErr instanceof Error ? regErr.message : 'Bilinmeyen hata'
            }`
          );
        }
      } else if (storageCfg.configured && out.glbBuffer) {
        try {
          finalProduct = await saveProductToCloudStorage({
            name: cleanName,
            category: 'Özel 3B',
            dimensionsCm: out.dimensionsCm,
            dimsTargetCm: { w: out.widthCm, d: out.depthCm, h: out.heightCm },
            glbBuffer: out.glbBuffer,
            thumbnailDataUrl: slots.front,
            storageConfig: storageCfg,
            adminPin: cfgAdminPin,
            onProgress: (m) => setGenMsg(m),
          });
        } catch (saveErr) {
          setGenMsg(
            `Model üretildi ancak bulut kaydı atlandı: ${
              saveErr instanceof Error ? saveErr.message : 'Bilinmeyen hata'
            }`
          );
        }
      }

      setProducts((prev) => [
        finalProduct,
        ...prev.filter((p) => p.id !== finalProduct.id),
      ]);
      setMemberState(
        recordGeneratedProduct3D(cleanName, out.modelLabel, out.elapsedSec, out.costUsd)
      );
      setGeneratedGlb({ url: out.localBlobUrl, filename: out.filename });
      setGenMsg(
        finalProduct.cloudStored
          ? `Kalıcı buluta kaydedildi (${out.dimensionsCm}) · Artık QR ile her telefonda doğrudan AR'da açılır.`
          : `1:1 AR-hazır model tamamlandı (${out.dimensionsCm} · ${out.elapsedSec} sn)`
      );
      setShowBuilder(false);
      setActiveState({ product: finalProduct, mode: 'ar' });
    } catch (e) {
      setGenMsg(e instanceof Error ? e.message : '3B ürün üretimi başarısız oldu');
    } finally {
      setGenerating(false);
    }
  };

  const handleCadUpload = async () => {
    if (!cadFile) return;
    setGenerating(true);
    setGeneratedGlb(null);
    setGenMsg('CAD dosyası 1:1 metreye çevrilip y=0 tabanına hizalanıyor...');
    try {
      const wVal = parseFloat(cadWidthCm);
      const { convertCadFileToGlb } = await import('./lib/cadImport');
      const converted = await convertCadFileToGlb(cadFile, {
        targetWidthCm: Number.isFinite(wVal) && wVal > 1 ? wVal : undefined,
        zUp: cadZUp,
      });
      const fallbackName = cadFile.name.replace(/\.[^.]+$/, '');
      const cleanName = newName.trim() || fallbackName || 'Özel CAD Ürün';
      const blobUrl = URL.createObjectURL(
        new Blob([converted.glbBuffer], { type: 'model/gltf-binary' })
      );

      let finalProduct: Product = {
        id: `cad-local-${Date.now()}`,
        name: cleanName,
        category: 'Özel CAD',
        dimensionsCm: converted.dimensionsCm,
        glbUrl: blobUrl,
        dimsTargetCm: { w: converted.widthCm, d: converted.depthCm, h: converted.heightCm },
        source: 'ozel-cad',
      };

      // Kalıcı dosya deposu aktifse CAD modelini de 1 kere kalıcı depoya kaydet -> kalıcı QR hazır!
      if (storageCfg.configured) {
        try {
          finalProduct = await saveProductToCloudStorage({
            name: cleanName,
            category: 'Özel CAD',
            dimensionsCm: converted.dimensionsCm,
            dimsTargetCm: { w: converted.widthCm, d: converted.depthCm, h: converted.heightCm },
            glbBuffer: converted.glbBuffer,
            storageConfig: storageCfg,
            adminPin: cfgAdminPin,
            onProgress: (m) => setGenMsg(m),
          });
        } catch (saveErr) {
          setGenMsg(
            `CAD dönüştürüldü ancak bulut kaydı atlandı: ${
              saveErr instanceof Error ? saveErr.message : 'Bilinmeyen hata'
            }`
          );
        }
      }

      setProducts((prev) => [
        finalProduct,
        ...prev.filter((p) => p.id !== finalProduct.id),
      ]);
      setGeneratedGlb({ url: blobUrl, filename: `${cleanName}-1to1.glb` });
      setShowBuilder(false);
      setActiveState({ product: finalProduct, mode: 'ar' });
    } catch (e) {
      setGenMsg(e instanceof Error ? e.message : 'CAD dönüştürme hatası');
    } finally {
      setGenerating(false);
    }
  };

  const handleDeleteCloudItem = async (p: Product) => {
    if (!p.cloudStored) return;
    if (!window.confirm(`"${p.name}" ürününü kalıcı bulut deposundan silmek istiyor musunuz?`)) {
      return;
    }
    try {
      await deleteCloudProduct(p.id, cfgAdminPin);
      setProducts((prev) => prev.filter((item) => item.id !== p.id));
    } catch (err) {
      window.alert(err instanceof Error ? err.message : 'Silme işlemi başarısız oldu.');
    }
  };

  const handleDemoSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoCompany.trim() || !demoContact.trim()) return;
    setDemoSubmitted(true);
  };

  const normalizedCatalogQuery = catalogSearch
    .trim()
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');

  const filteredProducts = products
    .filter((p) => {
      if (normalizedCatalogQuery) {
        const hay = `${p.name} ${p.category} ${p.dimensionsCm}`
          .toLowerCase()
          .replace(/ı/g, 'i')
          .replace(/ğ/g, 'g')
          .replace(/ü/g, 'u')
          .replace(/ş/g, 's')
          .replace(/ö/g, 'o')
          .replace(/ç/g, 'c');
        if (!hay.includes(normalizedCatalogQuery)) return false;
      }
      if (filterTab === 'all') return true;
      if (filterTab === 'custom') return p.source === 'studyo-cad' || p.source === 'ozel-cad' || Boolean(p.cloudStored);
      if (filterTab === 'seating') return p.category === 'Kanepe' || p.category === 'Berjer';
      if (filterTab === 'table-chair')
        return p.category === 'Masa' || p.category === 'Sandalye' || p.category === 'Sehpa';
      if (filterTab === 'storage-bed') {
        return (
          p.category === 'Kitaplık' ||
          p.category === 'Raf' ||
          p.category === 'TV Ünitesi' ||
          p.category === 'Yatak'
        );
      }
      return true;
    })
    .sort((a, b) => {
      // Always showcase flagship photographed showroom pieces first so the catalog opens with crisp uniform visuals
      const rank = (x: Product) => {
        if (x.id === 'hasagac-lilac-sandalye') return 0;
        if (!x.cloudStored && x.thumbUrl) return 1;
        if (!x.cloudStored) return 2;
        if (x.thumbUrl) return 3;
        return 4;
      };
      return rank(a) - rank(b);
    });

  const visibleCatalogProducts =
    !showAllCatalog && filterTab === 'all' && !normalizedCatalogQuery
      ? filteredProducts.slice(0, 9)
      : filteredProducts;

  const featuredIds = [
    'hasagac-lilac-sandalye',
    'ikea-landskrona-sofa',
    'ikea-strandmon-chair',
    'ikea-uppland-sofa',
  ];
  const featuredProducts = featuredIds
    .map((id) => products.find((p) => p.id === id))
    .filter((p): p is Product => Boolean(p));
  const stageProduct = products.find((p) => p.id === stageProductId) || products[0];
  const lilacProduct = products.find((p) => p.id === 'hasagac-lilac-sandalye') || stageProduct;
  const stageOrient = getOrientationGuide(stageProduct.dimensionsCm);
  const stageUsdzRaw = resolveStaticUsdzUrl(stageProduct);
  const stageIosSrc = stageUsdzRaw ? `${stageUsdzRaw}#allowsContentScaling=0` : undefined;
  const lilacUsdzRaw = resolveStaticUsdzUrl(lilacProduct);
  const lilacIosSrc = lilacUsdzRaw ? `${lilacUsdzRaw}#allowsContentScaling=0` : undefined;
  const embedSampleUrl = `${getPublicOrigin()}/?urun=hasagac-lilac-sandalye&mod=ar`;

  const stageBackdrops = [
    {
      id: 'gallery' as const,
      label: 'Galeri Stüdyo',
      bg: 'radial-gradient(ellipse at 50% 45%, #ffffff 0%, #f3f0e8 60%, #e4ded3 100%)',
      dark: false,
    },
    {
      id: 'obsidian' as const,
      label: 'Koyu Stüdyo',
      bg: 'radial-gradient(ellipse at 50% 42%, #2c2925 0%, #171614 64%, #0c0c0b 100%)',
      dark: true,
    },
  ];
  const activeBackdrop = stageBackdrops.find((b) => b.id === stageBackdrop) || stageBackdrops[0];

  if (resolvingCloudLink) {
    return (
      <div className="min-h-screen bg-[#0d0d0c] text-white flex flex-col items-center justify-center gap-3 p-6 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#c9a277]" />
        <p className="text-sm font-semibold">3B ürün kalıcı dosya deposundan hazırlanıyor...</p>
        <p className="text-xs text-stone-400">
          Canlı AR modeli doğrudan telefonunuza indiriliyor (GPU kullanılmaz).
        </p>
      </div>
    );
  }

  if (activeState) {
    return (
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#0d0d0c] text-white flex flex-col items-center justify-center gap-3 p-6 text-center">
            <Loader2 className="w-7 h-7 animate-spin text-[#c9a277]" />
            <p className="text-sm font-semibold">Canlı 1:1 AR stüdyosu hazırlanıyor...</p>
          </div>
        }
      >
        <ProductPage
          product={activeState.product}
          products={products}
          startMode={activeState.mode}
          initialStudioPreset={activeState.studioPreset}
          initialColorHex={activeState.colorHex}
          onAddCustomProduct={(prod) => setProducts((prev) => [prod, ...prev])}
          onOpenAiBuilder={() => {
            setActiveState(null);
            setGenMsg(null);
            setBuilderTab('ai');
            setShowBuilder(true);
          }}
          onBack={() => {
            window.history.replaceState({}, '', window.location.pathname);
            setActiveState(null);
          }}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen bg-[#faf8f4] text-stone-950 overflow-x-clip pb-20 md:pb-0">
      {/* Üst Menü — Sade, Tek Satır, 0 GPU Blur Maliyeti, Telefon / iPad / TV / Masaüstü Uyumlu */}
      <header className="h-16 border-b border-white/10 px-4 lg:px-10 flex items-center justify-between gap-4 sticky top-0 bg-[#0b0b0a] text-white z-30">
        <a href="#" className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            className="shrink-0 text-white"
            aria-hidden="true"
          >
            <path d="M12 2L21 7V17L12 22L3 17V7L12 2Z" stroke="currentColor" strokeWidth="1.65" />
            <path d="M12 22V12M12 12L21 7M12 12L3 7" stroke="currentColor" strokeWidth="1.4" />
            <path d="M12 7.5L16 9.8V14.2L12 16.5L8 14.2V9.8L12 7.5Z" fill="#c9a277" />
          </svg>
          <span className="font-display text-sm sm:text-[15px] font-extrabold tracking-tight text-white">
            MekanAR
          </span>
        </a>

        <nav className="hidden lg:flex items-center gap-8 text-xs font-medium text-stone-300">
          <a href="#studyo" className="hover:text-white transition whitespace-nowrap">
            Örnekler
          </a>
          <a href="#katalog" className="hover:text-white transition whitespace-nowrap">
            Mobilyalar
          </a>
          <a href="#hizmetler" className="hover:text-white transition whitespace-nowrap">
            Nasıl Çalışır
          </a>
          <a href="#yorumlar" className="hover:text-white transition whitespace-nowrap">
            Yorumlar
          </a>
          <a href="#galeri" className="hover:text-white transition whitespace-nowrap">
            Odalar
          </a>
          <a href="#iletisim" className="hover:text-white transition whitespace-nowrap">
            İletişim
          </a>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setGenMsg(null);
              setBuilderTab('ai');
              setShowBuilder(true);
            }}
            className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 border border-white/25 hover:border-[#c9a277] bg-white/5 text-white text-xs font-semibold transition whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5 text-[#c9a277]" />
            <span>Mobilya Ekle</span>
          </button>

          <a
            href="/mimari"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-[#efe9df] text-stone-950 text-xs font-bold transition whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Odanı Tasarla</span>
          </a>
        </div>
      </header>

      {/* BÖLÜM 01: TAM EKRAN CANLI THREE.JS 3B ODA KURULUMU (360° GEZ + BİREBİR GERÇEK AR) */}
      <LiveRoom3DHero
        onStartLiveAR={(productId) => {
          const target = products.find((p) => p.id === productId) || stageProduct;
          setActiveState({ product: target, mode: 'ar' });
        }}
        onStartPlanner={(productId) => {
          const target = products.find((p) => p.id === productId) || stageProduct;
          setActiveState({ product: target, mode: 'planner', studioPreset: 'living' });
        }}
        onOpenBuilder={() => {
          setGenMsg(null);
          setBuilderTab('ai');
          setShowBuilder(true);
        }}
      />

      {/* BÖLÜM 02: HANGİ ODAYI GÖRMEK İSTERSİN?, BOŞ ODA / BİTMİŞ EV & ÖNCE/SONRA VİTRİNİ */}
      <section id="studyo" className="bg-[#f5f3ee] border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-14 lg:py-20 space-y-14">
          {/* Sade Oda Seçici */}
          <div className="arch-reveal space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                  Adım Adım İncele
                </p>
                <h2 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase tracking-[-0.01em] text-stone-950 leading-[0.95] mt-1">
                  HANGİ ODAYI GÖRMEK İSTERSİN?
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-stone-600 max-w-md">
                Hiçbir program bilmeden evindeki her odayı saniyeler içinde ekranda kurup gerçek
                fotoğraf gibi görebilirsin.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {(
                [
                  {
                    code: '01',
                    label: 'SALON',
                    meta: 'Önce / Sonra Görünüm',
                    desc: 'Boş bir salonun parkesi, duvarı ve koltuklarıyla nasıl görüneceğini sürgüyle karşılaştır.',
                    tab: 'compare' as const,
                  },
                  {
                    code: '02',
                    label: 'MUTFAK',
                    meta: 'Dolap & Tezgah Örneği',
                    desc: 'Mutfak dolabı rengini, tezgahı ve yemek adasını tadilat yaptırmadan önce gör.',
                    tab: 'kitchen' as const,
                  },
                  {
                    code: '03',
                    label: 'YATAK ODASI',
                    meta: 'Sıcak Ahşap & Aydınlatma',
                    desc: 'Yatak başlığı, duvar çıtası ve parke uyumunu gün ışığında birebir incele.',
                    tab: 'bedroom' as const,
                  },
                  {
                    code: '04',
                    label: 'KAMERADA DENE',
                    meta: 'Gerçek Boyutta',
                    desc: 'Koltuk veya sandalyeyi 360° çevir, QR kodla kendi odanda gerçek ölçüsünde gör.',
                    tab: 'product3d' as const,
                  },
                ] as const
              ).map((card) => {
                const active = showcaseTab === card.tab;
                return (
                  <button
                    key={card.code}
                    type="button"
                    onClick={() => {
                      setShowcaseTab(card.tab);
                      document
                        .getElementById('studyo-vitrin')
                        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }}
                    className={`group text-left p-5 sm:p-6 border transition-all duration-300 flex flex-col justify-between gap-5 ${
                      active
                        ? 'bg-stone-950 text-white border-stone-950 shadow-lg'
                        : 'bg-white text-stone-950 border-stone-200 hover:border-stone-950 hover:-translate-y-0.5'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`font-condensed text-3xl sm:text-4xl font-extrabold leading-none block ${
                            active ? 'text-[#e86f4c]' : 'text-[#d14933]'
                          }`}
                        >
                          {card.code}
                        </span>
                        <span
                          className={`text-[11px] font-mono uppercase tracking-[0.14em] mt-1.5 block font-semibold ${
                            active ? 'text-white' : 'text-stone-900'
                          }`}
                        >
                          {card.label}
                        </span>
                      </div>
                      <ArrowUpRight
                        className={`w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 ${
                          active ? 'text-stone-400 group-hover:text-white' : 'text-stone-400 group-hover:text-stone-950'
                        }`}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <p
                        className={`text-[10px] font-mono uppercase tracking-wider ${
                          active ? 'text-[#d9b88c]' : 'text-stone-500'
                        }`}
                      >
                        {card.meta}
                      </p>
                      <p
                        className={`text-xs leading-relaxed ${
                          active ? 'text-stone-300' : 'text-stone-600'
                        }`}
                      >
                        {card.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Yan Yana BOŞ ODA / BİTMİŞ EV Karşılaştırması */}
          <div className="arch-reveal space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                  Başlamadan Önce Sonucu Gör
                </p>
                <h2 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase tracking-[-0.01em] text-stone-950 leading-[0.95] mt-1">
                  BOŞ ODA / BİTMİŞ EV.
                </h2>
              </div>
              <a
                href="/mimari"
                className="text-xs font-bold text-stone-950 hover:text-[#d14933] inline-flex items-center gap-1.5 whitespace-nowrap transition"
              >
                <span>Kendi odanın fotoğrafıyla dene</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              <div className="group relative border border-stone-200 bg-white overflow-hidden">
                <div className="aspect-[16/10] overflow-hidden bg-stone-200">
                  <img
                    src="/showcase/hero-raw-shell.jpg"
                    alt="Boş oda — tasarım öncesi"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover transition duration-700 group-hover:scale-[1.03]"
                  />
                </div>
                <span className="absolute top-3.5 left-3.5 px-2.5 py-1 bg-stone-950/90 text-white text-[10px] font-mono uppercase tracking-[0.14em]">
                  01 · BOŞ ODA
                </span>
                <div className="px-4 py-3 border-t border-stone-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-stone-900">
                    Mevcut boş odanın fotoğrafını yüklersin
                  </span>
                  <span className="font-mono text-[11px] text-stone-500">Önce</span>
                </div>
              </div>

              <div className="group relative border border-stone-200 bg-white overflow-hidden">
                <div className="aspect-[16/10] overflow-hidden bg-stone-200">
                  <img
                    src="/rooms/hero-luxury-showroom.jpg"
                    alt="MekanAR ile saniyeler içinde hazırlanmış bitmiş salon görünümü"
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover transition duration-700 group-hover:scale-[1.03]"
                  />
                </div>
                <span className="absolute top-3.5 left-3.5 px-2.5 py-1 bg-[#d14933] text-white text-[10px] font-mono font-bold uppercase tracking-[0.14em]">
                  02 · SANİYELER SONRA
                </span>
                <div className="px-4 py-3 border-t border-stone-200 flex items-center justify-between text-xs">
                  <span className="font-semibold text-stone-900">
                    Parke, duvar ve mobilyalarla bitmiş hali ekranda
                  </span>
                  <span className="font-mono text-[11px] text-[#d14933] font-semibold">Sonra</span>
                </div>
              </div>
            </div>
          </div>

          <div
            id="studyo-vitrin"
            className="arch-reveal grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start pt-2"
          >
            {/* Sol (7 sütun): Tek, Derli Toplu İnteraktif Vitrin (Gün Işığında HD Önce/Sonra + Mutfak + Yatak Odası + Canlı 360° AR) */}
            <div className="lg:col-span-7 border border-stone-300 bg-white overflow-hidden">
              <div className="relative aspect-[16/9] bg-[#141312] select-none overflow-hidden">
                {showcaseTab === 'compare' ? (
                  <>
                    <img
                      src="/rooms/hero-luxury-showroom.jpg"
                      alt="MekanAR Gün Işığı V-Ray Fotogerçekçi Render Çıktısı"
                      className="w-full h-full object-cover block pointer-events-none"
                    />
                    <div
                      className="absolute inset-0 overflow-hidden pointer-events-none"
                      style={{ clipPath: `inset(0 ${100 - showcaseSplitPct}% 0 0)` }}
                    >
                      <img
                        src="/showcase/salon-sunlit-3b.jpg"
                        alt="MekanAR 3B Mimari Çalışma Sahnesi"
                        className="w-full h-full object-cover block"
                      />
                    </div>
                    <div
                      className="absolute top-0 bottom-0 w-[2px] bg-white shadow-[0_0_12px_rgba(0,0,0,0.65)] pointer-events-none"
                      style={{ left: `${showcaseSplitPct}%` }}
                    >
                      <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-9 h-9 bg-white text-stone-950 border border-stone-950 flex items-center justify-center text-xs font-bold shadow-lg">
                        ↔
                      </div>
                    </div>
                    <span className="absolute top-3 left-3 px-2.5 py-1 bg-stone-950/85 text-white text-[10px] font-mono uppercase tracking-wider pointer-events-none">
                      Taslak Görünüm
                    </span>
                    <span className="absolute top-3 right-3 px-2.5 py-1 bg-white/95 text-stone-950 text-[10px] font-mono font-bold uppercase tracking-wider pointer-events-none">
                      Gerçek Fotoğraf Gibi
                    </span>
                    <input
                      type="range"
                      min={8}
                      max={92}
                      value={showcaseSplitPct}
                      onChange={(e) => setShowcaseSplitPct(Number(e.target.value))}
                      aria-label="Taslak görünüm ve bitmiş oda karşılaştırma sürgüsü"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-10"
                    />
                  </>
                ) : showcaseTab === 'kitchen' ? (
                  <>
                    <img
                      src="/showcase/kitchen-sunlit-vray.jpg"
                      alt="Modern Mutfak Bitmiş Görünüm"
                      className="w-full h-full object-cover block"
                    />
                    <span className="absolute top-3 left-3 px-2.5 py-1 bg-white/95 text-stone-950 text-[10px] font-mono font-bold uppercase tracking-wider">
                      Modern Mutfak · Bitmiş Hali
                    </span>
                  </>
                ) : showcaseTab === 'bedroom' ? (
                  <>
                    <img
                      src="/showcase/bedroom-sunlit-vray.jpg"
                      alt="Yatak Odası Bitmiş Görünüm"
                      className="w-full h-full object-cover block"
                    />
                    <span className="absolute top-3 left-3 px-2.5 py-1 bg-white/95 text-stone-950 text-[10px] font-mono font-bold uppercase tracking-wider">
                      Yatak Odası · Bitmiş Hali
                    </span>
                  </>
                ) : (
                  /* Canlı 360° Müze Stüdyosu + Gerçek Odanda 1:1 QR Kartı (Sahte 2B oda yapıştırması yok!) */
                  <div
                    className="relative w-full h-full transition-colors duration-500"
                    style={{ background: activeBackdrop.bg }}
                  >
                    <div className="relative z-10 w-full h-full pt-10 pb-12">
                      <model-viewer
                        src={stageProduct.glbUrl}
                        ios-src={stageIosSrc}
                        alt={stageProduct.name}
                        ar
                        ar-modes="scene-viewer quick-look webxr"
                        ar-scale="fixed"
                        ar-placement="floor"
                        camera-controls
                        auto-rotate
                        interaction-prompt="none"
                        shadow-intensity={activeBackdrop.dark ? '1.65' : '1.35'}
                        shadow-softness="0.85"
                        exposure={activeBackdrop.dark ? '0.96' : '0.92'}
                        environment-image="neutral"
                        camera-orbit="26deg 76deg auto"
                        style={{ width: '100%', height: '100%' }}
                      >
                        <button slot="ar-button" style={{ display: 'none' }} aria-hidden="true" />
                      </model-viewer>
                    </div>

                    {/* Üst: Sade Stüdyo Zemini Seçici + 1:1 Ölçü */}
                    <div className="absolute top-3 left-3 right-3 z-20 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {stageBackdrops.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setStageBackdrop(b.id)}
                            className={`px-2.5 py-1 text-[10px] font-semibold border transition ${
                              stageBackdrop === b.id
                                ? 'border-stone-950 bg-stone-950 text-white'
                                : activeBackdrop.dark
                                ? 'border-white/25 bg-black/50 text-stone-200 hover:border-white'
                                : 'border-stone-300 bg-white/85 text-stone-800 hover:border-stone-950'
                            }`}
                          >
                            {b.label}
                          </button>
                        ))}
                      </div>
                      <span
                        className={`px-2.5 py-1 text-[10px] font-mono border ${
                          activeBackdrop.dark
                            ? 'border-white/20 bg-black/60 text-stone-200'
                            : 'border-stone-300 bg-white/90 text-stone-700'
                        }`}
                      >
                        {stageProduct.dimensionsCm}
                      </span>
                    </div>

                    {/* Alt: Ürün Değiştirici + Telefonla Gerçek Odanda 1:1 Gör (QR Kartı) */}
                    <div className="absolute bottom-3 left-3 right-3 z-20 flex items-end justify-between gap-2">
                      <div className="flex items-center gap-1 overflow-x-auto">
                        {featuredProducts.map((fp) => (
                          <button
                            key={fp.id}
                            type="button"
                            onClick={() => setStageProductId(fp.id)}
                            className={`px-2.5 py-1 text-[10px] font-semibold border whitespace-nowrap transition ${
                              fp.id === stageProduct.id
                                ? 'border-stone-950 bg-stone-950 text-white'
                                : activeBackdrop.dark
                                ? 'border-white/25 bg-black/60 text-stone-200 hover:border-white'
                                : 'border-stone-300 bg-white/90 text-stone-800 hover:border-stone-950'
                            }`}
                          >
                            {fp.name.split(' ')[0]}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setQrMode('ar');
                          setQrFor(stageProduct);
                        }}
                        className="hidden sm:flex items-center gap-2.5 px-2.5 py-1.5 bg-white border border-stone-950 text-stone-950 hover:bg-stone-950 hover:text-white transition shrink-0 shadow-sm"
                        title="Gerçek kamerada 1:1 AR açmak için telefonla okutun"
                      >
                        <QRCodeSVG value={qrUrl(stageProduct, 'ar')} size={34} />
                        <div className="text-left leading-tight">
                          <p className="text-[9px] font-mono uppercase opacity-70">
                            {stageOrient === 'landscape' ? '2.5–3 m AR' : '1.5–2 m AR'}
                          </p>
                          <p className="text-[11px] font-bold">Odanda 1:1 Gör</p>
                        </div>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Temiz 4'lü Vitrin Seçici Alt Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 border-t border-stone-200 divide-x divide-y sm:divide-y-0 divide-stone-200 text-xs">
                {(
                  [
                    { id: 'compare' as const, no: '01', label: 'Önce / Sonra' },
                    { id: 'kitchen' as const, no: '02', label: 'Modern Mutfak' },
                    { id: 'bedroom' as const, no: '03', label: 'Yatak Odası' },
                    { id: 'product3d' as const, no: '04', label: 'Kamerada Dene' },
                  ] as const
                ).map((t) => {
                  const active = showcaseTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setShowcaseTab(t.id)}
                      className={`px-3 py-3 text-left flex items-center gap-2 font-semibold transition ${
                        active
                          ? 'bg-stone-950 text-white'
                          : 'bg-white text-stone-700 hover:bg-[#faf8f4] hover:text-stone-950'
                      }`}
                    >
                      <span className="font-mono text-[10px] opacity-65">{t.no}</span>
                      <span className="truncate">{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Sağ (5 sütun): Herkesin Anlayacağı Sade Anlatım */}
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-2.5">
                <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                  MekanAR Ne Yapar?
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-950 leading-tight">
                  Tek fotoğraf yükle, odanın bitmiş halini dakikalar içinde gör.
                </h2>
              </div>

              <p className="text-sm text-stone-600 leading-relaxed">
                Evini yenilemek isteyenler ve mobilya mağazaları için hiçbir tasarım programı
                bilmeden kullanılır. Beğendiğin bir oda fotoğrafını yükleyip duvar boyasını,
                parkeyi ve mobilyaları değiştirebilir; seçtiğin koltuğu telefon kameranla kendi
                salonunda gerçek boyutunda görebilirsin.
              </p>

              {/* Gerçek Ürün Örneği */}
              <div className="border border-stone-200 bg-white p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src={lilacProduct.thumbUrl || '/ikea-thumbs/hasagac-lilac-sandalye.jpg'}
                    alt={lilacProduct.name}
                    className="w-14 h-14 object-cover border border-stone-200 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#9c7349]">
                      Örnek Mobilya
                    </p>
                    <p className="text-xs font-bold text-stone-950 truncate mt-0.5">
                      {lilacProduct.name}
                    </p>
                    <p className="text-[11px] text-stone-500 font-mono">{lilacProduct.dimensionsCm}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveState({ product: lilacProduct, mode: 'ar' })}
                  className="px-3 py-2 border border-stone-950 hover:bg-stone-950 hover:text-white text-stone-950 text-[11px] font-bold whitespace-nowrap shrink-0 transition"
                >
                  Evinde Gör
                </button>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href="/mimari"
                  className="px-6 py-3.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition whitespace-nowrap"
                >
                  <span>Odanı Tasarlamaya Başla</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setGenMsg(null);
                    setBuilderTab('ai');
                    setShowBuilder(true);
                  }}
                  className="px-5 py-3.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Kendi Mobilyanı Ekle</span>
                </button>
              </div>
            </div>
          </div>

          {/* 01–04 Herkes İçin Sade Özet */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-l border-stone-300/80 bg-white">
            {[
              {
                no: '01',
                title: 'Fotoğraftan Hazır Oda',
                desc: 'Beğendiğin bir salon, mutfak, banyo veya yatak odası fotoğrafını yükle; oda saniyeler içinde ekranda kurulsun.',
              },
              {
                no: '02',
                title: 'Gerçek Fotoğraf Gibi Gör',
                desc: 'Duvar boyası, parke ve eşyaları değiştirdikten sonra tek dokunuşla evinin gerçek bitmiş halini gör.',
              },
              {
                no: '03',
                title: 'Hazır Ölçü ve Alışveriş Özeti',
                desc: 'Kaç metrekare parke ve boya gideceğini otomatik hesapla, ustanla veya müşterinle tek dosya olarak paylaş.',
              },
              {
                no: '04',
                title: 'Telefon Kamerasıyla Evinde Dene',
                desc: 'Uygulama indirmeden QR kod okut; koltuk veya masa gerçek boyutunda salonunun ortasına yerleşsin.',
              },
            ].map((item) => (
              <div
                key={item.no}
                className="p-6 border-r border-b border-stone-300/80 flex flex-col justify-between gap-4"
              >
                <span className="text-xs font-mono text-[#9c7349]">{item.no}</span>
                <div className="space-y-1.5">
                  <h3 className="font-display text-sm sm:text-[15px] font-bold text-stone-950">
                    {item.title}
                  </h3>
                  <p className="text-xs text-stone-600 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BÖLÜM 03: EVİNDE DENEYEBİLECEĞİN MOBİLYALAR */}
      <main id="katalog" className="bg-white border-b border-stone-200">
        <div className="arch-reveal max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 mb-6 border-b border-stone-200">
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                Gerçek Ölçülü Ürünler
              </p>
              <h2 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase tracking-[-0.01em] text-stone-950 leading-[0.95]">
                EVİNDE DENEYEBİLECEĞİN MOBİLYALAR.
              </h2>
              <p className="text-sm text-stone-600 max-w-xl">
                Beğendiğin mobilyayı seç; telefon kameranla kendi evinde gerçek boyutunda gör ya da
                örnek bir odanın içine yerleştirip bak.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setGenMsg(null);
                setBuilderTab('ai');
                setShowBuilder(true);
              }}
              className="py-3 px-4 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 self-start lg:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Kendi Mobilyanı Ekle</span>
            </button>
          </div>

          {/* Arama Çubuğu + Sade Kategori Sekmeleri */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-8">
            <div className="relative w-full md:w-80 shrink-0">
              <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Ürün ara: sandalye, koltuk, sehpa..."
                className="w-full pl-9 pr-8 py-2.5 bg-[#faf8f4] border border-stone-300 focus:border-stone-950 focus:bg-white focus:outline-none text-xs text-stone-950"
              />
              {catalogSearch && (
                <button
                  type="button"
                  onClick={() => setCatalogSearch('')}
                  aria-label="Aramayı temizle"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-950"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 overflow-x-auto">
              {(
                [
                  { id: 'all', label: `Tümü (${products.length})` },
                  { id: 'seating', label: 'Koltuk & Berjer' },
                  { id: 'table-chair', label: 'Sandalye & Masa' },
                  { id: 'storage-bed', label: 'Yatak & Depolama' },
                  { id: 'custom', label: 'Özel Üretim' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-3.5 py-2 text-xs font-semibold border transition whitespace-nowrap shrink-0 ${
                    filterTab === tab.id
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-stone-200 bg-[#faf8f4] text-stone-700 hover:border-stone-500'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredProducts.length === 0 ? (
            <div className="border border-stone-200 bg-[#faf8f4] py-14 px-6 text-center space-y-3">
              <p className="text-sm font-semibold text-stone-900">
                &ldquo;{catalogSearch}&rdquo; için eşleşen ürün bulunamadı.
              </p>
              <button
                type="button"
                onClick={() => {
                  setCatalogSearch('');
                  setFilterTab('all');
                }}
                className="px-4 py-2 border border-stone-950 bg-white text-xs font-bold text-stone-950 hover:bg-stone-950 hover:text-white transition"
              >
                Tüm Ürünleri Göster
              </button>
            </div>
          ) : (
            <div className="space-y-8">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {visibleCatalogProducts.map((p) => {
                  const isLifestylePhoto = EDITORIAL_THUMB_IDS.has(p.id) || Boolean(p.cloudStored);
                  return (
                    <article
                      key={p.id}
                      className="group border border-stone-200 hover:border-stone-900 flex flex-col bg-white transition"
                    >
                      <div
                        className={`aspect-[4/3] border-b border-stone-200/80 flex items-center justify-center overflow-hidden relative ${
                          isLifestylePhoto ? 'bg-[#ebe7df]' : 'bg-white'
                        }`}
                      >
                        {p.thumbUrl ? (
                          <img
                            src={p.thumbUrl}
                            alt={p.name}
                            loading="lazy"
                            decoding="async"
                            className={`w-full h-full transition duration-500 group-hover:scale-[1.03] ${
                              isLifestylePhoto
                                ? 'object-cover object-center'
                                : 'object-contain p-5'
                            }`}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setActiveState({ product: p, mode: 'ar' })}
                            className="w-full h-full bg-[#f5f3ee] hover:bg-[#ebe7df] flex flex-col items-center justify-center gap-2 p-6 text-center transition"
                          >
                            <Box className="w-7 h-7 text-stone-500" />
                            <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-stone-700 font-semibold">
                              1:1 3B Model Hazır
                            </span>
                            <span className="text-[11px] text-stone-500">
                              360° incelemek veya AR&apos;da açmak için tıkla
                            </span>
                          </button>
                        )}
                        {p.cloudStored && (
                          <button
                            type="button"
                            onClick={() => handleDeleteCloudItem(p)}
                            className="absolute top-3 right-3 p-1.5 bg-white/90 hover:bg-stone-950 text-stone-600 hover:text-white border border-stone-200 transition"
                            title="Kalıcı buluttan sil"
                            aria-label="Ürünü sil"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="p-5 flex items-start justify-between gap-3 flex-1">
                        <div className="min-w-0">
                          <p className="text-[11px] font-mono uppercase tracking-wider text-stone-400">
                            {p.category}
                          </p>
                          <h3 className="font-display text-[15px] font-bold text-stone-950 mt-0.5 truncate">
                            {p.name}
                          </h3>
                          <p className="text-xs font-mono text-stone-500 mt-1">{p.dimensionsCm}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setQrMode('ar');
                            setQrFor(p);
                          }}
                          className="p-2 border border-stone-200 hover:border-stone-950 bg-[#faf8f4] text-stone-700 hover:text-stone-950 shrink-0 transition"
                          aria-label="Telefonda QR ile aç"
                          title="Telefon kamerasıyla okutmak için QR kod"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="px-5 pb-5 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveState({ product: p, mode: 'ar' })}
                          className="py-2.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold transition whitespace-nowrap"
                        >
                          Evinde Gör
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveState({ product: p, mode: 'planner', studioPreset: 'living' })
                          }
                          className="py-2.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-xs font-semibold transition whitespace-nowrap"
                        >
                          Odada Dene
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>

              {filterTab === 'all' && !normalizedCatalogQuery && filteredProducts.length > 9 && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setShowAllCatalog((v) => !v)}
                    className="px-6 py-3 border border-stone-950 bg-white hover:bg-stone-950 hover:text-white text-stone-950 text-xs font-bold uppercase tracking-wider transition"
                  >
                    {showAllCatalog
                      ? 'Daha Az Göster'
                      : `Tüm Kataloğu Göster (${filteredProducts.length} Ürün)`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* BÖLÜM 04: NASIL ÇALIŞIR? (01–06 HERKESİN ANLAYACAĞI SADE ÖZELLİKLER) */}
      <section id="hizmetler" className="bg-[#f5f3ee] border-b border-stone-200">
        <div className="arch-reveal max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                Teknik Bilgi Gerektirmez
              </p>
              <h2 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase tracking-[-0.01em] text-stone-950 leading-[0.95]">
                NASIL ÇALIŞIR?
              </h2>
            </div>
            <a
              href="/mimari"
              className="text-xs font-bold text-stone-950 hover:text-[#d14933] inline-flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <span>Şimdi ücretsiz dene</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border-t border-l border-stone-300/80 bg-white">
            {[
              {
                no: '01',
                title: 'Fotoğraf Yükle, Odan Kurulsun',
                desc: 'Beğendiğin bir salon, mutfak, banyo veya yatak odası fotoğrafını yükle; oda saniyeler içinde düzenlenebilir hale gelsin.',
              },
              {
                no: '02',
                title: 'Gerçek Fotoğraf Gibi Bitmiş Halini Gör',
                desc: 'Duvar rengini, parkeyi ve koltukları değiştirdikten sonra tek dokunuşla evinin gündüz ve akşam ışıklarında gerçek halini gör.',
              },
              {
                no: '03',
                title: 'Ölçü ve Malzeme Listesi Hazır Çıksın',
                desc: 'Odaya kaç metrekare boya ve parke gerekeceğini otomatik hesaplayıp tek sayfalık anlaşılır dosya olarak indir veya paylaş.',
              },
              {
                no: '04',
                title: 'Telefon Kamerasıyla Evinde Dene',
                desc: 'Hiçbir uygulama indirmeden QR kod okut; beğendiğin koltuk, masa ya da sandalye gerçek boyutunda odanın ortasına yerleşsin.',
              },
              {
                no: '05',
                title: 'Kendi Mobilyanın Fotoğrafını Yükle',
                desc: 'Mobilya mağazan veya atölyen varsa sadece ürününün fotoğrafını ekle; müşterilerin satın almadan önce kendi salonunda denesin.',
              },
              {
                no: '06',
                title: 'Gerçek Boya ve Parke Renkleriyle Dene',
                desc: 'Türkiye’de satılan gerçek duvar boyası, ahşap parke ve seramik renklerini odanın duvarında ve zemininde birebir karşılaştır.',
              },
            ].map((srv) => (
              <div
                key={srv.no}
                className="p-7 border-r border-b border-stone-300/80 flex flex-col justify-between gap-5"
              >
                <span className="text-xs font-mono text-[#9c7349]">{srv.no}</span>
                <div className="space-y-2">
                  <h3 className="font-display text-base font-bold text-stone-950">{srv.title}</h3>
                  <p className="text-xs text-stone-600 leading-relaxed">{srv.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BÖLÜM 05: SEKTÖR REFERANSLARI (KESİNTİSİZ AKAN YORUM NEHRİ) */}
      <section id="yorumlar" className="bg-white border-b border-stone-200 py-16 overflow-hidden">
        <div className="arch-reveal max-w-7xl mx-auto px-4 lg:px-10 mb-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
              Sektör Değerlendirmeleri
            </p>
            <h2 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase tracking-[-0.01em] text-stone-950 leading-[0.95]">
              SEKTÖR GÖRÜŞLERİ.
            </h2>
          </div>
          <p className="text-xs text-stone-500">İnegöl · Masko · Modoko · Kayseri · Ankara Siteler</p>
        </div>

        <div className="relative overflow-hidden">
          <div className="animate-river-continuous gap-5 px-4">
            {[...SECTOR_REVIEWS, ...SECTOR_REVIEWS].map((rev, idx) => (
              <blockquote
                key={`${rev.name}-${idx}`}
                className="w-[320px] sm:w-[370px] shrink-0 border border-stone-200 bg-[#faf8f4] p-6 flex flex-col justify-between gap-5"
              >
                <p className="text-xs sm:text-[13px] text-stone-700 leading-relaxed">
                  &ldquo;{rev.quote}&rdquo;
                </p>
                <footer className="pt-4 border-t border-stone-200/80">
                  <p className="text-xs font-bold text-stone-950">{rev.name}</p>
                  <p className="text-[11px] text-stone-500 mt-0.5">{rev.role}</p>
                </footer>
              </blockquote>
            ))}
          </div>
        </div>
      </section>

      {/* BÖLÜM 06: ÖRNEK ODALAR (2x2 — SALON, MUTFAK, YATAK ODASI, BANYO) */}
      <section id="galeri" className="bg-[#f5f3ee] border-b border-stone-200">
        <div className="arch-reveal max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                Hazırlanan Örnek Odalar
              </p>
              <h2 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase tracking-[-0.01em] text-stone-950 leading-[0.95]">
                ÖRNEK ODALAR.
              </h2>
            </div>
            <a
              href="/mimari"
              className="px-5 py-3 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 self-start sm:self-auto"
            >
              <span>Kendi Odanı Tasarla</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[
              {
                img: '/showcase/kitchen-sunlit-vray.jpg',
                no: '01',
                room: 'Mutfak',
                title: 'Modern Açık Renk Mutfak ve Kahvaltı Adası',
                sub: 'Kulpsuz dolaplar, açık renk tezgah, kahvaltı barı ve sarkıt aydınlatmalar',
              },
              {
                img: '/showcase/dining-sunlit-vray.jpg',
                no: '02',
                room: 'Yemek Odası',
                title: 'Doğal Taş Yemek Masası ve Işıklı Vitrin',
                sub: 'Sıcak ahşap zemin, rahat kumaş sandalyeler ve aydınlatmalı ceviz dolap',
              },
              {
                img: '/showcase/bedroom-sunlit-vray.jpg',
                no: '03',
                room: 'Yatak Odası',
                title: 'Ahşap Çıtalı Ferah Yatak Odası',
                sub: 'Yatak başlığı arkasında ceviz çıta duvar, yumuşak tavan ışığı ve meşe parke',
              },
              {
                img: '/showcase/bathroom-sunlit-vray.jpg',
                no: '04',
                room: 'Banyo',
                title: 'Doğal Taş Kaplama Ferah Banyo',
                sub: 'Oval küvet, siyah duş seti, havlupan ve arkadan ışıklı banyo aynası',
              },
            ].map((card) => (
              <a
                key={card.no}
                href="/mimari"
                className="group border border-stone-200 hover:border-stone-900 bg-white overflow-hidden flex flex-col transition"
              >
                <div className="aspect-[16/10] bg-stone-100 overflow-hidden relative border-b border-stone-200">
                  <img
                    src={card.img}
                    alt={card.title}
                    loading="lazy"
                    className="w-full h-full object-cover transition duration-700 group-hover:scale-[1.03]"
                  />
                </div>
                <div className="p-5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#9c7349]">
                      {card.no} · {card.room}
                    </p>
                    <h3 className="font-display text-sm sm:text-base font-bold text-stone-950 mt-0.5">
                      {card.title}
                    </h3>
                    <p className="text-xs text-stone-600 mt-1 leading-relaxed">{card.sub}</p>
                  </div>
                  <span className="w-9 h-9 border border-stone-300 group-hover:border-stone-950 group-hover:bg-stone-950 group-hover:text-white text-stone-900 flex items-center justify-center shrink-0 transition">
                    <ArrowUpRight className="w-4 h-4" />
                  </span>
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      {/* İLETİŞİM, ENTEGRASYON & HARİTA */}
      <section id="iletisim" className="bg-white border-b border-stone-200">
        <div className="arch-reveal max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Sol: İletişim Bilgileri & Harita */}
          <div className="lg:col-span-6 space-y-6">
            <div className="space-y-2">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                İletişim &amp; Ücretsiz Deneme
              </p>
              <h2 className="font-condensed text-4xl sm:text-5xl font-extrabold uppercase tracking-[-0.01em] text-stone-950 leading-[0.95]">
                BİZE ULAŞIN.
              </h2>
              <p className="text-sm text-stone-600 leading-relaxed">
                Mobilya mağazanız ya da web siteniz için ürünlerinize tek bağlantıyla &ldquo;Evinde
                Gör&rdquo; özelliği ekleyin, müşterileriniz almadan önce kendi odasında denesin.
              </p>
            </div>

            <div className="border border-stone-200 bg-[#faf8f4] p-5 space-y-3">
              <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Örnek Ürün Deneme Linki
              </p>
              <div className="flex items-center gap-2 bg-white border border-stone-200 px-3 py-2.5 text-xs font-mono text-stone-700 overflow-hidden">
                <span className="truncate flex-1">{embedSampleUrl}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(embedSampleUrl);
                    setCopiedEmbed(true);
                    setTimeout(() => setCopiedEmbed(false), 2000);
                  }}
                  className="shrink-0 text-stone-900 hover:text-stone-950 flex items-center gap-1 font-sans font-semibold"
                >
                  {copiedEmbed ? (
                    <Check className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedEmbed ? 'Kopyalandı' : 'Kopyala'}</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3 pt-1 text-xs text-stone-600">
                <div>
                  <p className="text-[10px] font-mono uppercase text-stone-400">Çalışma Saatleri</p>
                  <p className="font-semibold text-stone-900 mt-0.5">Pazartesi – Pazar · 09:00 – 21:00</p>
                </div>
                <div>
                  <p className="text-[10px] font-mono uppercase text-stone-400">Hizmet Bölgesi</p>
                  <p className="font-semibold text-stone-900 mt-0.5">Tüm Türkiye</p>
                </div>
              </div>
            </div>

            <div className="border border-stone-200 overflow-hidden bg-white">
              <iframe
                title="MekanAR Türkiye Hizmet Ağı"
                src="https://maps.google.com/maps?q=Turkiye&t=&z=5&ie=UTF8&iwloc=&output=embed"
                loading="lazy"
                className="w-full h-48 grayscale contrast-[1.05]"
              />
            </div>
          </div>

          {/* Sağ: 3 Alanlı Sade Deneme Formu */}
          <div className="lg:col-span-6 border border-stone-200 bg-[#faf8f4] p-6 sm:p-8">
            <div className="border-b border-stone-200 pb-4 mb-5">
              <h3 className="font-display text-lg font-bold text-stone-950">
                Ücretsiz Deneme İsteyin
              </h3>
              <p className="text-xs text-stone-600 mt-1">
                1 ürününüzü ücretsiz hazırlayalım, telefon kamerasıyla kendi mağazanızda birlikte
                deneyelim.
              </p>
            </div>

            {demoSubmitted ? (
              <div className="py-10 text-center space-y-3">
                <div className="w-10 h-10 mx-auto bg-stone-950 text-white flex items-center justify-center">
                  <Check className="w-5 h-5" />
                </div>
                <p className="font-display text-base font-bold text-stone-950">
                  Talebiniz alındı
                </p>
                <p className="text-xs text-stone-600 max-w-sm mx-auto leading-relaxed">
                  <strong>{demoCompany}</strong> için ücretsiz deneme planlamasını en kısa sürede{' '}
                  <strong>{demoContact}</strong> üzerinden paylaşacağız.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDemoSubmitted(false);
                    setDemoCompany('');
                    setDemoContact('');
                    setDemoNote('');
                  }}
                  className="px-4 py-2 border border-stone-300 hover:border-stone-950 bg-white text-xs font-semibold text-stone-900"
                >
                  Yeni Talep Oluştur
                </button>
              </div>
            ) : (
              <form onSubmit={handleDemoSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1.5">
                    Adınız veya Firma Adı
                  </label>
                  <input
                    required
                    value={demoCompany}
                    onChange={(e) => setDemoCompany(e.target.value)}
                    placeholder="Örn: Hasağaç Mobilya · İnegöl"
                    className="w-full px-3.5 py-2.5 bg-white border border-stone-300 focus:border-stone-950 focus:outline-none text-xs text-stone-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1.5">
                    Telefon veya E-posta
                  </label>
                  <input
                    required
                    value={demoContact}
                    onChange={(e) => setDemoContact(e.target.value)}
                    placeholder="05XX XXX XX XX veya satis@firmaniz.com"
                    className="w-full px-3.5 py-2.5 bg-white border border-stone-300 focus:border-stone-950 focus:outline-none text-xs text-stone-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-800 mb-1.5">
                    Kısa Notunuz
                  </label>
                  <textarea
                    rows={4}
                    value={demoNote}
                    onChange={(e) => setDemoNote(e.target.value)}
                    placeholder="Örn: Koltuk ve yemek masası modellerimizi müşterilerimizin kendi evinde denemesini istiyoruz."
                    className="w-full px-3.5 py-2.5 bg-white border border-stone-300 focus:border-stone-950 focus:outline-none text-xs text-stone-950 resize-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-3.5 bg-[#d14933] hover:bg-[#b83c28] text-white text-xs font-bold uppercase tracking-[0.14em] transition"
                >
                  Ücretsiz Deneme İste
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* Kurumsal Footer */}
      <footer className="bg-[#0b0b0a] text-stone-400">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-9 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2.5 text-white">
            <span className="font-display font-bold tracking-tight">MekanAR</span>
            <span className="text-stone-600">·</span>
            <span className="text-stone-400">Evini Önceden Gör &amp; Mobilyanı Odanda Dene</span>
          </div>
          <div className="flex items-center gap-6 text-[11px]">
            <a href="#studyo" className="hover:text-white transition whitespace-nowrap">
              Örnekler
            </a>
            <a href="#katalog" className="hover:text-white transition whitespace-nowrap">
              Mobilyalar
            </a>
            <a href="#hizmetler" className="hover:text-white transition whitespace-nowrap">
              Nasıl Çalışır
            </a>
            <a href="/mimari" className="hover:text-white transition whitespace-nowrap">
              Odanı Tasarla
            </a>
            <a href="#iletisim" className="hover:text-white transition whitespace-nowrap">
              İletişim
            </a>
          </div>
        </div>
      </footer>

      {/* Mobil Hızlı Erişim Çubuğu (iPhone safe-area uyumlu · 0 GPU blur) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white border-t border-stone-200 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] flex items-center gap-2 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
        <a
          href="/mimari"
          className="flex-1 py-2.5 text-center bg-stone-950 text-white text-xs font-bold whitespace-nowrap"
        >
          Odanı Tasarla
        </a>
        <button
          type="button"
          onClick={() =>
            setActiveState({
              product: stageProduct,
              mode: 'ar',
            })
          }
          className="flex-1 py-2.5 border border-stone-950 text-stone-950 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
        >
          <Camera className="w-3.5 h-3.5" />
          <span>Evinde Gör</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setGenMsg(null);
            setBuilderTab('ai');
            setShowBuilder(true);
          }}
          className="px-3 py-2.5 border border-stone-300 text-stone-800 text-xs font-semibold whitespace-nowrap"
        >
          + Ekle
        </button>
      </div>

      {/* QR Kod Modalı */}
      {qrFor && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setQrFor(null)}
        >
          <div
            className="bg-white border border-stone-200 p-6 max-w-sm w-full text-center space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-left min-w-0">
                <p className="text-[10px] font-mono uppercase tracking-wider text-[#9c7349]">
                  {getOrientationGuide(qrFor.dimensionsCm) === 'landscape'
                    ? 'AR Kadrajı: DİKEY · 2.5–3 m Geriden'
                    : 'AR Kadrajı: DİKEY · 1.5–2 m Mesafe'}
                </p>
                <h3 className="font-display text-sm font-bold truncate text-stone-950">
                  {qrFor.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQrFor(null)}
                aria-label="Kapat"
                className="shrink-0 text-stone-500 hover:text-stone-950"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 border border-stone-200 p-1 gap-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setQrMode('ar')}
                className={`py-2 transition ${
                  qrMode === 'ar' ? 'bg-stone-950 text-white' : 'text-stone-600 hover:text-stone-950'
                }`}
              >
                Canlı AR (Kamera)
              </button>
              <button
                type="button"
                onClick={() => setQrMode('planner')}
                className={`py-2 transition ${
                  qrMode === 'planner'
                    ? 'bg-stone-950 text-white'
                    : 'text-stone-600 hover:text-stone-950'
                }`}
              >
                3B Oda Planlayıcı
              </button>
            </div>
            <div className="inline-block p-3 border-2 border-stone-950 bg-white">
              <QRCodeSVG value={qrUrl(qrFor, qrMode)} size={216} />
            </div>
            <p className="text-xs text-stone-600 leading-relaxed">
              {qrMode === 'ar'
                ? getOrientationGuide(qrFor.dimensionsCm) === 'landscape'
                  ? 'Telefon kamerasıyla okutun; telefonu DİKEY tutup 2.5–3 m geriden aydınlık zemine yerleştirin (Android’de canlı ayak/ölçek tuşları için Chrome kullanın).'
                  : 'Telefon kamerasıyla okutun; telefonu DİKEY tutup 1.5–2 m mesafeden aydınlık zemine yerleştirin.'
                : 'Telefon kamerasıyla okutun ve ürünü 3B Oda Planlayıcıda diğer eşyalarla düzenleyin.'}
            </p>
            <button
              type="button"
              onClick={() => {
                setActiveState({ product: qrFor, mode: qrMode, studioPreset: 'living' });
                setQrFor(null);
              }}
              className="w-full py-3 border border-stone-950 hover:bg-stone-950 hover:text-white text-stone-950 text-xs font-bold transition"
            >
              Bu Cihazda Aç
            </button>
          </div>
        </div>
      )}

      {/* Fotoğraftan AI 3B & CAD Ürün Oluşturucu Modalı */}
      {showBuilder && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#111110] text-white border border-stone-800 max-w-md w-full p-5 space-y-4 max-h-[92vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between border-b border-stone-800 pb-3">
              <div>
                <h3 className="font-display text-sm font-bold">
                  Yeni 1:1 AR Ürünü Oluştur (AI veya CAD)
                </h3>
                <p className="text-[11px] text-stone-400">
                  Gerçek santimetre ölçülü ve y=0 zemin hizalı .GLB üretip anında Canlı AR&apos;da açar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBuilder(false)}
                aria-label="Kapat"
                className="text-stone-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 border-b border-stone-800 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setGenMsg(null);
                  setBuilderTab('ai');
                }}
                className={`py-2.5 border-b-2 transition ${
                  builderTab === 'ai'
                    ? 'border-[#c9a277] text-white'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                Fotoğraftan 3B Üret (AI)
              </button>
              <button
                type="button"
                onClick={() => {
                  setGenMsg(null);
                  setBuilderTab('cad');
                }}
                className={`py-2.5 border-b-2 transition ${
                  builderTab === 'cad'
                    ? 'border-[#c9a277] text-white'
                    : 'border-transparent text-stone-400 hover:text-stone-200'
                }`}
              >
                CAD Yükle (.GLB/.OBJ)
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-stone-300 mb-1">Ürün Adı</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Örn: Milano 3’lü Koltuk"
                  className="w-full px-3 py-2 text-xs bg-stone-900 border border-stone-800 text-white"
                />
              </div>

              {builderTab === 'cad' ? (
                <>
                  <div>
                    <label className="block text-[11px] text-stone-400 mb-1">
                      Hedef Genişlik (cm) — boş bırakılırsa dosyadaki ölçü korunur
                    </label>
                    <input
                      type="number"
                      value={cadWidthCm}
                      onChange={(e) => setCadWidthCm(e.target.value)}
                      placeholder="Örn: 210"
                      className="w-full px-3 py-2 text-xs bg-stone-900 border border-stone-800 text-white"
                    />
                  </div>

                  <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={cadZUp}
                      onChange={(e) => setCadZUp(e.target.checked)}
                      className="border-stone-700 bg-stone-900"
                    />
                    <span>Z-yukarı CAD eksenini dikleştir (3ds Max / SolidWorks)</span>
                  </label>

                  <label className="h-28 border border-dashed border-stone-700 hover:border-stone-400 bg-stone-900 flex flex-col items-center justify-center cursor-pointer px-4 text-center transition">
                    <Upload className="w-5 h-5 text-stone-400 mb-1.5" />
                    <span className="text-xs font-semibold text-stone-200">
                      {cadFile ? cadFile.name : 'CAD Dosyası Seç (.glb, .gltf, .obj, .stl, .fbx)'}
                    </span>
                    <span className="text-[10px] text-stone-400 mt-0.5">
                      AutoCAD / 3ds Max (.fbx, .obj) ve .glb dosyaları anında 1:1 AR-hazır olur
                    </span>
                    <input
                      type="file"
                      accept=".glb,.gltf,.obj,.stl,.fbx"
                      className="hidden"
                      onChange={(e) => setCadFile(e.target.files?.[0] || null)}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={handleCadUpload}
                    disabled={generating || !cadFile}
                    className="w-full py-3 bg-white hover:bg-stone-200 text-stone-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50 transition"
                  >
                    {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>{generating ? 'Dönüştürülüyor...' : '1:1 Dönüştür ve Canlı AR Aç'}</span>
                  </button>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[11px] text-stone-400 mb-1">En (cm)</label>
                      <input
                        type="number"
                        value={newW}
                        onChange={(e) => setNewW(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs bg-stone-900 border border-stone-800 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-400 mb-1">Derinlik (cm)</label>
                      <input
                        type="number"
                        value={newD}
                        onChange={(e) => setNewD(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs bg-stone-900 border border-stone-800 text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-stone-400 mb-1">Yükseklik (cm)</label>
                      <input
                        type="number"
                        value={newH}
                        onChange={(e) => setNewH(e.target.value)}
                        className="w-full px-2.5 py-2 text-xs bg-stone-900 border border-stone-800 text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { key: 'front', label: '1. Önden Fotoğraf *' },
                        { key: 'back', label: '2. Arkadan (Ops.)' },
                        { key: 'left', label: '3. Sol Yan (Ops.)' },
                        { key: 'right', label: '4. Sağ Yan (Ops.)' },
                      ] as const
                    ).map((s) => (
                      <label
                        key={s.key}
                        className="h-24 border border-dashed border-stone-700 hover:border-stone-400 bg-stone-900 flex flex-col items-center justify-center cursor-pointer overflow-hidden"
                      >
                        {slots[s.key] ? (
                          <img src={slots[s.key]!} alt={s.label} className="w-full h-full object-contain p-1" />
                        ) : (
                          <div className="text-center px-2">
                            <Upload className="w-4 h-4 text-stone-400 mx-auto mb-1" />
                            <span className="text-[10px] text-stone-400 block">{s.label}</span>
                          </div>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const f = e.target.files?.[0];
                            if (!f) return;
                            const processed = await preprocessPhotoFor3D(f);
                            setSlots((prev) => ({ ...prev, [s.key]: processed }));
                          }}
                        />
                      </label>
                    ))}
                  </div>

                  {!selectedAiReady && (
                    <div className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-800/70 p-2.5">
                      <p>
                        Fotoğraftan 3B üretim motoru şu anda bakımda. Bu sırada CAD (.GLB / .OBJ)
                        sekmesinden anında 1:1 AR ürün yükleyebilirsiniz.
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleGenerate3D}
                    disabled={generating || !slots.front || !selectedAiReady}
                    className="w-full py-3 bg-white text-stone-950 font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                    <span>{generating ? '3B Model Üretiliyor...' : '1:1 3B Üret ve Canlı AR Aç'}</span>
                  </button>
                </>
              )}

              {genMsg && (
                <p className="text-xs text-stone-300 bg-stone-900 p-2.5 border border-stone-800">
                  {genMsg}
                </p>
              )}
              {generatedGlb && (
                <a
                  href={generatedGlb.url}
                  download={generatedGlb.filename}
                  className="w-full py-2.5 bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  <span>1:1 .GLB Dosyasını İndir</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
