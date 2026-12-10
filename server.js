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
const MAX = 5;
const INTRO_MS = 26000;   // Flugzeug-Film, danach beginnt die Uhr für alle gleichzeitig
const TICK_MS = 50;             // 20 Snapshots pro Sekunde
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.wasm': 'application/wasm' };
const GZ = new Set(['.html', '.js', '.json', '.bin', '.svg']);
const gzCache = new Map();   // Pfad -> {mtime, buf}
const COLORS = ['#e4572e', '#2e86e4', '#f2c230', '#b04fd1', '#3fbf7f'];

let VERSION = '?'; try { VERSION = (await import('node:child_process')).execSync('git rev-parse --short HEAD', { cwd: path.dirname(fileURLToPath(import.meta.url)) }).toString().trim(); } catch (_) { }
const STARTED = new Date().toISOString().slice(11, 16) + ' UTC';
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/health') { res.writeHead(200); return res.end('ok'); }
  if (url === '/version') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(JSON.stringify({ v: VERSION, since: STARTED })); }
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
  if (url === '/develop') { res.writeHead(302, { Location: '/game.html?dev=1' }); return res.end(); }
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

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const slots = new Array(MAX).fill(null);   // slot -> {ws, name, st, role}
const ROLES = ['driver', 'diver', 'climber', 'tech', 'scout'], CORE = ['driver', 'diver', 'climber', 'tech'];   // scout = optionale 5. Rolle
const car = { x: -95, z: -160, yaw: -1.31, driver: -1, pass: [], v: 0 };   // Teamfahrzeug (ein Auto für alle)
const flags = new Set(); let marks = [];
// ---- Spielstand (gemeinsames Inventar, Uhr, Funk, Hubschrauber) ----
const SIZE = { key: 1, battery: 1, medkit: 2, backpack: 0, drone: 2, map: 1, radio: 2, fuel: 2, water: 1, mask: 1, antenna: 1, mic: 1, accu: 2, scuba: 2, torch: 1 };
const GAME_MS = 15 * 60 * 1000, CALL_LAST_MS = 13 * 60 * 1000, HELI_MS = 20 * 1000, WAIT_BOARD_MS = 20 * 60 * 1000;
let G;
const QZ = {}, QST = { bl: [], em: [], wf: [] }; try { for (const q of JSON.parse(fs.readFileSync(path.join(ROOT, 'quiz.json'), 'utf8')).questions) { QZ[q.id] = q; QST[q.st] && QST[q.st].push(q.id); } } catch (e) { console.log('quiz.json fehlt', e.message); }
const QORDER = ['em', 'bl', 'wf'], QUIZ_NEED = 6, PAD = { x: -1812, z: 560 }, QUIZ_PASS = 2, PART_ST = { mic: 'bl', antenna: 'em', accu: 'wf' };   // Station bestanden = mindestens 2 von 3 richtig (insgesamt also mind. 6 von 9)
const newGame = () => { G = { quiz: { ok: 0, asked: 0, done: {}, by: {} }, q: null, phase: 'wait', t0: 0, inv: [], used: [], drops: {}, carOn: true, heli: null, boarded: [], dead: [], endAt: 0, res: null, roles: {} }; };
function assignRoles() {   // Wunsch aus der Lobby bleibt, freie Kernrollen werden auf die Anwesenden verteilt, Späher nur gewählt oder als Füller
  const pl = slots.map((q, i) => q ? i : -1).filter(i => i >= 0), r = {};
  for (const i of pl) r[i] = slots[i].role ? [slots[i].role] : [];
  const taken = new Set(pl.map(i => slots[i].role).filter(Boolean));
  for (const role of CORE.filter(c => !taken.has(c))) {
    const cand = pl.slice().sort((a, b) => r[a].length - r[b].length || (r[a][0] === 'scout') - (r[b][0] === 'scout'));
    if (cand.length) r[cand[0]].push(role);
  }
  for (const i of pl) if (!r[i].length) r[i].push('scout');
  G.roles = r;
}
// darf dieser Spieler die Aufgabe der Rolle erledigen? (fällt der Rolleninhaber aus, darf jeder)
const can = (slot, role) => true; const canOld = (slot, role) => { const r = G.roles || {}; const holders = Object.keys(r).map(Number).filter(i => slots[i] && !G.dead.includes(i) && r[i].includes(role)); return !holders.length || holders.includes(slot); };
const PART_ROLE = { mic: 'diver', antenna: 'climber', accu: 'tech' };
newGame();
const capacity = () => 10 + (G.inv.includes('backpack') ? 4 : 0);
const usedSlots = () => G.inv.reduce((n, id) => n + (SIZE[id] || 0), 0);

