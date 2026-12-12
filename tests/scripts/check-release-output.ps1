$ErrorActionPreference = 'Stop'
$check = Join-Path $PSScriptRoot '../../scripts/check-release-output.ps1'
$fixture = Join-Path ([IO.Path]::GetTempPath()) ('xizhou-output-' + [Guid]::NewGuid())
function Assert-Rejected {
    try { & $check -Directory $fixture -Version '1.2.3' }
    catch { return }
    throw 'Unexpected acceptance of non-release content.'
}
& $check -Directory $fixture -Version '1.2.3'
New-Item -ItemType Directory -Path $fixture | Out-Null
& $check -Directory $fixture -Version '1.2.3'
$name = 'xizhou_1.2.3_x64-setup.exe'
$manifest = Join-Path $fixture 'latest.json'
Set-Content -LiteralPath $manifest -Value '{"version":"1.2.3","platforms":{"windows-x86_64":{"url":"https://example.org/v1.2.3/xizhou_1.2.3_x64-setup.exe"}}}'
Assert-Rejected
foreach ($file in @($name, "$name.sig")) { New-Item -ItemType File -Path (Join-Path $fixture $file) | Out-Null }
& $check -Directory $fixture -Version '1.2.3'
Set-Content -LiteralPath $manifest -Value '{"version":"1.2.2"}'
Assert-Rejected
$keep = Join-Path $fixture 'keep.txt'
Set-Content -LiteralPath $keep -Value 'keep'
Assert-Rejected
if ((Get-Content -LiteralPath $keep) -ne 'keep') { throw 'Unexpected modification' }
Write-Output 'PASS: missing, empty, matching, partial, mismatched and unrelated release contents.'
