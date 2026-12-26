@echo off
chcp 65001 >nul
setlocal
title XinLingJing Launcher
set "ROOT=%~dp0.."
set "PORT=8787"
set "URL=http://127.0.0.1:%PORT%/"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   [!] Node.js not found.
  echo   Please install Node.js LTS from https://nodejs.org and run this again.
  echo.
  pause
  exit /b 1
)

rem ---- check if the server is already running ----
powershell -NoProfile -Command "try{(New-Object Net.Sockets.TcpClient).Connect('127.0.0.1',%PORT%);exit 0}catch{exit 1}" >nul 2>nul
if not errorlevel 1 goto OPEN

echo Starting server ...
start "XinLingJing Server - keep this window open" /min node "%ROOT%\server.js"
timeout /t 2 /nobreak >nul

:OPEN
set "EDGE=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=C:\Program Files\Microsoft\Edge\Application\msedge.exe"
set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
set "PROFILE=%LOCALAPPDATA%\XinLingJing\Client"

if exist "%EDGE%" (
  start "" "%EDGE%" --app=%URL% --window-size=1440,900 --user-data-dir="%PROFILE%" --autoplay-policy=no-user-gesture-required --no-first-run
  exit /b 0
)
if exist "%CHROME%" (
  start "" "%CHROME%" --app=%URL% --window-size=1440,900 --user-data-dir="%PROFILE%" --autoplay-policy=no-user-gesture-required --no-first-run
  exit /b 0
)
start "" "%URL%"
exit /b 0