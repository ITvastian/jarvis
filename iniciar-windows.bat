@echo off
cd /d "%~dp0"
rem Si es una copia del repositorio, trae los ultimos cambios antes de arrancar
if exist .git git pull --ff-only --quiet
if not exist .env copy .env.example .env >nul
node server.js
pause
