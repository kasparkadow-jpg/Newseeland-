// Spielablauf: 15 Minuten, gemeinsames Inventar (10 Plätze), DOC-Hütte, Auto-Schlüssel, Funk bauen, Hubschrauber, zwei Enden
import * as THREE from 'three/webgpu';
import { Fn, vec3, vec4, float, mix, smoothstep, clamp, fract, sin, uv, length, instancedBufferAttribute } from 'three/tsl';
import { heightAt, slopeAt, inPool, waterAt, rng, addSolid, addClear } from './world.js';
import { rockGeo } from './rocks.js';
import { CRASH } from './wreck.js';
import { timeU } from './sky.js';
import { createCar, createDrone, createLife } from './vehicles.js';
import { build3d, icon } from './items3d.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { createMinigames, JOB_INFO } from './minigames.js';
import { createParts, PART_KINDS, PART_OF_STATION } from './parts.js';

const M = (c, o = {}) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: .7, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };
export const GAME_S = 900;
export const HUT = { x: -125, z: -125, yaw: -1.34 };
const wreckW = (lx, lz) => { const c = Math.cos(CRASH.H), s = Math.sin(CRASH.H); return [CRASH.x + lx * c + lz * s, CRASH.z - lx * s + lz * c]; };
const hutW = (lx, lz) => { const c = Math.cos(HUT.yaw), s = Math.sin(HUT.yaw); return [HUT.x + lx * c + lz * s, HUT.z - lx * s + lz * c]; };

const DEF = {
  key: { en: 'Car key', de: 'Autoschlüssel', size: 1, col: 0xe8c13a, h: 1.5, at: () => hutW(1.2, -3.5) },

  medkit: { en: 'First-aid kit', de: 'Erste-Hilfe-Tasche', size: 2, col: 0xe85a4a, h: 1.5, at: () => hutW(3.6, -3.5) },
  backpack: { en: 'Backpack (+4 slots)', de: 'Rucksack (+4 Plätze)', size: 0, col: 0x2f6a8a, h: 0, at: () => hutW(-4.1, 1.6) },
  drone: { en: 'Drone', de: 'Drohne', size: 2, col: 0x3a3f46, h: 0, at: () => hutW(-2.6, 2.8) },
  map: { en: 'Hiking map', de: 'Wanderkarte', size: 1, col: 0xe8d8a0, h: .95, at: () => hutW(-2.6, -1.4) },

  fuel: { en: 'Fuel can', de: 'Benzinkanister', size: 2, col: 0xc83a2a, h: 0, at: () => hutW(3.4, 2.4) },
  water: { en: 'Water bottle', de: 'Wasserflasche', size: 1, col: 0x6ab8e8, h: .95, at: () => hutW(-3.2, -.8) },
  mask: { en: 'Dust masks', de: 'Staubmasken', size: 1, col: 0xdddddd, h: 1.6, at: () => hutW(-4.6, -2.0) },
  antenna: { en: 'Navigation unit', de: 'Navigationsgerät', size: 1, col: 0xffd040, h: 0, at: null, st: 'em' },
  mic: { en: 'Propeller', de: 'Propeller', size: 1, col: 0xffd040, h: 0, at: null, st: 'bl' },
  scuba: { en: 'Dive kit', de: 'Tauchausrüstung', size: 2, col: 0xf0c020, h: .75, at: null },
  torch: { en: 'Torch', de: 'Taschenlampe', size: 1, col: 0xf0c020, h: .5, at: null },
  accu: { en: 'Plane battery', de: 'Flugzeug-Batterie', size: 2, col: 0xffd040, h: 0, at: null, st: 'wf' },
};
const RADIO_PARTS = ['antenna', 'mic', 'accu'];   // Flugzeugteile: Navigationsgerät, Propeller, Batterie

