@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo   Google Maps Lead Puller - 1-Click Updater
echo ==================================================
echo.

:: Fast path: if this folder is a Git clone and Git is installed
if exist ".git" (
  where git >nul 2>&1
  if %errorlevel%==0 (
    echo [*] Updating via Git...
    git pull --ff-only
    if %errorlevel%==0 goto :done
    echo [!] Git pull failed, falling back to direct GitHub ZIP download...
  )
)

:: Zero-Git path: uses built-in Windows PowerShell to download & update in place
echo [*] Downloading latest version from GitHub...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$zip = Join-Path $env:TEMP 'gmaps-lead-puller-latest.zip';" ^
  "$tmp = Join-Path $env:TEMP 'gmaps-lead-puller-extract';" ^
  "if (Test-Path $tmp) { Remove-Item -Recurse -Force $tmp };" ^
  "Invoke-WebRequest -Uri 'https://github.com/superaminul/gmaps-lead-puller/archive/refs/heads/main.zip' -OutFile $zip;" ^
  "Expand-Archive -Path $zip -DestinationPath $tmp -Force;" ^
  "$src = Join-Path $tmp 'gmaps-lead-puller-main';" ^
  "$dest = (Get-Location).Path;" ^
  "Get-ChildItem -Path $src -Force | Where-Object { $_.Name -notin @('.git','.gitignore','tests','docs') } | ForEach-Object { Copy-Item -Path $_.FullName -Destination $dest -Recurse -Force };" ^
  "Remove-Item -Force $zip; Remove-Item -Recurse -Force $tmp;"

if %errorlevel% neq 0 (
  echo.
  echo [X] Update failed. Check your internet connection or download from:
  echo     https://github.com/superaminul/gmaps-lead-puller/releases/latest
  echo.
  pause
  exit /b 1
)

:done
echo.
echo [OK] Updated to the latest version!
echo.
echo Next step:
echo   1. Open chrome://extensions (or opera://extensions)
echo   2. Click the Reload (circular arrow) button on "Google Maps Lead Puller"
echo.
pause
