param(
    [string]$SigningKeyPath = "",
    [string]$Repository = "",
    [string]$Tag = "",
    [string]$OutputDirectory = ""
)

$ErrorActionPreference = "Stop"
$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
$previousCargoBuildJobs = $env:CARGO_BUILD_JOBS
$previousSigningKey = $env:TAURI_SIGNING_PRIVATE_KEY
$previousSigningKeyPath = $env:TAURI_SIGNING_PRIVATE_KEY_PATH
$previousSigningPassword = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
try {
    if (-not $SigningKeyPath) { $SigningKeyPath = $env:TAURI_SIGNING_PRIVATE_KEY_PATH }
    if (-not $SigningKeyPath) {
        $defaultKey = Join-Path ([Environment]::GetFolderPath("UserProfile")) ".tauri\codex-shell.key"
        if (Test-Path -LiteralPath $defaultKey -PathType Leaf) { $SigningKeyPath = $defaultKey }
    }
    if (-not $SigningKeyPath -or -not (Test-Path -LiteralPath $SigningKeyPath -PathType Leaf)) {
        throw "Signing key not found. Pass -SigningKeyPath or set TAURI_SIGNING_PRIVATE_KEY_PATH."
    }
    if (-not $Repository) { $Repository = $env:GITHUB_REPOSITORY }
    if (-not $Repository) { throw "Pass -Repository OWNER/REPOSITORY." }
    $config = Get-Content -Raw -Encoding UTF8 (Join-Path $projectRoot "src-tauri\tauri.conf.json") | ConvertFrom-Json
    if (-not $Tag) { $Tag = "v$($config.version)" }
    if (-not $Tag.StartsWith("v")) { $Tag = "v$Tag" }
    if ($Tag.Substring(1) -ne [string]$config.version) {
        throw "Release tag $Tag does not match tauri.conf.json version $($config.version). Update the version before packaging."
    }
    $notes = & (Join-Path $PSScriptRoot "read-release-notes.ps1") -Tag $Tag
    if (-not $OutputDirectory) { $OutputDirectory = Join-Path $projectRoot "release-artifacts\$Tag" }
    $outputPath = [IO.Path]::GetFullPath($OutputDirectory)
    $checkOutput = Join-Path $PSScriptRoot 'check-release-output.ps1'
    & $checkOutput -Directory $outputPath -Version $config.version

    $resolvedSigningKeyPath = (Resolve-Path -LiteralPath $SigningKeyPath).Path
    # Build the installer without updater artifact generation. Tauri's bundler
    # treats an empty password as missing and otherwise prompts interactively,
    # which cannot work in a reproducible release script. The updater signature
    # is generated explicitly below with `tauri signer sign --password ""`.
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PATH -ErrorAction SilentlyContinue
    Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue
    $env:CARGO_BUILD_JOBS = "2"
    Write-Output "Staging the compatible Codex Runtime..."
    pnpm runtime:stage
    if ($LASTEXITCODE -ne 0) { throw "Runtime staging failed, exit code: $LASTEXITCODE" }

    Write-Output "Building the signed Windows installer..."
    pnpm tauri build --ci --config src-tauri/tauri.release.conf.json
    if ($LASTEXITCODE -ne 0) { throw "Tauri release packaging failed, exit code: $LASTEXITCODE" }

    $bundleDirectory = Join-Path $projectRoot "src-tauri\target\release\bundle"
    $nsisDirectory = Join-Path $bundleDirectory "nsis"
    $installerPath = & (Join-Path $PSScriptRoot "rename-installer.ps1") -BundleDirectory $nsisDirectory
    $installer = @(Get-Item -LiteralPath $installerPath)
    $signature = "$($installer[0].FullName).sig"
    Write-Output "Signing the installer with the passwordless updater key..."
    pnpm tauri signer sign --private-key-path $resolvedSigningKeyPath --password= $installer[0].FullName
    if ($LASTEXITCODE -ne 0) { throw "Updater signing failed, exit code: $LASTEXITCODE" }
    if (-not (Test-Path -LiteralPath $signature -PathType Leaf)) { throw "Tauri did not create the updater signature: $signature" }

    & $checkOutput -Directory $outputPath -Version $config.version
    New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
    Copy-Item -LiteralPath $installer[0].FullName -Destination $outputPath -Force
    Copy-Item -LiteralPath $signature -Destination $outputPath -Force
    $manifestPath = Join-Path $outputPath "latest.json"
    & (Join-Path $projectRoot "scripts\generate-updater-manifest.ps1") -BundleDirectory $nsisDirectory -Repository $Repository -Tag $Tag -OutputPath $manifestPath -Notes $notes
    if ($LASTEXITCODE -ne 0) { throw "Updater manifest generation failed, exit code: $LASTEXITCODE" }

    Write-Output "Release assets ready: $outputPath"
    Get-ChildItem -LiteralPath $outputPath -File | Select-Object Name, Length
}
finally {
    if ($null -eq $previousSigningKey) { Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue }
    else { $env:TAURI_SIGNING_PRIVATE_KEY = $previousSigningKey }
    if ($null -eq $previousSigningKeyPath) { Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PATH -ErrorAction SilentlyContinue }
    else { $env:TAURI_SIGNING_PRIVATE_KEY_PATH = $previousSigningKeyPath }
    if ($null -eq $previousSigningPassword) { Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD -ErrorAction SilentlyContinue }
    else { $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $previousSigningPassword }
    if ($null -eq $previousCargoBuildJobs) { Remove-Item Env:CARGO_BUILD_JOBS -ErrorAction SilentlyContinue }
    else { $env:CARGO_BUILD_JOBS = $previousCargoBuildJobs }
    Pop-Location
}
