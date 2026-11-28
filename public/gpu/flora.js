// Vegetation: goldener Tussock, Sträucher, Felsen — zellenweise erzeugt, Detailstufen nach Entfernung
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, uniform, mix, smoothstep, clamp, normalize, abs, sin, positionLocal, positionGeometry, positionWorld, normalWorld, normalLocal, mx_noise_float, instanceColor, attribute, time, uv, saturate, max } from 'three/tsl';
import { heightAt, slopeAt, maskAt, inLake, distToPath, rng, W, wetSpot } from './world.js';
import { lit, sunVisibility } from './lighting.js';
import { sun, timeU } from './sky.js';

const CELL = 64;
export const floraQ = { density: 1.0, far: 1.0 };
const windDir = new THREE.Vector2(.8, .6);
const gustU = uniform(1.0);

// ---------------- Geometrien ----------------
function tussockGeometry(blades, segs, seed) {
  const r = rng(seed), pos = [], col = [], uvs = [], nor = [], idx = [];
  for (let b = 0; b < blades; b++) {
    const ang = r() * 6.2832, rad = Math.sqrt(r()) * .22, bx = Math.cos(ang) * rad, bz = Math.sin(ang) * rad;
    const len = .45 + r() * .7, out = ang + (r() - .5) * .8, bend = .15 + r() * .5, wid = .028 + r() * .02, tw = r() * 6.28;
    const tint = .8 + r() * .35, base = pos.length / 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs, ox = Math.cos(out) * bend * len * t * t, oz = Math.sin(out) * bend * len * t * t, y = len * t * (1 - .12 * t);
      const w = wid * (1 - t * .92), px = Math.cos(tw) * w, pz = Math.sin(tw) * w;
      for (const sd of [-1, 1]) {
        pos.push(bx + ox + px * sd, y, bz + oz + pz * sd);
        const c = [.30 + .38 * t, .20 + .30 * t, .075 + .10 * t].map(v => v * tint);      // Basis dunkelbraun, Spitze strohgold
        col.push(c[0], c[1], c[2]); uvs.push(b, t);
        const nn = new THREE.Vector3(Math.cos(out) * .6, .9, Math.sin(out) * .6).normalize(); nor.push(nn.x, nn.y, nn.z);
      }
    }
    for (let s = 0; s < segs; s++) { const a = base + s * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}
function bushGeometry(seed, leafy = true) {
  const r = rng(seed), g = new THREE.IcosahedronGeometry(.62, 3), p = g.attributes.position, col = [], n = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), l = Math.hypot(x, y, z) || 1, a = Math.atan2(z, x);
    const lump = 1 + .22 * Math.sin(a * 5 + y * 6 + seed) * Math.cos(y * 7) + .12 * Math.sin(a * 11 - y * 9);
    const fy = Math.max(y, -.15);
    p.setXYZ(i, x / l * .62 * lump * 1.15, fy * lump * .78 + .26, z / l * .62 * lump * 1.15);
    const sh = .62 + .5 * Math.max(0, Math.min(1, (y + .3) / .9)); col.push(sh, sh, sh); n.push(x / l, y / l * .8 + .2, z / l);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  return g;
}
function pebbleGeometry(seed) {
  const r = rng(seed), g = new THREE.IcosahedronGeometry(1, 1).toNonIndexed(), p = g.attributes.position, ph = r() * 9;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = 1 + .22 * Math.sin(x * 4 + ph) * Math.cos(z * 3.3 + y * 2) + (r() - .5) * .08; p.setXYZ(i, x * d * 1.15, Math.max(y * d * .62, -.2), z * d); }
  g.computeVertexNormals(); return g;
}
function rockGeometry(seed) {
  const r = rng(seed), g = new THREE.IcosahedronGeometry(1, 2).toNonIndexed(), p = g.attributes.position;
  const ax = .6 + r() * .6, ay = .45 + r() * .4, az = .6 + r() * .6, ph = r() * 9;
  const tmp = new Map();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let d = tmp.get(k); if (d === undefined) { d = 1 + .28 * Math.sin(x * 3.1 + ph) * Math.cos(z * 2.7 + y * 2) + .16 * Math.sin(y * 5.3 + x * 4 + ph * 2) + (r() - .5) * .1; tmp.set(k, d); }
    p.setXYZ(i, x * d * ax, Math.max(y * d * ay, -.25 * ay), z * d * az);
  }
  g.computeVertexNormals();
  return g;
}

