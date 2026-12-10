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
const INTRO_MS = 38000;   // Flugzeug-Film, danach beginnt die Uhr für alle gleichzeitig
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
const slots = new Array(MAX).fill(null);   // slot -> {ws, name, st}
const car = { x: -95, z: -160, yaw: -1.31, driver: -1, pass: [], v: 0 };   // Teamfahrzeug (ein Auto für alle)
const flags = new Set(); let marks = [];
// ---- Spielstand (Ablauf, Teile, Quiz, Flugzeug) ----
const WAIT_BOARD_MS = 20 * 60 * 1000;   // so lange wartet das Flugzeug auf Nachzuegler
let G;
let WROADS = [], PLANE = { x: 0, z: 0, dx: 1, dz: 0 }; try { const W = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/world.json'), 'utf8')); WROADS = W.roads || []; if (W.plane) PLANE = W.plane; } catch (_) { }
const QZ = {}, QST = { bl: [], em: [], wf: [] }; try { for (const q of JSON.parse(fs.readFileSync(path.join(ROOT, 'quiz.json'), 'utf8')).questions) { QZ[q.id] = q; QST[q.st] && QST[q.st].push(q.id); } } catch (e) { console.log('quiz.json fehlt', e.message); }
const QORDER = ['em', 'bl', 'wf'], QUIZ_PASS = 2;   // Station bestanden = mindestens 2 von 3 richtig (insgesamt also mind. 6 von 9)
const newGame = () => { G = { st: 'car', fixed: false, parts: {}, job: null, fishOn: false, fish: null, lastPart: null, plane: { x: PLANE.x, z: PLANE.z, dx: PLANE.dx, dz: PLANE.dz }, quiz: { ok: 0, asked: 0, done: {}, by: {} }, read: {}, q: null, phase: 'wait', t0: 0, carOn: true, heli: null, boarded: [], dead: [], endAt: 0, res: null }; };
newGame();

function hopPoint(k) { const r = WROADS[{ em: 0, bl: 1, wf: 2 }[k]]; if (!r || !r.length) return null; let L = 0; for (let i = r.length - 1; i > 0; i--) { L += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); if (L >= 230) return [r[i - 1][0], r[i - 1][1]]; } return [r[0][0], r[0][1]]; }
function carHop() { const k = QORDER.find(q => !G.quiz.done[q]); const p = k && hopPoint(k); if (!p) return; car.x = p[0] + 6; car.z = p[1] + 6; car.driver = -1; car.pass = []; car.v = 0; }
function quizResolve() {
  const q = G.q; if (!q || q.phase !== 'ask') return; const cnt = {}; for (const v of Object.values(q.votes)) cnt[v] = (cnt[v] || 0) + 1;
  const best = Object.entries(cnt).sort((a, b) => b[1] - a[1]), top = best[0], tie = best[1] && best[1][1] === top[1];
  q.a = QZ[q.ids[q.i]].a; q.ok = !!top && !tie && +top[0] === q.a; G.quiz.asked++; if (q.ok) { G.quiz.ok++; q.okc = (q.okc || 0) + 1; } q.phase = 'rev'; q.t = Date.now(); gcast();
}
// ---- Ablauf: car (Auto finden, alle einsteigen) -> repair (Auto reparieren) -> main (Stationen) -> plane (Teile einbauen) -> magic (Kiwi-Zauber) -> board (einsteigen, Start) ----
const JOBS = { repair: ['battery', 'tyre', 'fuel', 'plugs', 'ignition'], plane: ['prop', 'engine', 'wing'] }, PART_OF = { em: 'prop', bl: 'engine', wf: 'wing' };
function jobAssign() { if (!G.job) return; const al = alive(), as = {}; JOBS[G.job.kind].forEach((id, i) => { as[id] = al.length ? al[i % al.length] : -1; }); G.job.as = as; }
function jobStart(kind) { G.job = { kind, ids: JOBS[kind], done: [], as: {}, t: Date.now() }; jobAssign(); }
function jobFinish() {
  const k = G.job.kind; G.job = null;
  if (k === 'repair') { G.fixed = true; G.st = 'main'; G.fixedAt = Date.now(); }
  else if (k === 'plane') { G.st = 'magic'; G.magicAt = Date.now(); }
}
function awardPart(k) { G.parts[k] = 1; G.lastPart = { k, ok: true, at: Date.now() }; partsCheck(); }
function partsCheck() { if (G.phase === 'play' && G.st === 'main' && QORDER.every(k => G.parts[k])) { G.st = 'plane'; G.planeAt = Date.now(); jobStart('plane'); } }
function quizBegin(st) { const voters = alive(); if (!voters.length || G.q) return; G.q = { st, i: 0, ids: QST[st].slice(), phase: 'ask', t: Date.now(), votes: {}, voters, ok: null, a: null }; gcast(); }
function readCheck() {   // alle lebenden Teammitglieder haben das Schild bestaetigt -> Fragen starten
  if (G.phase !== 'play' || G.st !== 'main' || G.q) return; const k = QORDER.find(q => !G.quiz.done[q]); if (!k || !QST[k] || !QST[k].length) return;
  const rd = G.read[k] || [], al = alive(); if (al.length && al.every(i => rd.includes(i))) quizBegin(k);
}
function quizTick() {
  const q = G.q; if (!q) return; const now = Date.now(), voters = q.voters.filter(i => slots[i] && !G.dead.includes(i));
  if (q.phase === 'ask' && (!voters.length || voters.every(i => i in q.votes) || now - q.t > 30000)) quizResolve();
  else if (q.phase === 'rev' && now - q.t > 3500) {
    q.i++; if (q.i >= q.ids.length) {
      const okc = q.okc || 0, pass = okc >= QUIZ_PASS;
      if (pass) { G.quiz.done[q.st] = true; G.quiz.by[q.st] = okc; }
      else { G.quiz.ok -= okc; G.quiz.asked -= q.ids.length; G.quiz.tries = G.quiz.tries || {}; G.quiz.tries[q.st] = (G.quiz.tries[q.st] || 0) + 1; G.lastPart = { k: q.st, ok: false, at: Date.now() }; }   // durchgefallen: Teil zerfaellt, Schild neu lesen, Fragen neu beantworten
      G.lastQuiz = { st: q.st, okc, pass, at: Date.now() }; G.q = null; G.read[q.st] = [];
      if (pass) { if (q.st === 'bl') G.fishOn = true; else awardPart(q.st); }   // am Blue Lake faellt das Teil in den See: erst angeln
    }
    else { q.phase = 'ask'; q.votes = {}; q.t = now; q.ok = null; q.a = null; }
    gcast();
  }
}
const gmsg = () => ({ t: 'g', now: Date.now(), ...G });
const gcast = () => { const m = gmsg(); for (const q of slots) if (q) send(q.ws, m); };
const alive = () => slots.map((q, i) => q && !G.dead.includes(i) ? i : -1).filter(i => i >= 0);
const END_ROOM_MS = 45000;   // nach dem Spielende bleibt der Raum 45 s offen, dann wird er geschlossen und neu gestartet
function resetRoom() { flags.clear(); marks = []; newGame(); car.x = -95; car.z = -160; car.yaw = -1.31; car.driver = -1; car.pass = []; car.v = 0; for (const q of slots) if (q) send(q.ws, { t: 'reload' }); }
function finish(phase, extra = {}) { if (G.phase !== 'play') return; G.phase = phase; G.endAt = Date.now(); G.res = { ok: G.quiz.ok, boarded: G.boarded.length, total: slots.filter(Boolean).length, dead: G.dead.length, secs: Math.round((Date.now() - G.t0) / 1000), ...extra }; gcast(); }

