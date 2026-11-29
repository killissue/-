# Export the director-desk source to a clean dev folder on the Desktop.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\export-source.ps1 [-Name director-desk] [-WithData] [-SkipInstall]
#   -WithData     also copy data\ (business database, collection media). Default: no data; the copy starts
#                 with a fresh database that imports handover\02-*.json on first start.
#   -SkipInstall  do not install the core dependencies in the copy.
param([string]$Name = 'director-desk', [switch]$WithData, [switch]$SkipInstall)
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot
$desktop = [Environment]::GetFolderPath('Desktop')
$dst = Join-Path $desktop $Name

if ((Test-Path $dst) -and (Get-ChildItem $dst -Force | Select-Object -First 1)) {
  Write-Host "Target already exists and is not empty: $dst" -ForegroundColor Red
  Write-Host "Delete or rename it first, or pass -Name <another-name>." -ForegroundColor Red
  exit 1
}

Write-Host "Source: $src"
Write-Host "Target: $dst"

$excludeDirs = @(
  'node_modules', '.git', 'work',
  (Join-Path $src 'client\dist'),
  (Join-Path $src 'integrations\librosa\venv'),
  (Join-Path $src 'integrations\piper\venv'),
  (Join-Path $src 'integrations\piper\models')
)
if (-not $WithData) { $excludeDirs += (Join-Path $src 'data') }
$excludeFiles = @('.tsbuildinfo', '*.tsbuildinfo')

robocopy $src $dst /E /NFL /NDL /NJH /NP /XD @excludeDirs /XF @excludeFiles | Out-Host
if ($LASTEXITCODE -ge 8) { Write-Host "robocopy failed with exit code $LASTEXITCODE" -ForegroundColor Red; exit 1 }

if ($WithData) {
  # never carry a live WAL/SHM pair or a stale pid into the copy
  Get-ChildItem (Join-Path $dst 'data') -Include 'app.db-wal', 'app.db-shm', '*.pid', 'server.json' -Recurse -ErrorAction SilentlyContinue | Remove-Item -Force
}

$files = (Get-ChildItem $dst -Recurse -File | Measure-Object).Count
$mb = [math]::Round(((Get-ChildItem $dst -Recurse -File | Measure-Object Length -Sum).Sum) / 1MB, 1)
Write-Host "Copied $files files, $mb MB" -ForegroundColor Green

Set-Location $dst
if (-not $SkipInstall) {
  Write-Host 'Installing core dependencies...'
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dst 'scripts\dependencies.ps1') -Install -Scope Core
  if ($LASTEXITCODE -ne 0) { Write-Host 'Core dependency installation failed in the new folder.' -ForegroundColor Yellow }
}

if (Get-Command git -ErrorAction SilentlyContinue) {
  $srcHead = (git -C $src rev-parse --short HEAD 2>$null)
  git init -q
  git add -A
  git -c user.name='director-desk' -c user.email='dev@director-desk.local' commit -q -m "import from original director-desk (source HEAD $srcHead, includes uncommitted working tree)"
  Write-Host "git initialized and committed in $dst" -ForegroundColor Green
} else {
  Write-Host 'git not found; skipped git init.' -ForegroundColor Yellow
}

Write-Host ''
Write-Host "Done: $dst" -ForegroundColor Green
Write-Host 'Note: the original and the copy both use port 18735. Stop one before starting the other.' -ForegroundColor Yellow
