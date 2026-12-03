#!/usr/bin/env bash
set -euo pipefail

echo "========================================================================"
echo "MEKANAR -> RUNPOD MICROSOFT TRELLIS.2-4B (1536^3 + 4K PBR) TEK-KOMUT KURULUM"
echo "========================================================================"

if [ -z "${HF_TOKEN:-}" ]; then
  echo ""
  echo "HATA: HF_TOKEN ortam degiskeni tanimli degil!"
  echo "Microsoft TRELLIS.2-4B icindeki Meta DINOv3 ve RMBG-2.0 agirliklari icin"
  echo "ucretsiz HuggingFace token gereklidir."
  echo ""
  echo "Su sekilde calistirin:"
  echo '  export HF_TOKEN="hf_SENIN_TOKENIN"'
  echo '  curl -sSL https://raw.githubusercontent.com/CoskunerBerke/MobilyaAR/main/public/runpod/run_trellis2_1536.sh | bash'
  echo ""
  exit 1
fi

export HF_HOME="/workspace/hf_cache"
mkdir -p "$HF_HOME" /workspace/trellis2_inputs /workspace/trellis2_out

RAW_BASE="https://raw.githubusercontent.com/CoskunerBerke/MobilyaAR/main/public/runpod"

echo "[1/4] 3 urunun stüdyo girdi görselleri ve üretim betiği indiriliyor..."
curl -fSL "$RAW_BASE/trellis2_inputs/hazeran-gri-kadife-kanepe.png" -o /workspace/trellis2_inputs/hazeran-gri-kadife-kanepe.png
curl -fSL "$RAW_BASE/trellis2_inputs/piliseli-fume-kadife-berjer.png" -o /workspace/trellis2_inputs/piliseli-fume-kadife-berjer.png
curl -fSL "$RAW_BASE/trellis2_inputs/ceviz-cerceveli-krem-piliseli-kanepe.png" -o /workspace/trellis2_inputs/ceviz-cerceveli-krem-piliseli-kanepe.png
curl -fSL "$RAW_BASE/generate_trellis2_salon.py" -o /workspace/generate_trellis2_salon.py

echo "[2/4] Sistem paketleri ve Microsoft TRELLIS.2 reposu hazırlanıyor..."
apt-get update -qq && apt-get install -y -qq git libjpeg-dev libpng-dev libgl1 libglib2.0-0 ninja-build >/dev/null

if [ ! -d /workspace/TRELLIS.2 ]; then
  git clone --recursive https://github.com/microsoft/TRELLIS.2.git /workspace/TRELLIS.2
fi

cd /workspace/TRELLIS.2

echo "[3/4] TRELLIS.2-4B + O-Voxel + CuMesh + FlexGEMM + FlashAttn derleniyor (~5-7 dk)..."
if [ ! -f /workspace/.trellis2_installed ]; then
  chmod +x setup.sh
  ./setup.sh --basic --flash-attn --nvdiffrast --nvdiffrec --cumesh --o-voxel --flexgemm
  pip install -q trimesh huggingface_hub
  touch /workspace/.trellis2_installed
else
  echo "  -> TRELLIS.2 kurulumu zaten hazır, doğrudan üretime geçiliyor!"
fi

echo "[4/4] 3 Lüks Salon Mobilyası TRELLIS.2-4B (1536^3 · 4K PBR) ile üretiliyor..."
PYTHONPATH="/workspace/TRELLIS.2:${PYTHONPATH:-}" python3 /workspace/generate_trellis2_salon.py
