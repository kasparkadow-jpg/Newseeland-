// Kleine Minispiele als Overlay (nur DOM, kein WebGPU): Auto reparieren, Flugzeug bauen, Angeln.
// Jedes Spiel erklaert sich in einem Satz, ist mit Touch und Maus spielbar und kann nicht endgueltig scheitern.
// Aufruf: const mg = createMinigames({ blip }); mg.start('battery', { onDone: () => {} });
export const JOB_INFO = {
  battery: { ic: '🔋', name: 'Battery', hint: 'Connect the jump leads' },
  tyre: { ic: '🛞', name: 'Tyre', hint: 'Pump up the flat tyre' },
  fuel: { ic: '⛽', name: 'Fuel', hint: 'Fill the tank to the green line' },
  plugs: { ic: '🔌', name: 'Spark plugs', hint: 'Screw in the spark plugs' },
  ignition: { ic: '🔑', name: 'Engine start', hint: 'Start the engine' },
  prop: { ic: '🌀', name: 'Propeller', hint: 'Bolt the propeller on' },
  engine: { ic: '⚙️', name: 'Engine', hint: 'Connect the engine pipes' },
  wing: { ic: '🪽', name: 'Wing flap', hint: 'Hold the wing flap steady' },
  fish: { ic: '🎣', name: 'Fishing', hint: 'Reel the plane part out of the lake' },
};

