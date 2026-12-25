Option Explicit
Dim shell, fso, baseDir, exePath, cmd

Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

baseDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = baseDir & "\release\win-unpacked\FloatPad.exe"
shell.CurrentDirectory = baseDir

If fso.FileExists(exePath) Then
  shell.Run """" & exePath & """", 1, False
Else
  cmd = "cmd /c if exist """ & baseDir & "\out\main\index.js"" (npx electron .) else (pnpm run build && npx electron .)"
  shell.Run cmd, 0, False
End If
