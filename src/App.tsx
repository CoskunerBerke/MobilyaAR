import React, { useEffect, useState } from 'react';
import '@google/model-viewer';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  Copy,
  Download,
  HardDrive,
  Loader2,
  Plus,
  QrCode,
  Search,
  Server,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PRODUCTS, findProduct, resolveStaticUsdzUrl, type Product } from './lib/products';
import { buildShareUrl, getPublicOrigin } from './lib/server';
import { convertCadFileToGlb } from './lib/cadImport';
import type { DemoStudioPresetId } from './lib/demoRooms';
import {
  RUNPOD_GPU_TIERS,
  getMembershipState,
  recordGeneratedProduct3D,
  update3DEngineCredentials,
  type ActiveAiEngine,
  type MembershipState,
  type RunpodGpuTierId,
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
  saveStoragePin,
  type CloudStorageConfig,
} from './lib/storageClient';
import { ProductPage } from './components/ProductPage';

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
    role: 'Yönetim Kurulu Üyesi · İnegöl Koltuk Üreticisi',
    quote:
      'Müşteri mağazada beğendiği köşe takımının QR kodunu okutup akşam kendi salonunda canlı AR ile birebir ölçüsünde zemine koyduğunda karar süresi yarı yarıya kısaldı.',
  },
  {
    name: 'Selin Demirtaş',
    role: 'İç Mimar · Modoko Proje Stüdyosu',
    quote:
      'Özel üretim .OBJ ve .GLB modellerimizi hiçbir ek yazılım olmadan tarayıcıda 1:1 metreye çevirip hem 3B Oda Planlayıcıda hem iPhone AR Quick Look üzerinde sunabiliyoruz.',
  },
  {
    name: 'Hakan Karaca',
    role: 'E-Ticaret Müdürü · Masko Mobilya',
    quote:
      'Uygulama indirme zorunluluğu olmadığı için internet sitemizdeki ürün sayfasından anında kameraya geçiyor. Yanlış ölçü kaynaklı ağır nakliye iadelerimizde belirgin düşüş yaşadık.',
  },
  {
    name: 'Burcu Arslan',
    role: 'Showroom Direktörü · Ankara Siteler',
    quote:
      'Yeni koleksiyonumuzun yalnızca ürün fotoğraflarından saniyeler içinde 1:1 3B model üretip tüm mağaza etiketlerine canlı AR QR kodu basabildik.',
  },
  {
    name: 'Mert Özkan',
    role: 'İhracat Sorumlusu · Kayseri Mobilya Grubu',
    quote:
      'Avrupa ve Orta Doğu bayilerimizle yaptığımız katalog sunumlarında müşteriler ürünümüzü ofislerinde canlı AR ile yere koyup gerçek oranını anında test ediyor.',
  },
  {
    name: 'Deniz Aksoy',
    role: 'Kurucu Ortak · İzmir Tasarım Atölyesi',
    quote:
      '3B Oda Planlayıcıda müşterinin gerçek salon ölçülerini girip koltuk, sehpa ve TV ünitesini çarpışma kontrollü dizmek satış masasında çok net sonuç veriyor.',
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
  const [showServer, setShowServer] = useState(false);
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
  const [cfgFalKey, setCfgFalKey] = useState(() => getMembershipState().falApiKey);
  const [cfgRpEp, setCfgRpEp] = useState(() => getMembershipState().runpod3dEndpointId);
  const [cfgRpKey, setCfgRpKey] = useState(() => getMembershipState().runpodApiKey);
  const [cfgRpTier, setCfgRpTier] = useState<RunpodGpuTierId>(
    () => getMembershipState().runpodGpuTier
  );
  const [cfgEngine, setCfgEngine] = useState<ActiveAiEngine>(
    () => getMembershipState().preferredAiEngine
  );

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
    setCfgFalKey(st.falApiKey);
    setCfgRpEp(st.runpod3dEndpointId);
    setCfgRpKey(st.runpodApiKey);
    setCfgRpTier(st.runpodGpuTier);
    setCfgEngine(st.preferredAiEngine);
    fetchProduct3DConfig().then(setServer3dCfg);
    fetchStorageConfig().then(setStorageCfg);
  }, [showServer, showBuilder]);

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
            `2K PBR model R2'ye kaydedildi ancak katalog kaydı uyarısı: ${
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
    );
  }

  return (
    <div className="min-h-screen bg-[#faf8f4] text-stone-950 overflow-x-clip pb-16 md:pb-0">
      {/* Üst Menü — Sade, Tek Satır, Her Şey Tek Bakışta Net */}
      <header className="h-16 border-b border-white/10 px-4 lg:px-10 flex items-center justify-between gap-4 sticky top-0 bg-[#0b0b0a]/95 backdrop-blur-xl text-white z-30">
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
            Stüdyo
          </a>
          <a href="#katalog" className="hover:text-white transition whitespace-nowrap">
            Katalog
          </a>
          <a href="#hizmetler" className="hover:text-white transition whitespace-nowrap">
            Hizmetler
          </a>
          <a href="#yorumlar" className="hover:text-white transition whitespace-nowrap">
            Yorumlar
          </a>
          <a href="#galeri" className="hover:text-white transition whitespace-nowrap">
            Galeri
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
            <span>3B Ürün Üret</span>
          </button>

          <a
            href="/mimari"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-white hover:bg-[#efe9df] text-stone-950 text-xs font-bold transition whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Mimari Stüdyo</span>
          </a>

          <button
            type="button"
            onClick={() => setShowServer(true)}
            className="relative p-2 border border-white/15 hover:border-white/40 bg-white/5 text-stone-400 hover:text-white transition shrink-0"
            aria-label="Motor ve Depo Ayarları"
            title={falReady || runpod3dReady ? '3B Motoru Aktif' : '3B Motor Ayarları'}
          >
            <Server className="w-3.5 h-3.5" />
            {(falReady || runpod3dReady) && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>
      </header>

      {/* BÖLÜM 01: TAM EKRAN VİDEOLU MİMARİ HERO + 3 NET BAŞLANGIÇ KARTI */}
      <section className="relative bg-[#0b0b0a] text-white min-h-[86vh] flex flex-col justify-between overflow-hidden border-b border-stone-800">
        <video
          src="/rooms/hero-showroom.mp4"
          poster="/rooms/hero-luxury-showroom.jpg"
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-85 pointer-events-none select-none"
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(96deg, rgba(10,10,9,0.78) 0%, rgba(10,10,9,0.50) 44%, rgba(10,10,9,0.16) 100%)',
          }}
        />
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              'linear-gradient(180deg, rgba(10,10,9,0.28) 0%, rgba(10,10,9,0.06) 42%, rgba(10,10,9,0.82) 100%)',
          }}
        />

        {/* Üst Hero Metni: Sade, Net, Okunaklı */}
        <div className="relative max-w-7xl w-full mx-auto px-4 lg:px-10 pt-16 lg:pt-24 pb-12">
          <div className="max-w-3xl space-y-6">
            <div className="flex items-center gap-3">
              <span className="w-8 h-px bg-[#c9a277]" />
              <p className="text-[11px] font-mono uppercase tracking-[0.22em] text-[#e8cfa9] drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)]">
                İç Mimarlık &amp; Mobilya Sunum Platformu
              </p>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-[60px] font-bold tracking-[-0.03em] text-white leading-[1.04] drop-shadow-[0_2px_22px_rgba(0,0,0,0.5)]">
              Odayı 3B tasarla, mobilyayı gerçek mekânda 1:1 göster.
            </h1>

            <p className="text-sm sm:text-base text-stone-200 leading-relaxed max-w-2xl drop-shadow-[0_1px_12px_rgba(0,0,0,0.55)]">
              MekanAR ile Pinterest fotoğrafını saniyeler içinde 3B odaya çevirip V-Ray render ve
              3ds Max çıktısı alabilir, mobilyalarını uygulama indirmeden telefon kamerasında 1:1
              ölçüyle gösterebilirsin.
            </p>
          </div>
        </div>

        {/* Alt Hero: "Ne Yapmak İstiyorsun?" — 3 Ana Araca Tek Tıkla Doğrudan Giriş */}
        <div className="relative max-w-7xl w-full mx-auto px-4 lg:px-10 pb-10 lg:pb-14">
          <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-stone-300 drop-shadow-[0_1px_8px_rgba(0,0,0,0.65)] mb-3.5">
            Ne yapmak istiyorsun? Seç ve hemen başla
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 border border-white/15 bg-[#121210]/82 backdrop-blur-md divide-y md:divide-y-0 md:divide-x divide-white/15">
            {/* 01: Mimari 3B Stüdyo */}
            <a
              href="/mimari"
              className="group p-6 lg:p-7 flex flex-col justify-between gap-6 hover:bg-white/[0.06] transition"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#c9a277]">01</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
                </div>
                <h2 className="font-display text-lg font-bold text-white">Mimari 3B Oda Stüdyosu</h2>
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

            {/* 02: Canlı AR Kamera */}
            <button
              type="button"
              onClick={() => setActiveState({ product: stageProduct, mode: 'ar' })}
              className="group p-6 lg:p-7 text-left flex flex-col justify-between gap-6 hover:bg-white/[0.06] transition"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#c9a277]">02</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
                </div>
                <h2 className="font-display text-lg font-bold text-white">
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

            {/* 03: Fotoğraftan 3B Ürün / CAD Yükle */}
            <button
              type="button"
              onClick={() => {
                setGenMsg(null);
                setBuilderTab('ai');
                setShowBuilder(true);
              }}
              className="group p-6 lg:p-7 text-left flex flex-col justify-between gap-6 hover:bg-white/[0.06] transition"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono text-[#c9a277]">03</span>
                  <ArrowUpRight className="w-4 h-4 text-stone-400 group-hover:text-white group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition" />
                </div>
                <h2 className="font-display text-lg font-bold text-white">
                  Fotoğraftan 3B Ürün &amp; CAD
                </h2>
                <p className="text-xs text-stone-300 leading-relaxed">
                  Kendi mobilyanın fotoğrafını ya da hazır 3B dosyanı yükle; mağaza etiketleri ve
                  web siten için anında QR kodlu 1:1 AR modeli üret.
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

      {/* BÖLÜM 02: KURUMSAL TANITIM & CANLI ÖNCE/SONRA VİTRİNİ */}
      <section id="studyo" className="bg-[#faf8f4] border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-24 space-y-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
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
                      3B Sahne
                    </span>
                    <span className="absolute top-3 right-3 px-2.5 py-1 bg-white/95 text-stone-950 text-[10px] font-mono font-bold uppercase tracking-wider pointer-events-none">
                      Gün Işığı · V-Ray Render
                    </span>
                    <input
                      type="range"
                      min={8}
                      max={92}
                      value={showcaseSplitPct}
                      onChange={(e) => setShowcaseSplitPct(Number(e.target.value))}
                      aria-label="3B Sahne ve V-Ray Render karşılaştırma sürgüsü"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize z-10"
                    />
                  </>
                ) : showcaseTab === 'kitchen' ? (
                  <>
                    <img
                      src="/showcase/kitchen-sunlit-vray.jpg"
                      alt="Gün Işığında Modern Mutfak V-Ray Render"
                      className="w-full h-full object-cover block"
                    />
                    <span className="absolute top-3 left-3 px-2.5 py-1 bg-white/95 text-stone-950 text-[10px] font-mono font-bold uppercase tracking-wider">
                      Modern Mutfak · Gün Işığı V-Ray
                    </span>
                  </>
                ) : showcaseTab === 'bedroom' ? (
                  <>
                    <img
                      src="/showcase/bedroom-sunlit-vray.jpg"
                      alt="Gün Işığında Ahşap Çıtalı Yatak Odası V-Ray Render"
                      className="w-full h-full object-cover block"
                    />
                    <span className="absolute top-3 left-3 px-2.5 py-1 bg-white/95 text-stone-950 text-[10px] font-mono font-bold uppercase tracking-wider">
                      Yatak Odası · Gün Işığı V-Ray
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
                    { id: 'product3d' as const, no: '04', label: 'Canlı 360° AR' },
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

            {/* Sağ (5 sütun): Sade, Gerçekçi Mimari Değer Anlatımı */}
            <div className="lg:col-span-5 space-y-6">
              <div className="space-y-2.5">
                <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                  MekanAR Platformu
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-950 leading-tight">
                  Tek fotoğraf yükle, 3B oda kur ve sunum dosyanı dakikalar içinde hazırla.
                </h2>
              </div>

              <p className="text-sm text-stone-600 leading-relaxed">
                İç mimarlık ofisleri müşterinin getirdiği Pinterest fotoğrafını 15 saniyede
                ölçülendirilmiş 3B odaya dönüştürüp duvar rengi, parke, duvar çıtası ve mobilyaları
                canlı düzenler. Mobilya mağazaları ise yalnızca ürün fotoğrafından 1:1 ölçülü AR
                kataloğu oluşturur.
              </p>

              {/* Fotoğraftan 3B Ürün Kanıt Şeridi (Kompakt & Anlaşılır) */}
              <div className="border border-stone-200 bg-white p-4 flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src={lilacProduct.thumbUrl || '/ikea-thumbs/hasagac-lilac-sandalye.jpg'}
                    alt={lilacProduct.name}
                    className="w-14 h-14 object-cover border border-stone-200 shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-[10px] font-mono uppercase tracking-wider text-[#9c7349]">
                      Fotoğraftan 3B Örneği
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
                  AR&apos;da Gör
                </button>
              </div>

              <div className="flex flex-wrap gap-3 pt-1">
                <a
                  href="/mimari"
                  className="px-6 py-3.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition whitespace-nowrap"
                >
                  <span>Mimari Stüdyoyu Aç</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setGenMsg(null);
                    setBuilderTab('cad');
                    setShowBuilder(true);
                  }}
                  className="px-5 py-3.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-950 text-xs font-bold uppercase tracking-wider inline-flex items-center gap-2 transition whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>CAD Yükle</span>
                </button>
              </div>
            </div>
          </div>

          {/* 01–04 İnce Çizgili Mimari Bilgi Sütunu */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-l border-stone-300/80 bg-white">
            {[
              {
                no: '01',
                title: '15 Saniyede 3B Oda',
                desc: 'Herhangi bir salon, mutfak, banyo veya yatak odası fotoğrafı otomatik 3B sahneye dönüşür.',
              },
              {
                no: '02',
                title: 'Birebir V-Ray Render',
                desc: 'Düzenlediğiniz 3B sahneden tek tıkla sunum kalitesinde gün ışığı ve akşam render çıktısı alın.',
              },
              {
                no: '03',
                title: '3ds Max & A4 PDF Metraj',
                desc: 'Projeyi doğrudan 3ds Max paketi olarak indirin ya da müşteriye boya ve parke metrajlı A4 PDF verin.',
              },
              {
                no: '04',
                title: 'Uygulamasız 1:1 Canlı AR',
                desc: 'Müşteri ürün QR kodunu okutur, iPhone veya Android kamerasıyla gerçek ölçüsünde odasına yerleştirir.',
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

      {/* BÖLÜM 03: ARANABİLİR & SADELEŞTİRİLMİŞ 1:1 CANLI AR ÜRÜN KATALOĞU */}
      <main id="katalog" className="bg-white border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 mb-6 border-b border-stone-200">
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                1:1 Canlı AR Koleksiyonu
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-950">
                Hazır 3B Mobilya Kataloğu
              </h2>
              <p className="text-sm text-stone-600 max-w-xl">
                İstediğin ürünü ara, QR kodla telefonunda gerçek ölçüsüyle dene ya da 3B odanın içine
                yerleştir.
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
              <span>Kendi Ürününü Ekle</span>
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
                            className={`w-full h-full transition duration-500 group-hover:scale-[1.03] ${
                              isLifestylePhoto
                                ? 'object-cover object-center'
                                : 'object-contain p-5'
                            }`}
                          />
                        ) : (
                          <model-viewer
                            src={p.glbUrl}
                            loading="lazy"
                            camera-controls
                            auto-rotate
                            interaction-prompt="none"
                            shadow-intensity="1.2"
                            exposure="1.05"
                            environment-image="neutral"
                            camera-orbit="28deg 74deg auto"
                            style={{ width: '100%', height: '100%' }}
                          />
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
                          Canlı AR
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveState({ product: p, mode: 'planner', studioPreset: 'living' })
                          }
                          className="py-2.5 border border-stone-300 hover:border-stone-950 bg-white text-stone-900 text-xs font-semibold transition whitespace-nowrap"
                        >
                          3B Odada Dene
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

      {/* BÖLÜM 04: HİZMETLER & YETENEKLER (01–06 SADE MİMARİ GRİD) */}
      <section id="hizmetler" className="bg-[#faf8f4] border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                Platform Özellikleri
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-950">
                Mimarlık ofisleri ve mobilya markaları için tek çatı
              </h2>
            </div>
            <a
              href="/mimari"
              className="text-xs font-bold text-stone-950 hover:text-[#9c7349] inline-flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <span>Tüm araçları stüdyoda dene</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 border-t border-l border-stone-300/80 bg-white">
            {[
              {
                no: '01',
                title: 'Pinterest Fotoğrafından 3B Oda',
                desc: 'Salon, mutfak, banyo veya yatak odası fotoğrafını yükleyin; 60 gerçek mimari modülle oda saniyeler içinde 3B kurulsun.',
              },
              {
                no: '02',
                title: 'Tek Tıkla V-Ray Render',
                desc: '3B sahnede yaptığınız tüm renk, kaplama ve yerleşim değişikliklerini gün ışığı veya akşam atmosferinde fotogerçekçi renderlayın.',
              },
              {
                no: '03',
                title: '3ds Max Paketi & A4 Müşteri PDF',
                desc: 'Tasarlanan odayı tek tıkla 3ds Max kurulum paketi olarak dışa aktarın ya da boya ve parke metrajlı A4 sunum PDF’i üretin.',
              },
              {
                no: '04',
                title: 'Uygulamasız iPhone & Android AR',
                desc: 'Müşteriler mağazada veya web sitenizde tek QR kod okutarak mobilyayı 1:1 gerçek santimetre ölçüsüyle kendi odasına koyar.',
              },
              {
                no: '05',
                title: 'Fotoğraftan 3B Ürün & CAD Dönüşümü',
                desc: 'CAD çizimi olmayan mobilyaları 1–4 ürün fotoğrafından 3B modele çevirin ya da mevcut 3ds Max / OBJ dosyalarınızı 1:1 AR’a alın.',
              },
              {
                no: '06',
                title: '10 Marka Gerçek Malzeme Kütüphanesi',
                desc: 'Jotun, AGT lambri, Çamsan, Kastamonu, VitrA ve Mermerit serilerini gerçek renk kodlarıyla duvar ve zeminde anında deneyin.',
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
        <div className="max-w-7xl mx-auto px-4 lg:px-10 mb-10 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="space-y-1.5">
            <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
              Sektör Değerlendirmeleri
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-950">
              Showroom ve iç mimarlık ofislerinden görüşler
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

      {/* BÖLÜM 06: MİMARİ GALERİ (2x2 — 4 FARKLI ODA TİPİNDE GÜN IŞIĞI V-RAY PORTFÖYÜ) */}
      <section id="galeri" className="bg-[#faf8f4] border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div className="space-y-1.5">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                Mekân Portföyü
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-950">
                Salon, mutfak, yatak odası ve banyoda 3B tasarım örnekleri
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
                room: 'Mutfak Tasarımı',
                title: 'Kulpsuz Mat Vizon Mutfak & Kahvaltı Barı',
                sub: 'İki katlı üst dolaplar, kuvars tezgah, şelale ada ve cam küre bar sarkıtları',
              },
              {
                img: '/showcase/dining-sunlit-vray.jpg',
                no: '02',
                room: 'Yemek Odası',
                title: 'Traverten Masa & Işıklı Ceviz Vitrin',
                sub: 'Doğal gün ışığında masif meşe zemin, bukle sandalyeler ve vitrin aydınlatması',
              },
              {
                img: '/showcase/bedroom-sunlit-vray.jpg',
                no: '03',
                room: 'Yatak Odası',
                title: '3B Akustik Lambri Duvarlı Süit Oda',
                sub: 'Gerçek 3B ceviz çıta panel, gizli tavan LED’i ve balıksırtı meşe parke',
              },
              {
                img: '/showcase/bathroom-sunlit-vray.jpg',
                no: '04',
                room: 'Banyo & Spa',
                title: 'Traverten Spa Banyo & Yağmur Duş Seti',
                sub: 'Serbest oval küvet, mat siyah duş başlığı, havlupan ve arkadan LED’li ayna',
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
        <div className="max-w-7xl mx-auto px-4 lg:px-10 py-16 lg:py-20 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Sol: Kurumsal Bilgiler, Örnek Bağlantı & Harita */}
          <div className="lg:col-span-6 space-y-6">
            <div className="space-y-2">
              <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#9c7349]">
                İletişim &amp; Kurumsal Pilot
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-stone-950">
                Koleksiyonunuzu 1:1 Canlı AR&apos;a taşıyalım
              </h2>
              <p className="text-sm text-stone-600 leading-relaxed">
                Web sitenizdeki ürün sayfasına tek bağlantıyla &ldquo;Odanda Canlı Gör&rdquo; butonu
                ekleyin ya da showroom etiketlerine QR kod basın.
              </p>
            </div>

            <div className="border border-stone-200 bg-[#faf8f4] p-5 space-y-3">
              <p className="text-[10px] font-mono uppercase tracking-wider text-stone-500">
                Örnek Canlı AR Bağlantısı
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

          {/* Sağ: 3 Alanlı Sade Pilot Formu */}
          <div className="lg:col-span-6 border border-stone-200 bg-[#faf8f4] p-6 sm:p-8">
            <div className="border-b border-stone-200 pb-4 mb-5">
              <h3 className="font-display text-lg font-bold text-stone-950">
                Ücretsiz Showroom &amp; Ofis Pilotu İsteyin
              </h3>
              <p className="text-xs text-stone-600 mt-1">
                1 ürününüzü ücretsiz 1:1 Canlı AR&apos;a alıp kendi mağazanızda birlikte test edelim.
              </p>
            </div>

            {demoSubmitted ? (
              <div className="py-10 text-center space-y-3">
                <div className="w-10 h-10 mx-auto bg-stone-950 text-white flex items-center justify-center">
                  <Check className="w-5 h-5" />
                </div>
                <p className="font-display text-base font-bold text-stone-950">
                  Pilot talebiniz alındı
                </p>
                <p className="text-xs text-stone-600 max-w-sm mx-auto leading-relaxed">
                  <strong>{demoCompany}</strong> için Canlı AR ve 3B stüdyo pilot planlamasını en
                  kısa sürede <strong>{demoContact}</strong> üzerinden paylaşacağız.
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
                    Firma / Mimarlık Ofisi Adı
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
                    Telefon veya Kurumsal E-posta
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
                    Ürün / Proje Notu
                  </label>
                  <textarea
                    rows={4}
                    value={demoNote}
                    onChange={(e) => setDemoNote(e.target.value)}
                    placeholder="Örn: Sandalye ve yemek odası koleksiyonumuz için 1:1 Canlı AR testi istiyoruz."
                    className="w-full px-3.5 py-2.5 bg-white border border-stone-300 focus:border-stone-950 focus:outline-none text-xs text-stone-950 resize-none"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-3.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold uppercase tracking-wider transition"
                >
                  Ücretsiz Pilot Talep Et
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
            <span className="text-stone-400">Mimari 3B Stüdyo &amp; 1:1 Canlı AR</span>
          </div>
          <div className="flex items-center gap-6 text-[11px]">
            <a href="#studyo" className="hover:text-white transition whitespace-nowrap">
              Stüdyo
            </a>
            <a href="#katalog" className="hover:text-white transition whitespace-nowrap">
              Katalog
            </a>
            <a href="#hizmetler" className="hover:text-white transition whitespace-nowrap">
              Hizmetler
            </a>
            <a href="/mimari" className="hover:text-white transition whitespace-nowrap">
              Mimari 3B
            </a>
            <a href="#iletisim" className="hover:text-white transition whitespace-nowrap">
              İletişim
            </a>
          </div>
        </div>
      </footer>

      {/* Mobil Hızlı Erişim Çubuğu (MobileQuickBar) */}
      <div className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-stone-200 px-3 py-2 flex items-center gap-2">
        <a
          href="/mimari"
          className="flex-1 py-2.5 text-center bg-stone-950 text-white text-xs font-bold whitespace-nowrap"
        >
          Mimari Stüdyo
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
          <span>Canlı AR</span>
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
          + 3B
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
              <div className="flex items-center justify-between gap-2 px-3 py-2 bg-stone-900 border border-stone-800 text-[11px]">
                <span className="flex items-center gap-1.5 text-stone-300">
                  <HardDrive className="w-3.5 h-3.5 text-[#c9a277] shrink-0" />
                  <span>
                    {storageCfg.configured
                      ? `Kalıcı Kayıt Aktif · ${storageCfg.providerLabel}`
                      : 'Kalıcı Depo Bağlı Değil (Oturum İçi Önizleme)'}
                  </span>
                </span>
                {!storageCfg.configured && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowBuilder(false);
                      setShowServer(true);
                    }}
                    className="underline text-[#e0c09a] font-semibold shrink-0"
                  >
                    Bağla
                  </button>
                )}
              </div>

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
                  <div>
                    <label className="block text-[11px] text-stone-400 mb-1">
                      3B Yapay Zekâ Motoru
                    </label>
                    <select
                      value={aiEngineChoice}
                      onChange={(e) => setAiEngineChoice(e.target.value as ActiveAiEngine)}
                      className="w-full px-3 py-2 text-xs bg-stone-900 border border-stone-800 text-white"
                    >
                      <option value="runpod">RunPod Serverless · Hunyuan3D 2.1 Full PBR (2K · Önerilen)</option>
                      <option value="trellis">fal.ai · TRELLIS Çok-Açılı</option>
                      <option value="hunyuan">fal.ai · Hunyuan3D v2 PBR</option>
                    </select>
                  </div>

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
                    <div className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-800/70 p-2.5 space-y-1.5">
                      <p>
                        {aiEngineChoice === 'runpod'
                          ? 'RunPod Serverless bağlantısı yapılandırılmamış.'
                          : 'fal.ai API anahtarı henüz girilmemiş.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setShowBuilder(false);
                          setShowServer(true);
                        }}
                        className="underline font-bold text-white"
                      >
                        Motor Ayarlarını Aç →
                      </button>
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

      {/* Yönetici 3B GPU Motoru Ayarları Modalı */}
      {showServer && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          onClick={() => setShowServer(false)}
        >
          <div
            className="bg-white border border-stone-200 p-5 max-w-md w-full space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-stone-200 pb-3">
              <h3 className="font-display text-sm font-bold flex items-center gap-2 text-stone-950">
                <Server className="w-4 h-4" /> 3B Üretim &amp; Kalıcı Depo Ayarları
              </h3>
              <button type="button" onClick={() => setShowServer(false)} aria-label="Kapat">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 border border-stone-950 p-3.5 bg-[#faf8f4]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-stone-950 flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5" />
                  <span>0) Kalıcı Dosya Deposu (GPU Kullanmaz)</span>
                </span>
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                    storageCfg.configured
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-stone-300 bg-white text-stone-600'
                  }`}
                >
                  {storageCfg.configured
                    ? storageCfg.provider === 'r2'
                      ? 'R2 Aktif'
                      : 'Blob Aktif'
                    : 'Bağlı Değil'}
                </span>
              </div>
              <p className="text-[11px] text-stone-600 leading-relaxed">
                Üretilen 3B model buraya <strong>yalnızca 1 kez</strong> kaydedilir. Tüm müşteriler
                QR kodla doğrudan buradan indirip telefonun kendi AR özelliğiyle görüntüler; RunPod
                hiç çalışmaz.
              </p>
              <div className="p-2.5 bg-white border border-stone-200 text-[10.5px] text-stone-700 space-y-1 font-mono leading-relaxed">
                <p className="font-sans font-bold text-stone-950 text-[11px]">
                  Vercel Ortam Değişkenleri (İkisinden Biri Yeterli):
                </p>
                <p className="text-stone-800">
                  Cloudflare R2 (Önerilen): R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY,
                  R2_BUCKET_NAME, R2_PUBLIC_URL
                </p>
                <p className="text-stone-500">
                  veya Vercel Blob (2 Tık): BLOB_READ_WRITE_TOKEN
                </p>
              </div>
              {storageCfg.requiresPin && (
                <div>
                  <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                    Yönetici Depolama PIN Kodu (STORAGE_ADMIN_PIN)
                  </label>
                  <input
                    type="password"
                    value={cfgAdminPin}
                    onChange={(e) => setCfgAdminPin(e.target.value)}
                    placeholder="Yükleme ve silme için yönetici PIN"
                    className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                  />
                </div>
              )}
            </div>

            <div className="space-y-3 border border-stone-950 p-3.5 bg-[#faf8f4]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-stone-950">
                  1) RunPod Serverless Flex (Hunyuan3D 2.1 Full PBR · 2K)
                </span>
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                    runpod3dReady
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-stone-300 bg-white text-stone-600'
                  }`}
                >
                  {server3dCfg.runpod3dConfigured
                    ? 'Vercel Env Aktif'
                    : memberState.runpod3dEndpointId
                    ? 'Bağlı'
                    : 'Kapalı'}
                </span>
              </div>

              <div className="p-2.5 bg-white border border-stone-200 text-[11px] text-stone-700 space-y-1 leading-relaxed">
                <p className="font-bold text-stone-950">RunPod Endpoint İmajı &amp; Ölçek Ayarı:</p>
                <p className="font-mono text-[10px] text-stone-700 break-all">
                  ghcr.io/coskunerberke/mobilya-ar-worker:ar3d
                </p>
                <p className="font-mono text-[10px] text-stone-500">
                  Active Workers: 0 · Max Workers: 2 · Idle Timeout: 5 sn · FlashBoot: Açık
                </p>
              </div>

              <div className="space-y-2">
                <div>
                  <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                    RunPod GPU Sınıfı
                  </label>
                  <select
                    value={cfgRpTier}
                    onChange={(e) => setCfgRpTier(e.target.value as RunpodGpuTierId)}
                    className="w-full px-3 py-2 bg-white border border-stone-300 text-xs"
                  >
                    {Object.values(RUNPOD_GPU_TIERS).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.consoleName} ({t.cards})
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  value={cfgRpEp}
                  onChange={(e) => setCfgRpEp(e.target.value)}
                  placeholder="Endpoint ID (boşsa Vercel RUNPOD_ENDPOINT_ID kullanılır)"
                  className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                />
                <input
                  type="password"
                  value={cfgRpKey}
                  onChange={(e) => setCfgRpKey(e.target.value)}
                  placeholder="RUNPOD_API_KEY (rpa_...)"
                  className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-2.5 border border-stone-200 p-3.5 bg-[#faf8f4]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-stone-950">2) Opsiyonel Harici API · fal.ai</span>
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 border ${
                    falReady
                      ? 'border-stone-950 bg-stone-950 text-white'
                      : 'border-stone-300 bg-white text-stone-600'
                  }`}
                >
                  {server3dCfg.falConfigured ? 'Vercel Env Aktif' : memberState.falApiKey ? 'Bağlı' : 'Opsiyonel'}
                </span>
              </div>
              <input
                type="password"
                value={cfgFalKey}
                onChange={(e) => setCfgFalKey(e.target.value)}
                placeholder="FAL_KEY (fal_...)"
                className="w-full px-3 py-2 bg-white border border-stone-300 text-xs font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-stone-700 mb-1">
                Varsayılan Fotoğraftan 3B Motoru
              </label>
              <select
                value={cfgEngine}
                onChange={(e) => setCfgEngine(e.target.value as ActiveAiEngine)}
                className="w-full px-3 py-2 bg-white border border-stone-300 text-xs"
              >
                <option value="runpod">RunPod Serverless · Hunyuan3D 2.1 Full PBR (2K)</option>
                <option value="trellis">fal.ai · TRELLIS</option>
                <option value="hunyuan">fal.ai · Hunyuan3D v2</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => {
                saveStoragePin(cfgAdminPin);
                const next = update3DEngineCredentials({
                  falApiKey: cfgFalKey,
                  runpod3dEndpointId: cfgRpEp,
                  runpodApiKey: cfgRpKey,
                  runpodGpuTier: cfgRpTier,
                  preferredAiEngine: cfgEngine,
                });
                setMemberState(next);
                setAiEngineChoice(next.preferredAiEngine);
                setShowServer(false);
              }}
              className="w-full py-2.5 bg-stone-950 hover:bg-stone-800 text-white text-xs font-bold"
            >
              Ayarları Kaydet
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
