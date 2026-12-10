param([string]$Target = "debug")
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$nsis = Join-Path $env:LOCALAPPDATA "tauri\NSIS\makensis.exe"
$utils = Join-Path $root "src-tauri\target\$Target\nsis\x64\utils.nsh"
$hook = Join-Path $root "src-tauri\installer\brand-migration.nsh"
if (!(Test-Path -LiteralPath $utils)) { throw "Build the NSIS installer first to stage its utility macros." }
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("xizhou-brand-" + [Guid]::NewGuid())
New-Item -ItemType Directory -Path $fixture | Out-Null
$source = @'
Unicode true
RequestExecutionLevel user
SilentInstall silent
!include LogicLib.nsh
!include "Win\COM.nsh"
!include "Win\Propkey.nsh"
!include "@UTILS@"
!include "@HOOK@"
!define PRODUCTNAME "栖舟"
!define MAINBINARYNAME "xizhou"
!define BUNDLEID "com.codexshell.desktop"
OutFile "@OUTPUT@"
Section
  StrCpy $INSTDIR "$EXEDIR\app"
  CreateDirectory "$INSTDIR"
  CreateDirectory "$EXEDIR\current"
  CreateDirectory "$EXEDIR\legacy"
  CreateDirectory "$EXEDIR\foreign"
  CreateDirectory "$EXEDIR\collision"
  CreateShortcut "$EXEDIR\current\codex-shell.lnk" "$INSTDIR\xizhou.exe"
  CreateShortcut "$EXEDIR\legacy\codex-shell.lnk" "$INSTDIR\codex-shell.exe"
  CreateShortcut "$EXEDIR\foreign\codex-shell.lnk" "$EXEDIR\foreign.exe"
  CreateShortcut "$EXEDIR\collision\codex-shell.lnk" "$INSTDIR\xizhou.exe"
  CreateShortcut "$EXEDIR\collision\栖舟.lnk" "$EXEDIR\foreign.exe"
  !insertmacro MigrateBrandShortcut "$EXEDIR\current"
  !insertmacro MigrateBrandShortcut "$EXEDIR\legacy"
  !insertmacro MigrateBrandShortcut "$EXEDIR\foreign"
  !insertmacro MigrateBrandShortcut "$EXEDIR\collision"
SectionEnd
'@
$exe = Join-Path $fixture "probe.exe"
$source = $source.Replace('@UTILS@', $utils).Replace('@HOOK@', $hook).Replace('@OUTPUT@', $exe)
$script = Join-Path $fixture "probe.nsi"
Set-Content -LiteralPath $script -Value $source -Encoding utf8
& $nsis /V2 $script
if ($LASTEXITCODE -ne 0) { throw "NSIS fixture compilation failed" }
$process = Start-Process -FilePath $exe -PassThru -Wait -WindowStyle Hidden
if ($process.ExitCode -ne 0) { throw "NSIS fixture execution failed" }
$shell = New-Object -ComObject WScript.Shell
foreach ($name in @('current', 'legacy')) {
    $directory = Join-Path $fixture $name
    if (Test-Path -LiteralPath (Join-Path $directory 'codex-shell.lnk')) { throw "Old owned shortcut remains: $name" }
    $link = $shell.CreateShortcut((Join-Path $directory '栖舟.lnk'))
    if ($link.TargetPath -ne (Join-Path $fixture 'app\xizhou.exe')) { throw "Wrong migrated target: $name" }
}
foreach ($name in @('foreign', 'collision')) {
    if (!(Test-Path -LiteralPath (Join-Path $fixture "$name\codex-shell.lnk"))) { throw "Unrelated/conflicting shortcut was deleted: $name" }
}
if (Test-Path -LiteralPath (Join-Path $fixture 'foreign\栖舟.lnk')) { throw 'Unrelated link was migrated' }
if ($shell.CreateShortcut((Join-Path $fixture 'collision\栖舟.lnk')).TargetPath -ne (Join-Path $fixture 'foreign.exe')) { throw 'Conflicting destination was overwritten' }
Write-Output "Shortcut migration passed: current, legacy, unrelated and collision cases. Fixture: $fixture"
