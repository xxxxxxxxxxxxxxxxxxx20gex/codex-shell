param([string]$PetPack)

$ErrorActionPreference = "Stop"
$env:XIZHOU_DEBUG_PET_PACK = $null
if ($PetPack) {
    if (-not (Test-Path -LiteralPath $PetPack -PathType Container)) { throw "Pet pack directory not found" }
    $env:XIZHOU_DEBUG_PET_PACK = (Resolve-Path -LiteralPath $PetPack).ProviderPath
}
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$installationPath = (& $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath | Out-String).Trim()

if (-not $installationPath) {
    throw "未找到包含 x64 C++ 工具的 Visual Studio Build Tools"
}

$devShellModule = Join-Path $installationPath "Common7\Tools\Microsoft.VisualStudio.DevShell.dll"
Import-Module $devShellModule
Enter-VsDevShell -VsInstallPath $installationPath -SkipAutomaticLocation -DevCmdArguments "-arch=x64 -host_arch=x64"

$cargoCommand = Get-Command cargo.exe -ErrorAction SilentlyContinue
if ($cargoCommand) {
    $cargo = $cargoCommand.Source
}
else {
    $cargoHome = if ($env:CARGO_HOME) {
        $env:CARGO_HOME
    }
    else {
        Join-Path ([Environment]::GetFolderPath("UserProfile")) ".cargo"
    }
    $cargo = Join-Path $cargoHome "bin\cargo.exe"
}
if (-not (Test-Path -LiteralPath $cargo -PathType Leaf)) {
    throw "未找到 cargo.exe；请将 Cargo 加入 PATH 或设置 CARGO_HOME"
}
$env:Path = "$(Split-Path -Parent $cargo);$env:Path"

$projectRoot = Split-Path -Parent $PSScriptRoot
Push-Location $projectRoot
try {
    # A running debug build keeps the staged app-server executable in
    # src-tauri\target\debug open on Windows. Stop only processes launched
    # from this project's target directory; never touch an installed Codex.
    $targetRoot = [IO.Path]::GetFullPath((Join-Path $projectRoot "src-tauri\target")).TrimEnd('\')
    # Keep the build, runtime verification and pinned Debug shortcut on the same output.
    $env:CARGO_TARGET_DIR = $targetRoot
    $targetPrefix = "$targetRoot\"
    $runningProjectProcesses = Get-CimInstance Win32_Process | Where-Object {
        $_.ExecutablePath -and (
            $_.ExecutablePath.Replace('\\?\', '') -eq $targetRoot -or
            $_.ExecutablePath.Replace('\\?\', '').StartsWith($targetPrefix, [StringComparison]::OrdinalIgnoreCase)
        )
    }
    foreach ($processInfo in $runningProjectProcesses) {
        if ($processInfo.ProcessId -eq $PID) { continue }
        Stop-Process -Id $processInfo.ProcessId -Force -ErrorAction SilentlyContinue
    }
    if ($runningProjectProcesses) {
        Start-Sleep -Milliseconds 250
    }
    pnpm tauri build --debug --no-bundle
    if ($LASTEXITCODE -ne 0) {
        throw "Tauri 桌面构建失败，退出码：$LASTEXITCODE"
    }
    $manifest = Get-Content -Raw (Join-Path $projectRoot "bundled/runtime-manifest.json") | ConvertFrom-Json
    $debugDirectory = Join-Path $targetRoot "debug"
    $debugExecutable = Join-Path $debugDirectory "xizhou.exe"
    if (-not (Test-Path -LiteralPath $debugExecutable -PathType Leaf)) {
        throw "Debug application missing: $debugExecutable. Check tauri.conf.json."
    }
    foreach ($entry in @($manifest) + @($manifest.helpers)) {
        $name = $entry.fileName.Replace("-$($manifest.target)", "")
        $path = Join-Path $debugDirectory $name
        if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
            throw "Debug Runtime output missing: $name"
        }
        $stream = [IO.File]::OpenRead($path)
        $sha256 = [Security.Cryptography.SHA256]::Create()
        try {
            $hash = ([BitConverter]::ToString($sha256.ComputeHash($stream))).Replace("-", "").ToLowerInvariant()
        }
        finally { $stream.Dispose(); $sha256.Dispose() }
        if ($hash -ne $entry.sha256) {
            throw "Debug Runtime output does not match staged manifest: $name"
        }
    }
    Write-Output "Debug Runtime and all companions verified against staged manifest: $($manifest.version)"
    node (Join-Path $PSScriptRoot "sync-debug-skills.mjs")
    if ($LASTEXITCODE -ne 0) { throw "Debug skill resource verification failed" }
}
finally {
    Pop-Location
}