// ---------------- Materialien ----------------
function windOffset(wp, hFactor) {
  const w = wp.x.mul(.31).add(wp.z.mul(.23)).add(timeU.mul(1.55));
  const gust = mx_noise_float(vec3(wp.x.mul(.045).add(timeU.mul(.45)), 0.0, wp.z.mul(.045).add(timeU.mul(.3)))).mul(.5).add(.5);
  const amp = hFactor.mul(sin(w).mul(.5).add(.6).mul(gust.add(.35))).mul(.16).mul(gustU);
  return vec3(amp.mul(windDir.x), 0.0, amp.mul(windDir.y));
}
function tussockMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  m.positionNode = Fn(() => { const t = uv().y; return positionLocal.add(windOffset(positionLocal, t.mul(t))); })();
  m.colorNode = Fn(() => {
    const vis = attribute('iVis', 'float');
    const N = normalize(vec3(0.0, 1.0, 0.0).add(normalWorld.mul(.6)));
    const tint = instanceColor;
    const alb = attribute('color', 'vec3').mul(tint);
    return vec4(lit(alb, N, vis, float(1.0).mul(uv().y.mul(.8).add(.2))), 1.0);
  })();
  return m;
}
function bushMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
  m.positionNode = Fn(() => positionLocal.add(windOffset(positionLocal, positionGeometry.y.mul(.5).max(0.0).mul(.35))))();
  m.colorNode = Fn(() => {
    const vis = attribute('iVis', 'float');
    const wp = positionWorld;
    const leaf = mx_noise_float(wp.mul(14.0)).mul(.5).add(.5), leaf2 = mx_noise_float(wp.mul(41.0)).mul(.5).add(.5);
    const N = normalize(normalWorld.add(vec3(leaf.sub(.5), leaf2.sub(.5), leaf.sub(.5)).mul(1.5)));
    const alb = attribute('color', 'vec3').mul(instanceColor).mul(leaf.mul(.7).add(.55)).mul(leaf2.mul(.5).add(.75)).mul(1.35);
    return vec4(lit(alb, N, vis, float(.5)), 1.0);
  })();
  return m;
}
function rockMaterial() {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
  m.colorNode = Fn(() => {
    const vis = attribute('iVis', 'float');
    const wp = positionWorld;
    const n1 = mx_noise_float(wp.mul(1.3)).mul(.5).add(.5), n2 = mx_noise_float(wp.mul(5.5)).mul(.5).add(.5), n3 = mx_noise_float(wp.mul(.35)).mul(.5).add(.5);
    const base = mix(vec3(.09, .08, .075), vec3(.24, .2, .17), n1.mul(.6).add(n2.mul(.4)));
    const rust = smoothstep(.55, .8, n3);
    const alb = mix(base, vec3(.42, .15, .06).mul(n2.mul(.5).add(.55)), rust.mul(.55)).mul(instanceColor).mul(smoothstep(-.3, .5, positionGeometry.y).mul(.35).add(.65));
    const N = normalize(normalWorld.add(vec3(n1.sub(.5), n2.sub(.5), n3.sub(.5)).mul(.35)));
    return vec4(lit(alb, N, vis), 1.0);
  })();
  return m;
}