export function createGame(ctx) {
  const { scene, camera, player, net, info, $, sound, sky, cloud, thermalU } = ctx;
  const S = { started: false, hp: 100, dead: false, medUsed: false, lastBomb: 0, bombT: 9, bombs: [], inHeli: false, shownEnd: false, lastCap: '', waterCd: 0, msgSeen: new Set() };
  const online = () => net.ws && net.ws.readyState === 1 && net.id >= 0;
  const G0 = { phase: 'play', st: 'main', fixed: true, parts: {}, job: null, plane: { x: 0, z: 0, dx: 1, dz: 0 }, now: Date.now(), t0: Date.now(), inv: [], used: [], drops: {}, carOn: true, heli: null, boarded: [], dead: [], res: null };
  // Offline-Test (kein Server): lokaler Spielstand
  const local = { ...G0, local: true };
  const GS = () => net.G || local;
  const gnow = () => Date.now() + (net.G ? net.gOff : 0);
  const elapsed = () => 0;   // keine Uhr, keine Vulkanphasen mehr
  const left = () => Math.max(0, GAME_S - elapsed());
  const has = (id) => (GS().inv || []).includes(id);
  const send = (o) => { if (online()) net.send({ t: 'g', ...o }); else localApply(o); };
  const sizeUsed = () => (GS().inv || []).reduce((n, id) => n + (DEF[id] ? DEF[id].size : 0), 0), cap = () => 10 + (has('backpack') ? 4 : 0);
  function localApply(o) {
    const g = local, id = o.id;
    if (o.a === 'pick' && DEF[id] && !g.inv.includes(id) && !g.used.includes(id) && sizeUsed() + DEF[id].size <= cap() + (id === 'backpack' ? 4 : 0)) { g.inv.push(id); delete g.drops[id]; }
    else if (o.a === 'drop' && g.inv.includes(id)) { g.inv = g.inv.filter(q => q !== id); g.drops[id] = [o.x, o.z]; }
    else if (o.a === 'startcar' && g.inv.includes('key') && g.inv.includes('fuel')) { g.inv = g.inv.filter(q => q !== 'key' && q !== 'fuel'); g.carOn = true; }
    else if (o.a === 'build' && !g.heli && RADIO_PARTS.every(q => g.inv.includes(q))) { g.inv = g.inv.filter(q => !RADIO_PARTS.includes(q)); g.heli = { x: o.x, z: o.z, arrive: Date.now() + 20000, leave: 0 }; }
    else if (o.a === 'board' && g.heli && Date.now() >= g.heli.arrive) { if (!g.boarded.includes(0)) g.boarded.push(0); g.heli.leave = g.heli.leave || Date.now(); }
    else if (o.a === 'dead') g.dead.push(0);
    refresh();
  }

  // ---------- Elemente im DOM ----------
  const css = document.createElement('style'); css.textContent = `
  #clock{position:fixed;left:50%;transform:translateX(-50%);top:max(12px,env(safe-area-inset-top));z-index:6;font:700 30px ui-monospace,monospace;color:#fff;text-shadow:0 2px 8px #000;pointer-events:none;letter-spacing:.04em}
  #clock small{display:block;font:12px system-ui;opacity:.8;text-align:center;letter-spacing:.1em}
  #hpbar{position:fixed;left:12px;top:calc(max(14px,env(safe-area-inset-top)) + 40px);z-index:6;width:120px;height:9px;border-radius:5px;background:#0008;overflow:hidden;pointer-events:none}#hpbar i{display:block;height:100%;background:#e85a4a}
  #invbtn{position:fixed;left:12px;bottom:max(14px,env(safe-area-inset-bottom));z-index:6;padding:12px 18px;border-radius:999px;background:#10141cdd;border:1px solid #ffffff66;color:#fff;font-size:17px;cursor:pointer;min-height:44px}
  #panel{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:10;width:min(94vw,560px);background:#0a0d14f4;border:2px solid #ffffff44;border-radius:18px;padding:14px;display:none;color:#fff}
  #panel h3{margin:0 0 8px;font-size:18px}#slots{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}
  .slot{aspect-ratio:1;border-radius:12px;border:1px solid #ffffff33;background:#ffffff0d;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:11px;text-align:center;line-height:1.15;padding:2px}.slot i{font-style:normal;font-size:28px}.slot.full{border-color:#f0a860;background:#f0a86022;cursor:pointer}.slot.lock{opacity:.35}
  #panel .acts{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}#panel button{padding:10px 14px;border-radius:10px;border:0;background:#f0a860;color:#2a1408;font:inherit;font-weight:650}#panel button.g{background:#ffffff22;color:#fff}
  #ctxA,#ctxB{position:fixed;left:50%;transform:translateX(-50%);z-index:6;padding:13px 24px;border-radius:999px;background:#f0a860;color:#2a1408;font-weight:650;font-size:17px;display:none;cursor:pointer;white-space:nowrap}
  #ctxA{bottom:calc(max(14px,env(safe-area-inset-bottom)) + 70px)}#ctxB{bottom:calc(max(14px,env(safe-area-inset-bottom)) + 128px);background:#7ad87a}
  #gtoast{position:fixed;left:50%;transform:translateX(-50%);top:calc(max(12px,env(safe-area-inset-top)) + 64px);z-index:8;display:flex;flex-direction:column;gap:6px;align-items:center;pointer-events:none;width:min(92vw,560px)}
  .tmsg{background:#0a0d14ee;border:1px solid #ffffff44;border-radius:12px;padding:8px 14px;font-size:14px;text-align:center;color:#fff}.tmsg small{display:block;opacity:.7;font-size:12px}
  #mini{position:fixed;right:12px;bottom:max(14px,env(safe-area-inset-bottom));width:140px;height:140px;border-radius:50%;z-index:3;border:2px solid #ffffff55;background:#000a;pointer-events:none}
  #redv{position:fixed;inset:0;z-index:2;pointer-events:none;opacity:0;background:radial-gradient(circle,#00000000 35%,#a01800cc 100%)}
  #hit{position:fixed;inset:0;z-index:7;pointer-events:none;opacity:0;background:#ff2000;transition:opacity .25s}
  #endv{position:fixed;inset:0;z-index:20;display:none;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#fff;padding:20px}
  #endv h1{font-size:clamp(34px,8vw,64px);margin:0 0 8px}#endv p{max-width:560px;margin:4px 0;font-size:18px}#endv small{opacity:.7}#endv b{margin-top:22px;padding:14px 30px;border-radius:999px;background:#f0a860;color:#2a1408;cursor:pointer;font-size:18px}
  #joy2{position:fixed;right:70px;bottom:90px;width:56px;height:150px;margin:-75px -28px 0 0;border-radius:28px;border:2px solid #ffffff66;background:#ffffff18;z-index:4;display:none;pointer-events:none}#joy2[data-on]{margin:-75px 0 0 -28px;right:auto}#knob2{position:absolute;left:3px;top:48px;width:46px;height:46px;border-radius:50%;background:#ffffffaa}
  #viewbtn{position:fixed;right:14px;top:50%;z-index:6;padding:10px 14px;border-radius:999px;background:#10141cdd;border:1px solid #ffffff55;color:#fff;font-size:14px;display:none;cursor:pointer}`;
  document.head.appendChild(css);
  const el = (tag, id) => { const e = document.createElement(tag); e.id = id; document.body.appendChild(e); return e; };
  const clock = el('div', 'clock'), hpbar = el('div', 'hpbar'), invbtn = el('div', 'invbtn'), panel = el('div', 'panel'), ctxA = el('div', 'ctxA'), ctxB = el('div', 'ctxB'), gtoast = el('div', 'gtoast'), mini = el('canvas', 'mini'), redv = el('div', 'redv'), hit = el('div', 'hit'), endv = el('div', 'endv'), j2 = el('div', 'joy2'), viewBtn = el('div', 'viewbtn');
  mini.width = mini.height = 280; hpbar.innerHTML = '<i></i>'; viewBtn.textContent = 'Camera'; j2.innerHTML = '<div id="knob2"></div><b style="position:absolute;left:0;right:0;top:-22px;text-align:center;font-size:12px;color:#fff;opacity:.8">Höhe</b>';
  for (const e of [clock, hpbar, invbtn, mini]) e.style.display = 'none';
  for (const e of [ctxA, ctxB, panel, endv]) e.addEventListener('pointerdown', ev => ev.stopPropagation());
  invbtn.addEventListener('pointerdown', ev => ev.stopPropagation()); viewBtn.addEventListener('pointerdown', ev => ev.stopPropagation());
  const toast = (en, de = '', ms = 4500) => { const m = document.createElement('div'); m.className = 'tmsg'; m.innerHTML = en; gtoast.appendChild(m); while (gtoast.children.length > 3) gtoast.firstChild.remove(); setTimeout(() => m.remove(), ms); return m; };
  const speak = (txt, pitch = 1, rate = .95) => { try { const u = new SpeechSynthesisUtterance(txt); u.lang = 'en-GB'; u.rate = rate; u.pitch = pitch; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (_) { } };
  const blip = (f = 600, d = .12, type = 'sine', g = .1, f2 = 0) => { try { const ac = sound.ac; if (!ac) return; const o = ac.createOscillator(), gn = ac.createGain(); o.type = type; o.frequency.value = f; if (f2) o.frequency.linearRampToValueAtTime(f2, ac.currentTime + d); gn.gain.value = g; gn.gain.exponentialRampToValueAtTime(.001, ac.currentTime + d); o.connect(gn); gn.connect(ac.destination); o.start(); o.stop(ac.currentTime + d); } catch (_) { } };
  const boom = (gain = .8, f = 300) => { try { const ac = sound.ac; if (!ac || !sound.noiseBuf) return; const s = ac.createBufferSource(); s.buffer = sound.noiseBuf; const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = f; const g = ac.createGain(); g.gain.value = gain; g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + 1.6); s.connect(fl); fl.connect(g); g.connect(ac.destination); s.start(0, Math.random()); s.stop(ac.currentTime + 1.7); } catch (_) { } };

  // ---------- Auto, Drohne, Tiere ----------
  const car = createCar({ scene, player, net, carOn: () => GS().carOn, onSeat: (seat) => { if (seat >= 0) toast(seat === 0 ? 'You are driving.' : 'You are a passenger.', seat === 0 ? 'Du fährst: Stick lenkt, Wischen dreht die Kamera.' : 'Du fährst mit.'); }, bump: () => blip(90, .15, 'square', .1) });
  const drone = createDrone({ scene, player, net, onDrone: (on, why) => { j2.style.display = on ? 'block' : 'none'; viewBtn.style.display = on ? 'block' : 'none'; if (why) toast(why); }, setThermal: () => { } });
  const life = createLife({ scene, player, info, net }); life.probe.g.visible = false;
  car.setLights(false);

  // ---------- DOC-Hütte: große Holzhütte aus Baumstämmen, Satteldach mit Überstand, Veranda-Fenster ----------
  const HW = 5, HD = 4, LR = .2, DOOR = 1.2, WALL_TOP = 2.9;
  const hut = new THREE.Group(); { const h0 = heightAt(HUT.x, HUT.z); hut.position.set(HUT.x, h0, HUT.z); hut.rotation.y = HUT.yaw;
    const logM = M(0x7a5232, { emissive: 0x2a1a0c, roughness: .9 }), logD = M(0x5a3a22, { emissive: 0x1e1208, roughness: .95 }), roofM = M(0x3d4a40, { emissive: 0x111a14, roughness: .8 }), beamM = M(0x8a6a44, { emissive: 0x2a1e10 }), glassM = M(0x203a4a, { roughness: .1, metalness: .3, emissive: 0x0a1a24 }), floorM = M(0x9a7a50, { emissive: 0x3a2a18 }), frameM = M(0xd8d0c0, { emissive: 0x2a2a2a }), plateM = M(0x5a6a7a, { metalness: .5, roughness: .4, emissive: 0x101820 });
    const box = (w, h, d, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z); o.rotation.set(rx, ry, rz); hut.add(o); return o; };
    // Boden: breite Dielen
    box(2 * HW + .5, .22, 2 * HD + .5, floorM, 0, .11, 0);
    for (let k = -HW + .5; k < HW; k += .7) box(.04, .03, 2 * HD + .4, logD, k, .24, 0);
    // Stämme: horizontal, Stoß an den Ecken versetzt, Tür frei lassen
    const LOGS = 12, rows = [];
    for (let r = 0; r < LOGS; r++) { const y = .34 + r * .2 + LR; rows.push(y); }
    const logRow = (len, y, x, z, along) => { const geo = new THREE.CylinderGeometry(LR, LR * 1.05, len, 9); const o = new THREE.Mesh(geo, (Math.abs(y) % .4 < .2) ? logM : logD); o.position.set(x, y, z); if (along === 'x') o.rotation.z = Math.PI / 2; else o.rotation.x = Math.PI / 2; hut.add(o); };
    for (const y of rows) {
      const ex = y > 2.15 ? 0 : 1;   // oberhalb der Tür durchgehend
      // Rückwand (z = -HD)
      logRow(2 * HW + .3, y, 0, -HD, 'x');
      // Seitenwände (x = ±HW)
      logRow(2 * HD + .3, y, -HW, 0, 'z'); logRow(2 * HD + .3, y, HW, 0, 'z');
      // Vorderwand: links / rechts mit Tür, darüber durchgehend
      if (ex) { const L = HW - DOOR; logRow(L + .2, y, -HW + L / 2 - .1, HD, 'x'); logRow(L + .2, y, HW - L / 2 + .1, HD, 'x'); }
      else logRow(2 * HW + .3, y, 0, HD, 'x');
    }
    // Eckpfosten
    for (const [x, z] of [[-HW, -HD], [HW, -HD], [-HW, HD], [HW, HD]]) box(.42, WALL_TOP + .1, .42, beamM, x, (WALL_TOP + .1) / 2, z);
    // Türrahmen und Sturz
    box(.22, 2.1, .3, beamM, -DOOR, 1.05, HD + .02); box(.22, 2.1, .3, beamM, DOOR, 1.05, HD + .02); box(2.7, .3, .32, beamM, 0, 2.25, HD + .02);
    // Fenster: je zwei an den Seiten, zwei an der Vorderseite
    for (const sx of [-HW - .03, HW + .03]) { box(.06, 1.1, 1.4, glassM, sx, 1.6, -1); box(.12, 1.25, .1, frameM, sx, 1.6, -1.8); box(.12, 1.25, .1, frameM, sx, 1.6, -.2); }
    for (const fx of [-3.2, 3.2]) { box(1.5, 1.1, .06, glassM, fx, 1.6, HD + .03); box(1.6, .1, .1, frameM, fx, 2.2, HD + .04); box(1.6, .1, .1, frameM, fx, 1.0, HD + .04); }
    // Satteldach mit Überstand
    const ridge = 4.7, eaveZ = HD + 1.0, slope = Math.atan((ridge - WALL_TOP) / eaveZ), depth = Math.hypot(eaveZ, ridge - WALL_TOP);
    for (const s of [-1, 1]) { const rp = box(2 * HW + 1.8, .16, depth + .1, roofM, 0, (ridge + WALL_TOP) / 2 + .05, s * eaveZ / 2); rp.rotation.x = -s * slope; }
    // Firstbalken, Sparren, Giebel
    box(2 * HW + 1.6, .32, .32, beamM, 0, ridge - .08, 0);
    for (let k = -HW - .6; k <= HW + .6; k += .9) for (const s of [-1, 1]) box(.14, .14, depth + .3, beamM, k, WALL_TOP + .12, s * eaveZ / 2).rotation.x = -s * slope;
    for (const s of [-1, 1]) { const sh = new THREE.Shape(); sh.moveTo(-HD - .1, WALL_TOP); sh.lineTo(HD + .1, WALL_TOP); sh.lineTo(0, ridge); sh.closePath(); const geo = new THREE.ExtrudeGeometry(sh, { depth: .22, bevelEnabled: false }); geo.rotateY(Math.PI / 2); const m = new THREE.Mesh(geo, logM); m.position.set(s * (HW + .02), 0, 0); hut.add(m); }
    // Innenraum: Tisch, Regal, Wandhaken, Lampe, Schild
    const tbl = [-2.2, -1.4]; box(3.2, .1, 1.2, beamM, tbl[0], .9, tbl[1]); for (const [lx, lz] of [[-3.6, -2.0], [-.8, -2.0], [-3.6, -.8], [-.8, -.8]]) box(.1, .9, .1, beamM, lx, .45, lz);
    box(4.2, .1, .55, beamM, 2.6, 1.5, -HD + .35); box(4.2, .1, .55, beamM, 2.6, 1.05, -HD + .35); for (const x of [.6, 2.6, 4.6]) box(.08, 1.5, .08, beamM, x, .75, -HD + .6);
    box(.12, .3, .12, plateM, -4.7, 1.6, -2.0);
    const lamp = new THREE.PointLight(0xffd8a0, 16, 13); lamp.position.set(0, 2.4, 0); hut.add(lamp);
    { const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d'); x.fillStyle = '#1d4a2e'; x.fillRect(0, 0, 512, 128); x.strokeStyle = '#e9c22a'; x.lineWidth = 6; x.strokeRect(6, 6, 500, 116); x.fillStyle = '#e9c22a'; x.font = 'bold 44px system-ui'; x.textAlign = 'center'; x.fillText('DOC', 256, 66); x.font = '22px system-ui'; x.fillText('Tongariro Ranger Station', 256, 100); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; hut.add(mesh(new THREE.PlaneGeometry(2.6, .65), new THREE.MeshStandardNodeMaterial({ map: t, emissive: 0x303030 }), 0, 2.55, HD + .2)); }
    scene.add(hut); addClear(HUT.x, HUT.z, 9.5);
    // Kollision: vier Wände, Tür frei, Tisch
    for (const [lx, lz, hx, hz] of [[0, -HD, HW, .25], [-HW, 0, .25, HD], [HW, 0, .25, HD], [-(HW + DOOR) / 2, HD, (HW - DOOR) / 2, .25], [(HW + DOOR) / 2, HD, (HW - DOOR) / 2, .25], [tbl[0], tbl[1], 1.6, .6]]) { const [wx, wz] = hutW(lx, lz); addSolid(wx, wz, hx, hz, HUT.yaw); }
  }
  // Carport: Überdachung über dem Start-Auto (Holzpfosten, Wellblechdach)
  { const CAR = { x: -95, z: -160, yaw: -1.31 }, cp = new THREE.Group(); addClear(CAR.x, CAR.z, 7); cp.position.set(CAR.x, heightAt(CAR.x, CAR.z), CAR.z); cp.rotation.y = CAR.yaw; scene.add(cp);
    const wood = M(0x8a6a44, { emissive: 0x2a1e10 }), tin = M(0x7a8088, { metalness: .5, roughness: .45, emissive: 0x14181c });
    const cb = (w, h, d, m, x, y, z) => { const o = mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z); cp.add(o); return o; };
    for (const [x, z] of [[-3.3, -4.4], [3.3, -4.4], [-3.3, 4.4], [3.3, 4.4]]) { cb(.3, 3.2, .3, wood, x, 1.6, z); addSolid(CAR.x + x * Math.cos(CAR.yaw) + z * Math.sin(CAR.yaw), CAR.z - x * Math.sin(CAR.yaw) + z * Math.cos(CAR.yaw), .2, .2, 0); }
    cb(6.9, .25, .3, wood, 0, 3.2, -4.4); cb(6.9, .25, .3, wood, 0, 3.2, 4.4); for (let x = -3.1; x <= 3.1; x += .8) cb(.14, .14, 9.2, wood, x, 3.35, 0);
    const rf = cb(7.6, .12, 10.2, tin, 0, 3.5, 0); rf.rotation.x = .04;
    cb(7.6, .08, .4, wood, 0, 3.55, -5.1);
  }

  // ---------- Gegenstände ----------
  const itemObjs = {}; const lbl = (txt) => { const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'); x.fillStyle = 'rgba(8,10,18,.72)'; x.beginPath(); x.roundRect(4, 8, 248, 48, 22); x.fill(); x.fillStyle = '#fff'; x.font = '600 26px system-ui'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, 128, 33); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false })); s.scale.set(2.6, .65, 1); s.renderOrder = 20; return s; };
  const stationPos = { em: () => { const r = info.roads[0]; const p = r[r.length - 3]; return [p[0] + 5, p[1] + 3]; }, bl: () => { const r = info.roads[1]; const p = r[r.length - 4]; return [p[0] + 4, p[1] + 4]; }, wf: () => { const r = info.roads[2], p = r[r.length - 1]; return [p[0] + 3, p[1] - 2]; } };
  const haloTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 1, 32, 32, 31); gr.addColorStop(0, 'rgba(255,240,190,1)'); gr.addColorStop(.35, 'rgba(255,200,90,.45)'); gr.addColorStop(1, 'rgba(255,170,60,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const mg = createMinigames({ blip }), parts = createParts({ scene, M, mesh, haloTex });
  const beamMat = new THREE.MeshBasicNodeMaterial({ color: 0xffe080, transparent: true, opacity: .1, depthWrite: false, side: THREE.DoubleSide, fog: false });
  for (const [id, d] of Object.entries(DEF)) {
    const g = new THREE.Group(), model = build3d(id); model.scale.setScalar((d.st ? 2.0 : 1.5) * (id === 'map' ? 1.7 : id === 'key' ? 1.4 : 1)); g.add(model);
    const halo = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: haloTex, color: 0xffd070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .6, fog: false })); halo.renderOrder = 15; halo.position.y = d.st ? .9 : .35; halo.scale.setScalar(d.st ? 3.4 : 1.7); g.add(halo); const lb = lbl(d.en); lb.position.y = (d.st ? 1.7 : .95) + .55; g.add(lb);
    g.frustumCulled = false; scene.add(g); itemObjs[id] = { g, b: model, lb, halo, pos: null, d };
  }
  const itemPos = (id) => { const g = GS(), dr = g.drops[id]; if (dr) return dr; const d = DEF[id]; if (d.at) return d.at(); return stationPos[d.st](); };
  const stationProps = () => {   // je ein kleines Gebäude neben dem Fundort (Tür zum Fundort gerichtet)
    const cabinMat = (c) => M(c, { emissive: new THREE.Color(c).multiplyScalar(.18).getHex() });
    for (const st of ['em', 'bl', 'wf']) { const [x, z] = stationPos[st](); const cx = x, cz = z - 3.6, g = new THREE.Group(); g.position.set(cx, heightAt(cx, cz), cz);
      const wallM = cabinMat(st === 'em' ? 0x8a6a48 : st === 'bl' ? 0x3f8a58 : 0x8a6a48), roofM = M(0x3a3a3c), b = (sx, sy, sz, m, bx, by, bz) => g.add(mesh(new THREE.BoxGeometry(sx, sy, sz), m, bx, by, bz));
      b(3.6, .15, 2.8, M(0x6a5a48), 0, .08, 0); b(3.4, 2.3, .12, wallM, 0, 1.25, -1.4); b(.12, 2.3, 2.8, wallM, -1.7, 1.25, 0); b(.12, 2.3, 2.8, wallM, 1.7, 1.25, 0); b(1.0, 2.2, .12, wallM, -1.1, 1.25, 1.4); b(1.0, 2.2, .12, wallM, 1.1, 1.25, 1.4); b(3.9, .14, 3.2, roofM, 0, 2.5, 0);
      if (st === 'em') { for (let k = -2; k <= 2; k++) b(.06, 1.0, .06, M(0x6a4a30), k * .8 + 0.3, .6, 2.6); b(3.2, .05, .05, M(0x6a4a30), 0, 1.1, 2.6); }   // Geländer der Aussichtsplattform
      if (st === 'em') { const mast = mesh(new THREE.CylinderGeometry(.1, .16, 10, 8), M(0xc0c6cc, { metalness: .7, emissive: 0x1c1e20 }), 3.2, 5, -1.2); g.add(mast); for (let k = 0; k < 4; k++) g.add(mesh(new THREE.BoxGeometry(2.4 - k * .4, .06, .06), M(0xc0c6cc, { metalness: .7 }), 3.2, 4 + k * 1.3, -1.2)); g.add(mesh(new THREE.SphereGeometry(.45, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(0xeeeeee), 3.2, 9.8, -1.2)); g.add(mesh(new THREE.BoxGeometry(1.2, .06, .8), M(0x1c2a46, { emissive: 0x0a1020, metalness: .4 }), -1.0, 2.7, 0)); }
      if (st === 'bl') { for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28, r = 2.4; const st1 = mesh(new THREE.BoxGeometry(.6, .9 + (k % 3) * .25, .6), M(0x6a6a68, { emissive: 0x181818 }), (x - cx) + Math.cos(a) * r, .5, (z - cz) + Math.sin(a) * r); st1.rotation.y = a; g.add(st1); } g.add(mesh(new THREE.CylinderGeometry(.5, .6, .5, 8), M(0x7a7a78, { emissive: 0x1c1c1c }), x - cx, .25, z - cz)); }
      if (st === 'wf') { for (let k = -1; k <= 1; k++) { const p = mesh(new THREE.BoxGeometry(1.0, .05, 1.8), M(0x1c2a46, { emissive: 0x0a1020, metalness: .4 }), k * 1.15, 2.85, 0); p.rotation.x = -.35; g.add(p); } }
      scene.add(g); addSolid(cx, cz, 1.8, 1.4, 0);
      const post = mesh(new THREE.BoxGeometry(.14, 2.2, .14), M(0x6a4a30), x - cx, 1.1, z - cz), sign = mesh(new THREE.BoxGeometry(1.4, .5, .08), M(0x1d4a2e, { emissive: 0x08180e }), x - cx, 2.0, z - cz); g.add(post, sign); }
  };
  stationProps();

  // ---------- Hubschrauber ----------
  const heli = new THREE.Group(); const rotors = [], planeParts = {};   // das Flugzeug (Nase zeigt entlang -z); die drei Teile werden beim Bau eingesetzt
  { const white = M(0xf4f4f2, { emissive: 0x2a2a2a, roughness: .5 }), orange = M(0xf07a20, { emissive: 0x3a1a04 }), dark = M(0x1a2430, { roughness: .15, metalness: .4, emissive: 0x05080c }), steel = M(0x8a9096, { metalness: .6, roughness: .4 });
    const fus = mesh(new THREE.CylinderGeometry(.75, .55, 7.6, 14), white, 0, 1.6, 0); fus.rotation.x = Math.PI / 2; heli.add(fus);
    planeParts.cowl = mesh(new THREE.SphereGeometry(.76, 14, 10), orange, 0, 1.6, -3.8); heli.add(planeParts.cowl);
    { const bare = new THREE.Group(); bare.position.set(0, 1.6, -3.75); const blk = mesh(new THREE.CylinderGeometry(.5, .5, .8, 10), dark, 0, 0, 0); blk.rotation.x = Math.PI / 2; bare.add(blk); for (let i = 0; i < 5; i++) { const a = i * 1.2566, h = mesh(new THREE.CylinderGeometry(.09, .09, .45, 6), steel, Math.cos(a) * .5, Math.sin(a) * .5, 0); h.rotation.z = a - Math.PI / 2; bare.add(h); } heli.add(bare); planeParts.bare = bare; }
    heli.add(mesh(new THREE.BoxGeometry(5.8, .16, 1.7), white, -2.9, 2.15, -.6)); heli.add(mesh(new THREE.BoxGeometry(5.8, .17, .35), orange, -2.9, 2.16, -1.3));
    heli.add(mesh(new THREE.BoxGeometry(2.8, .16, 1.7), white, 1.4, 2.15, -.6)); heli.add(mesh(new THREE.BoxGeometry(2.8, .17, .35), orange, 1.4, 2.16, -1.3));
    { const flap = new THREE.Group(); flap.add(mesh(new THREE.BoxGeometry(3.0, .16, 1.7), white, 4.3, 2.15, -.6)); flap.add(mesh(new THREE.BoxGeometry(3.0, .17, .35), orange, 4.3, 2.16, -1.3)); heli.add(flap); planeParts.flap = flap; }
    heli.add(mesh(new THREE.BoxGeometry(.14, 1.7, 1.3), orange, 0, 2.5, 3.3)); heli.add(mesh(new THREE.BoxGeometry(3.6, .12, .95), white, 0, 1.75, 3.3));
    heli.add(mesh(new THREE.BoxGeometry(1.1, .45, .9), dark, 0, 2.05, -1.6));
    for (const x of [-1, 1]) { heli.add(mesh(new THREE.BoxGeometry(.12, .9, .12), steel, x * .9, .65, -1.4)); heli.add(mesh(new THREE.CylinderGeometry(.32, .32, .16, 12), dark, x * .9, .3, -1.4)); }
    { const pg = new THREE.Group(); pg.position.set(0, 1.6, -4.55); const pm = parts.make('prop', false); pm.scale.setScalar(1.5); pg.add(pm); heli.add(pg); rotors.push(pg); planeParts.prop = pg; }
    heli.visible = false; scene.add(heli); }
  const lzRing = mesh(new THREE.RingGeometry(9, 10.5, 40), new THREE.MeshBasicNodeMaterial({ color: 0x7affa0, transparent: true, opacity: .6, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })); lzRing.rotation.x = -Math.PI / 2; lzRing.visible = false; scene.add(lzRing);
  const lzBeam = mesh(new THREE.CylinderGeometry(.6, .6, 60, 10, 1, true), new THREE.MeshBasicNodeMaterial({ color: 0x7affa0, transparent: true, opacity: .12, depthWrite: false, side: THREE.DoubleSide, fog: false }), 0, 30, 0); lzBeam.visible = false; scene.add(lzBeam);
  let heliAudio = null;
  const heliSound = (dist, on) => {
    try { const ac = sound.ac; if (!ac || !sound.noiseBuf) return; if (!heliAudio) { const s = ac.createBufferSource(); s.buffer = sound.noiseBuf; s.loop = true; const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; const g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain(); g.gain.value = 0; lfo.frequency.value = 13; lg.gain.value = .5; lfo.connect(lg); lg.connect(g.gain); s.connect(lp); lp.connect(g); g.connect(ac.destination); s.start(); lfo.start(); heliAudio = { g, lp }; } heliAudio.g.gain.setTargetAtTime(on ? Math.max(.02, 1.1 * Math.exp(-dist / 260)) : 0, ac.currentTime, .3); } catch (_) { }
  };

  // ---------- Inventar-Fenster ----------
  let sel = null;
  const renderPanel = () => {
    const g = GS(), c = cap(), used = sizeUsed(); let h = `<h3>Shared inventory · Gemeinsames Inventar <span style="float:right;opacity:.7">${used}/${c}</span></h3><div id="slots">`;
    const cells = []; for (const id of g.inv) { const sz = DEF[id].size; if (sz === 0) { continue; } for (let k = 0; k < sz; k++) cells.push({ id, first: k === 0 }); }
    for (let i = 0; i < c; i++) { const cl = cells[i]; h += cl ? (cl.first ? `<div class="slot full" data-id="${cl.id}" style="${sel === cl.id ? 'outline:2px solid #fff' : ''}"><i>${icon(cl.id, 34)}</i>${DEF[cl.id].de}</div>` : `<div class="slot full" data-id="${cl.id}" style="opacity:.55"><i>${icon(cl.id, 20)}</i>${DEF[cl.id].de}</div>`) : '<div class="slot"></div>'; }
    h += '</div>';
    if (g.inv.includes('backpack')) h += `<p style="font-size:12px;opacity:.7;margin:6px 0 0">Rucksack: +4 Plätze</p>`;
    h += '<div class="acts">';
    if (sel && g.inv.includes(sel)) { h += `<span style="align-self:center">${icon(sel, 24)} ${DEF[sel].en}</span><button id="bUse">Benutzen · Use</button><button class="g" id="bDrop">Ablegen · Drop</button>`; }
    h += '<button class="g" id="bClose" style="margin-left:auto">Schließen · Close</button></div>'; panel.innerHTML = h;
    panel.querySelectorAll('.slot.full').forEach(e => e.onclick = () => { sel = e.dataset.id; renderPanel(); });
    const u = panel.querySelector('#bUse'); if (u) u.onclick = () => { useItem(sel); renderPanel(); };
    const d = panel.querySelector('#bDrop'); if (d) d.onclick = () => { send({ a: 'drop', id: sel, x: player.x, z: player.z }); sel = null; toast('Item dropped here.', 'Hier abgelegt.', 2000); setTimeout(renderPanel, 150); };
    panel.querySelector('#bClose').onclick = () => { panel.style.display = 'none'; };
  };
  invbtn.onclick = () => { panel.style.display = panel.style.display === 'block' ? 'none' : 'block'; sel = null; renderPanel(); };
  const useItem = (id) => {
    if (id === 'drone') { if (drone.on) drone.stop(); else if (S.dead) { } else if (player.mode !== 'walk') toast('Get out of the car first.', 'Erst aussteigen.'); else if (drone.bat < 8) toast('Drone battery empty. Charge at the car.', 'Akku leer, am Auto laden.'); else { panel.style.display = 'none'; drone.start(); } }
    else if (id === 'medkit') { if (S.medUsed) toast('You already used the kit.', 'Du hast die Tasche schon benutzt.'); else { S.medUsed = true; S.hp = Math.min(100, S.hp + 60); toast('+60 health', '', 2000); blip(520, .3, 'sine', .1, 780); } }
    else if (id === 'water') { if (S.waterCd > 0) toast('Not thirsty yet.', 'Noch nicht durstig.'); else { S.hp = Math.min(100, S.hp + 12); S.waterCd = 15; toast('+12 health', '', 1500); } }
    else if (id === 'map') toast('The map shows roads, lakes and cars (bottom right).', 'Die Karte zeigt Straßen und Seen unten rechts.');
    else if (id === 'mask') toast('Dust masks protect the whole team from ash.', 'Staubmasken schützen alle vor Asche.');
    else if (['key', 'fuel'].includes(id)) toast('Use key and fuel at the car.', 'Schlüssel und Benzin am Auto benutzen.');
    else toast('Needed for the plane. Bring it to the wreck.', 'Wird für das Flugzeug gebraucht: zum Wrack bringen.');
  };

  // ---------- Kontext-Knöpfe ----------
  let ctxActionA = null, ctxActionB = null;
  const near = (x, z, r) => Math.hypot(player.x - x, player.z - z) < r;
  const heliState = () => { const g = GS(); if (!g.heli) return null; const n = gnow(); return { x: g.heli.x, z: g.heli.z, landed: n >= g.heli.arrive && !g.heli.leave, arrive: g.heli.arrive, leave: g.heli.leave, n }; };
  const updateCtx = () => {
    ctxActionA = ctxActionB = null; const g = GS();
    if (!S.started || S.dead || g.phase !== 'play' || S.inHeli || S.fishing || S.cine || mg.active) { ctxA.style.display = ctxB.style.display = 'none'; return; }
    const walking = player.mode === 'walk', hs = heliState(), sk = walking ? signNear() : null;
    const carAct = (car.meSeat >= 0 || (walking && car.near(player.x, player.z, 6.5))) ? { t: car.meSeat >= 0 ? 'Get out of the car' : 'Get in the car', f: () => { const r = car.toggle(); if (r === 'far') toast('Too far from the car.', 'Zu weit vom Auto.'); } } : null;
    if (sk) { const cur = nextStation() === sk; ctxActionA = { t: cur ? 'Read the sign' : passed(sk) ? 'Read the sign (done ✔)' : 'Not yet: follow the kiwi first', f: () => (cur || passed(sk)) ? openInfo(sk) : toast('Follow the kiwi to the next place first.', 'Folgt zuerst dem Kiwi.') }; ctxActionB = carAct; }
    else if (walking && g.fishOn && !(g.parts || {}).bl && near(...signPos('bl'), 40)) { const o = g.fish && g.fish.by !== net.id && Date.now() - g.fish.t < 90000; ctxActionA = o ? { t: `${nameOf(g.fish.by)} is fishing …`, f: () => toast('A teammate is fishing right now. Wait for your turn.', '') } : { t: '🎣 Fish for the plane part', f: startFishing }; ctxActionB = carAct; }
    else if (walking && hs && hs.landed && near(hs.x, hs.z, 18)) { ctxActionA = { t: '✈️ Board the plane', f: () => send({ a: 'board' }) }; ctxActionB = carAct; }
    else ctxActionA = carAct;
    ctxA.style.display = ctxActionA ? 'block' : 'none'; if (ctxActionA) ctxA.textContent = ctxActionA.t; ctxB.style.display = ctxActionB ? 'block' : 'none'; if (ctxActionB) { ctxB.textContent = ctxActionB.t; ctxB.style.background = '#f0a860'; }
  };
  ctxA.onclick = () => ctxActionA && ctxActionA.f(); ctxB.onclick = () => ctxActionB && ctxActionB.f();
  const bombGeo = new THREE.RingGeometry(0, 5, 28), bombMat = new THREE.MeshBasicNodeMaterial({ color: 0xff4020, transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(1.6, 1), new THREE.MeshBasicNodeMaterial({ color: 0xff6a20, fog: false })); rock.visible = false; scene.add(rock);
  const flash = new THREE.Sprite(new THREE.SpriteNodeMaterial({ color: 0xffa040, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); flash.scale.set(30, 30, 1); flash.visible = false; scene.add(flash);
  const damage = (n, why) => { return; if (S.dead || S.inHeli || S.cine || S.respT > 0) return; S.hp -= n; hit.style.transition = 'none'; hit.style.opacity = Math.min(.6, n / 80); requestAnimationFrame(() => { hit.style.transition = 'opacity .5s'; hit.style.opacity = 0; }); if (S.hp <= 0) die(why); };
  const die = (why) => {   // kein Ausscheiden: kurz benommen, dann geht es an der Huette weiter
    S.hp = 0; S.respT = 4; if (drone.on) drone.stop(); if (car.meSeat >= 0) car.request('leave'); player.freeze = true; blip(120, .8, 'sawtooth', .15, 40);
    toast('You collapsed. Back on your feet in a moment!', 'Du bist zusammengebrochen. Gleich geht es weiter!', 4000);
  };
  const respawnTick = (dt) => {
    if (!(S.respT > 0)) return; S.respT -= dt; if (S.respT > 0) return; S.respT = 0;
    S.hp = 100; player.x = CRASH.x + 22; player.z = CRASH.z + 18; player.mode = 'walk'; player.ic = 0; if (!S.cine && !S.sign && !S.info) player.freeze = false; toast('Keep going!', 'Weiter geht es!', 2500);
  };
  const phase = (dt) => {
    const e = elapsed(), g = GS(); if (g.phase !== 'play') return;
    const k = Math.min(1, e / 780); if (S.cine) return;
    if (sky) { sky.fogDensity.value = .00022 * (1 + k * 6.5 + (e > 870 ? 6 : 0)); cloud.value = .1 + .35 * k; }
    redv.style.opacity = Math.min(1, Math.max(0, (e - 120) / 700) * .65 + (e > 840 ? .35 * Math.min(1, (e - 840) / 30) : 0));
    const outside = !S.inHeli && player.mode !== 'ghost' && car.meSeat < 0 && !(Math.abs(player.x - HUT.x) < 3 && Math.abs(player.z - HUT.z) < 2.5);
    // Asche
    player.speedMul = (e > 540 ? .85 : 1) * (online() && myRoles().includes('scout') ? 1.18 : 1);
    if (e > 720 && !S.dead && outside) damage(dt * (g.inv.includes('mask') ? .45 : 1.6), 'ash');
    if (e > 870 && !S.dead && !S.inHeli) damage(dt * 28, 'wave');
    if (e > 870 && !S.msgSeen.has('wave')) { S.msgSeen.add('wave'); toast('THE ASH CLOUD IS HERE!', 'Die Aschewolke ist da! Nur der Hubschrauber rettet noch.', 8000); speak('The ash cloud is here!'); boom(1, 150); }
    // Bomben
    if (e > 360 && !S.dead && !S.inHeli) { S.bombT -= dt; if (S.bombT <= 0) { S.bombT = Math.max(3.5, 11 - e / 100) * (.7 + Math.random() * .6); const a = Math.random() * 6.28, r = 12 + Math.random() * 55, bx = player.x + Math.cos(a) * r, bz = player.z + Math.sin(a) * r; const ring = new THREE.Mesh(bombGeo, bombMat); ring.rotation.x = -Math.PI / 2; ring.position.set(bx, heightAt(bx, bz) + .2, bz); scene.add(ring); S.bombs.push({ x: bx, z: bz, t: 2.6, ring }); blip(220, .5, 'sawtooth', .06, 90); } }
    for (let i = S.bombs.length - 1; i >= 0; i--) { const b = S.bombs[i]; b.t -= dt; const gy = heightAt(b.x, b.z); b.ring.scale.setScalar(1 + Math.sin(b.t * 12) * .08);
      if (b.t > 0) { rock.visible = i === S.bombs.length - 1; rock.position.set(b.x, gy + b.t * b.t * 42 + 2, b.z); rock.scale.setScalar(1); }
      else { rock.visible = false; flash.position.set(b.x, gy + 4, b.z); flash.visible = true; setTimeout(() => { flash.visible = false; }, 220); scene.remove(b.ring); S.bombs.splice(i, 1); const d = Math.hypot(b.x - player.x, b.z - player.z); boom(Math.max(.15, 1 - d / 160), 260); if (d < 6.5) damage(45, 'bomb'); } }
  };

  // ---------- Geist ----------
  const ghost = (dt) => {
    const k = player.keys, joy = player.joy, sp = 16, fw = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0) - joy.dy, sd = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + joy.dx, y = player.yaw, p = player.pitch, cp = Math.cos(p);
    S.gx += (-Math.sin(y) * cp * fw + Math.cos(y) * sd) * sp * dt; S.gy += (Math.sin(p) * fw + ((k.Space ? 1 : 0) - (k.KeyC ? 1 : 0) + player.alt)) * sp * dt; S.gz += (-Math.cos(y) * cp * fw - Math.sin(y) * sd) * sp * dt; S.gy = Math.max(heightAt(S.gx, S.gz) + 2, S.gy);
    player.view = { x: S.gx, y: S.gy, z: S.gz }; player.x = S.gx; player.z = S.gz; player.dr = null;
  };

  // ---------- Minikarte ----------
  const mctx = mini.getContext('2d');
  const drawMini = () => {
    const c = mctx, N = 280, hasMap = true, R = drone.anyFlying() ? 560 : 340;
    c.clearRect(0, 0, N, N); if (!hasMap) { c.fillStyle = '#fff9'; c.font = '16px system-ui'; c.textAlign = 'center'; c.fillText('Find the map', N / 2, N / 2 - 6); c.font = '13px system-ui'; c.fillText('Karte suchen (Hütte)', N / 2, N / 2 + 14); return; }
    const sc = N / 2 / R; c.save(); c.translate(N / 2, N / 2); c.beginPath(); c.arc(0, 0, N / 2 - 2, 0, 7); c.clip(); c.rotate(player.yaw);
    const P = (x, z) => [(x - player.x) * sc, (z - player.z) * sc];
    c.strokeStyle = '#d8c8a0cc'; c.lineWidth = 4; for (const rd of (info.roads || [])) { c.beginPath(); rd.forEach((p, i) => { const [x, y] = P(p[0], p[1]); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.stroke(); }
    c.fillStyle = '#3aa0e866'; for (const p of info.pools) { const [x, y] = P(p.x, p.z); c.beginPath(); c.arc(x, y, Math.max(3, p.a * sc), 0, 7); c.fill(); } { const b = info.blueLake, [bx, by] = P(b.x, b.z); c.beginPath(); c.arc(bx, by, b.r * sc, 0, 7); c.fill(); const [fx, fy] = P(info.falls.pool.x, info.falls.pool.z); c.beginPath(); c.arc(fx, fy, 5, 0, 7); c.fill(); }
    // Hütte, Wrack, Landeplatz, Stationen (nur nach Fund bekannt: Wrack/Hütte immer)
    const mk = (x, z, col, kind) => { const [px, py] = P(x, z); c.save(); c.translate(px, py); c.rotate(-player.yaw); c.fillStyle = col; c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath();
      if (kind === 'plane') { c.moveTo(0, -9); c.lineTo(3, -2); c.lineTo(10, 3); c.lineTo(3, 3); c.lineTo(2, 8); c.lineTo(-2, 8); c.lineTo(-3, 3); c.lineTo(-10, 3); c.lineTo(-3, -2); c.closePath(); }
      else if (kind === 'hut') { c.moveTo(-8, 2); c.lineTo(0, -7); c.lineTo(8, 2); c.lineTo(6, 2); c.lineTo(6, 8); c.lineTo(-6, 8); c.lineTo(-6, 2); c.closePath(); }
      else if (kind === 'heli') { c.arc(0, 0, 6, 0, 7); c.moveTo(-11, -2); c.lineTo(11, -2); c.moveTo(0, 6); c.lineTo(0, 12); }
      else { c.arc(0, 0, 6, 0, 7); }
      c.fill(); c.stroke(); if (kind === 'q') { c.fillStyle = '#222'; c.font = 'bold 10px sans-serif'; c.textAlign = 'center'; c.fillText('?', 0, 4); } c.restore(); };
    mk(CRASH.x, CRASH.z, '#a05030', 'plane');
    { const gl = goal(); if (gl) mk(gl.x, gl.z, '#ffd070', 'q'); }
    { const g = GS(), hs = heliState(); if (hs) mk(hs.x, hs.z, '#4ade80', 'heli'); else if (g.st === 'plane' || g.st === 'magic') mk(g.plane.x, g.plane.z, '#4ade80', 'heli'); }
    { const [x, y] = P(car.st.x, car.st.z); c.save(); c.translate(x, y); c.rotate(-car.st.yaw); c.fillStyle = '#e8742a'; c.fillRect(-4, -7, 8, 14); c.restore(); }
    for (const [id, o] of net.others) if (o.seen) { const [x, y] = P(o.x, o.z), r = net.roster.find(q => q.id === id); c.fillStyle = r ? r.color : '#fff'; c.beginPath(); c.arc(x, y, 5, 0, 7); c.fill(); }
    c.restore(); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(N / 2, N / 2 - 9); c.lineTo(N / 2 + 6, N / 2 + 6); c.lineTo(N / 2 - 6, N / 2 + 6); c.fill();
  };

  // ---------- Ende-Bildschirm ----------
  const showEnd = (g) => {
    if (S.shownEnd) return; S.shownEnd = true; const r = g.res || {}, win = g.phase === 'win', m = Math.floor((r.secs || 0) / 60), s = String((r.secs || 0) % 60).padStart(2, '0');
    endv.style.display = 'flex'; endv.style.background = win ? 'radial-gradient(circle,#ffb060cc,#301020f2)' : 'radial-gradient(circle,#802000dd,#100000f8)';
    endv.innerHTML = win ? `<h1>You won!</h1><p>You fixed the car, won three plane parts at the Emerald Lakes, the Blue Lake and Taranaki Falls, and built your plane together. With a little kiwi magic, ${r.total > 1 ? 'all ' + r.total + ' of you' : 'you'} flew away from Tongariro, toward the South Island. Kia ora, rangers!</p><p><small>Time: ${m}:${s}</small></p><b id="again">New round</b>` : `<h1>No escape</h1><p>You had only ${r.ok != null ? r.ok : 0} correct answers. The kiwi needs at least 6 to fix your plane, so you can't fly to the South Island.</p><b id="again">New round</b>`;
    endv.querySelector('#again').onclick = () => { if (online()) net.send({ t: 'g', a: 'newround' }); else location.reload(); };
    { const n = document.createElement('p'); n.innerHTML = '<small>This room closes automatically in <b id="rc" style="all:unset">45</b> s, so the next team can play.</small>'; endv.appendChild(n); let left = 45; const iv = setInterval(() => { left--; const e = n.querySelector('#rc'); if (e) e.textContent = Math.max(0, left); if (left <= -3) clearInterval(iv); }, 1000); }
    speak(win ? 'We made it. Thank you, rangers.' : 'The ash cloud is here.'); if (!win) boom(1, 120);
  };

  // ---------- Natur-Ereignisse: Schwefelgas, Erdrutsch, Karakia ----------
  const zones = [];   // Schadenszonen {x,z,r,dps,kind}
  { const em = stationPos.em(); for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2, x = em[0] + Math.cos(a) * 8, z = em[1] + Math.sin(a) * 8; zones.push({ x, z, r: 4.6, dps: 9, kind: 'gas' }); } }
  const puffTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 2, 32, 32, 30); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); return t; })();
  const puffs = [];
  const addPuffs = (z0, color, n) => { for (let i = 0; i < n; i++) { const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: puffTex, color, transparent: true, depthWrite: false, opacity: .35, fog: true })); s.userData = { z0, ph: Math.random() * 6.28, rr: Math.random() * z0.r * .8 }; scene.add(s); puffs.push(s); } };
  for (const z of zones) addPuffs(z, 0xe8d850, 7);
  const slide = { done: false, x: 0, z: 0, rocks: [], gap: null };
  const triggerSlide = () => {
    if (slide.done) return; slide.done = true; const R = info.roads[2]; let best = null, bs = 1e9;
    for (let k = Math.floor(R.length * .28); k < Math.floor(R.length * .6); k += 6) { const p = R[k], q = R[k + 3]; let tx = q[0] - p[0], tz = q[1] - p[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; let sc = 0; for (const sgn of [-1, 1]) { let ok = 0; for (let d = 34; d <= 70; d += 6) ok += slopeAt(p[0] - tz * d * sgn, p[1] + tx * d * sgn) < .5 ? 0 : 1; sc = Math.min(sc || 99, ok); } if (sc < bs) { bs = sc; best = { p, tx, tz }; } }
    const { p, tx, tz } = best, nx = -tz, nz = tx; slide.x = p[0]; slide.z = p[1];
    const geo = rockGeo(1, .35, 5), mat = new THREE.MeshStandardNodeMaterial({ color: 0x77706a, roughness: 1, flatShading: true, emissive: 0x201c18 }), n = 34, im = new THREE.InstancedMesh(geo, mat, n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e1 = new THREE.Euler(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), R0 = rng(321);
    for (let i = 0; i < n; i++) { const lat = (i / (n - 1) * 2 - 1) * 32; if (Math.abs(lat) < 5) { Sc.set(0, 0, 0); m4.compose(V.set(0, -50, 0), q, Sc); im.setMatrixAt(i, m4); slide.rocks.push(null); continue; } const x = p[0] + nx * lat, z = p[1] + nz * lat, s = 1.6 + R0() * 2.4; e1.set(R0() * 3, R0() * 6, R0() * 3); q.setFromEuler(e1); m4.compose(V.set(x, heightAt(x, z) + s * .3, z), q, Sc.set(s * 1.2, s * .8, s)); im.setMatrixAt(i, m4); slide.rocks.push([x, z, s]); }
    im.frustumCulled = false; scene.add(im);
    for (const sgn of [-1, 1]) { const c = [p[0] + nx * 18.5 * sgn, p[1] + nz * 18.5 * sgn]; addSolid(c[0], c[1], 13.6, 3, Math.atan2(nx * sgn, nz * sgn) * 0 + Math.atan2(tx, tz)); }
    const gapZone = { x: p[0], z: p[1], r: 6.5, dps: 6, kind: 'ash', slow: true }; zones.push(gapZone); addPuffs(gapZone, 0x7a7068, 10);
    toast('Landslide! The road is blocked.', 'Erdrutsch! Die Straße ist blockiert.', 6000); boom(1, 140); S.shake = 2.2;
  };
  const inZone = (x, z) => zones.find(q => q.on !== false && Math.hypot(x - q.x, z - q.z) < q.r);
  const zoneTick = (dt, t) => {
    zones.forEach((q, i) => { if (q.kind === 'gas') q.on = Math.sin(gnow() / 1000 * .5 + i * 1.9) > -.15; });
    for (const s of puffs) { const u = s.userData; s.visible = Math.hypot(player.x - u.z0.x, player.z - u.z0.z) < 170; if (!s.visible) continue; const a = t * .3 + u.ph; s.position.set(u.z0.x + Math.cos(a) * u.rr, heightAt(u.z0.x, u.z0.z) + 1.2 + (Math.sin(t + u.ph) * .5 + .5) * 2.6, u.z0.z + Math.sin(a * 1.3) * u.rr); s.scale.setScalar(4.2 + Math.sin(t * .8 + u.ph) * 1.2); s.material.opacity = u.z0.on === false ? .05 : .38; }
    if (S.dead || S.inHeli || S.cine) return;
    const px = player.mode === 'walk' ? player.x : car.st.x, pz = player.mode === 'walk' ? player.z : car.st.z, zn = inZone(px, pz);
    if (zn) { const prot = car.meSeat >= 0 ? .25 : 1, mk = has('mask') ? .45 : 1; damage(dt * zn.dps * prot * mk, zn.kind); if (zn.slow && car.meSeat === 0 && car.st.v > 6) car.st.v = 6; if (!S.msgSeen.has('zonewarn' + zn.kind)) { S.msgSeen.add('zonewarn' + zn.kind); toast(zn.kind === 'gas' ? 'Sulphur gas! Get out of the yellow cloud.' : 'Ash field! Go through quickly or go around.', zn.kind === 'gas' ? 'Schwefelgas! Raus aus der gelben Wolke.' : 'Ascheschleier! Schnell durch oder außen herum.', 4000); } }
  };
  // Karakia: 5 Sekunden gehalten
  const KAR = { t0: 0, on: false };
  const karakiaStart = () => { if (KAR.on || S.respect) return; KAR.on = true; KAR.t0 = performance.now(); };
  const karakiaStop = () => { KAR.on = false; };
  ctxA.addEventListener('pointerdown', () => { if (ctxActionA && ctxActionA.hold) karakiaStart(); }); addEventListener('pointerup', karakiaStop); addEventListener('pointercancel', karakiaStop);
  addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat && ctxActionA && ctxActionA.hold) karakiaStart(); }); addEventListener('keyup', (e) => { if (e.code === 'KeyE') karakiaStop(); });
  const karakiaTick = () => { if (!KAR.on) return; const p = (performance.now() - KAR.t0) / 5000; if (!ctxActionA || !ctxActionA.hold) { KAR.on = false; return; } ctxA.textContent = `Karakia ... ${Math.min(100, Math.round(p * 100))}%`; if (p >= 1) { KAR.on = false; S.respect = true; filmStart('karakia'); } };

  // ---------- Film: Kamerafahrten mit Letterbox und Untertiteln ----------
  const bars = [el('div', 'barT'), el('div', 'barB')]; const fade = el('div', 'fadeF'); const skipF = el('div', 'skipF'); const subF = el('div', 'subF');
  { const st = document.createElement('style'); st.textContent = '#barT,#barB{position:fixed;left:0;right:0;height:0;background:#000;z-index:11;pointer-events:none;transition:height .8s}#barT{top:0}#barB{bottom:0}#fadeF{position:fixed;inset:0;background:#000;z-index:12;opacity:0;pointer-events:none}#skipF{position:fixed;right:14px;top:max(14px,env(safe-area-inset-top));z-index:13;padding:8px 16px;border-radius:999px;background:#0008;border:1px solid #fff6;color:#fff;font-size:14px;display:none;cursor:pointer}#subF{position:fixed;left:50%;transform:translateX(-50%);bottom:14%;z-index:13;width:min(92vw,640px);text-align:center;color:#fff;font-size:19px;line-height:1.35;text-shadow:0 2px 8px #000;pointer-events:none}'; document.head.appendChild(st); }
  skipF.textContent = 'Skip'; for (const e of [skipF]) e.addEventListener('pointerdown', ev => ev.stopPropagation());
  const camQ = new THREE.Quaternion(), lm = new THREE.Matrix4(), UP = new THREE.Vector3(0, 1, 0), ve = new THREE.Vector3(), vt = new THREE.Vector3();
  const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, mix = (a, b, t) => a + (b - a) * t;
  const VOICE = { mount: ['NGĀURUHOE', .72, .8], kiwi: ['KIWI', 1.0, .92], tui: ['TŪĪ', 1.25, 1.12], falcon: ['KĀREAREA', .88, 1.08], base: ['RANGER BASE', 1.0, 1.0] };
  const gnd = (x, z, h = 0) => heightAt(x, z) + h;
  const SCENES = {
  };
  const filmStart = (name, o) => {
    const sc = SCENES[name]; if (!sc || S.cine || S.dead) return false; sc.o = o || { x: player.x, z: player.z };
    S.cine = { name, t: 0, sc, mode: player.mode, lineI: -1 }; player.freeze = true; player.mode = 'cine'; for (const b of bars) b.style.height = '11%'; skipF.style.display = sc.noskip ? 'none' : 'block'; subF.innerHTML = ''; if (sc.fadeIn) { fade.style.transition = 'none'; fade.style.opacity = 1; setTimeout(() => { fade.style.transition = `opacity ${sc.fadeIn}s`; fade.style.opacity = 0; }, 60); }
    if (sc.start) sc.start(); S.msgSeen.add('film:' + name); return true;
  };
  const filmEnd = () => { if (!S.cine) return; const c = S.cine; S.cine = null; if (c.sc.end) c.sc.end(); player.freeze = false; player.mode = c.mode === 'heli' ? 'heli' : 'walk'; player.view = null; player.camQuat = null; for (const b of bars) b.style.height = 0; skipF.style.display = 'none'; subF.innerHTML = ''; };
  skipF.onclick = () => { try { speechSynthesis.cancel(); } catch (_) { } try { S.voEl && S.voEl.pause(); } catch (_) { } filmEnd(); };
  const filmTick = (dt) => {
    const c = S.cine; if (!c) return; c.t += dt; const L0 = c.sc.lines; if (c.li === undefined) { c.li = -1; c.speechDone = true; c.lineStart = 0; }
    // naechste Zeile erst, wenn die vorige zu Ende gesprochen ist
    const nx = c.li + 1; if (nx < L0.length && c.speechDone && c.t - c.lineStart > .35 && c.t >= (c.sc.dyn ? 0 : L0[nx][0])) {
      c.li = nx; c.lineStart = c.t; c.speechDone = false; const L = L0[nx], v = VOICE[L[1]];
      subF.innerHTML = `<div style="font-size:12px;letter-spacing:.14em;color:#f0a860;margin-bottom:2px">${v[0]}</div>${L[2]}<div style="font-size:14px;opacity:.7;margin-top:2px">${L[3]}</div>`;
      const cc = c; speakAs(L[1], L[2], () => { if (S.cine === cc) cc.speechDone = true; }, L[4] || (c.name + '_' + nx));
    }
    const cm = c.sc.cam(c.t); ve.set(...cm.pos); vt.set(...cm.look); lm.lookAt(ve, vt, UP); camQ.setFromRotationMatrix(lm);
    const sh = c.name === 'wake' ? .02 * (1 - ease(0, 8, c.t)) : 0; player.view = { x: cm.pos[0] + (Math.random() - .5) * sh, y: cm.pos[1], z: cm.pos[2] }; player.camQuat = camQ.clone();
    if (c.sc.tick) c.sc.tick(c.t, dt);
    const lastDone = c.li >= L0.length - 1 && c.speechDone && c.t - c.lineStart > .8;
    if ((lastDone && c.t >= (c.sc.dyn ? 0 : c.sc.dur)) || c.t > c.sc.dur + 40) filmEnd();
  };


  // ---------- Abenteuer an den Stationen: Tauchen (Blue Lake), Mast (Emerald), Glühwürmchen-Höhle (Falls) ----------
  const lakeGeo = (() => {
    const lk = info.blueLake, st = stationPos.bl(); let dx = st[0] - lk.x, dz = st[1] - lk.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    let shore = null, mic = null, deep = null, dd = 0;
    for (let d = lk.r * 1.39; d > 4; d -= 1) { const x = lk.x + dx * d, z = lk.z + dz * d, wl = waterAt(x, z), dep = wl == null ? 0 : wl - heightAt(x, z); if (!shore && dep > .15) shore = [lk.x + dx * (d + 2.5), lk.z + dz * (d + 2.5)]; if (shore && dep > dd) { dd = dep; deep = [x, z]; } if (shore && dep >= 3.6) { mic = [x, z]; break; } }
    if (!shore) shore = [st[0], st[1]]; if (!mic) mic = deep || [lk.x + dx * lk.r * .5, lk.z + dz * lk.r * .5];
    const px = -dz, pz = dx; let dry = shore.slice(); for (let k = 0; k < 40 && heightAt(dry[0], dry[1]) < lk.y + .5; k++) { dry[0] += dx; dry[1] += dz; }
    return { dx, dz, shore, dry, mic, px, pz, scuba: [dry[0] + px * 4.2, dry[1] + pz * 4.2], stone: [dry[0] - px * 3.2, dry[1] - pz * 3.2] };
  })();
  const mastPos = () => { const e = stationPos.em(); return [e[0] + 3.2, e[1] - 4.8]; };
  DEF.mic.at = () => lakeGeo.mic; DEF.scuba.at = () => lakeGeo.scuba; DEF.antenna.at = mastPos; DEF.antenna.h = 9.7;
  DEF.torch.at = () => { const w = stationPos.wf(); return [w[0] + 6.5, w[1] - 1.5]; };
  { // Kiste, Tapu-Stein am Ufer, Fackelständer am Wasserfall
    const wood = M(0x7a5a38, { emissive: 0x1a1208 }), stone = M(0x8a8a86, { emissive: 0x1c1c1a });
    const [cx, cz] = lakeGeo.scuba; const crate = mesh(new THREE.BoxGeometry(1.2, .7, .8), wood, cx, heightAt(cx, cz) + .35, cz); crate.rotation.y = Math.atan2(lakeGeo.dx, lakeGeo.dz); scene.add(crate);
    const [sx, sz] = lakeGeo.stone; const g = new THREE.Group(); g.position.set(sx, heightAt(sx, sz), sz); g.add(mesh(new THREE.CylinderGeometry(.5, .75, 1.5, 7), stone, 0, .75, 0)); g.add(mesh(new THREE.TorusGeometry(.55, .06, 6, 16), M(0x3fa070, { emissive: 0x104030 }), 0, 1.2, 0)); g.children[1].rotation.x = Math.PI / 2; scene.add(g);
    const [tx, tz] = DEF.torch.at(); scene.add(mesh(new THREE.CylinderGeometry(.35, .45, .5, 8), wood, tx, heightAt(tx, tz) + .25, tz));
  }
  // --- Luft ---
  S.air = 14; S.airMax = 14;
  { const st = document.createElement('style'); st.textContent = '#airbar{position:fixed;left:50%;transform:translateX(-50%);top:62px;z-index:6;width:200px;height:12px;border-radius:7px;background:#0a2a3acc;border:1px solid #9ad8f0aa;overflow:hidden;display:none;pointer-events:none}#airbar i{display:block;height:100%;background:#7fd8ff;width:100%}#airlbl{position:fixed;left:50%;transform:translateX(-50%);top:76px;z-index:6;color:#cfeeff;font:12px system-ui;letter-spacing:.14em;display:none;pointer-events:none;text-shadow:0 1px 4px #000}#tmg{position:fixed;left:50%;transform:translateX(-50%);bottom:26%;z-index:7;width:min(80vw,320px);display:none;text-align:center;color:#fff;font:13px system-ui;text-shadow:0 1px 4px #000;pointer-events:none}#tmg .tr{position:relative;height:18px;border-radius:9px;background:#0a2a3acc;border:1px solid #fff8;margin-bottom:6px}#tmg .tg{position:absolute;top:0;bottom:0;background:#4ade80aa;border-radius:8px}#tmg .tm{position:absolute;top:-4px;width:4px;height:24px;background:#fff;border-radius:2px;margin-left:-2px}'; document.head.appendChild(st); }
  const airbar = el('div', 'airbar'), airlbl = el('div', 'airlbl'), tmgEl = el('div', 'tmg'); airbar.innerHTML = '<i></i>'; airlbl.textContent = 'AIR'; tmgEl.innerHTML = '<div class="tr"><div class="tg"></div><div class="tm"></div></div><span></span>';
  const bubblesAt = (n) => { };
  // --- Fauna im See: Aale (tuna) und Süßwasserkrebse (kōura) ---
  const eels = [], koura = [];
  {
    const fa = new THREE.Group(); scene.add(fa); const mc = lakeGeo.mic, rr = rng(77);
    const mk = (n, rad, col, R, ph, w) => { const segs = []; for (let i = 0; i < n; i++) { const m = mesh(new THREE.SphereGeometry(rad * (1 - i / n * .55), 8, 6), M(col, { roughness: .5, emissive: 0x0a0c08 }), 0, 0, 0); m.scale.z = 1.5; fa.add(m); segs.push(m); } eels.push({ segs, R, ph, w, n, big: rad > .2 }); };
    mk(16, .17, 0x4a5236, 7, 0, .22); mk(14, .14, 0x585e40, 10, 2.1, -.17); mk(22, .26, 0x3a4028, 5, 4.2, .12);
    for (let i = 0; i < 7; i++) { const g = new THREE.Group(), body = M(0xc0602a, { emissive: 0x2a1006 }); g.add(mesh(new THREE.SphereGeometry(.09, 8, 6), body, 0, 0, 0)); g.children[0].scale.set(1, .6, 1.8); for (const sx of [-1, 1]) { const c = mesh(new THREE.SphereGeometry(.05, 6, 5), body, sx * .1, 0, .2); c.scale.z = 1.8; g.add(c); } fa.add(g); koura.push({ g, a: rr() * 6.28, r: 1.5 + rr() * 6, w: (rr() - .5) * .25, ph: rr() * 6 }); }
  }
  const faunaG = eels[0] && eels[0].segs[0].parent;
  const faunaTick = (t) => {
    const mc = lakeGeo.mic, lk = info.blueLake; const nearF = Math.hypot(player.x - mc[0], player.z - mc[1]) < 110; if (faunaG) faunaG.visible = nearF; if (!nearF) return;
    for (const e of eels) { const a = t * e.w + e.ph; for (let i = 0; i < e.n; i++) { const aa = a - i * .05 * Math.sign(e.w || 1), r = e.R + Math.sin(t * 2.2 - i * .5) * .3, x = mc[0] + Math.cos(aa) * r, z = mc[1] + Math.sin(aa) * r, y = Math.max(heightAt(x, z) + .35, Math.min(lk.y - .6, heightAt(x, z) + .8 + Math.sin(t * 1.3 + e.ph) * .25)); const m = e.segs[i]; m.position.set(x, y, z); m.rotation.y = -aa + (e.w > 0 ? 0 : Math.PI) + Math.PI / 2; } e.hx = mc[0] + Math.cos(a) * e.R; e.hz = mc[1] + Math.sin(a) * e.R; }
    for (const k of koura) { const a = k.a + t * k.w, x = mc[0] + Math.cos(a) * k.r, z = mc[1] + Math.sin(a) * k.r; k.g.position.set(x, heightAt(x, z) + .08, z); k.g.rotation.y = -a + Math.sin(t * 2 + k.ph) * .5; }
  };
  // --- Karakia am Tapu-Stein: im Lauf von advTick, 5 s halten (oben), Taucherabenteuer unten ---
  const TM = { on: false, hits: 0, tgt: .5, w: .2, t0: 0 };
  const tmgPos = () => { const u = ((performance.now() - TM.t0) / 1000 * .95) % 2; return u < 1 ? u : 2 - u; };
  const tmgNew = () => { TM.tgt = .2 + Math.random() * .6; tmgEl.querySelector('.tg').style.left = (TM.tgt - TM.w / 2) * 100 + '%'; tmgEl.querySelector('.tg').style.width = TM.w * 100 + '%'; };
  const tmgStart = () => { TM.on = true; TM.hits = 0; TM.t0 = performance.now(); tmgNew(); };
  const tmgFree = () => {
    TM.on = false;
    if (!S.respect && !S.rude) { S.rude = true; const a = Math.random() * 6.28, bx = player.x + Math.cos(a) * 12, bz = player.z + Math.sin(a) * 12, ring = new THREE.Mesh(bombGeo, bombMat); ring.rotation.x = -Math.PI / 2; ring.position.set(bx, heightAt(bx, bz) + .2, bz); scene.add(ring); S.bombs.push({ x: bx, z: bz, t: 2.2, ring }); S.shake = 1.6; boom(.8, 200); toast('You took without asking. The lake shudders.', 'Ihr habt ohne zu fragen genommen. Der See erzittert.', 5000); enqueue('rudemic', 'mount', 'You did not ask. The water remembers. The old eels will remember too.', 'Ihr habt nicht gefragt. Das Wasser erinnert sich. Die alten Aale erinnern sich auch.'); }
    send({ a: 'pick', id: 'mic' }); blip(1200, .2, 'sine', .08);
  };
  const tmgHit = () => {
    if (Math.abs(tmgPos() - TM.tgt) < TM.w / 2) { TM.hits++; blip(700 + TM.hits * 250, .1, 'sine', .06); if (TM.hits >= 3) tmgFree(); else tmgNew(); }
    else { S.air = Math.max(0, S.air - 4); blip(180, .2, 'sawtooth', .06); toast('Tangled! The cable pulls at you. -4 s air', 'Verheddert! -4 s Luft', 1400); tmgNew(); }
  };
  // --- Szenen: Mast und Glühwürmchen ---
  SCENES.mast = {
    dur: 12,
    cam(t) { const o = SCENES.mast.o, e = ease(0, 6, t), a = -1.2 + ease(0, 12, t) * 2.6, r = 3.2 + e * 3.4, y = 1.4 + e * 8.4, tp = gnd(o.x, o.z, 9.6), ng = info.places.ngauruhoe, k = ease(7, 12, t); return { pos: [o.x + Math.cos(a) * r, gnd(o.x, o.z, y), o.z + Math.sin(a) * r], look: [mix(o.x, ng.x, k), mix(gnd(o.x, o.z, 3 + e * 6.5), gnd(ng.x, ng.z, 60), k), mix(o.z, ng.z, k)] }; },
    end() { if (!has('antenna')) send({ a: 'pick', id: 'antenna' }); if (!has('mask')) { setTimeout(() => { damage(16, 'gas'); toast('You inhaled sulphur at the top. Dust masks are in the hut.', 'Oben Schwefel eingeatmet. Staubmasken liegen in der Hütte.'); }, 300); } },
    lines: [],
  };
  let glowG = null;
  SCENES.glow = {
    dur: 10,
    start() { const o = SCENES.glow.o; glowG = new THREE.Group(); const r = rng(5), gm = new THREE.SpriteNodeMaterial({ map: puffTex, color: 0x66d8ff, transparent: true, depthWrite: false, opacity: .9, blending: THREE.AdditiveBlending }); for (let i = 0; i < 90; i++) { const a = r() * 6.28, d = 1 + r() * 7, sp = new THREE.Sprite(gm); sp.position.set(o.x + Math.cos(a) * d, heightAt(o.x, o.z) + 4 + r() * 2.5 + d * .1, o.z + Math.sin(a) * d); sp.scale.setScalar(.12 + r() * .16); glowG.add(sp); } scene.add(glowG); fade.style.transition = 'opacity 1.5s'; fade.style.opacity = .8; },
    end() { if (glowG) { scene.remove(glowG); glowG = null; } fade.style.transition = 'opacity .8s'; fade.style.opacity = 0; if (!has('accu')) send({ a: 'pick', id: 'accu' }); },
    cam(t) { const o = SCENES.glow.o, e = ease(0, 5, t); return { pos: [o.x, gnd(o.x, o.z, 1.6), o.z], look: [o.x + Math.sin(t * .25) * 4, gnd(o.x, o.z, 3.2 + e * 5), o.z + Math.cos(t * .25) * 4] }; },
    lines: [],
  };
  const advTick = (dt, t) => {
    faunaTick(t); const walking = player.mode === 'walk' && !S.dead && GS().phase === 'play';
    // Luft
    const uw = walking && player.underwater; S.airMax = has('scuba') ? 60 : 14;
    if (uw && !dive.on) { dive.on = true; if (coop()) net.send({ t: 'ev', k: 'dive', d: { on: 1 } }); } else if (!uw && dive.on) dive.on = false;
    const watch = !coop() || peerNear(lakeGeo.dry[0], lakeGeo.dry[1], 12); S.watch = watch;
    if (uw) { S.air -= dt * (watch ? 1 : S.airMax / 14); if (!watch && !S.msgSeen.has('nowatch' + Math.floor(t / 15))) { S.msgSeen.add('nowatch' + Math.floor(t / 15)); toast('Nobody holds your air line! A teammate must stand at the shore stone.', 'Niemand hält deine Luftleine! Ein Teammitglied muss am Ufer-Stein stehen.', 3500); } if (S.air <= 0) { S.air = 0; damage(dt * 16, 'drown'); } if (!S.msgSeen.has('dive1')) { S.msgSeen.add('dive1'); toast(has('scuba') ? 'Dive kit on. 60 seconds of air.' : 'No dive kit: only 14 seconds of air!', has('scuba') ? 'Tauchausrüstung an. 60 Sekunden Luft.' : 'Ohne Tauchausrüstung: nur 14 Sekunden Luft!', 5000); } if (S.air < 7 && !S.msgSeen.has('airlow' + Math.floor(t / 20))) { S.msgSeen.add('airlow' + Math.floor(t / 20)); toast('Air running low. Swim up!', 'Luft wird knapp. Auftauchen!', 2500); } }
    else S.air = Math.min(S.airMax, S.air + dt * 14);
    const show = uw || S.air < S.airMax - .3; airbar.style.display = airlbl.style.display = show ? 'block' : 'none'; airbar.firstChild.style.width = Math.max(0, S.air / S.airMax * 100) + '%';
    // Zeitgefühl: Fauna-Entdeckung, Aal-Angriff
    if (uw) {
      const dm = Math.hypot(player.x - lakeGeo.mic[0], player.z - lakeGeo.mic[1]);
      if (dm < 10) { enqueue('fauna', 'kiwi', 'Kiwi on the shore. Down there: tuna, the old eels, and kōura, the freshwater crayfish. They lived here before the first canoe.', 'Kiwi am Ufer. Da unten: Tuna, die alten Aale, und Kōura, die Süßwasserkrebse. Sie lebten hier vor dem ersten Kanu.'); }
      if (S.rude) { S.eelCd = (S.eelCd || 0) - dt; for (const e of eels) if (e.big && S.eelCd <= 0 && Math.hypot(player.x - e.hx, player.z - e.hz) < 5.5) { S.eelCd = 1.6; damage(11, 'eel'); toast('The old eel strikes!', 'Der alte Aal greift an!', 1200); S.shake = .5; } }
    }
    // Zeitspiel
    if (TM.on) { if (!uw || Math.hypot(player.x - lakeGeo.mic[0], player.z - lakeGeo.mic[1]) > 5) TM.on = false; else { tmgEl.querySelector('.tm').style.left = tmgPos() * 100 + '%'; tmgEl.lastChild.textContent = `Pull when the marker is in the green: ${TM.hits}/3`; } }
    tmgEl.style.display = TM.on ? 'block' : 'none';
    // Funk-Hinweise (Tama) an den Stationen
    if (walking) {
      const m = mastPos(); if (near(m[0], m[1], 45) && !has('antenna')) enqueue('emhint', 'base', 'The navigation unit is at the top of the mast. The gas comes in waves, move when the cloud thins. Dust masks are in the hut.', 'Das Navigationsgerät sitzt oben am Mast. Das Gas kommt in Wellen, geht, wenn die Wolke dünn wird. Staubmasken liegen in der Hütte.');
      const w = stationPos.wf(); if (near(w[0], w[1], 70) && !has('accu')) enqueue('wfhint', 'base', 'The plane battery is in the hut behind the waterfall. It is pitch dark inside. Tūī keeps a torch by the door.', 'Die Batterie steht in der Hütte hinter dem Wasserfall. Innen ist es stockdunkel. Tūī hält eine Taschenlampe an der Tür bereit.');
    }
  };
  // ---------- Zielpfeil: kleiner Pfeil zum nächsten Ziel ----------
  { const st = document.createElement('style'); st.textContent = '#nav{position:fixed;left:50%;transform:translateX(-50%);top:104px;z-index:6;display:none;align-items:center;gap:8px;padding:5px 14px 5px 8px;border-radius:999px;background:#0a0d14aa;border:1px solid #ffffff33;color:#fff;pointer-events:none;font:13px system-ui}#nav svg{transition:transform .12s linear}#nav b{display:block;font-weight:650;font-size:13px}#nav small{display:block;opacity:.7;font-size:11px}#airbar{top:150px!important}#airlbl{top:164px!important}'; document.head.appendChild(st); }
  const navEl = el('div', 'nav'); navEl.innerHTML = '<svg viewBox="0 0 40 40" width="30" height="30"><path d="M20 3L33 33L20 26L7 33Z" fill="#f0a860" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/></svg><div><b></b><small></small></div>'; const navSvg = navEl.querySelector('svg'), navB = navEl.querySelector('b'), navS = navEl.querySelector('small');
  const goal = () => {   // {x,z,id,label,dist} oder null
    const g = GS(); if (!S.started || S.dead || S.inHeli || g.phase !== 'play') return null;
    const st = stepInfo(); if (!st || st.x === undefined) return null;
    return { x: st.x, z: st.z, id: st.car ? 'car' : 'sign', label: st.short, dist: st.dist };
  };
  const navTick = () => {
    const gl = S.cine || player.mode === 'ghost' ? null : goal(); S.goalId = gl && gl.id; if (!gl) { navEl.style.display = 'none'; return; }
    camera.getWorldDirection(_nv); const dx = gl.x - camera.position.x, dz = gl.z - camera.position.z, fl = Math.hypot(_nv.x, _nv.z) || 1, fx = _nv.x / fl, fz = _nv.z / fl;
    navSvg.style.transform = `rotate(${Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz)}rad)`; navEl.style.display = 'flex'; navB.textContent = gl.label; navS.textContent = `${Math.round(gl.dist != null ? gl.dist : Math.hypot(dx, dz))} m`;
  };
  const _nv = new THREE.Vector3();
  // ---------- Teamwork: ab zwei Spielern braucht man sich gegenseitig, allein geht alles solo ----------
  const coop = () => online() && (net.roster || []).length >= 2;
  // ---------- Rollen: Fahrer, Taucher, Kletterer, Techniker (+ optional Späher) ----------
  const RINFO = { driver: { de: 'Fahrer', ic: '🚗' }, diver: { de: 'Taucher', ic: '🤿' }, climber: { de: 'Kletterer', ic: '🧗' }, tech: { de: 'Techniker', ic: '🔧' }, scout: { de: 'Späher', ic: '🧭' } };
  const PART_ROLE = { mic: 'diver', antenna: 'climber', accu: 'tech' }, PART_NAME = { mic: ['propeller', 'Propeller'], antenna: ['navigation unit', 'Navigationsgerät'], accu: ['plane battery', 'Batterie'] };
  const rolesOf = (id) => ((GS().roles || {})[id]) || [];
  const myRoles = () => online() && rolesOf(net.id).length ? rolesOf(net.id) : ['driver', 'diver', 'climber', 'tech'];
  const holders = (r) => { const g = GS(); return (net.roster || []).map(p => p.id).filter(i => !(g.dead || []).includes(i) && rolesOf(i).includes(r)); };
  const canDo = (r) => !online() || !rolesOf(net.id).length || !holders(r).length || holders(r).includes(net.id);
  const holderName = (r) => { const h = holders(r)[0]; return h == null ? 'a teammate' : nameOf(h); };
  const roleStr = (rs) => rs.map(r => RINFO[r].ic + ' ' + RINFO[r].de).join(' + ');
  const gateAct = (r) => ({ t: `Only ${holderName(r)} (${RINFO[r].de}) can do this`, f: () => toast(`This is ${holderName(r)}'s job (${RINFO[r].de}). Help with ping and cover.`, `Das ist die Aufgabe von ${holderName(r)} (${RINFO[r].de}). Unterstütze mit Ping und Deckung.`) });
  const peers = () => [...net.others.values()].filter(o => o.seen);
  const peerNear = (x, z, r) => peers().some(o => Math.hypot(o.x - x, o.z - z) < r);
  const gasOn = (i, ms) => Math.sin(ms / 1000 * .5 + i * 1.9) > -.15;
  const mastGasOn = () => gasOn(3, gnow());   // die Zone neben dem Mast (Index 3)
  const gasCountdown = () => { const on = mastGasOn(); for (let s = .25; s < 20; s += .25) if (gasOn(3, gnow() + s * 1000) !== on) return { on, s: Math.ceil(s) }; return { on, s: 20 }; };
  const spotterOver = () => { const m = mastPos(); return peers().some(o => o.dr && Math.hypot(o.dr[0] - m[0], o.dr[2] - m[1]) < 75); };
  const sw = { seen: [0, 0, 0], my: 0, sendT: 0 };
  const swPos = (k) => { const w = stationPos.wf(); return [w[0] + (k === 1 ? -3.2 : 3.2), w[1] + 2.6]; };
  { // Schalterpfosten am Wasserfall-Haus
    for (const k of [1, 2]) { const [x, z] = swPos(k), g = new THREE.Group(); g.position.set(x, heightAt(x, z), z); g.add(mesh(new THREE.BoxGeometry(.25, 1.3, .25), M(0x6a6a70, { metalness: .5 }), 0, .65, 0)); g.add(mesh(new THREE.BoxGeometry(.4, .3, .15), M(k === 1 ? 0xe04030 : 0x30c060, { emissive: k === 1 ? 0x601008 : 0x084020 }), 0, 1.35, .05)); scene.add(g); }
  }
  addEventListener('keydown', (e) => { if (e.code === 'KeyE' && !e.repeat && ctxActionA && ctxActionA.sw) sw.my = ctxActionA.sw; }); addEventListener('keyup', (e) => { if (e.code === 'KeyE') sw.my = 0; });
  ctxA.addEventListener('pointerdown', () => { if (ctxActionA && ctxActionA.sw) sw.my = ctxActionA.sw; }); addEventListener('pointerup', () => { sw.my = 0; }); addEventListener('pointercancel', () => { sw.my = 0; });
  const dive = { on: false };
  const spotEl = el('div', 'spot'); { const st = document.createElement('style'); st.textContent = '#spot{position:fixed;left:50%;transform:translateX(-50%);top:150px;z-index:6;padding:6px 16px;border-radius:999px;background:#0a0d14cc;border:1px solid #ffffff44;color:#fff;font:600 14px system-ui;display:none;pointer-events:none}#pingbtn{position:fixed;left:12px;bottom:calc(max(14px,env(safe-area-inset-bottom)) + 56px);z-index:6;padding:9px 16px;border-radius:999px;background:#10141cdd;border:1px solid #ffffff66;color:#fff;font-size:14px;cursor:pointer;display:none}'; document.head.appendChild(st); }
  const pingBtn = el('div', 'pingbtn'); pingBtn.textContent = 'Ping (Q)';
  const pings = [];
  const addPing = (x, z, name, color) => {
    const sp = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: haloTex, color: new THREE.Color(color || '#4ad8ff'), transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, opacity: .9, fog: false })); sp.renderOrder = 18; sp.scale.setScalar(7); const l = lbl(name + ': here!'); l.position.y = 2.2; sp.add(l); l.scale.set(.4, .1, 1); l.position.set(0, .35, 0); scene.add(sp); pings.push({ sp, x, z, t: 12 }); blip(880, .25, 'sine', .07); toast(`${name} pings a place.`, `${name} markiert einen Ort.`, 2500);
  };
  const doPing = () => { if (!S.started || S.dead) return; const f = camera.getWorldDirection(new THREE.Vector3()), fl = Math.hypot(f.x, f.z) || 1; let x = player.x + f.x / fl * 18, z = player.z + f.z / fl * 18; if (online() && myRoles().includes('scout')) { const gl = goal(); if (gl) { x = gl.x; z = gl.z; toast('Scout call: ' + gl.label, 'Späher-Ruf: ' + gl.de, 2500); } } addPing(x, z, nameOf(net.id), (net.roster.find(p => p.id === net.id) || {}).color); net.send({ t: 'ev', k: 'ping', d: { x: Math.round(x), z: Math.round(z) } }); };
  pingBtn.onclick = doPing; addEventListener('keydown', (e) => { if (e.code === 'KeyQ' && !e.repeat) doPing(); });
  net.onEv = (m) => {
    const who = nameOf(m.from), col = (net.roster.find(p => p.id === m.from) || {}).color;
    if (m.k === 'ping' && m.d) addPing(+m.d.x || 0, +m.d.z || 0, who, col);
    else if (m.k === 'sw' && m.d) sw.seen[m.d.k | 0] = performance.now();
    else if (m.k === 'dive') { if (m.d && m.d.on) { toast(`${who} is diving! Stand at the stone on the shore and hold the air line.`, `${who} taucht! Stell dich an den Stein am Ufer und halte die Luftleine.`, 6000); } }
  };
  const coopTick = (dt, t) => {
    const walking = player.mode === 'walk' && !S.dead && GS().phase === 'play', c = coop();
    pingBtn.style.display = S.started && c ? 'block' : 'none';
    for (let i = pings.length - 1; i >= 0; i--) { const p = pings[i]; p.t -= dt; p.sp.position.set(p.x, heightAt(p.x, p.z) + 3 + Math.sin(t * 3) * .4, p.z); p.sp.material.opacity = Math.min(.9, p.t / 2); if (p.t <= 0) { scene.remove(p.sp); pings.splice(i, 1); } }
    // Auto: ohne Beifahrer nur 70 % Tempo
    car.cap = online() ? (net.car.go ? 1 : 0) : 1;
    if (online() && car.meSeat === 0 && !net.car.go && (player.keys.KeyW || player.keys.ArrowUp || player.joy.dy < -.25) && performance.now() - (S.carMsgT || 0) > 4000) { S.carMsgT = performance.now(); const mi = net.car.miss | 0, gg = GS(); toast(gg.st === 'repair' || !gg.fixed ? (gg.st === 'repair' ? 'The engine is dead. Fix it together first (see the job list).' : `Everybody must sit in the car first (${mi} missing).`) : `The car only starts when everyone sits in it (${mi} missing).`, '', 3500); }
    // Drohnenpilot bekommt die Gaswelle am Mast angezeigt
    const m = mastPos(); let sp = '';
    if (c && drone.on && Math.hypot(drone.x - m[0], drone.z - m[1]) < 90) { const gc = gasCountdown(); sp = gc.on ? `GAS at the mast, ${gc.s} s left` : `Mast clear, gas returns in ${gc.s} s`; }
    spotEl.textContent = sp; spotEl.style.display = sp ? 'block' : 'none';
    // Schalter am Wasserfall: zwei Spieler gleichzeitig
    if (walking && sw.my) { const [x, z] = swPos(sw.my); if (!near(x, z, 3.2)) sw.my = 0; else { sw.sendT -= dt; sw.seen[sw.my] = performance.now(); if (sw.sendT <= 0) { sw.sendT = .35; net.send({ t: 'ev', k: 'sw', d: { k: sw.my } }); } } }
    if (c && walking && has('torch') && !has('accu')) { const n = performance.now(); if (n - sw.seen[1] < 900 && n - sw.seen[2] < 900 && (near(...swPos(1), 5) || near(...swPos(2), 5))) { sw.seen = [0, 0, 0]; sw.my = 0; filmStart('glow', { x: player.x, z: player.z }); } }
  };
  // ---------- Kapitelkarten, Namen, weitere Filmszenen ----------
  { const st = document.createElement('style'); st.textContent = '#chap{position:fixed;left:0;right:0;top:26%;z-index:9;text-align:center;color:#fff;pointer-events:none;opacity:0;transition:opacity 1.2s;text-shadow:0 2px 14px #000}#chap small{display:block;letter-spacing:.4em;font-size:13px;color:#f0a860;margin-bottom:8px}#chap b{display:block;font:650 clamp(26px,6vw,46px)/1.1 system-ui;letter-spacing:.04em}#chap span{display:block;margin-top:8px;font-size:15px;opacity:.75}'; document.head.appendChild(st); }
  const chapEl = el('div', 'chap'); let chapT = 0;
  const chapter = (key, n, title, sub) => { return; };   // Story-Kapitelkarten entfernt
  const chapterOld = (key, n, title, sub) => { if (S.msgSeen.has('c:' + key)) return; S.msgSeen.add('c:' + key); chapEl.innerHTML = `<small>${n}</small><b>${title}</b><span>${sub}</span>`; chapEl.style.opacity = 1; clearTimeout(chapT); chapT = setTimeout(() => { chapEl.style.opacity = 0; }, 5200); blip(110, 1.6, 'sine', .06); };
  const nameOf = (id) => { const p = (net.roster || []).find(q => q.id === id); return p ? p.name : 'one of you'; };
  const otherName = () => { const o = (net.roster || []).filter(q => q.id !== net.id); return o.length ? o[Math.floor(Date.now() / 20000) % o.length].name : nameOf(net.id); };

  // ---------- Stimmen: jede Figur klingt anders, jedes Gespraech ist ein Film ----------
  let voices = []; const loadVoices = () => { try { voices = speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang)); } catch (_) { } }; loadVoices(); try { speechSynthesis.addEventListener('voiceschanged', loadVoices); } catch (_) { }
  const BAD = /compact|novelty|whisper|bad news|good news|bells|boing|cellos|organ|zarvox|trinoids|albert|bubbles|jester|junior|ralph|kathy|princess|superstar|wobble|deranged|hysterical/i;
  const MALE = /daniel|arthur|oliver|fred|alex|aaron|gordon|matthew|guy|tom\b|lee\b|rishi|james|george|david|mark|male|ryan|brian|eddy|reed|rocko|thomas/i, FEMALE = /karen|moira|tessa|fiona|samantha|zira|victoria|allison|ava|susan|serena|kate|nicky|catherine|female|jenny|aria|sonia|libby|emma|amy|joanna|martha/i;
  const vScore = (v) => (/premium|enhanced|siri|neural|natural|online/i.test(v.name) ? 3 : 0) + (v.localService ? 1 : 0) + (/en-(GB|AU|NZ|US)/i.test(v.lang) ? 1 : 0) - (BAD.test(v.name) ? 9 : 0);
  let vAssign = {}; try { speechSynthesis.addEventListener('voiceschanged', () => { vAssign = {}; }); } catch (_) { }
  const voiceFor = (who) => {
    if (vAssign[who]) return vAssign[who]; if (!voices.length) loadVoices(); if (!voices.length) return null;
    const sorted = voices.slice().sort((a, b) => vScore(b) - vScore(a)).filter(v => vScore(v) > -5), taken = new Set(Object.values(vAssign)), pick = (pred) => sorted.find(v => pred(v) && !taken.has(v));
    const want = { mount: v => MALE.test(v.name), base: v => MALE.test(v.name), falcon: v => MALE.test(v.name), kiwi: v => FEMALE.test(v.name), tui: v => FEMALE.test(v.name), you: v => true }[who] || (v => true);
    const v = pick(want) || pick(() => true) || sorted[0] || voices[0]; if (v) vAssign[who] = v; return v;
  };
  const motif = (who) => {   // eigener Klang jeder Figur (zusaetzlich zur Stimme)
    if (who === 'mount') { boom(.5, 55); setTimeout(() => boom(.35, 70), 1800); setTimeout(() => boom(.3, 60), 3800); }
    else if (who === 'base') crackle();
    else if (who === 'tui') { [2800, 3500, 2600, 3300].forEach((f, i) => setTimeout(() => blip(f, .06, 'sine', .05, f * 1.2), i * 110)); }
    else if (who === 'kiwi') { blip(900, .22, 'sine', .06, 1400); setTimeout(() => blip(1500, .3, 'sine', .05, 1000), 260); }
    else if (who === 'falcon') { for (let i = 0; i < 4; i++) setTimeout(() => blip(2100, .05, 'square', .035), i * 100); }
  };
  const VO = new Set(); fetch('/audio/vo/index.json').then(r => r.json()).then(l => l.forEach(k => VO.add(k))).catch(() => { });
  const speakAs = (who, txt, done, key) => {
    const v = VOICE[who] || VOICE.mount; let fin0 = false; const fin = () => { if (!fin0) { fin0 = true; done && done(); } };
    motif(who);
    const tts = () => {
      try {
        if (!('speechSynthesis' in window)) throw 0; speechSynthesis.cancel(); const vo = voiceFor(who), parts = (txt.match(/[^.!?]+[.!?]*/g) || [txt]).map(q => q.trim()).filter(Boolean);
        setTimeout(() => { try { parts.forEach((pt, i) => { const u = new SpeechSynthesisUtterance(pt); if (vo) { u.voice = vo; u.lang = vo.lang; } else u.lang = 'en-GB'; u.pitch = v[1]; u.rate = v[2]; if (i === parts.length - 1) { u.onend = fin; u.onerror = fin; } speechSynthesis.speak(u); }); speechSynthesis.resume(); } catch (_) { fin(); } }, who === 'base' ? 420 : 200);
        setTimeout(fin, (txt.length / 8 + 7) * 1000);
      } catch (_) { setTimeout(fin, 800 + txt.length * 55); }
    };
    if (key && VO.has(key)) { try { const a = new Audio('/audio/vo/' + key + '.mp3'); a.onended = fin; a.onerror = tts; a.play().catch(tts); S.voEl = a; setTimeout(fin, 60000); return; } catch (_) { } }
    tts();
  };
  const voiceTest = () => {
    const who = ['mount', 'base', 'kiwi', 'tui', 'falcon']; const names = who.map(w => { const vo = voiceFor(w); return VOICE[w][0] + ': ' + (vo ? vo.name : 'Standard'); });
    let i = 0; const next = () => { if (i < who.length) { const w = who[i++]; speakAs(w, { mount: 'I am the mountain. I woke early tonight.', base: 'Ranger Base to the team. Do you read me? Over.', kiwi: 'Between the clouds, not through.', tui: 'Psst! The hut! Quick, quick!', falcon: 'Rock fall ahead. Run!' }[w], next); } }; next();
    return `${voices.length} Stimmen gefunden. ` + names.join(' · ');
  };
  // --- Bühnenbilder ---
  const STU = [0, 3500, 0];
  const studio = (() => {
    const g = new THREE.Group(); g.position.set(...STU); g.visible = false; scene.add(g);
    const E = (c, e = .35, o = {}) => M(c, { emissive: new THREE.Color(c).multiplyScalar(e).getHex(), roughness: .8, ...o }), add = (geo, mat, x, y, z) => { const m = mesh(geo, mat, x, y, z); g.add(m); return m; };
    add(new THREE.BoxGeometry(7, .2, 7), E(0x8a6a48, .5), 0, -.1, 0); add(new THREE.BoxGeometry(7, 3.2, .2), E(0xb8a888, .45), 0, 1.5, -3.1); add(new THREE.BoxGeometry(.2, 3.2, 7), E(0xb0a080, .45), -3.4, 1.5, 0); add(new THREE.BoxGeometry(.2, 3.2, 7), E(0xb0a080, .45), 3.4, 1.5, 0); add(new THREE.BoxGeometry(7, .2, 7), E(0x6a5a48, .4), 0, 3.1, 0);
    const wc = document.createElement('canvas'); wc.width = 256; wc.height = 128; { const x = wc.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#2a1a3a'); gr.addColorStop(.7, '#d07040'); gr.addColorStop(1, '#f0a860'); x.fillStyle = gr; x.fillRect(0, 0, 256, 128); x.fillStyle = '#1a1220'; x.beginPath(); x.moveTo(0, 128); x.lineTo(70, 90); x.lineTo(130, 50); x.lineTo(150, 50); x.lineTo(210, 100); x.lineTo(256, 128); x.fill(); x.fillStyle = '#ff7030'; x.fillRect(136, 40, 8, 10); }
    const wt = new THREE.CanvasTexture(wc); wt.colorSpace = THREE.SRGBColorSpace; add(new THREE.PlaneGeometry(2.4, 1.2), new THREE.MeshBasicNodeMaterial({ map: wt }), 1.7, 1.7, -2.98);
    add(new THREE.BoxGeometry(2.6, .1, 1.0), E(0x6a4a30, .4), 0, .85, -1.5); for (const sx of [-1.1, 1.1]) add(new THREE.BoxGeometry(.1, .85, .8), E(0x5a3a28, .4), sx, .42, -1.5);
    const radio = add(new THREE.BoxGeometry(.7, .32, .36), E(0x4a5a3a, .5), -.55, 1.06, -1.45); const leds = [0xff3020, 0x30ff60, 0xffc020].map((c, i) => add(new THREE.SphereGeometry(.025, 8, 6), M(c, { emissive: c }), -.8 + i * .09, 1.17, -1.27)); for (let i = 0; i < 2; i++) add(new THREE.CylinderGeometry(.05, .05, .04, 12), E(0x1a1a1a, .2), -.4 + i * .13, 1.12, -1.27).rotation.x = Math.PI / 2;
    add(new THREE.CylinderGeometry(.01, .01, 1.0, 5), E(0xc0c6cc, .5), -.85, 1.7, -1.55); add(new THREE.CylinderGeometry(.045, .04, .09, 10), E(0xf0e8d8, .5), .8, .95, -1.25); add(new THREE.PlaneGeometry(1.0, .7), E(0xe8d8a0, .6), -2.0, 1.7, -2.97);
    const T = new THREE.Group(); T.position.set(0, 0, -2.2); g.add(T); const skin = E(0xd9a98a, .4), jacket = E(0x3a6a4a, .45), dark = E(0x1a1a1a, .15);
    const torso = mesh(new THREE.CapsuleGeometry(.27, .5, 4, 10), jacket, 0, 1.0, 0); T.add(torso); const head = new THREE.Group(); head.position.set(0, 1.62, 0); T.add(head);
    head.add(mesh(new THREE.SphereGeometry(.17, 16, 12), skin)); const cap = mesh(new THREE.CylinderGeometry(.18, .19, .1, 14), E(0x2a4a38, .4), 0, .13, 0); head.add(cap); const brim = mesh(new THREE.BoxGeometry(.3, .02, .16), E(0x2a4a38, .4), 0, .09, .15); head.add(brim);
    for (const sx of [-.06, .06]) head.add(mesh(new THREE.SphereGeometry(.018, 6, 6), dark, sx, .03, .16)); const mouth = mesh(new THREE.SphereGeometry(.04, 8, 6), E(0x5a1a1a, .3), 0, -.07, .15); mouth.scale.set(1.3, .3, .5); head.add(mouth);
    const hs = mesh(new THREE.TorusGeometry(.19, .015, 6, 20, Math.PI), dark, 0, .02, 0); hs.rotation.set(0, 0, 0); head.add(hs); for (const sx of [-.18, .18]) head.add(mesh(new THREE.CylinderGeometry(.045, .045, .04, 10), dark, sx, 0, 0)).rotation.z = Math.PI / 2; const boom2 = mesh(new THREE.CylinderGeometry(.006, .006, .16, 5), dark, .15, -.05, .09); boom2.rotation.z = 1.1; head.add(boom2); head.add(mesh(new THREE.SphereGeometry(.02, 6, 6), dark, .09, -.1, .15));
    const mkArm = (sx) => { const p = new THREE.Group(); p.position.set(sx, 1.3, 0); T.add(p); p.add(mesh(new THREE.CapsuleGeometry(.06, .32, 3, 8), jacket, 0, -.2, 0)); return p; }; const aL = mkArm(-.33), aR = mkArm(.33);
    return { g, T, head, mouth, aL, aR, leds, torso };
  })();
  const studioTick = (t, amp) => { const s = studio; s.mouth.scale.y = .25 + amp * 1.5; s.head.rotation.z = Math.sin(t * 1.3) * .05 + amp * .03; s.head.rotation.x = Math.sin(t * 2.1) * .04; s.torso.position.y = 1.0 + Math.sin(t * 1.5) * .01; s.aR.rotation.x = -1.9 + Math.sin(t * 2) * .05; s.aR.rotation.z = -.5; s.aL.rotation.x = -1.2 + Math.sin(t * 7) * .1 * (amp > .2 ? 1 : .2); s.leds.forEach((l, i) => { l.visible = Math.sin(t * (3 + i * 2) + i) > -.3; }); };
  const mkAnimal = (kind) => {
    const g = new THREE.Group(), E = (c, e = .3, o = {}) => M(c, { emissive: new THREE.Color(c).multiplyScalar(e).getHex(), roughness: .85, ...o }), add = (geo, mat, x, y, z) => { const m = mesh(geo, mat, x, y, z); g.add(m); return m; }; let beakLow, head, sc = 1;
    if (kind === 'kiwi') { sc = 1.5; const b = add(new THREE.SphereGeometry(.28, 14, 10), E(0x6a4a30, .35), 0, .34, 0); b.scale.set(1, .95, 1.15); head = new THREE.Group(); head.position.set(0, .5, -.28); g.add(head); head.add(mesh(new THREE.SphereGeometry(.1, 10, 8), E(0x7a5a3a, .35))); const up = mesh(new THREE.ConeGeometry(.025, .4, 8), E(0xd8c8a0, .4), 0, -.03, -.24); up.rotation.x = Math.PI / 2 + .12; head.add(up); beakLow = mesh(new THREE.ConeGeometry(.018, .34, 8), E(0xc8b890, .4), 0, -.06, -.22); beakLow.rotation.x = Math.PI / 2 + .12; head.add(beakLow); for (const sx of [-.05, .05]) head.add(mesh(new THREE.SphereGeometry(.014, 6, 6), M(0x101010), sx, .03, -.08)); for (const sx of [-.1, .1]) add(new THREE.CylinderGeometry(.015, .015, .26, 6), E(0x8a6a50, .3), sx, .13, .05); }
    else if (kind === 'tui') { sc = 2.2; add(new THREE.CylinderGeometry(.03, .03, .8, 6), E(0x5a3a22, .3), 0, .1, 0).rotation.z = Math.PI / 2; const b = add(new THREE.SphereGeometry(.1, 12, 10), E(0x1a2a3a, .5, { metalness: .4 }), 0, .25, 0); b.scale.set(1, 1, 1.5); head = new THREE.Group(); head.position.set(0, .36, -.14); g.add(head); head.add(mesh(new THREE.SphereGeometry(.065, 10, 8), E(0x20384a, .5, { metalness: .3 }))); const up = mesh(new THREE.ConeGeometry(.02, .09, 6), M(0x101010), 0, -.01, -.1); up.rotation.x = Math.PI / 2; head.add(up); beakLow = mesh(new THREE.ConeGeometry(.015, .07, 6), M(0x101010), 0, -.03, -.09); beakLow.rotation.x = Math.PI / 2; head.add(beakLow); for (const sx of [-.025, .025]) head.add(mesh(new THREE.SphereGeometry(.022, 8, 6), M(0xf4f4f4, { emissive: 0x909090 }), sx, -.06, -.03)); for (const sx of [-.04, .04]) head.add(mesh(new THREE.SphereGeometry(.01, 6, 6), M(0x000000), sx, .015, -.05)); add(new THREE.ConeGeometry(.05, .2, 6), E(0x182838, .5), 0, .2, .2).rotation.x = -Math.PI / 2 - .3; }
    else { sc = 1.6; add(new THREE.SphereGeometry(.5, 12, 8), E(0x7a7a78, .3), 0, .2, 0).scale.set(1, .6, 1); const b = add(new THREE.SphereGeometry(.2, 12, 10), E(0x6a5a48, .4), 0, .75, 0); b.scale.set(1, 1.2, 1.4); add(new THREE.SphereGeometry(.15, 10, 8), E(0xd0c098, .4), 0, .72, -.14); for (const sx of [-1, 1]) { const w = add(new THREE.BoxGeometry(.05, .4, .26), E(0x5a4a38, .4), sx * .2, .75, .08); w.rotation.z = sx * -.1; } add(new THREE.BoxGeometry(.14, .05, .5), E(0x5a4a38, .4), 0, .6, .4).rotation.x = -.3; head = new THREE.Group(); head.position.set(0, 1.03, -.12); g.add(head); head.add(mesh(new THREE.SphereGeometry(.1, 10, 8), E(0x8a7a62, .4))); const up = mesh(new THREE.ConeGeometry(.03, .1, 6), M(0xd8b030, { emissive: 0x4a3a08 }), 0, -.03, -.11); up.rotation.x = Math.PI / 2 + .3; head.add(up); beakLow = mesh(new THREE.ConeGeometry(.02, .08, 6), M(0xc8a028), 0, -.06, -.09); beakLow.rotation.x = Math.PI / 2; head.add(beakLow); for (const sx of [-.045, .045]) head.add(mesh(new THREE.SphereGeometry(.02, 6, 6), M(0x101010), sx, .02, -.07)); head.add(mesh(new THREE.BoxGeometry(.2, .03, .06), E(0x302820, .2), 0, .05, -.05)); }
    g.scale.setScalar(sc); g.visible = false; scene.add(g); return { g, head, beakLow, kind, sc };
  };
  const animals = {}; const getAnimal = (k) => animals[k] || (animals[k] = mkAnimal(k));
  const animTick = (a, t, amp) => { if (!a) return; a.beakLow.rotation.x = (a.kind === 'kiwi' ? Math.PI / 2 + .12 : Math.PI / 2) + amp * .55; a.head.rotation.y = Math.sin(t * 1.4) * .25; a.head.rotation.z = Math.sin(t * 2.3) * .08 + amp * .05; a.g.position.y += Math.sin(t * 9) * amp * .004; };
  let selfAv = null;
  const dlg = { P: [0, 0], fwd: [0, -1], ang: 0, gap: 0, audio: 0, lines: [], scenes: 0 };
  const dlgShot = (who, i, u, o) => {
    const ng = info.places.ngauruhoe;
    if (who === 'base') { const k = i % 3, p = ease(0, 6, u); const P = [[0, 1.5, -.5 - p * .5], [-1.7 + p * .3, 1.3, -1.0], [1.6 - p * .4, 1.7, 1.0]][k], L = [[0, 1.5, -2.2], [-.3, 1.1, -1.9], [0, 1.2, -2.0]][k]; return { pos: [STU[0] + P[0], STU[1] + P[1], STU[2] + P[2]], look: [STU[0] + L[0], STU[1] + L[1], STU[2] + L[2]] }; }
    if (who === 'mount') { const e = ease(0, 10, u); return { pos: [o.x, gnd(o.x, o.z, 1.7 + e * 1.5), o.z], look: [ng.x, gnd(ng.x, ng.z, 40 + e * 70), ng.z] }; }
    if (who === 'you') { const a = selfAv; return { pos: [dlg.P[0] + dlg.fwd[1] * -1.3 - dlg.fwd[0] * 2.4, gnd(dlg.P[0], dlg.P[1], 1.7), dlg.P[1] + dlg.fwd[0] * 1.3 - dlg.fwd[1] * 2.4], look: [dlg.P[0], gnd(dlg.P[0], dlg.P[1], 1.45), dlg.P[1]] }; }
    const A = animals[who === 'tui' ? 'tui' : who === 'kiwi' ? 'kiwi' : 'falcon'], ap = A.g.position, r = (who === 'falcon' ? 3.6 : who === 'tui' ? 2.0 : 2.4), ang = dlg.ang + u * .09 + i * .6, hh = who === 'falcon' ? 1.7 : who === 'tui' ? .9 : .7;
    return { pos: [ap.x + Math.cos(ang) * r, ap.y + hh, ap.z + Math.sin(ang) * r], look: [ap.x, ap.y + (who === 'falcon' ? 1.45 : who === 'tui' ? .75 : .5), ap.z] };
  };
  const startDialog = (items) => {
    const o = { x: player.x, z: player.z }; camera.getWorldDirection(_nv); const fl = Math.hypot(_nv.x, _nv.z) || 1; dlg.fwd = [_nv.x / fl, _nv.z / fl]; dlg.P = [o.x + dlg.fwd[0] * 4.6, o.z + dlg.fwd[1] * 4.6]; dlg.ang = Math.atan2(-dlg.fwd[1], -dlg.fwd[0]);
    const mine = (net.roster.find(p => p.id === net.id) || {}); const myName = (mine.name || 'Ranger'); VOICE.you = [myName.toUpperCase(), 1.0, .98];
    const lines = []; let t0 = 0; const ld = (txt, who) => Math.max(3.4, txt.length / (13 * (VOICE[who] || VOICE.mount)[2]) + 1.0);
    if (items[0].who === 'base' && performance.now() - (S.lastYou || 0) > 90000) { S.lastYou = performance.now(); const yl = [`Ranger Base, this is ${myName}. Go ahead, Tama.`, `Tama, ${myName} here. We read you. Over.`, `Base, we copy. Say again, Tama.`][(dlg.scenes++) % 3]; lines.push([0, 'you', yl, 'Wir hören dich, Tama.']); t0 = ld(yl, 'you'); }
    for (const it of items) { lines.push([t0, it.who, it.en, it.de, it.key]); t0 += ld(it.en, it.who) + .35; }
    dlg.lines = lines;
    const kinds = new Set(items.map(i => i.who)); dlg.items = items;
    SCENES.dlg = {
      dyn: true, dur: t0 + .3, lines,
      start() { if (kinds.has('base') || lines.some(l => l[1] === 'base')) studio.g.visible = true; for (const k of ['kiwi', 'tui', 'falcon']) if (lines.some(l => l[1] === k)) { const a = getAnimal(k); a.g.visible = true; const x = dlg.P[0] + (k === 'tui' ? 0 : 0), z = dlg.P[1]; a.g.position.set(x, heightAt(x, z) + (k === 'tui' ? 1.1 : k === 'falcon' ? .8 : 0), z); a.g.rotation.y = Math.atan2(player.x - x, player.z - z) + Math.PI; }
        if (lines.some(l => l[1] === 'you')) { if (!selfAv) selfAv = net.makeAvatar({ name: myName, color: mine.color || '#e4572e' }); selfAv.g.visible = true; selfAv.g.position.set(dlg.P[0], heightAt(dlg.P[0], dlg.P[1]), dlg.P[1]); selfAv.g.rotation.y = Math.atan2(-(player.x - dlg.P[0]), -(player.z - dlg.P[1])); } },
      end() { studio.g.visible = false; for (const a of Object.values(animals)) a.g.visible = false; if (selfAv) selfAv.g.visible = false; dlg.gap = performance.now() + 22000; },
      cam(t) { const c = S.cine, i = Math.max(0, c.li), L = lines[i]; return dlgShot(L[1], i, t - c.lineStart, o); },
      tick(t, dt) { const c = S.cine, i = Math.max(0, c.li), L = lines[i], speaking = !c.speechDone, amp = speaking ? Math.max(0, Math.sin(t * 13) * .5 + Math.sin(t * 5.3) * .5) : 0;
        studioTick(t, L[1] === 'base' ? amp : 0); for (const [k, a] of Object.entries(animals)) { a.g.visible = L[1] === k; if (a.g.visible) animTick(a, t, amp); }
        if (selfAv && selfAv.g.visible) { selfAv.arms[1].rotation.x = -1.7 + Math.sin(t * 3) * .05; selfAv.arms[0].rotation.x = -.2; selfAv.g.children[1] && (selfAv.g.children[1].rotation.z = Math.sin(t * 11) * .04 * amp); }
        if (L[1] === 'mount') S.shake = Math.max(S.shake || 0, .15); }
    };
    return filmStart('dlg', o);
  };
  const URG = new Set(['called', 'landed', 'wave', 'onboard', 'died', 'otherdead', 'rude', 'rudemic', 'slide', 'allparts', 'b1']);
  const dlgSafe = () => player.mode === 'walk' && !S.dead && !S.inHeli && !S.cine && !player.underwater && !TM.on && !KAR.on && !inZone(player.x, player.z) && GS().phase === 'play';
  const dlgTick = () => {
    if (S.cine || !Q.length) return; const now = performance.now();
    while (Q.length && now - Q[0].t > 100000 && !URG.has(Q[0].key)) Q.shift(); if (!Q.length) return;
    if (now < dlg.gap && !URG.has(Q[0].key)) return;
    if (car.meSeat >= 0 || drone.on) { if (now < dlg.audio) return; const m = Q.shift(); speakAs(m.who, m.en, null, m.key); dlg.audio = now + 6000 + m.en.length * 85; return; }
    if (!dlgSafe()) return;
    startDialog(Q.splice(0, 3));
  };
  // ---------- Erzählung: Regie über die 15 Minuten ----------
  const Q = []; let qBusy = 0;
  const enqueue = (key, who, en, de) => { };   // Story-Dialoge entfernt
  const enqueueOld = (key, who, en, de) => { if (S.msgSeen.has('s:' + key)) return; S.msgSeen.add('s:' + key); Q.push({ who, en, de, key, t: performance.now() }); };
  const crackle = () => { blip(1900, .07, 'square', .04); setTimeout(() => blip(1200, .06, 'square', .03), 90); boom(.12, 3500); };
  const playQ = () => dlgTick();
  const inHut = () => { const dx = player.x - HUT.x, dz = player.z - HUT.z, c = Math.cos(HUT.yaw), s = Math.sin(HUT.yaw), lx = dx * c - dz * s, lz = dx * s + dz * c; return Math.abs(lx) < 4.8 && Math.abs(lz) < 3.8; };
  const partsFound = () => ['antenna', 'mic', 'accu'].filter(id => has(id) || GS().used.includes(id)).length;
  // ---------- Schrittfuehrung: immer genau ein klarer Auftrag ----------
  const STEP_TOTAL = 12;
  const seatInfo = () => { const g = GS(), n = Math.max(1, (net.roster ? net.roster.length : 1) - (g.dead || []).length); return [Math.min(n, car.occupied()), n]; };
  const stTitle = (k) => (QST[k] || {}).title || { em: 'the Emerald Lakes', bl: 'the Blue Lake', wf: 'Taranaki Falls' }[k];
  // Ein klarer Auftrag zur Zeit: Schritt-Nummer, Satz, Ziel (Auto, Schild, Angelplatz, Flugzeug) und Restweg
  const stepInfo = () => {
    const g = GS(), st = g.st || 'main', [seated, need] = seatInfo(), cx = car.st.x, cz = car.st.z, carD = Math.hypot(cx - player.x, cz - player.z), inCar = car.meSeat >= 0, r10 = (m) => Math.round(m / 10) * 10;
    const carT = { car: 1, short: 'The car', x: cx, z: cz, dist: carD };
    if (st === 'car') return !inCar && carD > 9 ? { n: 1, key: 'find', text: 'Follow the kiwi to the car', ...carT } : { n: 2, key: 'seat', text: inCar ? `Wait for your team: everybody must sit in the car (${seated} of ${need})` : `Tap "Get in the car" – everybody must sit inside (${seated} of ${need})`, ...carT };
    if (st === 'repair') {
      const j = g.job, mine = myJobs(); let text = 'Fix the car together';
      if (j) { if (!mine.length) { const left = j.ids.filter(i => !j.done.includes(i)), who = [...new Set(left.map(i => j.as[i]).filter(a => a >= 0).map(nameOf))]; text = `Your jobs are done. Waiting for ${who.join(', ') || 'the team'} …`; } else if (!jobUnlocked(mine[0])) text = 'Wait until your team has finished, then you start the engine'; else text = `Your job: ${JOB_INFO[mine[0]].name} – ${JOB_INFO[mine[0]].hint}`; }
      return { n: 3, key: 'repair' + (mine[0] || ''), text, ...carT };
    }
    if (st === 'plane' || st === 'magic' || st === 'board' || g.heli) {
      const P = g.heli || g.plane || { x: 0, z: 0 }, pl = { short: 'The plane', x: P.x, z: P.z, dist: Math.hypot(P.x - player.x, P.z - player.z) };
      if (st === 'magic') return { n: 11, key: 'magic', text: 'The kiwi finishes the plane with magic …', ...pl };
      if (st === 'board' || g.heli) { const nb = (g.boarded || []).length; return { n: 12, key: 'board', text: `Everybody board the plane: walk to it and tap "Board the plane" (${nb} of ${need} aboard)`, ...pl }; }
      const mine = myJobs(); return { n: 11, key: 'plane' + (mine[0] || ''), text: mine.length ? `Build the plane together. Your job: ${JOB_INFO[mine[0]].name} – ${JOB_INFO[mine[0]].hint}` : 'Build the plane together. Waiting for your team …', ...pl };
    }
    const k = nextStation(); if (!k) return null;
    const nm = stTitle(k), sp = signPos(k), dS = Math.hypot(player.x - sp[0], player.z - sp[1]), base = { em: 4, bl: 6, wf: 9 }[k];
    if (k === 'bl' && g.fishOn) { const ls = lakeSpot(), o = g.fish && g.fish.by !== net.id && Date.now() - g.fish.t < 90000; return { n: 8, key: 'fish', text: o ? `${nameOf(g.fish.by)} is fishing. Wait for your turn or cheer them on!` : 'The plane part fell into the lake! Walk to the shore and tap "Fish for the plane part"', short: 'Plane part', x: ls[0], z: ls[1], dist: Math.hypot(ls[0] - player.x, ls[1] - player.z) }; }
    if (dS < 120) { const tr = ((g.quiz || {}).tries || {})[k]; return { n: base + 1, key: 'quiz' + k, text: g.q ? 'Answer the questions together: the majority decides' : inCar && dS > 12 ? 'You arrived! Get out of the car and walk to the sign' : tr ? 'Not enough right answers. Read the sign again and try once more!' : 'Read the sign and tap "I have read it". When the whole team has, the 3 questions start (2 right = a plane part)', short: 'Sign: ' + nm, x: sp[0], z: sp[1], dist: dS }; }
    if (!inCar && carD > 8) return { n: base, key: 'tocar' + k, text: `Go back to the car and get in (${seated} of ${need} seated)`, ...carT };
    if (seated < need) return { n: base, key: 'wait' + k, text: `Everybody gets in the car – ${seated} of ${need} seated`, ...carT };
    const gd = roadGuide(k, cx, cz), rem = gd ? gd.rem + Math.hypot(gd.end[0] - sp[0], gd.end[1] - sp[1]) + gd.off : dS;
    return { n: base, key: 'drive' + k, text: `Drive to ${nm}: ${r10(rem)} m. Follow the road and the kiwi`, short: nm, x: gd ? gd.x : sp[0], z: gd ? gd.z : sp[1], dist: rem };
  };
  const stepIdle = (dt) => {   // nach 25 s ohne Fortschritt erinnert der Kiwi
    const st = stepInfo(), g = GS(); if (!st || g.phase !== 'play' || S.cine || S.sign || S.info || S.kiwiIntro || S.dead || mg.active) { S.stepT = 0; return; }
    if (S.stepKey !== st.key) { S.stepKey = st.key; S.stepT = 0; return; }
    S.stepT = (S.stepT || 0) + dt; if (S.stepT > 25) { S.stepT = 0; toast('🥝 ' + st.text, '', 7000); }
  };
  const renderClock = () => {
    const g = GS(), st = stepInfo(), now = performance.now(), P = g.parts || {};
    pSlots.querySelectorAll('.psl').forEach(e => { const k = e.dataset.k, on = !!P[PART_KINDS[k].st] && !S.pending[k], pop = S.popAt && S.popAt.kind === k && now - S.popAt.t < 800; e.classList.toggle('on', on); e.classList.toggle('pop', !!pop); });
    pCap.textContent = `PLANE PARTS ${partCount()} OF 3`; pStep.textContent = g.phase === 'play' && st ? `Step ${st.n} of ${STEP_TOTAL}: ${st.text}` : '';
    if (g.phase === 'play' && st && st.n !== S.stepN && S.msgSeen.has('kiwiintro') && !S.cine && !S.sign) { S.stepN = st.n; stepBanner(st.n, st.text); }
  };
  const QORDER = ['em', 'bl', 'wf'], nextStation = () => { const p = GS().parts || {}; return QORDER.find(k => !p[k]) || null; };
  const passed = (k) => !!(((GS().quiz || {}).done || {})[k]);
  const emSign = () => { const P = (info.pools || [])[0], r = info.roads[0], e = r[r.length - 3]; if (!P) return [e[0], e[1]]; let dx = e[0] - P.x, dz = e[1] - P.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; const c = Math.cos(P.rot), sn = Math.sin(P.rot);
    for (let t = l; t > 4; t -= 1) { const x = P.x + dx * t, z = P.z + dz * t, u = ((x - P.x) * c + (z - P.z) * sn) / P.a, v = (-(x - P.x) * sn + (z - P.z) * c) / P.b; if (Math.hypot(u, v) <= 1.3) return [x, z]; } return [e[0], e[1]]; };
  const shoreSign = (cx, cz, r, ex, ez, gap) => { let dx = ex - cx, dz = ez - cz; const l = Math.hypot(dx, dz) || 1; return [cx + dx / l * (r + gap), cz + dz / l * (r + gap)]; };
  const signPos = (k) => { if (k === 'em') return emSign(); if (k === 'bl') { const lk = info.blueLake, r = info.roads[1], e = r[r.length - 1]; let t = lk.r * .5, q; const dx = e[0] - lk.x, dz = e[1] - lk.z, l = Math.hypot(dx, dz) || 1; do { t += 2; q = [lk.x + dx / l * t, lk.z + dz / l * t]; } while (waterAt(q[0], q[1]) != null && t < lk.r * 2); return [lk.x + dx / l * (t + 5), lk.z + dz / l * (t + 5)]; } const F = info.falls, rr = info.roads[2], e = rr[rr.length - 1], nx = F.nx || -1, nz = F.nz || 0, px = -nz, pz = nx, sd = ((e[0] - F.x) * px + (e[1] - F.z) * pz) >= 0 ? 1 : -1; return [F.x - nx * 12 + px * sd * 13, F.z - nz * 12 + pz * sd * 13]; };   // auf der ebenen Kante vor dem Wasserfall, mit Blick auf die Fallkante
  const hopPoint = (k) => { const r = info.roads[{ em: 0, bl: 1, wf: 2 }[k]]; let L = 0; for (let i = r.length - 1; i > 0; i--) { L += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); if (L >= 230) return [r[i - 1][0], r[i - 1][1]]; } return [r[0][0], r[0][1]]; };
  const infoPosts = {};
  for (const k of ['bl', 'em', 'wf']) { try { const [x, z] = signPos(k), gy = heightAt(x, z), g = new THREE.Group(); const wd = M(0x7a5a38, { emissive: 0x1a1208 }), bd = M(0xd8b878, { emissive: 0x4a3a1a });
    g.add(mesh(new THREE.BoxGeometry(.22, 2.3, .22), wd, 0, 1.15, 0)); g.add(mesh(new THREE.BoxGeometry(1.9, 1.15, .14), bd, 0, 2.1, 0)); g.add(mesh(new THREE.BoxGeometry(1.7, .08, .16), wd, 0, 1.55, 0));
    const halo = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: haloTex, color: 0xffd070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .55, fog: false })); halo.scale.set(5, 5, 1); halo.position.y = 2.1; g.add(halo);
    const re = (info.roads[{ em: 0, bl: 1, wf: 2 }[k]] || [[x, z + 1]]).slice(-1)[0]; g.position.set(x, gy, z); g.rotation.y = Math.atan2(re[0] - x, re[1] - z); scene.add(g); infoPosts[k] = g; } catch (e) { } }
  { const st = document.createElement('style'); st.textContent = '#infov{position:fixed;inset:0;z-index:14;display:none;align-items:center;justify-content:center;background:#000a;padding:12px}#infob{width:min(94vw,720px);max-height:92vh;overflow:auto;border-radius:18px;padding:18px 22px 16px;background:linear-gradient(#8a5a32,#6d4524);border:6px solid #3d2410;box-shadow:0 10px 40px #000c;color:#fff4e0;font-family:system-ui}#infob h1{margin:0 0 10px;text-align:center;font-size:clamp(20px,4.6vw,30px);letter-spacing:.06em;color:#ffe2a8}#infob p.en{margin:0 0 12px;font-size:clamp(15px,2.8vw,20px);line-height:1.5;font-weight:600}#infob p.de{margin:0;font-size:clamp(12px,2.1vw,15px);line-height:1.45;opacity:.75}#infob .row{display:flex;gap:10px;justify-content:center;margin-top:14px;flex-wrap:wrap}#infob .bt{padding:12px 24px;border-radius:999px;background:#f0a860;color:#2a1408;font-size:16px;font-weight:650;cursor:pointer}#infob .bt.g{background:#3d2410;color:#fff4e0;border:2px solid #ffe2a866}#infob .bt.off{opacity:.45;pointer-events:none}'; document.head.appendChild(st); }
  const infoV = el('div', 'infov');
  const closeInfo = () => { clearInterval(S.infoIv); if (!S.info) return; try { if (S.voEl && /\/sign_/.test(S.voEl.src)) S.voEl.pause(); } catch (_) { } S.info = null; infoV.style.display = 'none'; if (!S.cine && !S.sign) player.freeze = false; };
  const openInfo = (k) => {
    const T = QST[k]; if (!T || S.info || S.sign) return; S.info = k; player.freeze = true; const g = GS(), busy = !!g.q, ok = passed(k) || nextStation() !== k;
    infoV.innerHTML = `<div id="infob"><h1>${T.title}</h1><p class="en">${T.en}</p><div id="infotm" style="margin:6px 0 10px"></div><div class="row">${ok ? (passed(k) ? '<div class="bt off">✔ Questions answered</div>' : '<div class="bt off">Follow the kiwi first</div>') : `<div class="bt" id="infoq">✔ I have read it</div>`}<div class="bt g" id="infox">Close</div></div><div style="text-align:right;margin-top:8px;font:600 11px/1 system-ui;letter-spacing:.3em;opacity:.55">K · L · O</div></div>`;
    infoV.style.display = 'flex';
    S.infoHeard = ok; if (!ok) { const h = () => { S.infoHeard = true; }, hk = k; try { speakAs('kiwi', T.en, () => setTimeout(() => { if (S.info === hk) S.infoHeard = true; }, 400), 'sign_' + k); } catch (_) { h(); } setTimeout(() => { if (S.info === hk) S.infoHeard = true; }, 90000); }
    infoV.querySelector('#infox').onclick = closeInfo;
    const updTm = () => {
      const e = infoV.querySelector('#infotm'); if (!e || k !== S.info) return; if (GS().q) { closeInfo(); return; }
      const sp = signPos(k), tl = teamList(sp[0], sp[1]).filter(t => !t.dead), act = !passed(k) && nextStation() === k, rd = ((GS().read || {})[k]) || [], mine = rd.includes(net.id), n = tl.filter(t => rd.includes(t.id)).length;
      e.innerHTML = act ? '<span style="font-size:12px;opacity:.75">Everybody must read the sign and confirm: </span>' + tl.map(t => chip(t, rd.includes(t.id) ? ' ✓ read' : (t.d > 9000 ? ' · not here yet' : t.d > 40 ? ` · ${Math.round(t.d)} m away` : ' · reading …'))).join('') : '';
      const b = infoV.querySelector('#infoq'); if (b) { if (!S.infoHeard) { b.classList.add('off'); b.textContent = 'Listen to the kiwi … then confirm'; } else if (mine) { b.classList.add('off'); b.textContent = n >= tl.length ? 'Starting the questions …' : `Waiting for the team … (${n} of ${tl.length} read it)`; } else { b.classList.remove('off'); b.textContent = '✔ I have read it'; } }
    };
    updTm(); clearInterval(S.infoIv); S.infoIv = setInterval(updTm, 800);
    const qb = infoV.querySelector('#infoq'); if (qb) qb.onclick = () => { if (!S.infoHeard || GS().q || (((GS().read || {})[k]) || []).includes(net.id)) return; send({ a: 'read', st: k }); qb.classList.add('off'); qb.textContent = 'Waiting for the team …'; };
  };
  const signNear = () => { for (const k of ['bl', 'em', 'wf']) { const p = signPos(k); if (near(p[0], p[1], 4.8)) return k; } return null; };
  // ---------- Der Kiwi: stellt sich vor und fuehrt das Team von Station zu Station ----------
  const kiwiG = new THREE.Group();
  { const br = M(0x6a4a2a, { emissive: 0x1a1008 }), bk = M(0xe8d8a0, { emissive: 0x3a3320 }), lg = M(0x8a6a44, { emissive: 0x201408 });
    const body = mesh(new THREE.SphereGeometry(.5, 14, 10), br, 0, .62, 0); body.scale.set(1, .95, 1.25); kiwiG.add(body);
    const head = mesh(new THREE.SphereGeometry(.2, 12, 8), br, 0, .85, -.58); kiwiG.add(head);
    const beak = mesh(new THREE.ConeGeometry(.05, .75, 8), bk, 0, .78, -1.05); beak.rotation.x = -Math.PI / 2 - .25; kiwiG.add(beak);
    for (const x of [-.15, .15]) kiwiG.add(mesh(new THREE.CylinderGeometry(.04, .04, .35, 6), lg, x, .18, .05));
    const old = [...kiwiG.children]; kiwiG.scale.setScalar(2.2); kiwiG.visible = false; scene.add(kiwiG);
    try { new GLTFLoader().load('/models/kiwi.glb', (gl) => { const m = gl.scene; m.traverse(o => { if (o.isMesh) { o.material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: .9, metalness: 0 }); o.frustumCulled = false; } }); m.position.y = .34; for (const o of old) kiwiG.remove(o); kiwiG.add(m); }, undefined, () => { }); } catch (_) { } }
  const kiwiS = { x: 0, z: 0, y: 0, init: false };
  // Fluegel (Flügelschlag) und Glitzerschweif: der Kiwi fliegt mit Zauberkraft
  const wings = [];
  { const wm = M(0x7a5634, { emissive: 0x241608, roughness: .9, side: THREE.DoubleSide });
    for (const sd of [-1, 1]) { const pv = new THREE.Group(); pv.position.set(sd * .2, .55, .02); const w = mesh(new THREE.SphereGeometry(.5, 12, 6), wm, sd * .5, 0, 0); w.scale.set(1, .07, .55); pv.add(w); const tip = mesh(new THREE.SphereGeometry(.3, 10, 5), M(0xe8d8a0, { emissive: 0x3a3320, side: THREE.DoubleSide }), sd * .95, -.02, .08); tip.scale.set(1, .06, .5); pv.add(tip); pv.userData.sd = sd; kiwiG.add(pv); wings.push(pv); } }
  const trail = []; for (let i = 0; i < 26; i++) { const sp = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: haloTex, color: 0xffe9a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, fog: false })); sp.visible = false; scene.add(sp); trail.push({ sp, life: 0, vy: 0 }); }
  let trailT = 0, trailI = 0;
  const kiwiFx = (dt, tn, flying) => {
    for (const w of wings) { const f = flying ? Math.sin(tn * 13) * .75 : Math.sin(tn * 2) * .08; w.rotation.z = -w.userData.sd * f - w.userData.sd * (flying ? .15 : 0); }
    trailT -= dt; if (flying && kiwiG.visible && trailT <= 0) { trailT = .045; const o = trail[trailI = (trailI + 1) % trail.length]; const a = kiwiG.rotation.y; o.sp.position.set(kiwiG.position.x + Math.sin(a) * 1.2 + (Math.random() - .5) * .8, kiwiG.position.y + .5 + (Math.random() - .5) * .6, kiwiG.position.z + Math.cos(a) * 1.2 + (Math.random() - .5) * .8); o.life = 1; o.vy = -.3 - Math.random() * .6; o.sp.visible = true; }
    for (const o of trail) { if (o.life <= 0) { o.sp.visible = false; continue; } o.life -= dt * 1.1; o.sp.position.y += o.vy * dt; o.sp.material.opacity = Math.max(0, o.life) * .6; o.sp.scale.setScalar(.15 + o.life * .3); }
  };
  const hopV = el('div', 'hopv'); hopV.style.cssText = 'position:fixed;inset:0;z-index:17;background:#000;color:#fff;display:flex;align-items:center;justify-content:center;font:700 20px system-ui;text-align:center;padding:20px;opacity:0;pointer-events:none;transition:opacity .6s';
  const hopState = { for: null, t: 0 };
  const hopCheck = (k) => {
    if (!S.devHop) { hopState.t = 0; return; }
    const g = GS(); if (!k || g.phase !== 'play' || g.heli || g.q || S.sign || S.kiwiIntro || S.info || S.cine || !S.msgSeen.has('kiwiintro')) { hopState.t = 0; return; }
    if (hopState.for === k) return; const p = signPos(k);
    if (Math.hypot(player.x - p[0], player.z - p[1]) <= 480) { hopState.for = k; return; }
    if (!hopState.t) { hopState.t = performance.now(); return; }
    if (performance.now() - hopState.t < 2500) return;
    hopState.for = k; hopState.t = 0; const h = hopPoint(k);
    hopV.innerHTML = '🥝 Hold on tight – the kiwi shows you a shortcut …<br><small style="font-weight:400">Festhalten – der Kiwi zeigt euch eine Abkürzung …</small>'; hopV.style.opacity = 1; player.freeze = true;
    setTimeout(() => { player.x = h[0]; player.z = h[1]; if (player.mode !== 'walk') player.mode = 'walk'; kiwiS.init = false; }, 700);
    setTimeout(() => { hopV.style.opacity = 0; if (!S.cine && !S.sign && !S.info && !S.kiwiIntro) player.freeze = false; }, 1700);
  };
  const kiwiTick = (dt) => {
    if (S.cine && S.cine.name === 'magic') return;
    const g0 = GS(), stp = g0.phase === 'play' && !S.inHeli ? stepInfo() : null;
    if (!stp || stp.x === undefined) { kiwiG.visible = false; kiwiFx(dt, 0, false); return; }
    const p = [stp.x, stp.z]; let tx = p[0] - 2.6, tz = p[1] + 1.4;
    const pd = Math.hypot(tx - player.x, tz - player.z);
    if (!S.msgSeen.has('kiwiintro')) { tx = player.x + 5; tz = player.z + 4; kiwiS.init = kiwiS.init || false; }   // am Anfang wartet der Kiwi schon beim Aussteigen
    else if (pd > 14) { tx = player.x + (tx - player.x) / pd * 12; tz = player.z + (tz - player.z) / pd * 12; }   // der Kiwi laeuft immer ein Stueck vor dem Spieler her
    if (!kiwiS.init) { kiwiS.x = player.x + 3; kiwiS.z = player.z + 3; kiwiS.init = true; }
    const dx = tx - kiwiS.x, dz = tz - kiwiS.z, d = Math.hypot(dx, dz), st = Math.min(d, (d > 40 ? 40 : 16) * dt);
    if (d > .3) { kiwiS.x += dx / d * st; kiwiS.z += dz / d * st; kiwiG.rotation.y = Math.atan2(-dx, -dz); }
    else kiwiG.rotation.y = Math.atan2(-(player.x - kiwiS.x), -(player.z - kiwiS.z));
    const tn = performance.now() / 1000, fly = 2.7 + Math.sin(tn * 2.3) * .4;   // der Kiwi fliegt vor dem Team her
    const ux = d > .01 ? dx / d : 0, uz = d > .01 ? dz / d : 0, gAt = (x, z) => Math.max(heightAt(x, z), waterAt(x, z) || -1e9);
    // Flughoehe: Gelaende hier, vor ihm und beim Spieler, dazu weicher Anstieg (kein Ruckeln an Haengen, ueber Seen auf Wasserhoehe)
    const gnd0 = Math.max(gAt(kiwiS.x, kiwiS.z), gAt(kiwiS.x + ux * 6, kiwiS.z + uz * 6), gAt(kiwiS.x + ux * 14, kiwiS.z + uz * 14) - 2, gAt(player.x, player.z) - 1);
    const ty = gnd0 + fly; if (!kiwiS.y || !kiwiS.init) kiwiS.y = ty; kiwiS.y += (ty - kiwiS.y) * Math.min(1, (ty > kiwiS.y ? 5 : 2.5) * dt);
    kiwiG.position.set(kiwiS.x, kiwiS.y, kiwiS.z); kiwiG.rotation.x = d > .5 ? -.3 - Math.max(-.3, Math.min(.3, (ty - kiwiS.y) * .12)) : -.1; kiwiG.rotation.z = Math.sin(tn * 2.3) * .12; kiwiG.visible = true;
    kiwiFx(dt, tn, true);
  };
  { const st = document.createElement('style'); st.textContent = '#kiwiv{position:fixed;inset:0;z-index:14;display:none;align-items:center;justify-content:center;background:#000a;padding:12px}#kiwib{width:min(92vw,560px);border-radius:18px;padding:20px 24px;background:linear-gradient(#8a5a32,#6d4524);border:6px solid #3d2410;color:#fff4e0;font-family:system-ui;text-align:center;box-shadow:0 10px 40px #000c}#kiwib .em{font-size:64px;line-height:1}#kiwib p{margin:10px 0 0;font-size:clamp(16px,3vw,20px);line-height:1.45;font-weight:600}#kiwib small{display:block;font-weight:400;opacity:.75;font-size:.78em;margin-top:4px}#kiwib .bt{display:inline-block;margin-top:16px;padding:12px 28px;border-radius:999px;background:#f0a860;color:#2a1408;font-size:17px;font-weight:650;cursor:pointer}'; document.head.appendChild(st); }
  const kiwiV = el('div', 'kiwiv'); const KIWI_EN = "Kia ora! I am the kiwi, a flightless bird from here in New Zealand, but today I fly with a little magic. Our plane is wrecked, but I can fix it with kiwi magic if you collect three plane parts. First we need a car. Follow me! Everybody must get in together.", KIWI_DE = "Kia ora! Ich bin der Kiwi, ein flugunfähiger Vogel von hier aus Neuseeland. Folgt mir! Ich führe euch zu drei berühmten Orten. Lest die Schilder und beantwortet meine Fragen, dann repariere ich euer Flugzeug.";
  const showKiwiIntro = () => {
    if (S.msgSeen.has('kiwiintro')) return; S.msgSeen.add('kiwiintro'); S.kiwiIntro = true; player.freeze = true;
    kiwiV.innerHTML = `<div id="kiwib"><div class="em">🥝</div><p>${KIWI_EN}</p><div class="bt" id="kiwigo">Follow the kiwi!</div></div>`; kiwiV.style.display = 'flex';
    const go = kiwiV.querySelector('#kiwigo'); let heard = false; go.style.opacity = .5; go.textContent = 'Listen …';
    const ready = S.kiwiReady = () => { if (heard) return; heard = true; go.style.opacity = 1; go.textContent = 'Follow the kiwi!'; };
    try { speakAs('kiwi', KIWI_EN, () => setTimeout(ready, 400), 'kiwiintro'); } catch (_) { ready(); } setTimeout(ready, 45000);
    go.onclick = () => { if (!heard) return; kiwiV.style.display = 'none'; S.kiwiIntro = false; if (!S.cine && !S.sign && !S.info) player.freeze = false; toast('Follow the kiwi to the car. The car only drives when everybody sits inside.', 'Am Haus steht ein Auto. Geh hin und tippe auf Einsteigen. Es fährt nur, wenn alle drinsitzen.', 9000); };
  };
  // ---------- Kiwi-Quiz an den Stationen: das Team stimmt gemeinsam ab, 6 richtige Antworten brauchen alle zum Entkommen ----------
  const QB = {}; let QST = {}; try { fetch('/quiz.json').then(r => r.json()).then(j => { for (const q of j.questions) QB[q.id] = q; QST = j.stations; }).catch(() => { }); } catch (_) { }
  { const st = document.createElement('style'); st.textContent = '#quizv{position:fixed;left:50%;transform:translateX(-50%);bottom:max(14px,env(safe-area-inset-bottom));z-index:9;width:min(94vw,620px);display:none;padding:12px 16px 12px;border-radius:16px;background:#0a0d14ee;border:1px solid #7ad87a88;color:#fff;font-family:system-ui;box-shadow:0 8px 30px #000a}#quizv .fa{font-size:13px;opacity:.8;margin-bottom:4px}#quizv .qq{font-size:clamp(16px,3.2vw,21px);font-weight:650;margin-bottom:2px}#quizv .qd{font-size:12px;opacity:.65;margin-bottom:8px}#quizv .ob{display:block;width:100%;text-align:left;margin:5px 0 0;padding:10px 12px;border-radius:10px;background:#1c2330;border:1px solid #ffffff33;color:#fff;font-size:15px;cursor:pointer}#quizv .ob small{opacity:.6;margin-left:6px}#quizv .ob.me{border-color:#f0a860;background:#3a2412}#quizv .ob.good{border-color:#4ade80;background:#14391f}#quizv .ob.bad{border-color:#ff6a50;background:#3a1612}#quizv .st{font-size:12px;opacity:.7;margin-top:8px;display:flex;justify-content:space-between}'; document.head.appendChild(st); }
  const quizV = el('div', 'quizv'); let quizKey = '';
  const teamList = (sx, sz) => (net.roster || []).map(r => { const o = r.id === net.id ? { x: player.x, z: player.z, seen: true } : net.others.get(r.id); const d = o && o.seen ? Math.hypot(o.x - sx, o.z - sz) : 9999; return { id: r.id, name: r.name, color: r.color, d, dead: GS().dead.includes(r.id), me: r.id === net.id }; });
  const chip = (t, extra = '') => `<span style="display:inline-block;margin:2px 4px 2px 0;padding:2px 8px;border-radius:12px;background:#0006;font-size:12px"><i style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${t.color || '#fff'};margin-right:5px"></i>${t.name}${extra}</span>`;
  const quizTickUI = () => {
    const g = GS(), q = g.q, me = net.id;
    if (g.lastQuiz && g.lastQuiz.at !== S.lq) { if (S.lq != null) { const lq = g.lastQuiz, t = (QST[lq.st] || {}).title || 'Station'; toast(lq.pass ? `${t}: ${lq.okc} of 3 correct – passed! ✔` : `${t}: only ${lq.okc} of 3 correct. You need 2. Read the sign again and try once more!`, '', 7000); } S.lq = g.lastQuiz.at; }
    if (!q || !S.started || S.cine || S.sign || S.dead || !(q.voters || []).includes(me) || !QB[q.ids[q.i]]) { quizV.style.display = 'none'; quizKey = ''; return; }
    const Q = QB[q.ids[q.i]], my = q.votes ? q.votes[me] : undefined, nv = Object.keys(q.votes || {}).length, key = [q.st, q.i, q.phase, my, nv].join('|');
    if (key === quizKey) { const tl = quizV.querySelector('.tl'); if (tl && q.phase === 'ask') tl.textContent = Math.max(0, 30 - Math.floor((gnow() - q.t) / 1000)) + ' s'; return; }
    if (!quizKey.startsWith([q.st, q.i].join('|') + '|')) { try { speakAs('kiwi', Q.en, null, 'qz' + Q.id); } catch (_) { } }
    quizKey = key; quizV.style.display = 'block';
    const sp = signPos(q.st), tl = teamList(sp[0], sp[1]), L = 'ABCD';
    const who = tl.filter(t => !t.dead).map(t => { const vt = (q.voters || []).includes(t.id); if (!vt) return chip(t, ' · too far away, not voting'); const c = q.votes ? q.votes[t.id] : undefined; return chip(t, c == null ? ' …' : q.phase === 'rev' ? ' · ' + L[c] : ' ✓'); }).join('');
    const opts = Q.o.map((o, i) => `<button class="ob${q.phase === 'rev' ? (i === q.a ? ' good' : my === i ? ' bad' : '') : my === i ? ' me' : ''}" data-c="${i}">${o.en}</button>`).join('');
    const stat = q.phase === 'rev' ? `<b style="color:${q.ok ? '#7ff0a8' : '#ff8a70'}">${q.ok ? 'Correct!' : 'Not correct'}</b>` : (my == null ? 'Tap your answer' : 'Waiting for the team …');
    quizV.innerHTML = `<div class="fa">🥝 ${(QST[q.st] || {}).title || ''} · Question ${q.i + 1} of ${q.ids.length}</div><div class="qq">${Q.en}</div>${opts}<div class="st"><span>${stat}</span><span>${nv}/${(q.voters || []).length} voted · ${q.okc || 0} right so far (2 of 3 needed) · <span class="tl"></span></span></div><div style="margin-top:6px">${who}</div>`;
  };
  quizV.addEventListener('click', (e) => { const b = e.target.closest('.ob'); const q = GS().q; if (!b || !q || q.phase !== 'ask' || (q.votes || {})[net.id] != null) return; send({ a: 'quizvote', c: +b.dataset.c }); });
  // ---------- Grosses Regelschild nach dem Absturz (nach 40 s ueberspringbar) ----------
  const SIGN = [
    ['Oh no! Your airplane has crashed, because of a volcanic eruption.', 'Oh nein! Euer Flugzeug ist wegen eines Vulkanausbruchs abgestürzt.'],
    ["Now you're on the North island of New Zealand.", 'Jetzt seid ihr auf der Nordinsel von Neuseeland.'],
    ['You need to find the missing parts of your airplane to safely get to the South island.', 'Ihr müsst die fehlenden Teile eures Flugzeugs finden, um sicher auf die Südinsel zu kommen.'],
    ['In order to find these missing parts, you need to follow the instructions of the kiwi, a native flightless bird here in New Zealand.', 'Um diese Teile zu finden, müsst ihr den Anweisungen des Kiwis folgen, eines einheimischen flugunfähigen Vogels hier in Neuseeland.'],
    ['During a turn you need to find information about different natural landmarks and answer some questions after.', 'Während einer Runde müsst ihr Informationen über verschiedene Naturorte finden und danach einige Fragen beantworten.'],
    ["If the answer is correct, you'll get the missing parts of the plane, but if it's incorrect, you won't get anything.", 'Ist die Antwort richtig, bekommt ihr die fehlenden Flugzeugteile, ist sie falsch, bekommt ihr nichts.'],
    ['You need minimum 6 correct answers to escape!', 'Ihr braucht mindestens 6 richtige Antworten, um zu entkommen!']];
  { const st = document.createElement('style'); st.textContent = '#signrole{display:none!important}#soundhint{background:#f0a860;color:#2a1408;font:650 14px/1.35 system-ui;border-radius:10px;padding:9px 12px;margin:0 0 10px;text-align:center}#signv{position:fixed;inset:0;z-index:14;display:none;align-items:center;justify-content:center;background:#000a;padding:12px}#signb{width:min(94vw,760px);max-height:92vh;overflow:auto;border-radius:18px;padding:18px 22px 16px;background:linear-gradient(#8a5a32,#6d4524);border:6px solid #3d2410;box-shadow:0 10px 40px #000c,inset 0 0 40px #3d241088;color:#fff4e0;font-family:system-ui}#signb h1{margin:0 0 2px;text-align:center;font-size:clamp(22px,5vw,34px);letter-spacing:.08em;color:#ffe2a8;text-shadow:0 2px 0 #3d2410}#signb h2{margin:0 0 10px;text-align:center;font-weight:500;font-size:14px;opacity:.8}#signb ol{margin:0;padding-left:26px}#signb li{margin:0 0 8px;font-size:clamp(14px,2.6vw,18px);line-height:1.3;font-weight:600}#signb li small{display:block;font-weight:400;opacity:.72;font-size:.78em}#signrole{text-align:center;margin:8px 0 0;font-weight:700;color:#ffd27a}#signgo{display:block;margin:12px auto 0;padding:12px 30px;border-radius:999px;background:#3d2410;color:#fff4e0;font-size:17px;font-weight:650;border:2px solid #ffe2a866;cursor:pointer;opacity:.55}#signb p.en{margin:0 0 12px;font-size:clamp(15px,2.8vw,20px);line-height:1.5;font-weight:600;text-align:left}#signb p.de{margin:0;font-size:clamp(12px,2.1vw,15px);line-height:1.45;opacity:.72;text-align:left}.sp{transition:opacity .4s}.sp.fut{opacity:.3}.sp.act{color:#fff;text-shadow:0 0 10px #ffd27a}#signgo.on{background:#f0a860;color:#2a1408;opacity:1}'; document.head.appendChild(st); }
  const signV = el('div', 'signv'); signV.innerHTML = '<div id="signb"><div id="soundhint">🔊 For the best experience, turn the sound ON and silent mode OFF (on iPad: the side switch or Control Centre). Then you hear the whole story.</div><h1>GAME INSTRUCTIONS</h1><p class="en">' + SIGN.map(r => `<span class="sp">${r[0]}</span>`).join(' ') + '</p><div id="signrole"></div><div id="signhint" style="text-align:center;font-size:12px;opacity:.7;margin-top:6px">No sound? Tap the sign.</div><b id="signgo"></b></div>';
  const signGo = signV.querySelector('#signgo');
  const SIGN_LEN = SIGN.map(r => r[0].length), SIGN_SUM = SIGN_LEN.reduce((a, b) => a + b, 0);
  let rulesBuf = null, rulesLoading = false;
  const loadRules = () => { try { const ac = sound.ac; if (!ac || rulesBuf || rulesLoading) return; rulesLoading = true; fetch('/audio/vo/rules.mp3').then(r => r.arrayBuffer()).then(b => new Promise((ok, no) => ac.decodeAudioData(b, ok, no))).then(buf => { rulesBuf = buf; rulesLoading = false; if (S.sign && !S.sign.at) startRulesAudio(); }).catch(() => { rulesLoading = false; }); } catch (_) { } };
  const startRulesAudio = () => {
    const sg = S.sign; if (!sg || sg.at != null) return;
    try {
      const ac = sound.ac; if (ac && ac.state === 'suspended') ac.resume();
      if (ac && rulesBuf) { const src = ac.createBufferSource(); src.buffer = rulesBuf; const g = ac.createGain(); g.gain.value = 1; src.connect(g); g.connect(ac.destination); src.start(); sg.src = src; sg.at = ac.currentTime; sg.dur = rulesBuf.duration; if (ac.state === 'running') sg.t0 = performance.now(); return; }
      if (ac && !rulesBuf) { loadRules(); return; }
      const au = new Audio('/audio/vo/rules.mp3'); sg.au = au; const pr = au.play(); pr && pr.catch && pr.catch(() => { }); sg.at = -1;
    } catch (_) { }
  };
  const showSign = () => {
    S.sign = { t0: performance.now(), dur: 34.43 }; player.freeze = true; signV.style.display = 'flex'; signV.querySelector('#signrole').textContent = online() && rolesOf(net.id).length ? 'Your role: ' + roleStr(rolesOf(net.id)) : '';
    const lis = [...signV.querySelectorAll('.sp')];
    startRulesAudio();
    S.sign.iv = setInterval(() => {
      const sg = S.sign; if (!sg) return; const ct = (performance.now() - sg.t0) / 1000, r = Math.min(30, sg.dur) - ct;   // immer Wanduhr: haengt nie an einer angehaltenen Audio-Uhr
      let acc = 0, cur = 0; for (let k = 0; k < lis.length; k++) { acc += SIGN_LEN[k] / SIGN_SUM * sg.dur; if (ct < acc) { cur = k; break; } cur = k; }
      lis.forEach((li, k) => { const done = ct >= sg.dur; li.classList.toggle('fut', !done && k > cur); li.classList.toggle('act', !done && k === cur); });
      if (r > .3) { signGo.textContent = `Listen … ${Math.ceil(r)} s`; signGo.classList.remove('on'); sg.ok = false; } else { signGo.textContent = 'Start!'; signGo.classList.add('on'); sg.ok = true; }
    }, 150);
  };
  signV.addEventListener('pointerdown', () => { if (S.sign && S.sign.at == null) startRulesAudio(); });
  signGo.onclick = () => { if (!S.sign || !S.sign.ok) return; clearInterval(S.sign.iv); try { S.sign.au && S.sign.au.pause(); S.sign.src && S.sign.src.stop(); } catch (_) { } S.sign = null; signV.style.display = 'none'; player.freeze = false; showKiwiIntro(); };
  const director = (dt) => {
    const g = GS(), e = elapsed(), walking = player.mode === 'walk';
    if (g.phase !== 'play') { playQ(); return; }
    if (S.dead) { enqueue('died', 'mount', 'One of you has become ash. I am sorry. I am what I am.', 'Einer von euch ist zu Asche geworden. Es tut mir leid. Ich bin, was ich bin.'); playQ(); return; }
    if (S.cine) return;
    if (S.sign) return;
    if (!S.msgSeen.has('sign')) { S.msgSeen.add('sign'); showSign(); return; }
    const ng = !S.rude;   // Tiere sprechen nur, wenn ihr höflich wart
    // ---- Filmszenen ----
    // ---- Kapitel und weitere Filme ----
    { const [bx, bz] = lakeGeo.shore; if (near(bx, bz, 60)) chapter('3', 'KAPITEL 3', 'Te Wai Whakaata', 'Das Spiegelwasser, tapu und alt'); }
    { const em = stationPos.em(); if (near(em[0], em[1], 50)) chapter('4', 'KAPITEL 4', 'Der Atem des Berges', 'Smaragdseen aus Schwefel'); }
    // ---- Erdrutsch ----
    if (e > 570 && !slide.done) triggerSlide();
    // ---- Hinweise und Gegenstände ----
    // ---- Blue Lake ----
    { const [x, z] = stationPos.bl(); if (near(x, z, 90) && !has('mic')) enqueue('stbl', 'mount', 'The Blue Lake, Te Wai Whakaata, the mirror water. It is tapu, sacred. Ask before you take.', 'Der Blue Lake, Te Wai Whakaata, das Spiegelwasser. Er ist tapu, heilig. Fragt, bevor ihr nehmt.'); }
    // ---- Emerald Lakes ----
    { const [x, z] = stationPos.em(); if (near(x, z, 40) && !has('antenna') && ng) enqueue('kiwi1', 'kiwi', 'Between the clouds, not through. I will count your steps.', 'Zwischen den Wolken, nicht hindurch. Ich zähle eure Schritte.'); }
    // ---- Teile ----
    for (const [id, name] of [['mic', 'Propeller'], ['antenna', 'Navigation unit'], ['accu', 'Plane battery']]) if (has(id)) enqueue('got' + id, 'mount', `${name} taken. ${partsFound()} of 3 plane parts gathered.`, `${name} genommen. ${partsFound()} von 3 Flugzeugteilen gesammelt.`);
    // ---- Zeitverlauf ----
    // ---- Hubschrauber ----
    { const hs = heliState(); if (hs && hs.landed) enqueue('landed', 'base', 'The engine is running! Everyone board now!', 'Der Motor läuft! Alle sofort einsteigen!'); }
    { const od = g.dead.filter(id => id !== net.id); if (od.length) { const n = od.map(nameOf).join(' and '); enqueue('otherdead', 'mount', `${n} did not make it this far. The others walk quieter now.`, `${n} hat es nicht so weit geschafft. Die anderen gehen jetzt leiser.`); enqueue('deadtui', 'tui', 'No... no more chatter. Not now.', 'Nein ... kein Geplapper mehr. Nicht jetzt.'); } }
    playQ();
  };

  // ---------- Update ----------
  const refresh = () => { for (const [id, o] of Object.entries(itemObjs)) { const g = GS(), gone = true; o.g.visible = false; if (!gone) { const [x, z] = itemPos(id); o.g.position.set(x, heightAt(x, z) + (g.drops[id] ? .05 : DEF[id].h + .05), z); } } if (panel.style.display === 'block') renderPanel(); };
  const isTable = (id) => ['map', 'water', 'mask'].includes(id) && !GS().drops[id];
  net.onGame = () => { if (S.started && net.G && net.G.phase === 'wait' && !(typeof location === 'undefined')) { toast('The server restarted. Back to the lobby.', 'Der Server wurde neu gestartet. Zurück zur Lobby.', 3000); setTimeout(() => location.reload(), 1500); return; } refresh(); if (!S.msgSeen.has('g')) S.msgSeen.add('g'); const g = GS();  };
  net.onFull = () => toast('Not enough space! Drop something.', 'Kein Platz mehr, lege etwas ab.');
  let hudT = 0, lastSeat = -2, startSent = false;
  const upd0 = (dt, now) => {
    const t = now / 1000, g = GS();
    safe('car', () => car.update(dt)); safe('drone', () => drone.update(dt, car.near(player.x, player.z, 8) || car.near(drone.x, drone.z, 8))); safe('life', () => life.update(dt, t, false, player.view || { x: player.x, y: 0, z: player.z }, null));
    if (!S.started) return;
    if (!startSent) { if (online()) { startSent = true; if (/[?&]test=1/.test(location.search)) net.send({ t: 'g', a: 'start' }); } else if (!net.ws || net.retry > 2) { startSent = true; local.t0 = Date.now(); refresh(); } }
    // Gegenstände animieren
    for (const o of Object.values(itemObjs)) if (o.g.visible) { o.b.rotation.y = Math.sin(t * .6 + o.g.position.x) * .5; { const dd = Math.hypot(o.g.position.x - player.x, o.g.position.z - player.z); o.halo.material.opacity = (.35 + .2 * Math.sin(t * 2.6 + o.g.position.z)) * (dd < 1.6 ? .4 : 1) + (o.d === DEF[S.goalId] ? .35 : 0); } o.lb.visible = Math.hypot(o.g.position.x - player.x, o.g.position.z - player.z) < 6; }
    S.waterCd = Math.max(0, S.waterCd - dt);
    if (S.dead && player.mode === 'ghost') ghost(dt);
    // Hubschrauber
    const hs = heliState(), me = net.id;
    if (g.heli) {
      const lz = [g.heli.x, g.heli.z], gy = heightAt(lz[0], lz[1]), n = gnow(), arrive = g.heli.arrive, leave = g.heli.leave, away = [lz[0] + (g.heli.dx == null ? 1 : g.heli.dx) * 700, lz[1] + (g.heli.dz == null ? .7 : g.heli.dz) * 700];
      lzRing.visible = lzBeam.visible = !leave; lzRing.position.set(lz[0], gy + .25, lz[1]); lzBeam.position.set(lz[0], gy + 30, lz[1]);
      let hx, hy, hz, spin = 1;
      const dx = away[0] - lz[0], dz = away[1] - lz[1], dl = Math.hypot(dx, dz), ry = Math.atan2(-dx / dl, -dz / dl); let climb = 0;
      heli.scale.setScalar(1); if (!leave) { hx = lz[0]; hz = lz[1]; hy = heightAt(hx, hz) + .05; heli.visible = true; spin = 1; }
      else { const u = Math.min(1, (n - leave) / 12000), d = Math.pow(u, 2) * 520; hx = lz[0] + dx / dl * d; hz = lz[1] + dz / dl * d; climb = Math.pow(Math.max(0, u - .35) / .65, 1.5) * 230; hy = heightAt(hx, hz) + .05 + climb; heli.visible = u < 1; }
      if (heli.visible) { heli.position.set(hx, hy, hz); heli.rotation.set(leave ? -Math.min(.35, climb / 260) : 0, ry, 0, 'YXZ'); rotors[0].rotation.z = t * (spin ? 70 : 0); heliSound(spin || leave ? Math.hypot(hx - camera.position.x, hy - camera.position.y, hz - camera.position.z) : 9999, !!(spin || leave)); } else heliSound(9999, false);
      if (g.boarded.includes(me) && !S.inHeli) { S.inHeli = true; if (drone.on) drone.stop(); player.mode = 'heli'; player.ic = 1; toast('You are on board!', 'Du bist an Bord.'); }
      if (S.inHeli && heli.visible) { player.view = { x: hx + Math.sin(heli.rotation.y) * 11, y: hy + 5, z: hz + Math.cos(heli.rotation.y) * 11 }; player.x = hx; player.z = hz; }
    } else { lzRing.visible = lzBeam.visible = false; }
    if (g.phase === 'win' || g.phase === 'lose') showEnd(g);
    safe('story', () => storyTick(dt, now)); safe('film', () => filmTick(dt)); safe('karakia', karakiaTick); safe('zone', () => zoneTick(dt, t)); safe('adv', () => advTick(dt, t)); safe('coop', () => coopTick(dt, t)); safe('nav', navTick); safe('phase', () => phase(dt)); safe('director', () => director(dt));
    if (S.shake > 0) { S.shake = Math.max(0, S.shake - dt); if (player.mode === 'walk') player.camY = (player.camY || player.y) + (Math.random() - .5) * Math.min(.18, S.shake * .1); }

  };
  const safe = (name, f) => { try { f(); } catch (e) { S.errs = S.errs || {}; if (!S.errs[name]) { S.errs[name] = 1; try { window.__say && window.__say('Fehler in ' + name + ': ' + (e && (e.stack || e.message) || e)); } catch (_) { } } } };
  // =====================================================================================================
  // Neuer Ablauf: Auto finden -> alle einsteigen -> Auto gemeinsam reparieren -> 3 Stationen (Teile) -> Flugzeug bauen -> einsteigen -> Start
  // Der Server (G.st, G.job, G.parts, G.fishOn, G.lastPart) bestimmt den Stand, der Client zeigt Auftrag, Minispiele und Animationen.
  // =====================================================================================================
  { const st = document.createElement('style'); st.textContent = `
  #jobs{position:fixed;left:12px;top:calc(max(14px,env(safe-area-inset-top)) + 74px);z-index:6;width:min(236px,46vw);background:#0a0d14dd;border:1px solid #ffffff44;border-radius:14px;padding:8px 10px;color:#fff;font:13px system-ui;display:none;pointer-events:none}
  #jobs h4{margin:0 0 4px;font-size:13px;color:#f0c080;letter-spacing:.04em}#jobs .r{display:flex;gap:6px;align-items:center;padding:2px 0}#jobs .me{color:#ffe08a;font-weight:700}#jobs .dn{opacity:.5;text-decoration:line-through}
  .psl{display:inline-block;width:44px;height:44px;line-height:44px;border-radius:12px;border:2px solid #ffffff55;background:#0008;font-size:25px;margin:0 3px;filter:grayscale(1);opacity:.55;transition:all .4s;text-align:center}
  .psl.on{filter:none;opacity:1;border-color:#ffd070;box-shadow:0 0 14px #ffd070aa}.psl.pop{animation:pslpop .8s}@keyframes pslpop{0%{transform:scale(1)}40%{transform:scale(1.6)}100%{transform:scale(1)}}
  #clock .stp{font:600 14px/1.3 system-ui;letter-spacing:0;max-width:min(92vw,640px);margin:3px auto 0;text-shadow:0 2px 6px #000;white-space:normal;text-align:center}
  #stepb{position:fixed;left:50%;top:20%;transform:translateX(-50%);z-index:9;width:min(90vw,560px);text-align:center;color:#fff;background:#0a0d14dd;border:2px solid #f0a860;border-radius:16px;padding:10px 20px;font:700 clamp(17px,3.4vw,23px)/1.25 system-ui;opacity:0;pointer-events:none;transition:opacity .6s}
  #stepb.show{opacity:1}#stepb small{display:block;letter-spacing:.2em;font-size:12px;color:#f0c080;margin-bottom:2px}`; document.head.appendChild(st); }
  const jobBoard = el('div', 'jobs'), stepB = el('div', 'stepb');
  clock.innerHTML = '<div id="pslots"></div><small id="pcap"></small><div class="stp" id="pstep"></div>';
  const pSlots = clock.querySelector('#pslots'), pCap = clock.querySelector('#pcap'), pStep = clock.querySelector('#pstep');
  const PKINDS = ['prop', 'engine', 'wing'];
  pSlots.innerHTML = PKINDS.map(k => `<span class="psl" data-k="${k}" title="${PART_KINDS[k].name}">${PART_KINDS[k].ic}</span>`).join('');
  Object.assign(S, { pending: {}, planeShown: new Set(), planeUsed: new Set(), jobReq: new Set(), fishing: false });
  const stepBanner = (n, text) => { stepB.innerHTML = `<small>STEP ${n} OF ${STEP_TOTAL}</small>${text}`; stepB.classList.add('show'); clearTimeout(S.stepBT); S.stepBT = setTimeout(() => stepB.classList.remove('show'), 4200); };
  const KV = {
    k_car: "There is our car! Everybody get in. The car only goes when the whole team sits inside.",
    k_repair: "Oh no, the engine is dead! Everybody has a job. Fix the car together!",
    k_fixed: "Brrrm! The engine is running. Follow the road to the Emerald Lakes. I fly ahead!",
    k_partok: "Well done! That is a plane part for you.",
    k_partbad: "Oh no, the part crumbled to dust. Read the sign again and try once more!",
    k_fish: "The part fell into the lake! Walk to the shore and fish it out with the rod.",
    k_plane: "Look, here is your plane! Now build in the three parts. Everybody has a job.",
    k_board: "The plane is ready! Everybody on board!",
  };
  const kv = (key) => { const t = KV[key]; if (!t) return; const m = toast('🥝 ' + t, '', 60000); let gone = false; const bye = () => { if (!gone) { gone = true; setTimeout(() => m.remove(), 1800); } }; try { speakAs('kiwi', t, bye, key); } catch (_) { bye(); } setTimeout(bye, 30000); };

  // ---- Strasse als Leitlinie: Pfeil und Kiwi fuehren entlang der Strasse, nicht quer durchs Gelaende ----
  const roadCum = (info.roads || []).map(r => { const c = [0]; for (let i = 1; i < r.length; i++) c.push(c[i - 1] + Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1])); return c; });
  const roadGuide = (k, x, z, ahead = 70) => {
    const li = { em: 0, bl: 1, wf: 2 }[k], r = (info.roads || [])[li], c = roadCum[li]; if (!r || !r.length) return null;
    let bi = 0, bd = 1e9; for (let i = 0; i < r.length; i++) { const d = Math.hypot(r[i][0] - x, r[i][1] - z); if (d < bd) { bd = d; bi = i; } }
    let j = bi; while (j < r.length - 1 && c[j] - c[bi] < ahead) j++;
    return { x: r[j][0], z: r[j][1], off: bd, rem: c[c.length - 1] - c[bi], end: r[r.length - 1] };
  };
  // ---- Angelplatz im Blue Lake: das Teil leuchtet unter Wasser ----
  const lakeSpot = () => { const s = signPos('bl'), lk = info.blueLake, dx = lk.x - s[0], dz = lk.z - s[1], d = Math.hypot(dx, dz) || 1, t = Math.min(24, d * .6); return [s[0] + dx / d * t, s[1] + dz / d * t]; };
  const fishFx = new THREE.Group(); fishFx.visible = false; scene.add(fishFx);
  { const h = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: haloTex, color: 0x7ad0ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .8, fog: false })); h.scale.set(10, 10, 1); fishFx.add(h); fishFx.userData.h = h;
    fishFx.add(mesh(new THREE.CylinderGeometry(.6, 1.8, 26, 12, 1, true), new THREE.MeshBasicNodeMaterial({ color: 0x7ad0ff, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide, fog: false }), 0, 13, 0)); }

  // ---- Auftraege: wer macht was ----
  const myJobs = () => { const j = GS().job; if (!j) return []; return j.ids.filter(id => (j.as[id] === net.id || j.as[id] === -1) && !j.done.includes(id)); };
  const jobUnlocked = (id) => { const j = GS().job; return !!j && (id !== 'ignition' || j.ids.every(o => o === 'ignition' || j.done.includes(o))); };
  const renderJobs = () => {
    const g = GS(), j = g.job; if (!j || !S.started) { jobBoard.style.display = 'none'; return; }
    jobBoard.innerHTML = `<h4>${j.kind === 'repair' ? '🔧 Fix the car together' : '✈️ Build the plane together'}</h4>` + j.ids.map(id => { const I = JOB_INFO[id], done = j.done.includes(id), who = j.as[id], mine = who === net.id; return `<div class="r${done ? ' dn' : ''}${mine ? ' me' : ''}"><span>${done ? '✔' : I.ic}</span><span>${I.name}</span><span style="margin-left:auto;font-size:11px;opacity:.85">${who >= 0 ? (mine ? 'you' : nameOf(who)) : ''}</span></div>`; }).join('');
    jobBoard.style.display = 'block';
  };
  const jobTick = () => {
    const g = GS(), j = g.job;
    if (!j) { S.jobKey = null; if (mg.active && PKINDS.concat(['battery', 'tyre', 'fuel', 'plugs', 'ignition']).includes(mg.active) && !S.fishing && !S.devMg) { mg.stop(); if (!S.cine && !S.sign && !S.info) player.freeze = false; } return; }
    const key = j.kind + j.t; if (S.jobKey !== key) { S.jobKey = key; S.jobReq = new Set(); }
    if (mg.active || S.cine || S.sign || S.info || S.kiwiIntro || S.dead || S.fishing || g.q || performance.now() < (S.partWait || 0)) return;
    const mine = myJobs().filter(id => !S.jobReq.has(id)), id = mine.find(jobUnlocked);
    if (!id) { if (mine.length && performance.now() - (S.lockHint || 0) > 14000) { S.lockHint = performance.now(); toast('🥝 Wait until your team has finished the other jobs. Then you can start the engine!', '', 6000); } return; }
    player.freeze = true;
    mg.start(id, { head: j.kind === 'repair' ? 'Fix the car together' : 'Build the plane together', onDone: () => { S.jobReq.add(id); send({ a: 'task', id }); if (!S.cine && !S.sign && !S.info && !S.fishing) player.freeze = false; blip(520, .2, 'triangle', .1, 880); } });
  };
  // ---- Angeln ----
  const startFishing = () => {
    if (S.fishing || mg.active) return; const sp = lakeSpot(); S.fishing = true; player.freeze = true; send({ a: 'fishstart' });
    player.yaw = Math.atan2(-(sp[0] - player.x), -(sp[1] - player.z)); player.pitch = -.12;
    mg.start('fish', { head: 'Side mission', onCancel: () => { S.fishing = false; send({ a: 'fishend' }); if (!S.cine && !S.sign && !S.info) player.freeze = false; }, onDone: () => { S.fishing = false; send({ a: 'fished' }); if (!S.cine && !S.sign && !S.info) player.freeze = false; } });
  };
  // ---- Teile: Flug, Zerfall, Dach des Autos, Einbau im Flugzeug ----
  const partCount = () => PKINDS.filter(k => (GS().parts || {})[PART_KINDS[k].st] && !S.pending[k]).length;
  const roofPos = () => [car.st.x, heightAt(car.st.x, car.st.z) + 2.7, car.st.z];
  const onPart = (lp) => {
    const kind = PART_OF_STATION[lp.k], K = PART_KINDS[kind]; if (!K) return;
    const kp = kiwiG.visible ? [kiwiG.position.x, kiwiG.position.y + .5, kiwiG.position.z] : [player.x, heightAt(player.x, player.z) + 3.5, player.z];
    if (lp.ok) {
      S.pending[kind] = true; const sp = lakeSpot(), from = lp.k === 'bl' ? [sp[0], info.blueLake.y + .5, sp[1]] : kp, carNear = Math.hypot(car.st.x - from[0], car.st.z - from[2]) < 300;
      if (lp.k === 'bl') parts.burst(from[0], from[1], from[2], 0x7ad0ff, 26);
      for (let i = 0; i < 4; i++) setTimeout(() => blip(440 * Math.pow(1.26, i), .18, 'triangle', .08), i * 130);
      parts.fly(kind, from, carNear ? roofPos : () => [player.x, player.y - .4, player.z], { dur: carNear ? 3.4 : 2.4, arc: 9, scale: 1.5, endScale: .5, onDone: () => { delete S.pending[kind]; S.popAt = { kind, t: performance.now() }; blip(660, .35, 'triangle', .12, 1320); const n = partCount(); toast(`${K.ic} <b>${K.name}</b> collected! Plane parts: ${n} of 3`, '', 6000); if (n < 3) kv('k_partok'); } });
    } else {
      parts.crumble(kind, kp, { onDone: () => { } }); blip(220, .7, 'sawtooth', .1, 60); toast(`${K.ic} The ${K.name} crumbled to dust …`, '', 6000); kv('k_partbad');
    }
  };
  const rackObjs = {};
  const rackSync = (t) => {
    const g = GS(), P = g.parts || {};
    for (const kind of PKINDS) {
      const want = !!P[PART_KINDS[kind].st] && !S.pending[kind] && !S.planeUsed.has(kind) && g.st !== 'magic' && g.st !== 'board' && !g.heli, o = rackObjs[kind];
      if (want && !o) { const m = parts.make(kind, false); m.scale.setScalar(.42); m.position.set({ prop: -.5, engine: 0, wing: .5 }[kind], 2.4, .25); car.mesh.add(m); rackObjs[kind] = m; }
      else if (!want && o) { car.mesh.remove(o); delete rackObjs[kind]; }
      if (rackObjs[kind]) rackObjs[kind].rotation.y = t * .9;
    }
  };
  const PSLOT = { prop: [0, 1.6, -4.6], engine: [0, 1.6, -3.8], wing: [4.3, 2.2, -.6] };
  const planeSlot = (kind) => { const [lx, ly, lz] = PSLOT[kind], ry = heli.rotation.y, c = Math.cos(ry), s = Math.sin(ry); return [heli.position.x + lx * c + lz * s, heli.position.y + ly, heli.position.z - lx * s + lz * c]; };
  const planeSet = () => {
    const g = GS(), all = !!g.heli || g.st === 'magic' || g.st === 'board', on = (k) => all || S.planeShown.has(k);
    planeParts.prop.visible = on('prop'); planeParts.cowl.visible = on('engine'); planeParts.bare.visible = !on('engine'); planeParts.flap.visible = on('wing');
  };
  const planeIdle = (t) => {   // das Flugzeug am Wasserfall, noch ohne Teile (Kiwi-Zauber: erscheint)
    const g = GS(); if (g.heli) return;
    if (!(g.st === 'plane' || g.st === 'magic')) { if (!S.cine || S.cine.name !== 'magic') heli.visible = false; return; }
    const P = g.plane || { x: 0, z: 0, dx: 1, dz: 0 }, ry = Math.atan2(-P.dx, -P.dz);
    heli.visible = true; heli.position.set(P.x, heightAt(P.x, P.z) + .05, P.z); heli.rotation.set(0, ry, 0, 'YXZ');
    const u = S.planeApp ? Math.min(1, (performance.now() - S.planeApp) / 2600) : 1; heli.scale.setScalar(Math.max(.02, ease(0, 1, u)));
    rotors[0].rotation.z = S.planeSpin ? t * 70 : 0;
  };
  const flyToPlane = (kind) => {
    S.planeUsed.add(kind); const from = rackObjs[kind] ? (() => { const v = new THREE.Vector3(); rackObjs[kind].getWorldPosition(v); return [v.x, v.y, v.z]; })() : [player.x, player.y - .5, player.z];
    parts.fly(kind, from, () => planeSlot(kind), { dur: 2.4, arc: 6, scale: .5, endScale: 1.2, spin: 4, onDone: () => { S.planeShown.add(kind); blip(560, .25, 'triangle', .12, 980); toast(`${PART_KINDS[kind].ic} ${PART_KINDS[kind].name} is in!`, '', 3500); } });
  };
  // ---- Auto: Motor ----
  const engineStart = () => { for (let i = 0; i < 6; i++) setTimeout(() => blip(70 + i * 9, .3, 'sawtooth', .1, 90 + i * 12), i * 220); setTimeout(() => blip(110, 1.2, 'sawtooth', .12, 220), 1400); };

  const onStage = (st, prev) => {
    if (st === 'repair') { kv('k_repair'); for (let i = 0; i < 3; i++) setTimeout(() => blip(120 - i * 20, .25, 'sawtooth', .1, 60), i * 380); }
    if (st === 'plane') { S.planeApp = performance.now(); S.partWait = performance.now() + 6500; parts.burst(GS().plane.x, heightAt(GS().plane.x, GS().plane.z) + 3, GS().plane.z, 0xffe080, 30); setTimeout(() => kv('k_plane'), 3500); }
    if (st === 'magic') S.magicPending = true;
    if (st === 'board') { S.planeSpin = true; kv('k_board'); }
  };
  const storyTick = (dt, now) => {
    const g = GS(), t = now / 1000; if (!S.started) return;
    parts.tick(dt); planeSet(); rackSync(t); planeIdle(t);
    // Angelplatz
    const fo = !!g.fishOn && !(g.parts || {}).bl; fishFx.visible = fo; if (fo) { const sp = lakeSpot(); fishFx.position.set(sp[0], info.blueLake.y + .4 + Math.sin(t * 2) * .15, sp[1]); fishFx.userData.h.material.opacity = .55 + .25 * Math.sin(t * 3); if (Math.random() < dt * 6) parts.emit(sp[0] + (Math.random() - .5) * 4, info.blueLake.y + .3, sp[1] + (Math.random() - .5) * 4, { vy: 1 + Math.random() * 2, size: .35, color: 0x9ae8ff, decay: 1.1 }); }
    if (S.fishing && !fo) { S.fishing = false; mg.stop(); if (!S.cine && !S.sign && !S.info) player.freeze = false; }
    // Ereignisse (beim ersten Durchlauf nur den Stand uebernehmen, nichts abspielen)
    if (!S.base) { S.base = true; S.lpAt = g.lastPart ? g.lastPart.at : 0; S.stSeen = g.st; S.fixedSeen = !!g.fixed; S.fishSeen = !!g.fishOn; if (g.job && g.job.kind === 'plane') for (const id of g.job.done) { S.planeShown.add(id); S.planeUsed.add(id); } return; }
    if (g.lastPart && g.lastPart.at !== S.lpAt) { S.lpAt = g.lastPart.at; onPart(g.lastPart); }
    if (g.st !== S.stSeen) { const p = S.stSeen; S.stSeen = g.st; onStage(g.st, p); }
    if (g.fixed && !S.fixedSeen) { S.fixedSeen = true; engineStart(); setTimeout(() => kv('k_fixed'), 1600); }
    if (g.fishOn && !S.fishSeen) { S.fishSeen = true; setTimeout(() => kv('k_fish'), 800); }
    if (g.job && g.job.kind === 'plane') for (const id of g.job.done) if (!S.planeUsed.has(id)) flyToPlane(id);
    if (S.magicPending && !S.cine) { S.magicPending = false; if (!filmStart('magic', { x: g.plane.x, z: g.plane.z })) S.magicPending = true; }
    jobTick();
  };
  // ---- Kiwi-Zauber: das Flugzeug wird fertig ----
  const sparkG = new THREE.Group(); sparkG.visible = false; scene.add(sparkG); const sparks = [];
  for (let i = 0; i < 70; i++) { const sp = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: haloTex, color: 0xffe080, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: .9, fog: false })); sp.scale.setScalar(1.3); sparkG.add(sp); sparks.push({ sp, a: Math.random() * 6.28, r: 2 + Math.random() * 9, h: Math.random() * 6, v: .5 + Math.random() }); }
  const flashV = el('div', 'flashv'); flashV.style.cssText = 'position:fixed;inset:0;z-index:15;background:#fff;opacity:0;pointer-events:none;transition:opacity 1.2s';
  SCENES.magic = {
    noskip: true,
    dur: 12.5, fadeIn: 0,
    start() { sparkG.visible = true; S.magicFlash = false; S.planeSpin = false; },
    cam(t) { const P = GS().plane, gy = heightAt(P.x, P.z), a = 2.4 + t * .16, r = 26 - t * .5; return { pos: [P.x + Math.cos(a) * r, gy + 6 + t * .25, P.z + Math.sin(a) * r], look: [P.x, gy + 2.2, P.z] }; },
    tick(t, dt) {
      const P = GS().plane, gy = heightAt(P.x, P.z), k = Math.min(1, t / 6);
      if (t >= 5.5 && !S.magicFlash) { S.magicFlash = true; S.planeSpin = true; flashV.style.transition = 'none'; flashV.style.opacity = 1; requestAnimationFrame(() => requestAnimationFrame(() => { flashV.style.transition = 'opacity 1.4s'; flashV.style.opacity = 0; })); for (const q of PKINDS) S.planeShown.add(q); }
      for (const o of sparks) { o.a += dt * (1 + o.v) * (t < 5.5 ? 1.6 : 3.2); o.h += dt * o.v * 2; if (o.h > 8) o.h = 0; o.sp.visible = true; o.sp.position.set(P.x + Math.cos(o.a) * o.r, gy + 1 + o.h, P.z + Math.sin(o.a) * o.r); o.sp.scale.setScalar(.8 + o.v * .9 + k); }
      rotors[0].rotation.z = S.planeSpin ? t * 70 : 0;
      const ry = heli.rotation.y, kx = P.x + Math.cos(ry) * 9 - Math.sin(ry) * 3, kz = P.z - Math.sin(ry) * 9 - Math.cos(ry) * 3; kiwiS.x = kx; kiwiS.z = kz; kiwiS.init = true; kiwiG.rotation.y = Math.atan2(-(P.x - kx), -(P.z - kz));
      kiwiG.position.set(kx, heightAt(kx, kz) + 3 + Math.abs(Math.sin(t * 6)) * .5, kz); kiwiG.visible = true; kiwiFx(dt, t, true);
    },
    end() { sparkG.visible = false; kiwiG.visible = false; },
    lines: [[.8, 'kiwi', 'Stand back, my friends! The last bit of kiwi magic!', '', 'rep0'], [5, 'kiwi', 'Plane, plane, be whole!', '', 'rep1'], [9, 'kiwi', 'Your plane is ready. Everybody on board!', '', 'rep2']]
  };
  const hud = (dt) => {
    if (!S.started) return;
    respawnTick(dt);
    quizTickUI();
    if (GS().phase === 'play' && !S.sign && !S.msgSeen.has('sign') && !S.dead) { S.msgSeen.add('sign'); showSign(); }
    kiwiTick(dt); stepIdle(dt);
    hudT -= dt; if (hudT <= 0) { hudT = .2; clock.style.color = '#fff'; renderClock(); renderJobs(); drawMini(); updateCtx(); refresh2(); }
  };
  const upd = (dt, now) => { safe('upd', () => upd0(dt, now)); safe('hud', () => hud(dt)); };
  const refresh2 = () => { const sh = S.started ? '' : 'none'; clock.style.display = mini.style.display = sh; hpbar.style.display = invbtn.style.display = 'none'; };
  // ---------- Entwicklermodus: /develop eingeben (Namensfeld oder Tastatur) oder Adresse /develop ----------
  const devOn = () => { try { return localStorage.getItem('dev') === '1' || /[?&]dev=1/.test(location.search); } catch (_) { return /[?&]dev=1/.test(location.search); } };
  { const st = document.createElement('style'); st.textContent = '#devb{position:fixed;left:8px;top:120px;z-index:16;padding:6px 10px;border-radius:8px;background:#b0201cdd;color:#fff;font:700 12px system-ui;display:none;cursor:pointer}#devp{position:fixed;left:8px;top:150px;z-index:16;width:190px;padding:8px;border-radius:10px;background:#1a0a0af0;border:1px solid #ff6a50;display:none;flex-direction:column;gap:5px;max-height:70vh;overflow:auto}#devp b{padding:7px 8px;border-radius:7px;background:#3a1612;color:#ffd9d0;font:600 12px system-ui;cursor:pointer;text-align:left}#devp b:active{background:#7a2a20}#devp small{color:#ff9a88;font:11px system-ui}'; document.head.appendChild(st); }
  const devB = el('div', 'devb'), devP = el('div', 'devp'); devB.textContent = 'DEV';
  const devSend = (cmd) => { try { net.send({ t: 'dev', cmd: 'on' }); if (cmd !== 'on') net.send({ t: 'dev', cmd }); } catch (_) { } };
  const tp = (x, z) => { player.x = x; player.z = z; if (player.mode !== 'walk') player.mode = 'walk'; };
  const mgTest = (id) => { S.devMg = true; player.freeze = true; mg.start(id, { head: 'DEV test', onCancel: () => { S.devMg = false; player.freeze = false; }, onDone: () => { S.devMg = false; player.freeze = false; toast('Minigame finished', '', 2000); } }); };
  const DEVBTN = [
    ['Start round now', () => devSend('launch')],
    ['Skip rules sheet', () => { if (S.sign) { S.sign.ok = true; signGo.onclick(); } }],
    ['Skip kiwi intro', () => { const b = kiwiV.querySelector('#kiwigo'); if (b && kiwiV.style.display !== 'none') { S.kiwiReady && S.kiwiReady(); b.onclick(); } }],
    ['TP: crash site', () => tp(CRASH.x + 14, CRASH.z + 8)],
    ['TP: the car', () => tp(car.st.x + 4, car.st.z)],
    ['TP: Emerald Lakes', () => { const p = signPos('em'); tp(p[0] - 3, p[1] - 3); }],
    ['TP: Blue Lake', () => { const p = signPos('bl'); tp(p[0] - 3, p[1] - 3); }],
    ['TP: Taranaki Falls', () => { const p = signPos('wf'); tp(p[0] - 3, p[1] - 3); }],
    ['TP: the plane', () => { const g = GS(), P = g.heli || g.plane; tp(P.x - 8, P.z - 8); }],
    ['TP: Ngāuruhoe', () => { const n = info.places.ngauruhoe; tp(n.x + 120, n.z + 120); }],
    ['TP: Red Crater', () => { const n = info.places.redCrater; tp(n.x, n.z); }],
    ['TP: coordinates …', () => { const v = (prompt('x,z') || '').split(/[ ,]+/).map(Number); if (v.length >= 2 && v.every(Number.isFinite)) tp(v[0], v[1]); }],
    ['Go to next sign', () => { const k = nextStation(); if (k) { const p = signPos(k); tp(p[0] - 2, p[1] - 2); } }],
    ['Fix the car (skip repair)', () => devSend('fixcar')],
    ['Skip this step (quiz / fishing)', () => devSend('skipstation')],
    ['Skip all → build the plane', () => devSend('skipall')],
    ['Skip plane building → magic', () => devSend('skipplane')],
    ['Test game: battery', () => mgTest('battery')], ['Test game: tyre', () => mgTest('tyre')], ['Test game: fuel', () => mgTest('fuel')], ['Test game: spark plugs', () => mgTest('plugs')], ['Test game: engine start', () => mgTest('ignition')],
    ['Test game: propeller', () => mgTest('prop')], ['Test game: engine pipes', () => mgTest('engine')], ['Test game: wing flap', () => mgTest('wing')], ['Test game: fishing', () => mgTest('fish')],
    ['Solve the open game', () => mg.solve()],
    ['Board the plane', () => devSend('board')],
    ['Win now', () => devSend('win')],
    ['Lose now', () => devSend('lose')],
    ['New round (reload all)', () => devSend('newround')],
    ['Hide DEV panel', () => { devP.style.display = 'none'; }]];
  devP.innerHTML = '<small>Developer mode</small>'; DEVBTN.forEach(([t, f]) => { const b = document.createElement('b'); b.textContent = t; b.onclick = () => { try { f(); } catch (_) { } }; devP.appendChild(b); });
  devB.onclick = () => { devP.style.display = devP.style.display === 'flex' ? 'none' : 'flex'; };
  const devActivate = () => { try { localStorage.setItem('dev', '1'); } catch (_) { } devB.style.display = 'block'; devP.style.display = 'none'; devSend('on'); toast('Developer mode on', 'Entwicklermodus an', 2500); };
  if (devOn()) { devB.style.display = 'block'; setTimeout(() => devSend('on'), 1500); }
  { let buf = ''; addEventListener('keydown', (e) => { if (e.key && e.key.length === 1) { buf = (buf + e.key.toLowerCase()).slice(-8); if (buf === '/develop') { buf = ''; devActivate(); } } }); }
  const api = { mg, parts, stepInfo, onPart, planeSlot, roadGuide, lakeSpot, startFishing, mgTest, S, upd, devActivate, stationPos, signPos, hopPoint, nextStation, kiwiS, hopState, info, loadRules, voiceTest, enqueue, Q, dlgTick, lakeGeo, tmgStart, tmgHit, TM, filmStart, filmEnd, triggerSlide, KAR, zones, car, drone, life, toast, A: { drone: () => useItem('drone'), carToggle: () => car.toggle() }, G: GS, setStarted(v) {
    S.started = v; if (!v) return; loadRules(); refresh(); refresh2(); } };
  return api;
}
