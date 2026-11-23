# Split baseline: run typecheck, tests, build and the browser UI smoke test; record results and client bundle size.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\split-baseline.ps1 [-Label after-step-1]
param([string]$Label = 'baseline')
$ErrorActionPreference = 'Continue'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$outDir = Join-Path $root 'docs\verification\split'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$stamp = Get-Date -Format 'yyyy-MM-ddTHH-mm-ss'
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
$result | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 $json
# Keep only the 10 newest logs locally (logs are git-ignored; json summaries are kept and committed)
$oldLogs = @(Get-ChildItem $outDir -Filter '*.log' -File | Sort-Object LastWriteTime -Descending | Select-Object -Skip 10)
foreach ($f in $oldLogs) { Remove-Item $f.FullName -Force -ErrorAction SilentlyContinue }
Write-Output "Result: $json"
Write-Output "Log:    $log"
