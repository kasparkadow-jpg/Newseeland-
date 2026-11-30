// Teamspiel: 4 Rollen (Fahrer, Drohnenpilot, Naturforscher, Bergführer), Rad-Menü per langem Drücken, Missionen, Wetter, Karte
import * as THREE from 'three/webgpu';
import { heightAt, slopeAt, inPool, waterAt, maskAt, W } from './world.js';
import { createCar, createDrone, createLife, dist2 } from './vehicles.js';

const SPECIES = {
  kiwi: { en: 'Kiwi', mi: 'Kiwi', ipa: '/ˈkiːwi/', say: 'The kiwi is a flightless bird. It sleeps during the day and hunts for worms at night.' },
  tui: { en: 'Tūī', mi: 'Tūī', ipa: '/ˈtuːiː/', say: 'The tūī can sing with two voices at once. It drinks nectar from flowers.' },
  treefern: { en: 'Tree fern', mi: 'Ponga / Mamaku', ipa: '/ˈpɒŋə/', say: 'Tree ferns are very old plants. New fronds unroll slowly in the shape of a koru.' },
  cabbage: { en: 'Cabbage tree', mi: 'Tī kōuka', ipa: '/tiː ˈkoʊkə/', say: 'Māori used the cabbage tree for food and to make strong rope.' },
  hiker: { en: 'Hiker', mi: '', ipa: '', say: 'A lost hiker. She needs our help.' },
};
const ROLE = {
  car: { ic: '🚗', de: 'Fahrer', en: 'Driver', col: '#e8742a', desc: 'Auto, Mitfahrer, Transport' },
  drone: { ic: '🛸', de: 'Drohnenpilot', en: 'Drone pilot', col: '#3aa0e8', desc: 'Aufklärung aus der Luft' },
  bio: { ic: '🔬', de: 'Naturforscher', en: 'Naturalist', col: '#5bc46a', desc: 'Scannen, Proben, Fotos' },
  guide: { ic: '⛑️', de: 'Bergführer', en: 'Mountain guide', col: '#e8c13a', desc: 'Erste Hilfe, Seil, Funk' },
};
const EM = [430, -240], HELP_MS = 2500;

