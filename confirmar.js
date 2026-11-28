#!/usr/bin/env node
// Hook PreToolUse de Claude Code: antes de una acción que cambia algo (enviar correo, ejecutar un comando,
// escribir un archivo…), pide AUTORIZAR / DENEGAR en la página de JARVIS. Sin tu clic, la acción no ocurre.
'use strict';
const fs = require('fs');
const path = require('path');

const PUERTO = process.env.JARVIS_PUERTO || '7777';
function decidir(permitido, motivo) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: permitido ? 'allow' : 'deny', permissionDecisionReason: motivo },
  }));
  process.exit(0);
}

let entrada = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => entrada += d);
process.stdin.on('end', async () => {
  let ev = {}; try { ev = JSON.parse(entrada); } catch {}
  let token = ''; try { token = fs.readFileSync(path.join(__dirname, '.jarvis-token'), 'utf8').trim(); } catch {}
  try {
    const r = await fetch(`http://127.0.0.1:${PUERTO}/interno/confirmar`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Interno': token },
      body: JSON.stringify({ herramienta: ev.tool_name, datos: ev.tool_input }),
      signal: AbortSignal.timeout(130000),
    });
    const d = await r.json();
    if (d.aprobado) decidir(true, 'Autorizado por el usuario en la pantalla de JARVIS.');
    decidir(false, d.motivo || 'El usuario no autorizó esta acción en la pantalla de JARVIS. No la intentes de otra forma; pregúntale qué quiere hacer.');
  } catch {
    decidir(false, 'No se pudo pedir autorización en la pantalla de JARVIS, así que la acción quedó bloqueada.');
  }
});
