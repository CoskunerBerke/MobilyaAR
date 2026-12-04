/**
 * MekanAR Mimari Stüdyo — Pinterest'ten Birebir 3B Oda & Fotogerçekçi Render API'si
 *
 * Google Gemini API (Google AI Studio) kullanır:
 *   1) action=config          -> Sunucuda GEMINI_API_KEY / RunPod tanımlı mı bildirir
 *   2) action=analyze         -> gemini-2.5-flash ile Pinterest oda fotoğrafından:
 *                                 - duvar rengi/dokusu, zemin malzemesi/rengi, perde & güneş tonu
 *                                 - odadaki tüm eşyaların (şömine, TV ünitesi, koltuk, sehpa, berjer vb.)
 *                                   2D konum kutusu, gerçek cm tahmini ve oda yerleşimini çıkarır
 *   3) action=isolate         -> gemini-2.5-flash-image ile seçilen tekil eşyayı (örn. şömine/TV/koltuk)
 *                                 birebir tasarımını koruyarak önü açık bembeyaz stüdyo ürününe izole eder;
 *                                 ardından RunPod Hunyuan3D-2.1 2K PBR motoru bunu birebir 3B .GLB'ye çevirir!
 *   4) action=photorealRender -> gemini-2.5-flash-image ile 3B odanın anlık görüntüsünü mimari
 *                                 geometrisini bozmadan V-Ray / Corona kalitesinde sunum render'ına çevirir.
 */

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
// Paid-Tier flagship spatial Vision first: gemini-3.5-flash answers in ~12-15s with full wallZones/furniture accuracy!
// Sequential fallback only if primary fails -> cuts latency >55% (14s vs 35s) & stays strictly <50s (<60s Vercel cap).
const VISION_WAVES = [
  ['gemini-3.5-flash'],
  ['gemini-2.5-flash', 'gemini-3.8-flash'],
  ['gemini-3.7-flash', 'gemini-2.5-pro'],
];
const VISION_MODELS = VISION_WAVES.flat();
const IMAGE_MODELS = [
  'gemini-3.1-flash-image',
  'gemini-3.1-flash-lite-image',
  'gemini-3-pro-image',
  'gemini-3.1-flash-image-preview',
  'gemini-nano-banana-2.1',
  'gemini-2.5-flash-image',
];

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-gemini-key, x-openai-key, x-groq-key, x-openrouter-key');
}

function splitDataUrl(dataUrl) {
  const m = String(dataUrl || '').match(/^data:([^;]+);base64,(.+)$/s);
  if (!m) return null;
  return { mimeType: m[1], data: m[2] };
}

function classifyKey(raw) {
  const k = String(raw || '').trim();
  if (!k) return null;
  if (k.startsWith('gsk_')) return { provider: 'groq', key: k };
  if (k.startsWith('sk-or-')) return { provider: 'openrouter', key: k };
  if (k.startsWith('sk-')) return { provider: 'openai', key: k };
  return { provider: 'gemini', key: k };
}

function resolveProviderKeys(req) {
  const headerBox = classifyKey(req.headers['x-gemini-key']);
  const keys = {
    gemini: String(process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '').trim(),
    groq: String(req.headers['x-groq-key'] || process.env.GROQ_API_KEY || '').trim(),
    openai: String(req.headers['x-openai-key'] || process.env.OPENAI_API_KEY || '').trim(),
    openrouter: String(req.headers['x-openrouter-key'] || process.env.OPENROUTER_API_KEY || '').trim(),
    preferred: null,
  };
  if (headerBox) {
    keys[headerBox.provider] = headerBox.key;
    keys.preferred = headerBox.provider;
  }
  return keys;
}

function getGeminiKey(req) {
  return resolveProviderKeys(req).gemini;
}

async function discoverFallbackModels(apiKey, mode, alreadyTried) {
  try {
    const resp = await fetch(`${GEMINI_BASE}?pageSize=100&key=${encodeURIComponent(apiKey)}`);
    if (!resp.ok) return [];
    const data = await resp.json().catch(() => null);
    const list = Array.isArray(data?.models) ? data.models : [];
    const candidates = list
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter((name) => name && !alreadyTried.has(name));

    if (mode === 'image') {
      return candidates
        .filter((n) => /image|banana/i.test(n) && !/imagen/i.test(n))
        .reverse()
        .slice(0, 4);
    }
    return candidates
      .filter(
        (n) =>
          /^(gemini-|gemma-)/i.test(n) &&
          !/image|tts|audio|live|embedding|robotics|computer-use|1\.5|2\.0|deep-research|transcribe/i.test(n)
      )
      .reverse()
      .slice(0, 4);
  } catch {
    return [];
  }
}

