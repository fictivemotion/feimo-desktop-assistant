; UTF-8 BOM required: NSIS reads included files using the system code page.
; electron-builder loads build/installer.nsh for NSIS, never for portable apps.
; Keep the app ID, installation key and user's startup approval unchanged.
!define FEIMO_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define FEIMO_LOGIN_NAME "FeimoCommunity"
!define FEIMO_LEGACY_EXE "斐墨助手开源版.exe"

!macro customInit
  ; Save the previous location before the previous uninstaller removes its key.
  Var /GLOBAL feimoPreviousRoot
  ReadRegStr $feimoPreviousRoot HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${If} $feimoPreviousRoot == ""
    ReadRegStr $feimoPreviousRoot HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${EndIf}
  ClearErrors
!macroend

!macro customInstall
  ; Only migrate an exact, argument-free login item owned by this installation.
  ; Do not opt users in or replace another path, including a portable edition.
  ${If} $feimoPreviousRoot != ""
    Push $0
    ReadRegStr $0 HKCU "${FEIMO_RUN_KEY}" "${FEIMO_LOGIN_NAME}"
    ${If} $0 == '"$feimoPreviousRoot\${FEIMO_LEGACY_EXE}"'
    ${OrIf} $0 == '$feimoPreviousRoot\${FEIMO_LEGACY_EXE}'
    ${OrIf} $0 == '"$feimoPreviousRoot\${APP_EXECUTABLE_FILENAME}"'
    ${OrIf} $0 == '$feimoPreviousRoot\${APP_EXECUTABLE_FILENAME}'
      WriteRegStr HKCU "${FEIMO_RUN_KEY}" "${FEIMO_LOGIN_NAME}" '"$appExe"'
    ${EndIf}
    Pop $0
    ClearErrors
  ${EndIf}
!macroend

!macro customUnInstall
  ; An upgrade invokes the existing uninstaller with --updated.
  ${IfNot} ${isUpdated}
    Push $0
    ReadRegStr $0 HKCU "${FEIMO_RUN_KEY}" "${FEIMO_LOGIN_NAME}"
    ${If} $0 == '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
    ${OrIf} $0 == '$INSTDIR\${APP_EXECUTABLE_FILENAME}'
      DeleteRegValue HKCU "${FEIMO_RUN_KEY}" "${FEIMO_LOGIN_NAME}"
    ${EndIf}
    Pop $0
    ClearErrors
  ${EndIf}
!macroend
