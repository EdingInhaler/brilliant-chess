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

set "BC_PORT=%PORT%"
if "%BC_PORT%"=="" set "BC_PORT=3000"

echo Pruefe auf laufende alte Instanz auf Port %BC_PORT% ...
powershell -NoProfile -NonInteractive -Command "Get-NetTCPConnection -LocalPort %BC_PORT% -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { if ($_ -and $_ -ne $PID) { Write-Host ('Beende alten Server (PID ' + $_ + ')...'); Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue } }" >nul 2>nul
timeout /t 1 /nobreak >nul

echo Starte Brilliant Chess unter http://127.0.0.1:%BC_PORT% ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:%BC_PORT%"
node server.js
pause