export function createMinigames({ blip = () => { } } = {}) {
  const css = document.createElement('style');
  css.textContent = `
  #mgv{position:fixed;inset:0;z-index:13;display:none;align-items:center;justify-content:center;background:#0007;padding:10px;touch-action:none;user-select:none;-webkit-user-select:none}
  #mgb{width:min(96vw,540px);max-height:94vh;overflow:auto;border-radius:20px;padding:14px 16px 16px;background:linear-gradient(#25344a,#172131);border:3px solid #ffffff40;box-shadow:0 12px 40px #000c;color:#fff;font-family:system-ui;text-align:center}
  #mgb .mgh{font-size:13px;letter-spacing:.14em;color:#f0c080;text-transform:uppercase}
  #mgb h2{margin:2px 0 4px;font-size:clamp(20px,4.5vw,26px)}
  #mgb .mgp{margin:0 0 10px;font-size:clamp(15px,3vw,18px);line-height:1.35;font-weight:600;color:#e8f0ff}
  #mgb .mgs{margin-top:10px;min-height:22px;font-size:15px;font-weight:650;color:#ffe08a}
  #mgb .bar{height:14px;border-radius:8px;background:#0006;overflow:hidden;position:relative;margin:6px 0}
  #mgb .bar i{display:block;height:100%;background:linear-gradient(90deg,#3fbf7f,#9be37a);width:0}
  #mgb .btn{display:inline-block;min-width:150px;padding:16px 26px;border-radius:999px;background:#f0a860;color:#2a1408;font-size:19px;font-weight:700;cursor:pointer;touch-action:none;margin:6px}
  #mgb .btn:active,#mgb .btn.on{background:#ffd08a;transform:scale(.97)}
  #mgb .row{display:flex;gap:10px;justify-content:center;align-items:center;flex-wrap:wrap}
  #mgb .pad{width:84px;height:84px;border-radius:18px;border:3px solid #ffffff55;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:700;cursor:pointer;touch-action:none;background:#ffffff14}
  #mgb .shake{animation:mgshake .35s}
  @keyframes mgshake{0%,100%{transform:translateX(0)}25%{transform:translateX(-9px)}75%{transform:translateX(9px)}}
  #mgb .ok{color:#8cf0a8}
  #mgb .term{width:92px;height:70px;border-radius:12px;border:3px solid #fff6;display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:800;cursor:pointer}
  #mgb .clamp{padding:12px 16px;border-radius:14px;border:3px solid #fff6;font-size:17px;font-weight:700;cursor:pointer}
  #mgb .sel{outline:4px solid #ffe08a}
  #mgb .zone{position:absolute;top:0;bottom:0;background:#3fbf7f88;border-left:2px solid #9be37a;border-right:2px solid #9be37a}
  #mgb .mark{position:absolute;top:-3px;bottom:-3px;width:6px;margin-left:-3px;background:#fff;border-radius:3px;box-shadow:0 0 8px #fff}
  #mgb svg{max-width:100%}
  `;
  document.head.appendChild(css);
  const root = document.createElement('div'); root.id = 'mgv'; document.body.appendChild(root);
  root.addEventListener('pointerdown', e => e.stopPropagation());
  let cur = null;   // laufendes Spiel {id, stop, solve}
  const $ = (q) => root.querySelector(q);
  const shake = (e) => { if (!e) return; e.classList.remove('shake'); void e.offsetWidth; e.classList.add('shake'); };
  const tone = (f, d = .1, t = 'sine', g = .08, f2 = 0) => { try { blip(f, d, t, g, f2); } catch (_) { } };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  // Jedes Spiel: setup(box, ctl) -> optionale Funktionen {tick(dt), solve(), stop()}; ctl.say(text), ctl.win()
  const GAMES = {
    battery(box, ctl) {
      box.innerHTML = `<div class="row" style="gap:26px"><div style="display:flex;flex-direction:column;gap:12px"><div class="clamp" data-clamp="red" style="background:#c0392b">🔴 Red clamp</div><div class="clamp" data-clamp="black" style="background:#2c3e50">⚫ Black clamp</div></div><div style="font-size:34px">➜</div><div style="display:flex;flex-direction:column;gap:12px"><div class="term" data-term="black" style="background:#222">−</div><div class="term" data-term="red" style="background:#7a1f16">+</div></div></div>`;
      let sel = null; const done = new Set();
      ctl.say('Tap a clamp, then the terminal it belongs to: red goes to +, black goes to −.');
      const pick = (c) => { if (done.has(c)) return; sel = c; box.querySelectorAll('[data-clamp]').forEach(e => e.classList.toggle('sel', e.dataset.clamp === c)); tone(520, .06); };
      const link = (t) => {
        if (!sel) { ctl.say('First tap a clamp.'); return; }
        const el = box.querySelector(`[data-term="${t}"]`);
        if (sel === t) { done.add(t); const ce = box.querySelector(`[data-clamp="${t}"]`); ce.classList.remove('sel'); ce.textContent = '✔ connected'; ce.style.opacity = .7; el.style.boxShadow = '0 0 18px #ffe08a'; sel = null; tone(700, .12, 'triangle'); ctl.say(done.size === 2 ? '⚡ Connected!' : 'Good! Now the other clamp.'); if (done.size === 2) ctl.win(); }
        else { shake(el); tone(160, .2, 'sawtooth'); ctl.say('Wrong way! Red goes to +, black goes to −.'); }
      };
      box.onclick = (e) => { const c = e.target.closest('[data-clamp]'), t = e.target.closest('[data-term]'); if (c) pick(c.dataset.clamp); else if (t) link(t.dataset.term); };
      return { solve() { done.add('red'); done.add('black'); ctl.win(); } };
    },
    tyre(box, ctl) {
      box.innerHTML = `<div style="position:relative;height:150px"><div id="tyre" style="position:absolute;left:50%;top:50%;width:120px;height:120px;margin:-60px 0 0 -60px;border-radius:50%;border:18px solid #222;background:#555;transform:scale(.62)"></div></div><div class="bar"><i id="tp"></i></div><div class="btn" data-pump>🛞 PUMP!</div>`;
      let p = .04; const tyre = box.querySelector('#tyre'), bar = box.querySelector('#tp');
      ctl.say('Tap PUMP quickly until the tyre is full!');
      const pump = () => { p = Math.min(1, p + .075); tone(260 + p * 380, .07, 'triangle', .07); if (p >= 1) ctl.win(); };
      box.querySelector('[data-pump]').addEventListener('pointerdown', (e) => { e.preventDefault(); pump(); });
      return { tick(dt) { p = Math.max(0, p - dt * .09); tyre.style.transform = `scale(${.62 + p * .38})`; bar.style.width = (p * 100) + '%'; }, solve() { p = 1; ctl.win(); } };
    },
    fuel(box, ctl) {
      box.innerHTML = `<div class="row" style="gap:20px"><div style="position:relative;width:70px;height:170px;border-radius:12px;border:4px solid #fff7;background:#0005;overflow:hidden"><div id="fz" style="position:absolute;left:0;right:0;bottom:78%;height:14%;background:#3fbf7f88;border-top:3px solid #9be37a;border-bottom:3px solid #9be37a"></div><div id="ff" style="position:absolute;left:0;right:0;bottom:0;height:0;background:linear-gradient(#f0a030,#c06a10)"></div></div><div class="btn" data-hold>⛽ HOLD to pour</div></div>`;
      let lvl = 0, hold = false; const ff = box.querySelector('#ff'); ctl.say('Hold the button to pour fuel. Let go when the fuel is inside the green band.');
      const btn = box.querySelector('[data-hold]');
      const down = (e) => { e.preventDefault(); hold = true; btn.classList.add('on'); };
      const up = () => { if (!hold) return; hold = false; btn.classList.remove('on'); if (lvl >= .78 && lvl <= .92) { tone(700, .15, 'triangle'); ctl.win(); } else if (lvl > .05) { ctl.say(lvl < .78 ? 'Not enough fuel. Pour a bit more!' : 'Too much! It spilled. Try again.'); tone(170, .25, 'sawtooth'); if (lvl > .92) lvl = 0; } };
      btn.addEventListener('pointerdown', down); addEventListener('pointerup', up); btn.addEventListener('pointercancel', up);
      return { tick(dt) { if (hold) { lvl = Math.min(1.05, lvl + dt * .3); if (Math.random() < .3) tone(200 + lvl * 300, .04, 'sine', .03); } ff.style.height = Math.min(100, lvl * 100) + '%'; }, solve() { lvl = .85; hold = true; up(); }, stop() { removeEventListener('pointerup', up); } };
    },
    plugs(box, ctl) {
      const order = shuffle([1, 2, 3, 4]);
      box.innerHTML = `<div class="row" style="gap:14px;max-width:300px;margin:0 auto">${order.map(n => `<div class="pad" data-plug="${n}">🔌<small style="font-size:16px;margin-left:2px">${n}</small></div>`).join('')}</div>`;
      let next = 1; ctl.say('Screw the spark plugs in the right order: 1, 2, 3, 4.');
      box.onclick = (e) => { const p = e.target.closest('[data-plug]'); if (!p) return; const n = +p.dataset.plug; if (n === next) { p.style.background = '#2f8f4f'; p.style.borderColor = '#9be37a'; tone(500 + next * 120, .1, 'triangle'); next++; ctl.say(next > 4 ? '✔ All plugs are in!' : `Good! Now plug ${next}.`); if (next > 4) ctl.win(); } else { box.querySelectorAll('[data-plug]').forEach(q => { q.style.background = ''; q.style.borderColor = ''; shake(q); }); next = 1; tone(160, .25, 'sawtooth'); ctl.say('Wrong order. Start again with plug 1.'); } };
      return { solve() { next = 5; ctl.win(); } };
    },
    ignition(box, ctl) {
      box.innerHTML = `<div style="font-size:64px;line-height:1">🚗</div><div class="bar" style="height:20px"><i id="ip"></i></div><div class="btn" data-hold style="min-width:210px;font-size:22px">🔑 HOLD to start</div>`;
      let p = 0, hold = false; const bar = box.querySelector('#ip'), btn = box.querySelector('[data-hold]'); ctl.say('Everybody is done. Hold the button until the engine starts!');
      const down = (e) => { e.preventDefault(); hold = true; btn.classList.add('on'); }, up = () => { hold = false; btn.classList.remove('on'); };
      btn.addEventListener('pointerdown', down); addEventListener('pointerup', up); btn.addEventListener('pointercancel', up);
      return { tick(dt) { if (hold) { p += dt / 1.8; if (Math.random() < .5) tone(80 + p * 140, .06, 'sawtooth', .05); if (p >= 1) { p = 1; tone(110, .6, 'sawtooth', .12, 260); ctl.win(); } } else p = Math.max(0, p - dt * .8); bar.style.width = p * 100 + '%'; }, solve() { p = 1; ctl.win(); }, stop() { removeEventListener('pointerup', up); } };
    },
    prop(box, ctl) {
      box.innerHTML = `<div id="bolts" style="font-size:34px;letter-spacing:10px;margin-bottom:6px">⚪⚪⚪</div><div class="bar" style="height:30px"><div class="zone" id="pz"></div><div class="mark" id="pm"></div></div><div class="btn" data-hit>🔧 TIGHTEN</div>`;
      let u = 0, dir = 1, z0 = .4, hits = 0; const zone = box.querySelector('#pz'), mark = box.querySelector('#pm'), bolts = box.querySelector('#bolts'), W = .22;
      const place = () => { z0 = .1 + Math.random() * (.8 - W); zone.style.left = z0 * 100 + '%'; zone.style.width = W * 100 + '%'; }; place();
      ctl.say('Tap TIGHTEN when the white marker is inside the green zone. 3 bolts!');
      box.querySelector('[data-hit]').addEventListener('pointerdown', (e) => { e.preventDefault(); if (u >= z0 && u <= z0 + W) { hits++; bolts.textContent = '🔩'.repeat(hits) + '⚪'.repeat(3 - hits); tone(500 + hits * 150, .12, 'triangle'); if (hits >= 3) { ctl.say('✔ Propeller is on!'); ctl.win(); } else { ctl.say(`Bolt ${hits} is tight! ${3 - hits} to go.`); place(); } } else { tone(160, .2, 'sawtooth'); shake(mark); ctl.say('Missed! Wait for the green zone.'); } });
      return { tick(dt) { u += dir * dt * (.7 + hits * .18); if (u > 1) { u = 1; dir = -1; } if (u < 0) { u = 0; dir = 1; } mark.style.left = u * 100 + '%'; }, solve() { hits = 3; ctl.win(); } };
    },
    engine(box, ctl) {
      const cols = ['#e74c3c', '#3498db', '#f1c40f', '#2ecc71'];
      box.innerHTML = `<div class="row" style="gap:14px;max-width:300px;margin:0 auto">${cols.map((c, i) => `<div class="pad" data-pipe="${i}" style="background:${c}55;border-color:${c}"></div>`).join('')}</div>`;
      const seq = Array.from({ length: 4 }, () => Math.floor(Math.random() * 4)); let showing = true, pos = 0, timers = [];
      const pads = [...box.querySelectorAll('[data-pipe]')], lit = (i, on) => { pads[i].style.background = on ? cols[i] : cols[i] + '55'; };
      const play = () => { showing = true; pos = 0; ctl.say('Watch the pipes light up …'); seq.forEach((s, k) => { timers.push(setTimeout(() => { lit(s, true); tone(330 + s * 110, .25, 'triangle'); }, 900 + k * 800)); timers.push(setTimeout(() => lit(s, false), 900 + k * 800 + 520)); }); timers.push(setTimeout(() => { showing = false; ctl.say('Now you: tap the pipes in the same order!'); }, 900 + seq.length * 800)); };
      play();
      box.onclick = (e) => { const p = e.target.closest('[data-pipe]'); if (!p || showing) return; const i = +p.dataset.pipe; lit(i, true); setTimeout(() => lit(i, false), 200); if (i === seq[pos]) { tone(330 + i * 110, .15, 'triangle'); pos++; if (pos >= seq.length) { ctl.say('✔ Engine connected!'); ctl.win(); } else ctl.say(`${pos} of ${seq.length} …`); } else { tone(160, .3, 'sawtooth'); shake(p); ctl.say('Wrong pipe! Watch again.'); showing = true; timers.push(setTimeout(play, 700)); } };
      return { solve() { pos = seq.length; ctl.win(); }, stop() { timers.forEach(clearTimeout); } };
    },
    wing(box, ctl) {
      box.innerHTML = `<div id="wt" style="position:relative;height:54px;border-radius:27px;background:#0006;border:3px solid #fff5;touch-action:none;margin:6px 4px"><div class="zone" id="wz" style="border-radius:20px"></div><div id="wk" style="position:absolute;top:3px;width:42px;height:42px;margin-left:-21px;border-radius:50%;background:#f0a860;box-shadow:0 0 10px #000a;left:50%"></div></div><div class="bar"><i id="wp"></i></div>`;
      const trk = box.querySelector('#wt'), knob = box.querySelector('#wk'), zone = box.querySelector('#wz'), bar = box.querySelector('#wp'); let x = .5, p = 0, t = 0, drag = false; const W = .26;
      ctl.say('Drag the orange knob and keep it inside the green zone while it drifts. Hold it steady!');
      const mv = (e) => { const r = trk.getBoundingClientRect(); x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
      trk.addEventListener('pointerdown', (e) => { e.preventDefault(); drag = true; try { trk.setPointerCapture(e.pointerId); } catch (_) { } mv(e); }); trk.addEventListener('pointermove', (e) => { if (drag) mv(e); }); const end = () => { drag = false; }; trk.addEventListener('pointerup', end); trk.addEventListener('pointercancel', end);
      return { tick(dt) { t += dt; const c = .5 + Math.sin(t * .9) * .27 + Math.sin(t * 2.1) * .08, z0 = Math.max(0, Math.min(1 - W, c - W / 2)); zone.style.left = z0 * 100 + '%'; zone.style.width = W * 100 + '%'; knob.style.left = x * 100 + '%'; if (x >= z0 && x <= z0 + W) { p += dt / 3.2; if (Math.random() < .1) tone(500 + p * 400, .05, 'sine', .03); } else p = Math.max(0, p - dt * .35); bar.style.width = Math.min(100, p * 100) + '%'; if (p >= 1) { ctl.say('✔ The flap is fixed!'); ctl.win(); } }, solve() { p = 1; ctl.win(); } };
    },
    fish(box, ctl) {
      box.innerHTML = `<svg viewBox="0 0 320 170" width="100%" style="display:block;border-radius:12px;background:linear-gradient(#9fd3ff 0 38%,#1c6fa8 38%,#0a3a63)"><path id="rod" d="M20 150 Q60 70 120 36" stroke="#6b3f1d" stroke-width="5" fill="none" stroke-linecap="round"/><path id="line" d="M120 36 L215 110" stroke="#fff" stroke-width="1.5" fill="none"/><g id="prt" transform="translate(215,150)"><circle r="18" fill="#7cf0ff" opacity=".35"/><circle r="9" fill="#d8fbff"/><text y="5" font-size="13" text-anchor="middle">⚙️</text></g><path d="M0 64 Q40 58 80 64 T160 64 T240 64 T320 64" stroke="#ffffff88" stroke-width="2" fill="none"/></svg><div style="display:flex;gap:10px;align-items:center;margin-top:8px"><div style="flex:1"><div class="bar" style="height:20px"><div class="zone" style="left:35%;width:37%"></div><div class="mark" id="ft" style="left:0"></div></div><small style="opacity:.75">line tension: keep the white marker in the green zone</small></div></div><div class="bar"><i id="fp"></i></div><div class="btn" data-hold style="min-width:210px;font-size:21px">🎣 HOLD to reel</div>`;
      let T = 0, P = 0, hold = false, tug = 0, nextTug = 1.5 + Math.random() * 1.5, snapCd = 0;
      const btn = box.querySelector('[data-hold]'), mk = box.querySelector('#ft'), bar = box.querySelector('#fp'), prt = box.querySelector('#prt'), line = box.querySelector('#line'), rod = box.querySelector('#rod');
      ctl.say('Hold REEL to pull the part up. Keep the tension in the green zone. When the part TUGS, let go!');
      const down = (e) => { e.preventDefault(); hold = true; btn.classList.add('on'); }, up = () => { hold = false; btn.classList.remove('on'); };
      btn.addEventListener('pointerdown', down); addEventListener('pointerup', up); btn.addEventListener('pointercancel', up);
      return {
        tick(dt) {
          nextTug -= dt; if (nextTug <= 0 && tug <= 0) { tug = .8; nextTug = 2 + Math.random() * 1.6; ctl.say('💥 TUG! Let go for a moment!'); tone(150, .3, 'square', .06); }
          if (tug > 0) tug -= dt;
          T += (hold ? .8 : -.95) * dt + (tug > 0 ? 1.0 * dt : 0); T = Math.max(0, T);
          if (snapCd > 0) snapCd -= dt;
          if (T >= .98 && snapCd <= 0) { snapCd = 1; T = .3; P = Math.max(0, P - .18); ctl.say('Careful! The line almost snapped. Let go more often.'); tone(120, .35, 'sawtooth', .1); }
          else if (T >= .35 && T <= .72) { P += dt * .15; if (tug <= 0 && ctl.msgIs('💥')) ctl.say('Good, reel it in!'); if (Math.random() < .08) tone(350 + P * 500, .05, 'sine', .03); }
          else if (T < .35) P = Math.max(0, P - dt * .04);
          if (P >= 1) { P = 1; tone(520, .5, 'triangle', .12, 880); ctl.say('✔ You caught the plane part!'); ctl.win(); }
          mk.style.left = Math.min(100, T * 100) + '%'; bar.style.width = P * 100 + '%';
          const py = 150 - P * 100 + Math.sin(performance.now() / 300) * 2, px = 215 - P * 60;
          prt.setAttribute('transform', `translate(${px},${py})`); line.setAttribute('d', `M${120 - T * 12} ${36 + T * 6} L${px} ${py}`); rod.setAttribute('d', `M20 150 Q${60 + T * 10} ${70 + T * 12} ${120 - T * 12} ${36 + T * 6}`);
        },
        solve() { P = 2; }, stop() { removeEventListener('pointerup', up); },
      };
    },
  };

  const api = {
    get active() { return cur ? cur.id : null; },
    start(id, o = {}) {
      if (cur) api.stop(); const info = JOB_INFO[id], G = GAMES[id]; if (!info || !G) return false;
      root.innerHTML = `<div id="mgb"><div class="mgh">${o.head || 'Team job'}</div><h2>${info.ic} ${info.name}</h2><p class="mgp"></p><div id="mgc"></div><div class="mgs"></div>${o.onCancel ? '<div class="btn" data-cancel style="min-width:0;padding:7px 16px;font-size:14px;background:#ffffff22;color:#fff;margin-top:10px">✕ Not now</div>' : ''}</div>`; root.style.display = 'flex';
      if (o.onCancel) root.querySelector('[data-cancel]').onclick = () => { api.stop(); o.onCancel(id); };
      const say = (t) => { const p = $('.mgp'); if (p) p.textContent = t; }, st = $('.mgs');
      let finished = false, ctl;
      ctl = { say, msgIs: (s) => (($('.mgp') || {}).textContent || '').startsWith(s), win() { if (finished) return; finished = true; st.textContent = '✔ Done!'; st.classList.add('ok'); tone(660, .25, 'triangle', .1, 990); setTimeout(() => { if (cur && cur.id === id) { api.stop(); o.onDone && o.onDone(id); } }, 900); } };
      const game = G($('#mgc'), ctl) || {}; cur = { id, game, raf: 0, last: performance.now() };
      const loop = (now) => { if (!cur || cur.game !== game) return; const dt = Math.min(.1, (now - cur.last) / 1000); cur.last = now; if (!finished && game.tick) game.tick(dt); cur.raf = requestAnimationFrame(loop); };
      cur.raf = requestAnimationFrame(loop); return true;
    },
    stop() { if (!cur) return; cancelAnimationFrame(cur.raf); try { cur.game.stop && cur.game.stop(); } catch (_) { } cur = null; root.style.display = 'none'; root.innerHTML = ''; },
    solve() { if (cur && cur.game.solve) cur.game.solve(); },
  };
  return api;
}