async function callSingleGeminiModel(
  apiKey,
  model,
  body,
  timeoutMs = 42000,
  expectJson = false,
  disableThinkingCap = false,
  validateParsed = null
) {
  const url = `${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  let payload = body;
  if (/^gemma-/i.test(model) || /omni/i.test(model)) {
    const cfg = { ...(body.generationConfig || {}) };
    delete cfg.responseMimeType;
    delete cfg.thinkingConfig;
    cfg.maxOutputTokens = Math.max(cfg.maxOutputTokens || 4096, 8192);
    payload = { ...body, generationConfig: cfg };
  } else if (expectJson && !disableThinkingCap && /^gemini-3/i.test(model)) {
    // Cap Gemini 3.x reasoning latency (LOW keeps full spatial precision while responding in ~4-10s instead of 25-45s!)
    const cfg = { ...(body.generationConfig || {}) };
    if (!cfg.thinkingConfig) {
      cfg.thinkingConfig = { thinkingLevel: 'LOW' };
    }
    payload = { ...body, generationConfig: cfg };
  }
  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await resp.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* raw error */
  }
  if (!resp.ok && resp.status === 400 && !disableThinkingCap && /thinking/i.test(text)) {
    return callSingleGeminiModel(apiKey, model, body, timeoutMs, expectJson, true, validateParsed);
  }
  if (resp.ok && json) {
    const parts = json?.candidates?.[0]?.content?.parts || [];
    if (parts.length > 0) {
      if (expectJson) {
        let parsed = parseJsonResponse(extractText(json));
        if (typeof validateParsed === 'function') {
          parsed = validateParsed(parsed);
        }
        return { model, json, parsed };
      }
      return { model, json };
    }
  }
  const errMsg = json?.error?.message || text.slice(0, 140) || `HTTP ${resp.status}`;
  const err = new Error(`${model} (${resp.status}): ${errMsg.slice(0, 120)}`);
  err.status = resp.status;
  throw err;
}

async function callGeminiWithFallback(apiKey, models, body, mode = 'vision', validateParsed = null) {
  const statusMap = [];
  const errors = [];
  const tried = new Set();
  const recordErr = (model, e) => {
    const isTimeout = e?.name === 'TimeoutError' || e?.name === 'AbortError' || /timeout|aborted/i.test(String(e?.message || ''));
    const st = e?.status || (isTimeout ? 'TIMEOUT' : /JSON|EMPTY/i.test(String(e?.message || '')) ? 'EMPTY_JSON' : 'ERR');
    statusMap.push(`${model}:${st}`);
    errors.push(e?.message || String(e));
  };

  // For Vision: race COMPLETELY SEPARATE serving pools in parallel waves -> beats 503 spikes & rejects empty JSON!
  if (mode === 'vision') {
    for (const wave of VISION_WAVES) {
      const waveModels = wave.filter((m) => !tried.has(m));
      if (waveModels.length === 0) continue;
      waveModels.forEach((m) => tried.add(m));
      try {
        const winner = await Promise.any(
          waveModels.map((m) =>
            callSingleGeminiModel(
              apiKey,
              m,
              body,
              /3\.5-flash$/.test(m) ? 24000 : /2\.5-pro$/.test(m) ? 16000 : 18000,
              true,
              false,
              validateParsed
            ).catch((e) => {
              recordErr(m, e);
              throw e;
            })
          )
        );
        return winner;
      } catch {
        // Check if every failure was invalid API key (401/403) — fail fast
        if (errors.length > 0 && errors.every((m) => /\((401|403)\)/.test(m))) {
          throw new Error(errors[0]);
        }
      }
    }

    // One brief jittered retry wave if transient 503 high-demand spike hit every pool
    const had503 = statusMap.some((s) => s.endsWith(':503'));
    if (had503) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        return await Promise.any(
          ['gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-3.5-flash'].map((m) =>
            callSingleGeminiModel(apiKey, m, body, 14000, true, false, validateParsed).catch((e) => {
              recordErr(`${m}[retry]`, e);
              throw e;
            })
          )
        );
      } catch {
        /* fall through to summary */
      }
    }

    const summary = statusMap.join(', ');
    if (had503) {
      throw new Error(
        `Yapay zekâ görsel analiz sunucuları şu an yoğun (503). Lütfen birkaç saniye sonra tekrar deneyin.`
      );
    }
    throw new Error(`Gemini Vision başarısız: ${summary || errors[0] || 'Bilinmeyen hata'}`);
  }

  // Image generation mode: sequential fallback across image models (32s budget prevents double-billing timed-out renders)
  for (const model of models) {
    if (tried.has(model)) continue;
    tried.add(model);
    try {
      return await callSingleGeminiModel(apiKey, model, body, 32000, false);
    } catch (e) {
      errors.push(e.message || String(e));
      if (e.status === 401 || e.status === 403) throw e;
    }
  }
  throw new Error(errors.slice(0, 3).join(' | ') || 'Gemini görsel üretimi başarısız oldu.');
}

function extractInlineImage(json) {
  const candidates = json?.candidates || [];
  for (const cand of candidates) {
    const parts = cand?.content?.parts || [];
    for (const part of parts) {
      const inline = part.inlineData || part.inline_data;
      if (inline?.data) {
        const mime = inline.mimeType || inline.mime_type || 'image/png';
        return `data:${mime};base64,${inline.data}`;
      }
    }
  }
  return null;
}

function extractText(json) {
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const visible = parts.filter((p) => !p.thought && typeof p.text === 'string' && p.text.trim().length > 0);
  const fallbackText = parts.filter((p) => typeof p.text === 'string' && p.text.trim().length > 0);
  const source = visible.length > 0 ? visible : fallbackText;
  return source.map((p) => p.text || '').join('\n').trim();
}

/**
 * Normalizes any Vision model JSON into strict { roomStyle, detectedObjects } format so minor
 * field-name drifts (e.g. `objects`, `items`, `furniture`, `room_style`, or top-level array)
 * NEVER silently degrade into 0 detected items!
 */
function normalizeAnalyzePayload(raw) {
  const unwrapped =
    raw && typeof raw === 'object' && !Array.isArray(raw) && raw.data && typeof raw.data === 'object'
      ? raw.data
      : raw && typeof raw === 'object' && !Array.isArray(raw) && raw.result && typeof raw.result === 'object'
      ? raw.result
      : raw;

  const rawList = Array.isArray(unwrapped)
    ? unwrapped
    : Array.isArray(unwrapped?.detectedObjects)
    ? unwrapped.detectedObjects
    : Array.isArray(unwrapped?.detected_objects)
    ? unwrapped.detected_objects
    : Array.isArray(unwrapped?.objects)
    ? unwrapped.objects
    : Array.isArray(unwrapped?.items)
    ? unwrapped.items
    : Array.isArray(unwrapped?.furniture)
    ? unwrapped.furniture
    : [];

  const roomStyle =
    (unwrapped && !Array.isArray(unwrapped)
      ? unwrapped.roomStyle || unwrapped.room_style || unwrapped.style || null
      : null) || null;

  const FREESTANDING_DEFAULT_KINDS = new Set([
    'desk',
    'dining_table',
    'dining_chair',
    'office_chair',
    'coffee_table_rect',
    'coffee_table_round',
    'armchair',
    'ottoman',
    'bar_stool',
    'dining_bench',
    'potted_plant',
    'floor_lamp',
  ]);
  const LARGE_FRAME_ALLOWED_KINDS = new Set([
    'rug_custom',
    'sofa',
    'l_sofa',
    'bed_frame',
    'bunk_bed',
    'wardrobe',
    'corner_wardrobe',
    'built_in_bookcase',
    'tv_wall_unit',
    'arched_niche',
    'kitchen_counter',
    'kitchen_upper_cabinet',
    'window_seat_bench',
    'stairs',
  ]);

  const detectedObjects = rawList
    .filter((o) => o && typeof o === 'object')
    .map((o, idx) => {
      const boxRaw = Array.isArray(o.box2d)
        ? o.box2d
        : Array.isArray(o.bbox)
        ? o.bbox
        : Array.isArray(o.box)
        ? o.box
        : null;
      const hasValidBox =
        Array.isArray(boxRaw) &&
        boxRaw.length === 4 &&
        boxRaw.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
        boxRaw[2] > boxRaw[0] + 12 &&
        boxRaw[3] > boxRaw[1] + 12;
      const box2d = hasValidBox
        ? [
            Math.max(0, Math.min(995, Math.round(boxRaw[0]))),
            Math.max(0, Math.min(995, Math.round(boxRaw[1]))),
            Math.max(5, Math.min(1000, Math.round(boxRaw[2]))),
            Math.max(5, Math.min(1000, Math.round(boxRaw[3]))),
          ]
        : [220, 200, 820, 800];
      const kindStr = String(o.parametricKind || '').trim();
      const defaultWall =
        o.mountMode === 'wall'
          ? 'north'
          : FREESTANDING_DEFAULT_KINDS.has(kindStr)
          ? 'center'
          : 'north';
      const boxAreaRatio = ((box2d[2] - box2d[0]) * (box2d[3] - box2d[1])) / 1_000_000;
      const isBogusEmptyWallBox =
        (!hasValidBox && (o.mountMode === 'wall' || kindStr === 'wall_art')) ||
        (boxAreaRatio > 0.56 &&
          !LARGE_FRAME_ALLOWED_KINDS.has(kindStr) &&
          (o.mountMode === 'wall' ||
            kindStr === 'wall_art' ||
            kindStr === 'wall_mirror' ||
            kindStr === 'wall_tv' ||
            /duvar|wall|perde|projeksiyon|ekran|screen|bo[şs]/i.test(String(o.nameTr || o.name || ''))));
      return {
        ...o,
        _dropBogusBox: isBogusEmptyWallBox,
        id: String(o.id || `item-${idx + 1}`),
        nameTr: String(o.nameTr || o.name || o.title || o.label || `Mobilya ${idx + 1}`),
        category: String(o.category || 'Mobilya'),
        box2d,
        widthCm: Number(o.widthCm || o.width_cm || 120) || 120,
        depthCm: Number(o.depthCm || o.depth_cm || 70) || 70,
        heightCm: Number(o.heightCm || o.height_cm || 80) || 80,
        mountMode: o.mountMode || o.mount_mode || 'floor',
        suggestedWall: o.suggestedWall || o.suggested_wall || defaultWall,
        floorLevel: o.floorLevel === 1 ? 1 : 0,
        elevationCm: Number.isFinite(Number(o.elevationCm ?? o.elevation_cm)) ? Number(o.elevationCm ?? o.elevation_cm) : 0,
        anchorToId: String(o.anchorToId || o.anchor_to_id || ''),
        relation: o.relation || 'none',
        relativeX: Number.isFinite(Number(o.relativeX ?? o.relative_x)) ? Number(o.relativeX ?? o.relative_x) : 0,
        relativeZ: Number.isFinite(Number(o.relativeZ ?? o.relative_z)) ? Number(o.relativeZ ?? o.relative_z) : 0,
        facingDeg: Number.isFinite(Number(o.facingDeg ?? o.facing_deg)) ? Number(o.facingDeg ?? o.facing_deg) : 0,
        visualDescriptionEn: String(o.visualDescriptionEn || o.description || o.nameTr || 'modern furniture'),
      };
    })
    .filter((o) => !o._dropBogusBox)
    .map(({ _dropBogusBox, ...clean }) => clean);

  return { roomStyle, detectedObjects };
}

function parseJsonResponse(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // Salvage truncated detectedObjects array if output hit token limit mid-item
        const slice = cleaned.slice(start);
        const arrIdx = slice.indexOf('"detectedObjects"');
        if (arrIdx !== -1) {
          const lastObjEnd = slice.lastIndexOf('},');
          const lastCompleteEnd = slice.lastIndexOf('}');
          const cutPos = lastObjEnd > arrIdx ? lastObjEnd + 1 : lastCompleteEnd > arrIdx ? lastCompleteEnd + 1 : -1;
          if (cutPos > arrIdx) {
            try {
              return JSON.parse(slice.slice(0, cutPos) + ']}');
            } catch {
              /* fall through */
            }
          }
        }
      }
    }
    throw new Error('Gemini JSON yanıtı ayrıştırılamadı.');
  }
}

const VALID_ARCHETYPES =
  '"sofa" | "l_sofa" | "armchair" | "coffee_table_round" | "coffee_table_rect" | "dining_table" | "dining_chair" | "dining_bench" | "window_seat_bench" | "shoe_bench" | "bar_stool" | "desk" | "office_chair" | "vanity_table" | "bed_frame" | "bunk_bed" | "crib" | "nightstand" | "wardrobe" | "corner_wardrobe" | "dresser" | "coat_rack" | "bookshelf" | "built_in_bookcase" | "upper_bookcase" | "arched_niche" | "sideboard" | "console_table" | "tv_baza" | "tv_wall_unit" | "wall_tv" | "wall_shelf" | "linear_fireplace" | "fireplace_marble" | "kitchen_counter" | "kitchen_upper_cabinet" | "kitchen_island" | "kitchen_pantry" | "range_hood" | "built_in_oven" | "dishwasher" | "fridge" | "kitchen_appliance" | "toilet_wc" | "bathroom_vanity" | "sink_faucet" | "shower_cabin" | "shower_set" | "bathtub" | "towel_warmer" | "bathroom_mirror" | "bathroom_shelf" | "laundry_basket" | "storage_basket" | "washer" | "decorative_vase" | "book_stack" | "throw_pillow" | "potted_plant" | "chandelier" | "floor_lamp" | "table_lamp" | "wall_sconce" | "wall_clock" | "radiator" | "rug_custom" | "wall_mirror" | "wall_art" | "ottoman" | "hanging_chair" | "stairs" | "ac_unit"';

async function callOpenAICompatibleVision({ endpoint, apiKey, models, prompt, imageDataUrls, label, extraHeaders = {} }) {
  if (!apiKey) throw new Error(`${label} anahtarı eksik.`);
  const content = [{ type: 'text', text: prompt }];
  for (const url of imageDataUrls) {
    if (url) content.push({ type: 'image_url', image_url: { url } });
  }
  const errs = [];
  for (const model of models) {
    try {
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          ...extraHeaders,
        },
        body: JSON.stringify({
          model,
          temperature: 0.15,
          max_tokens: 4096,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content }],
        }),
        signal: AbortSignal.timeout(24000),
      });
      const txt = await r.text();
      if (!r.ok) {
        errs.push(`${label}/${model}:${r.status}`);
        continue;
      }
      const j = JSON.parse(txt);
      const out = j?.choices?.[0]?.message?.content;
      if (out) {
        return { model: `${label}:${model}`, parsed: parseJsonResponse(out) };
      }
    } catch (e) {
      errs.push(`${label}/${model}:${e?.name || 'ERR'}`);
    }
  }
  throw new Error(`${label} Vision başarısız: ${errs.join(', ')}`);
}

async function runMultiProviderVision({ keys, prompt, imageDataUrls, geminiBody, validateParsed = null }) {
  const runners = {};
  if (keys.gemini) {
    runners.gemini = async () => {
      const win = await callGeminiWithFallback(keys.gemini, VISION_MODELS, geminiBody, 'vision', validateParsed);
      return { model: win.model, parsed: win.parsed || parseJsonResponse(extractText(win.json)) };
    };
  }
  if (keys.groq) {
    runners.groq = () =>
      callOpenAICompatibleVision({
        endpoint: 'https://api.groq.com/openai/v1/chat/completions',
        apiKey: keys.groq,
        models: ['meta-llama/llama-4-maverick-17b-128e-instruct', 'meta-llama/llama-4-scout-17b-16e-instruct'],
        prompt,
        imageDataUrls,
        label: 'groq',
      });
  }
  if (keys.openai) {
    runners.openai = () =>
      callOpenAICompatibleVision({
        endpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: keys.openai,
        models: ['gpt-4.1-mini', 'gpt-4o-mini'],
        prompt,
        imageDataUrls,
        label: 'openai',
      });
  }
  if (keys.openrouter) {
    runners.openrouter = () =>
      callOpenAICompatibleVision({
        endpoint: 'https://openrouter.ai/api/v1/chat/completions',
        apiKey: keys.openrouter,
        models: ['google/gemini-2.5-flash', 'openai/gpt-4.1-mini', 'meta-llama/llama-4-maverick'],
        prompt,
        imageDataUrls,
        label: 'openrouter',
        extraHeaders: { 'HTTP-Referer': 'https://mobilya-ar.vercel.app', 'X-Title': 'MekanAR Mimari' },
      });
  }

  const runChecked = async (fn) => {
    const out = await fn();
    if (typeof validateParsed === 'function') {
      out.parsed = validateParsed(out.parsed);
    }
    return out;
  };

  // If user explicitly pasted a specific provider key in the UI box, try it first!
  if (keys.preferred && runners[keys.preferred]) {
    try {
      return await runChecked(runners[keys.preferred]);
    } catch (prefErr) {
      const others = Object.entries(runners)
        .filter(([name]) => name !== keys.preferred)
        .map(([, fn]) => runChecked(fn));
      if (others.length === 0) throw prefErr;
      return await Promise.any(others);
    }
  }

  const all = Object.values(runners).map((fn) => runChecked(fn));
  if (all.length === 0) {
    throw new Error('Vision API anahtarı eksik (GEMINI_API_KEY, GROQ_API_KEY, OPENAI_API_KEY veya OPENROUTER_API_KEY).');
  }
  return all.length === 1 ? await all[0] : await Promise.any(all);
}

export default async function handler(req, res) {
  setCors(res);
  if (req.method === 'OPTIONS') return res.status(200).end();

  const action = String(req.query?.action || req.body?.action || 'config');

  if (action === 'config') {
    const key = getGeminiKey(req);
    const envGemini = Boolean(String(process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '').trim());
    const envRunpod = Boolean(
      String(process.env.RUNPOD_API_KEY || '').trim() &&
        String(process.env.RUNPOD_3D_ENDPOINT_ID || process.env.RUNPOD_ENDPOINT_ID || '').trim()
    );
    let availableModels;
    if (req.query?.models === '1' && key) {
      try {
        const mr = await fetch(`${GEMINI_BASE}?pageSize=100&key=${encodeURIComponent(key)}`);
        const md = await mr.json().catch(() => null);
        availableModels = (md?.models || [])
          .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
          .map((m) => String(m.name || '').replace(/^models\//, ''));
      } catch {
        availableModels = [];
      }
    }
    return res.status(200).json({
      ok: true,
      geminiConfigured: envGemini,
      groqConfigured: Boolean(String(process.env.GROQ_API_KEY || '').trim()),
      openaiConfigured: Boolean(String(process.env.OPENAI_API_KEY || '').trim()),
      openrouterConfigured: Boolean(String(process.env.OPENROUTER_API_KEY || '').trim()),
      runpodConfigured: envRunpod,
      visionModel: VISION_MODELS[0],
      imageModel: IMAGE_MODELS[0],
      ...(availableModels ? { availableModels } : {}),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Yalnızca POST desteklenir.' });
  }

  const keys = resolveProviderKeys(req);
  const apiKey = keys.gemini;
  if (!keys.gemini && !keys.groq && !keys.openai && !keys.openrouter) {
    return res.status(400).json({
      ok: false,
      error: 'Vision API anahtarı eksik. GEMINI_API_KEY, GROQ_API_KEY (ücretsiz) veya OPENAI_API_KEY ekleyin.',
    });
  }

  try {
    if (action === 'fetchImage') {
      const rawUrl = String(req.body?.url || '').trim();
      let parsedUrl;
      try {
        parsedUrl = new URL(rawUrl);
      } catch {
        return res.status(400).json({ ok: false, error: 'Geçersiz görsel adresi.' });
      }
      if (parsedUrl.protocol !== 'https:') {
        return res.status(400).json({ ok: false, error: 'Yalnızca HTTPS görsel adresleri desteklenir.' });
      }
      const host = parsedUrl.hostname.toLowerCase();
      if (
        host === 'localhost' ||
        host.endsWith('.local') ||
        /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|::1|\[::1\])/.test(host)
      ) {
        return res.status(400).json({ ok: false, error: 'Geçersiz görsel sunucusu.' });
      }
      const imgResp = await fetch(parsedUrl.toString(), {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MekanAR/1.0)' },
        signal: AbortSignal.timeout(12000),
      });
      if (!imgResp.ok) {
        return res.status(502).json({ ok: false, error: `Görsel alınamadı (HTTP ${imgResp.status}).` });
      }
      const ct = (imgResp.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!ct.startsWith('image/')) {
        return res.status(400).json({ ok: false, error: 'Sürüklenen bağlantı geçerli bir görsel değil.' });
      }
      const buf = Buffer.from(await imgResp.arrayBuffer());
      if (buf.byteLength > 10 * 1024 * 1024) {
        return res.status(413).json({ ok: false, error: 'Görsel 10 MB sınırını aşıyor.' });
      }
      return res.status(200).json({
        ok: true,
        dataUrl: `data:${ct};base64,${buf.toString('base64')}`,
      });
    }

    if (action === 'analyze') {
      const { imageDataUrl, roomWidthM = 5.4, roomDepthM = 4.8, roomCeilingM = 2.85, userPrompt = '' } = req.body || {};
      const img = splitDataUrl(imageDataUrl);
      if (!img) {
        return res.status(400).json({ ok: false, error: 'Geçerli bir oda fotoğrafı gönderin.' });
      }

      const cleanFocus = String(userPrompt || '').trim();
      const focusDirective = cleanFocus
        ? `\nCRITICAL USER FOCUS & EXCLUSION INSTRUCTION (HIGHEST PRIORITY — OBEY STRICTLY, OVERRIDES ITEM COUNT RULES):\n"${cleanFocus}"\n- Detect ONLY the furniture/items requested by the user above (even if that means returning only 1, 2, or 3 items!).\n- STRICTLY EXCLUDE any clutter, flowers, vases, tabletop lamps, frames, rugs, or walls/items the user asked NOT to model.\n`
        : '';

      const prompt = `You are a senior interior architect and precision 3D spatial layout reconstruction expert.${focusDirective}
Analyze this interior room photo carefully and reconstruct EVERY architectural layer (including 2nd-floor mezzanines / lofts if present!) and ${cleanFocus ? 'ONLY the requested' : 'EVERY visible'} piece of furniture, lighting, rug, plant, mirror, artwork, and staircase with ACCURATE 3D floor-plan coordinates for a ${roomWidthM}m × ${roomDepthM}m room.

COORDINATE SYSTEM (CRITICAL — match the photo's spatial layout faithfully!):
- Imagine looking into the room from the front-open viewer side:
  * "north" wall = back-right / primary rear wall (z = -1.0)
  * "west" wall = back-left / left side wall (x = -1.0)
  * "east" wall = right side wall (x = +1.0)
  * "south" wall = front edge closest to viewer (z = +1.0)
- relativeX: -0.90 (left/west wall) to +0.90 (right/east wall)
- relativeZ: -0.90 (back/north wall) to +0.90 (front/south edge)
- facingDeg: 0 = faces +Z (front/south), 180 = faces -Z (back/north), 90 = faces +X (east/right), -90 = faces -X (west/left).
  * Example: a bed whose headboard touches the north/back wall has suggestedWall="north", facingDeg=0.
  * Example: a staircase climbing from front (+Z) up to a north mezzanine has facingDeg=0 (treads rise from +Z toward -Z).
- floorLevel: 0 = ground floor, 1 = UPPER 2ND FLOOR / MEZZANINE PLATFORM! (Only use 1 if hasMezzanine is true!)

Return ONLY valid JSON with this exact schema:
{
  "roomStyle": {
    "styleNameTr": "string (e.g. Modern Çıtalı TV Duvarlı Salon)",
    "summaryTr": "string (1 concise Turkish sentence describing the ambiance, wall panels & layout)",
    "wallColorHex": "#RRGGBB",
    "accentWallColorHex": "#RRGGBB",
    "accentWall": "north" | "west" | "east" | "south" (which wall has the primary feature cladding/motif — usually "north" for TV/fireplace/bed walls!),
    "wallPattern": "smooth" | "boiserie" | "slats" | "concrete" | "stone" | "wallpaper" | "marble" | "mirror",
    "perWallFinishes": {
      "north": { "colorHex": "#RRGGBB", "pattern": "smooth" | "boiserie" | "slats" | "concrete" | "stone" | "wallpaper" | "marble" | "mirror" },
      "west": { "colorHex": "#RRGGBB", "pattern": "smooth" | "boiserie" | "slats" | "concrete" | "stone" | "wallpaper" | "marble" | "mirror" },
      "east": { "colorHex": "#RRGGBB", "pattern": "smooth" | "boiserie" | "slats" | "concrete" | "stone" | "wallpaper" | "marble" | "mirror" }
    },
    "wallZones": [
      {
        "wall": "north" | "west" | "east" | "south",
        "labelTr": "short Turkish label (e.g. Ahşap Akustik Çıta Panel, TV Arkası Mermer/Beton Panel, Duvar Çıta Motifi)",
        "startRatio": number (0.0 left edge to 1.0 right edge along that wall),
        "endRatio": number (0.0 to 1.0, must be > startRatio),
        "bottomCm": number (0 for floor-to-ceiling panel),
        "heightCm": number (285 for full height),
        "pattern": "smooth" | "boiserie" | "slats" | "concrete" | "stone" | "wallpaper" | "marble" | "mirror",
        "colorHex": "#RRGGBB"
      }
    ],
    "floorMaterial": "herringbone_oak" | "plank_oak" | "plank_walnut" | "travertine" | "marble" | "microcement" | "terrazzo",
    "floorTintHex": "#RRGGBB",
    "curtainColorHex": "#RRGGBB",
    "curtainStyle": "none" | "sheer_and_drape" | "sheer_only" | "roman_blind",
    "suggestedSunHour": number (between 9 and 18),
    "suggestedCeilingCm": number (285 for normal 1-story room, 410 for 2-story mezzanine/loft),
    "hasVisibleWindow": boolean (true if exterior window OR floor-to-ceiling window curtains are clearly visible in the photo),
    "primaryWindowWall": "north" | "west" | "east" | "south",
    "windowWalls": ["east"] (array of ALL walls visibly covered by windows or floor-to-ceiling curtains, e.g. ["west","north"] for corner curtains, [] if none),
    "windowSillHeightCm": number (EXACT height of window sill from floor in cm: 10 for floor-to-ceiling French/balcony doors, 80..105 for standard raised-sill windows, 130..160 for high clerestory windows),
    "windowFrameColorHex": "#RRGGBB (EXACT visible window frame color, e.g. #f4f3ef for white PVC/wood, #232325 for matte black metal, #8f6d4c for natural oak)",
    "windowHasDeepSill": boolean (true if window has a raised sill >= 45cm or visibly carries plants/books/decor on its windowsill ledge),
    "hasCeilingLedCove": boolean (true if recessed warm LED ceiling cove / perimeter lighting is visible),
    "hasMezzanine": boolean,
    "mezzanine": {
      "anchorWall": "north" | "east" | "west" | "south",
      "heightCm": number (typically 195..220 for 2-story loft deck top),
      "depthRatio": number (0.45..0.62 fraction of room depth),
      "widthRatio": number (0.65..1.0; use ~0.76 if stairs climb on one side!),
      "stairGapSide": "west" | "east" | "none",
      "railingStyle": "none" | "glass" | "metal",
      "deckColorHex": "#RRGGBB"
    }
  },
  "detectedObjects": [
    {
      "id": "unique-slug",
      "nameTr": "short descriptive Turkish name (e.g. Zeytin Yeşili Yatak, Konyak Ofis Koltuğu, Çalışma Masası, Siyah Yuvarlak Sehpa, Merdiven, Makyaj Masası, Yuvarlak Duvar Aynası)",
      "category": "Şömine" | "TV & Ünite" | "Mutfak" | "Banyo" | "Yatak" | "Kanepe" | "Berjer" | "Sehpa" | "Masa" | "Sandalye" | "Depolama" | "Kitaplık" | "Aydınlatma" | "Bitki" | "Ayna & Tablo" | "Halı" | "Merdiven" | "Dekor",
      "parametricKind": ${VALID_ARCHETYPES},
      "primaryColorHex": "#RRGGBB (EXACT main color of this specific item in the photo)",
      "accentColorHex": "#RRGGBB (secondary/leg/frame/cushion/pot color of this item)",
      "box2d": [ymin, xmin, ymax, xmax],
      "widthCm": number,
      "depthCm": number,
      "heightCm": number,
      "mountMode": "floor" | "wall" | "ceiling" | "rug",
      "suggestedWall": "north" | "south" | "west" | "east" | "center",
      "floorLevel": 0 | 1,
      "elevationCm": number (EXACT height above ITS OWN FLOOR LEVEL in cm: 0 ONLY for items resting directly on the floor/rug; 80-110 for items sitting on a raised windowsill; 40-90 for tabletop/shelf items; 105-150 for wall art/mirror/TV/sconces! NEVER write 0 for an item sitting on a windowsill, ledge, mantel, or table!),
      "anchorToId": "optional id of parent object (e.g. lamp on nightstand, vase on coffee table, memo board above mirror, art above bed, chair in front of desk) or empty string",
      "relation": "none" | "above" | "on_top_of" | "on_windowsill" | "inside_shelf" | "leaning_on_wall" | "left_of" | "right_of" | "in_front_of",
      "relativeX": number (-0.90 to 0.90),
      "relativeZ": number (-0.90 to 0.90),
      "facingDeg": number (0, 90, -90, or 180),
      "visualDescriptionEn": "max 10 words describing exact look/material"
    }
  ]
}

RULES (Output ONLY compact valid JSON immediately, NO prose, NO markdown):
- ${cleanFocus ? 'STRICTLY follow the USER FOCUS & EXCLUSION INSTRUCTION above: return ONLY the requested item(s) (1..12 items) and NEVER include excluded decor/clutter.' : 'EXHAUSTIVE SEPARATE ITEM DETECTION (CRITICAL — THE USER WILL CHOOSE WHICH ITEMS TO KEEP/EXCLUDE IN A CHECKLIST!): Detect EVERY distinct visible furniture piece, built-in unit, architectural niche/arch, seating bench, throw pillow, bookcase, upper bridge bookcase, books, basket, wall sconce, lamp, framed art, plant, and rug (typically 8 to 20 separate items — NEVER merge separate pieces like an arch + bookcase + seat bench + pillows + lamp into one blob! NEVER invent items that aren\'t there, and DO NOT confuse faint mirror reflections with real items!).'}
- WALL MOTIFS & FEATURE PANELS (CRITICAL — DO NOT MISS!):
  * Carefully inspect EVERY visible wall for decorative wall moldings/frames ("boiserie"), vertical acoustic wood slats ("slats"), marble/travertine slabs ("marble"), textured concrete panels ("concrete"), natural stone ("stone"), or wood cladding!
  * If ONLY PART of a wall has cladding (for example: wood slats on the right 35% of the north TV wall while left 65% is plain white, OR a central concrete/marble slab behind the TV flanked by dark walnut wood panels on left & right), emit exact entries in roomStyle.wallZones with accurate startRatio..endRatio (0.0..1.0)!
  * If an entire wall has boiserie frames or motifs, set perWallFinishes[wall].pattern = "boiserie" AND accentWall = that wall!
- TV WALL, LOW BAZA & FIREPLACE RULES (CRITICAL!):
  * Low horizontal TV console / floating media baza beneath a TV (heightCm 28..55): ALWAYS use parametricKind="tv_baza" (with elevationCm=12..22 if floating off the floor, or 0 if resting on floor), mountMode="wall", suggestedWall="north" (or whichever wall the TV is on)!
  * Low horizontal fireplace console / bench WITH a linear flame strip (heightCm 35..65): ALWAYS use parametricKind="linear_fireplace" — NEVER use "fireplace_marble" for a low horizontal fireplace!
  * Tall floor-to-ceiling marble chimney tower (heightCm 220..280): ONLY then use parametricKind="fireplace_marble"!
  * Separate wall-mounted TV above a tv_baza or linear_fireplace: ALWAYS emit BOTH the baza/fireplace AND a separate "wall_tv" with anchorToId="<baza id>", relation="above", elevationCm=95..120!
  * Floating wall shelves / open wood cubby boxes beside a TV panel: use parametricKind="wall_shelf", mountMode="wall", with exact elevationCm (e.g. 125, 185)!
- 3D PERSPECTIVE WALL-PLANE RULE (CRITICAL — NEVER PUT LEFT/RIGHT WALL ITEMS ON THE NORTH WALL!):
  * ALWAYS determine suggestedWall by inspecting WHICH 3D ARCHITECTURAL WALL PLANE the object touches in perspective — NEVER guess from 2D pixel X alone!
  * In 1-point perspective room photos, objects on the receding LEFT wall ("west") — such as windows, wall clocks, wall shelves, mirrors, sconces, or counters running from front-left toward the back-left corner — appear foreshortened/angled AND may sit near 45-65% horizontal pixel X near the corner! They MUST STILL have suggestedWall="west" (with relativeZ from -0.82 near back corner to +0.80 near foreground) and facingDeg=90!
  * Likewise objects on the receding RIGHT wall MUST have suggestedWall="east" (facingDeg=-90). ONLY items flat-on facing straight at the camera belong to suggestedWall="north" (facingDeg=0)!
- KITCHEN, BATHROOM, LIVING & ENTRYWAY COMPLETE ARCHETYPE RULES (USE THE EXACT REAL PRODUCT — NEVER SUBSTITUTE WRONG FURNITURE!):
  * CLOSED KITCHEN UPPER WALL CABINETS ("Mutfak Üst Dolabı"): ALWAYS use parametricKind="kitchen_upper_cabinet", mountMode="wall", elevationCm=145..155, depthCm=35..40, heightCm=90..125! NEVER classify closed kitchen upper cabinets as "bookshelf" or "wall_shelf"! If an L-shaped kitchen has upper cabinets on TWO walls (e.g. "west" + "north"), emit TWO separate "kitchen_upper_cabinet" entries!
  * LOWER KITCHEN BASE CABINETS & COUNTERTOP ("Mutfak Alt Tezgahı"): ALWAYS emit parametricKind="kitchen_counter", mountMode="wall", elevationCm=0, depthCm=60..65, heightCm=88..92, primaryColorHex=EXACT CABINET DOOR COLOR (e.g. #f5f4f0 white!), accentColorHex=EXACT COUNTERTOP SURFACE COLOR (e.g. #c6a57e light oak wood OR #f3f2ee white quartz!). For L-shaped counters, emit TWO entries ("west" + "north")!
  * KITCHEN ISLAND / BREAKFAST BAR / PENINSULA: ALWAYS "kitchen_island" (NEVER "dining_table"!), heightCm=90..95!
  * BAR STOOLS: ALWAYS "bar_stool" (NEVER "dining_chair"!), widthCm=38..44, depthCm=38..44, heightCm=72..84, anchorToId="<kitchen_island id>", relation="in_front_of"!
  * RANGE HOOD / EXTRACTOR ("Davlumbaz / Aspiratör"): ALWAYS "range_hood", mountMode="wall", elevationCm=150..162, widthCm=60..90, depthCm=40..50, heightCm=65..100!
  * BUILT-IN OVEN / APPLIANCE TOWER / STOVE ("Ankastre Fırın / Ocak-Fırın"): ALWAYS "built_in_oven" (tall column heightCm=210..240 OR under-counter/standalone heightCm=85..90)!
  * DISHWASHER ("Bulaşık Makinesi"): ALWAYS "dishwasher" (60×60×85 cm)!
  * REFRIGERATOR / BUILT-IN TALL FRIDGE TOWER ("Buzdolabı / Ankastre Boy Dolap"): ALWAYS "fridge" (NEVER "wardrobe"!), mountMode="wall", heightCm=190..265!
  * GLASS-FRONT VITRINE / PANTRY ("Cam Vitrin / Kiler Dolabı"): ALWAYS "kitchen_pantry"!
  * COFFEE MAKERS, KETTLES, TOASTERS, MICROWAVES: ALWAYS "kitchen_appliance" (NEVER "decorative_vase"!), widthCm=20..35, heightCm=22..38, anchorToId="<kitchen_counter id>", relation="on_top_of"!
  * BATHROOM ITEMS (USE EVERY EXACT FIXTURE!): "toilet_wc" (klozet), "bathroom_vanity" (lavabo dolabı), "sink_faucet" (tezgah üstü çanak lavabo & batarya), "shower_cabin" (cam duşakabin), "shower_set" (duş başlığı / yağmur duş seti & duvar bataryası, mountMode="wall", elevationCm=95), "bathtub" (küvet, 165×78×58 cm), "towel_warmer" (havlupan, mountMode="wall", elevationCm=85), "bathroom_mirror" (LED'li yuvarlak/kapsül banyo aynası, mountMode="wall", elevationCm=115), "bathroom_shelf" (banyo boy dolabı / havlu rafı), "laundry_basket" (çamaşır sepeti), "washer" (çamaşır makinesi)!
  * UNIVERSAL ROOM, ALCOVE, BUILT-IN & SPECIALTY FIXTURES (NEVER SUBSTITUTE WRONG FURNITURE!):
    - BUILT-IN READING NOOK / WINDOW-SEAT STORAGE BENCH ("Kapaklı Sedir / Minderli Okuma Bazası"): ALWAYS "window_seat_bench" (NEVER "sofa" or "bed_frame"!), with primaryColorHex=EXACT CABINET BASE COLOR (e.g. #1e3148 navy blue!), accentColorHex=EXACT TOP CUSHION COLOR (e.g. #d6c8b6 beige!), widthCm=140..220, depthCm=65..85, heightCm=75..95, elevationCm=0!
    - DECORATIVE THROW PILLOWS / CUSHIONS ("Dekoratif Yastık / Kırlent"): ALWAYS emit distinct "throw_pillow" items sitting on a window_seat_bench, sofa, or bed (widthCm=42..52, depthCm=16..22, heightCm=42..52, anchorToId="<parent bench/sofa/bed id>", relation="on_top_of", elevationCm=48..55, primaryColorHex=EXACT PILLOW COLOR, accentColorHex=STRIPE/PATTERN COLOR)!
    - FLOOR-TO-CEILING BUILT-IN BOOKCASE WITH BOOKS ("Gömme Kitaplık (Kitaplı)"): ALWAYS "built_in_bookcase", mountMode="wall", elevationCm=0, heightCm=220..275, primaryColorHex=EXACT CABINET WOOD/PAINT COLOR!
    - OVERHEAD UPPER BRIDGE BOOKCASE ABOVE BENCH/BED ("Üst Köprü Kitaplık (Kitaplı)"): ALWAYS "upper_bookcase", mountMode="wall", elevationCm=165..195, heightCm=65..95, depthCm=30..38, primaryColorHex=EXACT CABINET COLOR!
    - ARCHED / OVAL ARCHITECTURAL NICHE OR ALCOVE FRAME ("Kemerli Niş / Oval Kemer Çerçevesi"): ALWAYS detect as its own separate selectable item "arched_niche", mountMode="wall", elevationCm=0, heightCm=245..280, primaryColorHex=EXACT ARCH TRIM COLOR (so the user can easily choose to include OR exclude the arch!).
    - BOOK SETS / HARDCOVER BOOKS ("Kitap Grubu / Kitaplar"): when detected separately on shelves/cubbies/tables, use "book_stack" (widthCm=32..55, depthCm=20..26, heightCm=22..30, relation="inside_shelf" or "on_top_of")!
    - CORNER / SLIDING BARN-DOOR WARDROBE ("Köşe Dolap / Raylı Gardırop"): ALWAYS "corner_wardrobe" (NEVER generic "wardrobe" if it has barn-door iron tracks or a corner L-shaped opening!), primaryColorHex=EXACT DOOR/FRAME COLOR (e.g. #cf7c89 dusty rose!), accentColorHex=EXACT TRACK/HARDWARE COLOR (e.g. #202022 matte black)!
    - WOVEN RATTAN / SEAGRASS STORAGE BASKET ("Hasır Depolama Sepeti"): ALWAYS "storage_basket" (NEVER "decorative_vase" or "ottoman"!) with widthCm=32..48, depthCm=28..42, heightCm=26..42!
    - ENTRYWAY SHOE BENCH ("Ayakkabılıklı Antre Bankı"): ALWAYS "shoe_bench"!
    - BUNK BED ("Ranza"): ALWAYS "bunk_bed"!
    - BABY CRIB ("Bebek Beşiği"): ALWAYS "crib"!
    - HANGING EGG / SWING CHAIR ("Salıncak Koltuk"): ALWAYS "hanging_chair"!
    - WALL CLOCK ("Duvar Saati"): ALWAYS "wall_clock", mountMode="wall", depthCm=5, elevationCm=145..175 (NEVER "wall_mirror"!)
    - WALL SCONCE ("Duvar Apliği"): ALWAYS "wall_sconce", mountMode="wall", elevationCm=135..180!
    - RADIATOR ("Radyatör / Kalorifer Peteği"): ALWAYS "radiator", mountMode="wall", elevationCm=12..18!
    - L-SHAPED / CORNER SECTIONAL SOFA ("Köşe / L-Koltuk"): ALWAYS "l_sofa"!
    - CHEST OF DRAWERS ("Şifonyer"): ALWAYS "dresser"!
    - ENTRYWAY COAT RACK / HALL TREE ("Vestiyer / Portmanto"): ALWAYS "coat_rack"!
    - DINING / ENTRY BENCH ("Yemek Bankı"): ALWAYS "dining_bench"!
    - SINGLE GLASS GLOBE / BAR PENDANTS ("Cam Küre Sarkıt"): use "chandelier", widthCm=26..36, depthCm=26..36, heightCm=90..130, nameTr including "Cam Küre Sarkıt"!
- TABLETOP FLOWERS, VASES, BASKETS, WINDOWSILLS & ELEVATED DETAILS (UNIVERSAL FOR EVERY PHOTO!):
  * Small flowers, vases, candle trays, bowls sitting ON TOP of a TV baza, coffee table, console, or dining table: use parametricKind="decorative_vase" (compact widthCm 18..38, heightCm 18..42), anchorToId="<parent id>", relation="on_top_of"!
  * Small table lamps sitting on a TV baza or nightstand: parametricKind="table_lamp", anchorToId="<parent id>", relation="on_top_of"!
  * WINDOWSILL ITEMS (CRITICAL!): If ANY small potted plant, vase, candle, lamp, book, or frame sits ON A WINDOWSILL / WINDOW LEDGE, you MUST set relation="on_windowsill", suggestedWall=<the window's wall>, elevationCm=<roomStyle.windowSillHeightCm, e.g. 85..100>, and compact dimensions (widthCm 18..38, heightCm 22..55)! NEVER set elevationCm=0 for an item sitting up on a windowsill, radiator cover, mantel, or wall ledge!
  * WOVEN / RATTAN / WICKER STORAGE BASKETS ("Hasır Sepet", "Rattan Sepet", "Wicker Basket"): ALWAYS use parametricKind="storage_basket" (NEVER "ottoman", NEVER "decorative_vase", and NEVER "potted_plant"!) with elevationCm=0 (or shelf height if inside a cubby)!
  * FLOOR-LEANING FRAMES / MIRRORS resting on the floor against a wall: set relation="leaning_on_wall", elevationCm=0!
  * ONLY tall floor-standing trees/palms in corners (heightCm 75..180, elevationCm=0) should use floor-standing parametricKind="potted_plant"!
- SAME-WALL ADJACENCY (CRITICAL!): If multiple items appear side-by-side on the SAME primary photographed wall (for example: full-length mirror on left + framed board directly above mirror + hanging ivy/art on right + bed pushed against that wall), they MUST ALL share the EXACT SAME suggestedWall ("north") with matching left-to-right relativeX (-0.75 left -> +0.75 right)!
- VERTICAL STACKING & MIRRORS:
  * Tall full-length floor-standing mirror ("Boy Aynası" or "Kemerli Boy Aynası" if arch-topped!, heightCm 155..200): mountMode="wall", elevationCm=0!
  * NEVER hallucinate lamps, doors, or sofas visible ONLY inside a mirror's reflection!
  * Framed art/board hanging DIRECTLY ABOVE a mirror or bed: SAME suggestedWall AND SAME relativeX as the item below it, with elevationCm=180 (above tall mirror) or elevationCm=110..135 (above bed/sofa)!
  * Hanging ivy/wall tapestry behind a bed: parametricKind="wall_art", mountMode="wall", SAME suggestedWall and relativeX as the bed, elevationCm=85!
- CURTAINS & REAL WINDOW GEOMETRY (CRITICAL!):
  * Inspect EVERY visible window's real bottom height & frame color! Set roomStyle.windowSillHeightCm accurately (80..105 for standard raised-sill windows; 10 ONLY for true floor-to-ceiling French doors/balcony glass!), set roomStyle.windowFrameColorHex accurately (#f4f3ef for white frames, #232325 for black frames, #8f6d4c for wood!), and set windowHasDeepSill=true whenever a raised windowsill ledge is visible!
  * If floor-to-ceiling curtains cover a wall (or TWO corner walls like west + north!), set hasVisibleWindow=true, list ALL curtained walls in windowWalls (e.g. ["east"] or ["west","north"]), and set curtainStyle="sheer_only" for white sheer curtains or "sheer_and_drape" for layered curtains (or "none" if the window clearly has NO curtains!). NEVER emit curtains or windows inside detectedObjects — they are rendered automatically from roomStyle.windowWalls!
- CLASSROOMS, OFFICES, SEMINAR ROOMS & REPEATED DESK/CHAIR ROWS (CRITICAL — NEVER MISS REPEATED ITEMS!):
  * If the photo shows a classroom, study room, meeting room, or office with MULTIPLE similar desks/student tables ("Öğrenci Sırası", "Çalışma Masası") and chairs ("Sınıf Sandalyesi", "Ofis Sandalyesi"), you MUST detect EVERY SINGLE visible desk AND EVERY SINGLE visible chair separately (including desks/chairs in the middle and back rows — NEVER stop after only 1-2 foreground desks and NEVER collapse multiple desks into one!).
  * For freestanding desks standing in rows/columns out on the floor (NOT physically pushed against a wall): ALWAYS set suggestedWall="center" (NEVER "north"!), accurate relativeX (-0.78 left column -> +0.78 right column), accurate relativeZ (-0.65 back row -> +0.65 front row), realistic compact size (e.g. student desk widthCm=70..120, depthCm=50..65, heightCm=74..76), and uniform facingDeg pointing toward the seated user side (e.g. facingDeg=0 if students sit on the camera/front side facing the back wall, or 180 if facing away).
  * For EVERY chair sitting at a desk, set parametricKind="dining_chair" (4-leg school/meeting chair) or "office_chair" (wheeled swivel chair), anchorToId="<that exact desk's id>", relation="in_front_of", and realistic widthCm=44..52, depthCm=46..54, heightCm=78..86!
  * Wall-mounted whiteboards / chalkboards ("Yazı Tahtası") or rolled-up projector screens: emit parametricKind="wall_art", mountMode="wall", elevationCm=105..140, with a TIGHT box2d enclosing ONLY the actual board/housing itself — NEVER draw a giant box spanning empty bare wall down to the floor!
  * For smooth tile, linoleum, concrete, or stone floors (common in classrooms, offices, cafes, hallways): set roomStyle.floorMaterial="microcement" or "terrazzo" — NEVER output "herringbone_oak" unless diagonal wooden parquet planks are clearly visible!
- WALL-ANCHORED FURNITURE: For bed_frame, sofa, bookshelf, wardrobe, sideboard, console_table, vanity_table, nightstand that sit flush against a wall, ALWAYS set suggestedWall ("north"|"east"|"west"|"south") and facingDeg pointing INTO the room away from that wall (north->0, south->180, west->90, east->-90). For "desk": ONLY set suggestedWall to a wall if a SINGLE study desk sits physically flush against that wall; freestanding classroom/office desks on the floor MUST use suggestedWall="center"!
- SIDE-WALL DIMENSIONS (CRITICAL!): widthCm is ALWAYS the horizontal span ALONG the wall and depthCm is ALWAYS the thickness projecting INTO the room, even on "west" or "east" walls (e.g. a 180cm wide, 60cm deep wardrobe on "west" wall MUST have widthCm=180, depthCm=60, NEVER 60×180!).
- SOFA VS TV/FIREPLACE WALL: NEVER assign a sofa to the SAME suggestedWall as a TV or fireplace wall! Place the sofa on the perpendicular wall ("west"/"east") or opposite wall ("south") facing the TV/fireplace.
- TRUE BED COLORS: For bed_frame, primaryColorHex MUST be the MAIN DUVET/BEDDING color (e.g. white duvet -> #f4f2ed, olive duvet -> #4c5942), and accentColorHex MUST be the WOOD/BEDFRAME color (e.g. natural wood pallet -> #b88f64). NEVER use a tiny accent throw pillow's color as the entire bed's primaryColorHex!
- If the room is a 2-story loft/mezzanine: set hasMezzanine=true, suggestedCeilingCm=410, tag EVERY upstairs object with floorLevel=1 and EVERY downstairs object with floorLevel=0!
- box2d: integers 0..1000 [ymin, xmin, ymax, xmax] tightly enclosing the item.`;

      const validateAnalyze = (rawParsed) => {
        const norm = normalizeAnalyzePayload(rawParsed);
        // Reject empty / wrong-schema responses so fallback waves automatically fire instead of returning 0 items!
        if (norm.detectedObjects.length === 0) {
          throw new Error('EMPTY_JSON: Model 0 parça döndürdü, yedek modele geçiliyor.');
        }
        return norm;
      };

      let modelUsed = VISION_MODELS[0];
      let normalized = { roomStyle: null, detectedObjects: [] };
      try {
        const out = await runMultiProviderVision({
          keys,
          prompt,
          imageDataUrls: [imageDataUrl],
          validateParsed: validateAnalyze,
          geminiBody: {
            contents: [
              {
                role: 'user',
                parts: [{ text: prompt }, { inlineData: { mimeType: img.mimeType, data: img.data } }],
              },
            ],
            generationConfig: {
              temperature: 0.15,
              maxOutputTokens: 8192,
              responseMimeType: 'application/json',
            },
          },
        });
        modelUsed = out.model;
        normalized = normalizeAnalyzePayload(out.parsed);
      } catch (primaryErr) {
        // Guaranteed last-resort rescue pass on GA gemini-2.5-flash with concise schema so real rooms NEVER fail or return 0 items!
        if (!keys.gemini) throw primaryErr;
        const rescuePrompt = `Analyze this interior room photo for a ${roomWidthM}x${roomDepthM}m room. Return ONLY valid JSON with:
{
  "roomStyle": { "styleNameTr": "string", "summaryTr": "string", "wallColorHex": "#RRGGBB", "accentWallColorHex": "#RRGGBB", "accentWall": "north", "wallPattern": "smooth"|"slats"|"boiserie"|"stone"|"concrete"|"marble", "floorMaterial": "plank_oak"|"herringbone_oak"|"plank_walnut"|"marble"|"microcement"|"travertine", "floorTintHex": "#RRGGBB", "curtainColorHex": "#RRGGBB", "curtainStyle": "none"|"sheer_and_drape"|"sheer_only", "suggestedSunHour": 14, "suggestedCeilingCm": 285, "hasVisibleWindow": true, "primaryWindowWall": "west", "windowWalls": ["west"], "windowSillHeightCm": 15, "windowFrameColorHex": "#232325", "windowHasDeepSill": false, "hasCeilingLedCove": false, "hasMezzanine": false },
  "detectedObjects": [
    { "id": "slug", "nameTr": "Turkish name", "category": "Kanepe"|"Sehpa"|"Masa"|"Sandalye"|"Yatak"|"Depolama"|"Kitaplık"|"Mutfak"|"Banyo"|"Aydınlatma"|"Halı"|"Dekor", "parametricKind": ${VALID_ARCHETYPES}, "primaryColorHex": "#RRGGBB", "accentColorHex": "#RRGGBB", "box2d": [ymin,xmin,ymax,xmax], "widthCm": 160, "depthCm": 80, "heightCm": 80, "mountMode": "floor"|"wall"|"ceiling"|"rug", "suggestedWall": "north"|"south"|"west"|"east"|"center", "floorLevel": 0, "elevationCm": 0, "anchorToId": "", "relation": "none", "relativeX": 0, "relativeZ": 0, "facingDeg": 0, "visualDescriptionEn": "short visual description" }
  ]
}
Detect EVERY visible furniture piece, sofa, table, lamp, pillow, rug, cabinet, plant, and decor (6 to 16 items).`;
        const rescue = await callSingleGeminiModel(
          keys.gemini,
          'gemini-2.5-flash',
          {
            contents: [
              {
                role: 'user',
                parts: [{ text: rescuePrompt }, { inlineData: { mimeType: img.mimeType, data: img.data } }],
              },
            ],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 8192,
              responseMimeType: 'application/json',
            },
          },
          18000,
          true,
          true,
          validateAnalyze
        );
        modelUsed = `${rescue.model}[rescue]`;
        normalized = normalizeAnalyzePayload(rescue.parsed);
      }

      return res.status(200).json({
        ok: true,
        model: modelUsed,
        roomStyle: normalized.roomStyle || null,
        detectedObjects: normalized.detectedObjects,
      });
    }

    if (action === 'verifyAndRefine') {
      const {
        originalPhotoDataUrl,
        rendered3dDataUrl,
        roomSummary = '',
        roomWidthM = 5.4,
        roomDepthM = 4.8,
        roomCeilingM = 2.85,
        placedObjects = [],
        userPrompt = '',
      } = req.body || {};

      const origImg = splitDataUrl(originalPhotoDataUrl);
      const renImg = splitDataUrl(rendered3dDataUrl);
      if (!origImg || !renImg) {
        return res.status(400).json({ ok: false, error: 'Doğrulama için orijinal fotoğraf ve 3B sahne görüntüsü gerekli.' });
      }

      const cleanFocus = String(userPrompt || '').trim();
      const focusVerifyRule = cleanFocus
        ? `\nCRITICAL USER FOCUS CONSTRAINT (OBEY STRICTLY):\n"${cleanFocus}"\n- Score matchScore ONLY on how accurately the requested target item(s) match Image 1.\n- NEVER add excluded decor/clutter (flowers, lamps, frames, rugs, etc.) into missingObjects and NEVER penalize matchScore for items the user intentionally excluded!\n`
        : '';

      const compactList = Array.isArray(placedObjects)
        ? placedObjects.slice(0, 24).map((o) => {
            const fl = o.floorLevel === 1 ? 1 : 0;
            // Send relative elevation above the object's OWN floor level so 2nd-floor items report 0cm (not 205cm)!
            const floorBaseM = fl === 1 && Number(o.y || 0) >= 1.5 ? (Number(o.y) >= 2.6 ? 2.05 : Number(o.y)) : 0;
            const relElevCm = Math.max(0, Math.round(((o.y || 0) - (fl === 1 ? floorBaseM : 0)) * 100));
            return {
              id: o.id,
              name: o.name,
              kind: o.parametricKind || 'glb',
              wall: o.attachedWall || 'center',
              floorLevel: fl,
              relativeX: Number(((o.x || 0) / Math.max(0.5, roomWidthM * 0.45)).toFixed(2)),
              relativeZ: Number(((o.z || 0) / Math.max(0.5, roomDepthM * 0.45)).toFixed(2)),
              elevationCm: relElevCm,
              facingDeg: Math.round((((o.rot || 0) * 180) / Math.PI) % 360),
              widthCm: Math.round((o.widthM || 1) * 100),
              depthCm: Math.round((o.depthM || 1) * 100),
              heightCm: Math.round((o.heightM || 1) * 100),
              colorHex: o.parametricColorHex || o.tintHex || '',
            };
          })
        : [];

      const refinePrompt = `You are a strict Senior Interior Architecture QA Inspector.${focusVerifyRule}
Compare Image 1 (the TARGET inspiration room photo) with Image 2 (our CURRENT 3D studio reconstruction).
Current room metadata: ${roomSummary} (${roomWidthM}m × ${roomDepthM}m × ${roomCeilingM}m).
Current placed 3D objects JSON:
${JSON.stringify(compactList)}

YOUR JOB — Audit Image 2 strictly against Image 1 and make SURGICAL, NON-DESTRUCTIVE fixes for real layout, wall, floor-level, rotation, proportion, window, or color mismatches:
- Check if a stale window/curtain is blocking wall art or shouldn't exist -> set roomFixes.removeWindows = true.
- Check if Image 1 is a 2-story loft/mezzanine but Image 2 missed the 2nd floor -> set roomFixes.enableMezzanine = true.
- Check EVERY placed object in the JSON list:
  * Is any object on the WRONG 3D wall plane (e.g. a foreshortened clock, shelf, counter, or mirror clearly sitting on the receding LEFT/"west" wall in Image 1 mistakenly placed on the back/"north" wall in Image 2!)? Move it to the true wall ("west" or "east") with accurate relativeZ!
  * Is any object floating off the floor when it should sit on the floor (e.g. full-length mirror -> elevationCm: 0), OR mistakenly dropped to the floor (elevationCm: 0) when Image 1 clearly shows it elevated on a windowsill (elevationCm: 80..105), shelf, mantel, or tabletop? Add an "update" entry in objectFixes with its EXACT existing "id" and true elevationCm!
  * Does the window's sill height (floor-level vs raised 85-100cm sill) or window frame color (white vs black) mismatch Image 1? Fix roomFixes.windowSillHeightCm and roomFixes.windowFrameColorHex!
  * Is any object a hallucination (e.g. mirror reflection artifact or nonexistent piece)? Add { "id": "...", "action": "remove", "reasonTr": "..." }!
- ${cleanFocus ? 'ONLY add missingObjects if a piece EXPLICITLY requested by the user prompt is missing; otherwise keep missingObjects as [].' : 'Check if up to 3 MAJOR clearly visible hero items from Image 1 (like an armchair, coffee table, rug, lamp, plant, nightstand, bookcase, framed art) are completely missing from Image 2 -> add them to missingObjects!'}
- STABILITY RULE (CRITICAL): If an object is ALREADY reasonably placed on the right wall/zone in Image 2, DO NOT move, flip, or remove it — preserve good placements so visual accuracy strictly improves!

Return ONLY valid JSON:
{
  "matchScore": number (0..100 honest visual similarity score of Image 2 BEFORE your fixes),
  "critiqueTr": "1-2 concise Turkish sentences stating what already matches well and exactly what your fixes corrected",
  "roomFixes": {
    "removeWindows": boolean,
    "wallColorHex": "#RRGGBB" | null,
    "accentWall": "north" | "west" | "east" | "south" | null,
    "wallPattern": "smooth" | "boiserie" | "slats" | "concrete" | "stone" | "wallpaper" | "marble" | "mirror" | null,
    "floorTintHex": "#RRGGBB" | null,
    "windowSillHeightCm": number | null,
    "windowFrameColorHex": "#RRGGBB" | null,
    "enableMezzanine": boolean | null,
    "mezzanineHeightCm": number | null
  },
  "objectFixes": [
    {
      "id": "EXACT id from Current placed 3D objects JSON",
      "action": "update" | "remove",
      "wall": "north" | "south" | "west" | "east" | "center",
      "floorLevel": 0 | 1,
      "relativeX": number (-0.90 to 0.90),
      "relativeZ": number (-0.90 to 0.90),
      "elevationCm": number (above its own floor level),
      "facingDeg": number (0, 90, -90, or 180),
      "widthCm": number,
      "depthCm": number,
      "heightCm": number,
      "primaryColorHex": "#RRGGBB",
      "accentColorHex": "#RRGGBB",
      "reasonTr": "max 8 words Turkish reason"
    }
  ],
  "missingObjects": [
    {
      "id": "missing-slug",
      "nameTr": "Turkish name",
      "category": "Şömine" | "TV & Ünite" | "Mutfak" | "Banyo" | "Yatak" | "Kanepe" | "Berjer" | "Sehpa" | "Masa" | "Sandalye" | "Depolama" | "Kitaplık" | "Aydınlatma" | "Bitki" | "Ayna & Tablo" | "Halı" | "Merdiven" | "Dekor",
      "parametricKind": ${VALID_ARCHETYPES},
      "primaryColorHex": "#RRGGBB",
      "accentColorHex": "#RRGGBB",
      "box2d": [ymin, xmin, ymax, xmax],
      "widthCm": number,
      "depthCm": number,
      "heightCm": number,
      "mountMode": "floor" | "wall" | "ceiling" | "rug",
      "suggestedWall": "north" | "south" | "west" | "east" | "center",
      "floorLevel": 0 | 1,
      "elevationCm": number,
      "anchorToId": "",
      "relation": "none" | "above" | "on_top_of" | "left_of" | "right_of" | "in_front_of",
      "relativeX": number,
      "relativeZ": number,
      "facingDeg": number,
      "visualDescriptionEn": "max 10 words"
    }
  ]
}`;

      const { model: modelUsed, parsed } = await runMultiProviderVision({
        keys,
        prompt: refinePrompt,
        imageDataUrls: [originalPhotoDataUrl, rendered3dDataUrl],
        geminiBody: {
          contents: [
            {
              role: 'user',
              parts: [
                { text: refinePrompt },
                { inlineData: { mimeType: origImg.mimeType, data: origImg.data } },
                { inlineData: { mimeType: renImg.mimeType, data: renImg.data } },
              ],
            },
          ],
          generationConfig: {
            temperature: 0.12,
            maxOutputTokens: 4096,
            responseMimeType: 'application/json',
          },
        },
      });

      return res.status(200).json({
        ok: true,
        model: modelUsed,
        matchScore: typeof parsed.matchScore === 'number' ? Math.max(0, Math.min(100, Math.round(parsed.matchScore))) : 80,
        critiqueTr: String(parsed.critiqueTr || '3B sahne orijinal fotoğrafla karşılaştırılarak kalibre edildi.'),
        roomFixes: parsed.roomFixes || null,
        objectFixes: Array.isArray(parsed.objectFixes) ? parsed.objectFixes : [],
        missingObjects: Array.isArray(parsed.missingObjects) ? parsed.missingObjects.slice(0, 4) : [],
      });
    }

    if (action === 'identifyCrop') {
      const { croppedImageDataUrl, fullRoomImageDataUrl } = req.body || {};
      const cropImg = splitDataUrl(croppedImageDataUrl);
      const fullImg = splitDataUrl(fullRoomImageDataUrl);
      if (!cropImg) {
        return res.status(400).json({ ok: false, error: 'Kırpılmış alan görseli eksik.' });
      }
      const cropPrompt = `You are an interior architect. Identify the SINGLE primary furniture or decor object shown in Image 1 (cropped from the room in Image 2).
Return ONLY valid JSON:
{
  "nameTr": "short descriptive Turkish name (e.g. Saksılı Zeytin Ağacı, Metal Çerçeveli Kitaplık, Yuvarlak Duvar Aynası)",
  "category": "Şömine" | "TV & Ünite" | "Yatak" | "Kanepe" | "Berjer" | "Sehpa" | "Masa" | "Sandalye" | "Depolama" | "Kitaplık" | "Aydınlatma" | "Bitki" | "Ayna & Tablo" | "Halı" | "Merdiven" | "Dekor",
  "parametricKind": ${VALID_ARCHETYPES},
  "primaryColorHex": "#RRGGBB (exact dominant color of this item)",
  "accentColorHex": "#RRGGBB (secondary/leg/frame/pot color)",
  "widthCm": number,
  "depthCm": number,
  "heightCm": number,
  "mountMode": "floor" | "wall" | "ceiling" | "rug",
  "elevationCm": number,
  "visualDescriptionEn": "concise accurate English visual description of this exact object"
}`;
      const parts = [
        { text: cropPrompt },
        { inlineData: { mimeType: cropImg.mimeType, data: cropImg.data } },
      ];
      if (fullImg) parts.push({ inlineData: { mimeType: fullImg.mimeType, data: fullImg.data } });

      const { model: modelUsed, parsed } = await runMultiProviderVision({
        keys,
        prompt: cropPrompt,
        imageDataUrls: [croppedImageDataUrl, fullRoomImageDataUrl].filter(Boolean),
        geminiBody: {
          contents: [{ role: 'user', parts }],
          generationConfig: {
            temperature: 0.15,
            maxOutputTokens: 1536,
            responseMimeType: 'application/json',
          },
        },
      });
      return res.status(200).json({ ok: true, model: modelUsed, item: parsed });
    }

    if (action === 'isolate') {
      const {
        fullRoomImageDataUrl,
        croppedImageDataUrl,
        nameTr,
        category,
        visualDescriptionEn,
        widthCm,
        depthCm,
        heightCm,
      } = req.body || {};

      const fullImg = splitDataUrl(fullRoomImageDataUrl);
      const cropImg = splitDataUrl(croppedImageDataUrl);
      if (!cropImg && !fullImg) {
        return res.status(400).json({ ok: false, error: 'İzole edilecek nesne görseli eksik.' });
      }

      const parts = [
        {
          text: `You are an expert 3D product asset photographer preparing a reference photo for 3D mesh reconstruction (Hunyuan3D).
Image 1 is the cropped target item ("${nameTr || category}") from the interior photo.${fullImg ? ' Image 2 is the full room context.' : ''}
Item specification: ${visualDescriptionEn || nameTr || category}. Approximate size: ${widthCm || 160}x${depthCm || 80}x${heightCm || 85} cm.

TASK:
Generate ONE crystal-clear, unobstructed 3D studio product render of THIS EXACT ITEM — preserving its exact design, shape, proportions, color, fabric/wood/marble texture, legs, and details — completely isolated on a pure uniform solid white (#FFFFFF) background.

CRITICAL RULES:
- Must look IDENTICAL to the target item in the reference photo (do NOT invent a different style or generic substitute).
- Remove ALL other room furniture, supporting tables, windowsills, window frames, curtains, foreground coffee tables, overlapping cushions from other items, rugs, walls, floor shadows, and clutter — NEVER include a windowsill ledge, frame corner, or invented black wireframe stand beneath the item!
- Reconstruct any partially occluded bottom base/legs/pot edges faithfully to match the item's design.
- Show ONLY the single target item cleanly from head to foot with small white margin around all 4 edges, slight natural 3/4 front view, clean neutral softbox lighting, ZERO cast floor shadow, ZERO wall behind it, pure #FFFFFF background.`,
        },
      ];
      if (cropImg) parts.push({ inlineData: { mimeType: cropImg.mimeType, data: cropImg.data } });
      if (fullImg) parts.push({ inlineData: { mimeType: fullImg.mimeType, data: fullImg.data } });

      const { model, json } = await callGeminiWithFallback(
        apiKey,
        IMAGE_MODELS,
        {
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
          },
        },
        'image'
      );

      const studioImageDataUrl = extractInlineImage(json);
      if (!studioImageDataUrl) {
        return res.status(502).json({
          ok: false,
          error: 'Gemini görsel izolasyonu çıktı üretmedi — lütfen tekrar deneyin veya kırpmayı genişletin.',
        });
      }

      return res.status(200).json({
        ok: true,
        model,
        studioImageDataUrl,
      });
    }

    if (action === 'photorealRender') {
      const {
        snapshotDataUrl,
        referencePhotoDataUrl = '',
        styleNote = '',
        roomSummary = '',
        userPrompt = '',
        productMemories = [],
        renderSettings = {},
      } = req.body || {};
      const snap = splitDataUrl(snapshotDataUrl);
      if (!snap) {
        return res.status(400).json({ ok: false, error: '3B sahne görüntüsü alınamadı.' });
      }
      const refImg = referencePhotoDataUrl ? splitDataUrl(referencePhotoDataUrl) : null;

      const trimmedUserPrompt = String(userPrompt || '').trim();
      const rs = renderSettings && typeof renderSettings === 'object' ? renderSettings : {};
      const layoutLock = rs.layoutLock !== false;

      // When layoutLock is ON, never attach conflicting multi-angle white-background studio photos
      // (they pull Gemini's camera/pose away from IMAGE 1). Instead rely on IMAGE 1 + exact 2D screen-space specs!
      const memoriesArr = Array.isArray(productMemories) ? productMemories.slice(0, 14) : [];
      const attachedProductRefs = [];
      if (!layoutLock) {
        for (const pm of memoriesArr) {
          if (attachedProductRefs.length >= 4) break;
          const parsedRef = pm && pm.refImageDataUrl ? splitDataUrl(pm.refImageDataUrl) : null;
          if (parsedRef) {
            attachedProductRefs.push({
              name: String(pm.name || 'Catalog Product'),
              dimensionsCm: String(pm.dimensionsCm || ''),
              positionNoteEn: String(pm.positionNoteEn || ''),
              materialSpecEn: String(pm.materialSpecEn || ''),
              img: parsedRef,
            });
          }
        }
      }

      const WINDOW_VIEW_PROMPTS = {
        auto: 'Keep natural bright exterior daylight matching the room lighting and window architecture.',
        paris_balcony:
          'Through the tall dark-framed floor-to-ceiling windows/doors, render a sunlit Parisian Haussmann limestone apartment view with sleek matte-grey balcony railings, classical mansard roofs, and lush green courtyard trees in subtle realistic architectural depth-of-field.',
        bosphorus:
          'Through the windows, render a crisp sunny Istanbul Bosphorus panorama with shimmering deep-blue sea water, distant European/Anatolian hillside villas, and clear Mediterranean sky.',
        garden:
          'Through the windows, render a serene private Mediterranean villa garden with lush olive trees, manicured greenery, warm sunlight filtering through leaves, and soft natural sky.',
        city_night:
          'Through the windows, render a refined twilight/night metropolitan skyline with soft distant bokeh city lights and subtle glass reflections.',
        sheer_studio:
          'Drape translucent matte off-white Belgian linen sheer curtains across the windows diffusing bright velvety architectural daylight across the room.',
      };

      const LENS_PROMPTS = {
        '24mm': '24mm tilt-shift architectural photography lens, crisp vertical lines, wide editorial room composition, f/8 sharpness.',
        '35mm': '35mm Architectural Digest editorial full-frame lens, natural perspective, refined depth and intimate luxury feel.',
        '50mm': '50mm medium-format interior lens, tactile fabric & wood close-up clarity, soft natural depth falloff.',
      };

      const WALL_PROMPTS = {
        preserve: 'Preserve the exact wall colors, paneling, and finishes shown in IMAGE 1, upgrading them to authentic tactile architectural surfaces.',
        lime_plaster: 'Render the walls in handcrafted warm sand-ivory Roman clay / limewash plaster with subtle artisanal matte mineral tonal variation catching grazing window light.',
        french_boiserie: 'Add refined classic Parisian recessed wall moldings (boiserie) painted in warm satin chalk-ivory plaster, seamlessly respecting existing windows and doors.',
        microcement_stone: 'Upgrade the walls to architectural matte travertine-tone microcement with subtle natural mineral texture and sharp recessed shadow-gap skirting.',
      };

      const FLOOR_PROMPTS = {
        preserve: 'Preserve the exact flooring layout and wood/stone pattern visible in IMAGE 1, upgrading it with authentic wood grain, satin sheen, micro-bevels, and realistic window light reflection.',
        chevron_walnut: 'Render the floor in rich French chevron American walnut hardwood parquet with natural plank tonal variation, satin oiled finish, and warm oblique window light reflections.',
        natural_oak: 'Render the floor in wide-plank brushed natural European white oak hardwood with ultra-matte natural oil finish and authentic wood grain.',
        travertine_marble: 'Render the floor in honed warm Roman travertine / Calacatta stone slabs with subtle natural veining, fine hairline grout joints, and soft diffused sheen.',
      };

      const DECOR_PROMPTS = {
        minimal: 'STRICT MINIMALISM: Keep ONLY the placed furniture and architecture from IMAGE 1 — do NOT add extra furniture, rugs, or clutter unless explicitly requested in the USER PROMPT.',
        balanced: 'BALANCED EDITORIAL LUXURY: Preserve every placed catalog piece exactly; refine realistic floor shadows, subtle baseboards, crisp window frames, and only add restrained styling details explicitly aligned with the scene or USER PROMPT.',
        editorial: 'ARCHITECTURAL DIGEST STYLING: Preserve every placed catalog piece at its exact position and scale, and enrich the room with tasteful luxury architectural styling (curated neutral silk-wool area rug if floor is empty, sculptural travertine/marble accent styling, refined sheer drapery, subtle coffee-table books/ceramics) harmoniously matching the USER PROMPT.',
      };

      // Build ordered visual manifest for Gemini multimodal parts
      const imageManifestLines = [
        '- IMAGE 1 (LIVE 3D ROOM LAYOUT & CAMERA LOCK): Defines the exact camera perspective, room dimensions, wall/window/door architecture, flooring geometry, and exact 3D placement & scale of every piece of furniture.',
      ];
      let nextImgIdx = 2;
      if (refImg) {
        imageManifestLines.push(
          `- IMAGE ${nextImgIdx} (INSPIRATION / PINTEREST STYLE REFERENCE): Client's reference interior showing target styling, wall/ceiling detail, lighting mood, and decorative finishes.`
        );
        nextImgIdx += 1;
      }
      for (const pref of attachedProductRefs) {
        pref.imgIndex = nextImgIdx;
        imageManifestLines.push(
          `- IMAGE ${nextImgIdx} (CATALOG STUDIO REFERENCE — "${pref.name}"): Official V-Ray studio reference photo of the exact product placed at [${pref.positionNoteEn || 'room'}]. Replicate its EXACT fabric/velvet weave, pleating, cane weave, wood rim, fur pillows, gold/brass/chrome hardware, and color palette 1:1 on that furniture piece in IMAGE 1.`
        );
        nextImgIdx += 1;
      }

      const productMemoryLines = memoriesArr.map((pm, idx) => {
        const matchedRef = attachedProductRefs.find((r) => r.name === String(pm.name || ''));
        const refTag = matchedRef ? ` [MATCH EXACTLY WITH IMAGE ${matchedRef.imgIndex}]` : '';
        const boxTag = pm.screenBoxEn ? ` [LOCKED IN IMAGE 1 AT ${pm.screenBoxEn}]` : '';
        return `${idx + 1}. ${pm.name || 'Furniture'} (${pm.dimensionsCm || '1:1'}) @ ${pm.positionNoteEn || 'placed position'}${boxTag}${refTag}: ${pm.materialSpecEn || ''}`;
      });

      const sceneDirectives = [
        `Lighting & Atmosphere: ${styleNote || 'Natural bright architectural daylight with physically accurate V-Ray global illumination and crisp soft contact shadows.'}`,
        `Window Exterior View: ${WINDOW_VIEW_PROMPTS[rs.windowView] || WINDOW_VIEW_PROMPTS.auto}`,
        `Camera Lens & Optics: ${LENS_PROMPTS[rs.cameraLens] || LENS_PROMPTS['24mm']}`,
        `Wall Finish Upgrade: ${WALL_PROMPTS[rs.wallFinish] || WALL_PROMPTS.preserve}`,
        `Floor Finish Upgrade: ${FLOOR_PROMPTS[rs.floorFinish] || FLOOR_PROMPTS.preserve}`,
        `Styling & Decor Density: ${DECOR_PROMPTS[rs.decorDensity] || DECOR_PROMPTS.minimal}`,
      ].join('\n');

      const promptSections = [
        'You are a world-class Architectural Visualization Director rendering in Autodesk 3ds Max + V-Ray 6 / Corona Renderer for Architectural Digest.',
        '',
        'VISUAL INPUTS ATTACHED:',
        ...imageManifestLines,
        '',
        'CORE MISSION:',
        layoutLock
          ? 'Perform a PIXEL-LOCKED V-Ray 6 architectural relight & photorealistic material upgrade of IMAGE 1. Treat IMAGE 1 as a rigid depth/silhouette buffer: EVERY sofa, armchair, table, rug, wall corner, window frame, and camera angle MUST remain in its EXACT (x, y) pixel position, scale, and orientation so a Before/After split slider shows ZERO furniture movement. Upgrade ONLY physical global illumination, soft daylight & contact shadows, natural organic cushion softness (smooth out any polygonal 3D facets while keeping exact outer silhouettes), and ultra-real PBR fabric/cane/wood/brass micro-textures.'
          : 'Transform IMAGE 1 into ONE breathtaking, indistinguishable-from-real-life architectural photograph (100% V-Ray / Corona physical lighting, global illumination, realistic micro-textures, velvet falloff grazing sheen, crisp ambient occlusion contact shadows under every leg/plinth, zero CGI/plastic look).',
      ];

      if (layoutLock) {
        promptSections.push(
          '',
          '=== ABSOLUTE PIXEL-EXACT LAYOUT & GEOMETRY LOCK (NON-NEGOTIABLE) ===',
          '- DO NOT move, shift, rotate, swap, resize, mirror, or remove ANY piece of furniture shown in IMAGE 1.',
          '- DO NOT change the camera position, tilt, zoom, focal length, or room proportions from IMAGE 1.',
          '- DO NOT invent extra sofas, extra armchairs, extra tables, extra lamps, or random clutter that are not in IMAGE 1 (unless the user explicitly typed a specific object to add in the prompt below).',
          '- Keep the exact number of furniture pieces and their exact screen coordinates matching IMAGE 1 1:1.',
          '- Smooth any rigid/faceted 3D cushion corners into lush, soft, tailored upholstery forms strictly within each item’s existing pixel silhouette.'
        );
      }

      if (trimmedUserPrompt) {
        promptSections.push(
          '',
          '=== 1. USER DIRECT PROMPT (HIGHEST PRIORITY — APPLY VISIBLY WITHOUT BREAKING LOCKED FURNITURE) ===',
          `The user wrote this exact instruction (Turkish/English — understand fully and execute faithfully in the final rendered image):`,
          `"${trimmedUserPrompt}"`,
          '- Apply every requested lighting mood, window view, wall/floor texture, and material realism cleanly.',
          '- Unless the user prompt explicitly asks to remove or replace a specific piece of furniture, KEEP every placed catalog furniture item from IMAGE 1 in its EXACT pixel coordinates and orientation.'
        );
      }

      if (productMemoryLines.length > 0) {
        promptSections.push(
          '',
          '=== 2. CATALOG PRODUCT VISUAL & MATERIAL MEMORY (1:1 SURFACE REALISM AT LOCKED COORDINATES) ===',
          'Every product below is ALREADY placed in IMAGE 1 at its locked coordinates. Upgrade each piece’s upholstery weave, velvet nap sheen, cane weave, wood grain, pillows, and hardware to museum-grade V-Ray realism WITHOUT moving or reshaping its footprint:',
          ...productMemoryLines
        );
      }

      promptSections.push(
        '',
        '=== 3. ARCHITECTURAL SCENE & RENDER SETTINGS ===',
        sceneDirectives,
        '',
        '=== 4. ROOM CONTEXT & STRICT QUALITY LOCK ===',
        `Room context: ${roomSummary || 'Interior architectural room shown in IMAGE 1.'}`,
        '- CAMERA & GEOMETRY LOCK: Strictly lock IMAGE 1 camera angle, perspective, room walls, ceiling height, window/door openings, and placed furniture coordinates.',
        '- ZERO UI, ZERO TEXT, ZERO WATERMARKS, ZERO SPLIT-SCREEN LINES, ZERO PEOPLE — output ONLY one clean full-bleed photorealistic interior photograph.'
      );

      const parts = [{ text: promptSections.join('\n') }, { inlineData: { mimeType: snap.mimeType, data: snap.data } }];
      if (refImg) {
        parts.push({ inlineData: { mimeType: refImg.mimeType, data: refImg.data } });
      }
      for (const pref of attachedProductRefs) {
        parts.push({ inlineData: { mimeType: pref.img.mimeType, data: pref.img.data } });
      }

      const renderModels = [
        'gemini-3.1-flash-image',
        'gemini-3-pro-image',
        'gemini-3.1-flash-lite-image',
        'gemini-3.1-flash-image-preview',
        'gemini-nano-banana-2.1',
        'gemini-2.5-flash-image',
      ];

      const { model, json } = await callGeminiWithFallback(
        apiKey,
        renderModels,
        {
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseModalities: ['TEXT', 'IMAGE'],
            ...(layoutLock ? { temperature: 0.25 } : {}),
          },
        },
        'image'
      );

      const renderImageDataUrl = extractInlineImage(json);
      if (!renderImageDataUrl) {
        return res.status(502).json({ ok: false, error: 'Fotogerçekçi render üretilemedi.' });
      }

      return res.status(200).json({
        ok: true,
        model,
        usedReferenceTransfer: Boolean(refImg || attachedProductRefs.length > 0),
        productMemoryCount: memoriesArr.length,
        attachedProductRefCount: attachedProductRefs.length,
        renderImageDataUrl,
      });
    }

    return res.status(400).json({ ok: false, error: `Bilinmeyen işlem: ${action}` });
  } catch (err) {
    const msg =
      err && typeof err === 'object' && Array.isArray(err.errors)
        ? err.errors.map((e) => (e instanceof Error ? e.message : String(e))).join(' | ')
        : err instanceof Error
        ? err.message
        : 'Pinterest AI işleminde sunucu hatası.';
    return res.status(500).json({
      ok: false,
      error: msg.slice(0, 520),
    });
  }
}
