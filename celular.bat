@echo off
chcp 65001 >nul
rem JARVIS - Celular por cable USB: tunel adb + abre JARVIS en Chrome del celular
setlocal
set "ADB=adb"
set "ADB_WINGET=%LOCALAPPDATA%\Microsoft\WinGet\Packages\Google.PlatformTools_Microsoft.Winget.Source_8wekyb3d8bbwe\platform-tools\adb.exe"
if exist "%ADB_WINGET%" set "ADB=%ADB_WINGET%"
set "PUERTO=7777"

"%ADB%" version >nul 2>&1
if errorlevel 1 (
  echo  [!] No encuentro adb. Instalalo con:  winget install Google.PlatformTools
  goto fin
)

echo Esperando el celular por USB (desbloquealo y acepta "Permitir depuracion USB")...
"%ADB%" start-server >nul 2>&1
"%ADB%" wait-for-device
for /f "delims=" %%s in ('"%ADB%" get-state 2^>nul') set "ESTADO=%%s"
if /i not "%ESTADO%"=="device" (
  echo  [!] El celular aparece como "%ESTADO%". Mira la pantalla del celular y autoriza la depuracion USB.
  "%ADB%" devices
  goto fin
)

rem Esperar a que el servidor de JARVIS este escuchando en la PC
:espera
powershell -NoProfile -Command "try{(New-Object Net.Sockets.TcpClient('127.0.0.1',%PUERTO%)).Close();exit 0}catch{exit 1}" >nul 2>&1
if errorlevel 1 ( timeout /t 1 >nul & goto espera )

"%ADB%" reverse tcp:%PUERTO% tcp:%PUERTO%
if errorlevel 1 ( echo  [!] No pude crear el tunel. & goto fin )
echo Tunel listo:
"%ADB%" reverse --list
"%ADB%" shell input keyevent KEYCODE_WAKEUP
"%ADB%" shell am start -a android.intent.action.VIEW -d "http://localhost:%PUERTO%" com.android.chrome
echo JARVIS abierto en el celular.
:fin
echo.
echo (Podes cerrar esta ventana; el tunel sigue mientras el cable este conectado)
pause
