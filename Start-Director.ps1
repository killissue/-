param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$appRoot = $PSScriptRoot
$appUrl = 'http://127.0.0.1:18735'
$dataPath = Join-Path $appRoot 'data'
$runtimePath = Join-Path $appRoot 'node_modules\bun\bin\bun.exe'
if (-not (Test-Path -LiteralPath $runtimePath)) { throw 'Runtime missing. Run scripts/dependencies.ps1 -Install -Scope Core first.' }
if (-not (Test-Path -LiteralPath (Join-Path $appRoot 'client\dist\index.html'))) { throw 'Build missing. Run npm run build first.' }
function Test-Director {
  try {
    $health = Invoke-RestMethod -Uri ($appUrl + '/api/health') -TimeoutSec 2
    return $health.appId -eq 'director-desk-local' -and $health.status -eq 'ready'
  } catch { return $false }
}
if (-not (Test-Director)) {
  New-Item -ItemType Directory -Force -Path $dataPath | Out-Null
  $service = Start-Process -FilePath $runtimePath -ArgumentList @('runtime/server.ts') -WorkingDirectory $appRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $dataPath 'server.log') -RedirectStandardError (Join-Path $dataPath 'server-error.log') -PassThru
  $ready = $false
  for ($attempt = 0; $attempt -lt 40; $attempt++) {
    if (Test-Director) { $ready = $true; break }
    $service.Refresh()
    if ($service.HasExited) { break }
    Start-Sleep -Milliseconds 250
  }
  if (-not $ready) { throw "Director Desk could not start. Read $dataPath\server-error.log" }
}
if (-not $NoBrowser) { Start-Process $appUrl }
Write-Output $appUrl
