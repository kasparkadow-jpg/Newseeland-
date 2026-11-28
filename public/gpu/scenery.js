// Wasserfall-Gebiet: Schotterstraße mit Parkplatz, Bohlenweg, Holztreppe, Bäume (Kānuka/Südbuche-Stil)
import * as THREE from 'three/webgpu';
import { Fn, float, vec3, vec4, mix, smoothstep, uv, mx_noise_float, positionWorld } from 'three/tsl';
import { heightAt, slopeAt, maskAt, inLake, rng } from './world.js';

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
  const road = info.road, p2 = info.path2, st = info.stairs; if (!road || !st) return;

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

  // ---- Bohlenweg (Metallrost/Holz) vom Parkplatz zur Treppe ----
  const bwP = p2.slice(0, 3);
  const bc = document.createElement('canvas'); bc.width = 128; bc.height = 128; const b2 = bc.getContext('2d');
  b2.fillStyle = '#4a4b4a'; b2.fillRect(0, 0, 128, 128); b2.strokeStyle = '#2a2b2a'; b2.lineWidth = 3; for (let i = 0; i < 128; i += 16) { b2.beginPath(); b2.moveTo(0, i); b2.lineTo(128, i); b2.stroke(); }
  b2.fillStyle = '#6d6f6d'; for (let i = 0; i < 128; i += 16) b2.fillRect(0, i + 4, 128, 3);
  const bt = new THREE.CanvasTexture(bc); bt.wrapS = bt.wrapT = THREE.RepeatWrapping; bt.repeat.set(1, 1 / 6); bt.colorSpace = THREE.SRGBColorSpace; bt.anisotropy = 8;
  const bwMat = new THREE.MeshStandardNodeMaterial({ map: bt, roughness: .7, emissive: 0x22221f });
  const bg = ribbon(bwP, .75, .3, 2.5); { const uvs = bg.attributes.uv; for (let i = 0; i < uvs.count; i++) uvs.setY(i, uvs.getY(i) * 6 / 6); }
  const bw = new THREE.Mesh(bg, bwMat); bw.frustumCulled = false; scene.add(bw);
  // Seitenbalken
  const rail = new THREE.MeshStandardNodeMaterial({ color: 0x5a4636, roughness: .9, emissive: 0x241b14 });
  for (const sgn of [-1, 1]) { const pts = []; for (let i = 0; i < bwP.length - 1; i++) { const a = bwP[i], b = bwP[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / L, nz_ = (b[0] - a[0]) / L, n = Math.round(L / 2.5); for (let k = (i ? 1 : 0); k <= n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n + nx * .8 * sgn, a[1] + (b[1] - a[1]) * k / n + nz_ * .8 * sgn]); }
    const g = ribbon(pts, .06, .36, 2.5); scene.add(Object.assign(new THREE.Mesh(g, rail), { frustumCulled: false })); }

  // ---- Holztreppe: Kiesstufen mit Querbalken ----
  {
    const [bx, bz] = st.b, [tx, tz] = st.t, L = Math.hypot(tx - bx, tz - bz), ux = (tx - bx) / L, uz = (tz - bz) / L, rise = (st.ht - st.hb), n = Math.round(L / .5), ry = Math.atan2(ux, uz);
    const tread = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, .5, .5), new THREE.MeshStandardNodeMaterial({ color: 0x9a948a, roughness: 1, emissive: 0x77736a }), n);
    const beam = new THREE.InstancedMesh(new THREE.BoxGeometry(2.7, .26, .14), new THREE.MeshStandardNodeMaterial({ color: 0x6b5238, roughness: .95, emissive: 0x4d3b2a }), n);
    const post = new THREE.InstancedMesh(new THREE.BoxGeometry(.13, .5, .13), new THREE.MeshStandardNodeMaterial({ color: 0x57432f, roughness: .95, emissive: 0x211a12 }), n * 2);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < n; i++) {
      const t = (i + .5) / n, y = st.hb + rise * (i + 1) / n, cx = bx + ux * L * t, cz = bz + uz * L * t;
      m.compose(new THREE.Vector3(cx, y - .25 + .005, cz), q, one); tread.setMatrixAt(i, m);
      m.compose(new THREE.Vector3(cx - ux * .25, y - .1, cz - uz * .25), q, one); beam.setMatrixAt(i, m);
      for (const s of [-1, 1]) { m.compose(new THREE.Vector3(cx - ux * .25 - uz * 1.28 * s, y - .22, cz - uz * .25 + ux * 1.28 * s), q, one); post.setMatrixAt(i * 2 + (s > 0 ? 1 : 0), m); }
    }
    for (const o of [tread, beam, post]) { o.frustumCulled = false; scene.add(o); }
  }

  // ---- Bäume rund um Treppe, Bach und Wasserfall ----
  const F = info.falls, creek = info.creek, R = rng(4242);
  const trunkG = new THREE.CylinderGeometry(.09, .17, 1, 6); trunkG.translate(0, .5, 0);
  const crownG = new THREE.IcosahedronGeometry(1, 1);
  const cand = [];
  for (let a = 0; a < 9000 && cand.length < 150; a++) {
    const x = -2160 + R() * 460, z = 180 + R() * 400, y = heightAt(x, z);
    const dFall = Math.hypot(x - F.x, z - F.z); if (dFall < 22) continue;
    if (slopeAt(x, z) > .32 || inLake(x, z, 4) || maskAt(x, z, 3) > .08 || maskAt(x, z, 1) < .3) continue;
    if (distPoly(x, z, p2) < 3.5 || distPoly(x, z, [st.b, st.t]) < 6 || distPoly(x, z, road) < 8) continue;
    let dc = 1e9; for (let k = 0; k < creek.length; k += 2) { const d = Math.hypot(x - creek[k][0], z - creek[k][1]); if (d < dc) dc = d; } if (dc < 7) continue;
    if (Math.hypot(x - F.pool.x, z - F.pool.z) < 26) continue;
    // Häufung nahe Bach/Treppe/Fels, locker in der Ebene
    const near = Math.max(1 - dc / 90, 1 - Math.hypot(x - st.b[0], z - st.b[1]) / 80, 1 - Math.hypot(x - F.x, z - F.z) / 170);
    if (R() > .15 + near * .85) continue;
    cand.push([x, y, z]);
  }
  const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardNodeMaterial({ color: 0x5b4c3c, roughness: 1, emissive: 0x2b241c }), cand.length);
  const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshStandardNodeMaterial({ roughness: .95, emissive: 0x16240d }), cand.length * 4);
  const m = new THREE.Matrix4(), qq = new THREE.Quaternion(), e1 = new THREE.Euler(), col = new THREE.Color();
  cand.forEach(([x, y, z], i) => {
    const h = 1.8 + R() * 2.6, lean = (R() - .5) * .18; e1.set(lean, R() * 6, lean * .5); qq.setFromEuler(e1);
    m.compose(new THREE.Vector3(x, y - .1, z), qq, new THREE.Vector3(1, h, 1)); trunks.setMatrixAt(i, m);
    for (let c = 0; c < 4; c++) {
      const r = (1.2 + R() * 1.0) * (1 + h * .12), a = R() * 6.28, d = c ? (.4 + R() * .7) * r : 0;
      m.compose(new THREE.Vector3(x + Math.cos(a) * d, y + h * (.62 + c * .05) + (c ? (R() - .4) * .8 : .5), z + Math.sin(a) * d), qq.identity(), new THREE.Vector3(r * 1.1, r * .85, r * 1.1));
      crowns.setMatrixAt(i * 4 + c, m);
      col.setHSL(.25 + R() * .06, .42 + R() * .1, .17 + R() * .08); crowns.setColorAt(i * 4 + c, col);
    }
  });
  trunks.frustumCulled = crowns.frustumCulled = false; scene.add(trunks, crowns);
}
