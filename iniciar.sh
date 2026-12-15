#!/usr/bin/env bash
# Instala (na 1a vez) e inicia o Descritor de Imagens sem Docker (Linux / macOS).
# Requisitos: Node.js 22.13+ e Python 3.10+.
set -e
RAIZ="$(cd "$(dirname "$0")" && pwd)"

# 1) Servico de voz (Python/Flask) em ambiente virtual
cd "$RAIZ/tts-service"
if [ ! -d .venv ]; then
  python3 -m venv .venv
  .venv/bin/pip install -r requirements.txt
fi
.venv/bin/python app.py &
TTS_PID=$!
trap 'kill $TTS_PID' EXIT

# 2) Frontend React (build)
cd "$RAIZ/frontend"
[ -d node_modules ] || npm install
[ -d dist ] || npm run build

# 3) Backend Node.js (serve o React e a API)
cd "$RAIZ/backend"
[ -d node_modules ] || npm install
echo "Abra http://localhost:3000 (na 1a execucao os modelos sao baixados; aguarde)."
# glibc (Linux): sem isto a traducao fica ~5x mais lenta (alocacoes grandes viram mmap/munmap)
export MALLOC_MMAP_THRESHOLD_=1073741824 MALLOC_TRIM_THRESHOLD_=1073741824
node server.js
