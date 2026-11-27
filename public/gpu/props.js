// Schilder (DOC-Stil, Englisch), Willkommensschild, Wegpfosten, Neuseeland-Flagge
import * as THREE from 'three/webgpu';
import { Fn, vec3, sin, uv, positionLocal, time } from 'three/tsl';
import { heightAt } from './world.js';

const green = '#1d4a2e', gold = '#e9c22a';
function signCanvas(title, lines, big = false) {
  const W = big ? 1024 : 512, H = big ? 544 : 256, k = big ? 2 : 1;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = green; x.fillRect(0, 0, W, H); x.strokeStyle = gold; x.lineWidth = 8 * k; x.strokeRect(12 * k, 12 * k, W - 24 * k, H - 24 * k);
  x.fillStyle = gold; x.textBaseline = 'alphabetic';
  if (big) {
    x.strokeStyle = gold; x.lineWidth = 16; x.lineCap = 'round'; x.beginPath(); x.moveTo(150, 420); x.bezierCurveTo(70, 420, 48, 340, 80, 290); x.bezierCurveTo(112, 240, 190, 240, 212, 292); x.bezierCurveTo(232, 342, 180, 368, 152, 340); x.bezierCurveTo(130, 318, 150, 292, 166, 308); x.stroke();
    x.font = 'bold 58px system-ui,sans-serif'; x.fillText(title[0], 270, 120); x.fillText(title[1], 270, 190);
    x.font = '34px system-ui,sans-serif'; x.fillText(lines[0], 270, 246);
    x.fillStyle = '#fff'; x.font = 'bold 64px system-ui,sans-serif'; x.fillText(lines[1], 270, 340);
    x.fillStyle = gold; x.font = '30px system-ui,sans-serif'; x.fillText(lines[2], 270, 420); x.fillText(lines[3], 270, 462);
  } else {
    x.font = 'bold 40px system-ui,sans-serif'; x.fillText(title, 32, 76); x.font = '27px system-ui,sans-serif'; lines.forEach((l, i) => x.fillText(l, 32, 130 + i * 44));
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const wood = () => new THREE.MeshStandardNodeMaterial({ color: 0x6a4a30, roughness: .9 });

export function createProps(scene, info) {
  const objs = [];
  const place = (g, x, z, ry, dy = 0) => { g.position.set(x, heightAt(x, z) + dy, z); g.rotation.y = ry; scene.add(g); objs.push(g); return g; };
  const board = (tex, w, h, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, .07), [0, 1, 2, 3, 4, 5].map(i => i === 4 ? new THREE.MeshStandardNodeMaterial({ map: tex, roughness: .6 }) : new THREE.MeshStandardNodeMaterial({ color: 0x1d4a2e, roughness: .7 })));
    m.position.y = y; return m;
  };
  const sign = (x, z, ry, title, lines) => {
    const g = new THREE.Group(); g.add(board(signCanvas(title, lines), 1.5, .75, 1.5));
    const po = new THREE.Mesh(new THREE.BoxGeometry(.12, 1.9, .12), wood()); po.position.set(0, .95, -.1); g.add(po); return place(g, x, z, ry, -.1);
  };
  const welcome = (x, z, ry) => {
    const g = new THREE.Group(), tex = signCanvas(['TONGARIRO', 'NATIONAL PARK'], ['Dual World Heritage Area · gifted 1887', 'Haere mai · Welcome', 'Active volcanoes: stay on the track.', 'Ngāuruhoe · Tongariro · Ruapehu'], true);
    g.add(board(tex, 3.2, 1.7, 2.1));
    for (const dx of [-1.45, 1.45]) { const po = new THREE.Mesh(new THREE.BoxGeometry(.16, 2.9, .16), wood()); po.position.set(dx, 1.45, -.1); g.add(po); }
    return place(g, x, z, ry, -.1);
  };
  // Orte (Meter)
  const S = info.places;
  welcome(446, -312, 3.65);
  sign(205, -392, 1.2, 'Red Crater · 1,886 m', ['Active volcanic crater.', 'Do not leave the track.']);
  sign(410, -300, 0.4, 'Emerald Lakes', ['Acidic water. Do not touch.', 'No swimming. No eating here.']);
  sign(715, -372, -0.9, 'Central Crater', ['Old lava plain.', 'Weather changes fast.']);
  sign(1262, -630, 0.4, 'Blue Lake (tapu)', ['Sacred to Ngāti Tūwharetoa.', 'No swimming or eating.']);
  sign(-395, -150, -0.3, 'South Crater', ['Ngāuruhoe is tapu.', 'Please do not climb it.']);
  sign(-2980, 1130, 1.2, 'Mangatepopo', ['Tongariro Alpine Crossing', '19.4 km · 6 to 8 hours']);
  // Orange Wegpfosten alle ~26 m
  const P = info.path, spots = []; let acc = 0;
  for (let i = 0; i < P.length - 1; i++) { const dx = P[i + 1][0] - P[i][0], dz = P[i + 1][1] - P[i][1], L = Math.hypot(dx, dz) || 1; for (let t = (40 - acc % 40) % 40; t < L; t += 40) spots.push([P[i][0] + dx / L * t - dz / L * 1.6, P[i][1] + dz / L * t + dx / L * 1.6]); acc += L; }
  const pm = new THREE.InstancedMesh(new THREE.CylinderGeometry(.04, .05, 1.7, 7), new THREE.MeshStandardNodeMaterial({ color: 0xff6a00, roughness: .55 }), spots.length);
  const bm = new THREE.InstancedMesh(new THREE.CylinderGeometry(.052, .052, .2, 7), new THREE.MeshStandardNodeMaterial({ color: 0xf2f2f2, roughness: .6 }), spots.length);
  const m4 = new THREE.Matrix4();
  spots.forEach(([x, z], i) => { const y = heightAt(x, z); m4.makeTranslation(x, y + .85, z); pm.setMatrixAt(i, m4); m4.makeTranslation(x, y + 1.4, z); bm.setMatrixAt(i, m4); });
  pm.frustumCulled = bm.frustumCulled = false; scene.add(pm, bm);
  // Neuseeland-Flagge
  const fc = document.createElement('canvas'); fc.width = 512; fc.height = 256; const s = fc.getContext('2d'), Wd = 512, Hd = 256;
  s.fillStyle = '#00247d'; s.fillRect(0, 0, Wd, Hd); const w = Wd / 2, h = Hd / 2; s.save(); s.beginPath(); s.rect(0, 0, w, h); s.clip();
  s.strokeStyle = '#fff'; s.lineWidth = h * .2; s.beginPath(); s.moveTo(0, 0); s.lineTo(w, h); s.moveTo(w, 0); s.lineTo(0, h); s.stroke(); s.strokeStyle = '#cf142b'; s.lineWidth = h * .07; s.stroke();
  s.fillStyle = '#fff'; s.fillRect(w * .4, 0, w * .2, h); s.fillRect(0, h * .4, w, h * .2); s.fillStyle = '#cf142b'; s.fillRect(w * .44, 0, w * .12, h); s.fillRect(0, h * .44, w, h * .12); s.restore();
  const star = (cx, cy, r) => { s.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .4 : r; s.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } s.closePath(); s.fillStyle = '#cf142b'; s.fill(); s.lineWidth = r * .2; s.strokeStyle = '#fff'; s.stroke(); };
  star(Wd * .745, Hd * .17, Hd * .075); star(Wd * .865, Hd * .43, Hd * .075); star(Wd * .745, Hd * .83, Hd * .075); star(Wd * .64, Hd * .5, Hd * .06);
  const ft = new THREE.CanvasTexture(fc); ft.colorSpace = THREE.SRGBColorSpace;
  const fx = 412, fz = -322, fh = heightAt(fx, fz), mast = new THREE.Mesh(new THREE.CylinderGeometry(.04, .07, 7.2, 8), new THREE.MeshStandardNodeMaterial({ color: 0xcfcfcf, metalness: .6, roughness: .4 }));
  mast.position.set(fx, fh + 3.6, fz); scene.add(mast);
  const fm = new THREE.MeshStandardNodeMaterial({ map: ft, side: THREE.DoubleSide, roughness: .8 });
  fm.positionNode = Fn(() => { const u = uv().x; const wave = sin(u.mul(7.0).sub(time.mul(4.2))).mul(.16).mul(u).add(sin(u.mul(3.0).sub(time.mul(2.1))).mul(.06).mul(u)); return positionLocal.add(vec3(0, 0, wave)); })();
  const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1, 14, 6), fm); flag.position.set(fx + 1.16, fh + 6.5, fz); scene.add(flag);
  return { objs, spots: spots.length };
}
