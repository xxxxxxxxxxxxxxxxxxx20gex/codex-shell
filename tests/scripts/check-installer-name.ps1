$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$config = Get-Content -Raw -Encoding UTF8 (Join-Path $root "src-tauri/tauri.conf.json") | ConvertFrom-Json
$temporary = Join-Path ([IO.Path]::GetTempPath()) ("xizhou-installer-test-" + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $temporary | Out-Null
try {
    $old = Join-Path $temporary "$($config.productName)_$($config.version)_x64-setup.exe"
    $expected = Join-Path $temporary "xizhou_$($config.version)_x64-setup.exe"
    $rename = Join-Path $root "scripts/rename-installer.ps1"
    [IO.File]::WriteAllText($old, 'test installer')
    [IO.File]::WriteAllText("$old.sig", 'test signature')
    $result = & $rename -BundleDirectory $temporary
    if ($result -ne $expected -or (Test-Path $old) -or (Test-Path "$old.sig")) { throw 'Rename failed' }
    if ([IO.File]::ReadAllText($expected) -ne 'test installer' -or [IO.File]::ReadAllText("$expected.sig") -ne 'test signature') { throw 'Asset content changed' }
    & (Join-Path $root 'scripts/generate-updater-manifest.ps1') -BundleDirectory $temporary -Repository 'test/repository' -Tag "v$($config.version)" -OutputPath (Join-Path $temporary 'latest.json') | Out-Null
    $manifest = Get-Content -Raw (Join-Path $temporary 'latest.json') | ConvertFrom-Json
    if (-not $manifest.platforms.'windows-x86_64'.url.EndsWith([IO.Path]::GetFileName($expected))) { throw 'Manifest uses old name' }
    [IO.File]::WriteAllText($old, 'new unsigned test installer')
    & $rename -BundleDirectory $temporary | Out-Null
    if (Test-Path "$expected.sig") { throw 'Stale signature retained' }
    $rejected = $false
    try { & $rename -BundleDirectory $temporary | Out-Null } catch { $rejected = $true }
    if (-not $rejected) { throw 'Missing new installer accepted' }
    Write-Output 'PASS: installer rename, signature pairing, repeat build, missing source and updater URL'
} finally {
    $resolved = [IO.Path]::GetFullPath($temporary)
    $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and (Split-Path -Leaf $resolved) -like 'xizhou-installer-test-*') {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
