"""
MekanAR — RunPod Serverless 1:1 3B Mobilya Üretim Worker'ı (Hunyuan3D-2.1 Full PBR · 2K)
  - Temiz arka plan + stüdyo zemin gölgesi filtresi -> ham beyaz mesh üzerinde otomatik zemin
    katmanı temizliği (UV atlasının %100'ü yalnızca mobilyaya ayrılır -> sıfır doku taşması!).
  - Hunyuan3D-2.1 Paint PBR + RealESRGAN x4 (downsample=False -> gerçek 2048x2048 2K Albedo,
    Roughness, Metallic, Normal) + yumuşak vertex NORMAL'ları (gerçekçi AR ışıklandırması!).
  - Doğrudan Cloudflare R2'ye 2K PBR .GLB yükler (Vercel 4.5 MB sınırına hiç takılmaz!).
"""

import base64
import gc
import hashlib
import io
import json
import os
import struct
import sys
import tempfile
import time
import traceback
from typing import Dict, List, Optional

os.environ.setdefault("HF_HOME", "/models/hf")
os.environ.setdefault("HY3DGEN_MODELS", "/models/hy3d21")
os.environ.setdefault("U2NET_HOME", "/models/u2net")
os.environ.setdefault("PYOPENGL_PLATFORM", "egl")
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF", "expandable_segments:True")

HY3D_ROOT = "/opt/Hunyuan3D-2.1"
for p in (HY3D_ROOT, f"{HY3D_ROOT}/hy3dshape", f"{HY3D_ROOT}/hy3dpaint"):
    if p not in sys.path:
        sys.path.insert(0, p)

try:
    from torchvision_fix import apply_fix

    apply_fix()
except Exception as exc:
    print(f"[ar3d-21] torchvision_fix uyarı: {exc}", flush=True)

import cv2
import numpy as np
import requests
import runpod
import torch
import trimesh
from PIL import Image, ImageOps

MODEL_DIR = "/models/hy3d21"
MAX_FALLBACK_BASE64_BYTES = 2_550_000

_STATE = {
    "rembg": None,
    "shape": None,
    "paint": None,
    "paint_mode": None,
}


def _vram_gb() -> float:
    if not torch.cuda.is_available():
        return 0.0
    try:
        return float(torch.cuda.get_device_properties(0).total_memory) / (1024.0 ** 3)
    except Exception:
        return 0.0


def _decode_image(data_str: str, max_side: int = 1024) -> Image.Image:
    raw = data_str.split(",", 1)[1] if "," in data_str[:120] else data_str
    img = Image.open(io.BytesIO(base64.b64decode(raw)))
    img = ImageOps.exif_transpose(img).convert("RGB")
    if max(img.size) > max_side:
        s = float(max_side) / float(max(img.size))
        img = img.resize(
            (max(64, int(round(img.width * s))), max(64, int(round(img.height * s)))),
            Image.Resampling.LANCZOS,
        )
    return img


def _ensure_rembg():
    if _STATE["rembg"] is None:
        from hy3dshape.rembg import BackgroundRemover

        _STATE["rembg"] = BackgroundRemover()
    return _STATE["rembg"]


