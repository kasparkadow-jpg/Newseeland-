// Tongariro Ranger Track — WebGPU
import * as THREE from 'three/webgpu';
import { pass, uv, vec2, vec3, float, uniform, max, length, smoothstep, luminance, interleavedGradientNoise, screenCoordinate } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { loadWorld, W, heightAt, inLake } from './world.js';
import { makeSky, updateSun, timeU, sun, setSkyQuality } from './sky.js';
import { createTerrain, terrainQ } from './terrain.js';
import { createWater } from './water.js';
import { createFalls } from './falls.js';
import { createScenery, createTrail } from './scenery.js';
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
const say = (t) => { diag.style.display = 'block'; diag.textContent += (typeof t === 'string' ? t : (t && (t.stack || t.message)) || String(t)) + '\n'; console.log(t); };
addEventListener('error', e => say('Fehler: ' + e.message + ' (' + (e.filename || '').split('/').pop() + ':' + e.lineno + ')'));
addEventListener('unhandledrejection', e => say('Fehler: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
const touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
const setBar = (f, txt) => { const b = document.querySelector('#bar i'); if (b) b.style.width = Math.round(f * 100) + '%'; if (txt) $('status').textContent = txt; };

const TIERS = [
  { name: 'Schnell', pr: .7, steps: 10, grow: 1.9, oct: 3, dens: .3, far: .55, bloom: false, rays: 0 },
  { name: 'Mittel', pr: 1.0, steps: 16, grow: 1.5, oct: 4, dens: .6, far: .8, bloom: true, rays: 10 },
  { name: 'Hoch', pr: Math.min(devicePixelRatio || 1, 1.75), steps: 24, grow: 1.3, oct: 5, dens: 1, far: 1, bloom: true, rays: 18 },
];

async function boot() {
  setBar(.03, 'WebGPU wird gestartet …');
  if (!navigator.gpu) throw new Error('NO_WEBGPU');
  const renderer = new THREE.WebGPURenderer({ antialias: false, powerPreference: 'high-performance', reversedDepthBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = +(params.get('exp') || 1.0);
  document.body.prepend(renderer.domElement);
  try { await renderer.init(); } catch (e) { throw new Error('NO_WEBGPU'); }   // kein Adapter -> klassische Version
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
  data.gravel = makeGravelTextures(touch ? 512 : 1024);
  setBar(.5, 'Himmel und Licht …');
  updateSun(+(params.get('sunel') || 9), +(params.get('sunaz') || -62));
  let QL = params.has('q') ? +params.get('q') : (touch ? 1 : 2), qLocked = params.has('q');
  const T0 = TIERS[QL];
  terrainQ.shadowSteps = T0.steps; terrainQ.shadowGrow = T0.grow; floraQ.density = T0.dens; floraQ.far = T0.far; setSkyQuality(QL);
  const sky = makeSky(scene, T0.oct);
  const terrain = createTerrain(scene, data);
  createWater(scene, data.info, data.heightTex);
  createFalls(scene, data.info, data.heightTex);
  createScenery(scene, data.info);
  const trailInfo = createTrail(scene, data.info); console.log('Wanderweg', JSON.stringify(trailInfo));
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

  const player = new Player(renderer.domElement);
  const SPAWN = { x: 430, z: -326, yaw: 2.83 };
  player.spawn(SPAWN.x, SPAWN.z, SPAWN.yaw);
  const at = (params.get('at') || '').split(',').map(Number);
  if (at.length >= 2 && at.every(Number.isFinite)) { player.spawn(at[0], at[1], at.length > 2 ? at[2] : SPAWN.yaw); if (at.length > 3) player.pitch = at[3]; }
  const sound = new Sound(); player.onStep = (run) => sound.step(run);
  let spawnDone = false;
  const net = new Net(scene, () => player, null);
  net.onRoster = () => {
    if (net.full) $('roster').textContent = 'Server voll (4/4) – Einzelspieler';
    else if (!net.ws || net.ws.readyState !== 1) $('roster').textContent = location.protocol === 'file:' ? '' : 'Verbinde …';
    else $('roster').innerHTML = net.roster.map(p => `<span style="color:${p.color}">●</span> ${p.name.replace(/[<>&]/g, '')}${p.id === net.id ? ' (du)' : ''}`).join('<br>');
    if (net.id >= 0 && !spawnDone && !params.has('at')) { spawnDone = true; player.x += Math.cos(SPAWN.yaw) * net.id * 2.2; player.z += -Math.sin(SPAWN.yaw) * net.id * 2.2; }
  };

  const _sv = new THREE.Vector3(), _fw = new THREE.Vector3();
  function updateSunUV() {
    camera.updateMatrixWorld(); camera.getWorldDirection(_fw); const facing = _fw.dot(sun.dir);
    _sv.copy(camera.position).addScaledVector(sun.dir, 20000).project(camera);
    sunUV.value.set(_sv.x * .5 + .5, _sv.y * .5 + .5); sunW.value = Math.max(0, Math.min(1, (facing - .05) / .45));
  }
  // ---------- Qualität ----------
  const post = new THREE.RenderPipeline(renderer);
  const scenePass = pass(scene, camera);
  const scenePassColor = scenePass.getTextureNode('output');
  // Lichtstrahlen: helle Bildpunkte (Sonne, Wolkenränder) werden radial zur Sonne verschmiert -> Strahlen durch Wolkenlücken
  const sunUV = uniform(new THREE.Vector2(.5, .5)), sunW = uniform(0);
  function raysNode(N) {
    const toSun = sunUV.sub(uv()), jit = interleavedGradientNoise(screenCoordinate);
    let acc = vec3(0, 0, 0);
    for (let i = 0; i < N; i++) {
      const t = float(i).add(jit).div(N), smp = scenePassColor.sample(uv().add(toSun.mul(t.mul(.94)))).rgb;
      acc = acc.add(smp.mul(max(luminance(smp).sub(1.9), 0.0)).mul(float(1).sub(t).mul(.8).add(.2)));
    }
    return acc.div(N).mul(vec3(1.0, .74, .46)).mul(sunW).mul(float(1).sub(smoothstep(.0, 1.3, length(toSun))).mul(.85).add(.15)).mul(.75);
  }
  function buildPost(withBloom, rayN = 0) {
    let o = scenePassColor;
    if (withBloom) o = o.add(bloom(scenePassColor, .3, .7, .9));
    if (rayN > 0) o = o.add(raysNode(rayN));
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
  setBar(1); $('status').textContent = '';

  // ---------- Schleife ----------
  const offscreenRT = params.has('offscreen') ? new THREE.RenderTarget(innerWidth, innerHeight, { type: THREE.UnsignedByteType, depthBuffer: true }) : null;   // nur für Tests ohne Bildschirm
  let last = performance.now(), fc = 0, ft = 0;
  function frame(now) {
    const dt = Math.min((now - last) / 1000, .05); last = now; timeU.value = now / 1000;
    if (started || TEST) player.update(dt);
    camera.position.set(player.x, player.camY || player.y, player.z); camera.rotation.set(player.pitch, player.yaw, 0);
    sky.dome.position.copy(camera.position); terrain.update(camera.position); flora.update(camera.position, 2);
    updateSunUV();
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

  // ---------- Start ----------
  let started = false;
  const nameIn = $('name'); try { nameIn.value = net.name || ''; } catch (_) { }
  nameIn.addEventListener('click', e => e.stopPropagation()); nameIn.addEventListener('keydown', e => e.stopPropagation());
  $('go').style.visibility = 'visible';
  const start = () => {
    if (started) return; started = true; net.setName(nameIn.value.trim().slice(0, 16)); sound.start();
    if ($('spot') && $('spot').value === 'falls' && !params.has('at')) { spawnDone = true; player.spawn(-1968 + net.id * 2, 372, -1.2); player.pitch = .08; }
    $('start').style.opacity = 0; setTimeout(() => $('start').remove(), 1400); setTimeout(() => { $('hint').style.opacity = 0; }, 9000);
    try { if (!touch) renderer.domElement.requestPointerLock(); } catch (_) { }
    last = performance.now(); ft = last; fc = 0;
  };
  $('go').addEventListener('click', start);
  if (TEST) { started = true; $('start').style.display = 'none'; }

  // ---------- Test-Werkzeug (Einzelbilder ohne Bildschirm) ----------
  window.__view = (x, z, yaw, pitch, up) => { player.x = x; player.z = z; player.yaw = yaw; player.pitch = pitch || 0; player.y = (up > 0 ? up : heightAt(x, z) + 1.7); player.camY = player.y; camera.position.set(x, player.y, z); camera.rotation.set(player.pitch, yaw, 0); sky.dome.position.copy(camera.position); terrain.update(camera.position); for (let k = 0; k < 60; k++) flora.update(camera.position, 40); };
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
  say(e); window.__ready = 'error'; setBar(0, 'Fehler beim Start'); $('status').textContent = 'Fehler: ' + (e && e.message);
});
