#!/usr/bin/env node
// Herramientas propias de JARVIS para Claude Code (servidor MCP por stdio, sin dependencias).
// Claude Code lo arranca solo en las conversaciones de JARVIS. El envío real lo hace server.js,
// y antes de cada envío la página te pide AUTORIZAR o DENEGAR (ver confirmar.js).
'use strict';
const fs = require('fs');
const path = require('path');

const PUERTO = process.env.JARVIS_PUERTO || '7777';
const TOKEN = (() => { try { return fs.readFileSync(path.join(__dirname, '.jarvis-token'), 'utf8').trim(); } catch { return ''; } })();

const HERRAMIENTAS = [
  {
    name: 'enviar_correo',
    description: 'Envía un correo desde la cuenta del usuario, con archivos adjuntos opcionales (fotos, PDF, documentos). ' +
      'Los adjuntos son rutas ABSOLUTAS a archivos de la computadora; búscalas antes con Glob si hace falta. ' +
      'El usuario verá el correo completo en pantalla y debe autorizarlo antes de que salga.',
    inputSchema: {
      type: 'object',
      properties: {
        para: { type: 'array', items: { type: 'string' }, description: 'Direcciones de destino' },
        cc: { type: 'array', items: { type: 'string' }, description: 'Copia (opcional)' },
        asunto: { type: 'string' },
        cuerpo: { type: 'string', description: 'Texto del correo (texto plano)' },
        adjuntos: { type: 'array', items: { type: 'string' }, description: 'Rutas absolutas de archivos a adjuntar (opcional)' },
      },
      required: ['para', 'asunto', 'cuerpo'],
    },
  },
];

async function llamar(nombre, args) {
  if (nombre !== 'enviar_correo') throw new Error(`Herramienta desconocida: ${nombre}`);
  const r = await fetch(`http://127.0.0.1:${PUERTO}/interno/correo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Interno': TOKEN },
    body: JSON.stringify(args || {}),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `JARVIS respondió ${r.status}`);
  return d.mensaje || 'Correo enviado.';
}

// ---- protocolo MCP (JSON-RPC, un mensaje por línea) ----
function enviar(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }
async function manejar(m) {
  const { id, method, params } = m;
  if (id === undefined) return; // notificaciones
  try {
    if (method === 'initialize')
      return enviar({ jsonrpc: '2.0', id, result: {
        protocolVersion: (params && params.protocolVersion) || '2025-06-18',
        capabilities: { tools: {} }, serverInfo: { name: 'jarvis', version: '1.0.0' } } });
    if (method === 'ping') return enviar({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') return enviar({ jsonrpc: '2.0', id, result: { tools: HERRAMIENTAS } });
    if (method === 'tools/call') {
      try {
        const texto = await llamar(params.name, params.arguments);
        return enviar({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: texto }] } });
      } catch (e) {
        return enviar({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true } });
      }
    }
    enviar({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Método no soportado: ' + method } });
  } catch (e) {
    enviar({ jsonrpc: '2.0', id, error: { code: -32603, message: String(e.message || e) } });
  }
}
let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', d => {
  buf += d; let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const linea = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!linea) continue;
    let m; try { m = JSON.parse(linea); } catch { continue; }
    enCurso++; manejar(m).finally(() => { enCurso--; if (cerrado && !enCurso) process.exit(0); });
  }
});
// Al cerrarse la entrada, se espera a que terminen los envíos en curso antes de salir
let enCurso = 0, cerrado = false;
process.stdin.on('end', () => { cerrado = true; if (!enCurso) process.exit(0); });
