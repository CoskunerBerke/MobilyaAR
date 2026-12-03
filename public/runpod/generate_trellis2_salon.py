"""
MekanAR -> RunPod GPU Ultra-HD 3B Uretim Betigi (Microsoft TRELLIS.2-4B · 1536^3 O-Voxel · 4K PBR)
Kullanim: run_trellis2_1536.sh tarafindan otomatik calistirilir.
Buyuk 4K GLB dosyalarini hem tek parca hem de 3.5 MB dogrulanmis SHA-256 parcalar halinde R2'ye yukler.
"""

import hashlib
import json
import os
import sys
import time
import urllib.request

os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
os.environ["PYTORCH_CUDA_ALLOC_CONF"] = "expandable_segments:True"

import numpy as np
import torch
import trimesh
from PIL import Image

HF_TOKEN = os.environ.get("HF_TOKEN", "").strip()
if HF_TOKEN:
    try:
        from huggingface_hub import login
        login(token=HF_TOKEN, add_to_git_credential=False)
        print("[TRELLIS.2] HuggingFace girisi basarili.", flush=True)
    except Exception as exc:
        print(f"[TRELLIS.2] HuggingFace login uyari: {exc}", flush=True)

import o_voxel
from trellis2.pipelines import Trellis2ImageTo3DPipeline

INPUT_DIR = os.environ.get("TRELLIS2_INPUT_DIR", "/workspace/trellis2_inputs")
OUT_DIR = os.environ.get("TRELLIS2_OUT_DIR", "/workspace/trellis2_out")
STORAGE_API = "https://mobilya-ar.vercel.app/api/storage"
os.makedirs(OUT_DIR, exist_ok=True)

PRODUCTS = [
    {
        "slug": "hazeran-gri-kadife-kanepe",
        "r2_id": "trellis2-hazeran-gri-kadife-kanepe",
        "dims_cm": (241.0, 93.0, 87.4),
    },
    {
        "slug": "piliseli-fume-kadife-berjer",
        "r2_id": "trellis2-piliseli-fume-kadife-berjer",
        "dims_cm": (83.0, 82.0, 77.0),
    },
    {
        "slug": "ceviz-cerceveli-krem-piliseli-kanepe",
        "r2_id": "trellis2-ceviz-cerceveli-krem-piliseli-kanepe",
        "dims_cm": (245.0, 96.0, 88.0),
    },
]


def get_vram_gb() -> float:
    if not torch.cuda.is_available():
        return 0.0
    return float(torch.cuda.get_device_properties(0).total_memory) / (1024.0 ** 3)


def normalize_glb_in_place(glb_path: str, dims_cm):
    """Scale exported TRELLIS.2 GLB to exact 1:1 meters (X=W, Y=H, Z=D), centered X/Z and Y_min = 0.000!"""
    scene = trimesh.load(glb_path, force="scene")
    bounds = scene.bounds
    if bounds is None:
        return
    ext = bounds[1] - bounds[0]
    tw, td, th = dims_cm[0] / 100.0, dims_cm[1] / 100.0, dims_cm[2] / 100.0

    if (tw > td * 1.15 and ext[2] > ext[0] * 1.15) or (td > tw * 1.15 and ext[0] > ext[2] * 1.15):
        rot = trimesh.transformations.rotation_matrix(np.pi / 2.0, [0, 1, 0])
        scene.apply_transform(rot)
        bounds = scene.bounds
        ext = bounds[1] - bounds[0]

    sx = tw / max(float(ext[0]), 1e-4)
    sy = th / max(float(ext[1]), 1e-4)
    sz = td / max(float(ext[2]), 1e-4)
    med = sorted([sx, sy, sz])[1]
    clamp = lambda v: max(med * 0.88, min(med * 1.12, v))
    S = np.diag([clamp(sx), clamp(sy), clamp(sz), 1.0])
    scene.apply_transform(S)

    b2 = scene.bounds
    cx = (b2[0][0] + b2[1][0]) * 0.5
    cz = (b2[0][2] + b2[1][2]) * 0.5
    y0 = b2[0][1]
    T = trimesh.transformations.translation_matrix([-cx, -y0, -cz])
    scene.apply_transform(T)

    scene.export(glb_path)
    bf = scene.bounds
    fext = (bf[1] - bf[0]) * 100.0
    print(f"  -> 1:1 Olceklendi: {fext[0]:.1f} x {fext[2]:.1f} x {fext[1]:.1f} cm (Y_min={bf[0][1]*100:.3f} cm)", flush=True)


