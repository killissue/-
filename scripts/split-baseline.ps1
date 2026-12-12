# Split baseline: run typecheck, tests, build and the browser UI smoke test; record results and client bundle size.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\split-baseline.ps1 [-Label after-step-1]
param([ValidatePattern('^[\p{L}\p{N}_.-]+$')][string]$Label = 'baseline', [switch]$PassThru)
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$outDir = $root
foreach ($part in 'work', 'verification', 'split') {
  $outDir = Join-Path $outDir $part
  New-Item -ItemType Directory -Force -Path $outDir -ErrorAction Stop | Out-Null
  if ((Get-Item -LiteralPath $outDir -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
    throw "Expected a regular verification directory: $outDir"
  }
}
$stamp = Get-Date -Format 'yyyy-MM-ddTHH-mm-ss-fff'
$log = Join-Path $outDir "$Label-$stamp.log"

function Step($name, [string[]]$cmd) {
  $start = Get-Date
  "===== $name : $($cmd -join ' ')" | Tee-Object -FilePath $log -Append | Out-Null
  & $cmd[0] $cmd[1..($cmd.Length - 1)] *>> $log
  $code = $LASTEXITCODE
  $sec = [math]::Round(((Get-Date) - $start).TotalSeconds, 1)
  Write-Host ("{0,-10} exit={1} {2}s" -f $name, $code, $sec)
  return [ordered]@{ name = $name; exit = $code; seconds = $sec }
}

$steps = @(
  (Step 'typecheck' @('npm.cmd', 'run', 'typecheck')),
  (Step 'test'      @('npm.cmd', 'test')),
  (Step 'build'     @('npm.cmd', 'run', 'build')),
  (Step 'ui'        @('node', 'tests/ui-smoke.mjs'))
)

$assets = Get-ChildItem -Path (Join-Path $root 'client\dist\assets') -File -ErrorAction SilentlyContinue
$js = ($assets | Where-Object Extension -eq '.js' | Measure-Object Length -Sum).Sum
$css = ($assets | Where-Object Extension -eq '.css' | Measure-Object Length -Sum).Sum
$entry = ($assets | Where-Object { $_.Name -like 'index-*.js' } | Measure-Object Length -Sum).Sum
$lines = @{}
foreach ($f in 'client\src\App.tsx', 'server\src\actions.ts') { $lines[$f] = (Get-Content -Encoding UTF8 (Join-Path $root $f)).Count }

$result = [ordered]@{
  label = $Label; at = (Get-Date).ToString('o'); steps = $steps
  dist = [ordered]@{ js_bytes = $js; css_bytes = $css; entry_js_bytes = $entry; files = $assets.Count }
  line_counts = $lines; log = (Resolve-Path $log).Path
}
$json = Join-Path $outDir "$Label-$stamp.json"
$result | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 -LiteralPath $json -ErrorAction Stop
# Rotate completed reports and matching logs together. Leave unrelated files alone.
$reports = Get-ChildItem -LiteralPath $outDir -Filter '*.json' -File | Where-Object {
  $_.Name -match '^[\p{L}\p{N}_.-]+-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}\.json$'
} | Sort-Object LastWriteTime -Descending | Select-Object -Skip 10
foreach ($report in $reports) {
  Remove-Item -LiteralPath ([IO.Path]::ChangeExtension($report.FullName, '.log')) -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $report.FullName -Force -ErrorAction SilentlyContinue
}
if ($PassThru) { return $json }
Write-Output "Result: $json"
Write-Output "Log:    $log"
