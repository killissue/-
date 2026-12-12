param([switch]$Preview, [switch]$Legacy)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
# Legacy fixtures predate ownership markers. Only scan them on explicit request.
if (-not $Legacy) {
    $options = @()
    if ($Preview) { $options += '--preview' }
    & node (Join-Path $PSScriptRoot 'clean-tests.mjs') @options
    if ($LASTEXITCODE -ne 0) { throw 'Test cleanup failed.' }
    return
}
$work = Get-Item -LiteralPath (Join-Path $root 'work') -Force
if (-not $work.PSIsContainer -or ($work.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Expected a regular work directory inside Director Desk.'
}
$workPrefix = $work.FullName + [IO.Path]::DirectorySeparatorChar
# Frozen list from the old tests. New fixture labels must never expand legacy deletion.
$prefixes = @(
    '67js-test', 'audit-repair', 'aura-capability', 'backup-tables', 'backup-tables-restored',
    'backup-update-times', 'backup-update-times-restored', 'batch-versions', 'batch-versions-restored',
    'bounded-goal-history', 'bounded-goal-history-restored', 'capability-intake', 'capability-intake-data',
    'capability-intake-files', 'capability-intake-restored', 'client-health-http', 'client-readiness',
    'continuity', 'continuity-restored', 'creative-brief', 'debug-loop', 'debug-loop-files',
    'default-rewrite-tests', 'derived-change', 'derived-db', 'derived-library', 'design-admin',
    'design-admin-data', 'design-authoring', 'design-authoring-data', 'design-library', 'design-library-data',
    'design-registry', 'design-space', 'design-stack', 'design-stack-data', 'design-stack-restored',
    'design-units', 'design-visual', 'director-tests', 'dkc-legacy', 'dkc-units', 'draft-skill',
    'execute-guard-tests', 'explicit-handover', 'favorite-data', 'favorite-library', 'film-style',
    'film-types', 'film-types-restored', 'focus-release', 'form-simplification', 'fresh-evidence',
    'goal-restored', 'goal-tests', 'guide-scope', 'import-envelope', 'inbox-tests', 'intent', 'intent-files',
    'intent-restored', 'lci-test', 'legacy-human', 'lesson-merge', 'lesson-pack', 'lesson-revision',
    'lesson-search-tests', 'lesson-task-pack', 'official-index', 'param-audit', 'picker-ranking',
    'plan-tells', 'pool-tests', 'preferences-invalid', 'preferences-restored', 'preferences-tests',
    'project-palette', 'read-bypass', 'read-only-conn', 'reconcile', 'reflex', 'render-guard-tests',
    'resource-kind', 'reverse-creation', 'reverse-proof', 'reverse-video', 'review-audio-delivery',
    'review-case', 'review-case-restored', 'review-cut', 'review-invalid', 'review-restored', 'review-tests',
    'review-titles', 'review-v2', 'review-v2-restored', 'revision-handoff', 'revision-original',
    'run-bounded-tests', 'run-context-tests', 'run-mode', 'run-mode-restored', 'scene-resources',
    'script-marks', 'script-transition', 'semantic-drift', 'snapshot-damage', 'snapshot-import',
    'snapshot-original', 'standards', 'startup-queries', 'step-capabilities', 'style-backup',
    'style-feedback', 'style-intent', 'style-preview', 'style-transfer', 'terminal-review',
    'text-assist-skills', 'text-review', 'ui-smoke', 'visual-artifact-outside', 'visual-artifact-test',
    'workflow-gates'
)
$prefixPattern = ($prefixes | Sort-Object -Unique | ForEach-Object { [regex]::Escape($_) }) -join '|'
$folders = @(Get-ChildItem -LiteralPath $work.FullName -Directory -Force | Where-Object {
    $_.Name -cmatch ('^(?:' + $prefixPattern + ')-[A-Za-z0-9]{6}$') -and
    -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -and
    -not (Test-Path -LiteralPath (Join-Path $_.FullName 'stage.json')) -and
    -not (Test-Path -LiteralPath (Join-Path $_.FullName '.git'))
})

# Delete individual nodes from the bottom up. A junction is unlinked locally without walking its target.
function Clear-TestFolder([IO.DirectoryInfo]$Folder) {
    if (-not $Folder.FullName.StartsWith($workPrefix, [StringComparison]::OrdinalIgnoreCase)) {
        throw "Path is outside the work directory: $($Folder.FullName)"
    }
    foreach ($child in Get-ChildItem -LiteralPath $Folder.FullName -Force) {
        if ($child.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            if (-not $Preview) {
                if ($child.PSIsContainer) { [IO.Directory]::Delete($child.FullName, $false) }
                else { [IO.File]::Delete($child.FullName) }
            }
        } elseif ($child.PSIsContainer) {
            Clear-TestFolder $child
        } else {
            $child.Length
            if (-not $Preview) { Remove-Item -LiteralPath $child.FullName -Force }
        }
    }
    if (-not $Preview) { [IO.Directory]::Delete($Folder.FullName, $false) }
}

if ($Preview) { $folders | ForEach-Object { Write-Host $_.FullName } }
$tally = $folders | ForEach-Object { Clear-TestFolder $_ } | Measure-Object -Sum
[pscustomobject]@{
    Preview = $Preview.IsPresent
    Directories = $folders.Count
    Files = $tally.Count
    Bytes = [long]$tally.Sum
} | ConvertTo-Json -Compress