let WROADS = []; try { WROADS = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8')).roads || []; } catch (_) { }
function hopPoint(k) { const r = WROADS[{ em: 0, bl: 1, wf: 2 }[k]]; if (!r || !r.length) return null; let L = 0; for (let i = r.length - 1; i > 0; i--) { L += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); if (L >= 230) return [r[i - 1][0], r[i - 1][1]]; } return [r[0][0], r[0][1]]; }
function carHop() { const k = QORDER.find(q => !G.quiz.done[q]); const p = k && hopPoint(k); if (!p) return; car.x = p[0] + 6; car.z = p[1] + 6; car.driver = -1; car.pass = []; car.v = 0; }
function quizResolve() {
  const q = G.q; if (!q || q.phase !== 'ask') return; const cnt = {}; for (const v of Object.values(q.votes)) cnt[v] = (cnt[v] || 0) + 1;
  const best = Object.entries(cnt).sort((a, b) => b[1] - a[1]), top = best[0], tie = best[1] && best[1][1] === top[1];
  q.a = QZ[q.ids[q.i]].a; q.ok = !!top && !tie && +top[0] === q.a; G.quiz.asked++; if (q.ok) { G.quiz.ok++; q.okc = (q.okc || 0) + 1; } q.phase = 'rev'; q.t = Date.now(); gcast();
}
function quizCheckEnd() { if (G.phase === 'play' && !G.heli && !G.ending && QORDER.every(k => G.quiz.done[k])) { if (G.quiz.ok >= QUIZ_NEED) G.ending = { at: Date.now() }; else finish('lose', { quizFail: true, ok: G.quiz.ok }); } }
function quizTick() {
  const q = G.q; if (!q) return; const now = Date.now(), voters = q.voters.filter(i => slots[i] && !G.dead.includes(i));
  if (q.phase === 'ask' && (!voters.length || voters.every(i => i in q.votes) || now - q.t > 30000)) quizResolve();
  else if (q.phase === 'rev' && now - q.t > 3500) {
    q.i++; if (q.i >= q.ids.length) {
      const okc = q.okc || 0, pass = okc >= QUIZ_PASS;
      if (pass) { G.quiz.done[q.st] = true; G.quiz.by[q.st] = okc; carHop(); }
      else { G.quiz.ok -= okc; G.quiz.asked -= q.ids.length; G.quiz.tries = G.quiz.tries || {}; G.quiz.tries[q.st] = (G.quiz.tries[q.st] || 0) + 1; }   // durchgefallen: Schild neu lesen, Fragen neu beantworten
      G.lastQuiz = { st: q.st, okc, pass, at: Date.now() }; G.q = null; if (pass) quizCheckEnd();
    }
    else { q.phase = 'ask'; q.votes = {}; q.t = now; q.ok = null; q.a = null; }
    gcast();
  }
}
const gmsg = () => ({ t: 'g', now: Date.now(), ...G });
const gcast = () => { const m = gmsg(); for (const q of slots) if (q) send(q.ws, m); };
const alive = () => slots.map((q, i) => q && !G.dead.includes(i) ? i : -1).filter(i => i >= 0);
function finish(phase, extra = {}) { if (G.phase !== 'play') return; G.phase = phase; G.endAt = Date.now(); G.res = { ok: G.quiz.ok, boarded: G.boarded.length, total: slots.filter(Boolean).length, dead: G.dead.length, secs: Math.round((Date.now() - G.t0) / 1000), ...extra }; gcast(); }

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
  broadcastRoster(); sendShared(ws); send(ws, gmsg());

  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'hello') { const n = cleanName(m.name); if (n) me.name = n; broadcastRoster(); }
    else if (m.t === 's') me.st = { x: num(m.x), y: num(m.y), z: num(m.z), yaw: num(m.yaw, 10), pitch: num(m.pitch, 3), sw: m.sw ? 1 : 0, mv: num(m.mv, 10), ic: m.ic ? 1 : 0, dr: Array.isArray(m.dr) ? m.dr.slice(0, 3).map(v => num(v)) : null, th: m.th ? 1 : 0 };
    else if (m.t === 'dev') {   // Entwicklermodus (/develop): alles ueberspringen
      if (m.cmd === 'on') { me.dev = true; return; } if (!me.dev) return; const now = Date.now();
      if (m.cmd === 'launch') { if (G.phase === 'wait' || G.phase === 'intro') { assignRoles(); G.phase = 'play'; G.t0 = now; gcast(); } }
      else if (G.phase === 'play' && (m.cmd === 'skipstation' || m.cmd === 'skipall')) {
        const todo = m.cmd === 'skipall' ? QORDER.filter(k => !G.quiz.done[k]) : QORDER.filter(k => !G.quiz.done[k]).slice(0, 1);
        G.q = null; for (const k of todo) { G.quiz.done[k] = true; G.quiz.by[k] = 3; G.quiz.ok += 3; G.quiz.asked += 3; G.lastQuiz = { st: k, okc: 3, pass: true, at: now }; }
        quizCheckEnd(); gcast();
      }
      else if (m.cmd === 'board' && G.phase === 'play' && G.heli) { if (!G.boarded.includes(slot)) G.boarded.push(slot); G.heli.arrive = Math.min(G.heli.arrive, now); gcast(); }
      else if (m.cmd === 'win' && G.phase === 'play') { if (!G.boarded.includes(slot)) G.boarded.push(slot); finish('win'); }
      else if (m.cmd === 'lose' && G.phase === 'play') finish('lose', { quizFail: true, ok: G.quiz.ok });
      else if (m.cmd === 'newround') { newGame(); car.x = -95; car.z = -160; car.yaw = -1.31; car.driver = -1; car.pass = []; car.v = 0; for (const q of slots) if (q) send(q.ws, { t: 'reload' }); }
    }
    else if (m.t === 'ready') { me.ready = !!m.v; broadcastRoster(); }
    else if (m.t === 'role') {   // Rolle wählen (jede nur einmal)
      const r = m.r === null ? null : String(m.r);
      if (r !== null && (!ROLES.includes(r) || slots.some((q, i) => q && i !== slot && q.role === r))) return send(ws, { t: 'rolefail' });
      me.role = r; broadcastRoster();
    }
    else if (m.t === 'ev') {   // Ereignis (Funk, Heilen, Hupe, Drohnenpaket …) an alle oder an ein Ziel weiterreichen
      const k = String(m.k || '').slice(0, 14); if (!k) return;
      const out = { t: 'ev', from: slot, k, d: m.d && typeof m.d === 'object' ? m.d : {} };
      if (Number.isInteger(m.to) && slots[m.to]) send(slots[m.to].ws, out); else for (const q of slots) if (q && q !== me) send(q.ws, out);
    }
    else if (m.t === 'car') {
      if (m.a === 'enter') {
        if (!G.carOn) return;
        if (car.driver < 0 && can(slot, 'driver') && !car.pass.includes(slot)) car.driver = slot;
        else if (car.driver !== slot && !car.pass.includes(slot) && car.pass.length < 4) car.pass.push(slot);
      } else if (m.a === 'leave') {
        if (car.driver === slot) { car.driver = -1; car.pass = []; car.v = 0; } else car.pass = car.pass.filter(i => i !== slot);
      } else if (m.a === 'state' && car.driver === slot) { car.x = num(m.x); car.z = num(m.z); car.yaw = num(m.yaw, 10); car.v = num(m.v, 40); }
    }
    else if (m.t === 'g') {
      const id = String(m.id || '').slice(0, 14), ok = (c) => c && G.phase === 'play';
      if (m.a === 'start') { if (process.env.GAME_DEV && G.phase === 'wait') { assignRoles(); G.phase = 'play'; G.t0 = Date.now(); gcast(); } }
      else if (m.a === 'quizstart' && ok(!G.q && QST[m.st] && QST[m.st].length && m.st === QORDER.find(k => !G.quiz.done[k]) && !G.dead.includes(slot))) {
        const sx = num(m.x), sz = num(m.z), voters = alive().filter(i => slots[i].st && Math.hypot(slots[i].st.x - sx, slots[i].st.z - sz) < 150);
        if (!voters.includes(slot)) voters.push(slot);
        G.q = { st: m.st, i: 0, ids: QST[m.st].slice(), phase: 'ask', t: Date.now(), votes: {}, voters, ok: null, a: null }; gcast();
      }
      else if (m.a === 'quizvote' && G.q && G.q.phase === 'ask' && G.q.voters.includes(slot) && Number.isInteger(m.c) && m.c >= 0 && m.c < 4 && !(slot in G.q.votes)) { G.q.votes[slot] = m.c; quizTick(); gcast(); }
      else if (m.a === 'launch') { if (G.phase === 'wait' && slots.filter(Boolean).every(q => q.ready)) { assignRoles(); G.phase = 'intro'; G.goAt = Date.now(); gcast(); } }
      else if (m.a === 'pick' && ok(SIZE[id] != null && !G.inv.includes(id) && !G.used.includes(id) && (!PART_ROLE[id] || can(slot, PART_ROLE[id])))) { const room = capacity() + (id === 'backpack' ? 4 : 0) - usedSlots(); if (SIZE[id] <= room) { G.inv.push(id); delete G.drops[id]; gcast(); } else send(ws, { t: 'gfull' }); }
      else if (m.a === 'drop' && ok(G.inv.includes(id))) { G.inv = G.inv.filter(q => q !== id); if (usedSlots() > capacity()) { G.inv.push(id); return send(ws, { t: 'gfull' }); } G.drops[id] = [num(m.x), num(m.z)]; gcast(); }
      else if (m.a === 'startcar' && ok(!G.carOn && G.inv.includes('key') && G.inv.includes('fuel'))) { G.inv = G.inv.filter(q => q !== 'key' && q !== 'fuel'); G.used.push('key', 'fuel'); G.carOn = true; gcast(); }
      else if (m.a === 'build' && ok(can(slot, 'tech') && !G.heli && Date.now() - G.t0 <= CALL_LAST_MS && ['antenna', 'mic', 'accu'].every(q => G.inv.includes(q)))) { const used = ['antenna', 'mic', 'accu']; G.inv = G.inv.filter(q => !used.includes(q)); G.used.push(...used); G.heli = { x: num(m.x), z: num(m.z), arrive: Date.now() + HELI_MS, leave: 0 }; gcast(); }
      else if (m.a === 'board' && ok(G.heli && Date.now() >= G.heli.arrive && !G.heli.leave && !G.boarded.includes(slot) && !G.dead.includes(slot))) { G.boarded.push(slot); gcast(); }
      else if (m.a === 'dead' && ok(!G.dead.includes(slot) && !G.boarded.includes(slot))) { G.dead.push(slot); gcast(); }
      else if (m.a === 'newround') { if (G.phase === 'win' || G.phase === 'lose') { newGame(); car.x = -95; car.z = -160; car.yaw = -1.31; car.driver = -1; car.pass = []; car.v = 0; for (const q of slots) if (q) send(q.ws, { t: 'reload' }); } }
    }
    else if (m.t === 'flag') { const k = String(m.k || '').slice(0, 28); if (k && flags.size < 300 && !flags.has(k)) { flags.add(k); sendSharedAll(); } }
    else if (m.t === 'mark') {
      if (m.a === 'clear') { marks = marks.filter(q => Math.hypot(q.x - num(m.x), q.z - num(m.z)) > 12); }
      else { marks.push({ x: num(m.x), z: num(m.z), by: slot }); if (marks.length > 10) marks.shift(); }
      sendSharedAll();
    }
  });
  ws.on('close', () => {
    if (slots[slot] === me) slots[slot] = null;
    if (car.driver === slot) { car.driver = -1; car.pass = []; car.v = 0; } else car.pass = car.pass.filter(i => i !== slot);
    if (!slots.some(Boolean)) { flags.clear(); marks = []; car.driver = -1; car.pass = []; newGame(); car.x = -95; car.z = -160; car.yaw = -1.31; }   // leerer Server: neue Runde
    broadcastRoster();
  });
  ws.on('error', () => ws.terminate());
});

