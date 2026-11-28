# JARVIS

Asistente personal por voz con estilo HUD. La página vive en GitHub Pages
(https://itvastian.github.io/jarvis/) y el "cerebro" corre en tu PC: un pequeño
servidor (`server.js`, sin dependencias) que le pasa tus órdenes a **Claude Code**.

## Cómo se prende

Necesitas **Node.js 18+**, **Git** y **Claude Code** instalados, con la sesión de Claude Code ya iniciada.

```
git clone https://github.com/ITvastian/jarvis.git
```

Luego doble clic en `iniciar-windows.bat` (Windows) o `iniciar-mac.command` (Mac).
Cada vez que arranca trae los últimos cambios del repositorio, crea `.env` si no existe y
abre la página de GitHub ya enlazada con tu PC. Deja abierta la ventana negra: si la cierras, JARVIS se apaga.

## Seguridad

- El servidor solo escucha en `localhost`.
- La página de GitHub solo puede usarlo con la **llave de enlace** (`.jarvis-token`), que se crea
  sola en tu PC y nunca se sube al repositorio. Lo mismo pasa con `.env`.
- Claude Code solo puede usar sin preguntar las herramientas listadas en `JARVIS_HERRAMIENTAS` (`.env`).
  Por defecto: solo leer archivos y buscar en la web.

## Archivos

- `docs/index.html`: la página (GitHub Pages publica la carpeta `docs/`).
- `server.js`: servidor local (Claude Code, voz opcional de ElevenLabs, datos del sistema).
- `.env.example`: configuración; se copia a `.env`.
