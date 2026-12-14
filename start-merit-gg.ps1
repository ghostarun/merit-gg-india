# MERIT.GG INDIA — 1-Click Windows PowerShell 5.1 Launcher
# Serves full-stack Node + node:sqlite WAL + React/Vite app on http://127.0.0.1:4248

$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ServerDir = Join-Path $ProjectRoot 'server'
$ClientDir = Join-Path $ProjectRoot 'client'
$ClientDist = Join-Path $ClientDir 'dist\index.html'
$ServerDist = Join-Path $ServerDir 'dist\src\index.js'
$Url = 'http://127.0.0.1:4248'

Write-Host '============================================================' -ForegroundColor DarkYellow
Write-Host '  MERIT.GG INDIA — Zero-Politics Indian Esports Platform' -ForegroundColor Yellow
Write-Host '  Glicko-2 Ladder | Blind Tryouts | PUGs | Veto | Whiteboard' -ForegroundColor Cyan
Write-Host '============================================================' -ForegroundColor DarkYellow

if (-not (Test-Path (Join-Path $ServerDir 'node_modules'))) {
    Write-Host '[1/4] Installing server dependencies...' -ForegroundColor Cyan
    npm --prefix $ServerDir install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Server npm install failed.' }
}

if (-not (Test-Path (Join-Path $ClientDir 'node_modules'))) {
    Write-Host '[2/4] Installing client dependencies...' -ForegroundColor Cyan
    npm --prefix $ClientDir install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'Client npm install failed.' }
}

if (-not (Test-Path $ClientDist)) {
    Write-Host '[3/4] Building React/Vite client bundle...' -ForegroundColor Cyan
    npm --prefix $ClientDir run build
    if ($LASTEXITCODE -ne 0) { throw 'Client build failed.' }
}

if (-not (Test-Path $ServerDist)) {
    Write-Host '[4/4] Compiling TypeScript server...' -ForegroundColor Cyan
    npm --prefix $ServerDir run build
    if ($LASTEXITCODE -ne 0) { throw 'Server build failed.' }
}

$env:PORT = '4248'
$env:HOST = '127.0.0.1'

Write-Host ''
Write-Host "Starting MERIT.GG INDIA on $Url ..." -ForegroundColor Green
Write-Host 'Press Ctrl+C to stop the server.' -ForegroundColor Gray

Start-Job -ScriptBlock {
    param($TargetUrl)
    Start-Sleep -Seconds 2
    Start-Process $TargetUrl
} -ArgumentList $Url | Out-Null

node $ServerDist
