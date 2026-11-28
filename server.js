// JARVIS local — servidor sin dependencias (Node 18+)
// Escucha solo en tu computadora (127.0.0.1). La llave de ElevenLabs se lee de .env y nunca se envía al navegador.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

// ---------- .env ----------
function cargarEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const linea of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = linea.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m || linea.trim().startsWith('#')) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
cargarEnv(path.join(__dirname, '.env'));

const E = process.env;
const PUERTO = parseInt(E.JARVIS_PUERTO || '7777', 10);
const NOMBRE = E.JARVIS_NOMBRE || 'JARVIS';
const IDIOMA = E.JARVIS_IDIOMA || 'es-AR';
const ELEVEN_KEY = E.ELEVENLABS_API_KEY || '';
const VOZ = E.ELEVENLABS_VOICE_ID || 'JBFqnCBsd6RMkjVDRZzb';
const MODELO_VOZ = E.ELEVENLABS_MODEL || 'eleven_flash_v2_5';
const STT = (E.JARVIS_ESCUCHA || 'navegador').toLowerCase(); // navegador | elevenlabs
// Voz: navegador (gratis, la de Chrome) | elevenlabs. Si no se indica: ElevenLabs si hay llave, si no, navegador.
const VOZ_TIPO = (E.JARVIS_VOZ || (ELEVEN_KEY ? 'elevenlabs' : 'navegador')).toLowerCase();
const VOZ_NAV = E.JARVIS_VOZ_NAVEGADOR || '';
// Si "claude" no está en el PATH, se busca donde lo deja el instalador oficial (~/.local/bin) o npm.
function buscarClaude() {
  if (E.CLAUDE_BIN && E.CLAUDE_BIN !== 'claude') return E.CLAUDE_BIN;
  const win = process.platform === 'win32';
  const candidatos = win
    ? [path.join(os.homedir(), '.local', 'bin', 'claude.exe'), path.join(E.APPDATA || '', 'npm', 'claude.cmd')]
    : [path.join(os.homedir(), '.local', 'bin', 'claude'), path.join(os.homedir(), '.claude', 'local', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
  return candidatos.find(c => c && fs.existsSync(c)) || 'claude';
}
const CLAUDE_BIN = buscarClaude();
const CARPETA = E.JARVIS_CARPETA || os.homedir();
const TIEMPO_MAX = parseInt(E.JARVIS_TIEMPO_MAX || '240', 10) * 1000;
// Herramientas que Claude Code puede usar SIN preguntarte. Por defecto: solo lectura.
const HERRAMIENTAS = (E.JARVIS_HERRAMIENTAS || 'Read,Glob,Grep,WebSearch,WebFetch')
  .split(',').map(s => s.trim()).filter(Boolean);

const SISTEMA = [
  `Eres ${NOMBRE}, el asistente personal por voz del usuario. Respondes en español, breve y natural, como si hablaras:`,
  'sin markdown, sin listas con viñetas, sin tablas, sin emojis ni bloques de código, salvo que te lo pidan.',
  'Puedes usar tus herramientas y conectores (correo, calendario, archivos, comandos) cuando estén permitidos.',
  'Antes de cualquier acción que cambie algo o salga de la computadora (enviar o borrar correos, crear o mover eventos,',
  'ejecutar comandos que modifiquen archivos, abrir o cerrar aplicaciones), di exactamente qué vas a hacer y pide',
  'confirmación; actúa solo cuando el usuario confirme en su siguiente mensaje.',
  'Si una herramienta no está permitida, dilo en una frase y explica qué permiso haría falta.',
].join(' ');

// ---------- utilidades ----------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ORIGENES = new Set([`http://localhost:${PUERTO}`, `http://127.0.0.1:${PUERTO}`]);
const HOSTS = new Set([`localhost:${PUERTO}`, `127.0.0.1:${PUERTO}`]);
// Página publicada en GitHub Pages: puede hablar con este servidor solo si trae la llave de enlace.
const PAGINA = (E.JARVIS_PAGINA || 'https://itvastian.github.io/jarvis/').trim();
const ORIGEN_PAGINA = (() => { try { return PAGINA ? new URL(PAGINA).origin : ''; } catch { return ''; } })();
const ARCHIVO_TOKEN = path.join(__dirname, '.jarvis-token');
const TOKEN = (() => {
  try { const t = fs.readFileSync(ARCHIVO_TOKEN, 'utf8').trim(); if (t.length >= 32) return t; } catch {}
  const t = require('crypto').randomBytes(24).toString('hex');
  try { fs.writeFileSync(ARCHIVO_TOKEN, t, { mode: 0o600 }); } catch {}
  return t;
})();
// ---------- Login con Google (solo nombre, correo y foto) ----------
const GOOGLE_CLIENT_ID = (E.GOOGLE_CLIENT_ID || '').trim();
const CORREOS = (E.JARVIS_CORREOS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const LOGIN_ACTIVO = !!GOOGLE_CLIENT_ID;
const SESION_HORAS = parseFloat(E.JARVIS_SESION_HORAS || '72');
const cripto = require('crypto');
let clavesCache = { claves: [], vence: 0 };
async function clavesGoogle(forzar) {
  if (!forzar && Date.now() < clavesCache.vence) return clavesCache.claves;
  const r = await fetch('https://www.googleapis.com/oauth2/v3/certs');
  if (!r.ok) throw new Error('No pude contactar a Google para verificar el login.');
  const j = await r.json();
  const m = /max-age=(\d+)/.exec(r.headers.get('cache-control') || '');
  clavesCache = { claves: j.keys || [], vence: Date.now() + (m ? +m[1] * 1000 : 3600e3) };
  return clavesCache.claves;
}
async function verificarGoogle(credencial) {
  const partes = String(credencial || '').split('.');
  if (partes.length !== 3) throw new Error('Credencial de Google inválida.');
  const [h, p, s] = partes;
  const cab = JSON.parse(Buffer.from(h, 'base64url').toString('utf8'));
  const dat = JSON.parse(Buffer.from(p, 'base64url').toString('utf8'));
  if (cab.alg !== 'RS256') throw new Error('Firma de Google no reconocida.');
  let jwk = (await clavesGoogle()).find(k => k.kid === cab.kid);
  if (!jwk) jwk = (await clavesGoogle(true)).find(k => k.kid === cab.kid);
  if (!jwk) throw new Error('Firma de Google no reconocida.');
  const ok = cripto.verify('RSA-SHA256', Buffer.from(`${h}.${p}`), cripto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
  if (!ok) throw new Error('La firma de Google no es válida.');
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(dat.iss)) throw new Error('Emisor inválido.');
  if (dat.aud !== GOOGLE_CLIENT_ID) throw new Error('Esta credencial es de otra aplicación.');
  if (!dat.exp || dat.exp * 1000 < Date.now() - 60e3) throw new Error('La credencial de Google venció; vuelve a intentar.');
  if (!dat.email || dat.email_verified === false) throw new Error('Tu cuenta de Google no tiene un correo verificado.');
  if (!CORREOS.length) throw new Error(`Falta autorizar tu correo: agrega JARVIS_CORREOS=${dat.email} en el archivo .env y reinicia JARVIS.`);
  if (!CORREOS.includes(dat.email.toLowerCase())) throw new Error(`Acceso denegado para ${dat.email}.`);
  return dat;
}
// Sesión firmada (sobrevive a reinicios; se invalida si cambias la llave de enlace)
function firmarSesion(email, exp) {
  const cuerpo = Buffer.from(JSON.stringify({ e: email, x: exp })).toString('base64url');
  return `${cuerpo}.${cripto.createHmac('sha256', TOKEN + '|sesion').update(cuerpo).digest('base64url')}`;
}
function sesionValida(s) {
  const [cuerpo, firma] = String(s || '').split('.');
  if (!cuerpo || !firma) return false;
  const esperada = cripto.createHmac('sha256', TOKEN + '|sesion').update(cuerpo).digest('base64url');
  if (firma.length !== esperada.length || !cripto.timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))) return false;
  try { const d = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8')); return d.x > Date.now() && CORREOS.includes(String(d.e).toLowerCase()); }
  catch { return false; }
}

function tokenValido(t) {
  const a = Buffer.from(String(t || '')), b = Buffer.from(TOKEN);
  return a.length === b.length && require('crypto').timingSafeEqual(a, b);
}

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}
function leerCuerpo(req, max = 25 * 1024 * 1024) {
  return new Promise((ok, mal) => {
    const partes = []; let n = 0;
    req.on('data', c => { n += c.length; if (n > max) { mal(new Error('demasiado grande')); req.destroy(); } else partes.push(c); });
    req.on('end', () => ok(Buffer.concat(partes)));
    req.on('error', mal);
  });
}
function q(a) { return process.platform === 'win32' ? `"${String(a).replace(/"/g, '\\"')}"` : a; }

function correr(cmd, args, { entrada, cwd, tiempo = 30000 } = {}) {
  return new Promise(ok => {
    let out = '', err = '', listo = false;
    let p;
    try {
      p = spawn(process.platform === 'win32' ? q(cmd) : cmd, process.platform === 'win32' ? args.map(q) : args,
        { cwd, shell: process.platform === 'win32', env: process.env, windowsHide: true });
    } catch (e) { return ok({ code: -1, out: '', err: String(e) }); }
    const t = setTimeout(() => { if (!listo) { p.kill(); err += '\n[tiempo agotado]'; } }, tiempo);
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => err += d);
    p.on('error', e => { err += String(e); });
    p.on('close', code => { listo = true; clearTimeout(t); ok({ code, out, err }); });
    if (entrada != null) p.stdin.end(entrada); else p.stdin.end();
  });
}

