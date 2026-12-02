// Weltdaten: Höhenfeld, Masken, Orte. Liefert auch die CPU-Abfragen (Kollision, Pflanzenplatzierung).
import * as THREE from 'three/webgpu';

export const W = { size: 8000, n: 2048, half: 4000, hmax: 2400, hoff: -100, cell: 8000 / 2048 };
export let heights = null;           // Float32Array n*n (Meter über Bezug)
export let mask = null;              // Uint8Array n*n*4: R Schlacke, G Bewuchs, B Nässe, A Weg
export let info = null;              // world.json

// schnelle Float->Half Umwandlung (IEEE 754)
const _f = new Float32Array(1), _u = new Uint32Array(_f.buffer);
export function f2h(v) {
  _f[0] = v; const x = _u[0], s = (x >> 16) & 0x8000; let e = ((x >> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) return s; if (e >= 31) return s | 0x7c00;
  return s | (e << 10) | (m >> 13);
}

export async function loadWorld(onProgress = () => { }) {
  const [wj, hb, mk] = await Promise.all([
    fetch('/data/world.json').then(r => r.json()),
    fetch('/data/height.bin').then(async r => { const b = await r.arrayBuffer(); onProgress(.35); return b; }),
    fetch('/data/mask.png').then(r => r.arrayBuffer()).then(decodePNG),
  ]);
  info = wj; Object.assign(W, { size: wj.size, n: wj.n, half: wj.size / 2, hmax: wj.hmax, hoff: wj.hoff, cell: wj.size / wj.n });
  onProgress(.5);
  const N = W.n, D = new Int16Array(hb);
  heights = new Float32Array(N * N);
  const k = (W.hmax - W.hoff) / 65535, off = W.hoff;
  for (let j = 0; j < N; j++) { let acc = 0; for (let i = 0; i < N; i++) { acc += D[j * N + i]; heights[j * N + i] = acc * k + off; } }
  onProgress(.6);
  // RGBA16F: R=hi, G=lo (h = 16*(hi+lo)), B=nx, A=nz  (alles bilinear filterbar)
  const tex = new Uint16Array(N * N * 4), cell = W.cell;
  for (let j = 0; j < N; j++) {
    const jm = Math.max(0, j - 1), jp = Math.min(N - 1, j + 1);
    for (let i = 0; i < N; i++) {
      const im = Math.max(0, i - 1), ip = Math.min(N - 1, i + 1), o = j * N + i, h = heights[o] + 200;   // +200: nie negativ
      const gx = (heights[j * N + ip] - heights[j * N + im]) / ((ip - im) * cell), gz = (heights[jp * N + i] - heights[jm * N + i]) / ((jp - jm) * cell);
      const il = 1 / Math.hypot(gx, 1, gz), hi = Math.floor(h / 16), lo = (h - hi * 16) / 16;
      tex[o * 4] = f2h(hi); tex[o * 4 + 1] = f2h(lo); tex[o * 4 + 2] = f2h(-gx * il); tex[o * 4 + 3] = f2h(-gz * il);
    }
    if ((j & 127) === 0) onProgress(.6 + .3 * j / N);
  }
  const heightTex = new THREE.DataTexture(tex, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  heightTex.minFilter = heightTex.magFilter = THREE.LinearFilter; heightTex.wrapS = heightTex.wrapT = THREE.ClampToEdgeWrapping; heightTex.generateMipmaps = false; heightTex.needsUpdate = true;
  mask = mk;
  const maskTex = new THREE.DataTexture(mk, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  maskTex.minFilter = THREE.LinearMipmapLinearFilter; maskTex.magFilter = THREE.LinearFilter; maskTex.generateMipmaps = true; maskTex.wrapS = maskTex.wrapT = THREE.ClampToEdgeWrapping; maskTex.needsUpdate = true;
  onProgress(.95);
  return { heightTex, maskTex, info: wj };
}

// Minimaler PNG-Decoder für unsere eigenen Dateien (8 Bit RGBA, Filter 0)
async function decodePNG(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf); let p = 8, w = 0, h = 0; const parts = [];
  while (p < u.length) { const len = dv.getUint32(p), type = String.fromCharCode(u[p + 4], u[p + 5], u[p + 6], u[p + 7]); if (type === 'IHDR') { w = dv.getUint32(p + 8); h = dv.getUint32(p + 12); } else if (type === 'IDAT') parts.push(u.subarray(p + 8, p + 8 + len)); p += 12 + len; }
  const cat = new Uint8Array(parts.reduce((a, b) => a + b.length, 0)); let o = 0; for (const q of parts) { cat.set(q, o); o += q.length; }
  const raw = new Uint8Array(await new Response(new Blob([cat]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const out = new Uint8Array(w * h * 4), row = w * 4; for (let y = 0; y < h; y++) out.set(raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1)), y * row);
  return out;
}
export function maskAt(x, z, ch) {   // ch: 0 Schlacke, 1 Bewuchs, 2 Nässe, 3 Weg  (0..1)
  const N = W.n, i = Math.max(0, Math.min(N - 1, Math.floor((x + W.half) / W.cell))), j = Math.max(0, Math.min(N - 1, Math.floor((z + W.half) / W.cell)));
  return mask[(j * N + i) * 4 + ch] / 255;
}

// ---------- CPU-Abfragen ----------
export function heightAt(x, z) {
  const N = W.n, fx = (x + W.half) / W.cell - .5, fz = (z + W.half) / W.cell - .5;
  const i = Math.max(0, Math.min(N - 2, Math.floor(fx))), j = Math.max(0, Math.min(N - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - i)), tz = Math.max(0, Math.min(1, fz - j)), o = j * N + i;
  return (heights[o] * (1 - tx) + heights[o + 1] * tx) * (1 - tz) + (heights[o + N] * (1 - tx) + heights[o + N + 1] * tx) * tz;
}
export function slopeAt(x, z) {
  const e = 2.5; return Math.hypot(heightAt(x + e, z) - heightAt(x - e, z), heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
}
export const inWorld = (x, z, m = 60) => Math.abs(x) < W.half - m && Math.abs(z) < W.half - m;
// Seen: liefert true, wenn (x,z) im verbotenen Wasser liegt (Emerald Lakes sind sauer, Blue Lake ist tapu)
export function inLake(x, z, margin = 0) {
  if (!info) return false;
  for (const p of info.pools) { const dx = x - p.x, dz = z - p.z, c = Math.cos(p.rot), s = Math.sin(p.rot), u = (dx * c + dz * s) / p.a, v = (-dx * s + dz * c) / p.b; if (Math.hypot(u, v) < 1.02 + margin / Math.min(p.a, p.b)) return true; }
  const b = info.blueLake; return Math.hypot(x - b.x, z - b.z) < b.r + margin;
}
export function distToPath(x, z) {
  const P = info.path; let d = 1e9;
  for (let i = 0; i < P.length - 1; i++) {
    const ax = P[i][0], az = P[i][1], bx = P[i + 1][0], bz = P[i + 1][1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return d;
}
// deterministischer Zufall (alle Spieler sehen dieselbe Welt)
export function rng(seed) { let a = seed | 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Spielbereich (Rest der Karte bleibt als Kulisse sichtbar)
export const PLAY = { x0: -2300, x1: 1850, z0: -1050, z1: 1700 };
export const inPlay = (x, z, m = 0) => x > PLAY.x0 + m && x < PLAY.x1 - m && z > PLAY.z0 + m && z < PLAY.z1 - m;

// Nur die sauren Emerald-Pools sind gesperrt; Blue Lake, Wasserfallbecken und Bach darf man betreten und darin schwimmen
export function inPool(x, z, margin = 0) {
  if (!info) return false;
  for (const p of info.pools) { const dx = x - p.x, dz = z - p.z, c = Math.cos(p.rot), s = Math.sin(p.rot), u = (dx * c + dz * s) / p.a, v = (-dx * s + dz * c) / p.b; if (Math.hypot(u, v) < 1.02 + margin / Math.min(p.a, p.b)) return true; }
  return false;
}
// Wasserspiegel an (x,z) oder null
export function waterAt(x, z) {
  if (!info) return null;
  const b = info.blueLake; if (Math.hypot(x - b.x, z - b.z) < b.r * 1.15) { if (heightAt(x, z) < b.y) return b.y; }
  const F = info.falls; if (F && F.pool.lvl && Math.hypot(x - F.pool.x, z - F.pool.z) < 15.5 && heightAt(x, z) < F.pool.lvl) return F.pool.lvl;
  if (F && F.pool && x < F.pool.x - 12 && x > F.pool.x - 70 && info.creek) { const C = info.creek; let bd = 1e9, bl = 0; for (let k = 0; k < C.length; k++) { const dx = x - C[k][0]; if (dx > 14 || dx < -14) continue; const d = Math.hypot(dx, z - C[k][1]); if (d < bd) { bd = d; bl = C[k][2] + .62; } } if (bd < 9 && heightAt(x, z) < bl - .02) return bl; }
  return null;
}

// Bach, Becken und Ufernässe: hier wachsen keine Pflanzen im Wasser
export function wetSpot(x, z) {
  for (const c of clearZones) if (Math.hypot(x - c.x, z - c.z) < c.r) return true;
  if (maskAt(x, z, 2) > .45) return true;
  const F = info && info.falls; if (F && F.pool && Math.hypot(x - F.pool.x, z - F.pool.z) < 21) return true;
  if (info && info.creek) { const C = info.creek; for (let k = 0; k < C.length; k++) { const dx = x - C[k][0]; if (dx > 7 || dx < -7) continue; if (Math.hypot(dx, z - C[k][1]) < 6.5) return true; } }
  if (F && F.pool && F.pool.outX != null && x < F.pool.outX && x > F.pool.outX - 95 && Math.abs(z - (340.8 + (-1944.7 - x) * .2)) < 15) return true;
  if (info && info.creek) { const C = info.creek; for (let k = 0; k < C.length; k++) { const dx = x - C[k][0]; if (dx > 7 || dx < -7) continue; if (Math.hypot(dx, z - C[k][1]) < 6.5) return true; } }
  return false;
}

// Feste Hindernisse (Hütte, Stationen): rechteckig, gedreht; r = Spielerradius
export const solids = [];
export function addSolid(x, z, hx, hz, yaw = 0) { solids.push({ x, z, hx, hz, c: Math.cos(yaw), s: Math.sin(yaw) }); }
export function inSolid(x, z, r = .4) {
  for (const b of solids) { const dx = x - b.x, dz = z - b.z, lx = dx * b.c - dz * b.s, lz = dx * b.s + dz * b.c; if (Math.abs(lx) < b.hx + r && Math.abs(lz) < b.hz + r) return true; }
  return false;
}

// Freigehaltene Flächen (kein Gras/Büsche): Hütte, Carport
export const clearZones = [];
export function addClear(x, z, r) { clearZones.push({ x, z, r }); }
