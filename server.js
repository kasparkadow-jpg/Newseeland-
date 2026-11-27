// Aotearoa Ranger Track – Mehrspieler-Server (max. 4 Spieler)
// Liefert public/ aus und verteilt Spielerpositionen per WebSocket (/ws).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';

const PORT = +process.env.PORT || 3000;
// Passwort-Tor: ohne gültiges Cookie liefert der Server nur die Anmeldeseite aus (GAME_PASSWORD leer = kein Passwort)
const PASSWORD = process.env.GAME_PASSWORD ?? 'GMF';
const TOKEN = crypto.createHash('sha256').update('newseeland:' + PASSWORD).digest('hex');
const cookies = h => Object.fromEntries((h || '').split(';').map(c => c.trim()).filter(Boolean).map(c => { const i = c.indexOf('='); return [c.slice(0, i), c.slice(i + 1)]; }));
const authed = req => !PASSWORD || cookies(req.headers.cookie).rt === TOKEN;
const PUBLIC = new Set(['/', '/index.html', '/health', '/favicon.ico', '/auth', '/auth/check']);
const tries = new Map();   // IP -> {n, t}  (einfache Bremse gegen Raten)
const MAX = 4;
const TICK_MS = 100;            // 10 Snapshots pro Sekunde
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.bin': 'application/octet-stream', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const GZ = new Set(['.html', '.js', '.json', '.bin', '.svg']);
const gzCache = new Map();   // Pfad -> {mtime, buf}
const COLORS = ['#e4572e', '#2e86e4', '#f2c230', '#b04fd1'];

const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/health') { res.writeHead(200); return res.end('ok'); }
  if (url === '/auth/check') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ ok: authed(req) })); }
  if (url === '/auth' && req.method === 'POST') {
    const ip = req.socket.remoteAddress || '?', now = Date.now(); let t = tries.get(ip); if (!t || now - t.t > 60000) t = { n: 0, t: now }; t.n++; tries.set(ip, t);
    let body = ''; req.on('data', d => { body += d; if (body.length > 400) req.destroy(); });
    req.on('end', () => {
      let pw = ''; try { pw = String(JSON.parse(body).pw || ''); } catch (_) { }
      const ok = !PASSWORD || (t.n <= 12 && pw.trim().toUpperCase() === PASSWORD.toUpperCase());
      const h = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
      if (ok) h['Set-Cookie'] = `rt=${TOKEN}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` + ((req.headers['x-forwarded-proto'] === 'https' || req.socket.encrypted) ? '; Secure' : '');
      res.writeHead(ok ? 200 : 401, h); res.end(JSON.stringify({ ok }));
    });
    return;
  }
  if (!PUBLIC.has(url) && !authed(req)) {
    if ((req.headers.accept || '').includes('text/html')) { res.writeHead(302, { Location: '/' }); return res.end(); }
    res.writeHead(401); return res.end('Passwort erforderlich');
  }
  const rel = path.normalize(url === '/' ? '/index.html' : url).replace(/^(\.\.[/\\])+/, '');
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Nicht gefunden'); }
    const ext = path.extname(file);
    // ETag + Revalidierung: neue Versionen kommen sofort an, unveränderte Dateien kosten nur eine 304-Antwort
    const st = fs.statSync(file), etag = 'W/"' + st.size.toString(36) + '-' + Math.round(st.mtimeMs).toString(36) + '"';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-cache' }); return res.end(); }
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache', ETag: etag };
    if (GZ.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && data.length > 1024) {
      let c = gzCache.get(file); const mt = fs.statSync(file).mtimeMs;
      if (!c || c.mtime !== mt) { c = { mtime: mt, buf: zlib.gzipSync(data, { level: 9 }) }; gzCache.set(file, c); }
      headers['Content-Encoding'] = 'gzip'; headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers); return res.end(c.buf);
    }
    res.writeHead(200, headers);
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 2048 });
const slots = new Array(MAX).fill(null);   // slot -> {ws, name, st}

const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const num = (v, lim = 1e5) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
const cleanName = n => String(n || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16);

wss.on('connection', (ws, req) => {
  if (!authed(req)) { ws.close(4401, 'Passwort erforderlich'); return; }
  const slot = slots.findIndex(s => !s);
  if (slot < 0) { send(ws, { t: 'full' }); return ws.close(); }
  const me = { ws, name: 'Ranger ' + (slot + 1), st: null, alive: true };
  slots[slot] = me;
  ws.on('pong', () => { me.alive = true; });
  send(ws, { t: 'welcome', id: slot, color: COLORS[slot], max: MAX });
  broadcastRoster();

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'hello') { const n = cleanName(m.name); if (n) me.name = n; broadcastRoster(); }
    else if (m.t === 's') me.st = { x: num(m.x), y: num(m.y), z: num(m.z), yaw: num(m.yaw, 10), pitch: num(m.pitch, 3), sw: m.sw ? 1 : 0, mv: num(m.mv, 10) };
  });
  ws.on('close', () => { if (slots[slot] === me) slots[slot] = null; broadcastRoster(); });
  ws.on('error', () => ws.terminate());
});

function broadcastRoster() {
  const players = slots.map((s, i) => s && { id: i, name: s.name, color: COLORS[i] }).filter(Boolean);
  for (const s of slots) if (s) send(s.ws, { t: 'roster', players });
}

setInterval(() => {
  const states = slots.map((s, i) => s && s.st && { id: i, ...s.st }).filter(Boolean);
  if (!states.length) return;
  for (const s of slots) if (s) send(s.ws, { t: 'snap', p: states });
}, TICK_MS);

// tote Verbindungen (Handy im Tunnel o. Ä.) aufräumen
setInterval(() => {
  for (const s of slots) if (s) { if (!s.alive) s.ws.terminate(); else { s.alive = false; s.ws.ping(); } }
}, 15000);

server.listen(PORT, () => console.log(`Aotearoa läuft auf Port ${PORT} (max. ${MAX} Spieler)`));
