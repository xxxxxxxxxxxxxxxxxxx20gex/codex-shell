param(
    [Parameter(Mandatory = $true)][string]$BundleDirectory
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
$config = Get-Content -Raw -Encoding UTF8 (Join-Path $projectRoot "src-tauri/tauri.conf.json") | ConvertFrom-Json
$directory = [IO.Path]::GetFullPath($BundleDirectory)
$source = Join-Path $directory "$($config.productName)_$($config.version)_x64-setup.exe"
$destination = Join-Path $directory "xizhou_$($config.version)_x64-setup.exe"
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
    throw "Expected newly built NSIS installer: $source"
}
# Rename only generated assets, before signing or deriving the update URL.
if ($source -ne $destination) {
    Move-Item -LiteralPath $source -Destination $destination -Force
    if (Test-Path -LiteralPath "$source.sig" -PathType Leaf) {
        Move-Item -LiteralPath "$source.sig" -Destination "$destination.sig" -Force
    } elseif (Test-Path -LiteralPath "$destination.sig" -PathType Leaf) {
        Remove-Item -LiteralPath "$destination.sig"
    }
}
Write-Output $destination
