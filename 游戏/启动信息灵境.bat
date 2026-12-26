@echo off
setlocal
set "GAME=%~dp0"
set "URL="
for /f "usebackq delims=" %%u in (`powershell -NoProfile -Command "([uri]('%GAME%index.html')).AbsoluteUri"`) do set "URL=%%u"

set "EDGE="
set "P1=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
set "P2=C:\Program Files\Microsoft\Edge\Application\msedge.exe"
set "P3=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
set "P4=C:\Program Files\Google\Chrome\Application\chrome.exe"
if exist "%P1%" set "EDGE=%P1%"
if not defined EDGE if exist "%P2%" set "EDGE=%P2%"
if not defined EDGE if exist "%P3%" set "EDGE=%P3%"
if not defined EDGE if exist "%P4%" set "EDGE=%P4%"
if not defined EDGE set "EDGE=%P1%"

start "" "%EDGE%" --app="%URL%" --window-size=1440,900 --user-data-dir="%LOCALAPPDATA%\XinLingJing\Client" --no-first-run --no-default-browser-check --allow-file-access-from-files --autoplay-policy=no-user-gesture-required
exit /b