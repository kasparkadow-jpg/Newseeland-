// Tongariro Ranger Track — WebGPU
import * as THREE from 'three/webgpu';
import { pass, uv, vec2, vec3, float, uniform, max, min, length, smoothstep, luminance, interleavedGradientNoise, screenCoordinate, exp, abs, atan, cos, sin, pow, mix, clamp } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { loadWorld, W, heightAt, inLake } from './world.js';
import { makeSky, updateSun, timeU, sun, setSkyQuality, cloudCover } from './sky.js';
import { createTerrain, terrainQ } from './terrain.js';
import { createWater } from './water.js';
import { createFalls } from './falls.js';
import { createScenery, createTrail } from './scenery.js';
import { createForest } from './forest.js';
import { createFish } from './fish.js';
import { createGame } from './game.js';
import { createIntro, eruptU } from './intro.js';
import { spawnRow } from './wreck.js';
import { createScanned } from './scan.js';
import { Flora, floraQ } from './flora.js';
import { createProps } from './props.js';
import { createSteam } from './steam.js';
import { createBirds } from './birds.js';
import { createDust } from './dust.js';
import { Player } from './player.js';
import { Net } from './net.js';
import { Sound } from './audio.js';
import { makeGravelTextures } from './textures.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const TEST = params.has('test') || params.get('loop') === '0';
const diag = $('diag');
const say = window.__say = (t) => { diag.style.display = 'block'; diag.textContent += (typeof t === 'string' ? t : (t && (t.stack || t.message)) || String(t)) + '\n'; console.log(t); };
addEventListener('error', e => { if (!e.filename && !e.lineno) { console.warn('Script error (ohne Details)', e.message); return; } say('Fehler: ' + e.message + ' (' + (e.filename || '').split('/').pop() + ':' + e.lineno + ')'); });
addEventListener('unhandledrejection', e => say('Fehler: ' + (e.reason && (e.reason.stack || e.reason.message) || (e.reason && e.reason.type ? 'Ereignis ' + e.reason.type + ' bei ' + ((e.reason.target && (e.reason.target.src || e.reason.target.tagName)) || '?') : e.reason))));
const touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
const prog = { t: performance.now(), txt: 'Start', done: false };
const dev = () => (navigator.userAgent.match(/(iPad|iPhone|Android|Windows|Mac OS X|Linux)[^;)]*/) || ['Gerät'])[0];
const showLoadErr = (msg) => { const e = $('loaderr'); if (!e || prog.done) return; e.style.display = 'block'; e.querySelector('p').textContent = msg + ' (' + dev() + ', zuletzt: ' + prog.txt + ')'; };
const setBar = (f, txt) => { prog.t = performance.now(); if (txt) prog.txt = txt; const b = document.querySelector('#bar i'); if (b) b.style.width = Math.round(f * 100) + '%'; if (txt) $('status').textContent = txt; };
const unlockSpeech = () => { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.getVoices(); speechSynthesis.speak(u); speechSynthesis.resume(); } catch (_) { } };
addEventListener('pointerdown', unlockSpeech, { once: true }); addEventListener('touchend', unlockSpeech, { once: true }); addEventListener('keydown', unlockSpeech, { once: true });
const describe = (e) => { try { if (e && e.message) return e.message; if (typeof Event !== 'undefined' && e instanceof Event) { const t = e.target || {}; return 'Ereignis ' + e.type + ' bei ' + (t.src || t.href || t.tagName || '?'); } return String(e); } catch (_) { return 'unbekannt'; } };
const pause = () => new Promise(r => setTimeout(r, 20));
setInterval(() => { if (!prog.done && performance.now() - prog.t > 25000) showLoadErr('Das Laden hängt'); }, 3000);
addEventListener('DOMContentLoaded', () => { const r = $('relo'), l = $('lite'); if (r) r.onclick = () => location.reload(); if (l) l.onclick = () => { try { localStorage.setItem('lite', '1'); } catch (_) { } const u = new URL(location.href); u.searchParams.set('q', '0'); location.href = u.toString(); }; });

