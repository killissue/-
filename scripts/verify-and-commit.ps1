# Verify the split and commit only if everything passes.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify-and-commit.ps1 -Label <label> -Message "<commit message>"
param([Parameter(Mandatory)][string]$Label, [Parameter(Mandatory)][string]$Message)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

# Only accept the receipt produced by this invocation, never an older run with the same label.
$json = & (Join-Path $PSScriptRoot 'split-baseline.ps1') -Label $Label -PassThru
if (-not $json) { Write-Host 'FAILED: no result file' -ForegroundColor Red; exit 1 }
$result = Get-Content -LiteralPath $json -Raw -Encoding UTF8 -ErrorAction Stop | ConvertFrom-Json -ErrorAction Stop
$log = Get-Content -LiteralPath $result.log -Raw -ErrorAction Stop
$bad = @($result.steps | Where-Object { $_.exit -ne 0 })
$fail = [regex]::Match($log, '(?m)^\s*(\d+) fail').Groups[1].Value
$pass = [regex]::Match($log, '(?m)^\s*(\d+) pass').Groups[1].Value

if ($result.steps.Count -ne 4 -or $bad.Count -gt 0 -or $fail -ne '0') {
  Write-Host ("FAILED: steps with nonzero exit = {0}; tests pass={1} fail={2}. Nothing committed." -f ($bad.name -join ','), $pass, $fail) -ForegroundColor Red
  exit 1
}
node scripts/public-resources.mjs install
if ($LASTEXITCODE -ne 0) { exit 1 }
git add -A
node scripts/public-resources.mjs stage
if ($LASTEXITCODE -ne 0) { exit 1 }
git commit -m $Message | Out-Host
Write-Host ("OK: all steps exit 0, tests pass={0} fail=0, committed: {1}" -f $pass, $Message) -ForegroundColor Green
