# Verify and commit the two parallel tracks, then push:
#   1) design system phase 1 (already in the working tree)
#   2) review pool V0.1 (staged in work\stage-review, applied here)
# Safe to re-run: steps already committed are skipped. A failing step is not committed.
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
function Fail($m) { Write-Host "FAILED: $m" -ForegroundColor Red; exit 1 }
function Done($msg) { [bool](git log --oneline -F --grep="$msg" -n 1) }
function Verify($label, $message) {
  # Send the child's output to the console; otherwise it becomes part of this function's return value.
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'verify-and-commit.ps1') -Label $label -Message $message | Out-Host
  return $LASTEXITCODE
}

$ds = 'feat(design-system): phase 1'
Write-Host '===== [1/3] Design system phase 1: verify and commit =====' -ForegroundColor Cyan
if (Done $ds) { Write-Host 'already committed, skipping' }
elseif ((Verify 'ds-phase1' "$ds - registry.json, system/unit manifests, core; docs") -ne 0) {
  Fail 'design system phase 1 did not pass; nothing committed. Tell Quick to read docs\verification\split\'
}

$rv = 'feat(review): review cases V0.1'
Write-Host '===== [2/3] Review pool V0.1: apply, verify and commit =====' -ForegroundColor Cyan
if (Done $rv) { Write-Host 'already committed, skipping' }
else {
  $stage = Join-Path $root 'work\stage-review'
  if (-not (Test-Path $stage)) { Fail 'work\stage-review not found' }
  $n = 0
  Get-ChildItem $stage -Recurse -File -Filter '*.staged' | ForEach-Object {
    $rel = $_.FullName.Substring($stage.Length + 1) -replace '\.staged$', ''
    $dst = Join-Path $root $rel
    New-Item -ItemType Directory -Force -Path (Split-Path $dst) | Out-Null
    Copy-Item $_.FullName $dst -Force
    $n++
  }
  Write-Host "applied $n files"
  if ((Verify 'review-v0.1' "$rv - review_cases table, 5 actions, backup, tests, docs") -ne 0) {
    git checkout -- .
    git clean -fdq -e docs/verification -e work
    Fail 'review pool V0.1 did not pass; rolled back (staged copies kept in work\stage-review). Tell Quick to read docs\verification\split\'
  }
}

Write-Host '===== [3/3] Push to GitHub =====' -ForegroundColor Cyan
git push
if ($LASTEXITCODE -ne 0) { Fail 'push failed; the commits are saved locally, run this again later' }
Write-Host ''
git log --oneline -4
Write-Host 'All done.' -ForegroundColor Green
