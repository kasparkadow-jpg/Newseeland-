// Fahrzeug (Team-Auto), Drohne, Wildtiere, Wanderin, Kisten: alles, womit die Rollen arbeiten
import * as THREE from 'three/webgpu';
import { heightAt, slopeAt, inPool, inPlay, waterAt, maskAt, rng, inSolid } from './world.js';

const M = (c, o = {}) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: .6, ...o });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const lerpAng = (a, b, k) => { let d = b - a; d = Math.atan2(Math.sin(d), Math.cos(d)); return a + d * k; };
export const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ================= Auto =================
export function createCar(ctx) {
  const { scene, player, net } = ctx;
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(1.9, .75, 4.1), M(0xe8742a, { roughness: .4, metalness: .25, emissive: 0x2a1204 }), 0, .85, 0));
  g.add(mesh(new THREE.BoxGeometry(1.7, .7, 2.0), M(0xf2f0ea, { roughness: .4, emissive: 0x2d2d2b }), 0, 1.55, .25));
  g.add(mesh(new THREE.BoxGeometry(1.74, .34, 1.7), M(0x16242c, { roughness: .2, metalness: .5, emissive: 0x050a0d }), 0, 1.64, .25));
  g.add(mesh(new THREE.BoxGeometry(1.5, .08, 1.2), M(0x333333), 0, 1.93, .25));        // Dachträger
  const wheels = [];
  for (const [x, z] of [[-.95, -1.35], [.95, -1.35], [-.95, 1.35], [.95, 1.35]]) {
    const w = mesh(new THREE.CylinderGeometry(.44, .44, .32, 14), M(0x1a1a1a, { roughness: .95 }), x, .44, z); w.rotation.z = Math.PI / 2; g.add(w); wheels.push(w);
  }
  const hl = M(0xfff4cf, { emissive: 0xfff0c0, roughness: .3 });
  for (const x of [-.65, .65]) { g.add(mesh(new THREE.BoxGeometry(.4, .2, .06), hl, x, .95, -2.06)); g.add(mesh(new THREE.BoxGeometry(.4, .16, .06), M(0x990000, { emissive: 0x550000 }), x, .95, 2.06)); }
  const spot = new THREE.SpotLight(0xfff0cc, 0, 90, .55, .5, 1.5); spot.position.set(0, 1.1, -2); spot.target.position.set(0, .6, -30); g.add(spot, spot.target);
  g.frustumCulled = false; scene.add(g);

  const st = { x: net.car.x, z: net.car.z, yaw: net.car.yaw, v: 0, y: 0, pitch: 0, roll: 0, init: false };
  let capK = 1, turboT = 0, lights = false, sendT = 0, wheelRot = 0, local = { driver: false, pass: false };
  const SEATS = [[-.45, 1.45, -.15], [.45, 1.45, -.15], [-.45, 1.45, 1.0], [.45, 1.45, 1.0]];
  const online = () => net.ws && net.ws.readyState === 1 && net.id >= 0;
  const api = {
    set cap(v) { capK = v; },
    st, mesh: g, get lights() { return lights; },
    near(x, z, r = 6.5) { return Math.hypot(st.x - x, st.z - z) < r; },
    get driverId() { return online() ? net.car.driver : (local.driver ? 0 : -1); },
    get meDriver() { return online() ? net.car.driver === net.id : local.driver; },
    get meSeat() { return online() ? (net.car.driver === net.id ? 0 : (net.car.pass.indexOf(net.id) >= 0 ? net.car.pass.indexOf(net.id) + 1 : -1)) : (local.driver ? 0 : -1); },
    occupied() { return online() ? net.car.pass.length + (net.car.driver >= 0 ? 1 : 0) : (local.driver ? 1 : 0); },
    request(a) { if (online()) net.send({ t: 'car', a }); else local.driver = a === 'enter'; },
    toggle() {
      if (api.meSeat >= 0) { api.request('leave'); return 'leave'; }
      if (!api.near(player.x, player.z, 6.5)) return 'far';
      if (ctx.carOn && !ctx.carOn()) return 'locked';
      api.request('enter'); return 'enter';
    },
    turbo() { if (!api.meDriver) return false; turboT = 4; return true; },
    setLights(v) { lights = v; spot.intensity = v ? 2600 : 0; },
    seatWorld(i) { const [lx, ly, lz] = SEATS[i] || SEATS[1], c = Math.cos(st.yaw), s = Math.sin(st.yaw); return [st.x + lx * c + lz * s, st.y + ly, st.z - lx * s + lz * c]; },
  };
  let prevSeat = -1;
  api.update = (dt) => {
    const nc = net.car, seat = api.meSeat, driver = seat === 0;
    if (!st.init && (net.carGot || !online())) { st.x = nc.x; st.z = nc.z; st.yaw = nc.yaw; st.init = true; }
    // Moduswechsel
    if (seat !== prevSeat) {
      if (prevSeat >= 0 && seat < 0) {   // ausgestiegen: neben das Auto stellen
        const c = Math.cos(st.yaw), s = Math.sin(st.yaw), side = prevSeat === 0 || prevSeat === 2 ? -2.7 : 2.7;
        player.x = st.x + side * c; player.z = st.z - side * s; player.y = heightAt(player.x, player.z) + player.eye; player.camY = player.y; player.mode = 'walk'; player.ic = 0; player.pitch = 0;
      }
      if (seat >= 0) { player.mode = driver ? 'car' : 'pass'; player.ic = 1; player.pitch = 0; if (!driver) player.yaw = st.yaw; }
      prevSeat = seat; ctx.onSeat && ctx.onSeat(seat);
    }
    if (driver) {
      const k = player.keys, joy = player.joy;
      let thr = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) - joy.dy, steer = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + joy.dx;
      thr = Math.max(-1, Math.min(1, thr)); steer = Math.max(-1, Math.min(1, steer));
      if (turboT > 0) turboT -= dt;
      const turbo = turboT > 0, vmax = (turbo ? 34 : 21) * capK;
      if (thr > 0) st.v += thr * (turbo ? 20 : 12) * dt; else if (thr < 0) st.v += thr * (st.v > 0 ? 15 : 5) * dt;
      st.v -= st.v * .3 * dt; if (Math.abs(thr) < .05) st.v *= 1 - 1.4 * dt;
      st.v = Math.max(-5, Math.min(vmax, st.v));
      st.yaw -= steer * 1.55 * Math.min(1, Math.abs(st.v) / 4) * Math.sign(st.v) * dt;
      const nx = st.x - Math.sin(st.yaw) * st.v * dt, nz = st.z - Math.cos(st.yaw) * st.v * dt, w = waterAt(nx, nz);
      if (inPool(nx, nz, 3) || inSolid(nx, nz, 1.2) || !inPlay(nx, nz, 10) || (w != null && w - heightAt(nx, nz) > .45)) { st.v = -st.v * .3; ctx.bump && Math.abs(st.v) > 3 && ctx.bump(); }
      else { st.x = nx; st.z = nz; }
      sendT += dt; if (sendT > .05 && online()) { sendT = 0; net.send({ t: 'car', a: 'state', x: Math.round(st.x * 100) / 100, z: Math.round(st.z * 100) / 100, yaw: Math.round(st.yaw * 1000) / 1000, v: Math.round(st.v * 10) / 10 }); }
      player.yawOff *= Math.max(0, 1 - dt * .7); player.yaw = st.yaw + player.yawOff;
    } else if (online() || true) {
      const k = 1 - Math.exp(-dt * 14), age = Math.min(.12, (performance.now() - (net.carT || performance.now())) / 1000), tx = nc.x - Math.sin(nc.yaw) * (nc.v || 0) * age, tz = nc.z - Math.cos(nc.yaw) * (nc.v || 0) * age; st.x += (tx - st.x) * k; st.z += (tz - st.z) * k; st.yaw = lerpAng(st.yaw, nc.yaw, k); st.v = nc.v || 0;
      if (nc.driver < 0 && !online()) st.v = 0;
    }
    // Gelände folgen
    const fx = -Math.sin(st.yaw), fz = -Math.cos(st.yaw), rx = Math.cos(st.yaw), rz = -Math.sin(st.yaw), h = (a, b) => heightAt(st.x + fx * a + rx * b, st.z + fz * a + rz * b);
    const hF = h(1.7, 0), hB = h(-1.7, 0), hL = h(0, -.95), hR = h(0, .95), yy = (hF + hB + hL + hR) / 4 + .02, kk = 1 - Math.exp(-dt * 10);
    st.y += (yy - st.y) * (st.init && st.y ? kk : 1); st.pitch += (Math.atan2(hF - hB, 3.4) - st.pitch) * kk; st.roll += (Math.atan2(hR - hL, 1.9) - st.roll) * kk;
    g.position.set(st.x, st.y, st.z); g.rotation.set(st.pitch, st.yaw, st.roll, 'YXZ');
    wheelRot += st.v * dt / .44; wheels.forEach(w => { w.rotation.x = wheelRot; });
    if (seat >= 0) {
      const [x, y, z] = api.seatWorld(seat); player.x = x; player.z = z; player.y = y; player.camY = y;
      // Dritte Person: Kamera hinter und über dem Auto, Blick aufs Auto; Wischen dreht die Kamera um das Auto
      const cp = Math.cos(player.pitch), fx = -Math.sin(player.yaw) * cp, fy = Math.sin(player.pitch), fz = -Math.cos(player.yaw) * cp, D = 7.5 + Math.abs(st.v) * .08;
      let cx = st.x - fx * D, cy = st.y + 2.0 - fy * D, cz = st.z - fz * D; cy = Math.max(cy, heightAt(cx, cz) + 1.2);
      player.view = { x: cx, y: cy, z: cz };
    } else if (prevSeat < 0 && player.mode === 'walk') player.view = null;
    return seat;
  };
  return api;
}

