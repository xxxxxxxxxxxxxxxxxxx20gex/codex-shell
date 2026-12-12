param(
    [Parameter(Mandatory = $true)][string]$Directory,
    [Parameter(Mandatory = $true)][string]$Version
)
$ErrorActionPreference = 'Stop'
if (!(Test-Path -LiteralPath $Directory)) { return }
$folder = Get-Item -Force -LiteralPath $Directory
if (!$folder.PSIsContainer -or ($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw 'Release output must be a regular directory.'
}
$installer = "xizhou_${Version}_x64-setup.exe"
$expected = @($installer, "$installer.sig", 'latest.json')
$items = @(Get-ChildItem -LiteralPath $Directory -Force)
if (!$items.Count) { return }
foreach ($item in $items) {
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Name -notin $expected) {
        throw 'Unexpected release output content. Choose an empty directory.'
    }
}
if ($items.Count -ne 3) { throw 'Incomplete release output. Choose an empty directory.' }
$manifest = Get-Content -LiteralPath (Join-Path $Directory 'latest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ($manifest.version -ne $Version -or $manifest.platforms.'windows-x86_64'.url -notlike "*/v$Version/$installer") {
    throw 'Release output belongs to a different version.'
}