function broadcastRoster() {
  const players = slots.map((s, i) => s && { id: i, name: s.name, color: COLORS[i], role: s.role || null, ready: !!s.ready }).filter(Boolean);
  for (const s of slots) if (s) send(s.ws, { t: 'roster', players });
}

const sharedMsg = () => ({ t: 'shared', flags: [...flags], marks });
function sendShared(ws) { send(ws, sharedMsg()); }
function sendSharedAll() { const m = sharedMsg(); for (const s of slots) if (s) send(s.ws, m); }
setInterval(() => {
  const states = slots.map((s, i) => s && s.st && { id: i, ...s.st }).filter(Boolean);
  if (!slots.some(Boolean)) return;
  const al = alive(), miss = car.driver < 0 ? al.length : al.filter(i => i !== car.driver && !car.pass.includes(i)).length;
  car.go = car.driver >= 0 && miss === 0 ? 1 : 0; car.miss = miss;
  for (const s of slots) if (s) send(s.ws, { t: 'snap', p: states, c: car });
}, TICK_MS);

setInterval(() => {
  if (G.phase === 'play') quizTick();
  if (G.phase === 'intro' && Date.now() - G.goAt >= INTRO_MS) { G.phase = 'play'; G.t0 = Date.now(); gcast(); }
  if (G.phase !== 'play') return; const now = Date.now();
  if (G.ending && now >= G.ending.at + 31000) { G.boarded = alive(); return finish('win'); }
  if (G.heli && !G.heli.leave && now >= G.heli.arrive) { const al = alive().filter(i => !G.boarded.includes(i)); if ((al.length === 0 && G.boarded.length) || now >= G.heli.arrive + WAIT_BOARD_MS) { G.heli.leave = now; gcast(); } }
  if (G.heli && G.heli.leave && now >= G.heli.leave + 12000) return finish(G.boarded.length ? 'win' : 'lose');

  if (Math.floor(now / 1000) % 5 === 0) gcast();
}, 1000);

// tote Verbindungen (Handy im Tunnel o. Ä.) aufräumen
setInterval(() => {
  for (const s of slots) if (s) { if (!s.alive) s.ws.terminate(); else { s.alive = false; s.ws.ping(); } }
}, 15000);

server.listen(PORT, () => console.log(`Aotearoa läuft auf Port ${PORT} (max. ${MAX} Spieler)`));
