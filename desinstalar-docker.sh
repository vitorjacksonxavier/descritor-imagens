#!/usr/bin/env bash
# Desinstala o Descritor de Imagens instalado com Docker (Linux / macOS).
# Remove os containers, as imagens criadas pelo build e os volumes (modelos e banco de dados).
# O codigo-fonte fica; para tirar tudo, apague a pasta do projeto depois. O Docker nao e alterado.
# Uso: ./desinstalar-docker.sh        (pede confirmacao)
#      ./desinstalar-docker.sh --sim  (sem confirmacao)
set -e
COMPOSE="$(cd "$(dirname "$0")" && pwd)/docker-compose.yml"

command -v docker >/dev/null || { echo "Docker nao encontrado."; exit 1; }
docker info >/dev/null 2>&1 || { echo "O Docker nao esta em execucao. Inicie-o e tente de novo."; exit 1; }

echo "Serao removidos os containers app e tts, as imagens criadas pelo build e os volumes modelos e dados."
echo "ATENCAO: o volume dados contem o banco com as suas imagens, descricoes e audios."
if [ "$1" != "--sim" ]; then
  read -r -p "Confirma? (s/N) " R
  case "$R" in s|S) ;; *) echo "Cancelado."; exit 0 ;; esac
fi

docker compose -f "$COMPOSE" down --volumes --rmi local --remove-orphans

echo
echo "Pronto. Restam, fora do projeto:"
echo "  - Modelo de legenda (~270 MB) no cache do navegador: apague os dados do site localhost:3000"
echo "    (Chrome/Edge: Configuracoes > Privacidade > Dados de sites; Firefox: Configuracoes > Privacidade > Cookies e dados de sites)."
echo "  - Cache de build do Docker e imagens base (node, python), opcionais: docker builder prune  e  docker image prune"
echo "    (esses comandos afetam tambem outros projetos do Docker)."
