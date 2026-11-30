param(
    [ValidateSet('Core', 'Media', 'Music', 'Voice', 'Experiments', 'All')]
    [string]$Scope,
    [switch]$Install
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$groups = [ordered]@{
    Core        = @{ directory = $root; location = 'node_modules'; kind = 'npm' }
    Media       = @{ directory = (Join-Path $root 'integrations\67js'); location = 'node_modules'; kind = 'npm' }
    Music       = @{ directory = (Join-Path $root 'integrations\librosa'); location = 'venv'; kind = 'python' }
    Voice       = @{ directory = (Join-Path $root 'integrations\piper'); location = 'venv'; kind = 'voice' }
    Experiments = @{ directory = (Join-Path $root 'experiments\dual-engine-shot'); location = 'node_modules'; kind = 'npm' }
}
$node = Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$python = Get-Command python.exe -CommandType Application -All -ErrorAction SilentlyContinue |
    Where-Object { $_.Source -notmatch '\\Microsoft\\WindowsApps\\python\.exe$' } | Select-Object -First 1
$bunPath = Join-Path $root 'node_modules\bun\bin\bun.exe'
$musicRequirements = Join-Path $groups.Music.directory 'requirements.txt'
$mediaConfigPath = Join-Path $groups.Media.directory 'config.json'
$mediaConfig = $null
try { $mediaConfig = Get-Content -LiteralPath $mediaConfigPath -Raw | ConvertFrom-Json }
catch { Write-Host "[browser] cannot read $mediaConfigPath" }
$musicPython = Join-Path $groups.Music.directory 'venv\Scripts\python.exe'
$voicePython = Join-Path $groups.Voice.directory 'venv\Scripts\python.exe'
$voiceScript = Join-Path $groups.Voice.directory 'voice.py'
$voiceRequirements = Join-Path $groups.Voice.directory 'requirements.txt'
$voiceManifest = Join-Path $groups.Voice.directory 'model.json'

if (-not $Scope) {
    if ($Install) { $Scope = 'Core' } else { $Scope = 'All' }
}
$selected = switch ($Scope) {
    Core { 'Core' }
    Media { 'Media' }
    Music { 'Media'; 'Music' }
    Voice { 'Voice' }
    Experiments { 'Core'; 'Media'; 'Experiments' }
    All { $groups.Keys }
}

function Invoke-Probe([string]$File, [string[]]$Arguments, [string]$InputText) {
    $ErrorActionPreference = 'Continue'
    if ($InputText) { $lines = @($InputText | & $File @Arguments 2>&1) }
    else { $lines = @(& $File @Arguments 2>&1) }
    return @{ ok = ($LASTEXITCODE -eq 0); output = ($lines -join [Environment]::NewLine) }
}

function Invoke-Installer([string]$File, [string[]]$Arguments) {
    & $File @Arguments | Out-Host
    if ($LASTEXITCODE -ne 0) {
        throw "$File exited with code $LASTEXITCODE"
    }
}

function Show-HostTool($Command, [string]$Label) {
    if (-not $Command) { Write-Host "[host] $Label missing"; return }
    $result = Invoke-Probe $Command.Source @('--version')
    $version = ($result.output -split '\r?\n')[0]
    Write-Host "[host] $Label at $($Command.Source) ($version)"
}

$npmProbe = @'
const fs = require('node:fs');
const path = require('node:path');
const directory = process.argv[2];
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
const manifest = readJson(path.join(directory, 'package.json'));
const lock = readJson(path.join(directory, 'package-lock.json'));
const project = fs.realpathSync(directory);
const local = path.join(project, 'node_modules');
const direct = new Set(Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })
  .map((name) => 'node_modules/' + name));
for (const [name, entry] of Object.entries(lock.packages)) {
  if (!name) continue;
  const required = direct.delete(name);
  const file = path.join(project, name, 'package.json');
  if (!fs.existsSync(file)) {
    if (required) console.log(name + ': missing local package at ' + file);
    continue;
  }
  const actual = readJson(file).version;
  const relative = path.relative(local, fs.realpathSync(file));
  if (relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    console.log(name + ': package resolves outside ' + local);
  } else if (entry.version && actual !== entry.version) {
    console.log(name + ': installed ' + actual + ', locked ' + entry.version);
  }
}
for (const name of direct) console.log(name + ': missing lock entry');
'@

$musicProbe = @'
import importlib
import importlib.metadata
from pathlib import Path
import sys

prefix = Path(sys.prefix).resolve()
expected = Path(sys.argv[1]).resolve()
if prefix != expected:
    raise RuntimeError("Python prefix outside the project venv: " + str(prefix))
