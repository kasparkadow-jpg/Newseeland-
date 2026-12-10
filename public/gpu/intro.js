// Intro: alle sitzen im Flugzeug, Ngāuruhoe bricht aus, Absturz im Nationalpark – danach frei bewegen vor dem Wrack
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, mix, smoothstep, step, clamp, fract, abs, sin, cos, positionLocal, uniform, instancedBufferAttribute, uv, length } from 'three/tsl';
import { heightAt, rng } from './world.js';
import { sun, timeU } from './sky.js';
import { CRASH, spawnRow, createWreck } from './wreck.js';

export const eruptU = uniform(0);
const ease = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

function createPlume(scene, info) {
  const NG = info.places.ngauruhoe, cy = heightAt(NG.x, NG.z) - 20, R = rng(55);
  const mk = (N, size, spread, matFn, order) => {
    const pos = new Float32Array(N * 3), sd = new Float32Array(N), sz = new Float32Array(N);
    for (let i = 0; i < N; i++) { pos.set([NG.x + (R() - .5) * spread, cy, NG.z + (R() - .5) * spread], i * 3); sd[i] = R(); sz[i] = size * (.7 + R() * .6); }
    const P = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3)), SD = instancedBufferAttribute(new THREE.InstancedBufferAttribute(sd, 1)), SZ = instancedBufferAttribute(new THREE.InstancedBufferAttribute(sz, 1));
    const sp = new THREE.Sprite(matFn(P, SD, SZ)); sp.count = N; sp.frustumCulled = false; sp.renderOrder = order; scene.add(sp); return sp;
  };
  const E = () => clamp(eruptU.div(10.0), 0.0, 1.0);
  const ash = (P, SD, SZ) => {
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false }), age = () => fract(SD.add(timeU.mul(.03)));
    m.positionNode = Fn(() => { const a = age(), e = E(); return P.add(vec3(sin(SD.mul(50.0)).mul(a.mul(380.0)).add(a.mul(a).mul(900.0).mul(e)), a.pow(.75).mul(2300.0).mul(e), cos(SD.mul(33.0)).mul(a.mul(380.0)))); })();
    m.scaleNode = Fn(() => { const a = age(); return vec2(SZ.mul(float(.4).add(a.mul(3.4))).mul(E().mul(.7).add(.3))); })();
    m.colorNode = Fn(() => { const a = age(); const hot = vec3(1.4, .5, .12), cold = mix(vec3(.14, .12, .11), vec3(.42, .34, .3), smoothstep(.3, 1.0, a)); return vec4(mix(hot, cold, smoothstep(.0, .22, a)).mul(sun.colU.mul(.3).add(.75)), 1.0); })();
    m.opacityNode = Fn(() => { const a = age(), d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .12, d).mul(smoothstep(.0, .05, a)).mul(float(1).sub(a.mul(a))).mul(.7).mul(E()); })(); return m;
  };
  const glow = (P, SD, SZ) => {
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    m.positionNode = Fn(() => P.add(vec3(sin(SD.mul(20.0).add(timeU.mul(3.0))).mul(30.0), SD.mul(60.0), cos(SD.mul(17.0).add(timeU.mul(2.5))).mul(30.0))))();
    m.scaleNode = Fn(() => vec2(SZ.mul(E().mul(.8).add(.2)).mul(sin(timeU.mul(7.0).add(SD.mul(9.0))).mul(.15).add(1.0))))(); m.colorNode = vec4(1.0, .38, .08, 1.0);
    m.opacityNode = Fn(() => { const d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .05, d).mul(.7).mul(E()); })(); return m;
  };
  const bombs = (P, SD, SZ) => {
    const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), T = () => fract(SD.mul(3.7).add(timeU.mul(.07))).mul(16.0);
    m.positionNode = Fn(() => { const t = T(), ang = SD.mul(6.283), hv = SD.mul(97.0).fract().mul(150.0).add(40.0), vy = SD.mul(53.0).fract().mul(130.0).add(110.0); return P.add(vec3(cos(ang).mul(hv).mul(t), vy.mul(t).sub(t.mul(t).mul(9.0)), sin(ang).mul(hv).mul(t))); })();
    m.scaleNode = Fn(() => vec2(SZ.mul(E())))(); m.colorNode = vec4(1.0, .5, .12, 1.0);
    m.opacityNode = Fn(() => { const d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .1, d).mul(.9).mul(step(.1, E())); })(); return m;
  };
  mk(260, 120, 140, ash, 4); mk(36, 90, 120, glow, 5); mk(70, 16, 40, bombs, 5);
}

