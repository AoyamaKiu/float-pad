Option Explicit
Dim shell, fso, baseDir, exePath, profileDir, electronArgs, cmd

Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = baseDir & "\release\win-unpacked\FloatPad.exe"
profileDir = baseDir & "\data\chromium-profile"
shell.CurrentDirectory = baseDir

If fso.FileExists(exePath) Then
  shell.Run """" & exePath & """", 1, False
Else
  If Not fso.FolderExists(baseDir & "\data") Then fso.CreateFolder(baseDir & "\data")
  If Not fso.FolderExists(profileDir) Then fso.CreateFolder(profileDir)
  electronArgs = "--no-sandbox ""--user-data-dir=" & profileDir & """ ."
  cmd = "cmd /c if exist """ & baseDir & "\out\main\index.js"" (npx electron " & electronArgs & ") else (pnpm run build && npx electron " & electronArgs & ")"
  shell.Run cmd, 0, False
End If
