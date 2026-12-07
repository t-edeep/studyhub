@echo off
title Push Fixed PS5 Remote Play Site to GitHub
cd /d "%~dp0"

echo ============================================================
echo   Pushing PS5 Remote Play to GitHub (NV24170/remote-play-larp)
echo ============================================================
echo.

git status >nul 2>&1
if errorlevel 1 (
    git init -b main
)

for /f "delims=" %%i in ('git config user.name') do set GIT_USER=%%i
if "%GIT_USER%"=="" (
    git config user.name "NV24170"
    git config user.email "NV24170@users.noreply.github.com"
)

git remote get-url origin >nul 2>&1
if errorlevel 1 (
    git remote add origin https://github.com/NV24170/remote-play-larp.git
) else (
    git remote set-url origin https://github.com/NV24170/remote-play-larp.git
)

git add -A
git diff --cached --quiet
if not errorlevel 1 (
    echo Everything is already committed.
) else (
    git commit -m "Fix PS5 streaming, iPad touch controls, zero-setup SQLite backend, and GitHub Pages deployment"
)

git branch -M main
echo.
echo Pushing to https://github.com/NV24170/remote-play-larp.git ...
echo (If a GitHub sign-in window pops up, sign in with your NV24170 GitHub account.)
echo.
git push -u origin main --force
if errorlevel 1 (
    echo.
    echo Push did not complete. Please make sure you sign in when prompted and try again.
) else (
    echo.
    echo ============================================================
    echo   SUCCESS! Pushed to GitHub!
    echo   Next: Go to https://github.com/NV24170/remote-play-larp/settings/pages
    echo   and set Source to "GitHub Actions".
    echo   Your site will be live at:
    echo   https://nv24170.github.io/remote-play-larp/
    echo ============================================================
)
pause