const TIERS = [
  { name: 'Schnell', pr: .7, steps: 10, grow: 1.9, oct: 3, dens: .3, far: .55, bloom: false, rays: 0 },
  { name: 'Mittel', pr: 1.0, steps: 16, grow: 1.5, oct: 4, dens: .6, far: .8, bloom: true, rays: 10 },
  { name: 'Hoch', pr: Math.min(devicePixelRatio || 1, 1.75), steps: 24, grow: 1.3, oct: 5, dens: 1, far: 1, bloom: true, rays: 18 },
];

fetch('/version', { cache: 'no-store' }).then(r => r.json()).then(j => { const e = $('ver'); if (e) e.textContent = 'Version ' + j.v + ' · Server seit ' + j.since; }).catch(() => { });
async function boot() {
  setBar(.03, 'WebGPU wird gestartet …');
  if (!navigator.gpu) throw new Error('NO_WEBGPU');
  const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = +(params.get('exp') || 1.0);
  document.body.prepend(renderer.domElement);
  try { await Promise.race([renderer.init(), new Promise((_, rj) => setTimeout(() => rj(new Error('INIT_TIMEOUT')), 25000))]); } catch (e) { if (e && e.message === 'INIT_TIMEOUT') { showLoadErr('Die Grafik startet nicht'); throw e; } throw new Error('NO_WEBGPU'); }   // kein Adapter -> klassische Version
  if (!renderer.backend.isWebGPUBackend) throw new Error('NO_WEBGPU');
  // Sicherung: meldet die GPU Fehler (z. B. Shader), den Rückfall deutlich anbieten
  const showFallback = () => {
    if ($('fallback') || TEST) return; const d = document.createElement('div'); d.id = 'fallback';
    d.style.cssText = 'position:fixed;left:50%;top:42%;transform:translate(-50%,-50%);z-index:20;background:#000d;padding:20px 24px;border-radius:14px;text-align:center;max-width:80vw';
    d.innerHTML = 'Die neue Grafik läuft auf diesem Gerät nicht richtig.<br><a href="/classic.html" style="color:#f0a860;font-weight:650;font-size:18px;display:inline-block;margin-top:10px">Klassische Version starten</a>'; document.body.appendChild(d);
  };
  try { renderer.backend.device.lost.then(info => { say('GPU-Gerät verloren: ' + info.reason + ' – ' + String(info.message).slice(0, 300)); showFallback(); }); } catch (_) { }
  try { renderer.backend.device.addEventListener('uncapturederror', e => { say('GPU-Fehler: ' + String((e.error && e.error.message) || e).slice(0, 400)); showFallback(); }); } catch (_) { }

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, .3, 40000);
  camera.rotation.order = 'YXZ';

  setBar(.08, 'Gelände wird geladen …');
  const data = await loadWorld(f => setBar(.08 + f * .4));
  setBar(.46, 'Gestein wird geformt …'); await new Promise(r => setTimeout(r, 0));
  { let t; try { t = await new THREE.TextureLoader().loadAsync('/models/aerial_rocks_01_diff.jpg'); } catch (e) { say('Felstextur fehlt: ' + describe(e)); t = new THREE.DataTexture(new Uint8Array([130, 105, 92, 255]), 1, 1); t.needsUpdate = true; } t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; data.cliffTex = t; }
  data.gravel = makeGravelTextures(touch ? 512 : 1024);
  setBar(.5, 'Himmel und Licht …');
  updateSun(+(params.get('sunel') || 9), +(params.get('sunaz') || -62));
  let QL = params.has('q') ? +params.get('q') : ((() => { try { return localStorage.getItem('lite') === '1'; } catch (_) { return false; } })() ? 0 : touch ? 1 : 2), qLocked = params.has('q');
  const T0 = TIERS[QL];
  terrainQ.shadowSteps = T0.steps; terrainQ.shadowGrow = T0.grow; floraQ.density = T0.dens; floraQ.far = T0.far; setSkyQuality(QL);
  await pause(); setBar(.52, 'Himmel wird gemalt …');
  const sky = makeSky(scene, T0.oct);
  await pause(); setBar(.54, 'Berge werden aufgebaut …');
  const terrain = createTerrain(scene, data);
  await pause(); setBar(.57, 'Wasser und Wasserfall …');
  createWater(scene, data.info, data.heightTex);
  createFalls(scene, data.info, data.heightTex);
  createScanned(scene, data.info, T0.dens > .5 ? 1 : .5).then(r => console.log('Scans', JSON.stringify(r))).catch(e => console.warn('Scans fehlgeschlagen', e));
  const fishUpdate = params.has("nofish") ? (() => { }) : createFish(scene, data.info);
  createScenery(scene, data.info);
  console.log('Wald', JSON.stringify(createForest(scene, data.info)));
  await pause(); setBar(.6, 'Wald und Pflanzen …');
  const flora = new Flora(scene);
  // Lichter für normale Materialien (Schilder, Figuren)
  const sunLight = new THREE.DirectionalLight(0xffffff, 3.2); scene.add(sunLight, sunLight.target);
  scene.add(new THREE.HemisphereLight(0x8f88c8, 0x6b4a3a, 1.1));
  const syncSun = () => { sunLight.color.copy(sun.col); };
  syncSun();
  setBar(.6, 'Wege und Schilder …');
  createProps(scene, data.info);
  createSteam(scene, data.info);
  const birds = createBirds(scene, data.info);
  createDust(scene, touch ? 220 : 420);

  await pause(); setBar(.7, 'Spieler und Geräusche …');
  const player = new Player(renderer.domElement);
  const SPAWN = spawnRow();   // vor dem Flugzeugwrack
  player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
  const at = (params.get('at') || '').split(',').map(Number);
  if (at.length >= 2 && at.every(Number.isFinite)) { player.spawn(at[0], at[1], at.length > 2 ? at[2] : SPAWN.yaw); if (at.length > 3) player.pitch = at[3]; }
  const sound = new Sound(); player.onStep = (run) => sound.step(run);
  let spawnDone = false;
  const net = new Net(scene, () => player, null);
  let renderLobby = () => { }, loaded = false;
  net.onRoster = () => {
    renderLobby();
    if (net.full) $('roster').textContent = 'Server voll (5/5) – Einzelspieler';
    else if (!net.ws || net.ws.readyState !== 1) $('roster').textContent = location.protocol === 'file:' ? '' : 'Verbinde …';
    else $('roster').innerHTML = net.roster.map(p => `<span style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;background:${p.color}"></span> ${p.name.replace(/[<>&]/g, '')}${p.id === net.id ? ' (du)' : ''}`).join('<br>');
    if (net.id >= 0 && !spawnDone && !params.has('at')) { spawnDone = true; player.x += Math.cos(SPAWN.yaw) * net.id * 2.2; player.z += -Math.sin(SPAWN.yaw) * net.id * 2.2; }
  };

  const _sv = new THREE.Vector3(), _fw = new THREE.Vector3();
  function updateSunUV() {
    camera.updateMatrixWorld(); camera.getWorldDirection(_fw); const facing = _fw.dot(sun.dir);
    _sv.copy(camera.position).addScaledVector(sun.dir, 20000).project(camera);
    sunUV.value.set(_sv.x * .5 + .5, _sv.y * .5 + .5); sunW.value = Math.max(0, Math.min(1, (facing - .05) / .45));
    // Sonne vom Gelände verdeckt? (Strahl über das Höhenfeld), weich übergeblendet
    let occ = 1; { const cp = camera.position; let d = 12; for (let i = 0; i < 46 && d < 7000; i++) { const x = cp.x + sun.dir.x * d, y = cp.y + sun.dir.y * d, z = cp.z + sun.dir.z * d; const gap = y - heightAt(x, z); if (gap < 0) { occ = 0; break; } occ = Math.min(occ, gap / (d * .03 + 4)); d *= 1.12; } }
    sunVis.value += (Math.max(0, Math.min(1, occ)) * sunW.value - sunVis.value) * .12;
    aspectU.value = camera.aspect; flareT.value = performance.now() / 1000;
  }
  // ---------- Qualität ----------
  const post = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  // Lichtstrahlen: helle Bildpunkte (Sonne, Wolkenränder) werden radial zur Sonne verschmiert -> Strahlen durch Wolkenlücken
  const sunUV = uniform(new THREE.Vector2(.5, .5)), sunW = uniform(0), sunVis = uniform(0), aspectU = uniform(1.6), flareT = uniform(0), thermalU = uniform(0), uwU = uniform(0), uwDepthU = uniform(0);
  const team = createGame({ scene, camera, player, net, info: data.info, $, sound, thermalU, sky, cloud: cloudCover, dom: renderer.domElement }); window.__team = team; window.__net = net; window.__player = player; window.__cam = camera;
  const intro = createIntro({ scene, camera, player, net, info: data.info, sound, sky, cloud: cloudCover, onDone: () => { team.setStarted(true); } }); window.__intro = intro; window.__player = player; window.__cam = camera;
  function raysNode(N) {
    const toSun = sunUV.sub(uv()), jit = interleavedGradientNoise(screenCoordinate);
    let acc = vec3(0, 0, 0);
    for (let i = 0; i < N; i++) {
      const t = float(i).add(jit).div(N), smp = scenePassColor.sample(uv().add(toSun.mul(t.mul(.94)))).rgb;
      acc = acc.add(smp.mul(min(max(luminance(smp).sub(2.6), 0.0), 1.6)).mul(float(1).sub(t).mul(.8).add(.2)));
    }
    return acc.div(N).mul(vec3(1.0, .74, .46)).mul(sunW).mul(float(1).sub(smoothstep(.0, 1.3, length(toSun))).mul(.85).add(.15)).mul(.4);
  }
  // Linsenreflexe wie bei einer Kamera: Geister (Sechsecke/Kreise) entlang der Achse, Halo-Ring, Streifen, Sternstrahlen, warmer Schleier
  function flareNode() {
    const asp = aspectU, p = uv().sub(.5).mul(vec2(asp, 1.0)), sp = sunUV.sub(.5).mul(vec2(asp, 1.0)), q = p.sub(sp), d0 = length(q);
    const sLen = length(sp), w = sunVis.mul(smoothstep(1.7, .25, sLen)), warm = vec3(1.0, .72, .38);
    const hex = (v) => max(abs(v.x).mul(.866).add(abs(v.y).mul(.5)), abs(v.y));
    let f = vec3(0, 0, 0);
    // Schleier (Glow) und weicher Kern
    f = f.add(warm.mul(exp(d0.mul(-3.2)).mul(.05).add(exp(d0.mul(-11.0)).mul(.1)).add(exp(d0.mul(-48.0)).mul(.55))));
    // horizontaler anamorpher Streifen und Sternstrahlen
    f = f.add(vec3(.55, .7, 1.0).mul(exp(abs(q.y).mul(-85.0)).mul(exp(abs(q.x).mul(-1.7))).mul(.22)));
    const ang = atan(q.y, q.x), rays = pow(max(cos(ang.mul(7.0).add(.5)), 0.0), 30.0).mul(.55).add(pow(max(cos(ang.mul(4.0).add(1.3)), 0.0), 60.0).mul(.45));
    f = f.add(warm.mul(rays).mul(exp(d0.mul(-5.5))).mul(.55));
    // Halo-Ring (leichter Regenbogen)
    const rr = abs(d0.sub(.3)), ring = smoothstep(.022, .0, rr), rb = mix(vec3(1.0, .5, .3), vec3(.4, .6, 1.0), clamp(d0.sub(.27).mul(26.0), 0.0, 1.0));
    f = f.add(rb.mul(ring).mul(.2));
    // Geister
    const ghost = (k, sz, col, hexa, a) => {
      const c = sp.mul(k), g = p.sub(c), shape = hexa ? hex(g.div(sz)) : length(g).div(sz);
      const body = smoothstep(1.0, .55, shape), edge = smoothstep(.55, 1.0, shape).mul(smoothstep(1.2, .95, shape));
      return col.mul(body.mul(.35).add(edge.mul(.9))).mul(a);
    };
    f = f.add(ghost(-.45, .055, vec3(.35, .9, .8), true, .6));
    f = f.add(ghost(-.9, .1, vec3(.95, .45, .75), false, .4));
    f = f.add(ghost(.5, .04, vec3(1.0, .8, .3), true, .7));
    f = f.add(ghost(-1.5, .16, vec3(.4, .55, 1.0), true, .3));
    f = f.add(ghost(1.4, .07, vec3(.5, 1.0, .5), false, .35));
    f = f.add(ghost(-2.1, .05, vec3(1.0, .6, .3), true, .45));
    f = f.add(ghost(.2, .03, vec3(1.0, .95, .8), false, .5));
    const shimmer = float(.93).add(sin(flareT.mul(1.7)).mul(.04)).add(sin(flareT.mul(4.3)).mul(.03));
    return f.mul(w).mul(shimmer).mul(.8);
  }
  function buildPost(withBloom, rayN = 0) {
    let o = scenePassColor;
    if (withBloom) o = o.add(bloom(scenePassColor, .3, .7, .9));
    if (rayN > 0) o = o.add(raysNode(rayN));
    o = o.add(flareNode().mul(float(1).sub(uwU)));
    // Unter Wasser: blaugrüner Schleier, mit der Tiefe dunkler, leichtes Wabern am Bildrand
    const uwTint = vec3(.02, .22, .28).mul(float(1).sub(clamp(uwDepthU.mul(.06), 0.0, .8)));
    const uwDist = scenePass.getViewZNode().negate(), uwFog = clamp(float(1).sub(exp(uwDist.mul(-.12))), .15, 1.0);
    o = mix(o, uwTint.add(o.mul(float(1).sub(uwFog).mul(.8).add(.1))), uwU.mul(uwFog.mul(.85).add(.15)));
    post.outputNode = o; post.needsUpdate = true;
  }
  const applyTier = (l) => {
    QL = l; const T = TIERS[l];
    terrainQ.shadowSteps = T.steps; terrainQ.shadowGrow = T.grow; floraQ.density = T.dens; floraQ.far = T.far; setSkyQuality(l);
    renderer.setPixelRatio(T.pr); renderer.setSize(innerWidth, innerHeight);
    terrain.rebuild(); sky.rebuild(T.oct); flora.clear(); buildPost(T.bloom, T.rays);
    $('qual').textContent = 'Qualität: ' + T.name + fpsTxt;
  };
  let fpsTxt = '';
  renderer.setPixelRatio(T0.pr); renderer.setSize(innerWidth, innerHeight); buildPost(T0.bloom, T0.rays);
  $('qual').textContent = 'Qualität: ' + T0.name;
  $('qual').addEventListener('click', e => { e.stopPropagation(); qLocked = true; applyTier((QL + 2) % 3); });
  addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
  $('hint').textContent = touch ? 'Links ziehen: gehen · rechts ziehen: umsehen' : 'WASD gehen · Shift rennen · Maus: umsehen (zum Fangen klicken)';

  // ---------- Orte ----------
  const PLACES = [['Emerald Lakes', 430, -240, 170], ['Red Crater', 170, -225, 240], ['Central Crater', 950, -430, 480], ['Blue Lake', 1450, -780, 380], ['South Crater', -380, -110, 420], ['Mount Ngāuruhoe', -100, 1500, 1100], ['Mangatepopo Valley', -2500, 800, 800], ['Ketetahi', 2300, -1550, 600], ['Mount Tongariro', 80, -1250, 900], ['Mount Ruapehu', -1300, 3500, 1700]];
  let lastPlace = '', placeT = 0;

  // ---------- Warmlaufen ----------
  setBar(.72, 'Pflanzen werden gepflanzt …');
  terrain.update(camera.position);
  for (let k = 0; k < 40; k++) { camera.position.set(player.x, player.y, player.z); flora.update(camera.position, 24); if (k % 8 === 0) { await new Promise(r => setTimeout(r, 0)); setBar(.72 + k / 40 * .2); } }
  setBar(1); prog.done = true; { const le = $('loaderr'); if (le) le.style.display = 'none'; } $('status').textContent = ''; loaded = true; renderLobby();

  // ---------- Schleife ----------
  const offscreenRT = params.has('offscreen') ? new THREE.RenderTarget(innerWidth, innerHeight, { type: THREE.UnsignedByteType, depthBuffer: true }) : null;   // nur für Tests ohne Bildschirm
  let last = performance.now(), fc = 0, ft = 0;
  function frame(now) {
    const dt = Math.min((now - last) / 1000, .05); last = now; timeU.value = now / 1000;
    if (started || TEST) player.update(dt);
    intro.update(dt, now); team.upd(dt, now);
    { const v = player.view; camera.position.set(v ? v.x : player.x, v ? v.y : (player.camY || player.y), v ? v.z : player.z); } camera.rotation.set(player.pitch, player.yaw, 0); if (player.camQuat) camera.quaternion.copy(player.camQuat);
    sky.dome.position.copy(camera.position); terrain.update(camera.position); flora.update(camera.position, 2);
    updateSunUV();
    uwU.value += ((player.underwater ? 1 : 0) - uwU.value) * Math.min(1, dt * 7); uwDepthU.value = player.underwater ? player.waterLevel - player.camY : 0;
    fishUpdate(now / 1000);
    birds.update(now / 1000, dt);
    sunLight.position.copy(camera.position).addScaledVector(sun.dir, 300); sunLight.target.position.copy(camera.position);
    net.update(dt, { x: player.x, y: player.y, z: player.z, yaw: player.yaw, pitch: player.pitch });
    // Ton und Ortsname
    let nearLake = 0; for (const p of data.info.pools) nearLake = Math.max(nearLake, 1 - Math.min(1, Math.hypot(player.x - p.x, player.z - p.z) / 90)); sound.update(nearLake);
    let best = null, bd = 1e9; for (const [n, x, z, r] of PLACES) { const d = Math.hypot(player.x - x, player.z - z); if (d < r && d < bd) { bd = d; best = n; } }
    if (best && best !== lastPlace) { lastPlace = best; $('place').textContent = best; $('place').style.opacity = 1; placeT = now; } else if (!best) lastPlace = '';
    if ($('place').style.opacity === '1' && now - placeT > 4500) $('place').style.opacity = 0;
    if (offscreenRT) { renderer.setRenderTarget(offscreenRT); post.render(); renderer.setRenderTarget(null); } else post.render();
    // FPS / Auto-Qualität
    fc++; if (now - ft > 2500) { const fps = fc * 1000 / (now - ft); fc = 0; ft = now; fpsTxt = ' · ' + Math.round(fps) + ' fps'; $('qual').textContent = 'Qualität: ' + TIERS[QL].name + fpsTxt; window.__fps = fps; if (started && !qLocked && fps < 24 && QL > 0) applyTier(QL - 1); }
    if (!TEST || params.get('loop') !== '0') requestAnimationFrame(frame);
  }

  // ---------- Start: gemeinsame Lobby, alle starten gleichzeitig ----------
  let started = false;
  const nameIn = $('name'); try { nameIn.value = net.name || ''; } catch (_) { }
  nameIn.addEventListener('click', e => e.stopPropagation()); nameIn.addEventListener('keydown', e => e.stopPropagation());
  const lob = { ready: false, snd: false };
  const esc = (t) => String(t).replace(/[<>&"]/g, '');
  const online = () => net.ws && net.ws.readyState === 1 && net.id >= 0;
  const begin = () => {
    if (started) return; started = true; net.setName(nameIn.value.trim().slice(0, 16)); if (!lob.snd) { lob.snd = true; sound.start(); }
    const gp = net.G && net.G.phase, late = gp === 'play';
    if (params.has('nointro') || params.has('at') || late) { eruptU.value = 14; team.setStarted(true); } else intro.play();
    $('start').style.opacity = 0; setTimeout(() => $('start').remove(), 1400); setTimeout(() => { $('hint').style.opacity = 0; }, 9000);
    try { if (!touch) renderer.domElement.requestPointerLock(); } catch (_) { }
    last = performance.now(); ft = last; fc = 0;
  };
  const ROLE_UI = [{ id: 'driver', ic: '🚗', de: 'Fahrer', desc: 'Fährt das Auto. Weiß, wo Schlüssel und Benzin liegen.' }, { id: 'diver', ic: '🤿', de: 'Taucher', desc: 'Taucht im Blue Lake nach dem Mikrofon.' }, { id: 'climber', ic: '🧗', de: 'Kletterer', desc: 'Steigt am Emerald Lake auf den Mast zur Antenne.' }, { id: 'tech', ic: '🔧', de: 'Techniker', desc: 'Holt die Batterie an den Wasserfällen und baut das Funkgerät.' }, { id: 'scout', ic: '🧭', de: 'Späher', desc: 'Läuft schneller, zeigt dem Team das nächste Ziel. Ab 5 Spielern.', opt: 1 }];
  renderLobby = () => {
    const box = $('lobby'); if (!box || started || !loaded) return; box.style.display = 'block';
    const ros = net.roster || [], gp = net.G && net.G.phase, running = gp && gp !== 'wait', on = online();
    $('slots').innerHTML = [0, 1, 2, 3, 4].filter(i => i < 4 || ros.some(q => q.id === 4)).map(i => { const p = ros.find(q => q.id === i); return p ? `<div class="card${p.ready ? ' on' : ''}"><i style="background:${p.color}"></i><b>${esc(p.name)}${p.id === net.id ? ' (du)' : ''}</b><span>${p.ready ? 'bereit' : 'macht sich fertig'}</span></div>` : '<div class="card empty"><i style="background:#555"></i><b>frei</b><span>wartet auf Spieler</span></div>'; }).join('');
    { const me = ros.find(q => q.id === net.id); $('roles').style.display = on && !running ? 'grid' : 'none'; $('roles').innerHTML = '<h4>Wähle deine Rolle (oder lass sie dir zuteilen). Nur du kannst deine Spezialaufgabe erledigen.</h4>' + ROLE_UI.map(r => { const t = ros.find(q => q.role === r.id), mine = t && t.id === net.id; return `<div class="rl${mine ? ' me' : ''}${t && !mine ? ' taken' : ''}${r.opt ? ' opt' : ''}" data-r="${r.id}"><b>${r.ic} ${r.de}${r.opt ? ' (optional)' : ''}</b><span>${r.desc}</span>${t ? `<em>${mine ? 'du' : esc(t.name)}</em>` : ''}</div>`; }).join(''); }
    const nReady = ros.filter(p => p.ready).length, all = ros.length > 0 && nReady === ros.length;
    $('go').textContent = !on ? 'Allein spielen' : running ? 'Mitspielen' : lob.ready ? 'Doch noch nicht' : 'Bereit'; $('go').classList.toggle('rdy', lob.ready && !running);
    $('launch').style.display = on && !running && all && lob.ready ? 'inline-block' : 'none';
    $('lobbyhint').textContent = !on ? (net.full ? 'Der Server ist voll, du spielst allein.' : 'Keine Verbindung zum Server.') : running ? 'Die Runde läuft schon, du steigst direkt ein.' : all ? 'Alle sind bereit. Jeder von euch kann die Runde starten, dann geht es bei allen gleichzeitig los.' : `${nReady} von ${ros.length} bereit. Wartet, bis alle drin sind.`;
  };
  $('roles').addEventListener('click', (e) => { const d = e.target.closest('.rl'); if (!d || !online()) return; const id = d.dataset.r, t = (net.roster || []).find(q => q.role === id); if (t && t.id !== net.id) return; net.send({ t: 'role', r: t ? null : id }); });
  $('go').addEventListener('click', () => {
    unlockSpeech();
    if (!online()) { if (net.full || net.retry > 2 || location.protocol === 'file:') return begin(); $('lobbyhint').textContent = 'Verbinde mit dem Server … gleich nochmal tippen.'; return; }
    if (net.G && net.G.phase !== 'wait' && net.G.phase) return begin();
    lob.ready = !lob.ready; if (lob.ready) { net.setName(nameIn.value.trim().slice(0, 16)); if (!lob.snd) { lob.snd = true; sound.start(); } } net.send({ t: 'ready', v: lob.ready }); renderLobby();
  });
  $('launch').addEventListener('click', () => { unlockSpeech(); net.send({ t: 'g', a: 'launch' }); });
  { const og = net.onGame; net.onGame = () => { og && og(); if (!started && lob.ready && net.G && (net.G.phase === 'intro' || (net.G.phase === 'play' && lob.ready))) begin(); else renderLobby(); }; }
  $('vtest').addEventListener('click', (e) => { e.preventDefault(); unlockSpeech(); try { $('vinfo').textContent = team.voiceTest(); } catch (_) { $('vinfo').textContent = 'Stimmen nicht verfügbar'; } });
  nameIn.addEventListener('input', () => { if (/^\/develop$/i.test(nameIn.value.trim())) { nameIn.value = ''; try { team.devActivate(); } catch (_) { } } });
  nameIn.addEventListener('change', () => { net.setName(nameIn.value.trim().slice(0, 16)); });
  renderLobby();
  // (keine Schnellreise: das Rennen soll zu Fuß und mit dem Auto gewonnen werden)
  if (TEST && params.has('introtest')) { started = true; intro.play(); $('start').style.display = 'none'; }
  else if (TEST) { started = true; team.setStarted(true); eruptU.value = 14; $('start').style.display = 'none'; }

  // ---------- Test-Werkzeug (Einzelbilder ohne Bildschirm) ----------
  window.__view = (x, z, yaw, pitch, up) => { player.x = x; player.z = z; player.yaw = yaw; player.pitch = pitch || 0; player.y = (up > 0 ? up : heightAt(x, z) + 1.7); player.camY = player.y; camera.position.set(x, player.y, z); camera.rotation.set(player.pitch, yaw, 0); sky.dome.position.copy(camera.position); terrain.update(camera.position); for (let k = 0; k < 60; k++) flora.update(camera.position, 40); for (let k = 0; k < 60; k++) updateSunUV(); player.update(.0001); camera.position.y = player.camY; uwU.value = player.underwater ? 1 : 0; uwDepthU.value = player.underwater ? player.waterLevel - player.camY : 0; fishUpdate(5); };
  window.__shot = async (w = 800, h = 450) => {
    const rt = new THREE.RenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: true });
    camera.aspect = w / h; camera.updateProjectionMatrix(); updateSunUV();
    renderer.setRenderTarget(rt); post.render(); renderer.setRenderTarget(null);
    const buf = await renderer.readRenderTargetPixelsAsync(rt, 0, 0, w, h);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d'), id = x.createImageData(w, h);
    for (let i = 0; i < w * h; i++) { id.data[i * 4] = buf[i * 4]; id.data[i * 4 + 1] = buf[i * 4 + 1]; id.data[i * 4 + 2] = buf[i * 4 + 2]; id.data[i * 4 + 3] = 255; }
    x.putImageData(id, 0, 0); rt.dispose(); return cv.toDataURL('image/png');
  };
  window.__ready = true;
  if (params.get('loop') !== '0') requestAnimationFrame(frame);
}

boot().catch(e => {
  if (String(e && e.message) === 'NO_WEBGPU') { if (!TEST) location.replace('/classic.html'); else say('Kein WebGPU'); return; }
  const where = prog.txt; say(describe(e)); window.__ready = 'error'; setBar(0, 'Fehler beim Start'); $('status').textContent = 'Fehler: ' + describe(e); prog.txt = where; showLoadErr('Fehler: ' + describe(e));
});