// ================= Drohne =================
export function createDrone(ctx) {
  const { scene, player, net } = ctx;
  const body = () => {
    const g = new THREE.Group();
    g.add(mesh(new THREE.BoxGeometry(.5, .13, .5), M(0x222629, { metalness: .4, roughness: .4 })));
    g.add(mesh(new THREE.SphereGeometry(.09, 8, 6), M(0x111111, { emissive: 0x112233 }), 0, -.1, -.22));
    const rot = [];
    for (const [x, z, c] of [[-.4, -.4, 0xff2020], [.4, -.4, 0x22ff44], [-.4, .4, 0xffffff], [.4, .4, 0xffffff]]) {
      g.add(mesh(new THREE.BoxGeometry(.5, .03, .04), M(0x222629), x / 2, 0, z / 2));
      const r = mesh(new THREE.CylinderGeometry(.22, .22, .012, 10), M(0xdddddd, { transparent: true, opacity: .45 }), x, .07, z); g.add(r); rot.push(r);
      g.add(mesh(new THREE.SphereGeometry(.03, 6, 4), M(c, { emissive: c }), x, .02, z));
    }
    g.userData.rot = rot; g.scale.setScalar(2); g.frustumCulled = false; g.visible = false; scene.add(g); return g;
  };
  const mine = body(), others = new Map();
  const D = { on: false, x: 0, y: 0, z: 0, bat: 100, thermal: false, t: 0, fpv: false };
  const groundAt = (x, z) => heightAt(x, z);
  D.start = () => {
    if (D.on) return;
    D.on = true; D.x = player.x; D.z = player.z; D.y = groundAt(D.x, D.z) + 3; player.mode = 'drone'; player.view = { x: D.x, y: D.y, z: D.z }; ctx.onDrone && ctx.onDrone(true);
  };
  D.stop = (why) => {
    if (!D.on) return; D.on = false; D.landing = false; player.mode = 'walk'; player.view = null; player.dr = null; mine.visible = false; if (D.thermal) D.setThermal(false); ctx.onDrone && ctx.onDrone(false, why);
  };
  D.setThermal = (v) => { D.thermal = v; player.th = v ? 1 : 0; ctx.setThermal && ctx.setThermal(v); };
  D.land = () => { if (D.on) D.landing = true; };
  D.update = (dt, nearCar) => {
    D.t += dt;
    if (D.on) {
      if (D.landing) { const gr0 = groundAt(D.x, D.z); D.y -= 7 * dt; if (D.y <= gr0 + 1.9) { D.landing = false; D.stop('Drone landed.'); return; } }
      const k = player.keys, joy = player.joy, sp = (k.ShiftLeft || k.ShiftRight || Math.hypot(joy.dx, joy.dy) > .93 ? 22 : 13);
      const fw = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) - joy.dy, sd = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + joy.dx;
      const upK = (k.Space ? 1 : 0) - (k.KeyC ? 1 : 0) + player.alt; D.y += upK * 38 * dt * (k.ShiftLeft ? 1.6 : 1);
      const y = player.yaw, p = player.pitch, cp = Math.cos(p);
      let vx = -Math.sin(y) * cp * fw + Math.cos(y) * sd, vy = Math.sin(p) * fw, vz = -Math.cos(y) * cp * fw - Math.sin(y) * sd;
      D.x += vx * sp * dt; D.y += vy * sp * dt; D.z += vz * sp * dt;
      if (!inPlay(D.x, D.z, 20)) { D.x -= vx * sp * dt; D.z -= vz * sp * dt; }
      const gr = groundAt(D.x, D.z); D.y = Math.max(gr + 1.8, Math.min(gr + 700, D.y));
      D.bat -= dt * 1.0; if (D.bat <= 0) { D.bat = 0; D.stop('Akku leer – Drohne ist automatisch gelandet'); }
      const cp2 = Math.cos(player.pitch), fx = -Math.sin(player.yaw) * cp2, fy = Math.sin(player.pitch), fz = -Math.cos(player.yaw) * cp2;
      if (D.fpv) player.view = { x: D.x, y: D.y, z: D.z };
      else { let cx = D.x - fx * 5.5, cy = D.y + .9 - fy * 5.5, cz = D.z - fz * 5.5; cy = Math.max(cy, heightAt(cx, cz) + 1.0); player.view = { x: cx, y: cy, z: cz }; }
      player.dr = [Math.round(D.x * 10) / 10, Math.round(D.y * 10) / 10, Math.round(D.z * 10) / 10];
      mine.position.set(D.x, D.y, D.z); mine.rotation.set(Math.max(-.3, Math.min(.3, fw * .25)), player.yaw, -Math.max(-.3, Math.min(.3, sd * .25)), 'YXZ'); mine.visible = !D.fpv;
      mine.userData.rot.forEach((r, i) => { r.rotation.y = D.t * 45 * (i % 2 ? 1 : -1); });
    } else D.bat = Math.min(100, D.bat + dt * (nearCar ? 6 : .4));
    // andere Drohnen
    for (const [id, o] of net.others) {
      let m = others.get(id);
      if (o.dr) { if (!m) { m = body(); others.set(id, m); } m.visible = true; m.position.x += (o.dr[0] - m.position.x) * .25 || 0; if (!m.userData.set) { m.position.set(o.dr[0], o.dr[1], o.dr[2]); m.userData.set = 1; } m.position.y += (o.dr[1] - m.position.y) * .25; m.position.z += (o.dr[2] - m.position.z) * .25; m.userData.rot.forEach((r, i) => { r.rotation.y = D.t * 40 * (i % 2 ? 1 : -1); }); }
      else if (m) { m.visible = false; m.userData.set = 0; }
    }
    for (const [id, m] of others) if (!net.others.has(id)) { scene.remove(m); others.delete(id); }
  };
  D.anyFlying = () => { if (D.on) return true; for (const o of net.others.values()) if (o.dr) return true; return false; };
  // Strahl aus der Kamera auf das Gelände
  D.rayGround = (cam) => {
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir); const o = cam.position;
    for (let d = 3; d < 2500; d += d < 200 ? 3 : 12) { const x = o.x + dir.x * d, y = o.y + dir.y * d, z = o.z + dir.z * d; if (y < heightAt(x, z)) return [x, z]; }
    return null;
  };
  return D;
}