// ---------- Claude Code ----------
let versionClaude = null;
async function revisarClaude() {
  const r = await correr(CLAUDE_BIN, ['--version'], { tiempo: 15000 });
  versionClaude = r.code === 0 ? r.out.trim() : null;
  return versionClaude;
}

function textoDe(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter(b => b && b.type === 'text').map(b => b.text).join(' ');
  return '';
}

// Lee los chats guardados por Claude Code en ~/.claude/projects/*/*.jsonl (solo los primeros KB de cada uno)
let cacheSesiones = new Map();
function listarSesiones() {
  const base = path.join(E.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
  const lista = [];
  if (!fs.existsSync(base)) return lista;
  for (const dir of fs.readdirSync(base)) {
    const d = path.join(base, dir);
    let archivos = [];
    try { archivos = fs.readdirSync(d).filter(f => f.endsWith('.jsonl')); } catch { continue; }
    for (const f of archivos) {
      const id = f.slice(0, -6);
      if (!UUID.test(id)) continue;
      const ruta = path.join(d, f);
      let st; try { st = fs.statSync(ruta); } catch { continue; }
      lista.push({ id, ruta, mtime: st.mtimeMs });
    }
  }
  lista.sort((a, b) => b.mtime - a.mtime);
  const top = lista.slice(0, 40).map(s => {
    let titulo = '', cwd = '';
    try {
      const fd = fs.openSync(s.ruta, 'r');
      const buf = Buffer.alloc(96 * 1024);
      const n = fs.readSync(fd, buf, 0, buf.length, 0); fs.closeSync(fd);
      for (const l of buf.slice(0, n).toString('utf8').split('\n')) {
        if (!l.trim()) continue;
        let o; try { o = JSON.parse(l); } catch { continue; }
        if (o.type === 'summary' && o.summary && !titulo) titulo = o.summary;
        if (!cwd && o.cwd) cwd = o.cwd;
        if (!titulo && o.type === 'user' && o.message) {
          const t = textoDe(o.message.content).trim();
          if (t && !t.startsWith('<') && !t.startsWith('Caveat')) titulo = t;
        }
        if (titulo && cwd) break;
      }
    } catch {}
    const r = { id: s.id, titulo: (titulo || 'Sin título').replace(/\s+/g, ' ').slice(0, 90), carpeta: cwd, fecha: new Date(s.mtime).toISOString() };
    cacheSesiones.set(s.id, r);
    return r;
  });
  return top;
}

async function preguntarAClaude(texto, sesionId) {
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', SISTEMA];
  if (HERRAMIENTAS.length) args.push('--allowedTools', HERRAMIENTAS.join(','));
  let cwd = CARPETA;
  if (sesionId) {
    if (!UUID.test(sesionId)) throw new Error('id de sesión inválido');
    args.push('--resume', sesionId);
    if (!cacheSesiones.has(sesionId)) listarSesiones();
    const s = cacheSesiones.get(sesionId);
    if (s && s.carpeta && fs.existsSync(s.carpeta)) cwd = s.carpeta; // Claude Code guarda cada chat por carpeta
  }
  if (!fs.existsSync(cwd)) cwd = os.homedir();
  // El texto va por stdin, nunca como argumento de la línea de comandos.
  const r = await correr(CLAUDE_BIN, args, { entrada: texto, cwd, tiempo: TIEMPO_MAX });
  const crudo = r.out.trim();
  let o = null;
  try { o = JSON.parse(crudo); } catch {
    const ult = crudo.split('\n').filter(Boolean).pop();
    try { o = JSON.parse(ult); } catch {}
  }
  if (!o) {
    if (/no se reconoce|not recognized|ENOENT|not found/i.test(r.err))
      throw new Error('No encuentro Claude Code en esta PC. Instálalo en PowerShell con: irm https://claude.ai/install.ps1 | iex — luego inicia sesión una vez escribiendo claude, y reinicia JARVIS.');
    throw new Error((r.err || crudo || 'Claude Code no respondió').slice(0, 600));
  }
  if (Array.isArray(o)) o = o.filter(x => x.type === 'result').pop() || {};
  return {
    respuesta: o.result || (o.is_error ? 'Hubo un error en Claude Code.' : ''),
    sesionId: o.session_id || sesionId || null,
    error: !!o.is_error,
    denegados: (o.permission_denials || []).map(d => d.tool_name).filter(Boolean),
  };
}

// ---------- ElevenLabs ----------
async function hablar(texto, res) {
  if (!ELEVEN_KEY) return json(res, 400, { error: 'Falta ELEVENLABS_API_KEY en el archivo .env' });
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(VOZ)}?output_format=mp3_44100_128`;
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'xi-api-key': ELEVEN_KEY, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({ text: texto.slice(0, 4500), model_id: MODELO_VOZ, voice_settings: { stability: 0.45, similarity_boost: 0.8 } }),
  });
  if (!r.ok) return json(res, 502, { error: `ElevenLabs respondió ${r.status}: ${(await r.text()).slice(0, 300)}` });
  res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' });
  res.end(Buffer.from(await r.arrayBuffer()));
}

async function transcribir(audio, tipo, res) {
  if (!ELEVEN_KEY) return json(res, 400, { error: 'Falta ELEVENLABS_API_KEY en el archivo .env' });
  const fd = new FormData();
  fd.append('model_id', E.ELEVENLABS_STT_MODEL || 'scribe_v1');
  fd.append('language_code', IDIOMA.slice(0, 2));
  fd.append('file', new Blob([audio], { type: tipo || 'audio/webm' }), 'voz.webm');
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': ELEVEN_KEY }, body: fd });
  if (!r.ok) return json(res, 502, { error: `ElevenLabs respondió ${r.status}: ${(await r.text()).slice(0, 300)}` });
  const o = await r.json();
  json(res, 200, { texto: (o.text || '').trim() });
}

// ---------- sistema ----------
let cpuPrev = os.cpus();
function usoCpu() {
  const ahora = os.cpus();
  let idle = 0, total = 0;
  ahora.forEach((c, i) => {
    const p = cpuPrev[i] ? cpuPrev[i].times : { user: 0, nice: 0, sys: 0, idle: 0, irq: 0 };
    const t = c.times;
    const dt = (t.user - p.user) + (t.nice - p.nice) + (t.sys - p.sys) + (t.idle - p.idle) + (t.irq - p.irq);
    idle += t.idle - p.idle; total += dt;
  });
  cpuPrev = ahora;
  return total > 0 ? Math.round(100 * (1 - idle / total)) : 0;
}
function discos() {
  try {
    if (!fs.statfsSync) return null;
    const s = fs.statfsSync(process.platform === 'win32' ? 'C:\\' : '/');
    return { total: s.blocks * s.bsize, libre: s.bavail * s.bsize };
  } catch { return null; }
}

// ---------- servidor ----------
const PUBLICO = path.join(__dirname, 'docs');
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

const servidor = http.createServer(async (req, res) => {
  try {
    // Solo peticiones hechas a localhost y desde esta misma página (evita que otra web use tu JARVIS).
    if (!HOSTS.has(req.headers.host || '')) { res.writeHead(403); return res.end('Host no permitido'); }
    const url = new URL(req.url, `http://${req.headers.host}`);
    // Botón "Enlazar" de la página de GitHub: el navegador viene aquí y se le devuelve a TU página con la llave.
    // La llave solo viaja dentro de una redirección hacia tu propia página; ninguna otra web puede leerla.
    if (req.method === 'GET' && url.pathname === '/enlazar' && ORIGEN_PAGINA) {
      if ((req.headers['sec-fetch-mode'] || 'navigate') !== 'navigate') { res.writeHead(403); return res.end(); }
      res.writeHead(302, { Location: `${PAGINA}#jarvis=${PUERTO},${TOKEN}`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
      return res.end();
    }
    if (url.pathname.startsWith('/api/')) {
      const origen = req.headers.origin || '';
      if (ORIGEN_PAGINA && origen === ORIGEN_PAGINA) {
        // Desde GitHub Pages: CORS solo para ese origen + llave de enlace obligatoria
        res.setHeader('Access-Control-Allow-Origin', origen);
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'Access-Control-Allow-Methods': 'GET, POST',
            'Access-Control-Allow-Headers': 'Content-Type, X-Jarvis-Token, X-Jarvis-Sesion',
            'Access-Control-Allow-Private-Network': 'true',
            'Access-Control-Max-Age': '600',
          });
          return res.end();
        }
        if (!tokenValido(req.headers['x-jarvis-token']))
          return json(res, 401, { error: 'llave de enlace', detalle: 'Abre la página con el enlace que muestra la ventana de JARVIS al arrancar.' });
      } else {
        // Desde http://localhost: misma página servida por este servidor
        if (req.method !== 'GET' && !ORIGENES.has(origen)) return json(res, 403, { error: 'Origen no permitido' });
        if (origen && !ORIGENES.has(origen)) return json(res, 403, { error: 'Origen no permitido' });
        if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
          return json(res, 403, { error: 'Origen no permitido' });
      }

      // ---- Login con Google ----
      if (req.method === 'GET' && url.pathname === '/api/ping')
        return json(res, 200, { nombre: NOMBRE, login: LOGIN_ACTIVO, clientId: GOOGLE_CLIENT_ID, correosConfigurados: CORREOS.length > 0 });
      if (req.method === 'POST' && url.pathname === '/api/login') {
        if (!LOGIN_ACTIVO) return json(res, 400, { error: 'El login con Google no está configurado (GOOGLE_CLIENT_ID en .env).' });
        const { credential } = JSON.parse((await leerCuerpo(req, 20000)).toString('utf8') || '{}');
        try {
          const p = await verificarGoogle(credential);
          const exp = Date.now() + SESION_HORAS * 3600e3;
          return json(res, 200, { sesion: firmarSesion(p.email, exp), expira: exp, email: p.email, nombre: p.given_name || p.name || p.email, foto: p.picture || '' });
        } catch (e) { return json(res, 403, { error: e.message }); }
      }
      if (LOGIN_ACTIVO && !sesionValida(req.headers['x-jarvis-sesion']))
        return json(res, 401, { error: 'sesion', detalle: 'Inicia sesión con tu cuenta de Google.' });
    }

    if (req.method === 'GET' && url.pathname === '/api/estado') {
      if (versionClaude === null) await revisarClaude();
      return json(res, 200, {
        nombre: NOMBRE, idioma: IDIOMA, escucha: STT,
        claude: { ok: !!versionClaude, version: versionClaude },
        // la llave nunca sale del servidor
        voz: { tipo: VOZ_TIPO, ok: VOZ_TIPO === 'navegador' || !!ELEVEN_KEY, vozId: VOZ, modelo: MODELO_VOZ, nombreNavegador: VOZ_NAV },
        herramientas: HERRAMIENTAS, carpeta: CARPETA,
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/sistema') {
      const d = discos();
      return json(res, 200, {
        cpu: usoCpu(), memTotal: os.totalmem(), memLibre: os.freemem(), uptime: os.uptime(),
        equipo: os.hostname(), so: `${os.type()} ${os.release()}`, disco: d,
      });
    }
    if (req.method === 'GET' && url.pathname === '/api/sesiones') return json(res, 200, { sesiones: listarSesiones() });
    if (req.method === 'GET' && url.pathname === '/api/conectores') {
      const r = await correr(CLAUDE_BIN, ['mcp', 'list'], { tiempo: 45000, cwd: CARPETA });
      const lineas = (r.out || r.err).split('\n').map(s => s.trim()).filter(l => l && !/^checking/i.test(l));
      return json(res, 200, { lineas });
    }
    if (req.method === 'POST' && url.pathname === '/api/preguntar') {
      const { texto, sesionId } = JSON.parse((await leerCuerpo(req, 200000)).toString('utf8') || '{}');
      if (!texto || typeof texto !== 'string') return json(res, 400, { error: 'Falta texto' });
      return json(res, 200, await preguntarAClaude(texto.slice(0, 20000), sesionId || null));
    }
    if (req.method === 'POST' && url.pathname === '/api/hablar') {
      const { texto } = JSON.parse((await leerCuerpo(req, 200000)).toString('utf8') || '{}');
      if (!texto) return json(res, 400, { error: 'Falta texto' });
      return await hablar(String(texto), res);
    }
    if (req.method === 'POST' && url.pathname === '/api/escuchar') {
      return await transcribir(await leerCuerpo(req), req.headers['content-type'], res);
    }

    // Archivos estáticos
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const archivo = path.resolve(PUBLICO, rel);
    if (!archivo.startsWith(PUBLICO + path.sep) || !fs.existsSync(archivo)) { res.writeHead(404); return res.end('No encontrado'); }
    res.writeHead(200, { 'Content-Type': TIPOS[path.extname(archivo)] || 'application/octet-stream' });
    fs.createReadStream(archivo).pipe(res);
  } catch (e) {
    json(res, 500, { error: String(e && e.message || e) });
  }
});

