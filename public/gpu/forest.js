// Nationalpark-typischer Wald am Wasserfall: Bergbuchen (Südbuchen), Podocarpen, Baumfarne, Bodenfarne, Mānuka-Gebüsch
import * as THREE from 'three/webgpu';
import { Fn, vec3, float, mix, smoothstep, step, positionLocal, instanceColor, mx_noise_float } from 'three/tsl';
import { heightAt, slopeAt, maskAt, inLake, rng } from './world.js';

const nz = (p) => mx_noise_float(p).mul(.5).add(.5);
const hash = (x, y, z) => { const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };

// Kugel mit leicht unregelmäßiger Oberfläche und weichen Normalen (Laubmasse)
function blobGeo(detail = 2, rough = .18, seed = 0) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3(), nrm = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const f = 1 + (hash(v.x * 2.3 + seed, v.y * 2.3, v.z * 2.3) - .5) * rough * 2 + (hash(v.x * 5.1, v.y * 5.1 + seed, v.z * 5.1) - .5) * rough;
    p.setXYZ(i, v.x * f, v.y * f, v.z * f); v.normalize(); nrm[i * 3] = v.x; nrm[i * 3 + 1] = v.y * .8 + .2; nrm[i * 3 + 2] = v.z;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3)); return g;
}
// Farnwedel: n gebogene Blattstreifen um eine Achse, Spitzen hängen herab
function frondGeo(n = 9, L = 1, segs = 6, droop = 1) {
  const pos = [], nor = [], col = [], idx = []; let base = 0;
  for (let f = 0; f < n; f++) {
    const a = f / n * Math.PI * 2 + (f % 2) * .2, ca = Math.cos(a), sa = Math.sin(a), len = L * (.8 + .4 * hash(f, 1, 2)), rise = .5 + .5 * hash(f, 3, 4);
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, r = t * len, y = (Math.sin(t * 2.2) * .55 * rise - t * t * .55 * droop) * len * .8, w = (Math.sin(Math.min(1, t * 1.1) * Math.PI * .95) * .13 + .015) * len;
      for (const sd of [-1, 1]) { pos.push(ca * r - sa * w * sd, y + (sd > 0 ? 0 : .0) - Math.abs(w) * .25, sa * r + ca * w * sd); nor.push(0, 1, 0); const c = .55 + .5 * t; col.push(c * .22, c * .42, c * .13); }
      if (s < segs) { const i = base + s * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    base += (segs + 1) * 2;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); return g;
}

export function createForest(scene, info) {
  const F = info.falls, creek = info.creek, road = info.road; if (!F || !creek) return;
  const R = rng(777);
  const distSeg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
  const dRoad = (x, z) => { let d = 1e9; for (let i = 0; i < road.length - 1; i++) d = Math.min(d, distSeg(x, z, road[i], road[i + 1])); return d; };
  const dCreek = (x, z) => { let d = 1e9; for (let k = 0; k < creek.length; k += 2) { const dd = Math.hypot(x - creek[k][0], z - creek[k][1]); if (dd < d) d = dd; } return d; };
  const nearFall = (x, z) => 1 - Math.min(1, Math.hypot(x - F.x, z - F.z) / 520);

  // ---- Platzierung ----
  const beech = [], podo = [], tfern = [], gfern = [], manuka = [];
  const okTree = (x, z) => slopeAt(x, z) < .36 && !inLake(x, z, 5) && maskAt(x, z, 3) < .06 && Math.hypot(x - F.x, z - F.z) > 34 && Math.hypot(x - F.pool.x, z - F.pool.z) > 24 && dRoad(x, z) > 10;
  for (let a = 0; a < 160000 && (beech.length < 800 || manuka.length < 260); a++) {
    const x = -2320 + R() * 800, z = 100 + R() * 620; const y = heightAt(x, z);
    if (!okTree(x, z)) continue; const dc = dCreek(x, z); if (dc < 5) continue;
    const dens = Math.max(nearFall(x, z) * 1.15, Math.max(0, 1 - dc / 130) * .9);
    const r = R();
    if (r < .1 + dens * 1.0 && beech.length < 800) { (R() < .17 && podo.length < 90 ? podo : beech).push([x, y, z]); }
    else if (r < .5 && dens > .15 && manuka.length < 260) manuka.push([x, y, z]);
  }
  for (let a = 0; a < 40000 && tfern.length < 110; a++) { const x = -2320 + R() * 800, z = 100 + R() * 620; if (!okTree(x, z)) continue; const dc = dCreek(x, z); if (dc < 5 || dc > 80 || R() > .7 * (1 - dc / 80)) continue; tfern.push([x, heightAt(x, z), z]); }
  for (let a = 0; a < 60000 && gfern.length < 900; a++) { const x = -2320 + R() * 800, z = 100 + R() * 620; if (slopeAt(x, z) > .5 || inLake(x, z, 3) || maskAt(x, z, 3) > .08 || dRoad(x, z) < 6 || Math.hypot(x - F.pool.x, z - F.pool.z) < 17) continue; const dc = dCreek(x, z); if (dc < 2.5) continue; const dens = Math.max(nearFall(x, z), Math.max(0, 1 - dc / 90)); if (R() > .05 + dens * .9) continue; gfern.push([x, heightAt(x, z), z]); }

  // ---- Materialien ----
  const leaf = (hue) => {
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, side: THREE.DoubleSide, alphaTest: .5 });
    const col = Fn(() => { const n = nz(positionLocal.mul(4.5)), n2 = nz(positionLocal.mul(12.0).add(3.0)); return instanceColor.mul(smoothstep(-1.1, 1.0, positionLocal.y).mul(.65).add(.45)).mul(n.mul(.55).add(.7)).mul(n2.mul(.3).add(.85)); })();
    m.colorNode = col; m.emissiveNode = col.mul(.3);
    m.opacityNode = Fn(() => step(.27, nz(positionLocal.mul(9.0).add(7.0)).mul(.7).add(smoothstep(.5, 1.05, positionLocal.length().mul(.9)).mul(-.45).add(.38))))();
    return m;
  };
  const frondMat = new THREE.MeshStandardNodeMaterial({ roughness: .9, side: THREE.DoubleSide, vertexColors: true, emissive: 0x0e1c08 });
  const trunkMat = new THREE.MeshStandardNodeMaterial({ color: 0x4e4236, roughness: 1, emissive: 0x241d16 });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eu = new THREE.Euler(), V = new THREE.Vector3(), S = new THREE.Vector3(), C = new THREE.Color();
  const put = (im, i, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0) => { eu.set(rx, ry, rz); q.setFromEuler(eu); m4.compose(V.set(x, y, z), q, S.set(sx, sy, sz)); im.setMatrixAt(i, m4); };
  const add = (...o) => o.forEach(m => { m.frustumCulled = false; scene.add(m); });

  // Bergbuche: schlanker Stamm, mehrere flache, geschichtete Laubmassen
  { const bg = blobGeo(1, .2, 1), n = beech.length, K = 4;
    const tr = new THREE.InstancedMesh(new THREE.CylinderGeometry(.07, .17, 1, 6).translate(0, .5, 0), trunkMat, n), cr = new THREE.InstancedMesh(bg, leaf(), n * K);
    beech.forEach(([x, y, z], i) => {
      const h = 4 + R() * 5, lean = (R() - .5) * .12; put(tr, i, x, y - .15, z, 1 + h * .05, h, 1 + h * .05, lean, R() * 6, lean);
      const tone = .5 + R() * .5, hue = .27 + R() * .05;
      for (let c = 0; c < K; c++) {
        const r = (1.1 + R() * .9) * (1 + h * .09) * (c === 0 ? 1.15 : 1), a = R() * 6.28, d = c ? (.5 + R() * .7) * r : 0, yy = y + h * (.6 + c * .075) + R() * .6;
        put(cr, i * K + c, x + Math.cos(a) * d, yy, z + Math.sin(a) * d, r * 1.15, r * .8, r * 1.15, 0, R() * 6, 0);
        C.setHSL(hue, .38 + R() * .12, .1 + tone * .12 + R() * .05); cr.setColorAt(i * K + c, C);
      }
    }); add(tr, cr); }
  // Podocarpen (Rimu/Tōtara): hoch, kegelig-locker
  { const bg = blobGeo(1, .25, 5), n = podo.length, K = 6;
    const tr = new THREE.InstancedMesh(new THREE.CylinderGeometry(.1, .24, 1, 6).translate(0, .5, 0), trunkMat, n), cr = new THREE.InstancedMesh(bg, leaf(), n * K);
    podo.forEach(([x, y, z], i) => {
      const h = 9 + R() * 6; put(tr, i, x, y - .2, z, 1 + h * .04, h, 1 + h * .04);
      for (let c = 0; c < K; c++) { const t = c / (K - 1), r = (2.2 - t * 1.5) * (1 + h * .04), yy = y + h * (.35 + t * .6); put(cr, i * K + c, x + (R() - .5) * .6, yy, z + (R() - .5) * .6, r, r * .75, r, 0, R() * 6, 0); C.setHSL(.3 + R() * .03, .35, .07 + (1 - t) * .04 + R() * .03); cr.setColorAt(i * K + c, C); }
    }); add(tr, cr); }
  // Baumfarne (Ponga)
  { const n = tfern.length, tr = new THREE.InstancedMesh(new THREE.CylinderGeometry(.1, .15, 1, 6).translate(0, .5, 0), new THREE.MeshStandardNodeMaterial({ color: 0x3a2f25, roughness: 1, emissive: 0x1d1610 }), n), fr = new THREE.InstancedMesh(frondGeo(11, 2.2, 7, 1.1), frondMat, n);
    tfern.forEach(([x, y, z], i) => { const h = 1.5 + R() * 2.8, s = .8 + R() * .5; put(tr, i, x, y - .1, z, 1, h, 1); put(fr, i, x, y + h, z, s, s, s, 0, R() * 6, 0); }); add(tr, fr); }
  // Bodenfarne
  { const n = gfern.length, fr = new THREE.InstancedMesh(frondGeo(8, .85, 5, 1.2), frondMat, n);
    gfern.forEach(([x, y, z], i) => { const s = .6 + R() * .9; put(fr, i, x, y + .02, z, s, s, s, 0, R() * 6, 0); }); add(fr); }
  // Mānuka/Kānuka: dichte, feinblättrige Sträucher
  { const bg = blobGeo(1, .3, 9), n = manuka.length, K = 3, cr = new THREE.InstancedMesh(bg, leaf(), n * K);
    manuka.forEach(([x, y, z], i) => { const r = .8 + R() * 1.0; for (let c = 0; c < K; c++) { const a = R() * 6.28, d = c ? r * .6 : 0; put(cr, i * K + c, x + Math.cos(a) * d, y + r * .5 + c * .2, z + Math.sin(a) * d, r * (.9 + R() * .4), r * .75, r * (.9 + R() * .4), 0, R() * 6, 0); C.setHSL(.2 + R() * .05, .38, .14 + R() * .08); cr.setColorAt(i * K + c, C); } }); add(cr); }
  return { beech: beech.length, podo: podo.length, tfern: tfern.length, gfern: gfern.length, manuka: manuka.length };
}
