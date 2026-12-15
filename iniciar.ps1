# Instala (na 1a vez) e inicia o Descritor de Imagens sem Docker (Windows / PowerShell).
# Requisitos: Node.js 22.13+ e Python 3.10+.
$ErrorActionPreference = 'Stop'
$raiz = $PSScriptRoot

# 1) Servico de voz (Python/Flask) em ambiente virtual
Set-Location "$raiz\tts-service"
if (-not (Test-Path .venv)) {
    python -m venv .venv
    .\.venv\Scripts\python -m pip install -r requirements.txt
}
Start-Process -FilePath ".\.venv\Scripts\python.exe" -ArgumentList "app.py" -WorkingDirectory "$raiz\tts-service"

# 2) Frontend React (build)
Set-Location "$raiz\frontend"
if (-not (Test-Path node_modules)) { npm install }
if (-not (Test-Path dist)) { npm run build }

# 3) Backend Node.js (serve o React e a API)
Set-Location "$raiz\backend"
if (-not (Test-Path node_modules)) { npm install }
Write-Host "Abra http://localhost:3000 (na 1a execucao os modelos sao baixados; aguarde)."
node server.js
