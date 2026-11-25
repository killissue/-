param([switch]$Preview)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$work = Get-Item -LiteralPath (Join-Path $root 'work') -Force
if (-not $work.PSIsContainer -or ($work.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Expected a regular work directory inside Director Desk.'
}
$workPrefix = $work.FullName + [IO.Path]::DirectorySeparatorChar
$prefixes = @(
    'ui-smoke', 'visual-artifact-test', 'visual-artifact-outside',
    'batch-versions', 'batch-versions-restored', 'terminal-review', 'bounded-goal-history',
    'bounded-goal-history-restored', 'backup-update-times', 'backup-update-times-restored'
)
# Only match the literal scratch directory prefixes used by the test suite.
foreach ($test in Get-ChildItem -LiteralPath (Join-Path $root 'tests') -Filter '*.test.ts' -File) {
    $source = [IO.File]::ReadAllText($test.FullName)
    foreach ($match in [regex]::Matches($source, '["'']work[\\/](?<prefix>[a-z0-9-]+)-["'']')) {
        $prefixes += $match.Groups['prefix'].Value
    }
}
$prefixPattern = ($prefixes | Sort-Object -Unique | ForEach-Object { [regex]::Escape($_) }) -join '|'
$folders = @(Get-ChildItem -LiteralPath $work.FullName -Directory -Force | Where-Object {
    $_.Name -cmatch ('^(?:' + $prefixPattern + ')-[A-Za-z0-9]{6}$') -and
    -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)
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

$tally = $folders | ForEach-Object { Clear-TestFolder $_ } | Measure-Object -Sum
[pscustomobject]@{
    Preview = $Preview.IsPresent
    Directories = $folders.Count
    Files = $tally.Count
    Bytes = [long]$tally.Sum
} | ConvertTo-Json -Compress
