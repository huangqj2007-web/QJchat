!include "nsDialogs.nsh"
!include "LogicLib.nsh"

Var /GLOBAL QJchatAutoSetupCb

!macro QJCHAT_WRITE_INSTALL_PREFS AUTO_VALUE
  CreateDirectory "$APPDATA\app.qjchat.client"
  ClearErrors
  FileOpen $0 "$APPDATA\app.qjchat.client\install-prefs.json" w
  ${IfNot} ${Errors}
    FileWrite $0 '{"autoSetupLocal": ${AUTO_VALUE}}'
    FileClose $0
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro QJCHAT_WRITE_INSTALL_PREFS "false"
!macroend

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW QJchatFinishShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE QJchatFinishLeave
!macroend

Function QJchatFinishShow
  ; Place below Tauri's default Run and Create Desktop Shortcut checkboxes (unchecked by default)
  ${NSD_CreateCheckbox} 120u 150u 235u 14u "自动配置本地服务器与 Cloudflare 远程连接"
  Pop $QJchatAutoSetupCb
  SetCtlColors $QJchatAutoSetupCb "" "FFFFFF"
  ${NSD_Uncheck} $QJchatAutoSetupCb
FunctionEnd

Function QJchatFinishLeave
  ${NSD_GetState} $QJchatAutoSetupCb $1
  ${If} $1 == ${BST_CHECKED}
    !insertmacro QJCHAT_WRITE_INSTALL_PREFS "true"
  ${Else}
    !insertmacro QJCHAT_WRITE_INSTALL_PREFS "false"
  ${EndIf}
FunctionEnd