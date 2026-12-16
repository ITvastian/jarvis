@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Trae los ultimos cambios de GitHub antes de arrancar
if exist .git (
  echo Buscando actualizaciones de JARVIS...
  git pull --ff-only
  if errorlevel 1 (
    echo.
    echo  [!] NO PUDE ACTUALIZAR JARVIS. Lee el mensaje de arriba y mandaselo a Claude.
    echo.
  )
) else (
  echo.
  echo  [!] Esta carpeta no es una copia de GitHub: JARVIS no se actualiza solo.
  echo      Para que se actualice, instalalo con: git clone https://github.com/ITvastian/jarvis.git
  echo.
)
if not exist .env copy .env.example .env >nul
rem Celular por cable USB: tunel + abre JARVIS en Chrome (ventana minimizada)
if exist "%~dp0..\..\..\JARVIS-celular.bat" (
  start "JARVIS - Celular" /min cmd /c "%~dp0..\..\..\JARVIS-celular.bat"
) else if exist "%~dp0celular.bat" (
  start "JARVIS - Celular" cmd /c "%~dp0celular.bat"
)
node server.js
pause
