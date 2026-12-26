@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

if exist "%~dp0release\win-unpacked\FloatPad.exe" (
  start "" "%~dp0release\win-unpacked\FloatPad.exe"
  exit /b 0
)

if not exist "%~dp0out\main\index.js" (
  call pnpm run build
  if errorlevel 1 (
    echo [FloatPad] 构建失败，请检查上方错误信息。
    pause
    exit /b 1
  )
)

set "PROFILE_DIR=%~dp0data\chromium-profile"
if not exist "%PROFILE_DIR%" mkdir "%PROFILE_DIR%"
start "" /b npx electron --no-sandbox "--user-data-dir=%PROFILE_DIR%" .
exit /b 0
