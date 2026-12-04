; OmniBeam for Windows, added to the installer (electron-builder nsis.include):
;  - right-click files in File Explorer: "Send with OmniBeam" (Windows 11: under "Show more options")
;  - right-click files, Send to, OmniBeam (all selected files at once)
; main.js handleArgs gets the files (--send-files "<path>") and hands them to the page.
!macro customInstall
  WriteRegStr HKCU "Software\Classes\*\shell\OmniBeam" "" "Send with OmniBeam"
  WriteRegStr HKCU "Software\Classes\*\shell\OmniBeam" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr HKCU "Software\Classes\*\shell\OmniBeam" "MultiSelectModel" "Player"
  WriteRegStr HKCU "Software\Classes\*\shell\OmniBeam\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --send-files "%1"'
  CreateShortCut "$APPDATA\Microsoft\Windows\SendTo\OmniBeam.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "--send-files" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
!macroend

!macro customUnInstall
  DeleteRegKey HKCU "Software\Classes\*\shell\OmniBeam"
  Delete "$APPDATA\Microsoft\Windows\SendTo\OmniBeam.lnk"
!macroend
