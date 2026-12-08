// Flugzeugwrack mitten im Nationalpark (Absturzstelle) mit Trümmern, Brandspur, Rauch und Feuer
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, mix, smoothstep, fract, sin, instancedBufferAttribute, uv, length } from 'three/tsl';
import { heightAt, rng } from './world.js';
import { sun, timeU } from './sky.js';

export const CRASH = { x: 1000, z: -480, H: .5 };   // Mitte des Wracks, Ausrichtung des Rumpfs (Nase zeigt entlang -z des Wracks)
// Wo die Spieler stehen: in einer Reihe vor dem Rumpf, Blick aufs Wrack
export function spawnRow() {
  const c = Math.cos(CRASH.H), s = Math.sin(CRASH.H), lx = 21, lz = -1;
  const x = CRASH.x + lx * c + lz * s, z = CRASH.z - lx * s + lz * c, dx = CRASH.x - x, dz = CRASH.z - z;
  return { x, z, yaw: Math.atan2(-dx, -dz) };
}

const M = (c, o = {}) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: .6, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); return o; };

function fuselageTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const x = c.getContext('2d');
  x.fillStyle = '#e6e8e8'; x.fillRect(0, 0, 1024, 1024);
  const g = x.createLinearGradient(0, 0, 1024, 0); g.addColorStop(0, '#222a30'); g.addColorStop(.12, '#bfc4c6'); g.addColorStop(.3, '#f2f4f4'); g.addColorStop(.5, '#d4d8da'); g.addColorStop(.7, '#f2f4f4'); g.addColorStop(.88, '#bfc4c6'); g.addColorStop(1, '#222a30'); x.globalAlpha = .55; x.fillStyle = g; x.fillRect(0, 0, 1024, 1024); x.globalAlpha = 1;
  for (const u of [.2, .8]) { x.fillStyle = '#1f4f8f'; x.fillRect((u - .035) * 1024, 0, .07 * 1024, 1024); x.fillStyle = '#e8c13a'; x.fillRect((u + .04) * 1024, 0, 6, 1024); }
  for (const u of [.25, .75]) for (let i = 0; i < 20; i++) { const yy = 70 + i * 44; x.fillStyle = '#14202a'; x.beginPath(); x.ellipse(u * 1024, yy, 13, 17, 0, 0, 7); x.fill(); x.strokeStyle = '#aab0b3'; x.lineWidth = 3; x.stroke(); }
  for (const u of [.25, .75]) { x.save(); x.translate(u * 1024 + (u < .5 ? 52 : -52), 950); x.rotate(u < .5 ? -Math.PI / 2 : Math.PI / 2); x.fillStyle = '#1f4f8f'; x.font = 'bold 46px system-ui,sans-serif'; x.textAlign = 'right'; x.fillText('KIWI AIR', 0, 0); x.restore(); }
  // Ruß und Kratzer
  const r = rng(9); for (let i = 0; i < 160; i++) { x.fillStyle = `rgba(${20 + r() * 30},${18 + r() * 25},${16 + r() * 20},${.1 + r() * .35})`; x.beginPath(); x.ellipse(r() * 1024, r() * 1024, 8 + r() * 60, 5 + r() * 30, r() * 3, 0, 7); x.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function createWreck(scene) {
  const R = rng(31), tex = fuselageTexture(), root = new THREE.Group();
  const cx = CRASH.x, cz = CRASH.z, gy = heightAt(cx, cz);
  root.position.set(cx, gy, cz); root.rotation.y = CRASH.H; root.name = 'wreck';
  const body = M(0xffffff, { map: tex, roughness: .5, metalness: .35, side: THREE.DoubleSide, emissive: 0x15171a });
  const burnt = M(0x1c1a19, { roughness: .95, emissive: 0x0a0908, side: THREE.DoubleSide }), metal = M(0x9aa0a4, { roughness: .4, metalness: .6, emissive: 0x1a1c1e, side: THREE.DoubleSide });
  // Rumpf, halb im Boden, Nase nach unten
  const fus = new THREE.Group(); fus.position.set(0, 1.0, 0); fus.rotation.set(-.1, 0, .16);
  const tube = mesh(new THREE.CylinderGeometry(2.1, 2.1, 15, 32, 1, true), body); tube.rotation.x = Math.PI / 2; fus.add(tube);
  const nose = mesh(new THREE.SphereGeometry(2.1, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), body, 0, 0, -7.5); nose.rotation.x = -Math.PI / 2; nose.scale.set(1, 1.35, 1); fus.add(nose);
  fus.add(mesh(new THREE.CircleGeometry(2.1, 24), burnt, 0, 0, 7.5));   // dunkles Rumpfende
  // aufgerissene Seite: dunkle Öffnung und herausragende Spanten
  fus.add(mesh(new THREE.BoxGeometry(.12, 1.7, 3.6), burnt, 2.1, .3, 1.5));
  for (let i = 0; i < 7; i++) { const sp = mesh(new THREE.BoxGeometry(.1, .1, 1.3 + R()), metal, 2.2 + R() * .5, -.4 + R() * 1.8, -.4 + R() * 3.4); sp.rotation.set(R() * 1.4, R() * 1.5, R() * 1.4); fus.add(sp); }
  // Notausgang-Rutsche (orange) aus der Öffnung
  const slide = mesh(new THREE.BoxGeometry(.2, 1.2, 4.2), M(0xff7a1a, { roughness: .7, emissive: 0x401c05 }), 2.9, -.55, 1.2); slide.rotation.z = -.5; fus.add(slide);
  root.add(fus);
  // Heck mit Seitenleitwerk, seitlich abgebrochen
  const tail = new THREE.Group(); tail.position.set(5, 1.2, 19); tail.rotation.set(.05, .35, .9);
  const cone = mesh(new THREE.CylinderGeometry(.9, 2.0, 8, 24, 1, true), body); cone.rotation.x = Math.PI / 2; tail.add(cone);
  { const fin = mesh(new THREE.BoxGeometry(.25, 5.4, 3.2), M(0x1f4f8f, { roughness: .5, emissive: 0x0a1a30 }), 0, 3.4, 2.6); fin.rotation.x = -.35; tail.add(fin); }
  tail.add(mesh(new THREE.BoxGeometry(6, .22, 2), body, 0, .2, 3.2)); root.add(tail);
  // Tragfläche mit Triebwerk, schräg im Boden
  const wing = new THREE.Group(); wing.position.set(9.5, .6, 1.5); wing.rotation.set(.1, -.3, -.55);
  wing.add(mesh(new THREE.BoxGeometry(12, .35, 3.4), metal, 0, 0, 0)); const eng = mesh(new THREE.CylinderGeometry(.9, .8, 3.2, 20), burnt, -3, -.75, -.4); eng.rotation.x = Math.PI / 2; wing.add(eng); { const cap = mesh(new THREE.CylinderGeometry(.55, .9, .8, 20), M(0x30302f, { metalness: .6 }), -3, -.75, -2.2); cap.rotation.x = Math.PI / 2; wing.add(cap); } root.add(wing);
  // Trümmer entlang der Rutschspur (Heck-Richtung +z)
  const cols = [0x1f4f8f, 0x3a3a3c, 0xb03a2a, 0x2f6a4a, 0x8a6a30, 0x666a70];
  for (let i = 0; i < 90; i++) {
    const t = R(), z = 6 + t * t * 80, x = (R() - .5) * (6 + t * 14), kind = R(); let g;
    if (kind < .35) g = new THREE.Group(), g.add(mesh(new THREE.BoxGeometry(.5, .45, .5), M(cols[i % 6]), 0, .22, 0), mesh(new THREE.BoxGeometry(.5, .7, .12), M(cols[i % 6]), 0, .7, .22));      // Sitz
    else if (kind < .65) g = mesh(new THREE.BoxGeometry(.6 + R() * .3, .4 + R() * .2, .25), M(cols[Math.floor(R() * 6)], { roughness: .8 }), 0, .2, 0);                                         // Koffer
    else g = mesh(new THREE.BoxGeometry(.8 + R() * 2.2, .05, .6 + R() * 1.6), metal, 0, .08, 0);                                                                                           // Blech
    const wx = x, wz = z, ca = Math.cos(CRASH.H), sa = Math.sin(CRASH.H), gx = cx + wx * ca + wz * sa, gz = cz - wx * sa + wz * ca;
    g.position.set(wx, heightAt(gx, gz) - gy - .05, wz); g.rotation.set((R() - .5) * .8, R() * 6, (R() - .5) * .8); root.add(g);
  }
  // Brandspur im Boden: dunkle Flecken
  for (let i = 0; i < 26; i++) { const t = R() * R(), z = 2 + t * 70, x = (R() - .5) * 8, ca = Math.cos(CRASH.H), sa = Math.sin(CRASH.H), gx = cx + x * ca + z * sa, gz = cz - x * sa + z * ca; const d = mesh(new THREE.CircleGeometry(1.6 + R() * 3.5, 14), new THREE.MeshBasicNodeMaterial({ color: 0x0c0b0a, transparent: true, opacity: .75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), x, heightAt(gx, gz) - gy + .08, z); d.rotation.x = -Math.PI / 2; root.add(d); }
  root.frustumCulled = false; scene.add(root);

  // Rauch und Feuer (Sprites in Weltkoordinaten)
  const toWorld = (lx, ly, lz) => { const ca = Math.cos(CRASH.H), sa = Math.sin(CRASH.H); return [cx + lx * ca + lz * sa, gy + ly, cz - lx * sa + lz * ca]; };
  const mkSprites = (pts, size, mat) => {
    const N = pts.length, pos = new Float32Array(N * 3), sd = new Float32Array(N), sz = new Float32Array(N); pts.forEach((p, i) => { pos.set(p, i * 3); sd[i] = R(); sz[i] = size * (.7 + R() * .6); });
    const P = instancedBufferAttribute(new THREE.InstancedBufferAttribute(pos, 3)), SD = instancedBufferAttribute(new THREE.InstancedBufferAttribute(sd, 1)), SZ = instancedBufferAttribute(new THREE.InstancedBufferAttribute(sz, 1));
    const sp = new THREE.Sprite(mat(P, SD, SZ)); sp.count = N; sp.frustumCulled = false; sp.renderOrder = 6; scene.add(sp); return sp;
  };
  const smokeMat = (P, SD, SZ) => { const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false }), ph = () => fract(timeU.mul(.045).add(SD));
    m.positionNode = Fn(() => { const t = ph(); return P.add(vec3(sin(SD.mul(40.0).add(timeU.mul(.3))).mul(t.mul(6.0)).add(t.mul(t).mul(22.0)), t.mul(55.0), t.mul(8.0))); })(); m.scaleNode = Fn(() => vec2(SZ.mul(float(.5).add(ph().mul(2.4)))))();
    m.colorNode = Fn(() => { const t = ph(); return vec4(mix(vec3(.12, .1, .09), vec3(.32, .3, .3), t).mul(sun.colU.mul(.35).add(.65)), 1.0); })();
    m.opacityNode = Fn(() => { const t = ph(), d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .1, d).mul(smoothstep(0.0, .08, t)).mul(float(1).sub(t)).mul(.5); })(); return m; };
  const fireMat = (P, SD, SZ) => { const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), ph = () => fract(timeU.mul(.7).add(SD));
    m.positionNode = Fn(() => { const t = ph(); return P.add(vec3(sin(SD.mul(30.0).add(timeU.mul(5.0))).mul(.4), t.mul(2.6), 0.0)); })(); m.scaleNode = Fn(() => vec2(SZ.mul(float(1).sub(ph().mul(.7)))))();
    m.colorNode = Fn(() => vec4(mix(vec3(1.0, .75, .25), vec3(1.0, .22, .05), ph()), 1.0))(); m.opacityNode = Fn(() => { const d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .05, d).mul(float(1).sub(ph())).mul(.55); })(); return m; };
  const smokePts = []; for (let i = 0; i < 46; i++) smokePts.push(toWorld((R() - .5) * 3 + 3, 2.2, 1 + R() * 5)); for (let i = 0; i < 18; i++) smokePts.push(toWorld(9 + (R() - .5) * 2, .8, 1.5 + R() * 1.5));
  mkSprites(smokePts, 5.5, smokeMat);
  const firePts = []; for (let i = 0; i < 22; i++) firePts.push(toWorld(8.5 + (R() - .5) * 2.4, .5 + R() * .3, 1 + R() * 3)); for (let i = 0; i < 10; i++) firePts.push(toWorld(2.4 + (R() - .5) * .6, 1.2 + R(), 2 + R() * 2.5));
  mkSprites(firePts, 2.2, fireMat);
  return { root, toWorld };
}