function cabin(names) {
  const g = new THREE.Group(), M = (c, o = {}) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: .7, ...o });
  const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); g.add(m); return m; };
  const shellGeo = new THREE.CylinderGeometry(1.75, 1.75, 15, 36, 1, true); shellGeo.rotateX(Math.PI / 2);
  const shell = new THREE.MeshStandardNodeMaterial({ roughness: .8, side: THREE.DoubleSide, alphaTest: .5 });
  { const p = positionLocal, side = smoothstep(1.3, 1.6, abs(p.x)), wz = abs(fract(p.z.div(1.1).add(.5)).sub(.5)).mul(1.1), wy = abs(p.y.sub(.2));
    const hole = step(wz, .26).mul(step(wy, .21)).mul(side), frame = step(wz, .3).mul(step(wy, .25)).mul(side).mul(float(1).sub(hole));
    shell.colorNode = mix(mix(vec3(.84, .82, .76), vec3(.2, .2, .22), frame), vec3(.62, .6, .56), smoothstep(-.5, -1.5, p.y).mul(.6)); shell.opacityNode = float(1).sub(hole); shell.emissiveNode = shell.colorNode.mul(.28); }
  g.add(new THREE.Mesh(shellGeo, shell));
  const carpet = M(0x23407a, { emissive: 0x08101e }), seatM = M(0x2a56a4, { emissive: 0x0a1630 }), white = M(0xeceae4, { emissive: 0x2b2a28 });
  box(2.9, .08, 15, carpet, 0, -.95, 0);
  box(.9, .55, 14, white, -1.3, 1.25, 0); box(.9, .55, 14, white, 1.3, 1.25, 0);           // Gepäckfächer
  const lightMat = M(0xfff4d8, { emissive: 0xfff0c8 }); box(.3, .04, 14, lightMat, 0, 1.68, 0);
  box(3.2, 3.4, .1, M(0x555a60), 0, 0, -7.4); box(3.2, 3.4, .1, M(0x555a60), 0, 0, 7.4);
  for (let r = -6; r <= 6; r++) for (const x of [-1.25, -.7, .7, 1.25]) {
    const z = r * 1.05; if (Math.abs(x) > 1 && z > -.2 && z < 1.3) continue; box(.5, .1, .5, seatM, x, -.5, z); box(.5, .85, .12, seatM, x, -.1, z + .25); box(.5, .12, .08, M(0xdddddd), x, .4, z + .26);
  }
  const people = [], colors = names.map(n => n.color);
  const person = (x, z, col, face) => { const p = new THREE.Group(), skin = M(0xd9a98a, { emissive: 0x2a1a12 }), shirt = M(col, { emissive: new THREE.Color(col).multiplyScalar(.25).getHex() }); const t = new THREE.Mesh(new THREE.CapsuleGeometry(.2, .35, 4, 8), shirt); t.position.y = -.12; p.add(t); const h = new THREE.Mesh(new THREE.SphereGeometry(.14, 12, 10), skin); h.position.y = .3; p.add(h); p.position.set(x, -.28, z); p.rotation.y = face; g.add(p); people.push({ p, h, t }); };
  // Mitspieler (Farben der anderen Ranger) und Statisten
  const spots = [[-.7, .5], [.7, .5], [1.25, -2.65], [-1.25, -.55], [-.7, -.55], [.7, -.55], [1.25, -.55], [-1.25, 2.6], [.7, 1.6], [-.7, 1.6], [1.25, 2.6], [-1.25, -2.6], [.7, -2.6], [1.25, 2.7]];
  spots.forEach(([x, z], i) => person(x, z, colors[i] || [0x8a8a8a, 0x6a7a8a, 0x9a6a5a, 0x5a7a6a][i % 4], 0));
  // Sauerstoffmasken
  const masks = []; for (let i = 0; i < 12; i++) { const m = new THREE.Mesh(new THREE.ConeGeometry(.08, .16, 8), M(0xf0e040, { emissive: 0x7a6e10 })); const x = [-1.25, -.7, .7, 1.25][i % 4], z = (Math.floor(i / 4) - 1) * 1.05 + .5; m.position.set(x, 1.55, z); m.userData = { x, z, y0: 1.6 }; g.add(m); masks.push(m); }
  // Tragfläche und Triebwerk vor dem linken Fenster
  const metal = M(0xaab0b4, { metalness: .5, roughness: .4, emissive: 0x1a1c1e });
  const wing = new THREE.Mesh(new THREE.BoxGeometry(11, .22, 3.8), metal); wing.position.set(-7.2, -.55, .9); wing.rotation.z = .05; g.add(wing);
  const eng = new THREE.Mesh(new THREE.CylinderGeometry(.75, .65, 3.2, 20), metal); eng.rotation.x = Math.PI / 2; eng.position.set(-5.2, -1.4, -.8); g.add(eng);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(.12, 8, 6), M(0xff2020, { emissive: 0xff2020 })); tip.position.set(-12.6, -.4, 1.4); g.add(tip);
  const flame = new THREE.Mesh(new THREE.ConeGeometry(.5, 2.4, 10), new THREE.MeshBasicNodeMaterial({ color: 0xff7a1a, transparent: true, opacity: .8 })); flame.rotation.x = -Math.PI / 2; flame.position.set(-5.2, -1.4, 1.9); flame.visible = false; g.add(flame);
  g.userData = { lightMat, masks, tip, flame, people };
  return g;
}

