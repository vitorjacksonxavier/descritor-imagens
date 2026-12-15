#!/usr/bin/env bash
# Desinstala o Descritor de Imagens instalado sem Docker (Linux / macOS).
# Remove o que o iniciar.sh criou: ambiente Python, dependencias do Node, build do React,
# banco de dados (imagens, audios) e modelos baixados. O codigo-fonte fica; para tirar tudo,
# apague a pasta do projeto depois. Python e Node nao sao alterados.
# Uso: ./desinstalar.sh        (pede confirmacao)
#      ./desinstalar.sh --sim  (sem confirmacao)
set -e
RAIZ="$(cd "$(dirname "$0")" && pwd)"

if curl -s -o /dev/null http://localhost:3000 2>/dev/null || curl -s -o /dev/null http://localhost:5000/health 2>/dev/null; then
  echo "Feche o Descritor de Imagens antes (Ctrl+C no terminal do iniciar.sh)."
  exit 1
fi

ITENS=()
for p in tts-service/.venv frontend/node_modules frontend/dist backend/node_modules data modelos; do
  [ -e "$RAIZ/$p" ] && ITENS+=("$RAIZ/$p")
done
# Versoes anteriores guardavam o modelo de voz no perfil do usuario.
VOZ_ANTIGA="${HF_HOME:-$HOME/.cache/huggingface}/hub/models--facebook--mms-tts-por"
[ -e "$VOZ_ANTIGA" ] && ITENS+=("$VOZ_ANTIGA")

if [ ${#ITENS[@]} -eq 0 ]; then echo "Nada para remover."; exit 0; fi

echo "Serao removidos:"
printf '  %s\n' "${ITENS[@]}"
[ -d "$RAIZ/data" ] && echo "ATENCAO: a pasta data contem o banco com as suas imagens, descricoes e audios."
if [ "$1" != "--sim" ]; then
  read -r -p "Confirma? (s/N) " R
  case "$R" in s|S) ;; *) echo "Cancelado."; exit 0 ;; esac
fi

for p in "${ITENS[@]}"; do rm -rf "$p"; echo "removido: $p"; done

echo
echo "Pronto. Restam, fora do projeto:"
echo "  - Modelo de legenda (~270 MB) no cache do navegador: apague os dados do site localhost:3000"
echo "    (Chrome/Edge: Configuracoes > Privacidade > Dados de sites; Firefox: Configuracoes > Privacidade > Cookies e dados de sites)."
echo "  - Caches de download, opcionais: python3 -m pip cache purge  e  npm cache clean --force"