def _clean_studio_background(rembg, rgb_img: Image.Image, out_max_side: int = 1024) -> Image.Image:
    """
    rembg çıktısındaki yarı saydam stüdyo zemin gölgelerini keskinleştirip atar;
    ince mobilya ayaklarını ve hazeran örgüsünü eritmeden temiz kare kadraj hazırlar.
    """
    rgba = rembg(rgb_img).convert("RGBA")
    arr = np.array(rgba)
    alpha = arr[:, :, 3]

    # Zayıf gölge piksellerini temizle (ince ayaklara zarar vermeden alpha >= 175)
    hard_mask = (alpha >= 175).astype(np.uint8) * 255
    num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(hard_mask, connectivity=8)
    if num_labels > 1:
        areas = stats[1:, cv2.CC_STAT_AREA]
        main_label = 1 + int(np.argmax(areas))
        keep = (labels == main_label).astype(np.uint8) * 255
        keep = cv2.GaussianBlur(keep, (3, 3), 0)
        arr[:, :, 3] = np.where(keep > 110, alpha, 0)
    else:
        arr[:, :, 3] = np.where(alpha >= 175, alpha, 0)

    # Sıkı kırp ve temiz %8 çerçeve ile kareye ortala (Hunyuan3D Shape için maksimum detay!)
    ys, xs = np.where(arr[:, :, 3] > 20)
    if len(xs) > 50 and len(ys) > 50:
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        crop = Image.fromarray(arr[y0:y1, x0:x1], mode="RGBA")
        side = int(round(max(crop.width, crop.height) * 1.14))
        side = max(256, min(out_max_side, side))
        sc = (side * 0.88) / float(max(crop.width, crop.height))
        nw, nh = max(16, int(round(crop.width * sc))), max(16, int(round(crop.height * sc)))
        crop = crop.resize((nw, nh), Image.Resampling.LANCZOS)
        out = Image.new("RGBA", (side, side), (0, 0, 0, 0))
        out.paste(crop, ((side - nw) // 2, (side - nh) // 2), crop)
        return out

    return Image.fromarray(arr, mode="RGBA")


def _strip_floor_sheet_from_mesh(mesh: trimesh.Trimesh) -> trimesh.Trimesh:
    """
    UV açma ve PBR boyamadan ÖNCE şekil çıktısında kalan olası ince stüdyo zemin levhasını
    temizler. Böylece 2K UV dokusunun %100'ü yalnızca mobilyanın kendisine ayrılır!
    """
    try:
        if not isinstance(mesh, trimesh.Trimesh) or len(mesh.faces) < 500:
            return mesh
        pts = np.asarray(mesh.vertices, dtype=np.float32)
        faces = np.asarray(mesh.faces, dtype=np.int64)
        ys = pts[:, 1]
        ymin, ymax = float(ys.min()), float(ys.max())
        h = ymax - ymin
        if h < 1e-4:
            return mesh

        # Mobilya gövdesinin (en alt %10'un üstündeki kısım) X-Z kapladığı alanı ölç
        body_pts = pts[ys > ymin + h * 0.12]
        if len(body_pts) < 100:
            return mesh
        bx0, bx1 = float(body_pts[:, 0].min()), float(body_pts[:, 0].max())
        bz0, bz1 = float(body_pts[:, 2].min()), float(body_pts[:, 2].max())
        bw, bd = bx1 - bx0, bz1 - bz0
        total_w = float(pts[:, 0].max() - pts[:, 0].min())
        total_d = float(pts[:, 2].max() - pts[:, 2].min())

        # Eğer en alt dilim gövdeden belirgin biçimde taşıyorsa zemin levhası vardır -> temizle!
        if total_w > bw * 1.18 or total_d > bd * 1.18:
            v0, v1, v2 = pts[faces[:, 0]], pts[faces[:, 1]], pts[faces[:, 2]]
            tri_y_max = np.maximum(np.maximum(v0[:, 1], v1[:, 1]), v2[:, 1])
            tri_cx = (v0[:, 0] + v1[:, 0] + v2[:, 0]) / 3.0
            tri_cz = (v0[:, 2] + v1[:, 2] + v2[:, 2]) / 3.0
            n = np.cross(v1 - v0, v2 - v0)
            ny = np.abs(n[:, 1]) / (np.linalg.norm(n, axis=1) + 1e-12)

            outside = (
                (tri_cx < bx0 - bw * 0.03)
                | (tri_cx > bx1 + bw * 0.03)
                | (tri_cz < bz0 - bd * 0.03)
                | (tri_cz > bz1 + bd * 0.03)
            )
            is_sheet = (tri_y_max < ymin + h * 0.06) & (outside | (ny > 0.82))
            removed = int(is_sheet.sum())
            if 0 < removed < len(faces) * 0.5:
                cleaned = mesh.submesh([~is_sheet], append=True)
                print(
                    f"[ar3d-21] Boyama öncesi zemin levhası temizlendi: -{removed} yüzey (kalan {len(cleaned.faces)})",
                    flush=True,
                )
                return cleaned
    except Exception as exc:
        print(f"[ar3d-21] Zemin filtresi uyarı (devam): {exc}", flush=True)
    return mesh


def _get_shape_pipeline():
    if _STATE["shape"] is None:
        from hy3dshape.pipelines import Hunyuan3DDiTFlowMatchingPipeline

        t0 = time.time()
        ckpt = os.path.join(MODEL_DIR, "hunyuan3d-dit-v2-1", "model.fp16.ckpt")
        cfg = os.path.join(MODEL_DIR, "hunyuan3d-dit-v2-1", "config.yaml")
        pipe = Hunyuan3DDiTFlowMatchingPipeline.from_single_file(
            ckpt_path=ckpt,
            config_path=cfg,
            device="cuda" if torch.cuda.is_available() else "cpu",
            dtype=torch.float16,
            use_safetensors=False,
        )
        _STATE["shape"] = pipe
        print(f"[ar3d-21] Shape v2.1 yüklendi ({time.time() - t0:.1f} sn)", flush=True)
    return _STATE["shape"]


def _get_paint_pipeline(n_views: int = 6, paint_res: Optional[int] = None, texture_size: int = 2048):
    high_vram = _vram_gb() >= 36.0
    if paint_res is None:
        paint_res = 768 if high_vram else 512
    want_key = (int(n_views), int(paint_res), int(texture_size))
    if _STATE["paint"] is not None and _STATE.get("paint_mode") != want_key:
        try:
            del _STATE["paint"]
        except Exception:
            pass
        _STATE["paint"] = None
        _STATE["paint_mode"] = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    if _STATE["paint"] is None:
        from textureGenPipeline import Hunyuan3DPaintConfig, Hunyuan3DPaintPipeline

        t0 = time.time()
        conf = Hunyuan3DPaintConfig(max_num_view=int(n_views), resolution=int(paint_res))
        conf.multiview_pretrained_path = MODEL_DIR
        conf.multiview_cfg_path = os.path.join(HY3D_ROOT, "hy3dpaint", "cfgs", "hunyuan-paint-pbr.yaml")
        conf.custom_pipeline = os.path.join(HY3D_ROOT, "hy3dpaint", "hunyuanpaintpbr")
        conf.realesrgan_ckpt_path = os.path.join(HY3D_ROOT, "hy3dpaint", "ckpt", "RealESRGAN_x4plus.pth")
        if os.path.isdir("/models/dinov2-giant"):
            conf.dino_ckpt_path = "/models/dinov2-giant"
        conf.render_size = 2048
        conf.texture_size = int(texture_size)
        pipe = Hunyuan3DPaintPipeline(conf)
        _STATE["paint"] = pipe
        _STATE["paint_mode"] = want_key
        print(
            f"[ar3d-21] Paint PBR v2.1 yüklendi (views={n_views}, res={conf.resolution}, tex={conf.texture_size}, vram={_vram_gb():.1f}GB, {time.time() - t0:.1f} sn)",
            flush=True,
        )
    return _STATE["paint"]


def _resize_pil(im: Image.Image, max_side: int) -> Image.Image:
    if max(im.size) <= max_side:
        return im
    s = float(max_side) / float(max(im.size))
    return im.resize(
        (max(64, int(round(im.width * s))), max(64, int(round(im.height * s)))),
        Image.Resampling.LANCZOS,
    )


def _encode_jpg(im: Image.Image, q: int, subsampling: int = -1) -> bytes:
    b = io.BytesIO()
    kwargs = {"format": "JPEG", "quality": q, "optimize": True}
    if subsampling >= 0:
        kwargs["subsampling"] = subsampling
    im.convert("RGB").save(b, **kwargs)
    return b.getvalue()


def _compute_smooth_vertex_normals(pts: np.ndarray, faces: np.ndarray) -> np.ndarray:
    """
    Açı/alan ağırlıklı yumuşak vertex normal vektörleri üretir.
    AR (ARKit / ARCore / WebXR) ışıklandırmasının plastik/düz görünmemesi için ZORUNLUDUR!
    """
    normals = np.zeros_like(pts, dtype=np.float64)
    v0 = pts[faces[:, 0]].astype(np.float64)
    v1 = pts[faces[:, 1]].astype(np.float64)
    v2 = pts[faces[:, 2]].astype(np.float64)
    fn = np.cross(v1 - v0, v2 - v0)
    np.add.at(normals, faces[:, 0], fn)
    np.add.at(normals, faces[:, 1], fn)
    np.add.at(normals, faces[:, 2], fn)
    lengths = np.linalg.norm(normals, axis=1, keepdims=True)
    bad = lengths[:, 0] < 1e-12
    normals = np.divide(normals, np.where(lengths < 1e-12, 1.0, lengths))
    normals[bad] = [0.0, 1.0, 0.0]
    return normals.astype(np.float32)


def _build_pbr_glb_from_obj(
    obj_path: str,
    width_cm: Optional[float],
    depth_cm: Optional[float],
    height_cm: Optional[float],
    tex_max_side: int = 2048,
    jpg_q: int = 92,
):
    """
    Hunyuan3D-2.1 Paint PBR çıktısı (.obj + 2K Albedo + Metallic + Roughness + opsiyonel Normal)
    dosyalarını doğrudan 1:1 gerçek cm ölçülü, y=0 tabanlı, YUMUŞAK VERTEX NORMAL'lı ve
    mobilya PBR kalibrasyonlu ikili .GLB olarak paketler.
    """
    base_no_ext = os.path.splitext(obj_path)[0]
    albedo_path = f"{base_no_ext}.jpg"
    metallic_path = f"{base_no_ext}_metallic.jpg"
    roughness_path = f"{base_no_ext}_roughness.jpg"
    normal_path = f"{base_no_ext}_normal.jpg"

    mesh = trimesh.load(obj_path, force="mesh", process=False)
    pts = np.asarray(mesh.vertices, dtype=np.float32).copy()
    faces = np.asarray(mesh.faces, dtype=np.uint32).copy()
    uvs = None
    if hasattr(mesh.visual, "uv") and mesh.visual.uv is not None:
        uvs = np.asarray(mesh.visual.uv, dtype=np.float32).copy()
        # OBJ UV (alt-sol orijin) -> glTF 2.0 UV (üst-sol orijin)
        uvs[:, 1] = 1.0 - uvs[:, 1]

    # Ölçek ve eksen hizalama (doğrudan vertex koordinatlarına işlenir -> sıfır node-matrix hatası!)
    pmin, pmax = pts.min(axis=0), pts.max(axis=0)
    ext = pmax - pmin
    tw = (float(width_cm) / 100.0) if (width_cm and float(width_cm) > 5) else 0.0
    td = (float(depth_cm) / 100.0) if (depth_cm and float(depth_cm) > 5) else 0.0
    th = (float(height_cm) / 100.0) if (height_cm and float(height_cm) > 5) else 0.0

    # Uzun yatay eksen hedef genişlikle uyuşmuyorsa 90° Y etrafında döndür
    if tw > 0 and td > 0 and (
        (tw > td * 1.15 and ext[2] > ext[0] * 1.15)
        or (td > tw * 1.15 and ext[0] > ext[2] * 1.15)
    ):
        old_x = pts[:, 0].copy()
        pts[:, 0] = pts[:, 2]
        pts[:, 2] = -old_x
        pmin, pmax = pts.min(axis=0), pts.max(axis=0)
        ext = pmax - pmin

    if tw > 0 and td > 0 and th > 0 and ext[0] > 1e-4 and ext[1] > 1e-4 and ext[2] > 1e-4:
        sx, sy, sz = tw / float(ext[0]), th / float(ext[1]), td / float(ext[2])
        base_s = sorted([sx, sy, sz])[1]
        clamp = lambda v: max(base_s * 0.84, min(base_s * 1.18, v))
        pts[:, 0] *= clamp(sx)
        pts[:, 1] *= clamp(sy)
        pts[:, 2] *= clamp(sz)
    elif tw > 0 and ext[0] > 1e-4:
        pts *= tw / float(ext[0])
    elif th > 0 and ext[1] > 1e-4:
        pts *= th / float(ext[1])

    pmin, pmax = pts.min(axis=0), pts.max(axis=0)
    pts[:, 0] -= (pmin[0] + pmax[0]) * 0.5
    pts[:, 1] -= pmin[1]
    pts[:, 2] -= (pmin[2] + pmax[2]) * 0.5

    fmin, fmax = pts.min(axis=0), pts.max(axis=0)
    fext = fmax - fmin
    w_cm = max(1, int(round(float(fext[0]) * 100.0)))
    h_cm = max(1, int(round(float(fext[1]) * 100.0)))
    d_cm = max(1, int(round(float(fext[2]) * 100.0)))

    # Yumuşak vertex normal'larını hesapla (kumaş ve kolçaklarda gerçek oda ışığı!)
    v_normals = _compute_smooth_vertex_normals(pts, faces)

    # Sıfırdan temiz glTF 2.0 ikili .GLB inşa et
    def pad4(n: int) -> int:
        return (4 - (n % 4)) % 4

    bin_buf = bytearray()
    bvs = []
    accessors = []

    def push_bv(data: bytes, target: Optional[int] = None) -> int:
        p = pad4(len(bin_buf))
        if p:
            bin_buf.extend(b"\x00" * p)
        off = len(bin_buf)
        bin_buf.extend(data)
        entry = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            entry["target"] = target
        bvs.append(entry)
        return len(bvs) - 1

    pos_bv = push_bv(pts.astype(np.float32).tobytes(), 34962)
    pos_acc = len(accessors)
    accessors.append(
        {
            "bufferView": pos_bv,
            "componentType": 5126,
            "count": len(pts),
            "type": "VEC3",
            "min": [float(v) for v in fmin],
            "max": [float(v) for v in fmax],
        }
    )

    norm_bv = push_bv(v_normals.astype(np.float32).tobytes(), 34962)
    norm_acc = len(accessors)
    accessors.append(
        {
            "bufferView": norm_bv,
            "componentType": 5126,
            "count": len(v_normals),
            "type": "VEC3",
        }
    )

    attrs = {"POSITION": pos_acc, "NORMAL": norm_acc}
    if uvs is not None and len(uvs) == len(pts):
        uv_bv = push_bv(uvs.astype(np.float32).tobytes(), 34962)
        uv_acc = len(accessors)
        accessors.append(
            {
                "bufferView": uv_bv,
                "componentType": 5126,
                "count": len(uvs),
                "type": "VEC2",
            }
        )
        attrs["TEXCOORD_0"] = uv_acc

    idx_bv = push_bv(faces.astype(np.uint32).tobytes(), 34963)
    idx_acc = len(accessors)
    accessors.append(
        {
            "bufferView": idx_bv,
            "componentType": 5125,
            "count": int(faces.size),
            "type": "SCALAR",
        }
    )

    images = []
    textures = []

    def push_tex(pil_img: Image.Image, name: str, q: int, subsampling: int = -1) -> int:
        jb = _encode_jpg(pil_img, q, subsampling=subsampling)
        bv_i = push_bv(jb)
        im_i = len(images)
        images.append({"name": name, "mimeType": "image/jpeg", "bufferView": bv_i})
        t_i = len(textures)
        textures.append({"sampler": 0, "source": im_i})
        return t_i

    sub444 = 0 if tex_max_side >= 3072 else -1
    albedo_pil = _resize_pil(Image.open(albedo_path).convert("RGB"), tex_max_side)
    tw_px, th_px = albedo_pil.size
    albedo_tex = push_tex(albedo_pil, "pbr_albedo", jpg_q, subsampling=sub444)

    # Gerçek Hunyuan3D-2.1 Roughness & Metallic + mobilya dielektrik kalibrasyonu
    # (Ahşap/lake parlaklığını korur, kadife kumaşta sahte metalikliği sıfırlar!)
    rgb_f = np.asarray(albedo_pil, dtype=np.float32) / 255.0
    lum = 0.2126 * rgb_f[:, :, 0] + 0.7152 * rgb_f[:, :, 1] + 0.0722 * rgb_f[:, :, 2]
    ao_u8 = np.clip(np.round(((lum ** 0.35) * 0.55 + 0.45) * 255.0), 115, 255).astype(np.uint8)

    if os.path.exists(roughness_path):
        r_raw = np.asarray(
            Image.open(roughness_path).convert("L").resize((tw_px, th_px), Image.Resampling.LANCZOS),
            dtype=np.float32,
        )
        # Lake/ceviz/pirinç parlaklığı (0.22..0.40) + kadife matlığı (0.75..0.95) doğal korunur
        rough_u8 = np.clip(np.round(r_raw * 0.85 + 32.0), 55, 242).astype(np.uint8)
    else:
        rough_u8 = np.clip(np.round((0.86 - lum * 0.12) * 255.0), 165, 238).astype(np.uint8)

    if os.path.exists(metallic_path):
        m_raw = np.asarray(
            Image.open(metallic_path).convert("L").resize((tw_px, th_px), Image.Resampling.LANCZOS),
            dtype=np.float32,
        )
        # Yalnızca gerçekten parlak metal (> 185) bölgeleri metalik bırak; kadife kumaş & ahşap = 0!
        metal_u8 = np.where(m_raw > 185.0, np.clip((m_raw - 185.0) * 3.4, 0, 240), 0.0).astype(np.uint8)
    else:
        metal_u8 = np.zeros((th_px, tw_px), dtype=np.uint8)

    orm_pil = Image.fromarray(np.stack([ao_u8, rough_u8, metal_u8], axis=-1), mode="RGB")
    orm_tex = push_tex(orm_pil, "pbr_orm", max(86, jpg_q - 1), subsampling=sub444)

    if os.path.exists(normal_path):
        norm_pil = Image.open(normal_path).convert("RGB").resize((tw_px, th_px), Image.Resampling.LANCZOS)
    else:
        gy, gx = np.gradient(lum)
        nx, ny, nz = -gx * 1.8, -gy * 1.8, np.ones_like(lum)
        inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
        norm_arr = np.stack(
            [
                np.clip(np.round((nx * inv * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8),
                np.clip(np.round((ny * inv * 0.5 + 0.5) * 255.0), 0, 255).astype(np.uint8),
                np.clip(np.round((nz * inv * 0.5 + 0.5) * 255.0), 128, 255).astype(np.uint8),
            ],
            axis=-1,
        )
        norm_pil = Image.fromarray(norm_arr, mode="RGB")
    norm_tex = push_tex(norm_pil, "pbr_normal", max(88, jpg_q - 1), subsampling=sub444)

    has_real_metal = bool(metal_u8.max() > 30)
    k_label = max(1, tw_px // 1024)
    gltf = {
        "asset": {"version": "2.0", "generator": f"MekanAR Hunyuan3D-2.1 {k_label}K PBR"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "MekanAR_Furniture", "mesh": 0}],
        "meshes": [
            {
                "name": "FurnitureMesh",
                "primitives": [{"attributes": attrs, "indices": idx_acc, "material": 0, "mode": 4}],
            }
        ],
        "materials": [
            {
                "name": f"MekanAR_PBR_21_{k_label}K",
                "pbrMetallicRoughness": {
                    "baseColorFactor": [1.0, 1.0, 1.0, 1.0],
                    "baseColorTexture": {"index": albedo_tex},
                    "metallicFactor": 1.0 if has_real_metal else 0.0,
                    "roughnessFactor": 1.0,
                    "metallicRoughnessTexture": {"index": orm_tex},
                },
                "normalTexture": {"index": norm_tex, "scale": 0.55},
                "occlusionTexture": {"index": orm_tex, "strength": 0.85},
            }
        ],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "textures": textures,
        "images": images,
        "accessors": accessors,
        "bufferViews": bvs,
        "buffers": [{"byteLength": 0}],
    }

    p_end = pad4(len(bin_buf))
    if p_end:
        bin_buf.extend(b"\x00" * p_end)
    gltf["buffers"][0]["byteLength"] = len(bin_buf)

    new_json = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    jp = pad4(len(new_json))
    if jp:
        new_json += b" " * jp

    total = 12 + 8 + len(new_json) + 8 + len(bin_buf)
    out = bytearray()
    out.extend(struct.pack("<III", 0x46546C67, 2, total))
    out.extend(struct.pack("<II", len(new_json), 0x4E4F534A))
    out.extend(new_json)
    out.extend(struct.pack("<II", len(bin_buf), 0x004E4942))
    out.extend(bin_buf)
    return bytes(out), w_cm, d_cm, h_cm, (tw_px, th_px), int(len(pts)), int(len(faces))


def handler(job):
    t_start = time.time()
    try:
        inp = job.get("input") or {}
        raw_images = inp.get("images")

        imgs_dict: Dict[str, str] = {}
        if isinstance(raw_images, dict):
            for k in ("front", "back", "left", "right"):
                if isinstance(raw_images.get(k), str) and raw_images.get(k):
                    imgs_dict[k] = raw_images[k]
        elif isinstance(raw_images, list) and raw_images:
            for k, v in zip(("front", "back", "left", "right"), raw_images):
                if isinstance(v, str) and v:
                    imgs_dict[k] = v

        if "front" not in imgs_dict:
            return {"ok": False, "error": "En az 1 önden ('front') ürün fotoğrafı gereklidir."}

        # Opsiyonel gelişmiş ayarlar: doğrudan input alanlarından veya geriye uyumlu images.right ("MEKANAR_OPTS:{...}") üzerinden
        extra_opts: Dict = {}
        raw_right = imgs_dict.get("right", "")
        if isinstance(raw_right, str) and raw_right.startswith("MEKANAR_OPTS:"):
            try:
                parsed_opts = json.loads(raw_right[len("MEKANAR_OPTS:"):])
                if isinstance(parsed_opts, dict):
                    extra_opts = parsed_opts
            except Exception as exc:
                print(f"[ar3d-21] MEKANAR_OPTS parse uyarı: {exc}", flush=True)
            imgs_dict.pop("right", None)

        width_cm = inp.get("width_cm")
        depth_cm = inp.get("depth_cm")
        height_cm = inp.get("height_cm")
        product_id = inp.get("product_id")
        r2_put_url = inp.get("r2_put_url")
        r2_public_url = inp.get("r2_public_url")
        part_put_urls = extra_opts.get("part_put_urls") or inp.get("part_put_urls") or []
        quality = str(extra_opts.get("quality") or inp.get("quality") or "studio").strip().lower()
        is_ultra = (
            quality in ("ultra", "ultra4k", "4k", "max")
            or "ultra4k" in str(product_id or "").lower()
        )

        req_faces = int(extra_opts.get("target_faces") or inp.get("target_faces") or (120000 if is_ultra else 40000))
        req_faces = max(20000, min(200000, req_faces))
        req_octree = int(extra_opts.get("octree") or inp.get("octree") or (512 if is_ultra else 384))
        req_octree = max(256, min(512, req_octree))
        req_views = int(extra_opts.get("num_views") or inp.get("num_views") or (8 if is_ultra else 6))
        req_views = max(4, min(9, req_views))
        req_tex = int(extra_opts.get("texture_size") or inp.get("texture_size") or (4096 if is_ultra else 2048))
        req_tex = 4096 if req_tex >= 3072 else 2048
        raw_seed = extra_opts.get("seed") if "seed" in extra_opts else inp.get("seed")
        req_seed = int(raw_seed) if raw_seed is not None else 42

        rembg = _ensure_rembg()
        img_max = 1536 if is_ultra else 1024
        front_clean = _clean_studio_background(rembg, _decode_image(imgs_dict["front"], max_side=img_max), out_max_side=img_max)

        low_vram = _vram_gb() < 36.0
        os.environ["MEKANAR_TARGET_FACES"] = str(req_faces)

        # 1) Şekil Üretimi: Ultra4K modunda 512^3 octree + 50 adım (OOM güvenliğiyle otomatik düşürme!)
        shape_pipe = _get_shape_pipeline()
        if low_vram and torch.cuda.is_available():
            shape_pipe.to("cuda")

        t_shape = time.time()
        octree_candidates = []
        for cand in (req_octree, 448, 384):
            if cand <= req_octree and cand not in octree_candidates:
                octree_candidates.append(cand)
        steps = 50 if is_ultra else 40
        mesh = None
        used_octree = octree_candidates[-1]
        for oct_res in octree_candidates:
            try:
                with torch.no_grad():
                    mesh = shape_pipe(
                        image=front_clean,
                        num_inference_steps=steps,
                        guidance_scale=7.5,
                        octree_resolution=oct_res,
                        num_chunks=10000 if oct_res >= 448 else 20000,
                        generator=torch.manual_seed(req_seed),
                        output_type="trimesh",
                    )[0]
                used_octree = oct_res
                break
            except torch.cuda.OutOfMemoryError:
                print(f"[ar3d-21] octree={oct_res} VRAM sınırı -> bir alt çözünürlük deneniyor...", flush=True)
                gc.collect()
                torch.cuda.empty_cache()
        if mesh is None:
            raise RuntimeError("Şekil üretimi VRAM nedeniyle tamamlanamadı.")
        shape_sec = round(time.time() - t_shape, 2)

        # UV açma ve boyamadan ÖNCE olası stüdyo zemin levhasını temizle!
        mesh = _strip_floor_sheet_from_mesh(mesh)

        if low_vram and torch.cuda.is_available():
            shape_pipe.to("cpu")
            gc.collect()
            torch.cuda.empty_cache()

        # 2) Gerçek 2K / 4K PBR Boyama: Hunyuan3D-2.1 Paint PBR + RealESRGAN x4 (downsample=False + multi-view bugfix!)
        with tempfile.TemporaryDirectory(prefix="hy3d21_") as tmpdir:
            raw_mesh_path = os.path.join(tmpdir, "white_mesh.glb")
            out_obj_path = os.path.join(tmpdir, "textured_mesh.obj")
            mesh.export(raw_mesh_path)

            t_paint = time.time()
            high_vram = _vram_gb() >= 36.0
            paint_attempts = [
                (req_views, 768 if high_vram else 512),
                (6, 512),
            ]
            # Remove duplicate attempts
            seen_att = set()
            uniq_attempts = []
            for a in paint_attempts:
                if a not in seen_att:
                    seen_att.add(a)
                    uniq_attempts.append(a)

            used_views, used_paint_res = uniq_attempts[-1]
            painted = False
            for att_views, att_res in uniq_attempts:
                try:
                    paint_pipe = _get_paint_pipeline(n_views=att_views, paint_res=att_res, texture_size=req_tex)
                    with torch.no_grad():
                        paint_pipe(
                            mesh_path=raw_mesh_path,
                            image_path=front_clean,
                            output_mesh_path=out_obj_path,
                            use_remesh=True,
                            save_glb=False,
                        )
                    used_views, used_paint_res = att_views, att_res
                    painted = True
                    break
                except torch.cuda.OutOfMemoryError:
                    print(f"[ar3d-21] Paint OOM (views={att_views}, res={att_res}) -> bir alt profile geçiliyor...", flush=True)
                    gc.collect()
                    if torch.cuda.is_available():
                        torch.cuda.empty_cache()
            if not painted:
                raise RuntimeError("PBR doku boyama VRAM nedeniyle tamamlanamadı.")
            paint_sec = round(time.time() - t_paint, 2)

            if low_vram and torch.cuda.is_available():
                gc.collect()
                torch.cuda.empty_cache()

            use_direct_r2 = bool(r2_put_url and r2_public_url)
            if use_direct_r2:
                final_glb, w_cm, d_cm, h_cm, tex_wh, v_cnt, f_cnt = _build_pbr_glb_from_obj(
                    out_obj_path,
                    width_cm=width_cm,
                    depth_cm=depth_cm,
                    height_cm=height_cm,
                    tex_max_side=req_tex,
                    jpg_q=96 if is_ultra else 92,
                )
                put_res = requests.put(
                    r2_put_url,
                    data=final_glb,
                    headers={"Content-Type": "model/gltf-binary"},
                    timeout=180,
                )
                if not put_res.ok:
                    raise RuntimeError(f"R2 doğrudan yükleme başarısız ({put_res.status_code}): {put_res.text[:200]}")

                # Büyük 4K .GLB için isteğe bağlı 3.5 MB parçalı R2 yükleme (Vercel 4.5 MB sınırından bağımsız!)
                uploaded_parts = 0
                glb_sha12 = hashlib.sha256(final_glb).hexdigest()[:12]
                if isinstance(part_put_urls, list) and len(part_put_urls) > 0:
                    chunk_sz = 3_500_000
                    chunks = [final_glb[i : i + chunk_sz] for i in range(0, len(final_glb), chunk_sz)]
                    if len(chunks) <= len(part_put_urls):
                        for ci, ch in enumerate(chunks):
                            pr = requests.put(
                                part_put_urls[ci],
                                data=ch,
                                headers={"Content-Type": "application/octet-stream"},
                                timeout=120,
                            )
                            if not pr.ok:
                                raise RuntimeError(f"R2 parça {ci} yükleme hatası ({pr.status_code})")
                        uploaded_parts = len(chunks)
                    else:
                        print(f"[ar3d-21] Uyarı: {len(chunks)} parça gerekli, yalnızca {len(part_put_urls)} URL verildi.", flush=True)

                total_sec = round(time.time() - t_start, 2)
                gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu"
                print(
                    f"[ar3d-21] R2 DIRECT OK ({quality}): octree={used_octree} faces={f_cnt} views={used_views} "
                    f"paint_res={used_paint_res} shape={shape_sec}s paint={paint_sec}s total={total_sec}s "
                    f"tex={tex_wh[0]}x{tex_wh[1]} size={len(final_glb)/1024:.0f}KB parts={uploaded_parts} sha={glb_sha12} "
                    f"dims={w_cm}x{d_cm}x{h_cm}cm gpu={gpu_name}",
                    flush=True,
                )
                model_label = (
                    f"Hunyuan3D-2.1 Ultra {tex_wh[0]//1024}K PBR ({used_octree}^3, {f_cnt}t, {used_views}v, parts={uploaded_parts}, bytes={len(final_glb)}, sha={glb_sha12})"
                    if is_ultra
                    else "Hunyuan3D-2.1 Studio 2K PBR"
                )
                return {
                    "ok": True,
                    "r2DirectSaved": True,
                    "productId": product_id,
                    "glbUrl": r2_public_url,
                    "widthCm": w_cm,
                    "depthCm": d_cm,
                    "heightCm": h_cm,
                    "dimensionsCm": f"{w_cm} × {d_cm} × {h_cm} cm",
                    "sizeKB": round(len(final_glb) / 1024.0, 1),
                    "bytes": len(final_glb),
                    "parts": uploaded_parts,
                    "sha12": glb_sha12,
                    "texSize": f"{tex_wh[0]}x{tex_wh[1]}",
                    "octree": used_octree,
                    "vertsCount": v_cnt,
                    "facesCount": f_cnt,
                    "numViews": used_views,
                    "paintRes": used_paint_res,
                    "shapeSec": shape_sec,
                    "paintSec": paint_sec,
                    "elapsedSec": total_sec,
                    "model": model_label,
                    "gpu": gpu_name,
                }

            final_glb, w_cm, d_cm, h_cm, tex_wh, v_cnt, f_cnt = _build_pbr_glb_from_obj(
                out_obj_path, width_cm=width_cm, depth_cm=depth_cm, height_cm=height_cm, tex_max_side=1024, jpg_q=88
            )
            if len(final_glb) > MAX_FALLBACK_BASE64_BYTES:
                final_glb, w_cm, d_cm, h_cm, tex_wh, v_cnt, f_cnt = _build_pbr_glb_from_obj(
                    out_obj_path, width_cm=width_cm, depth_cm=depth_cm, height_cm=height_cm, tex_max_side=768, jpg_q=82
                )

            total_sec = round(time.time() - t_start, 2)
            gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "cpu"
            return {
                "ok": True,
                "glbBase64": base64.b64encode(final_glb).decode("ascii"),
                "widthCm": w_cm,
                "depthCm": d_cm,
                "heightCm": h_cm,
                "dimensionsCm": f"{w_cm} × {d_cm} × {h_cm} cm",
                "sizeKB": round(len(final_glb) / 1024.0, 1),
                "texSize": f"{tex_wh[0]}x{tex_wh[1]}",
                "vertsCount": v_cnt,
                "facesCount": f_cnt,
                "shapeSec": shape_sec,
                "paintSec": paint_sec,
                "elapsedSec": total_sec,
                "model": "Hunyuan3D-2.1 Studio PBR",
                "gpu": gpu_name,
            }
    except Exception as exc:
        traceback.print_exc()
        return {"ok": False, "error": f"Hunyuan3D-2.1 PBR üretim hatası ({type(exc).__name__}): {exc}"}


if __name__ == "__main__":
    _ensure_rembg()
    _get_shape_pipeline()
    if _vram_gb() >= 36.0:
        _get_paint_pipeline()
    runpod.serverless.start({"handler": handler})
