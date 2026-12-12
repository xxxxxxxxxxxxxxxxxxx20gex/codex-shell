; Migrate only shortcuts owned by this installation, including updater mode
; where Tauri intentionally does not create new shortcuts.
!macro MigrateBrandShortcut DIRECTORY
  !insertmacro IsShortcutTarget "${DIRECTORY}\codex-shell.lnk" "$INSTDIR\xizhou.exe"
  Pop $0
  ${If} $0 != 1
    !insertmacro IsShortcutTarget "${DIRECTORY}\codex-shell.lnk" "$INSTDIR\codex-shell.exe"
    Pop $0
  ${EndIf}
  ${If} $0 = 1
    StrCpy $R8 1
    ${If} ${FileExists} "${DIRECTORY}\${PRODUCTNAME}.lnk"
      !insertmacro IsShortcutTarget "${DIRECTORY}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      Pop $R8
    ${EndIf}
    ${If} $R8 = 1
      ClearErrors
      CreateShortcut "${DIRECTORY}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
      ${IfNot} ${Errors}
        !insertmacro SetLnkAppUserModelId "${DIRECTORY}\${PRODUCTNAME}.lnk"
        Delete "${DIRECTORY}\codex-shell.lnk"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro MigrateBrandShortcut "$SMPROGRAMS"
  !insertmacro MigrateBrandShortcut "$DESKTOP"
!macroend
; Existing owned links are handled by the template's target migration first.
!macro CreateMissingBrandShortcut DIRECTORY
  ${IfNot} ${FileExists} "${DIRECTORY}\${PRODUCTNAME}.lnk"
    ClearErrors
    CreateShortcut "${DIRECTORY}\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"
    ${IfNot} ${Errors}
      !insertmacro SetLnkAppUserModelId "${DIRECTORY}\${PRODUCTNAME}.lnk"
    ${EndIf}
  ${EndIf}
!macroend