// ---------------- Verwaltung der Zellen ----------------
export class Flora {
  constructor(scene) {
    this.scene = scene; this.cells = new Map();
    this.mats = { tus: tussockMaterial(), bush: bushMaterial(), rock: rockMaterial() };
    this.geo = {
      tus: [tussockGeometry(22, 3, 11), tussockGeometry(10, 2, 12), tussockGeometry(5, 1, 13)],
      bush: [bushGeometry(21), bushGeometry(22), bushGeometry(23)],
      rock: [rockGeometry(31), rockGeometry(32), rockGeometry(33), rockGeometry(34), rockGeometry(35)],
      pebble: [pebbleGeometry(41), pebbleGeometry(42), pebbleGeometry(43)],
    };
    this.queue = []; this.lastKey = '';
  }
  lodOf(d) { return d < 90 ? 0 : d < 200 ? 1 : d < 420 ? 2 : 3; }
  update(cam, maxBuild = 2) {
    const ci = Math.floor(cam.x / CELL), cj = Math.floor(cam.z / CELL), R = Math.ceil(430 * floraQ.far / CELL);
    const want = new Map();
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      const cx = (i + .5) * CELL, cz = (j + .5) * CELL, d = Math.hypot(cx - cam.x, cz - cam.z) - CELL * .6;
      const lod = this.lodOf(Math.max(0, d)); if (lod > 2 || d > 430 * floraQ.far) continue;
      if (Math.abs(cx) > W.half - 20 || Math.abs(cz) > W.half - 20) continue;
      want.set(i + ',' + j, { i, j, lod, d });
    }
    for (const [k, c] of this.cells) { const w = want.get(k); if (!w || w.lod !== c.lod) { this.dispose(c); this.cells.delete(k); } }
    const todo = [...want.entries()].filter(([k]) => !this.cells.has(k)).sort((a, b) => a[1].d - b[1].d);
    for (let n = 0; n < Math.min(maxBuild, todo.length); n++) { const [k, w] = todo[n]; this.cells.set(k, this.build(w.i, w.j, w.lod)); }
  }
  clear() { for (const c of this.cells.values()) this.dispose(c); this.cells.clear(); }
  dispose(c) { for (const m of c.meshes) { this.scene.remove(m); m.dispose && m.dispose(); } }
  build(ci, cj, lod) {
    const meshes = [], x0 = ci * CELL, z0 = cj * CELL, r = rng(ci * 73856093 ^ cj * 19349663 ^ 5);
    const dens = [.22, .05, .012][lod] * floraQ.density, bdens = [.0022, .0008, .0003][lod] * floraQ.density, rdens = 0;   // wenig Bewuchs, keine großen Felsbrocken: Berge und Seen stehen im Mittelpunkt
    const tus = [], bush = [], rock = [];
    const fdG = Math.max(0, 1 - Math.hypot(x0 + CELL / 2 + 1905, z0 + CELL / 2 - 336) / 440), attempts = Math.ceil(dens * CELL * CELL * 2.2 * (1 + fdG * 1.6));
    for (let a = 0; a < attempts; a++) {
      const x = x0 + r() * CELL, z = z0 + r() * CELL, veg = maskAt(x, z, 1), red = maskAt(x, z, 0), sl = slopeAt(x, z);
      const p = Math.min(1, veg * 1.15 + .05 + (1 - sl) * .04) * (1 - Math.min(1, sl / .75)) * (1 - red * .7);
      if (veg < .32 || r() > p * .55 || inLake(x, z, 10) || maskAt(x, z, 3) > .18 || wetSpot(x, z)) continue;
      tus.push([x, z, veg]);
    }
    const fd = Math.hypot(x0 + CELL / 2 + 1900, z0 + CELL / 2 - 336), fall = Math.max(0, 1 - fd / 700);   // Wasserfall-Gebiet: deutlich mehr Büsche
    const bAtt = Math.ceil(bdens * CELL * CELL * 2.5 * (fall > .02 ? 0 : 1));
    for (let a = 0; a < bAtt; a++) {
      const x = x0 + r() * CELL, z = z0 + r() * CELL, veg = maskAt(x, z, 1), sl = slopeAt(x, z);
      if (veg < .5 || r() > veg * 1.1 * (1 - Math.min(1, sl / .5)) || inLake(x, z, 14) || maskAt(x, z, 3) > .12 || wetSpot(x, z)) continue;
      bush.push([x, z, veg]);
    }
    const rAtt = Math.ceil(rdens * CELL * CELL * 3);
    for (let a = 0; a < rAtt; a++) {
      const x = x0 + r() * CELL, z = z0 + r() * CELL, sl = slopeAt(x, z), red = maskAt(x, z, 0);
      if (r() > (.25 + sl * 1.0 + red * .5) * .7 || inLake(x, z, 4) || maskAt(x, z, 3) > .3) continue;
      rock.push([x, z, sl]);
    }
    const peb = [];
    if (lod === 0 && floraQ.density > .25) {
      const pAtt = Math.ceil(.55 * floraQ.density * CELL * CELL);
      for (let a = 0; a < pAtt; a++) {
        const x = x0 + r() * CELL, z = z0 + r() * CELL, sl = slopeAt(x, z), red = maskAt(x, z, 0), veg = maskAt(x, z, 1);
        if (r() > (.3 + sl * 1.0 + red * .4) * (1 - veg * .6) * .75 || inLake(x, z, 12) || maskAt(x, z, 2) > .12 || maskAt(x, z, 3) > .5) continue;
        peb.push([x, z, sl]);
      }
    }
    const tmpM = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), colr = new THREE.Color();
    const make = (geo, mat, list, fill, order) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length), vis = new Float32Array(list.length);
      list.forEach((it, n) => { fill(it, n); im.setMatrixAt(n, tmpM); im.setColorAt(n, colr); vis[n] = sunVisibility(pos.x, pos.y + 1.0, pos.z); });
      geo = geo.clone(); geo.setAttribute('iVis', new THREE.InstancedBufferAttribute(vis, 1)); im.geometry = geo;
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.frustumCulled = true; im.geometry.computeBoundingSphere(); im.geometry.boundingSphere.set(new THREE.Vector3(x0 + CELL / 2, 1500, z0 + CELL / 2), 5000);   // Zelle bleibt immer sichtbar (Culling macht die Zellenauswahl)
      this.scene.add(im); meshes.push(im);
    };
    make(this.geo.tus[lod], this.mats.tus, tus, ([x, z, veg], n) => {
      const y = heightAt(x, z), s = (.7 + r() * .9) * (lod === 2 ? 1.5 : 1) * (.7 + veg * .6);
      pos.set(x, y - .02, z); e.set((r() - .5) * .18, r() * 6.28, (r() - .5) * .18); q.setFromEuler(e); sc.set(s, s * (.8 + r() * .5), s); tmpM.compose(pos, q, sc);
      const k = .75 + r() * .5, g = Math.max(0, 1 - Math.hypot(x - -1905, z - 336) / 440); const dk = 1 - g * .28; colr.setRGB(k * dk * (.9 + r() * .2) * (1 - g * .5), k * dk * (1 + g * .12), k * dk * (.9 + r() * .15) * (1 - g * .7));   // am Wasserfall: grünes Gras
    });
    make(this.geo.bush[(ci + cj) & 1 ? 0 : 1], this.mats.bush, bush, ([x, z, veg], n) => {
      const y = heightAt(x, z), s = .55 + r() * 1.0; pos.set(x, y - .05, z); e.set(0, r() * 6.28, 0); q.setFromEuler(e); sc.set(s, s * (.7 + r() * .5), s); tmpM.compose(pos, q, sc);
      const kind = r(); if (kind < .55) colr.setRGB(.14, .26, .05); else if (kind < .8) colr.setRGB(.26, .28, .07); else colr.setRGB(.2, .12, .05); colr.multiplyScalar(.85 + r() * .3);
    });
    for (let v = 0; v < 5; v++) {
      const sub = rock.filter((_, n) => n % 5 === v);
      make(this.geo.rock[v], this.mats.rock, sub, ([x, z, sl], n) => {
        const y = heightAt(x, z), big = Math.pow(r(), 3.2), s = .18 + big * (lod === 0 ? 2.6 : 3.4) + sl * .4;
        pos.set(x, y + s * .1, z); e.set((r() - .5) * .6, r() * 6.28, (r() - .5) * .6); q.setFromEuler(e); sc.set(s * (.8 + r() * .5), s * (.55 + r() * .4), s * (.8 + r() * .5)); tmpM.compose(pos, q, sc);
        const k = .8 + r() * .35; colr.setRGB(k, k, k);
      });
    }
    for (let v = 0; v < 3; v++) {
      const sub = peb.filter((_, n) => n % 3 === v);
      make(this.geo.pebble[v], this.mats.rock, sub, ([x, z, sl], n) => {
        const y = heightAt(x, z), s = .016 + Math.pow(r(), 2.6) * .075;
        pos.set(x, y + s * .15, z); e.set((r() - .5) * .8, r() * 6.28, (r() - .5) * .8); q.setFromEuler(e); sc.set(s * (.8 + r() * .5), s * (.6 + r() * .5), s * (.8 + r() * .5)); tmpM.compose(pos, q, sc);
        const k = .65 + r() * .6; colr.setRGB(k * (.9 + r() * .2), k * (.85 + r() * .15), k * (.8 + r() * .2));
      });
    }
    return { lod, meshes };
  }
}
