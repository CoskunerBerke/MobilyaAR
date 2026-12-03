# Stüdyo 4K PBR & Yüksek Poligon (150k) Kalite Katmanı + Garantili Open3D / libusb-1.0-0:
#   1) libusb-1.0-0, libxi6, libxkbcommon-x11-0 (Open3D ImportError kalıcı çözümü!)
#   2) textureGenPipeline.py:
#        - save_mesh(..., downsample=False) -> gerçek 2K / 4K PBR koruma!
#        - Tencent multi-view resize bug fix: range(len(enhance_images)) -> range(len(enhance_images["albedo"]))!
#   3) simplify_mesh_utils.py:
#        - Varsayılan 40.000 üçgen kırpma sınırını ortam değişkeni MEKANAR_TARGET_FACES ile 150.000+ yapabilme!
#   4) Güncel handler.py (ultra4k: 512^3 octree, 150k üçgen, çok-açılı 4K PBR, R2 doğrudan yükleme)
FROM ghcr.io/coskunerberke/mobilya-ar-worker@sha256:283b887d1e3beaaa66cb706c3fd84dd9eb39defa9a07e1d2f5ac0f8779749c44
LABEL org.opencontainers.image.source="https://github.com/CoskunerBerke/MobilyaAR"

RUN apt-get update && apt-get install -y --no-install-recommends \
    libusb-1.0-0 \
    libxi6 \
    libxkbcommon-x11-0 \
    && rm -rf /var/lib/apt/lists/* \
    && ldconfig

RUN python - <<'PY'
import sys

# 1) Patch textureGenPipeline.py:
#    - preserve full 4K texture (downsample=False)
#    - fix Tencent's multi-view resize loop bug (len(enhance_images) -> len(enhance_images["albedo"]))
#    - preserve full config.resolution when preparing image_style (instead of hardcoding 512x512)
#    - fix UnboundLocalError if a list is ever passed as image_path
tp = "/opt/Hunyuan3D-2.1/hy3dpaint/textureGenPipeline.py"
txt = open(tp, "r", encoding="utf-8").read()
txt = txt.replace(
    "self.render.save_mesh(output_mesh_path, downsample=True)",
    "self.render.save_mesh(output_mesh_path, downsample=False)",
)
txt = txt.replace(
    "for i in range(len(enhance_images)):",
    'for i in range(len(enhance_images["albedo"])):',
)
txt = txt.replace(
    "image = image.resize((512, 512))",
    "image = image.resize((max(512, int(self.config.resolution)), max(512, int(self.config.resolution))), Image.Resampling.LANCZOS)",
)
txt = txt.replace(
    "        elif isinstance(image_path, Image.Image):\n            image_prompt = image_path\n        if not isinstance(image_prompt, List):",
    "        elif isinstance(image_path, Image.Image):\n            image_prompt = image_path\n        else:\n            image_prompt = image_path\n        if not isinstance(image_prompt, List):",
)
open(tp, "w", encoding="utf-8").write(txt)
check_tp = open(tp, "r", encoding="utf-8").read()
assert "downsample=False" in check_tp, "downsample patch failed"
assert 'for i in range(len(enhance_images["albedo"])):' in check_tp, "multiview resize bug patch failed"
assert "Image.Resampling.LANCZOS" in check_tp, "style resolution patch failed"

# 2) Patch simplify_mesh_utils.py: allow dynamic target_count via MEKANAR_TARGET_FACES (default 40k for fast AR, 150k for ultra4k!)
sp = "/opt/Hunyuan3D-2.1/hy3dpaint/utils/simplify_mesh_utils.py"
stxt = open(sp, "r", encoding="utf-8").read()
if "MEKANAR_TARGET_FACES" not in stxt:
    stxt = "import os\n" + stxt
    stxt = stxt.replace(
        "def mesh_simplify_trimesh(inputpath, outputpath, target_count=40000):",
        "def mesh_simplify_trimesh(inputpath, outputpath, target_count=None):\n    if target_count is None:\n        target_count = int(os.environ.get('MEKANAR_TARGET_FACES', '40000'))",
    )
    open(sp, "w", encoding="utf-8").write(stxt)
assert "MEKANAR_TARGET_FACES" in open(sp, "r", encoding="utf-8").read(), "simplify patch failed"

# 3) Derleme anında Open3D (libusb-1.0.so.0) ve tüm PBR pipeline importlarını kesin doğrula!
sys.path.insert(0, "/opt/Hunyuan3D-2.1")
sys.path.insert(0, "/opt/Hunyuan3D-2.1/hy3dshape")
sys.path.insert(0, "/opt/Hunyuan3D-2.1/hy3dpaint")
from torchvision_fix import apply_fix
apply_fix()
import open3d
import pymeshlab
import xatlas
import cupy
import trimesh
from textureGenPipeline import Hunyuan3DPaintPipeline, Hunyuan3DPaintConfig
print("ULTRA_4K_PBR_AND_LIBUSB_OPEN3D_VERIFY_OK", flush=True)
PY

WORKDIR /app
COPY handler.py /app/handler.py

CMD ["python", "-u", "/app/handler.py"]