for name in ("librosa", "numpy", "soundfile"):
    module = importlib.import_module(name)
    file = Path(module.__file__).resolve()
    if not file.is_relative_to(expected):
        raise RuntimeError(name + " loads from outside the project venv: " + str(file))
    if name == "librosa" and importlib.metadata.version(name) != sys.argv[2]:
        raise RuntimeError("librosa version does not match requirements.txt")
'@

function Get-NpmIssues($Group) {
    $missingDeclaration = $false
    foreach ($name in @('package.json', 'package-lock.json')) {
        $path = Join-Path $Group.directory $name
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            "missing $path"
            $missingDeclaration = $true
        }
    }
    if ($missingDeclaration) { return }
    if (-not $node -or -not $npm) { 'Node.js and npm must be available on PATH'; return }
    $local = Join-Path $Group.directory 'node_modules'
    if (-not (Test-Path -LiteralPath $local -PathType Container)) { "missing $local"; return }
    $direct = Invoke-Probe $node.Source @('--input-type=commonjs', '-', $Group.directory) $npmProbe
    if ($direct.output) { $direct.output }
    elseif (-not $direct.ok) { 'cannot inspect package manifests' }

    $tree = Invoke-Probe $npm.Source @('--prefix', $Group.directory, 'ls', '--all', '--include=dev', '--include=optional', '--json')
    if (-not $tree.ok) {
        $details = @($tree.output -split '\r?\n' | Where-Object { $_ -match '^\s*"(?:missing|invalid|extraneous):' } | Select-Object -First 5)
        if ($details) { $details } else { 'npm ls reported an invalid dependency tree' }
    }
}

function Get-MusicIssues($Venv) {
    if (-not (Test-Path -LiteralPath $musicRequirements -PathType Leaf)) { "missing $musicRequirements"; return }
    $pin = Select-String -LiteralPath $musicRequirements -Pattern '^\s*librosa==([^\s#]+)' |
        Select-Object -First 1
    if (-not $pin) { "no pinned librosa version in $musicRequirements"; return }
    $version = $pin.Matches[0].Groups[1].Value
    $config = Join-Path $Venv 'pyvenv.cfg'
    if (-not (Test-Path -LiteralPath $musicPython -PathType Leaf) -or -not (Test-Path -LiteralPath $config -PathType Leaf)) {
        "missing isolated Python environment at $Venv"
        return
    }
    if (-not (Select-String -LiteralPath $config -Pattern '^\s*include-system-site-packages\s*=\s*false\s*$' -Quiet)) {
        "$Venv can import system site-packages"
        return
    }
    $inspected = Invoke-Probe $musicPython @('-I', '-B', '-', $Venv, $version) $musicProbe
    if (-not $inspected.ok) { ($inspected.output -split '\r?\n')[-1] }
    $checked = Invoke-Probe $musicPython @('-I', '-B', '-m', 'pip', 'check')
    if (-not $checked.ok) { $checked.output }
}

function Test-LinkedPath([string]$Path) {
    for ($current = $Path; $current; $current = Split-Path -Parent $current) {
        $item = Get-Item -LiteralPath $current -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [System.IO.FileAttributes]::ReparsePoint)) { return $true }
        if ($current -eq $root) { break }
    }
    return $false
}

function Get-VoiceModelDirectory {
    $voice = Get-Content -LiteralPath $voiceManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    return Join-Path $groups.Voice.directory "models\$($voice.id)"
}

function Get-VoiceIssues([string]$Venv) {
    $modelDirectory = Get-VoiceModelDirectory
    if (Test-LinkedPath $modelDirectory) { "managed voice model must be local: $modelDirectory"; return }
    $config = Join-Path $Venv 'pyvenv.cfg'
    if (-not (Test-Path -LiteralPath $voicePython -PathType Leaf) -or -not (Test-Path -LiteralPath $config -PathType Leaf)) {
        "missing isolated Python environment at $Venv"
        return
    }
    if (-not (Select-String -LiteralPath $config -Pattern '^\s*include-system-site-packages\s*=\s*false\s*$' -Quiet)) {
        "$Venv can import system site-packages"
        return
    }
    $check = Invoke-Probe $voicePython @('-I', '-B', '-X', 'utf8', $voiceScript, 'check')
    if (-not $check.ok) { $check.output; return }
    Write-Host "[voice] $($check.output)"
    $checked = Invoke-Probe $voicePython @('-I', '-B', '-m', 'pip', 'check')
    if (-not $checked.ok) { $checked.output }
}

