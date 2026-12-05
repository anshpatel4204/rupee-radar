@echo off
rem Rupee Radar: local preview for development.
rem Double-click this file. It serves the folder on http://localhost:5500
rem and opens the sign-in page. Close this window to stop the server.
rem You don't need this for daily use: open the GitHub Pages link instead.

cd /d "%~dp0"
set PORT=5500
set URL=http://localhost:%PORT%/login.html

py --version >nul 2>&1
if %errorlevel%==0 (
  call :open
  py -m http.server %PORT%
  goto :eof
)

python --version >nul 2>&1
if %errorlevel%==0 (
  call :open
  python -m http.server %PORT%
  goto :eof
)

where npx >nul 2>&1
if %errorlevel%==0 (
  call :open
  npx --yes serve -l %PORT% .
  goto :eof
)

echo Could not find Python or Node.js.
echo Install one of them, or open this folder in VS Code and click "Go Live" (Live Server extension).
pause
goto :eof

:open
rem Open the browser after a short delay so the server is ready.
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start "" %URL%"
echo Rupee Radar running at %URL%
echo Close this window to stop.
exit /b