// ================= Wildtiere, Wanderin, Kisten =================
const kiwiMesh = () => {
  const g = new THREE.Group(), br = M(0x6a4a30, { roughness: 1, emissive: 0x1d130a });
  const b = mesh(new THREE.SphereGeometry(.22, 10, 8), br, 0, .24, 0); b.scale.set(1, .9, 1.25); g.add(b);
  g.add(mesh(new THREE.SphereGeometry(.09, 8, 6), br, 0, .3, -.3));
  const beak = mesh(new THREE.ConeGeometry(.018, .26, 5), M(0xe6d8b0, { emissive: 0x4a4430 }), 0, .26, -.5); beak.rotation.x = -Math.PI / 2 - .25; g.add(beak);
  for (const x of [-.07, .07]) g.add(mesh(new THREE.CylinderGeometry(.02, .02, .12, 4), M(0x8a6a4a), x, .06, .02));
  return g;
};
const tuiMesh = () => {
  const g = new THREE.Group(), bl = M(0x14202a, { roughness: .4, metalness: .3, emissive: 0x070e16 });
  const b = mesh(new THREE.SphereGeometry(.12, 10, 8), bl, 0, 0, 0); b.scale.set(1, .85, 1.5); g.add(b);
  g.add(mesh(new THREE.SphereGeometry(.07, 8, 6), bl, 0, .08, -.16));
  g.add(mesh(new THREE.SphereGeometry(.035, 6, 5), M(0xffffff, { emissive: 0x888888 }), 0, .03, -.2));   // weißes Kehlbüschel
  const beak = mesh(new THREE.ConeGeometry(.014, .08, 4), M(0x222222), 0, .08, -.26); beak.rotation.x = -Math.PI / 2; g.add(beak);
  const wing = (s) => { const w = mesh(new THREE.BoxGeometry(.26, .015, .12), bl, s * .17, .02, .02); g.add(w); return w; };
  g.userData.wings = [wing(-1), wing(1)]; g.add(mesh(new THREE.BoxGeometry(.05, .01, .2), bl, 0, 0, .26)); return g;
};
export function createLife(ctx) {
  const { scene, player, info, net } = ctx, R = rng(4711), F = info.falls;
  const critters = [], spots = (info.spots && info.spots.cabbage) || [];
  const flatOk = (x, z) => slopeAt(x, z) < .3 && !inPool(x, z, 4) && waterAt(x, z) == null && maskAt(x, z, 2) < .5 && maskAt(x, z, 3) < .2;
  const heat = (size) => { const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ color: 0xff8a2a, transparent: true, opacity: .85, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })); s.scale.set(size, size, 1); s.visible = false; s.renderOrder = 20; scene.add(s); return s; };
  const mk = (type, i) => {
    let x, z, n = 0; do { const a = R() * 6.28, d = 60 + R() * 260; x = F.x - 90 + Math.cos(a) * d, z = F.z + 60 + Math.sin(a) * d; } while (!flatOk(x, z) && ++n < 80);
    const g = type === 'kiwi' ? kiwiMesh() : tuiMesh(); g.frustumCulled = false; scene.add(g);
    const c = { type, home: [x, z], ph: R() * 6.28, w1: .05 + R() * .05, w2: .04 + R() * .05, rad: type === 'kiwi' ? 10 + R() * 12 : 8, g, pos: [x, z], y: 0, heat: heat(type === 'kiwi' ? 1.6 : 1.1), name: type === 'kiwi' ? 'Kiwi' : 'Tūī', hop: 0 };
    if (type === 'tui' && spots.length) { const s = spots[Math.floor(R() * spots.length)]; c.home = [s[0], s[2]]; c.pos = [s[0], s[2]]; c.rad = 5; }
    critters.push(c);
  };
  for (let i = 0; i < 6; i++) mk('kiwi', i); for (let i = 0; i < 5; i++) mk('tui', i);
  // Wanderin
  let hk = [F.x - 105, F.z + 85], n = 0; while ((!flatOk(hk[0], hk[1]) || Math.hypot(hk[0] - F.pool.x, hk[1] - F.pool.z) < 60) && n++ < 200) hk = [F.x - 105 - R() * 60, F.z + 40 + R() * 90];
  const hiker = new THREE.Group(), jacket = M(0xff6a1a, { roughness: .8, emissive: 0x3a1500 }), skin = M(0xd9a98a), jeans = M(0x2a3a55);
  hiker.add(mesh(new THREE.CapsuleGeometry(.2, .5, 4, 10), jacket, 0, 1.15, 0), mesh(new THREE.SphereGeometry(.14, 12, 10), skin, 0, 1.68, 0), mesh(new THREE.CylinderGeometry(.15, .17, .12, 12), M(0xaa2222), 0, 1.78, 0), mesh(new THREE.BoxGeometry(.32, .45, .17), M(0x2f6a8a), 0, 1.2, .22));
  const legs = [-.1, .1].map(x => mesh(new THREE.CapsuleGeometry(.08, .55, 3, 8), jeans, x, .45, 0)); hiker.add(...legs);
  const arm = new THREE.Group(); arm.position.set(.27, 1.45, 0); arm.add(mesh(new THREE.CapsuleGeometry(.06, .4, 3, 8), jacket, 0, .2, 0)); hiker.add(arm); hiker.add(mesh(new THREE.CapsuleGeometry(.06, .4, 3, 8), jacket, -.27, 1.2, 0));
  hiker.frustumCulled = false; hiker.visible = false; scene.add(hiker); const hkHeat = heat(2.2);
  const hk3 = { x: hk[0], z: hk[1], ph: 0 };
  // Kisten
  const crates = [];
  const crate = (x, z, color, y0 = null, label = '') => {
    const g = new THREE.Group(); g.add(mesh(new THREE.BoxGeometry(.9, .6, .7), M(color, { roughness: .6, emissive: 0x181008 }), 0, .3, 0)); g.add(mesh(new THREE.BoxGeometry(.92, .08, .72), M(0x333333), 0, .62, 0));
    g.position.set(x, y0 ?? heightAt(x, z), z); g.frustumCulled = false; scene.add(g); const c = { g, x, z, y: y0 ?? heightAt(x, z), vy: 0, falling: y0 != null, label, t: 0, ground: heightAt(x, z) }; crates.push(c); return c;
  };
  const park = [F.x + 100 - 20, 548];   // Parkplatz am Straßenende
  const probe = crate(F.x + 30, F.z + 70, 0xf2c230, null, 'probe');
  const life = { critters, hiker: hk3, probe, crates, crate, park: (() => { const r = info.roads && info.roads[2]; const p = r && r[r.length - 1]; return p ? [p[0], p[1]] : [1245, -282]; })(), heat };
  life.drop = (x, z, from = 60) => crate(x, z, 0x3a7ad8, heightAt(x, z) + from, 'supply');
  life.nearestVisible = (cam, maxD = 45, cone = .93) => {   // nächstes Ziel im Blickfeld (Wildtier oder Wanderin)
    const dir = new THREE.Vector3(); cam.getWorldDirection(dir); let best = null, bs = 0;
    const test = (obj, id, name, x, y, z) => { const dx = x - cam.position.x, dy = y - cam.position.y, dz = z - cam.position.z, d = Math.hypot(dx, dy, dz); if (d > maxD || d < .5) return; const dot = (dx * dir.x + dy * dir.y + dz * dir.z) / d; if (dot > cone && dot > bs) { bs = dot; best = { id, name, d, x, y, z }; } };
    for (const c of critters) test(c, c.type, c.name, c.pos[0], c.y + .3, c.pos[1]);
    return best;
  };
  life.update = (dt, t, thermal, camPos, lure) => {
    for (const c of critters) {
      const luredOk = lure && Math.hypot(c.pos[0] - lure.x, c.pos[1] - lure.z) < 70;
      let tx, tz;
      if (luredOk) { const a = c.ph * 3, r = c.type === 'kiwi' ? 7 : 4; tx = lure.x + Math.cos(a) * r; tz = lure.z + Math.sin(a) * r; }
      else { tx = c.home[0] + Math.cos(t * c.w1 + c.ph) * c.rad; tz = c.home[1] + Math.sin(t * c.w2 + c.ph * 1.7) * c.rad; }
      const k = Math.min(1, dt * (luredOk ? 1.1 : 1.3)), ox = c.pos[0], oz = c.pos[1];
      c.pos[0] += (tx - c.pos[0]) * k; c.pos[1] += (tz - c.pos[1]) * k;
      const mv = Math.hypot(c.pos[0] - ox, c.pos[1] - oz), gh = heightAt(c.pos[0], c.pos[1]);
      if (c.type === 'tui') {
        c.hop += dt; const hop = Math.max(0, Math.sin(c.hop * 2.2 + c.ph) - .5) * 1.5; c.y = gh + 5 + hop + (luredOk ? -3 : 0);
        c.g.userData.wings.forEach((w, i) => { w.rotation.z = (i ? -1 : 1) * (hop > .1 ? Math.sin(t * 35) * .8 : 0); });
      } else c.y = gh;
      c.g.position.set(c.pos[0], c.y, c.pos[1]); if (mv > 1e-4) c.g.rotation.y = Math.atan2(-(c.pos[0] - ox), -(c.pos[1] - oz)) + Math.PI;
      const d = camPos ? Math.hypot(camPos.x - c.pos[0], camPos.z - c.pos[1]) : 999;
      c.heat.visible = !!thermal && d < 240; c.heat.position.set(c.pos[0], c.y + .3, c.pos[1]);
    }
    const gy = heightAt(hk3.x, hk3.z); hiker.position.set(hk3.x, gy, hk3.z); hiker.rotation.y = Math.atan2(player.x - hk3.x, player.z - hk3.z);
    arm.rotation.z = Math.PI * .8 + Math.sin(t * 5) * .3; hkHeat.visible = false; hkHeat.position.set(hk3.x, gy + 1.2, hk3.z);
    for (const c of crates) if (c.falling) { c.vy -= 9 * dt; c.y += c.vy * dt; if (c.y <= c.ground) { c.y = c.ground; c.falling = false; } c.g.position.y = c.y; }
  };
  return life;
}
