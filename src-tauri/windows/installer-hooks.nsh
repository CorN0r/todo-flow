; NSIS hooks for the installer, included through bundle.windows.nsis.installerHooks.
;
; todoflow-mcp.exe is bundled as a sidecar and MCP clients (Claude Desktop,
; Claude Code, Cursor, etc.) keep it running. A running exe can neither be
; overwritten nor deleted, but it can be renamed: move the in-use file aside,
; write the new one under the original name, and clean up old copies once their
; processes exit (on the next install or uninstall).
;
; Note: under installMode = currentUser (RequestExecutionLevel user), Windows
; MoveFileEx(MOVEFILE_DELAY_UNTIL_REBOOT) fails with ACCESS_DENIED and under
; elevated runs would replace the Finish page with a reboot prompt, so we use
; plain Delete instead of Delete /REBOOTOK.

!include LogicLib.nsh

; Overridable so that a small test installer can exercise these macros on another file.
!ifndef TODOFLOW_SIDECAR
  !define TODOFLOW_SIDECAR "todoflow-mcp.exe"
!endif

!ifndef TODOFLOW_MSG_SIDECAR_LOCKED_RETRY
  !define TODOFLOW_MSG_SIDECAR_LOCKED_RETRY "$(sidecarLockedRetry)"
!endif
!ifndef TODOFLOW_MSG_SIDECAR_LOCKED_ABORT
  !define TODOFLOW_MSG_SIDECAR_LOCKED_ABORT "$(sidecarLockedAbort)"
!endif
!ifndef TODOFLOW_MSG_SIDECAR_UNINSTALL
  !define TODOFLOW_MSG_SIDECAR_UNINSTALL "$(sidecarRunningUninstall)"
!endif

!macro NSIS_HOOK_PREINSTALL
  Push $R6
  Push $R7
  Push $R9

  ; Leftovers from earlier upgrades: processes behind them have usually exited
  ; by now, so try to delete them first.
  Delete "$INSTDIR\${TODOFLOW_SIDECAR}.old*"
  ClearErrors

  todoflow_sidecar_retry:
  ${If} ${FileExists} "$INSTDIR\${TODOFLOW_SIDECAR}"
    SetFileAttributes "$INSTDIR\${TODOFLOW_SIDECAR}" NORMAL

    ; Try .old first, then .old1 .. .old20, then a tick-count suffix so we never
    ; run out of rename slots when multiple old MCP servers are still open.
    ClearErrors
    Rename "$INSTDIR\${TODOFLOW_SIDECAR}" "$INSTDIR\${TODOFLOW_SIDECAR}.old"
    IfErrors 0 todoflow_sidecar_moved

    ${For} $R9 1 20
      ClearErrors
      Rename "$INSTDIR\${TODOFLOW_SIDECAR}" "$INSTDIR\${TODOFLOW_SIDECAR}.old$R9"
      IfErrors 0 todoflow_sidecar_moved
    ${Next}

    System::Call 'kernel32::GetTickCount() i .R9'
    ClearErrors
    Rename "$INSTDIR\${TODOFLOW_SIDECAR}" "$INSTDIR\${TODOFLOW_SIDECAR}.old_$R9"
    IfErrors 0 todoflow_sidecar_moved

    ; Rename failed completely: check whether the file is actually locked for write.
    StrCpy $R7 "$INSTDIR\${TODOFLOW_SIDECAR}"
    System::Call 'kernel32::CreateFileW(w R7, i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p .R6'
    ${If} $R6 P<> -1
      System::Call 'kernel32::CloseHandle(p R6)'
      Goto todoflow_sidecar_moved
    ${EndIf}

    ; Still locked and cannot be moved aside — stop cleanly BEFORE writing todo-flow.exe.
    IfSilent todoflow_sidecar_abort 0
    !ifndef TODOFLOW_HOOKS_STANDALONE
      ${If} $PassiveMode = 1
        Goto todoflow_sidecar_abort
      ${EndIf}
    !endif
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "${TODOFLOW_MSG_SIDECAR_LOCKED_RETRY}" IDRETRY todoflow_sidecar_retry

    todoflow_sidecar_abort:
    ClearErrors
    Pop $R9
    Pop $R7
    Pop $R6
    Abort "${TODOFLOW_MSG_SIDECAR_LOCKED_ABORT}"

    todoflow_sidecar_moved:
  ${EndIf}

  ClearErrors
  Pop $R9
  Pop $R7
  Pop $R6
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; If the previous sidecar was not running, remove the .old copy immediately.
  ; If an MCP client still holds it open, leave it for the next install or uninstall.
  Delete "$INSTDIR\${TODOFLOW_SIDECAR}.old*"
  ClearErrors
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  Push $R6
  Push $R7
  Push $R8
  Push $R9

  ; Delete unlocked .old* BEFORE Section Uninstall runs RMDir "$INSTDIR".
  Delete "$INSTDIR\${TODOFLOW_SIDECAR}.old*"
  ClearErrors

  ${If} ${FileExists} "$INSTDIR\${TODOFLOW_SIDECAR}"
    SetFileAttributes "$INSTDIR\${TODOFLOW_SIDECAR}" NORMAL
    StrCpy $R7 "$INSTDIR\${TODOFLOW_SIDECAR}"
    System::Call 'kernel32::CreateFileW(w R7, i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p .R6'
    ${If} $R6 P<> -1
      System::Call 'kernel32::CloseHandle(p R6)'
    ${Else}
      ; Sidecar is currently running/locked during uninstall.
      IfSilent todoflow_un_kill_sidecar 0
      !ifndef TODOFLOW_HOOKS_STANDALONE
        ${If} $PassiveMode <> 1
          MessageBox MB_YESNO|MB_ICONEXCLAMATION "${TODOFLOW_MSG_SIDECAR_UNINSTALL}" IDYES todoflow_un_kill_sidecar IDNO todoflow_un_sidecar_done
        ${EndIf}
      !else
        MessageBox MB_YESNO|MB_ICONEXCLAMATION "${TODOFLOW_MSG_SIDECAR_UNINSTALL}" IDYES todoflow_un_kill_sidecar IDNO todoflow_un_sidecar_done
      !endif

      todoflow_un_kill_sidecar:
      nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /IM "${TODOFLOW_SIDECAR}"'
      Pop $R8 ; exit code
      Pop $R9 ; output
      ${For} $R9 1 15
        Sleep 200
        StrCpy $R7 "$INSTDIR\${TODOFLOW_SIDECAR}"
        System::Call 'kernel32::CreateFileW(w R7, i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p .R6'
        ${If} $R6 P<> -1
          System::Call 'kernel32::CloseHandle(p R6)'
          Goto todoflow_un_sidecar_done
        ${EndIf}
      ${Next}
    ${EndIf}
  ${EndIf}

  todoflow_un_sidecar_done:
  ClearErrors
  Pop $R9
  Pop $R8
  Pop $R7
  Pop $R6
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  Delete "$INSTDIR\${TODOFLOW_SIDECAR}.old*"
  RMDir "$INSTDIR"
  ClearErrors
!macroend
