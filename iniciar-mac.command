#!/bin/bash
cd "$(dirname "$0")"
# Trae los últimos cambios de GitHub antes de arrancar
if [ -d .git ]; then
  echo "Buscando actualizaciones de JARVIS..."
  git pull --ff-only || printf '\n [!] NO PUDE ACTUALIZAR JARVIS. Lee el mensaje de arriba y mándaselo a Claude.\n\n'
else
  printf '\n [!] Esta carpeta no es una copia de GitHub: JARVIS no se actualiza solo.\n     Para que se actualice, instálalo con: git clone https://github.com/ITvastian/jarvis.git\n\n'
fi
[ -f .env ] || cp .env.example .env
node server.js