export function createTeam(ctx) {
  const { scene, camera, player, net, info, $, sound, thermalU } = ctx;
  const S = { role: null, flags: new Set(), marks: [], stamina: 100, score: 0, cd: {}, scoutUntil: 0, lure: null, bag: 3, ropes: [], crateOpen: null, started: false, menuOpen: false, pull: null, tripleDone: false };
  try { S.role = localStorage.getItem('rangerRole') || null; if (!ROLE[S.role]) S.role = null; } catch (_) { }
  { const rq = new URLSearchParams(location.search).get('role'); if (rq && ROLE[rq]) S.role = rq; }
  const online = () => net.ws && net.ws.readyState === 1 && net.id >= 0;

  // ---------- CSS / DOM ----------
  const css = document.createElement('style'); css.textContent = `
  #roles{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:10px auto 0;width:min(94vw,640px)}
  .rolechip{width:calc(25% - 8px);min-width:112px;padding:6px 4px;border-radius:14px;border:2px solid #ffffff33;background:#0006;color:#fff;font-size:13px;line-height:1.25;cursor:pointer;text-align:center}
  .rolechip b{display:block;font-size:15px}.rolechip i{font-style:normal;display:block;font-size:22px}.rolechip.sel{border-color:var(--c);background:#ffffff18}.rolechip.taken{opacity:.35;pointer-events:none}
  #roleBadge{position:fixed;left:50%;transform:translateX(-50%);top:max(46px,calc(env(safe-area-inset-top) + 34px));z-index:3;font-size:13px;pointer-events:none;text-shadow:0 1px 4px #000;text-align:center}
  #bars{position:fixed;left:50%;transform:translateX(-50%);bottom:max(40px,calc(env(safe-area-inset-bottom) + 30px));z-index:3;display:flex;gap:10px;pointer-events:none}
  .bar{width:90px;height:7px;border-radius:4px;background:#00000066;overflow:hidden}.bar i{display:block;height:100%;width:100%;background:#7ad87a}
  #mission{position:fixed;left:12px;top:calc(max(14px,env(safe-area-inset-top)) + 84px);z-index:3;width:min(260px,44vw);font-size:12px;line-height:1.35;text-shadow:0 1px 3px #000;pointer-events:none}
  #mission h4{margin:0 0 3px;font-size:13px}#mission div{margin:2px 0}#mission .done{opacity:.5;text-decoration:line-through}#mission small{opacity:.7;display:block}
  #mini{position:fixed;right:12px;bottom:max(14px,env(safe-area-inset-bottom));width:140px;height:140px;border-radius:50%;z-index:3;border:2px solid #ffffff55;background:#000a;pointer-events:none}
  #radial{position:fixed;inset:0;z-index:9;display:none}
  .rbtn{position:absolute;width:84px;height:84px;margin:-42px 0 0 -42px;border-radius:50%;border:2px solid var(--c);background:#10141ce8;color:#fff;text-align:center;font-size:11px;line-height:1.15;display:flex;flex-direction:column;align-items:center;justify-content:center;touch-action:none}
  .rbtn i{font-style:normal;font-size:28px;line-height:1}.rbtn.cd{opacity:.4}.rbtn.hot{background:var(--c);color:#111}.rbtn small{opacity:.75;font-size:9px}
  #rcenter{position:absolute;width:58px;height:58px;margin:-29px 0 0 -29px;border-radius:50%;background:#000a;border:2px solid #ffffff66;color:#fff;font-size:22px;display:flex;align-items:center;justify-content:center}
  #toast{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(max(14px,env(safe-area-inset-bottom)) + 70px);z-index:8;display:flex;flex-direction:column;gap:6px;align-items:center;pointer-events:none;width:min(92vw,520px)}
  .tmsg{background:#0a0d14ee;border:1px solid #ffffff44;border-radius:12px;padding:8px 14px;font-size:14px;text-align:center;animation:tin .25s}.tmsg small{display:block;opacity:.7;font-size:12px}
  @keyframes tin{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
  #ctxbtn{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(max(14px,env(safe-area-inset-bottom)) + 120px);z-index:6;padding:12px 22px;border-radius:999px;background:#f0a860;color:#2a1408;font-weight:650;display:none;cursor:pointer}
  #card{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:10;width:min(86vw,420px);background:#0a0d14f2;border:2px solid #ffffff44;border-radius:16px;padding:16px;display:none;font-size:15px}
  #card h3{margin:0 0 4px}#card .ipa{opacity:.6}#card .btns{display:flex;gap:10px;margin-top:12px}#card button{flex:1;padding:10px;border-radius:10px;border:0;background:#f0a860;color:#2a1408;font:inherit;font-weight:650}
  #flash{position:fixed;inset:0;background:#fff;opacity:0;pointer-events:none;z-index:9;transition:opacity .4s}
  #thermalHud{position:fixed;inset:0;pointer-events:none;z-index:2;display:none;box-shadow:inset 0 0 120px #000b;color:#ffb060;font:12px ui-monospace,monospace}
  `;
  document.head.appendChild(css);
  const el = (tag, id, parent = document.body) => { const e = document.createElement(tag); if (id) e.id = id; parent.appendChild(e); return e; };
  const badge = el('div', 'roleBadge'), bars = el('div', 'bars'), mission = el('div', 'mission'), mini = el('canvas', 'mini'), radial = el('div', 'radial'), toastBox = el('div', 'toast'), ctxbtn = el('div', 'ctxbtn'), card = el('div', 'card'), flash = el('div', 'flash'), thHud = el('div', 'thermalHud');
  mini.width = mini.height = 280; bars.innerHTML = '<div class="bar" title="Ausdauer"><i id="bSta"></i></div><div class="bar" style="display:none" id="bBatW"><i id="bBat" style="background:#5ab4ff"></i></div>';
  thHud.innerHTML = '<div style="position:absolute;left:14px;top:90px">THERMAL · FLIR</div>';
  badge.style.display = mission.style.display = mini.style.display = bars.style.display = 'none';

  const toast = (en, de = '', ms = 4200) => { const m = document.createElement('div'); m.className = 'tmsg'; m.innerHTML = en + (de ? `<small>${de}</small>` : ''); toastBox.appendChild(m); while (toastBox.children.length > 3) toastBox.firstChild.remove(); setTimeout(() => m.remove(), ms); };
  const speak = (txt) => { try { const u = new SpeechSynthesisUtterance(txt); u.lang = 'en-GB'; u.rate = .92; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (_) { } };
  const blip = (f = 600, d = .12, type = 'sine', g = .12, f2 = 0) => { try { const ac = sound.ac; if (!ac) return; const o = ac.createOscillator(), gn = ac.createGain(); o.type = type; o.frequency.value = f; if (f2) o.frequency.linearRampToValueAtTime(f2, ac.currentTime + d); gn.gain.value = g; gn.gain.exponentialRampToValueAtTime(.001, ac.currentTime + d); o.connect(gn); gn.connect(ac.destination); o.start(); o.stop(ac.currentTime + d); } catch (_) { } };
  const horn = (gain = .22) => { try { const ac = sound.ac; if (!ac) return; for (const f of [349, 440]) { const o = ac.createOscillator(), g = ac.createGain(); o.type = 'sawtooth'; o.frequency.value = f; g.gain.value = gain * .4; g.gain.setTargetAtTime(0, ac.currentTime + .35, .05); const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400; o.connect(lp); lp.connect(g); g.connect(ac.destination); o.start(); o.stop(ac.currentTime + .6); } } catch (_) { } };

  // ---------- Hilfsfunktionen ----------
  const has = (k) => S.flags.has(k);
  const setFlag = (k) => { if (S.flags.has(k)) return; S.flags.add(k); net.send({ t: 'flag', k }); };
  const roleHolders = () => { const set = new Set(); if (S.role) set.add(S.role); for (const p of net.roster) if (p.id !== net.id && p.role) set.add(p.role); return set; };
  const people = () => { const out = [{ id: net.id, x: player.x, z: player.z, me: true }]; for (const [id, o] of net.others) if (o.seen) out.push({ id, x: o.x, z: o.z }); return out; };
  const dp = (x, z) => Math.hypot(player.x - x, player.z - z);
  const camPos = () => player.view || { x: player.x, y: player.camY || player.y, z: player.z };

  // ---------- Fahrzeug, Drohne, Leben ----------
  const car = createCar({ scene, player, net, onSeat: (seat) => { updateCtx(); if (seat >= 0) toast(seat === 0 ? 'You are driving.' : 'You are a passenger.', seat === 0 ? 'Du fährst: WASD / Stick lenken.' : 'Du fährst mit – schau dich um.'); else toast('You got out.', 'Ausgestiegen.'); }, bump: () => blip(90, .15, 'square', .1) });
  const drone = createDrone({ scene, player, net, onDrone: (on, why) => { bars.querySelector('#bBatW').style.display = on ? '' : 'none'; if (why) toast(why); toast(on ? 'Drone airborne.' : 'Drone landed.', on ? 'Drohne fliegt: Stick bewegt, Blick steuert die Höhe.' : '', 2500); updateCtx(); }, setThermal: (v) => { thermalU.value = v ? 1 : 0; thHud.style.display = v ? 'block' : 'none'; } });
  const life = createLife({ scene, player, info, net });
  net.extra.team = S;

  // ---------- Markierungen & Ziele in 3D ----------
  const labelSprite = (txt, col) => { const c = document.createElement('canvas'); c.width = 256; c.height = 96; const x = c.getContext('2d'); x.fillStyle = 'rgba(8,10,18,.7)'; x.beginPath(); x.roundRect(6, 14, 244, 68, 30); x.fill(); x.strokeStyle = col; x.lineWidth = 4; x.stroke(); x.fillStyle = '#fff'; x.font = '600 34px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 128, 50); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, fog: false })); s.scale.set(9, 3.4, 1); s.renderOrder = 22; scene.add(s); return s; };
  const beam = (col) => { const b = new THREE.Mesh(new THREE.CylinderGeometry(.5, .5, 60, 10, 1, true), new THREE.MeshBasicNodeMaterial({ color: col, transparent: true, opacity: .3, depthWrite: false, side: THREE.DoubleSide, fog: false })); b.frustumCulled = false; b.renderOrder = 19; scene.add(b); return b; };
  const markObjs = [];
  const syncMarks = () => {
    while (markObjs.length < S.marks.length) markObjs.push({ b: beam(0xffd040), s: labelSprite('📍 Ziel', '#ffd040') });
    markObjs.forEach((o, i) => { const m = S.marks[i], on = !!m; o.b.visible = o.s.visible = on; if (on) { const y = heightAt(m.x, m.z); o.b.position.set(m.x, y + 30, m.z); o.s.position.set(m.x, y + 24, m.z); } });
  };
  const targetObjs = new Map();

  // ---------- Missionen ----------
  const HK = () => [life.hiker.x, life.hiker.z], PARK = life.park;
  const marksNear = (p, r) => S.marks.some(m => dist2([m.x, m.z], p) < r);
  const allNear = (p, r) => people().every(q => dist2([q.x, q.z], p) < r);
  const MISSIONS = [
    { id: 'm1', en: 'Lost hiker at Taranaki Falls', de: 'Verirrte Wanderin am Wasserfall', steps: [
      { r: 'drone', en: 'Find the hiker with the drone and mark her', de: 'Wanderin mit der Drohne finden und markieren', at: HK, ok: () => marksNear(HK(), 40) },
      { r: 'car', en: 'Drive the team to the hiker', de: 'Das Team zur Wanderin fahren', at: HK, ok: () => car.driverId >= 0 && car.near(HK()[0], HK()[1], 70) },
      { r: 'guide', en: 'Give the hiker first aid', de: 'Erste Hilfe leisten', at: HK, ok: () => has('hiker:healed') },
      { r: 'bio', en: 'Take a photo of the hiker', de: 'Beweisfoto machen', at: HK, ok: () => has('photo:hiker') },
      { r: 'all', en: 'Everyone back to the car park', de: 'Alle zurück zum Parkplatz', at: () => PARK, ok: () => has('hiker:healed') && allNear(PARK, 55) },
    ] },
    { id: 'm2', en: 'Wildlife census', de: 'Tierzählung', steps: [
      { r: 'bio', en: 'Scan three different species', de: 'Drei verschiedene Arten scannen', ok: () => [...S.flags].filter(f => f.startsWith('scan:')).length >= 3 },
      { r: 'bio', en: 'Photograph a kiwi', de: 'Einen Kiwi fotografieren', ok: () => has('photo:kiwi') },
      { r: 'drone', en: 'Spot a kiwi with the thermal camera', de: 'Kiwi mit der Wärmebildkamera finden', ok: () => has('thermal:kiwi') },
      { r: 'car', en: 'Drive to Emerald Lakes', de: 'Zu den Emerald Lakes fahren', at: () => EM, ok: () => car.driverId >= 0 && car.near(EM[0], EM[1], 90) },
      { r: 'guide', en: 'Radio: "All clear"', de: 'Funk: „Alles klar“', ok: () => has('radio:clear') },
    ] },
    { id: 'm3', en: 'Emerald Lakes water test', de: 'Wasserprobe an den Emerald Lakes', steps: [
      { r: 'car', en: 'Load the sample box into the trunk', de: 'Probenbox in den Kofferraum laden', at: () => [life.probe.x, life.probe.z], ok: () => has('crate:loaded') },
      { r: 'car', en: 'Deliver the box to Emerald Lakes', de: 'Box zu den Emerald Lakes bringen', at: () => EM, ok: () => has('crate:delivered') },
      { r: 'bio', en: 'Take an acid water sample', de: 'Saure Wasserprobe nehmen', ok: () => has('sample:acid') },
      { r: 'drone', en: 'Drop gloves near the lakes', de: 'Schutzhandschuhe am See abwerfen', at: () => EM, ok: () => has('drop:lakes') },
      { r: 'guide', en: 'Check the weather and radio "Fog is coming"', de: 'Wetter prüfen und Nebel melden', ok: () => has('weather:checked') && has('radio:fog') },
    ] },
  ];
  const missionIdx = () => { let i = 0; while (i < MISSIONS.length && has(MISSIONS[i].id + ':done')) i++; return i; };
  let missionHtml = '', missionT = 0;
  const stepDone = (mi, si) => has(`${MISSIONS[mi].id}s${si}`);
  const stepSkipped = (st) => st.r !== 'all' && !roleHolders().has(st.r);
  const updateMissions = (dt) => {
    missionT -= dt; if (missionT > 0) return; missionT = .7;
    const mi = missionIdx(); if (mi >= MISSIONS.length) { mission.innerHTML = '<h4>🏆 All missions complete!</h4><small>Alle Missionen geschafft – Punkte: ' + S.score + '</small>'; return; }
    const M = MISSIONS[mi]; let html = `<h4>🎯 ${M.en}</h4><small>${M.de}</small>`, all = true;
    M.steps.forEach((st, i) => {
      if (!stepDone(mi, i)) { let ok = false; try { ok = st.ok(); } catch (_) { } if (!ok && stepSkipped(st)) ok = true; if (ok) { setFlag(`${M.id}s${i}`); if (!has('x' + M.id + i)) { S.flags.add('x' + M.id + i); S.score += 100; blip(660, .1); blip(880, .18, 'sine', .1); toast('✔ ' + st.en, st.de, 3000); } } }
      const d = stepDone(mi, i); if (!d) all = false;
      const mine = st.r === S.role || st.r === 'all'; html += `<div class="${d ? 'done' : ''}">${ROLE[st.r] ? ROLE[st.r].ic : '👥'} ${st.en}${mine && !d ? ' ◀' : ''}</div>`;
    });
    if (all && !has(M.id + ':done')) { setFlag(M.id + ':done'); S.score += 300; toast('🏆 Mission complete: ' + M.en, M.de, 6000); speak('Mission complete. Well done, team!'); }
    mission.innerHTML = html;
  };

  // ---------- Wetter ----------
  const wx = () => { const t = (Date.now() / 1000) % 300; if (t < 170) return { ph: 'clear', f: 0, in: 170 - t }; if (t < 200) return { ph: 'warn', f: (t - 170) / 30 * .3, in: 200 - t }; if (t < 260) return { ph: 'fog', f: .3 + Math.min(1, (t - 200) / 10) * .7, in: 300 - t }; return { ph: 'clear', f: 1 - (t - 260) / 40, in: 300 - t + 170 }; };
  let wxPrev = 'clear';
  const applyWeather = (dt) => {
    const w = wx(); if (ctx.sky) { const f = Math.max(0, w.f); ctx.sky.fogDensity.value = .00022 * (1 + f * f * 9); ctx.cloud.value = .1 + .3 * f; }
    if (w.ph !== wxPrev) { if (w.ph === 'warn' && !roleHolders().has('guide')) toast('⚠ Fog is coming.', 'Nebel zieht auf – bleibt zusammen!'); if (w.ph === 'fog') { toast('Thick fog. Stay close to the car!', 'Dichter Nebel – Ausdauer sinkt schneller.'); } wxPrev = w.ph; }
    return w;
  };

  // ---------- Fähigkeiten ----------
  const cdOf = (k) => Math.max(0, (S.cd[k] || 0) - performance.now()) / 1000;
  const useCd = (k, s) => { S.cd[k] = performance.now() + s * 1000; };
  const nearestOther = (r) => { let b = null, bd = r; for (const p of people()) { if (p.me) continue; const d = dp(p.x, p.z); if (d < bd) { bd = d; b = p; } } return b; };
  const groundRay = () => { const c = drone.on ? player.view : null; const o = drone.on ? player.view : camPos(); const dir = new THREE.Vector3(); camera.getWorldDirection(dir); for (let d = 3; d < 2500; d += d < 200 ? 3 : 12) { const x = o.x + dir.x * d, y = o.y + dir.y * d, z = o.z + dir.z * d; if (y < heightAt(x, z)) return [x, z]; } return null; };
  const A = {
    carToggle() { const r = car.toggle(); if (r === 'far') toast('Too far from the car.', 'Zu weit vom Auto entfernt (näher als 6 m).'); },
    turbo() { if (!car.meDriver) return toast('Only while driving.', 'Nur beim Fahren.'), false; car.turbo(); blip(180, .5, 'sawtooth', .1, 420); toast('⚡ Turbo!', '', 1500); },
    hornLights() { car.setLights(!car.lights); horn(); net.send({ t: 'ev', k: 'horn', d: { x: car.st.x, z: car.st.z } }); toast(car.lights ? '💡 Lights on' : '💡 Lights off', car.lights ? 'Scheinwerfer an' : 'Scheinwerfer aus', 1500); },
    tow() {
      const o = nearestOther(25); if (!o) return toast('No teammate within 25 m.', 'Kein Teammitglied in 25 m Nähe.'), false;
      net.send({ t: 'ev', k: 'pull', to: o.id, d: { x: car.st.x, z: car.st.z } }); toast('🪢 Rope attached – pulling teammate.', 'Seil befestigt, Teammitglied wird gezogen.');
    },
    trunk() {
      const P = [life.probe.x, life.probe.z];
      if (!has('crate:loaded') && car.near(P[0], P[1], 12)) { setFlag('crate:loaded'); life.probe.g.visible = false; toast('🧳 Sample box loaded.', 'Probenbox ist im Kofferraum.'); return; }
      if (has('crate:loaded') && !has('crate:delivered')) { if (car.near(EM[0], EM[1], 70)) { setFlag('crate:delivered'); life.probe.g.visible = true; life.probe.x = car.st.x + 3; life.probe.z = car.st.z; life.probe.g.position.set(life.probe.x, heightAt(life.probe.x, life.probe.z), life.probe.z); toast('📦 Box delivered.', 'Box am See abgeliefert.'); } else toast('Trunk: sample box. Drive to Emerald Lakes.', 'Kofferraum: Probenbox. Fahre zu den Emerald Lakes.'); return; }
      toast('Trunk is empty.', 'Der Kofferraum ist leer. Die gelbe Kiste liegt am Parkplatz.');
    },
    drone() { if (drone.on) drone.stop(); else { if (drone.bat < 8) return toast('Battery too low. Charge at the car.', 'Akku zu leer – am Auto laden.'), false; if (player.mode !== 'walk') return toast('Get out of the car first.', 'Erst aussteigen.'), false; drone.start(); } },
    mark() {
      const r = groundRay(); if (!r) return toast('No ground in sight.', 'Kein Boden im Blick.'), false;
      if (S.marks.some(m => dist2([m.x, m.z], r) < 12)) { net.send({ t: 'mark', a: 'clear', x: r[0], z: r[1] }); toast('📍 Marker removed.', 'Markierung entfernt.', 1800); }
      else { net.send({ t: 'mark', x: r[0], z: r[1] }); if (!online()) { S.marks.push({ x: r[0], z: r[1] }); syncMarks(); } toast('📍 Marker set for the team.', 'Markierung für alle gesetzt.', 2200); }
    },
    thermal() { const v = !drone.thermal; drone.setThermal(v); toast(v ? '🌡 Thermal camera on.' : 'Thermal camera off.', v ? 'Wärmebild: Tiere und Menschen leuchten orange.' : '', 2500); },
    dropPkg() {
      if (!drone.on) return toast('Start the drone first.', 'Erst die Drohne starten.'), false;
      const x = drone.x, z = drone.z; life.drop(x, z, Math.max(10, drone.y - heightAt(x, z))); net.send({ t: 'ev', k: 'drop', d: { x, z, h: Math.max(10, drone.y - heightAt(x, z)) } });
      if (dist2([x, z], EM) < 90) setFlag('drop:lakes'); toast('📦 Package dropped.', 'Paket abgeworfen: Wasser und Handschuhe.', 2500); blip(300, .4, 'sine', .08, 120);
    },
    battery() {
      if (car.near(player.x, player.z, 8) || car.near(drone.x, drone.z, 8)) { if (drone.on) return toast('Land near the car to charge.', 'Zum Laden neben dem Auto landen.'), false; drone.bat = 100; toast('🔋 Battery fully charged.', 'Akku voll geladen.'); }
      else toast(`🔋 Battery ${Math.round(drone.bat)} s.  Charging at the car is fast.`, `Akku ${Math.round(drone.bat)} s. Am Auto laden geht schnell.`);
    },
    scan() {
      const t = scanTarget(); if (!t) return toast('Nothing to scan.', 'Nichts zum Scannen im Blick (Tier oder Pflanze zielen, unter 45 m).'), false;
      showCard(t.id); setFlag('scan:' + t.id); blip(900, .1); blip(1300, .15);
    },
    probe() {
      const w = waterAt(player.x, player.z) != null || dp(life.hiker.x, 0) < 0; let kind = null;
      if (inPool(player.x, player.z, 7)) kind = 'acid';
      else if (waterAt(player.x, player.z) != null || info.creek.some(c => Math.hypot(c[0] - player.x, c[1] - player.z) < 8) || Math.hypot(player.x - info.falls.pool.x, player.z - info.falls.pool.z) < 25) kind = 'stream';
      else if (Math.hypot(player.x - info.blueLake.x, player.z - info.blueLake.z) < info.blueLake.r + 25) kind = 'blue';
      if (!kind) return toast('No water nearby.', 'Kein Wasser in der Nähe – geh näher ans Ufer.'), false;
      setFlag('sample:' + kind); const txt = { acid: ['Emerald Lakes: pH 2.8 – very acidic!', 'pH 2,8 – sehr sauer, nicht anfassen!'], stream: ['Stream: pH 7.1 – clean water.', 'Bach: pH 7,1 – sauberes Wasser.'], blue: ['Blue Lake: pH 6.4 – sacred (tapu).', 'Blue Lake: pH 6,4 – heilig (tapu).'] }[kind]; toast('🧪 Sample taken. ' + txt[0], txt[1], 6000); speak(txt[0]);
    },
    lure() { S.lure = { x: player.x, z: player.z, until: performance.now() + 14000 }; blip(1500, .12, 'sine', .1, 2400); setTimeout(() => blip(1900, .1, 'sine', .08, 1300), 220); setTimeout(() => blip(1500, .15, 'sine', .08, 2600), 520); toast('🎵 Bird call – animals come closer.', 'Tierruf: Tiere kommen näher (14 s).', 3000); },
    camera() {
      flash.style.transition = 'none'; flash.style.opacity = .85; requestAnimationFrame(() => { flash.style.transition = 'opacity .5s'; flash.style.opacity = 0; }); blip(2000, .04, 'square', .05);
      const t = life.nearestVisible(camera, 45, .9); if (!t) return toast('📷 Photo saved (no subject).', 'Foto gespeichert – kein Motiv im Bild.', 2500);
      setFlag('photo:' + t.id); toast(`📷 Photo of "${SPECIES[t.id] ? SPECIES[t.id].en : t.name}" saved.`, 'Foto gespeichert!', 3500);
    },
    lexicon() { showLexicon(); },
    heal() {
      const hk = dp(life.hiker.x, life.hiker.z) < 6, o = nearestOther(6);
      if (hk && !has('hiker:healed')) { setFlag('hiker:healed'); S.score += 50; blip(520, .3, 'sine', .1, 780); return toast('🩹 First aid given to the hiker. "Thank you!"', 'Wanderin versorgt. „Danke!“', 5000), speak('Thank you so much! I was so cold.'); }
      if (o) { net.send({ t: 'ev', k: 'heal', to: o.id, d: {} }); toast('🩹 Teammate healed.', 'Teammitglied versorgt.', 2500); blip(520, .3, 'sine', .1, 780); return; }
      toast('Nobody within 6 m.', 'Niemand in 6 m Nähe.'); return false;
    },
    rope() {
      if (S.ropes.length >= 4) S.ropes.shift().g.removeFromParent();
      let gx = 0, gz = 0; const e = 3; gx = heightAt(player.x + e, player.z) - heightAt(player.x - e, player.z); gz = heightAt(player.x, player.z + e) - heightAt(player.x, player.z - e); const l = Math.hypot(gx, gz) || 1;
      addRope(player.x, player.z, gx / l, gz / l); net.send({ t: 'ev', k: 'rope', d: { x: player.x, z: player.z, dx: gx / l, dz: gz / l } }); toast('🧗 Climbing rope fixed uphill.', 'Kletterseil gespannt – hier geht’s leichter bergauf.', 3500);
    },
    weather() {
      const w = wx(); setFlag('weather:checked'); const msg = w.ph === 'fog' ? [`Fog right now! It clears in ${Math.round(w.in)} s.`, `Nebel jetzt – klart in ${Math.round(w.in)} s auf.`] : [`Fog in ${Math.round(w.in)} s.`, `Nebel in ${Math.round(w.in)} s – plant eure Wege.`];
      toast('⛈ Weather: ' + msg[0], msg[1], 6000); speak(msg[0]); net.send({ t: 'ev', k: 'wx', d: { s: Math.round(w.in), ph: w.ph } });
    },
    radio(i) {
      const R = [['Need help!', 'Hilfe!'], ['Where are you?', 'Wo seid ihr?'], ['All clear.', 'Alles klar.'], ['Hiker found!', 'Wanderin gefunden!'], ['Fog is coming!', 'Nebel zieht auf!']][i];
      net.send({ t: 'ev', k: 'radio', d: { i } }); toast('📻 You: ' + R[0], R[1], 3000); speak(R[0]); blip(1200, .05, 'square', .05);
      if (i === 2) setFlag('radio:clear'); if (i === 4) setFlag('radio:fog'); if (i === 3) setFlag('radio:found');
    },
    backpack() {
      if (car.near(player.x, player.z, 8)) { S.bag = 3; return toast('🎒 Backpack refilled at the car.', 'Rucksack am Auto aufgefüllt.'); }
      if (S.bag <= 0) return toast('Backpack empty – refill at the car.', 'Rucksack leer – am Auto auffüllen.'), false;
      S.bag--; S.stamina = 100; for (const p of people()) if (!p.me && dp(p.x, p.z) < 12) net.send({ t: 'ev', k: 'water', to: p.id, d: {} });
      toast(`🎒 Water & blankets shared (${S.bag} left).`, `Wasser und Decken verteilt (noch ${S.bag}).`, 3000); blip(700, .2, 'sine', .08);
    },
  };
  const MENU = {
    car: [{ ic: '🚪', de: 'Ein-/Aussteigen', en: 'Get in / out', fn: A.carToggle }, { ic: '⚡', de: 'Turbo', en: 'Turbo', fn: A.turbo, cd: 14 }, { ic: '📯', de: 'Hupe & Licht', en: 'Horn & lights', fn: A.hornLights }, { ic: '🪢', de: 'Abschleppseil', en: 'Tow rope', fn: A.tow, cd: 8 }, { ic: '🧳', de: 'Kofferraum', en: 'Trunk', fn: A.trunk }],
    drone: [{ ic: '🛸', de: 'Aufklärung', en: 'Drone / recon', fn: A.drone }, { ic: '📍', de: 'Markieren', en: 'Mark target', fn: A.mark }, { ic: '🌡️', de: 'Thermalkamera', en: 'Thermal cam', fn: A.thermal }, { ic: '📦', de: 'Paket abwerfen', en: 'Drop package', fn: A.dropPkg, cd: 15 }, { ic: '🔋', de: 'Akku', en: 'Battery', fn: A.battery }],
    bio: [{ ic: '🔍', de: 'Scanner', en: 'Scanner', fn: A.scan }, { ic: '🧪', de: 'Probe', en: 'Sample', fn: A.probe, cd: 4 }, { ic: '🎵', de: 'Tierruf', en: 'Bird call', fn: A.lure, cd: 20 }, { ic: '📷', de: 'Kamera', en: 'Camera', fn: A.camera }, { ic: '📖', de: 'Lexikon', en: 'Lexicon', fn: A.lexicon }],
    guide: [{ ic: '🩹', de: 'Erste Hilfe', en: 'First aid', fn: A.heal, cd: 6 }, { ic: '🧗', de: 'Kletterseil', en: 'Climbing rope', fn: A.rope, cd: 10 }, { ic: '⛈️', de: 'Wetter', en: 'Weather', fn: A.weather }, { ic: '📻', de: 'Funk', en: 'Radio', sub: true }, { ic: '🎒', de: 'Rucksack', en: 'Backpack', fn: A.backpack, cd: 5 }],
  };
  const RADIO = [{ ic: '🆘', de: 'Hilfe!', en: 'Need help!' }, { ic: '❓', de: 'Wo seid ihr?', en: 'Where are you?' }, { ic: '✔️', de: 'Alles klar', en: 'All clear' }, { ic: '🧍', de: 'Wanderin gefunden', en: 'Hiker found' }, { ic: '☁️', de: 'Nebel kommt', en: 'Fog is coming' }].map((o, i) => ({ ...o, fn: () => A.radio(i) }));

  // ---------- Scanner, Karte, Lexikon ----------
  const scanTarget = () => {
    const t = life.nearestVisible(camera, 45, .93); let best = t && t.id !== 'hiker' ? { id: t.id, d: t.d } : null;
    const dir = new THREE.Vector3(); camera.getWorldDirection(dir); const c = camPos(), plants = info.spots || {};
    for (const [key, id] of [['tfern', 'treefern'], ['cabbage', 'cabbage']]) for (const s of (plants[key] || [])) { const dx = s[0] - c.x, dy = s[1] + 2 - c.y, dz = s[2] - c.z, d = Math.hypot(dx, dy, dz); if (d > 45 || d < 1) continue; const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / d; if (dot > .93 && (!best || d < best.d)) best = { id, d }; }
    return best;
  };
  const showCard = (id) => { const s = SPECIES[id]; if (!s) return; card.innerHTML = `<h3>${s.en}</h3><div class="ipa">${s.mi ? 'Māori: ' + s.mi + ' &nbsp;' : ''}${s.ipa}</div><p>${s.say}</p><div class="btns"><button id="cSay">🔊 Listen</button><button id="cOk">OK</button></div>`; card.style.display = 'block'; card.querySelector('#cSay').onclick = () => speak(s.en + '. ' + s.say); card.querySelector('#cOk').onclick = () => { card.style.display = 'none'; }; speak(s.en); };
  const showLexicon = () => {
    const ids = Object.keys(SPECIES).filter(k => k !== 'hiker' && has('scan:' + k));
    card.innerHTML = `<h3>📖 Lexicon</h3>` + (ids.length ? ids.map(k => `<div style="margin:6px 0"><b>${SPECIES[k].en}</b> <span class="ipa">${SPECIES[k].ipa}</span><br><small>${SPECIES[k].say}</small></div>`).join('') : '<p>Nothing scanned yet.<br><small>Noch nichts gescannt. Zielt mit dem Scanner auf Tiere und Pflanzen.</small></p>') + '<div class="btns"><button id="cOk">OK</button></div>'; card.style.display = 'block'; card.querySelector('#cOk').onclick = () => { card.style.display = 'none'; };
  };
  const mctx = mini.getContext('2d');
  const drawMini = (w) => {
    const c = mctx, N = 280, R = Date.now() < S.scoutUntil || drone.anyFlying() ? 520 : 220, sc = N / 2 / R; c.clearRect(0, 0, N, N); c.save(); c.translate(N / 2, N / 2);
    c.beginPath(); c.arc(0, 0, N / 2 - 2, 0, 7); c.clip(); c.rotate(player.yaw);   // Blickrichtung nach oben
    const P = (x, z) => [(x - player.x) * sc, (z - player.z) * sc];
    c.strokeStyle = '#ffffff22'; c.lineWidth = 1; for (const r of [R / 3, 2 * R / 3]) { c.beginPath(); c.arc(0, 0, r * sc, 0, 7); c.stroke(); }
    // Weg
    c.strokeStyle = '#f0a86066'; c.lineWidth = 3; c.beginPath(); (info.path || []).forEach((p, i) => { const [x, y] = P(p[0], p[1]); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke();
    c.fillStyle = '#3aa0e855'; for (const p of info.pools) { const [x, y] = P(p.x, p.z); c.beginPath(); c.arc(x, y, Math.max(3, p.a * sc), 0, 7); c.fill(); }
    { const [x, y] = P(info.falls.pool.x, info.falls.pool.z); c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); const b = info.blueLake, [bx, by] = P(b.x, b.z); c.beginPath(); c.arc(bx, by, b.r * sc, 0, 7); c.fill(); }
    // Markierungen & Ziele
    c.fillStyle = '#ffd040'; for (const m of S.marks) { const [x, y] = P(m.x, m.z); c.beginPath(); c.moveTo(x, y - 7); c.lineTo(x + 5, y); c.lineTo(x, y + 7); c.lineTo(x - 5, y); c.fill(); }
    if (R > 300 || Date.now() < S.scoutUntil) { const mi = missionIdx(); if (mi < MISSIONS.length) MISSIONS[mi].steps.forEach((st, i) => { if (!st.at || stepDone(mi, i)) return; const a = st.at(), [x, y] = P(a[0], a[1]); c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 8 + (Date.now() % 1000) / 160, 0, 7); c.stroke(); c.fillStyle = '#fff'; c.font = '14px sans-serif'; c.fillText('!', x - 2, y + 5); }); }
    // Auto, Spieler
    { const [x, y] = P(car.st.x, car.st.z); c.save(); c.translate(x, y); c.rotate(-car.st.yaw); c.fillStyle = '#e8742a'; c.fillRect(-4, -7, 8, 14); c.restore(); }
    for (const [id, o] of net.others) if (o.seen) { const [x, y] = P(o.x, o.z), r = net.roster.find(q => q.id === id); c.fillStyle = r ? r.color : '#fff'; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
    c.restore(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(N / 2, N / 2 - 9); c.lineTo(N / 2 + 6, N / 2 + 6); c.lineTo(N / 2 - 6, N / 2 + 6); c.fill();
  };

  // ---------- Seil ----------
  const addRope = (x, z, dx, dz) => {
    const g = new THREE.Group(), L = 26, n = 13, mat = new THREE.MeshStandardNodeMaterial({ color: 0xd8c8a0, roughness: .9, emissive: 0x403828 });
    for (let i = 0; i < n; i++) { const t = i / (n - 1), px = x + dx * L * t, pz = z + dz * L * t, y = heightAt(px, pz) + 1.1; const m = new THREE.Mesh(new THREE.CylinderGeometry(.03, .03, L / n + .1, 5), mat); m.position.set(px, y, pz); m.rotation.set(Math.PI / 2, 0, Math.atan2(dx, dz) * 0 + 0); m.lookAt(px + dx, y, pz + dz); m.rotateX(Math.PI / 2); g.add(m); if (i % 3 === 0) { const s = new THREE.Mesh(new THREE.CylinderGeometry(.05, .05, 1.2, 6), new THREE.MeshStandardNodeMaterial({ color: 0x6a4a30 })); s.position.set(px, heightAt(px, pz) + .6, pz); g.add(s); } }
    scene.add(g); S.ropes.push({ g, x, z, dx, dz, L });
  };
  const ropeNear = () => { for (const r of S.ropes) { const px = player.x - r.x, pz = player.z - r.z, t = Math.max(0, Math.min(r.L, px * r.dx + pz * r.dz)); if (Math.hypot(px - r.dx * t, pz - r.dz * t) < 3) return true; } return false; };

  // ---------- Netzereignisse ----------
  net.onEv = (m) => {
    const d = m.d || {}, who = (net.roster.find(p => p.id === m.from) || {}).name || 'Ranger';
    if (m.k === 'horn') { const dd = dp(d.x, d.z); if (dd < 400) horn(Math.max(.03, .25 * (1 - dd / 400))); }
    else if (m.k === 'heal') { S.stamina = 100; toast('🩹 ' + who + ' healed you.', 'Du wurdest versorgt.', 3000); blip(520, .3, 'sine', .1, 780); }
    else if (m.k === 'water') { S.stamina = 100; toast('🎒 ' + who + ' shared water.', 'Wasser und Decke erhalten.', 3000); }
    else if (m.k === 'pull') S.pull = { x: d.x + 3, z: d.z, t: 2.8 };
    else if (m.k === 'drop') life.drop(d.x, d.z, d.h || 40);
    else if (m.k === 'rope') addRope(d.x, d.z, d.dx, d.dz);
    else if (m.k === 'wx') toast('⛈ ' + who + ': ' + (d.ph === 'fog' ? 'Fog now, clears in ' : 'Fog in ') + d.s + ' s', '', 5000);
    else if (m.k === 'radio') { const R = [['Need help!', 'Hilfe!'], ['Where are you?', 'Wo seid ihr?'], ['All clear.', 'Alles klar.'], ['Hiker found!', 'Wanderin gefunden!'], ['Fog is coming!', 'Nebel zieht auf!']][d.i | 0] || ['…', '']; toast('📻 ' + who + ': ' + R[0], R[1], 4000); speak(R[0]); blip(1200, .05, 'square', .05); }
  };
  net.onShared = (m) => { for (const f of m.flags || []) S.flags.add(f); S.marks = m.marks || []; syncMarks(); };
  net.onOpen = () => { if (S.role) net.send({ t: 'role', r: S.role }); };

  // ---------- Rollenwahl (Startbildschirm) ----------
  const rolesBox = document.createElement('div'); rolesBox.id = 'roles';
  const startEl = $('start'); const nameEl = $('name'); if (startEl && nameEl) nameEl.parentNode.insertBefore(rolesBox, nameEl);
  const titleRole = document.createElement('p'); titleRole.style.cssText = 'margin:14px 0 0;opacity:.8;font-size:14px'; titleRole.innerHTML = 'Wähle deine Rolle · <i>Choose your role</i>'; if (rolesBox.parentNode) rolesBox.parentNode.insertBefore(titleRole, rolesBox);
  const chooseRole = (r) => { S.role = r; try { localStorage.setItem('rangerRole', r || ''); } catch (_) { } net.send({ t: 'role', r }); renderRoles(); renderBadge(); };
  const renderRoles = () => {
    rolesBox.innerHTML = ''; const taken = {}; for (const p of net.roster) if (p.id !== net.id && p.role) taken[p.role] = p.name;
    for (const [k, R] of Object.entries(ROLE)) { const d = document.createElement('div'); d.className = 'rolechip' + (S.role === k ? ' sel' : '') + (taken[k] ? ' taken' : ''); d.style.setProperty('--c', R.col); d.innerHTML = `<i>${R.ic}</i><b>${R.de}</b>${R.en}<br><small>${taken[k] ? 'vergeben: ' + taken[k] : R.desc}</small>`; d.onclick = () => chooseRole(S.role === k ? null : k); rolesBox.appendChild(d); }
  };
  const renderBadge = () => { const R = ROLE[S.role]; badge.innerHTML = R ? `<span style="color:${R.col}">${R.ic} ${R.de}</span> · <i>${R.en}</i> &nbsp;⭐ ${S.score}` : 'Keine Rolle – Menü (langes Drücken) → ↻'; };
  const prevRoster = net.onRoster; net.onRoster = () => { prevRoster && prevRoster(); if (S.role) { const t = net.roster.find(p => p.id !== net.id && p.role === S.role); if (t) { S.role = null; } } renderRoles(); renderBadge(); };
  renderRoles(); renderBadge();

  // ---------- Rad-Menü ----------
  const hide = () => { radial.style.display = 'none'; radial.innerHTML = ''; S.menuOpen = false; player.freeze = false; };
  let held = false;
  const openMenu = (cx, cy, items, title) => {
    S.menuOpen = true; player.freeze = true; radial.innerHTML = ''; radial.style.display = 'block';
    const R = ROLE[S.role], col = R ? R.col : '#fff'; radial.style.setProperty('--c', col);
    const W2 = innerWidth, H2 = innerHeight, rad = Math.min(112, Math.min(W2, H2) * .27); cx = Math.max(rad + 50, Math.min(W2 - rad - 50, cx)); cy = Math.max(rad + 50, Math.min(H2 - rad - 50, cy));
    const bg = document.createElement('div'); bg.style.cssText = 'position:absolute;inset:0;background:#0006'; bg.onpointerup = (e) => { if (!held) hide(); held = false; }; radial.appendChild(bg);
    const center = document.createElement('div'); center.id = 'rcenter'; center.style.left = cx + 'px'; center.style.top = cy + 'px'; center.textContent = items === RADIO ? '◀' : (R ? R.ic : '↻'); center.onpointerup = (e) => { e.stopPropagation(); held = false; if (items === RADIO) { hide(); openMenu(cx, cy, MENU[S.role]); } else if (!R || S.role) { rolePicker(cx, cy); } }; radial.appendChild(center);
    items.forEach((it, i) => {
      const a = -Math.PI / 2 + i * 2 * Math.PI / items.length, b = document.createElement('div'); b.className = 'rbtn'; b.style.left = cx + Math.cos(a) * rad + 'px'; b.style.top = cy + Math.sin(a) * rad + 'px'; b.style.setProperty('--c', col);
      const cdl = it.cd ? cdOf(it.de) : 0; if (cdl > 0) b.classList.add('cd');
      b.innerHTML = `<i>${it.ic}</i>${it.de}<small>${it.en}${cdl > 0 ? ' · ' + Math.ceil(cdl) + ' s' : ''}</small>`; b.dataset.i = i;
      const act = (e) => { e && e.stopPropagation(); held = false; if (it.sub) { hide(); return openMenu(cx, cy, RADIO); } if (cdOf(it.de) > 0) return toast('Not ready yet.', 'Noch nicht bereit (' + Math.ceil(cdOf(it.de)) + ' s).', 1500); hide(); const r = it.fn(); if (r !== false && it.cd) useCd(it.de, it.cd); };
      b.onpointerup = act; radial.appendChild(b);
    });
  };
  const rolePicker = (cx, cy) => {
    const items = Object.entries(ROLE).map(([k, R]) => { const t = net.roster.find(p => p.id !== net.id && p.role === k); return { ic: R.ic, de: R.de, en: t ? 'taken' : R.en, fn: () => { if (t) return toast('Role already taken.', 'Rolle ist vergeben.'), false; chooseRole(k); toast(R.ic + ' ' + R.en, 'Neue Rolle: ' + R.de, 2500); } }; });
    hide(); openMenu(cx, cy, items);
  };
  const openRoleMenu = (x, y) => { if (!S.started) return; if (!S.role) return rolePicker(x, y); openMenu(x, y, MENU[S.role]); };
  // langes Drücken
  const dom = ctx.dom; let lp = null;
  dom.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch' || !S.started || S.menuOpen) return; lp = { id: e.pointerId, x: e.clientX, y: e.clientY, t: setTimeout(() => { if (!lp) return; if (player.joy.id === lp.id) return; player.look.id = null; held = true; openMenu(lp.x, lp.y, S.role ? MENU[S.role] : [], ''); if (!S.role) { rolePicker(lp.x, lp.y); } try { navigator.vibrate && navigator.vibrate(20); } catch (_) { } }, 480) }; });
  dom.addEventListener('pointermove', (e) => { if (lp && e.pointerId === lp.id && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 14) { clearTimeout(lp.t); lp = null; } });
  const lpEnd = (e) => { if (lp && e.pointerId === lp.id) { clearTimeout(lp.t); lp = null; } };
  dom.addEventListener('pointerup', lpEnd); dom.addEventListener('pointercancel', lpEnd);
  document.addEventListener('pointerup', (e) => { if (!S.menuOpen || !held) return; const t = document.elementFromPoint(e.clientX, e.clientY); const b = t && t.closest && t.closest('.rbtn'); if (b) { b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); } held = false; }, true);
  // Desktop: Q öffnet das Menü, 1–5 wählen
  addEventListener('keydown', (e) => {
    if (!S.started || e.repeat) return;
    if (e.code === 'KeyQ') { if (S.menuOpen) return hide(); try { document.exitPointerLock(); } catch (_) { } openRoleMenu(innerWidth / 2, innerHeight / 2); }
    else if (e.code === 'KeyF') A.carToggle();
    else if (S.menuOpen && /^Digit[1-5]$/.test(e.code)) { const bs = radial.querySelectorAll('.rbtn'); const b = bs[+e.code.slice(5) - 1]; b && b.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); }
    else if (e.code === 'Escape' && S.menuOpen) hide();
  });
  // Kontext-Knopf: Ein-/Aussteigen
  ctxbtn.onclick = () => A.carToggle(); ctxbtn.addEventListener('pointerdown', e => e.stopPropagation());
  const updateCtx = () => { const seat = car.meSeat; if (seat >= 0) { ctxbtn.style.display = 'block'; ctxbtn.textContent = '🚪 Get out'; } else if (player.mode === 'walk' && car.near(player.x, player.z, 6.5) && S.started) { ctxbtn.style.display = 'block'; ctxbtn.textContent = '🚗 Get in'; } else ctxbtn.style.display = 'none'; };

  // ---------- Update pro Bild ----------
  let t0 = 0, ctxT = 0, wxF = 0, stateT = 0, thermalChecked = 0, statusT = 0;
  const upd = (dt, now) => {
    const t = now / 1000;
    car.update(dt); if (!S.started) { life.update(dt, t, false, camPos(), null); return; }
    drone.update(dt, car.near(player.x, player.z, 8) || car.near(drone.x, drone.z, 8));
    // Pflichtfelder
    player.th = drone.thermal ? 1 : 0;
    const lureAct = S.lure && performance.now() < S.lure.until ? S.lure : null;
    life.update(dt, t, drone.thermal || (S.role === 'drone' && false), camPos(), lureAct);
    // Abschleppen
    if (S.pull) { S.pull.t -= dt; const k = Math.min(1, dt * 1.2); player.x += (S.pull.x - player.x) * k; player.z += (S.pull.z - player.z) * k; if (S.pull.t <= 0 || Math.hypot(S.pull.x - player.x, S.pull.z - player.z) < 3) S.pull = null; if (player.mode === 'walk') { player.y = heightAt(player.x, player.z) + player.eye; } }
    // Ausdauer
    const w = applyWeather(dt); const run = player.mode === 'walk' && player.runFlag && player.moving, inCar = player.mode !== 'walk';
    S.stamina += dt * (run ? -4 : inCar ? 3 : 1.4) - (w.f > .5 && !inCar ? dt * 2 : 0); S.stamina = Math.max(0, Math.min(100, S.stamina));
    player.speedMul = S.stamina <= 0 ? .45 : 1; player.ropeBoost = ropeNear() ? 1 : 0;
    // Wasserwiese: schwimmen ist Teil von Player; Tiere in thermal
    // Sichtbarkeit HUD
    const show = S.started; badge.style.display = mission.style.display = mini.style.display = bars.style.display = show ? '' : 'none';
    statusT -= dt; if (statusT <= 0) { statusT = .25; const bs = document.getElementById('bSta'); if (bs) { bs.style.width = S.stamina + '%'; bs.style.background = S.stamina < 25 ? '#e85a4a' : '#7ad87a'; } const bb = document.getElementById('bBat'); if (bb) { bb.style.width = drone.bat + '%'; bb.style.background = drone.bat < 20 ? '#e85a4a' : '#5ab4ff'; } renderBadge(); updateCtx(); drawMini(w); if (w.ph !== 'clear' && w.f > 0) { } }
    updateMissions(dt);
    // Thermal-Mission
    thermalChecked -= dt; if (drone.thermal && drone.on && thermalChecked <= 0) { thermalChecked = .5; const tt = life.nearestVisible(camera, 60, .8); if (tt && tt.id === 'kiwi') setFlag('thermal:kiwi'); }
    // Wanderin-Pfeil etc. Ziele im Spiel (Aufklärung)
    const scouting = drone.anyFlying() || Date.now() < S.scoutUntil, mi = missionIdx();
    const want = new Set(); if (scouting && mi < MISSIONS.length) MISSIONS[mi].steps.forEach((st, i) => { if (!st.at || stepDone(mi, i)) return; const key = mi + ':' + i; want.add(key); let o = targetObjs.get(key); if (!o) { o = { b: beam(0x9fe8ff), s: labelSprite(ROLE[st.r] ? ROLE[st.r].ic + ' ' + (st.en.length > 20 ? st.en.slice(0, 19) + '…' : st.en) : '👥 ' + st.en.slice(0, 18), '#9fe8ff') }; targetObjs.set(key, o); } const a = st.at(), y = heightAt(a[0], a[1]); o.b.position.set(a[0], y + 30, a[1]); o.s.position.set(a[0], y + 34, a[1]); o.b.visible = o.s.visible = true; });
    for (const [k, o] of targetObjs) if (!want.has(k)) o.b.visible = o.s.visible = false;
    if (S.crateOpen) S.crateOpen = null;
    // Kisten einsammeln (Versorgungspaket)
    for (const c of life.crates) if (c.label === 'supply' && !c.falling && !c.taken && Math.hypot(c.x - player.x, c.z - player.z) < 3 && player.mode === 'walk') { c.taken = true; c.g.visible = false; S.stamina = 100; toast('📦 Supply package: water and gloves.', 'Versorgungspaket aufgenommen: Ausdauer aufgefüllt.', 3500); blip(800, .15); }
    // Skala: Kamera
    camera.userData.t = t;
  };
  const api = { A, openRoleMenu, S, upd, ROLE, toast, car, drone, life, setStarted(v) { S.started = v; if (v) { renderBadge(); renderRoles(); updateCtx(); if (!S.role) setTimeout(() => toast('Choose a role: long-press the screen (or press Q).', 'Rolle wählen: Bildschirm lange drücken (oder Taste Q).', 7000), 1500); else setTimeout(() => toast(ROLE[S.role].ic + ' You are the ' + ROLE[S.role].en + '. Long-press the screen for your 5 functions.', 'Langes Drücken auf den Bildschirm öffnet dein Rad-Menü.', 8000), 1500); } }, scoutFor(ms) { S.scoutUntil = Date.now() + ms; } };
  return api;
}
