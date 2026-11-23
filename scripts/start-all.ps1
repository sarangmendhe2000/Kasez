# Start Kandla GIS locally: TiTiler (8001) -> API (8000) -> frontend (5173).
# Each service opens in its own PowerShell window; close a window to stop it.
# Usage (from anywhere):  powershell -ExecutionPolicy Bypass -File scripts\start-all.ps1
# Credentials are read by the backend from backend\.env (git-ignored), never from this script.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$python = Join-Path $root ".venv\Scripts\python.exe"

if (-not (Test-Path $python)) { throw "Python virtual environment not found at $python" }
if (-not (Test-Path (Join-Path $root "backend\.env"))) {
    Write-Warning "backend\.env is missing - copy backend\.env.example and fill it in. The API will start but database endpoints will fail."
}
$npm = (Get-Command npm.cmd -ErrorAction SilentlyContinue).Source
if (-not $npm) { $npm = "C:\Program Files\nodejs\npm.cmd" }
if (-not (Test-Path $npm)) { throw "npm not found. Install Node.js LTS." }
# npm.cmd runs node.exe from PATH; make sure its folder is there for the child windows
# (a shell opened before Node.js was installed does not have it yet).
$env:Path = "$(Split-Path -Parent $npm);$env:Path"

function Test-Port($port) {
    [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Wait-Http($url, $seconds) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $deadline) {
        try { Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true } catch { Start-Sleep -Milliseconds 700 }
    }
    return $false
}

if (Test-Port 8001) { Write-Host "TiTiler already running on port 8001 - skipped" } else {
    Write-Host "Starting TiTiler on http://127.0.0.1:8001 ..."
    Start-Process powershell -WorkingDirectory $root -ArgumentList "-NoExit", "-Command",
        "`$host.UI.RawUI.WindowTitle='Kandla TiTiler :8001'; & '$python' backend\run_titiler.py"
}
if (-not (Wait-Http "http://127.0.0.1:8001/healthz" 60)) { Write-Warning "TiTiler did not answer /healthz within 60 s" }

if (Test-Port 8000) { Write-Host "API already running on port 8000 - skipped" } else {
    Write-Host "Starting API on http://127.0.0.1:8000 ..."
    Start-Process powershell -WorkingDirectory (Join-Path $root "backend") -ArgumentList "-NoExit", "-Command",
        "`$host.UI.RawUI.WindowTitle='Kandla API :8000'; & '$python' -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"
}
if (-not (Wait-Http "http://127.0.0.1:8000/" 60)) { Write-Warning "API did not answer within 60 s" }

if (Test-Port 5173) { Write-Host "Frontend already running on port 5173 - skipped" } else {
    Write-Host "Starting frontend on http://127.0.0.1:5173 ..."
    Start-Process powershell -WorkingDirectory (Join-Path $root "frontend") -ArgumentList "-NoExit", "-Command",
        "`$host.UI.RawUI.WindowTitle='Kandla Frontend :5173'; & '$npm' run dev -- --host 127.0.0.1 --port 5173 --strictPort"
}
if (Wait-Http "http://127.0.0.1:5173/" 60) {
    Write-Host "All services started. Open http://127.0.0.1:5173/"
} else { Write-Warning "Frontend did not answer within 60 s" }