servidor.listen(PUERTO, '127.0.0.1', async () => {
  const url = `http://localhost:${PUERTO}`;
  console.log(`\n  ${NOMBRE} en línea → ${url}`);
  console.log(`  Voz: ${VOZ_TIPO === 'navegador' ? 'la de Chrome (gratis)' : ELEVEN_KEY ? 'ElevenLabs' : 'ElevenLabs — FALTA la llave en .env'}`);
  const v = await revisarClaude();
  console.log(`  Claude Code: ${v ? `${v}  (${CLAUDE_BIN})` : 'NO encontrado. Instálalo (ver LEEME) o pon su ruta completa en CLAUDE_BIN dentro de .env'}`);
  console.log(`  Herramientas permitidas sin preguntar: ${HERRAMIENTAS.join(', ') || '(ninguna)'}`);
  console.log(`  Login con Google: ${!LOGIN_ACTIVO ? 'desactivado (falta GOOGLE_CLIENT_ID en .env)' : CORREOS.length ? 'activo para ' + CORREOS.join(', ') : 'activo, pero FALTA JARVIS_CORREOS en .env'}`);
  // Enlace para la página de GitHub Pages (sin "&": así lo abre bien también Windows)
  const enlace = ORIGEN_PAGINA ? `${PAGINA}#jarvis=${PUERTO},${TOKEN}` : '';
  if (enlace) console.log(`  Página en GitHub: ${PAGINA}\n  (se abre con tu llave de enlace; no compartas ese enlace completo)`);
  console.log(`  Página local:     ${url}`);
  console.log('  Para apagar: Ctrl+C\n');
  if ((E.JARVIS_ABRIR || 'si') !== 'no') {
    const destino = (E.JARVIS_ABRIR_EN || 'github') === 'local' || !enlace ? url : enlace;
    // JARVIS_NAVEGADOR: chrome | msedge | (vacío = el navegador predeterminado)
    const nav = (E.JARVIS_NAVEGADOR || '').toLowerCase().replace(/[^a-z]/g, '');
    const navMac = { chrome: 'Google Chrome', msedge: 'Microsoft Edge', edge: 'Microsoft Edge' }[nav];
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = process.platform === 'win32'
      ? ['/c', 'start', '', ...(nav ? [nav === 'edge' ? 'msedge' : nav] : []), destino]
      : process.platform === 'darwin' && navMac ? ['-a', navMac, destino] : [destino];
    try { spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref(); } catch {}
  }
});
