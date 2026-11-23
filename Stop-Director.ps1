$ErrorActionPreference = 'Stop'
$statePath = Join-Path $PSScriptRoot 'data\server.json'
if (-not (Test-Path -LiteralPath $statePath)) { Write-Output 'Director Desk is already stopped.'; exit 0 }
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$health = $null
try { $health = Invoke-RestMethod -Uri ('http://127.0.0.1:' + $state.port + '/api/health') -TimeoutSec 2 } catch { }
if ($null -ne $health -and $health.appId -eq 'director-desk-local' -and $health.pid -eq $state.pid) {
  $service = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [int]$state.pid)
  $expectedRuntime = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'node_modules\bun\bin\bun.exe'))
  if ($service.ExecutablePath -ne $expectedRuntime) { throw 'Process path does not match this installation.' }
  Stop-Process -Id $state.pid
  Remove-Item -LiteralPath $statePath -ErrorAction SilentlyContinue
  Write-Output 'Director Desk stopped. Local data is saved.'
} else { Write-Output 'No matching Director Desk service is running.' }
