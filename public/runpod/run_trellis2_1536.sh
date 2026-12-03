#!/usr/bin/env bash
set -euo pipefail

echo "========================================================================"
echo "MEKANAR -> RUNPOD MICROSOFT TRELLIS.2-4B (1536^3 + 4K PBR) TEK-KOMUT KURULUM"
echo "========================================================================"

if [ -z "${HF_TOKEN:-}" ]; then
  echo ""
  echo "HATA: HF_TOKEN ortam degiskeni tanimli degil!"
  echo "Su sekilde calistirin:"
  echo '  export HF_TOKEN="hf_SENIN_TOKENIN"'
  echo '  curl -sSL https://raw.githubusercontent.com/CoskunerBerke/MobilyaAR/main/public/runpod/run_trellis2_1536.sh | bash'
  echo ""
  exit 1
fi

# RunPod root konteynerinde sudo yoksa hafif yonlendirici olustur (setup.sh uyumu)
if ! command -v sudo >/dev/null 2>&1; then
  printf '#!/bin/sh\nexec "$@"\n' > /usr/local/bin/sudo
  chmod +x /usr/local/bin/sudo
fi

export HF_HOME="/workspace/hf_cache"
# 50GB RAM uzerinde paralel nvcc derlemesinin bellegi tasirmamasi icin MAX_JOBS<=12 sinirla
NCPU="$(nproc)"
export MAX_JOBS="$(( NCPU > 12 ? 12 : NCPU ))"
if [ -d /usr/local/cuda ]; then
  export CUDA_HOME="/usr/local/cuda"
fi
# Sadece mevcut GPU mimarisi icin derle (A40=8.6 -> 3x daha hizli derleme!)
export TORCH_CUDA_ARCH_LIST="$(python3 -c 'import torch; c=torch.cuda.get_device_capability(); print(f"{c[0]}.{c[1]}")' 2>/dev/null || echo '8.6')"
echo "[GPU] TORCH_CUDA_ARCH_LIST=$TORCH_CUDA_ARCH_LIST | MAX_JOBS=$MAX_JOBS"
mkdir -p "$HF_HOME" /workspace/trellis2_inputs /workspace/trellis2_out

echo "[0/4] HuggingFace erisim onayi kontrol ediliyor (Meta DINOv3 + RMBG-2.0)..."
pip install -q huggingface_hub
python3 - <<'PY'
import os, sys
from huggingface_hub import HfApi
api = HfApi(token=os.environ["HF_TOKEN"])
checks = [
    ("facebook/dinov3-vitl16-pretrain-lvd1689m", "config.json"),
    ("briaai/RMBG-2.0", "config.json"),
    ("microsoft/TRELLIS.2-4B", "pipeline.json"),
]
for repo, fname in checks:
    try:
        api.hf_hub_download(repo_id=repo, filename=fname, local_dir="/tmp/hf_check")
        print(f"  [OK] Erisim acik: {repo}", flush=True)
    except Exception as e:
        print(f"\n[BEKLEMEDE] {repo} erisimi henuz acilmamis: {e}", flush=True)
        sys.exit(2)
PY

RAW_BASE="https://raw.githubusercontent.com/CoskunerBerke/MobilyaAR/main/public/runpod"

echo "[1/4] 3 urunun studyo girdi gorselleri ve uretim betigi indiriliyor..."
curl -fSL "$RAW_BASE/trellis2_inputs/hazeran-gri-kadife-kanepe.png" -o /workspace/trellis2_inputs/hazeran-gri-kadife-kanepe.png
curl -fSL "$RAW_BASE/trellis2_inputs/piliseli-fume-kadife-berjer.png" -o /workspace/trellis2_inputs/piliseli-fume-kadife-berjer.png
curl -fSL "$RAW_BASE/trellis2_inputs/ceviz-cerceveli-krem-piliseli-kanepe.png" -o /workspace/trellis2_inputs/ceviz-cerceveli-krem-piliseli-kanepe.png
curl -fSL "$RAW_BASE/generate_trellis2_salon.py" -o /workspace/generate_trellis2_salon.py

echo "[2/4] Sistem kutuphaneleri ve Microsoft TRELLIS.2 reposu hazirlaniyor..."
apt-get update -qq && apt-get install -y -qq git libjpeg-dev zlib1g-dev libpng-dev libgl1 libglib2.0-0 ninja-build >/dev/null

if [ ! -d /workspace/TRELLIS.2 ]; then
  git clone --recursive https://github.com/microsoft/TRELLIS.2.git /workspace/TRELLIS.2
fi

cd /workspace/TRELLIS.2

echo "[3/4] TRELLIS.2-4B + O-Voxel + CuMesh + FlexGEMM + FlashAttn kuruluyor (~4-6 dk)..."
if [ ! -f /workspace/.trellis2_installed ]; then
  pip install -q wheel packaging ninja setuptools
  chmod +x setup.sh
  # Temel bagimliliklar
  pip install -q imageio imageio-ffmpeg tqdm easydict opencv-python-headless trimesh "transformers==4.57.6" tensorboard pandas lpips zstandard kornia timm
  pip install -q git+https://github.com/EasternJournalist/utils3d.git@9a4eb15e4021b67b12c460c7057d642626897ec8
  ./setup.sh --nvdiffrast --nvdiffrec --cumesh --o-voxel --flexgemm
  touch /workspace/.trellis2_installed
else
  echo "  -> TRELLIS.2 kurulumu zaten hazir, dogrudan uretime geciliyor!"
fi

# transformers 5.x DINOv3ViTModel .layer -> .layers kirilmasini onle (4.57.6 garantisi, ~3 sn)
python3 - <<'PY'
import transformers
if not transformers.__version__.startswith("4.57."):
    import subprocess, sys
    print(f"[FIX] transformers {transformers.__version__} -> 4.57.6 (DINOv3 uyumlulugu)...", flush=True)
    subprocess.check_call([sys.executable, "-m", "pip", "install", "-q", "transformers==4.57.6"])
PY

if ! python3 -c "import flash_attn" >/dev/null 2>&1; then
  echo "[ATTENTION] PyTorch 2.8 + cp312 hazir FlashAttention-2.8.3 wheel kuruluyor (~5 sn)..."
  FA_WHL="$(python3 - <<'PY'
import torch
abi = "TRUE" if torch._C._GLIBCXX_USE_CXX11_ABI else "FALSE"
print(f"https://github.com/Dao-AILab/flash-attention/releases/download/v2.8.3/flash_attn-2.8.3%2Bcu12torch2.8cxx11abi{abi}-cp312-cp312-linux_x86_64.whl")
PY
)"
  pip install -q --no-deps "$FA_WHL" || pip install -q xformers
fi

if python3 -c "import flash_attn" >/dev/null 2>&1; then
  export ATTN_BACKEND="flash_attn"
  export SPARSE_ATTN_BACKEND="flash_attn"
  echo "[ATTENTION] FlashAttention-2 aktif!"
else
  export ATTN_BACKEND="xformers"
  export SPARSE_ATTN_BACKEND="xformers"
  echo "[ATTENTION] xFormers aktif!"
fi

echo "[4/4] 3 Luks Salon Mobilyasi TRELLIS.2-4B (1536^3 / 1024^3 · 4K PBR) ile uretiliyor..."
PYTHONPATH="/workspace/TRELLIS.2:${PYTHONPATH:-}" python3 /workspace/generate_trellis2_salon.py
