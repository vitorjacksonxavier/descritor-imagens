# Desinstala o Descritor de Imagens instalado com Docker (Windows / PowerShell).
# Remove os containers, as imagens criadas pelo build e os volumes (modelos e banco de dados).
# O codigo-fonte fica; para tirar tudo, apague a pasta do projeto depois. O Docker nao e alterado.
# Uso: .\desinstalar-docker.ps1        (pede confirmacao)
#      .\desinstalar-docker.ps1 -Sim   (sem confirmacao)
param([switch]$Sim)
$ErrorActionPreference = 'Stop'
$compose = Join-Path $PSScriptRoot 'docker-compose.yml'

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Write-Host 'Docker nao encontrado.'; exit 1 }
docker info *> $null
if ($LASTEXITCODE -ne 0) { Write-Host 'O Docker nao esta em execucao. Abra o Docker Desktop e tente de novo.' -ForegroundColor Yellow; exit 1 }

Write-Host 'Serao removidos os containers app e tts, as imagens criadas pelo build e os volumes modelos e dados.'
Write-Host 'ATENCAO: o volume dados contem o banco com as suas imagens, descricoes e audios.' -ForegroundColor Yellow
if (-not $Sim -and (Read-Host 'Confirma? (s/N)') -notmatch '^[sS]') { Write-Host 'Cancelado.'; exit 0 }

docker compose -f $compose down --volumes --rmi local --remove-orphans
if ($LASTEXITCODE -ne 0) { Write-Host 'Falha ao remover. Veja a mensagem acima.' -ForegroundColor Red; exit 1 }

Write-Host ''
Write-Host 'Pronto. Restam, fora do projeto:'
Write-Host '  - Modelo de legenda (~270 MB) no cache do navegador: apague os dados do site localhost:3000'
Write-Host '    (Chrome/Edge: Configuracoes > Privacidade > Dados de sites; Firefox: Configuracoes > Privacidade > Cookies e dados de sites).'
Write-Host '  - Cache de build do Docker e imagens base (node, python), opcionais: docker builder prune  e  docker image prune'
Write-Host '    (esses comandos afetam tambem outros projetos do Docker).'
