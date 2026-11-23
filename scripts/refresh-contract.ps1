# Accept the current action interface as the new baseline (run only after the user approves):
#   1) rewrite tests/fixtures/action-order.json from the live Actions table
#   2) clear tests/fixtures/action-contract-additions.json
#   3) regenerate tests/fixtures/action-contract.json (UPDATE_ACTION_CONTRACT=1)
#   4) run the full verification, commit, push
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
$bun = Join-Path $root 'node_modules\bun\bin\bun.exe'
if (-not (Test-Path $bun)) { Fail 'node_modules\bun\bin\bun.exe not found; run npm ci first' }

Write-Host '===== [1/4] Dump action order =====' -ForegroundColor Cyan
& $bun 'scripts/dump-action-order.ts' | Out-Host
if ($LASTEXITCODE -ne 0) { Fail 'could not load the action table' }

Write-Host '===== [2/4] Clear approved additions =====' -ForegroundColor Cyan
$additions = Join-Path $root 'tests\fixtures\action-contract-additions.json'
$note = 'approved: actions approved by the user but not yet in action-contract.json (in Actions order); changed: existing actions whose interface change was approved. Both are cleared after regenerating the snapshot.'
$content = '{' + "`n" + '  "note": "' + $note + '",' + "`n" + '  "approved": [],' + "`n" + '  "changed": []' + "`n" + '}' + "`n"
[System.IO.File]::WriteAllText($additions, $content, (New-Object System.Text.UTF8Encoding($false)))

Write-Host '===== [3/4] Regenerate contract snapshot =====' -ForegroundColor Cyan
$env:UPDATE_ACTION_CONTRACT = '1'
& $bun test 'tests/action-contract.test.ts' | Out-Host
$code = $LASTEXITCODE
Remove-Item Env:UPDATE_ACTION_CONTRACT -ErrorAction SilentlyContinue
if ($code -ne 0) { git checkout -- tests/fixtures; Fail 'snapshot regeneration failed; fixtures restored' }
$snapshot = Get-Content (Join-Path $root 'tests\fixtures\action-contract.json') -Raw -Encoding UTF8 | ConvertFrom-Json
Write-Host ("action-contract.json: {0} actions" -f $snapshot.count)
git diff --stat -- tests/fixtures | Out-Host

Write-Host '===== [4/4] Verify, commit and push =====' -ForegroundColor Cyan
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'verify-and-commit.ps1') -Label 'contract-refresh' -Message ("test: accept current interface as baseline - regenerate action contract and order snapshots ({0} actions), clear approved additions" -f $snapshot.count) | Out-Host
if ($LASTEXITCODE -ne 0) { git checkout -- tests/fixtures; Fail 'verification failed; fixtures restored, nothing committed' }
Clear-TestTemp
git push
if ($LASTEXITCODE -ne 0) { Fail 'push failed; the commit is saved locally, run git push later' }
git log --oneline -2
Write-Host 'All done.' -ForegroundColor Green