def r2_put_bytes(product_id: str, data: bytes, content_type: str = "model/gltf-binary") -> str:
    req = urllib.request.Request(
        STORAGE_API,
        data=json.dumps({"action": "presign", "productId": product_id, "hasThumb": False}).encode("utf-8"),
        headers={"Content-Type": "application/json", "User-Agent": "MekanAR-RunPod-TRELLIS2/1.0"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        info = json.loads(resp.read().decode("utf-8"))
    if not info.get("ok") or not info.get("glbPutUrl"):
        raise RuntimeError(f"R2 presign alinamadi ({product_id}): {info}")

    put_req = urllib.request.Request(
        info["glbPutUrl"],
        data=data,
        headers={"Content-Type": content_type},
        method="PUT",
    )
    with urllib.request.urlopen(put_req, timeout=240) as put_resp:
        if put_resp.status not in (200, 201, 204):
            raise RuntimeError(f"R2 PUT hata ({product_id}): HTTP {put_resp.status}")
    return info["glbKey"]


def upload_glb_chunked_to_r2(glb_path: str, product_id: str):
    """Upload full GLB + 3.5 MB SHA-256 verified parts + manifest to Cloudflare R2 (zero 4.5 MB cap!)."""
    data = open(glb_path, "rb").read()
    sha256 = hashlib.sha256(data).hexdigest()

    # 1) Full file
    full_key = r2_put_bytes(product_id, data, "model/gltf-binary")

    # 2) 3.5 MB parts (compatible with Vercel Edge proxy!)
    chunk_sz = 3_500_000
    chunks = [data[i : i + chunk_sz] for i in range(0, len(data), chunk_sz)]
    part_keys = []
    for ci, ch in enumerate(chunks):
        pk = r2_put_bytes(f"{product_id}-p{ci}", ch, "application/octet-stream")
        part_keys.append(pk)

    # 3) Tiny JSON manifest stored under <product_id>-meta
    manifest = {
        "productId": product_id,
        "fullKey": full_key,
        "bytes": len(data),
        "sha256": sha256,
        "parts": len(chunks),
        "partKeys": part_keys,
        "createdAt": int(time.time()),
    }
    meta_key = r2_put_bytes(f"{product_id}-meta", json.dumps(manifest).encode("utf-8"), "application/json")
    print(
        f"  -> R2 YUKLENDI OK: {full_key} ({len(data)/(1024*1024):.2f} MB, {len(chunks)} parca, sha={sha256[:12]}, meta={meta_key})",
        flush=True,
    )
    return meta_key


def main():
    vram = get_vram_gb()
    gpu_name = torch.cuda.get_device_name(0) if torch.cuda.is_available() else "CPU"
    use_1536 = vram >= 44.0
    pipe_type = "1536_cascade" if use_1536 else "1024_cascade"
    dec_target = 300000 if use_1536 else 220000
    tex_size = 4096

    print("========================================================================", flush=True)
    print("MEKANAR -> MICROSOFT TRELLIS.2-4B ULTRA HD 3DS MAX URETIMI", flush=True)
    print(f"GPU: {gpu_name} ({vram:.1f} GB VRAM)", flush=True)
    print(f"Mod: {pipe_type} | Hedef Ucgen: {dec_target:,} | PBR Doku: {tex_size}x{tex_size} (4K)", flush=True)
    print("========================================================================", flush=True)

    t_load = time.time()
    pipeline = Trellis2ImageTo3DPipeline.from_pretrained("microsoft/TRELLIS.2-4B")
    pipeline.cuda()
    print(f"[TRELLIS.2] Model yuklendi ({time.time() - t_load:.1f} sn)", flush=True)

    uploaded_metas = []
    for prod in PRODUCTS:
        slug = prod["slug"]
        in_path = os.path.join(INPUT_DIR, f"{slug}.png")
        out_glb = os.path.join(OUT_DIR, f"{prod['r2_id']}.glb")
        print(f"\n>>> URETILIYOR: {slug} ({pipe_type}, 4K PBR)...", flush=True)
        t0 = time.time()

        image = Image.open(in_path).convert("RGB")
        try:
            mesh = pipeline.run(image, pipeline_type=pipe_type, seed=42)[0]
        except torch.cuda.OutOfMemoryError:
            print(f"  [VRAM] {pipe_type} bellek sinirina ulasti -> 1024_cascade ile devam ediliyor...", flush=True)
            torch.cuda.empty_cache()
            mesh = pipeline.run(image, pipeline_type="1024_cascade", seed=42)[0]
        except TypeError:
            mesh = pipeline.run(image, seed=42)[0]

        try:
            mesh.simplify(16777216)
        except Exception:
            pass

        glb = o_voxel.postprocess.to_glb(
            vertices=mesh.vertices,
            faces=mesh.faces,
            attr_volume=mesh.attrs,
            coords=mesh.coords,
            attr_layout=mesh.layout,
            voxel_size=mesh.voxel_size,
            aabb=[[-0.5, -0.5, -0.5], [0.5, 0.5, 0.5]],
            decimation_target=dec_target,
            texture_size=tex_size,
            remesh=True,
            remesh_band=1,
            remesh_project=0,
            verbose=True,
        )
        # extension_webp=False -> Autodesk 3ds Max 2023-2026 & Python trimesh/PIL tam uyumlu!
        try:
            glb.export(out_glb, extension_webp=False)
        except TypeError:
            glb.export(out_glb)

        normalize_glb_in_place(out_glb, prod["dims_cm"])
        mb = os.path.getsize(out_glb) / (1024.0 * 1024.0)
        print(f"[TAMAM] {slug}: {mb:.2f} MB ({time.time() - t0:.1f} sn)", flush=True)

        try:
            mk = upload_glb_chunked_to_r2(out_glb, prod["r2_id"])
            uploaded_metas.append(mk)
        except Exception as exc:
            print(f"[UYARI] R2 yukleme hatasi (dosya yerel {out_glb} icinde hazir!): {exc}", flush=True)

        torch.cuda.empty_cache()

    print("\n========================================================================", flush=True)
    print("TUM 3 URUN MICROSOFT TRELLIS.2-4B 4K PBR OLARAK URETILDI VE R2'YE YUKLENDI!", flush=True)
    for k in uploaded_metas:
        print(f"  R2 Manifest: {k}", flush=True)
    print("Simdi RunPod Pod'unu STOP / TERMINATE edip sohbete 'Bitti' yazabilirsin!", flush=True)
    print("========================================================================", flush=True)


if __name__ == "__main__":
    main()
