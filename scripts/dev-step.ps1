# Apply every pending stage under work\stage-*\ in name order, verify, commit, then push.
# Each stage dir holds <path>.staged files plus stage.json {"label": ..., "message": ...}.
# A stage that fails verification is rolled back (staged copies kept) and the run stops.
# Applied stages are moved to work\applied\. Safe to re-run.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
function Clear-TestTemp {
  # Remove test temp folders (work\<name>-XXXXXX) left by the test suite; keeps stage-*, applied and other files.
  $w = Join-Path $root 'work'
  $dirs = @(Get-ChildItem $w -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^.+-[A-Za-z0-9]{6}$' -and $_.Name -notlike 'stage-*' -and $_.Name -ne 'applied' })
  foreach ($d in $dirs) { Remove-Item $d.FullName -Recurse -Force -ErrorAction SilentlyContinue }
  if ($dirs.Count) { Write-Host ("Cleaned {0} test temp folders under work\" -f $dirs.Count) }
}
function Fail($m) { Clear-TestTemp; Write-Host "FAILED: $m" -ForegroundColor Red; exit 1 }

if (git status --porcelain) {
  Write-Host 'Uncommitted changes found; verifying and committing them first.' -ForegroundColor Yellow
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'verify-and-commit.ps1') -Label 'pending-changes' -Message 'chore: pending working tree changes' | Out-Host
  if ($LASTEXITCODE -ne 0) { Fail 'uncommitted changes did not pass verification; nothing was applied' }
}

$stages = @(Get-ChildItem (Join-Path $root 'work') -Directory -Filter 'stage-*' -ErrorAction SilentlyContinue | Sort-Object Name)
if (-not $stages.Count) { Write-Host 'No pending stages.' }
foreach ($stage in $stages) {
  $metaFile = Join-Path $stage.FullName 'stage.json'
  if (-not (Test-Path $metaFile)) { Fail "$($stage.Name) has no stage.json" }
  $meta = Get-Content $metaFile -Raw -Encoding UTF8 | ConvertFrom-Json
  Write-Host "===== $($stage.Name): $($meta.label) =====" -ForegroundColor Cyan
  $n = 0
  Get-ChildItem $stage.FullName -Recurse -File -Filter '*.staged' | ForEach-Object {
    $rel = $_.FullName.Substring($stage.FullName.Length + 1) -replace '\.staged$', ''
    $dst = Join-Path $root $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
    Copy-Item $_.FullName $dst -Force
    $n++
  }
  foreach ($rel in @($meta.delete)) {
    if (-not $rel) { continue }
    $target = Join-Path $root $rel
    if (Test-Path $target) { Remove-Item $target -Force; Write-Host "deleted $rel" }
  }
  Write-Host "applied $n files"
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'verify-and-commit.ps1') -Label $meta.label -Message $meta.message | Out-Host
  if ($LASTEXITCODE -ne 0) {
    git checkout -- .
    git clean -fdq -e docs/verification -e work
    Fail "$($stage.Name) did not pass; rolled back, staged copies kept. Tell Quick to read docs\verification\split\"
  }
  $applied = Join-Path $root 'work\applied'
  New-Item -ItemType Directory -Force -Path $applied | Out-Null
  Move-Item $stage.FullName (Join-Path $applied ("{0}-{1}" -f $stage.Name, (Get-Date -Format 'yyyyMMdd-HHmmss')))
}

Clear-TestTemp
Write-Host '===== Push to GitHub =====' -ForegroundColor Cyan
git push
if ($LASTEXITCODE -ne 0) { Fail 'push failed; the commits are saved locally, run this again later' }
Write-Host ''
git log --oneline -4
Write-Host 'All done.' -ForegroundColor Green
$listening = Get-NetTCPConnection -LocalPort 18735 -State Listen -ErrorAction SilentlyContinue
if ($stages.Count -and $listening) {
  Write-Host ''
  Write-Host 'Director desk is still running the OLD code. Restart it (stop, then start) to use the new features.' -ForegroundColor Yellow
}
