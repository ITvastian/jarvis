// Envío de correo por SMTP con TLS (sin dependencias). Pensado para Gmail con "contraseña de aplicación".
'use strict';
const tls = require('tls');
const fs = require('fs');
const path = require('path');
const os = require('os');

const TIPOS = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic',
  '.pdf': 'application/pdf', '.txt': 'text/plain', '.csv': 'text/csv', '.zip': 'application/zip',
  '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
};
const MAX_ADJUNTOS = 24 * 1024 * 1024; // Gmail acepta ~25 MB por correo

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const enLineas = s => s.replace(/.{1,76}/g, '$&\r\n');
const encabezado = s => /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`;
const valido = c => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(c);

function expandir(ruta) {
  let r = String(ruta || '').trim().replace(/^["']|["']$/g, '');
  if (r.startsWith('~')) r = path.join(os.homedir(), r.slice(1));
  return path.resolve(r);
}

// Revisa el pedido y devuelve un resumen legible (también lo usa la pantalla de autorización)
function prepararCorreo(a) {
  const para = [].concat(a.para || []).map(s => String(s).trim()).filter(Boolean);
  const cc = [].concat(a.cc || []).map(s => String(s).trim()).filter(Boolean);
  if (!para.length) throw new Error('Falta el destinatario.');
  for (const c of [...para, ...cc]) if (!valido(c)) throw new Error(`Dirección inválida: ${c}`);
  const adjuntos = [].concat(a.adjuntos || []).filter(Boolean).map(r => {
    const ruta = expandir(r);
    let st; try { st = fs.statSync(ruta); } catch { throw new Error(`No encuentro el archivo: ${ruta}`); }
    if (!st.isFile()) throw new Error(`No es un archivo: ${ruta}`);
    return { ruta, nombre: path.basename(ruta), tam: st.size };
  });
  const total = adjuntos.reduce((s, x) => s + x.tam, 0);
  if (total > MAX_ADJUNTOS) throw new Error(`Los adjuntos pesan ${(total / 1048576).toFixed(1)} MB; el máximo es 24 MB.`);
  return { para, cc, asunto: String(a.asunto || '(sin asunto)'), cuerpo: String(a.cuerpo || ''), adjuntos };
}

function armarMensaje(de, c) {
  const limite = 'jarvis-' + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const dominio = de.split('@')[1] || 'jarvis.local';
  const h = [
    `From: ${de}`, `To: ${c.para.join(', ')}`, ...(c.cc.length ? [`Cc: ${c.cc.join(', ')}`] : []),
    `Subject: ${encabezado(c.asunto)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${Date.now()}.${Math.random().toString(36).slice(2)}@${dominio}>`, 'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${limite}"`,
  ];
  let m = h.join('\r\n') + '\r\n\r\n';
  m += `--${limite}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n` + enLineas(b64(c.cuerpo));
  for (const a of c.adjuntos) {
    const tipo = TIPOS[path.extname(a.nombre).toLowerCase()] || 'application/octet-stream';
    const n = encodeURIComponent(a.nombre);
    m += `--${limite}\r\nContent-Type: ${tipo}; name="${encabezado(a.nombre)}"\r\nContent-Transfer-Encoding: base64\r\n` +
      `Content-Disposition: attachment; filename*=UTF-8''${n}\r\n\r\n` + enLineas(fs.readFileSync(a.ruta).toString('base64'));
  }
  return m + `--${limite}--\r\n`;
}

// Cliente SMTP mínimo: TLS directo (puerto 465)
function enviarSMTP({ host, puerto, usuario, clave, tlsExtra }, c) {
  return new Promise((ok, mal) => {
    const s = tls.connect({ host, port: puerto, servername: host, ...(tlsExtra || {}) });
    s.setEncoding('utf8'); s.setTimeout(60000, () => { s.destroy(); mal(new Error('El servidor de correo no respondió.')); });
    let buf = '', esperando = null;
    s.on('data', d => {
      buf += d;
      const lineas = buf.split('\r\n');
      for (let i = 0; i < lineas.length - 1; i++) if (/^\d{3} /.test(lineas[i])) {
        const resp = lineas.slice(0, i + 1).join('\n'); buf = lineas.slice(i + 1).join('\r\n');
        if (esperando) { const e = esperando; esperando = null; e(resp); }
        return;
      }
    });
    s.on('error', e => mal(new Error('Conexión con el servidor de correo: ' + e.message)));
    const leer = () => new Promise(r => { esperando = r; });
    const paso = async (cmd, codigo) => {
      if (cmd !== null) s.write(cmd + '\r\n');
      const r = await leer();
      if (!r.startsWith(String(codigo))) {
        const t = r.split('\n').pop();
        throw new Error(/535|534/.test(r) ? 'Gmail rechazó el usuario o la contraseña de aplicación (CORREO_USUARIO / CORREO_CLAVE_APP).' : 'El servidor de correo respondió: ' + t);
      }
      return r;
    };
    (async () => {
      await paso(null, 220);
      await paso('EHLO jarvis.local', 250);
      await paso('AUTH LOGIN', 334);
      await paso(b64(usuario), 334);
      await paso(b64(clave), 235);
      await paso(`MAIL FROM:<${usuario}>`, 250);
      for (const r of [...c.para, ...c.cc]) await paso(`RCPT TO:<${r}>`, 250);
      await paso('DATA', 354);
      // Puntos al inicio de línea se duplican (RFC 5321)
      await paso(armarMensaje(usuario, c).replace(/\r\n\./g, '\r\n..') + '\r\n.', 250);
      s.write('QUIT\r\n'); s.end();
      ok();
    })().catch(e => { s.destroy(); mal(e); });
  });
}

module.exports = { prepararCorreo, enviarSMTP, armarMensaje };