function Install-Voice([string]$Venv) {
    if (-not $python) { throw 'Python 3.11 or newer must be available on PATH' }
    if (Test-LinkedPath (Get-VoiceModelDirectory)) { throw 'the voice model directory is a junction or symlink' }
    if (-not (Test-Path -LiteralPath $voicePython -PathType Leaf)) {
        Invoke-Installer $python.Source @('-I', '-m', 'venv', $Venv)
    }
    Invoke-Installer $voicePython @('-I', '-m', 'pip', '--isolated', '--require-virtualenv', '--disable-pip-version-check', 'install', '--no-cache-dir', '-r', $voiceRequirements)
    $ready = Invoke-Probe $voicePython @('-I', '-B', '-X', 'utf8', $voiceScript, 'check')
    if ($ready.ok) { return }

    $manifest = Get-Content -LiteralPath $voiceManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $download = Join-Path $Venv ("piper-model-{0}" -f [guid]::NewGuid().ToString('N'))
    $downloads = @($manifest.files.PSObject.Properties | ForEach-Object {
        if ($_.Name -ne [IO.Path]::GetFileName($_.Name)) { throw "invalid model filename: $($_.Name)" }
        @{ name = $_.Name; path = Join-Path $download $_.Name }
    })
    New-Item -ItemType Directory -Path $download | Out-Null
    try {
        Write-Host "[download] $($manifest.id)"
        foreach ($file in $downloads) {
            Invoke-WebRequest -Uri ($manifest.base_url + $file.name) -UseBasicParsing -TimeoutSec 180 -OutFile $file.path
        }
        Invoke-Installer $voicePython @('-I', '-B', '-X', 'utf8', $voiceScript, 'install-model', $download)
    } finally {
        foreach ($file in $downloads) { Remove-Item -LiteralPath $file.path -Force -ErrorAction SilentlyContinue }
        if (-not (Get-ChildItem -LiteralPath $download -Force | Select-Object -First 1)) { [IO.Directory]::Delete($download) }
    }
}

function Get-GroupIssues([string]$Name, $Group, [string]$Location) {
    if ((Test-LinkedPath $Group.directory) -or (Test-LinkedPath $Location)) {
        "managed paths must be local directories, found a link at $($Group.directory) or $Location"
        return
    }
    if ($Group.kind -eq 'python') { Get-MusicIssues $Location; return }
    if ($Group.kind -eq 'voice') { Get-VoiceIssues $Location; return }
    Get-NpmIssues $Group
    if (-not (Test-Path -LiteralPath $Location -PathType Container)) { return }
    if ($Name -eq 'Core') {
        if ($node) {
            Push-Location -LiteralPath $Group.directory
            try {
                $pixi = Invoke-Probe $node.Source @('--input-type=module', '-e', 'import {Application, Graphics, VERSION} from "pixi.js"; if (typeof Application !== "function" || typeof Graphics !== "function") process.exit(1); console.log(VERSION)')
            } finally { Pop-Location }
            if (-not $pixi.ok) { 'cannot load PixiJS for 2D sketches from the Core dependency group' }
            else { Write-Host "[2d] PixiJS $($pixi.output) at $(Join-Path $Location 'pixi.js')" }
        }
        if (-not (Test-Path -LiteralPath $bunPath -PathType Leaf)) { "missing $bunPath" }
        else {
            $bun = Invoke-Probe $bunPath @('--version')
            if (-not $bun.ok) { "cannot run $bunPath" }
            else { Write-Host "[runtime] Bun $($bun.output) at $bunPath" }
        }
    }
    if ($Name -eq 'Media' -and $node) {
        $arch = Invoke-Probe $node.Source @('-p', 'process.arch')
        $paths = @(
            '67js\bin\67js-mcp.mjs',
            'ffmpeg-static\ffmpeg.exe',
            "ffprobe-static\bin\win32\$($arch.output)\ffprobe.exe"
        )
        foreach ($relative in $paths) {
            $binary = Join-Path $Location $relative
            if (-not (Test-Path -LiteralPath $binary -PathType Leaf)) { "missing $binary" }
            elseif ($relative.EndsWith('.exe') -and -not (Invoke-Probe $binary @('-version')).ok) { "cannot run $binary" }
        }
        $engineFile = Join-Path $Location '67js\package.json'
        if ((Test-Path -LiteralPath $engineFile) -and $mediaConfig) {
            $engine = Get-Content -LiteralPath $engineFile -Raw | ConvertFrom-Json
            if ($engine.version -ne $mediaConfig.packageVersion) { "67js version does not match $mediaConfigPath" }
        }
    }
}

