#!/bin/bash
cd "$(dirname "$0")"
# Si es una copia del repositorio, trae los últimos cambios antes de arrancar
[ -d .git ] && git pull --ff-only --quiet || true
[ -f .env ] || cp .env.example .env
node server.js
