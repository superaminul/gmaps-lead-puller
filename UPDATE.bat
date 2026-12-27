@echo off
echo ============================================
echo   Google Maps Lead Puller - Auto Updater
echo ============================================
echo.
git pull --ff-only
if %errorlevel% neq 0 (
  echo.
  echo [!] Update failed. Make sure Git is installed and you cloned this repo.
  pause
  exit /b 1
)
echo.
echo [OK] Updated to the latest version!
echo Now open chrome://extensions or opera://extensions and click Reload on "Google Maps Lead Puller".
echo.
pause
