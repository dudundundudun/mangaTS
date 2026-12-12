$ErrorActionPreference = "Stop"

$backendDir = Join-Path $PSScriptRoot "backend"
$python = Join-Path $backendDir "venv\Scripts\python.exe"

$existing = Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue
if ($existing) {
  Write-Host "Manga Translator backend is already running on http://127.0.0.1:8000"
  Write-Host "You can keep this window closed."
  pause
  exit 0
}

if (-not (Test-Path $python)) {
  Write-Host "Backend virtual environment was not found. Create it first in backend\venv."
  pause
  exit 1
}

Set-Location $backendDir
Write-Host "Starting Manga Translator backend on http://127.0.0.1:8000"
Write-Host "Keep this window open while using the extension."
& $python -m uvicorn main:app --host 127.0.0.1 --port 8000
