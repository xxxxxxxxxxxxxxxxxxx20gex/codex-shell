$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $projectRoot 'bridge'
$target = Join-Path $projectRoot 'src-tauri\binaries\xizhou-bridge-x86_64-pc-windows-msvc.exe'
$goTool = Get-Command go.exe -ErrorAction SilentlyContinue
if (-not $goTool) { throw 'Go 1.26.10+ required to build the bundled model bridge.' }
$env:CGO_ENABLED = '0'
$env:GOOS = 'windows'
$env:GOARCH = 'amd64'
$env:GOMAXPROCS = '4'
& $goTool.Source -C $source build -mod=readonly -trimpath -buildvcs=false '-ldflags=-s -w' -o $target .
if ($LASTEXITCODE -ne 0) { throw 'Model bridge build failed.' }
Write-Output "Staged model bridge: $((Get-Item -LiteralPath $target).Length) bytes."
