// Wasserfall-Gebiet: Schotterstraße mit Parkplatz, Bohlenweg, Holztreppe, Bäume (Kānuka/Südbuche-Stil)
import * as THREE from 'three/webgpu';
import { Fn, float, vec3, vec4, mix, smoothstep, uv, mx_noise_float, positionWorld } from 'three/tsl';
import { heightAt, slopeAt, maskAt, inLake, inPlay, rng } from './world.js';
import { rockGeo, coneGeo } from './rocks.js';

const nz = (p) => mx_noise_float(p).mul(.5).add(.5);

// Band entlang einer Polylinie, folgt dem Gelände
function ribbon(pts, hw, lift, step = 3) {
  const P = [pts[0]];
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / step)); for (let k = 1; k <= n; k++) P.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  const pos = [], uvs = [], idx = []; let acc = 0;
  for (let k = 0; k < P.length; k++) {
    const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    if (k) acc += Math.hypot(P[k][0] - P[k - 1][0], P[k][1] - P[k - 1][1]);
    const lx = P[k][0] - tz * hw, lz = P[k][1] + tx * hw, rx = P[k][0] + tz * hw, rz = P[k][1] - tx * hw;
    pos.push(lx, heightAt(lx, lz) + lift, lz, rx, heightAt(rx, rz) + lift, rz); uvs.push(0, acc, 1, acc);
    if (k < P.length - 1) { const i = k * 2; idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
const distSeg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
const distPoly = (x, z, P) => { let d = 1e9; for (let i = 0; i < P.length - 1; i++) d = Math.min(d, distSeg(x, z, P[i], P[i + 1])); return d; };

export function createScenery(scene, info) {
  const road = info.road; if (!road || !info.falls) return;

  // ---- Schotterstraße ----
  const roadMat = new THREE.MeshStandardNodeMaterial({ roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  roadMat.colorNode = Fn(() => {
    const u = uv(), wp = positionWorld, across = u.x.sub(.5).abs().mul(2.0);
    const n1 = nz(wp.mul(vec3(1.6, 1.6, 1.6))), n2 = nz(wp.mul(vec3(7.0, 7.0, 7.0))), n3 = nz(wp.mul(.11));
    let c = mix(vec3(.46, .43, .38), vec3(.64, .61, .55), n1.mul(.6).add(n2.mul(.4)));
    c = mix(c, vec3(.33, .3, .27), smoothstep(.3, .1, across.sub(.45).abs()).mul(.4));         // Fahrspuren
    c = mix(c, vec3(.55, .49, .39), smoothstep(.5, .9, across).mul(.55).add(n3.mul(.2)));     // staubiger Rand
    return c;
  })();
  roadMat.opacityNode = Fn(() => smoothstep(1.0, .72, uv().x.sub(.5).abs().mul(2.0)).mul(smoothstep(.38, .55, nz(positionWorld.mul(2.2)).add(smoothstep(.85, .5, uv().x.sub(.5).abs().mul(2.0)).mul(.6)))))();
  const rm = new THREE.Mesh(ribbon(road, 3.3, .12, 3), roadMat); rm.renderOrder = -5; rm.frustumCulled = false; scene.add(rm);
  // Parkplatz am Ende
  const e = road[road.length - 1], pb = road[road.length - 2], ang = Math.atan2(e[0] - pb[0], e[1] - pb[1]);
  const lot = new THREE.Mesh(ribbon([[e[0] - Math.sin(ang) * 2, e[1] - Math.cos(ang) * 2], [e[0] + Math.sin(ang) * 7, e[1] + Math.cos(ang) * 7]], 7.5, .13, 3), roadMat); lot.renderOrder = -5; lot.frustumCulled = false; scene.add(lot);

  // ---- Klippe: wenige dunkle Basaltblöcke am Wandfuß und auf Absätzen ----
  const F = info.falls, R = rng(4242), dgrey = (r) => 0x2b2a28 + 0;
  const cliffRocks = [];
  for (let a = 0; a < 30000 && cliffRocks.length < 28; a++) {
    const x = F.x - 60 + R() * 110, z = F.z - 120 + R() * 240, sl = slopeAt(x, z), y = heightAt(x, z);
    if (sl > .42 && Math.hypot(x - F.x, z - F.z) > 11) cliffRocks.push([x, y, z]);
  }
  const rocks = new THREE.InstancedMesh(rockGeo(1, .3, 7), new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 1, emissive: 0x1d1c1b, flatShading: true }), cliffRocks.length);
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), e1 = new THREE.Euler(), col = new THREE.Color(), V = new THREE.Vector3(), Sc = new THREE.Vector3();
  cliffRocks.forEach(([x, y, z], i) => { const r = .5 + R() * R() * 1.6; e1.set((R() - .5) * .5, R() * 6, (R() - .5) * .5); qq.setFromEuler(e1); m4.compose(V.set(x, y - r * .25, z), qq, Sc.set(r, r * (.8 + R() * .7), r * (.8 + R() * .5))); rocks.setMatrixAt(i, m4); col.setHSL(.07, .06, .1 + R() * .08); rocks.setColorAt(i, col); });
  rocks.frustumCulled = false; scene.add(rocks);
}

// ---- Wanderweg (Alpine Crossing): Bohlenweg auf flachen, bewachsenen Abschnitten, Holztreppen an Steilstücken ----
export function createTrail(scene, info) {
  const P0 = info.path; if (!P0) return;
  const D = 1.0, pts = [];
  for (let i = 0; i < P0.length - 1; i++) { const a = P0[i], b = P0[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / D)); for (let k = 0; k < n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
  const play = pts.map(p => inPlay(p[0], p[1], 30) && !inLake(p[0], p[1], 6));
  const H = pts.map(p => heightAt(p[0], p[1]));
  const mode = pts.map((p, k) => {
    if (!play[k]) return 0; const a = Math.max(0, k - 3), b = Math.min(pts.length - 1, k + 3), g = Math.abs(H[b] - H[a]) / Math.hypot(pts[b][0] - pts[a][0], pts[b][1] - pts[a][1]);
    if (g > .2) return 2; if (g < .11 && (maskAt(p[0], p[1], 1) > .22 || maskAt(p[0], p[1], 2) > .25)) return 1; return 0;
  });
  // Rauschen glätten: Modus der 9 Nachbarn
  const sm = mode.map((_, k) => { const c = [0, 0, 0]; for (let j = Math.max(0, k - 4); j <= Math.min(mode.length - 1, k + 4); j++) c[mode[j]]++; return c[2] >= 5 ? 2 : c[1] >= 5 ? 1 : 0; });
  const runs = [[], []]; let cur = null;
  for (let k = 0; k < pts.length; k++) { const m = sm[k]; if (m && cur && cur.m === m && k === cur.end + 1) { cur.end = k; } else { cur = m ? { m, start: k, end: k } : null; if (cur) runs[m - 1].push(cur); } }
  // Bohlenweg aus alten, grauen Holzlatten: quer liegende Bretter mit Maserung, Fugen, Nägeln
  const bc = document.createElement('canvas'); bc.width = 256; bc.height = 256; const b2 = bc.getContext('2d');
  { const rr = (() => { let a = 7; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })(); const rows = 8, hh = 256 / rows;
    b2.fillStyle = '#1b1814'; b2.fillRect(0, 0, 256, 256);
    for (let r = 0; r < rows; r++) {
      const y0 = r * hh, tone = 88 + rr() * 38, warm = rr() * 14; b2.fillStyle = `rgb(${tone + warm},${tone + warm * .6},${tone - 6})`; b2.fillRect(0, y0 + 2, 256, hh - 4);
      for (let k = 0; k < 26; k++) { const yy = y0 + 3 + rr() * (hh - 6); b2.strokeStyle = `rgba(${40 + rr() * 30},${34 + rr() * 24},${28 + rr() * 20},${.25 + rr() * .35})`; b2.lineWidth = .6 + rr() * 1.3; b2.beginPath(); b2.moveTo(0, yy); b2.bezierCurveTo(70, yy + (rr() - .5) * 3, 170, yy + (rr() - .5) * 3, 256, yy + (rr() - .5) * 2); b2.stroke(); }
      if (rr() < .55) { const kx = 20 + rr() * 216, ky = y0 + hh / 2 + (rr() - .5) * 6; b2.fillStyle = 'rgba(40,30,22,.55)'; b2.beginPath(); b2.ellipse(kx, ky, 5 + rr() * 4, 2.5 + rr() * 1.5, 0, 0, 7); b2.fill(); }
      b2.fillStyle = 'rgba(30,26,22,.8)'; for (const nx of [14, 242]) { b2.beginPath(); b2.arc(nx, y0 + hh / 2, 1.8, 0, 7); b2.fill(); }
    } }
  const bt = new THREE.CanvasTexture(bc); bt.wrapS = bt.wrapT = THREE.RepeatWrapping; bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 8;
  const bwMat = new THREE.MeshStandardNodeMaterial({ map: bt, roughness: 1, emissive: 0x2e2a24 });
  const rail = new THREE.MeshStandardNodeMaterial({ color: 0x6b5e4e, roughness: 1, emissive: 0x2a241d });
  const dark = new THREE.MeshBasicNodeMaterial({ color: 0x0b0a09 });
  let nWalk = 0;
  for (const r of runs[0]) {
    if (r.end - r.start < 10) continue; const line = pts.slice(r.start, r.end + 1).filter((_, i) => i % 2 === 0);
    const g = ribbon(line, .72, .26, 2); const uvs = g.attributes.uv; for (let i = 0; i < uvs.count; i++) uvs.setXY(i, uvs.getX(i), uvs.getY(i) / 1.15);
    const m = new THREE.Mesh(g, bwMat); m.frustumCulled = false; scene.add(m);
    const sh = new THREE.Mesh(ribbon(line, .62, .14, 2), dark); sh.frustumCulled = false; scene.add(sh);     // dunkler Spalt unter dem Steg
    for (const sg of [-1, 1]) { const edge = line.map((p, i) => { const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [p[0] - (b[1] - a[1]) / l * .78 * sg, p[1] + (b[0] - a[0]) / l * .78 * sg]; }); const e = new THREE.Mesh(ribbon(edge, .07, .3, 2), rail); e.frustumCulled = false; scene.add(e); }
    nWalk += line.length;
  }
  const n = 0;
  return { walk: nWalk, steps: n };
}