function Install-Group([string]$Name, $Group, [string]$Location) {
    if ((Test-LinkedPath $Group.directory) -or (Test-LinkedPath $Location)) { throw 'a managed directory is a junction or symlink' }
    if ($Group.kind -eq 'voice') { Install-Voice $Location; return }
    if ($Group.kind -eq 'python') {
        if (-not $python) { throw 'install Python and make python.exe available on PATH' }
        if (-not (Test-Path -LiteralPath $musicRequirements -PathType Leaf)) { throw "missing $musicRequirements" }
        Invoke-Installer $python.Source @('-I', '-m', 'venv', $Location)
        Invoke-Installer $musicPython @('-I', '-m', 'pip', '--isolated', '--require-virtualenv', 'install', '-r', $musicRequirements)
        return
    }
    if (-not $node -or -not $npm) { throw 'install Node.js with npm and make it available on PATH' }
    foreach ($file in @('package.json', 'package-lock.json')) {
        if (-not (Test-Path -LiteralPath (Join-Path $Group.directory $file) -PathType Leaf)) { throw "missing $file in $($Group.directory)" }
    }
    if ($Name -eq 'Core' -and (Get-Process -Name bun -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $bunPath })) {
        throw 'this Director Desk is running. Stop it before repairing node_modules.'
    }
    $options = @('--prefix', $Group.directory, 'ci', '--include=dev', '--include=optional', '--no-audit', '--no-fund')
    if ($Name -eq 'Experiments') { $options += '--ignore-scripts' } else { $options += '--ignore-scripts=false' }
    if ($Name -ne 'Media') { Invoke-Installer $npm.Source $options; return }

    # ffmpeg-static reads its proxy and binary-path overrides from the child environment.
    $previousProxy = $env:HTTPS_PROXY
    $previousBinary = $env:FFMPEG_BIN
    try {
        if (-not $env:HTTPS_PROXY -and -not $env:HTTP_PROXY) {
            $download = [Uri]'https://github.com/'
            $systemProxy = [System.Net.WebRequest]::GetSystemWebProxy().GetProxy($download)
            if ($systemProxy -and $systemProxy -ne $download) {
                $env:HTTPS_PROXY = $systemProxy.AbsoluteUri
                Write-Host '[network] using the Windows proxy for media dependency downloads'
            }
        }
        $env:FFMPEG_BIN = $null
        Invoke-Installer $npm.Source $options
    } finally {
        $env:HTTPS_PROXY = $previousProxy
        $env:FFMPEG_BIN = $previousBinary
    }
}

Write-Host "Director Desk: $root"
Show-HostTool $node 'Node.js'
Show-HostTool $npm 'npm'
Show-HostTool $python 'Python'
foreach ($name in @('node.exe', 'bun.exe', 'python.exe', 'ffmpeg.exe', 'ffprobe.exe')) {
    foreach ($found in @(Get-Command $name -CommandType Application -All -ErrorAction SilentlyContinue)) {
        if ($found.Source -in @($node.Source, $python.Source)) { continue }
        Write-Host "[PATH] $name at $($found.Source)"
    }
}
if ($mediaConfig.browser -and (Test-Path -LiteralPath $mediaConfig.browser -PathType Leaf)) {
    Write-Host "[browser] $($mediaConfig.browser)"
} else {
    Write-Host "[browser] missing browser configured in $mediaConfigPath"
}
if ($env:DIRECTOR_RENDER_BROWSER) { Write-Host "[browser] experiment override: $env:DIRECTOR_RENDER_BROWSER" }
foreach ($name in @('NODE_PATH', 'PYTHONPATH', 'VIRTUAL_ENV', 'FFMPEG_BIN')) {
    $value = [Environment]::GetEnvironmentVariable($name)
    if ($value) { Write-Host "[environment] $name=$value" }
}
foreach ($relative in @('venv', '.venv', 'integrations\librosa\.venv', 'integrations\librosa\node_modules', 'integrations\piper\.venv', 'integrations\piper\node_modules')) {
    $alternate = Join-Path $root $relative
    if (Test-Path -LiteralPath $alternate) { Write-Host "[outside managed paths] $alternate" }
}

$failed = $false
foreach ($name in $selected) {
    $group = $groups[$name]
    $location = Join-Path $group.directory $group.location
    $issues = @(Get-GroupIssues $name $group $location)
    if ($Install -and $issues.Count) {
        Write-Host "[install] $name -> $location"
        try {
            Install-Group $name $group $location
            $issues = @(Get-GroupIssues $name $group $location)
        } catch { $issues += $_.Exception.Message }
    }
    if ($issues.Count) {
        Write-Host "[check failed] $name -> $location"
        foreach ($issue in $issues) { Write-Host "  $issue" }
        $failed = $true
    } else { Write-Host "[ok] $name -> $location" }
}
if ($failed) { exit 1 }