export function createIntro(ctx) {
  const { scene, camera, player, net, info, sound, sky, cloud, onDone } = ctx;
  const plume = createPlume(scene, info); const wreck = createWreck(scene);
  const el = (tag, css, parent = document.body) => { const e = document.createElement(tag); e.style.cssText = css; parent.appendChild(e); return e; };
  const black = el('div', 'position:fixed;inset:0;background:#000;z-index:12;opacity:0;pointer-events:none;transition:opacity .01s'), flashEl = el('div', 'position:fixed;inset:0;z-index:13;pointer-events:none;opacity:0;background:#fff');
  const tint = el('div', 'position:fixed;inset:0;z-index:11;pointer-events:none;opacity:0;background:radial-gradient(circle,#00000000 30%,#400800aa 100%)');
  const cap = el('div', 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(max(24px,env(safe-area-inset-bottom)) + 18px);z-index:14;width:min(92vw,640px);text-align:center;font-size:19px;line-height:1.35;text-shadow:0 2px 8px #000;color:#fff;pointer-events:none');
  const skip = el('div', 'position:fixed;right:14px;top:max(14px,env(safe-area-inset-top));z-index:15;padding:8px 16px;border-radius:999px;background:#0008;border:1px solid #fff6;color:#fff;font-size:14px;display:none;cursor:pointer'); skip.textContent = 'Überspringen';
  const st = { on: false, t: 0, cab: null, curve: null, shakeFx: 0, lastCap: -1, alarm: 0, spoken: new Set() };
  const D = 24;   // Dauer des Flugs bis zum Aufprall (s)
  // Erzaehler-Aufnahme /audio/vo/crash.mp3: der Film richtet sich nach der Aufnahme (Zeitverzerrung a -> Filmzeit t)
  let hasCrash = false; try { fetch('/audio/vo/index.json').then(r => r.json()).then(l => { hasCrash = l.includes('crash'); }).catch(() => { }); } catch (_) { }
  const WARP = [[0, 0], [8.3, 6.2], [10.9, 8], [15.1, 11], [19.98, 14.2], [23.1, 16.6], [24.5, 18.8], [27.2, 21.2], [30.9, 24], [36.4, 25.7]];
  const warp = (a) => { for (let i = 1; i < WARP.length; i++) if (a <= WARP[i][0]) { const p = WARP[i - 1], q = WARP[i]; return p[1] + (q[1] - p[1]) * (a - p[0]) / (q[0] - p[0]); } return WARP[WARP.length - 1][1] + (a - WARP[WARP.length - 1][0]); };
  const NARR = [[0, 'It was a quiet flight over Tongariro National Park…', 'Es war ein ruhiger Flug über den Tongariro-Nationalpark…'], [3.65, 'The pilot asked everyone to look to the left.', 'Der Pilot bat alle, nach links zu schauen.'], [6.55, 'And then somebody cried: Look! The volcano… it is smoking!', 'Und dann rief jemand: Seht! Der Vulkan… er raucht!'], [10.87, 'Ngāuruhoe was erupting. The pilot turned the plane away… but ash is a hungry wind.', 'Ngāuruhoe brach aus. Der Pilot drehte ab… doch Asche ist ein hungriger Wind.'], [17.1, 'It does not care how well an engine is built.', 'Es kümmert sie nicht, wie gut ein Triebwerk gebaut ist.'], [19.98, 'Ash in both engines! The plane was losing power!', 'Asche in beiden Triebwerken! Das Flugzeug verlor Leistung!'], [23.1, 'Masks on, everybody! Brace, brace, brace!', 'Masken auf, alle! Festhalten!'], [27.18, 'They fell… slowly at first… and then all at once.', 'Sie fielen… erst langsam… und dann auf einmal.'], [31.45, 'Nobody meant it… The mountain is only what it is.', 'Niemand wollte es… Der Berg ist nur, was er ist.']];
  const CAPS = [
    [.3, 'Do you hear me, small ones? I woke early tonight.', 'Hört ihr mich, ihr Kleinen? Ich bin heute früh erwacht.', 'NGĀURUHOE', .72, .8],
    [3.0, 'Ladies and gentlemen, we are now over Tongariro National Park. Please look to your left.', 'Meine Damen und Herren, wir fliegen über den Tongariro-Nationalpark. Bitte schaut nach links.', 'PILOT', .8, 1],
    [6.2, 'Look! The volcano... it is smoking!', 'Seht! Der Vulkan... er raucht!', 'PASSENGER', 1.25, 1.05],
    [8.0, 'Ngāuruhoe is erupting. Everyone stay calm, we are turning away.', 'Ngāuruhoe bricht aus. Bleibt ruhig, wir drehen ab.', 'PILOT', .8, 1],
    [11.0, 'Ash is a hungry wind. It does not care how well an engine is built.', 'Asche ist ein hungriger Wind. Es kümmert sie nicht, wie gut ein Triebwerk gebaut ist.', 'NGĀURUHOE', .72, .8],
    [14.2, 'Mayday, mayday! Ash in both engines! We are losing power!', 'Mayday, Mayday! Asche in beiden Triebwerken! Wir verlieren Leistung!', 'PILOT', .8, 1.15],
    [16.6, 'Masks on! Everybody, masks on!', 'Masken auf! Alle, Masken auf!', 'CREW', 1.2, 1.1],
    [18.8, 'Brace, brace, brace! Heads down!', 'Festhalten! Köpfe runter!', 'PILOT', .8, 1.2],
    [21.2, 'You fell, slowly at first, and then all at once. I did not mean it. I am only what I am.', 'Ihr fielt, erst langsam, dann auf einmal. Ich wollte es nicht. Ich bin nur, was ich bin.', 'NGĀURUHOE', .72, .8],
    [24.2, '', '', '', 1, 1],
  ];
  const speak = (t, pitch = 1, rate = .95) => { try { const u = new SpeechSynthesisUtterance(t); u.lang = 'en-GB'; u.rate = rate; u.pitch = pitch; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (_) { } };
  const noise = (dur, gain, f = 800, lp = true) => { try { const ac = sound.ac; if (!ac || !sound.noiseBuf) return; const s = ac.createBufferSource(); s.buffer = sound.noiseBuf; const fl = ac.createBiquadFilter(); fl.type = lp ? 'lowpass' : 'highpass'; fl.frequency.value = f; const g = ac.createGain(); g.gain.value = gain; g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + dur); s.connect(fl); fl.connect(g); g.connect(ac.destination); s.start(0, Math.random()); s.stop(ac.currentTime + dur); } catch (_) { } };
  const beep = (f, d, g = .12) => { try { const ac = sound.ac; if (!ac) return; const o = ac.createOscillator(), gn = ac.createGain(); o.type = 'square'; o.frequency.value = f; gn.gain.value = g; gn.gain.exponentialRampToValueAtTime(.001, ac.currentTime + d); o.connect(gn); gn.connect(ac.destination); o.start(); o.stop(ac.currentTime + d); } catch (_) { } };

  const back = [Math.sin(CRASH.H), Math.cos(CRASH.H)], gy = heightAt(CRASH.x, CRASH.z);
  const pts = [[760, 2800, 2400], [560, 2650, 1700], [330, 2300, 1000], [CRASH.x + back[0] * 900, gy + 860, CRASH.z + back[1] * 900], [CRASH.x + back[0] * 380, gy + 330, CRASH.z + back[1] * 380], [CRASH.x + back[0] * 110, gy + 55, CRASH.z + back[1] * 110], [CRASH.x + back[0] * 8, gy + 3.5, CRASH.z + back[1] * 8]].map(p => new THREE.Vector3(...p));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');

  function play() {
    if (st.on) return; st.on = true; st.t = 0; st.spoken.clear(); st.vo = false; st.a = 0; st.aOn = false; st.wait = 0;
    if (hasCrash) { try { const au = new Audio('/audio/vo/crash.mp3'); st.audio = au; st.vo = true; au.onplaying = () => { st.aOn = true; }; au.onerror = () => { st.vo = false; st.audio = null; }; const pr = au.play(); pr && pr.catch && pr.catch(() => { st.vo = false; st.audio = null; }); } catch (_) { st.vo = false; } }
    const row = spawnRow(); player.x = row.x; player.z = row.z; player.yaw = row.yaw; player.mode = 'intro'; player.pitch = 0;
    const names = [{ color: 0xe4572e }, ...net.roster.filter(p => p.id !== net.id).map(p => ({ color: new THREE.Color(p.color).getHex() }))];
    st.cab = cabin(names); st.cab.frustumCulled = false; scene.add(st.cab); skip.style.display = 'none'; skip.onclick = () => finish(true);   // Absturz-Intro nicht ueberspringbar
    black.style.transition = 'none'; black.style.opacity = 0; eruptU.value = 0;
  }
  function finish(manual) {
    if (!st.on) return; st.on = false;
    speechSynthesis && speechSynthesis.cancel && speechSynthesis.cancel(); try { st.audio && st.audio.pause(); } catch (_) { } st.audio = null; st.vo = false; scene.remove(st.cab); st.cab = null; skip.style.display = 'none'; cap.textContent = '';
    const row = spawnRow(); player.x = row.x; player.z = row.z; player.yaw = row.yaw; player.pitch = 0; player.y = heightAt(row.x, row.z) + player.eye; player.camY = player.y; player.mode = 'walk'; player.view = null; player.camQuat = null;
    if (manual) eruptU.value = Math.max(eruptU.value, 12);
    black.style.transition = 'opacity 2.4s'; black.style.opacity = 0; tint.style.opacity = 0; flashEl.style.opacity = 0; if (sky) { sky.fogDensity.value = .00022 * 2.2; cloud.value = .3; }
    onDone && onDone(row);
  }
  const jit = (t, f, a) => (Math.sin(t * f * 6.28) * .6 + Math.sin(t * f * 15.3 + 2) * .4) * a;
  const tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler(), tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3();
  function update(dt, now) {
    if (!st.on) return;
    if (st.vo) { const au = st.audio; if (st.aOn && au && !au.ended) st.a = au.currentTime; else if (st.aOn || (st.wait += dt) > 3) st.a += dt; st.t = warp(st.a); } else st.t += dt;
    eruptU.value = Math.min(14, Math.max(0, st.t - 3)); const t = st.t, g = st.cab;
    // Flugbahn: langsam, dann steiler Sinkflug
    const u = Math.min(1, ease(0, D, t) * .5 + (t / D) * .5), pos = curve.getPointAt(u), tan = curve.getTangentAt(u);
    const shake = t < 3 ? .01 : t < 8 ? lerp(.02, .05, ease(3, 8, t)) : t < 14 ? lerp(.05, .12, ease(8, 14, t)) : t < D - 1 ? lerp(.12, .25, ease(14, D - 1, t)) : .7;
    g.position.copy(pos); tmpV.copy(pos).sub(tan); g.up.set(0, 1, 0); g.lookAt(tmpV);
    g.rotateZ(jit(t, .55, shake * 1.6) + (t > 8 ? -.1 * ease(8, 14, t) : 0) + (t > 15 ? jit(t, .9, .35 * ease(15, D, t)) : 0)); g.rotateX(jit(t, .43, shake * .8));
    // Wolke, Alarm, Licht
    if (t > 3) { tint.style.opacity = Math.min(.85, ease(3, 12, t) * .85); if (sky) { sky.fogDensity.value = .00022 * (1 + ease(3, 16, t) * 6); cloud.value = .1 + ease(3, 14, t) * .4; } }
    if (t > 3 && t < 3.6) flashEl.style.opacity = (1 - (t - 3) / .6) * .55; else if (t > 3.6 && t < D) flashEl.style.opacity = Math.max(0, flashEl.style.opacity - dt * 2.5);
    if (t > 6.5 && Math.random() < dt * .6) { flashEl.style.background = '#ffe8c8'; flashEl.style.opacity = .35; }
    const ud = g.userData;
    ud.lightMat.emissive.setScalar(t > 8 && Math.sin(t * 17) > .4 ? .12 : 1.0); ud.lightMat.color.setScalar(t > 8 && Math.sin(t * 17) > .4 ? .2 : 1.0);
    ud.tip.visible = Math.sin(t * 6) > 0; ud.flame.visible = t > 10; if (ud.flame.visible) ud.flame.scale.set(1, .8 + Math.random() * .6, 1);
    ud.masks.forEach((m, i) => { const k = ease(9.4 + i * .06, 10.2 + i * .06, t); m.position.y = lerp(1.6, .55, k) + Math.sin(t * 9 + i) * .03 * k; m.visible = t > 9.3; });
    ud.people.forEach((pp, i) => { pp.p.rotation.z = t > 8.5 ? Math.sin(t * 11 + i * 2) * .06 * (1 + shake * 6) : 0; if (t > 15 && i < 10) { pp.h.position.y = lerp(.3, .05, ease(15, 16, t)); pp.h.position.z = lerp(0, -.15, ease(15, 16, t)); } });
    // Alarm / Dröhnen
    st.alarm -= dt; if (t > 8.5 && st.alarm <= 0 && t < D) { st.alarm = .55; beep(880, .25); setTimeout(() => beep(660, .25), 280); }
    if (t > 3.1 && !st.spoken.has('r')) { st.spoken.add('r'); noise(6, .35, 120); }
    if (t > 9 && !st.spoken.has('r2')) { st.spoken.add('r2'); noise(5, .3, 200); }
    // Kamera: Fensterplatz links, Blick folgt den Ereignissen
    g.updateMatrixWorld(true); const ng = info.places.ngauruhoe; tmpV.set(ng.x, heightAt(ng.x, ng.z) + 700, ng.z); const lv = g.worldToLocal(tmpV.clone()), side = lv.x < 0 ? -1 : 1;
    const toNG = Math.atan2(-lv.x, -lv.z), nHor = Math.hypot(lv.x, lv.z), toNGp = Math.atan2(lv.y, nHor);
    const wy = (side < 0 ? 1 : -1) * 1.38, yaw = t < 2 ? lerp(.45 * -side, wy, ease(0, 2, t)) * .5 : t < 4.2 ? lerp(wy * .5, toNG, ease(2, 4.2, t)) : t < 9 ? toNG + Math.sin(t * .7) * .05 : t < 12 ? lerp(toNG, -.3, ease(9, 11.5, t)) : t < 15 ? -.3 + Math.sin(t * 1.3) * .35 : lerp(-.2, 0, ease(15, 17, t));
    const pitch = t < 4.2 ? lerp(0, toNGp * .8, ease(2, 4.2, t)) : t < 9 ? toNGp * .8 : t < 15 ? lerp(toNGp * .8, 0, ease(9, 12, t)) + Math.sin(t * .5) * .03 : lerp(0, -.45, ease(15, 16.5, t));
    tmpE.set(pitch + jit(t + 3, 1.7, shake * .5), yaw + jit(t + 8, 1.3, shake * .6), jit(t + 1, 2.1, shake * .5), 'YXZ'); tmpQ.setFromEuler(tmpE);
    const eye = new THREE.Vector3(1.2 * side, .38 - (t > 15 ? .12 * ease(15, 16, t) : 0), .5); g.updateMatrixWorld(true); const wp = eye.applyMatrix4(g.matrixWorld);
    player.view = { x: wp.x, y: wp.y, z: wp.z }; player.camQuat = g.quaternion.clone().multiply(tmpQ); player.yaw = yaw; player.pitch = pitch;
    // Untertitel
    if (st.vo) { let ni = -1; for (let i = 0; i < NARR.length; i++) if (st.a >= NARR[i][0]) ni = i; if (st.a > 35.2) ni = -1; if (ni !== st.lastCap) { st.lastCap = ni; const c = NARR[ni]; cap.innerHTML = c ? `<div style="font-size:12px;letter-spacing:.14em;color:#f0a860;margin-bottom:2px">NARRATOR</div>${c[1]}<div style="font-size:14px;opacity:.7;margin-top:2px">${c[2]}</div>` : ''; } }
    let ci = -1; if (!st.vo) for (let i = 0; i < CAPS.length; i++) if (t >= CAPS[i][0]) ci = i;
    if (!st.vo && ci !== st.lastCap) { st.lastCap = ci; const c = CAPS[ci]; cap.innerHTML = c && c[1] ? `<div style="font-size:12px;letter-spacing:.14em;color:#f0a860;margin-bottom:2px">${c[3]}</div>${c[1]}<div style="font-size:14px;opacity:.7;margin-top:2px">${c[2]}</div>` : ''; if (c && c[1]) speak(c[1], c[4], c[5]); }
    // Aufprall
    if (t >= D - .15 && !st.spoken.has('crash')) { st.spoken.add('crash'); noise(3.5, .9, 400); noise(1.2, .8, 2500, false); flashEl.style.background = '#fff'; flashEl.style.opacity = 1; black.style.transition = 'opacity .5s'; black.style.opacity = 1; }
    else if (st.spoken.has('crash')) flashEl.style.opacity = Math.max(0, flashEl.style.opacity - dt * 1.1);   // nach dem Aufprall: weisser Blitz blendet in Schwarz ueber
    if (t > D + 1.6) finish(false);
  }
  return { play, finish, update, get active() { return st.on; }, spawn: spawnRow };
}