const send = (ws, o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
const num = (v, lim = 1e5) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
const cleanName = n => String(n || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16);

wss.on('connection', (ws, req) => {
  if (!authed(req)) { ws.close(4401, 'Passwort erforderlich'); return; }
  if ((G.phase === 'win' || G.phase === 'lose') && Date.now() - G.endAt > 8000) resetRoom();   // ein neues Team kommt: der alte Raum ist zu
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
      if (m.cmd === 'launch') { if (G.phase === 'wait' || G.phase === 'intro') { G.phase = 'play'; G.t0 = now; gcast(); } }
      else if (G.phase === 'play' && m.cmd === 'fixcar') { G.job = null; G.fixed = true; if (G.st === 'car' || G.st === 'repair') G.st = 'main'; gcast(); }
      else if (G.phase === 'play' && (m.cmd === 'skipstation' || m.cmd === 'skipall')) {
        if (G.st === 'car' || G.st === 'repair') { G.job = null; G.fixed = true; G.st = 'main'; }
        G.q = null;
        const step = () => { if (G.fishOn) { G.fishOn = false; G.fish = null; awardPart('bl'); return true; } const k = QORDER.find(q => !G.quiz.done[q]); if (!k) return false; G.quiz.done[k] = true; G.quiz.by[k] = 3; G.quiz.ok += 3; G.quiz.asked += 3; G.lastQuiz = { st: k, okc: 3, pass: true, at: now }; if (k === 'bl') G.fishOn = true; else awardPart(k); return true; };
        if (m.cmd === 'skipall') { while (step()); } else step();
        if (m.cmd === 'skipstation') carHop();
        gcast();
      }
      else if (G.phase === 'play' && m.cmd === 'skipplane' && G.st === 'plane') { G.job.done = G.job.ids.slice(); jobFinish(); gcast(); }
      else if (m.cmd === 'board' && G.phase === 'play' && G.heli) { if (!G.boarded.includes(slot)) G.boarded.push(slot); G.heli.arrive = Math.min(G.heli.arrive, now); gcast(); }
      else if (m.cmd === 'win' && G.phase === 'play') { if (!G.boarded.includes(slot)) G.boarded.push(slot); finish('win'); }
      else if (m.cmd === 'lose' && G.phase === 'play') finish('lose', { quizFail: true, ok: G.quiz.ok });
      else if (m.cmd === 'newround') { newGame(); car.x = -95; car.z = -160; car.yaw = -1.31; car.driver = -1; car.pass = []; car.v = 0; for (const q of slots) if (q) send(q.ws, { t: 'reload' }); }
    }
    else if (m.t === 'ready') { me.ready = !!m.v; broadcastRoster(); }
    else if (m.t === 'ev') {   // Ereignis (Funk, Heilen, Hupe, Drohnenpaket …) an alle oder an ein Ziel weiterreichen
      const k = String(m.k || '').slice(0, 14); if (!k) return;
      const out = { t: 'ev', from: slot, k, d: m.d && typeof m.d === 'object' ? m.d : {} };
      if (Number.isInteger(m.to) && slots[m.to]) send(slots[m.to].ws, out); else for (const q of slots) if (q && q !== me) send(q.ws, out);
    }
    else if (m.t === 'car') {
      if (m.a === 'enter') {
        if (!G.carOn) return;
        if (car.driver < 0 && !car.pass.includes(slot)) car.driver = slot;
        else if (car.driver !== slot && !car.pass.includes(slot) && car.pass.length < 4) car.pass.push(slot);
      } else if (m.a === 'leave') {
        if (car.driver === slot) { car.driver = -1; car.pass = []; car.v = 0; } else car.pass = car.pass.filter(i => i !== slot);
      } else if (m.a === 'state' && car.driver === slot) { car.x = num(m.x); car.z = num(m.z); car.yaw = num(m.yaw, 10); car.v = num(m.v, 40); }
    }
    else if (m.t === 'g') {
      const id = String(m.id || '').slice(0, 14), ok = (c) => c && G.phase === 'play';
      if (m.a === 'start') { if (process.env.GAME_DEV && G.phase === 'wait') { G.phase = 'play'; G.t0 = Date.now(); gcast(); } }
      else if (m.a === 'read' && ok(G.st === 'main' && !G.q && m.st === QORDER.find(k => !G.quiz.done[k]) && !G.dead.includes(slot))) {
        const rd = G.read[m.st] = G.read[m.st] || []; if (!rd.includes(slot)) rd.push(slot); gcast(); readCheck();
      }
      else if (m.a === 'quizvote' && G.q && G.q.phase === 'ask' && G.q.voters.includes(slot) && Number.isInteger(m.c) && m.c >= 0 && m.c < 4 && !(slot in G.q.votes)) { G.q.votes[slot] = m.c; quizTick(); gcast(); }
      else if (m.a === 'launch') { if (G.phase === 'wait' && slots.filter(Boolean).every(q => q.ready)) { G.phase = 'intro'; G.goAt = Date.now(); gcast(); } }
      else if (m.a === 'board' && ok(G.heli && Date.now() >= G.heli.arrive && !G.heli.leave && !G.boarded.includes(slot) && !G.dead.includes(slot))) { G.boarded.push(slot); gcast(); }
      else if (m.a === 'task' && ok(G.job && G.job.ids.includes(id) && !G.job.done.includes(id) && (id !== 'ignition' || G.job.ids.every(q => q === 'ignition' || G.job.done.includes(q))))) { G.job.done.push(id); G.lastTask = { id, by: slot, at: Date.now() }; if (G.job.ids.every(q => G.job.done.includes(q))) jobFinish(); gcast(); }
      else if (m.a === 'fishstart' && ok(G.fishOn && !G.parts.bl && (!G.fish || G.fish.by === slot || Date.now() - G.fish.t > 90000))) { G.fish = { by: slot, t: Date.now() }; gcast(); }
      else if (m.a === 'fishend' && ok(G.fish && G.fish.by === slot)) { G.fish = null; gcast(); }
      else if (m.a === 'fished' && ok(G.fishOn && !G.parts.bl)) { G.fishOn = false; G.fish = null; awardPart('bl'); gcast(); }
      else if (m.a === 'dead' && ok(!G.dead.includes(slot) && !G.boarded.includes(slot))) { G.dead.push(slot); jobAssign(); gcast(); }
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
  if (G && G.job) { jobAssign(); gcast(); }
  const players = slots.map((s, i) => s && { id: i, name: s.name, color: COLORS[i], ready: !!s.ready }).filter(Boolean);
  for (const s of slots) if (s) send(s.ws, { t: 'roster', players });
}

const sharedMsg = () => ({ t: 'shared', flags: [...flags], marks });
function sendShared(ws) { send(ws, sharedMsg()); }
function sendSharedAll() { const m = sharedMsg(); for (const s of slots) if (s) send(s.ws, m); }
setInterval(() => {
  const states = slots.map((s, i) => s && s.st && { id: i, ...s.st }).filter(Boolean);
  if (!slots.some(Boolean)) return;
  const al = alive(), miss = car.driver < 0 ? al.length : al.filter(i => i !== car.driver && !car.pass.includes(i)).length;
  car.go = G.fixed && car.driver >= 0 && miss === 0 ? 1 : 0; car.miss = miss;
  if (G.phase === 'play' && G.st === 'car' && al.length && car.driver >= 0 && miss === 0) { G.st = 'repair'; jobStart('repair'); gcast(); }   // alle sitzen im Auto: der Motor springt nicht an
  for (const s of slots) if (s) send(s.ws, { t: 'snap', p: states, c: car });
}, TICK_MS);

setInterval(() => {
  if (G.phase === 'play') quizTick();
  if (G.phase === 'intro' && Date.now() - G.goAt >= INTRO_MS) { G.phase = 'play'; G.t0 = Date.now(); gcast(); }
  if ((G.phase === 'win' || G.phase === 'lose') && Date.now() - G.endAt > END_ROOM_MS) { resetRoom(); return; }
  if (G.phase !== 'play') return; const now = Date.now(); readCheck();
  if (G.st === 'magic' && now >= G.magicAt + 14000) { G.st = 'board'; G.heli = { x: G.plane.x, z: G.plane.z, dx: G.plane.dx, dz: G.plane.dz, arrive: now, leave: 0 }; gcast(); }
  if (G.heli && !G.heli.leave && now >= G.heli.arrive) { const al = alive().filter(i => !G.boarded.includes(i)); if ((al.length === 0 && G.boarded.length) || now >= G.heli.arrive + WAIT_BOARD_MS) { G.heli.leave = now; gcast(); } }
  if (G.heli && G.heli.leave && now >= G.heli.leave + 12000) return finish(G.boarded.length ? 'win' : 'lose');

  if (Math.floor(now / 1000) % 5 === 0) gcast();
}, 1000);

// tote Verbindungen (Handy im Tunnel o. Ä.) aufräumen
setInterval(() => {
  for (const s of slots) if (s) { if (!s.alive) s.ws.terminate(); else { s.alive = false; s.ws.ping(); } }
}, 15000);

server.listen(PORT, () => console.log(`Aotearoa läuft auf Port ${PORT} (max. ${MAX} Spieler)`));
