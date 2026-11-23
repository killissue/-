# Rebuild git history as ONE initial commit and push it to GitHub.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\publish-github.ps1 [-Url <repo .git url>]
param(
  [string]$Url = 'https://github.com/killissue/-.git',
  [string]$Name = 'killissue',
  [string]$Email = '315343681+killissue@users.noreply.github.com'
)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
function Fail($m) { Write-Host "FAILED: $m" -ForegroundColor Red; exit 1 }
if (-not (Get-Command git -ErrorAction SilentlyContinue)) { Fail 'git is not installed' }

# --- visibility check (the project contains a full data export under handover\) ---
if ($Url -match 'github\.com[/:]([^/]+)/(.+?)(\.git)?$') {
  try {
    $info = Invoke-RestMethod -Uri ("https://api.github.com/repos/{0}/{1}" -f $Matches[1], $Matches[2]) -TimeoutSec 10
    if (-not $info.private) {
      Write-Host ''
      Write-Host 'WARNING: this GitHub repository is PUBLIC.' -ForegroundColor Yellow
      Write-Host 'Anyone could read the code, docs, and handover\ (a full export of your projects).' -ForegroundColor Yellow
      Write-Host 'Recommended: on GitHub open Settings > General > Danger Zone > Change visibility > Private, then press Y.' -ForegroundColor Yellow
      $ok = Read-Host 'Type Y to continue pushing anyway, anything else to stop'
      if ($ok -ne 'Y' -and $ok -ne 'y') { Fail 'stopped before pushing; nothing was changed' }
    }
  } catch { Write-Host 'Could not check visibility (private repo or offline); continuing.' }
}

# --- author identity ---
$in = Read-Host "Commit author name [$Name]"; if ($in) { $Name = $in }
$in = Read-Host "Commit email [$Email]"; if ($in) { $Email = $in }

# --- rebuild history: keep the old .git as a backup (git-ignored) ---
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
if (Test-Path '.git') {
  $backupDir = Join-Path $root 'data\backups'
  New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
  Move-Item '.git' (Join-Path $backupDir "git-split-history-$stamp")
  Write-Host "Old history moved to data\backups\git-split-history-$stamp" -ForegroundColor Yellow
}
git init -q -b main
git config user.name  "$Name"
git config user.email "$Email"
git add -A
git commit -q -m "Initial commit: Director Desk"
if ($LASTEXITCODE -ne 0) { Fail 'commit failed' }
git log --format='%h  %an <%ae>  %s'
Write-Host ("Tracked files: {0}" -f (git ls-files | Measure-Object).Count)

# --- push (replaces the README-only commit GitHub created) ---
git remote add origin $Url
Write-Host ''
Write-Host "Pushing to $Url ... a GitHub sign-in window may open." -ForegroundColor Cyan
git push -u origin main --force
if ($LASTEXITCODE -ne 0) { Fail 'push failed. Sign in to GitHub when prompted, then run this again.' }
Write-Host ''
Write-Host ("Done: {0}" -f ($Url -replace '\.git$', '')) -ForegroundColor Green
