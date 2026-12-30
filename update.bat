@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist ".git" (
  echo [Hinweis] Kein Git-Repository gefunden. Bitte einmalig per Git klonen oder verbinden.
  pause
  exit /b 1
)

echo Lade neueste Version von GitHub...
git pull
if errorlevel 1 (
  echo [Fehler] git pull fehlgeschlagen.
  pause
  exit /b 1
)

echo Pruefe Abhaengigkeiten...
call npm install

echo.
echo Aktueller Stand:
git log -1 --oneline
echo.
echo Update abgeschlossen! Starte Brilliant Chess danach mit start.bat (alter Server wird automatisch beendet).
pause
