# Verify the split and commit only if everything passes.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\verify-and-commit.ps1 -Label <label> -Message "<commit message>"
param([Parameter(Mandatory)][string]$Label, [Parameter(Mandatory)][string]$Message)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'split-baseline.ps1') -Label $Label
$json = Get-ChildItem (Join-Path $root 'docs\verification\split') -Filter "$Label-*.json" | Sort-Object LastWriteTime | Select-Object -Last 1
if (-not $json) { Write-Host 'FAILED: no result file' -ForegroundColor Red; exit 1 }
$result = Get-Content $json.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
$log = Get-Content $result.log -Raw
$bad = @($result.steps | Where-Object { $_.exit -ne 0 })
$fail = [regex]::Match($log, '(?m)^\s*(\d+) fail').Groups[1].Value
$pass = [regex]::Match($log, '(?m)^\s*(\d+) pass').Groups[1].Value

if ($bad.Count -gt 0 -or $fail -ne '0') {
  Write-Host ("FAILED: steps with nonzero exit = {0}; tests pass={1} fail={2}. Nothing committed." -f ($bad.name -join ','), $pass, $fail) -ForegroundColor Red
  exit 1
}
git add -A
git commit -m $Message | Out-Host
Write-Host ("OK: all steps exit 0, tests pass={0} fail=0, committed: {1}" -f $pass, $Message) -ForegroundColor Green
