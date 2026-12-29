@echo off
chcp 65001 >nul
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [Fehler] Node.js wurde nicht gefunden. Bitte Node.js 20+ installieren.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installiere Abhaengigkeiten...
  call npm install
)

echo Starte Brilliant Chess unter http://127.0.0.1:3000 ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:3000"
node server.js
pause
