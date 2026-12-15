# Desinstala o Descritor de Imagens instalado sem Docker (Windows / PowerShell).
# Remove o que o iniciar.ps1 criou: ambiente Python, dependencias do Node, build do React,
# banco de dados (imagens, audios) e modelos baixados. O codigo-fonte fica; para tirar tudo,
# apague a pasta do projeto depois. Python e Node nao sao alterados.
# Uso: .\desinstalar.ps1        (pede confirmacao)
#      .\desinstalar.ps1 -Sim   (sem confirmacao)
param([switch]$Sim)
$ErrorActionPreference = 'Stop'
$raiz = $PSScriptRoot

# Os servicos precisam estar parados, senao o Windows nao deixa apagar os arquivos em uso.
$emUso = Get-NetTCPConnection -LocalPort 3000, 5000 -State Listen -ErrorAction SilentlyContinue
if ($emUso) {
    Write-Host "Feche o Descritor de Imagens antes (portas 3000/5000 em uso: terminal do Node e janela do servico de voz)." -ForegroundColor Yellow
    exit 1
}

$itens = 'tts-service\.venv', 'frontend\node_modules', 'frontend\dist', 'backend\node_modules', 'data', 'modelos' |
    ForEach-Object { Join-Path $raiz $_ } | Where-Object { Test-Path $_ }

# Versoes anteriores guardavam o modelo de voz no perfil do usuario.
$vozAntiga = Join-Path $env:USERPROFILE '.cache\huggingface\hub\models--facebook--mms-tts-por'
if (Test-Path $vozAntiga) { $itens += $vozAntiga }

if (-not $itens) { Write-Host 'Nada para remover.'; exit 0 }

Write-Host 'Serao removidos:'
$itens | ForEach-Object { Write-Host "  $_" }
if (Test-Path (Join-Path $raiz 'data')) {
    Write-Host 'ATENCAO: a pasta data contem o banco com as suas imagens, descricoes e audios.' -ForegroundColor Yellow
}
if (-not $Sim -and (Read-Host 'Confirma? (s/N)') -notmatch '^[sS]') { Write-Host 'Cancelado.'; exit 0 }

$itens | ForEach-Object { Remove-Item -Recurse -Force $_; Write-Host "removido: $_" }

Write-Host ''
Write-Host 'Pronto. Restam, fora do projeto:'
Write-Host '  - Modelo de legenda (~270 MB) no cache do navegador: apague os dados do site localhost:3000'
Write-Host '    (Chrome/Edge: Configuracoes > Privacidade > Dados de sites; Firefox: Configuracoes > Privacidade > Cookies e dados de sites).'
Write-Host '  - Caches de download, opcionais: python -m pip cache purge  e  npm cache clean --force'
