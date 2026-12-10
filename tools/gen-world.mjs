// Welt-Generator: Tongariro-Nationalpark (verkürzt, 8 x 8 km).
// Erzeugt: public/data/height.bin (16 Bit, zeilenweise Differenzen), public/data/mask.png (RGBA), public/data/world.json
// Aufruf: node tools/gen-world.mjs [--preview]
import fs from 'node:fs';
import zlib from 'node:zlib';

const N = 2048, SIZE = 8000, CELL = SIZE / N, HALF = SIZE / 2;
const HMAX = 2400;                       // gespeicherter Höhenbereich in Metern (über Bezug 900 m ü. M.)
const OUT = process.env.WORLD_OUT ? process.env.WORLD_OUT.replace(/\/?$/, '/') : new URL('../public/data/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now(), lap = (m) => console.log(((Date.now() - t0) / 1000).toFixed(1) + ' s  ' + m);

// ---------- Zufall und Rauschen ----------
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rnd = mulberry32(20261127);
const perm = new Uint8Array(512);
{ const p = Array.from({ length: 256 }, (_, i) => i); for (let i = 255; i > 0; i--) { const j = (rnd() * (i + 1)) | 0;[p[i], p[j]] = [p[j], p[i]]; } for (let i = 0; i < 512; i++) perm[i] = p[i & 255]; }
const GX = [1, -1, 1, -1, 1, -1, 0, 0], GY = [1, 1, -1, -1, 0, 0, 1, -1];
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function noise(x, y) {                    // Perlin, Werte ca. -0.7 .. 0.7
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, X = xi & 255, Y = yi & 255;
  const g = (h, dx, dy) => { const k = perm[h] & 7; return GX[k] * dx + GY[k] * dy; };
  const u = fade(xf), v = fade(yf);
  const a = perm[X] + Y, b = perm[X + 1] + Y;
  const n00 = g(perm[a], xf, yf), n10 = g(perm[b], xf - 1, yf), n01 = g(perm[a + 1], xf, yf - 1), n11 = g(perm[b + 1], xf - 1, yf - 1);
  return (n00 + u * (n10 - n00)) * (1 - v) + (n01 + u * (n11 - n01)) * v;
}
function fbm(x, y, oct = 5, lac = 2.03, gain = .5) { let s = 0, a = 1, n = 0; for (let i = 0; i < oct; i++) { s += a * noise(x, y); n += a; x = x * lac + 17.3; y = y * lac + 9.1; a *= gain; } return s / n; }
function ridged(x, y, oct = 5) { let s = 0, a = .5, w = 1; for (let i = 0; i < oct; i++) { let v = 1 - Math.abs(noise(x, y) * 1.4); v *= v; v *= w; w = Math.min(1, v * 1.7); s += v * a; x = x * 2.1 + 5.2; y = y * 2.1 + 1.3; a *= .5; } return s; }
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- Orte (Meter, +x Ost, +z Süd) ----------
const NG = { x: -120, z: 1450 };          // Ngāuruhoe
const RU = { x: -1300, z: 3500 };         // Ruapehu
const TO = { x: 80, z: -1250 };           // Tongariro (Gipfelmassiv)
const SC = { x: -380, z: -110, r: 430 };  // South Crater (Ebene)
const CC = { x: 950, z: -430, r: 480 };   // Central Crater (Ebene)
const EM = { x: 450, z: -235, r: 290 };   // Emerald-Lakes-Terrasse
const BL = { x: 700, z: -690, r: 280 };  // Blue-Lake-Krater
const RIDGE = [[-120, -450], [90, -420], [330, -330]];   // Kamm des Red Crater
// Emerald Lakes: unregelmäßige, längliche Becken auf einer flachen Sinterterrasse (wie auf den Fotos)
const POOLS = [{ x: 430, z: -240, a: 62, b: 40, rot: -.5, color: 'emerald', name: 'Emerald Lake' }, { x: 506, z: -176, a: 27, b: 20, rot: .3, color: 'pale', name: 'Emerald Lake' }, { x: 350, z: -186, a: 21, b: 15, rot: -.2, color: 'teal', name: 'Emerald Lake' }];
for (const p of POOLS) p.r = (p.a + p.b) / 2;
function poolQ(p, x, z) {   // normierte, verzerrte Ellipsen-Distanz (1 = Uferlinie)
  const dx = x - p.x, dz = z - p.z, c = Math.cos(p.rot), s = Math.sin(p.rot), u = (dx * c + dz * s) / p.a, v = (-dx * s + dz * c) / p.b;
  return Math.hypot(u, v) * (1 + .2 * fbm(x / 38 + p.x * .01, z / 38, 3) + .08 * noise(x / 13, z / 13));
}
const PATH = [[-740, -70], [-380, -150], [-120, -280], [70, -380], [200, -400], [310, -350], [380, -328], [455, -318], [535, -285]];

// ---------- Grundfeld ----------
function cone(x, z, cx, cz, R, H, p, t0, crD, seed) {
  const dx = x - cx, dz = z - cz, d = Math.hypot(dx, dz); if (d >= R) return 0;
  const t = d / R, tt = Math.max(t, t0);
  let h = H * Math.pow(1 - tt, p);
  if (t < t0) h -= crD * (1 - (t / t0) ** 2);
  return h;
}
const dist2seg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
const distPoly = (x, z, P) => { let d = 1e9; for (let i = 0; i < P.length - 1; i++) d = Math.min(d, dist2seg(x, z, P[i], P[i + 1])); return d; };

const H = new Float32Array(N * N);
function baseHeight(x, z) {
  // Domänenverzerrung für natürliche Formen
  const wx = x + fbm(x / 1400 + 3, z / 1400, 3) * 520, wz = z + fbm(x / 1400, z / 1400 + 8, 3) * 520;
  let h = 700 + fbm(x / 1700, z / 1700, 4) * 90;
  // Täler: Mangatepopo im Westen, Ketetahi im Nordosten, Rangipo-Wüste im Süden
  h -= 520 * sm(-1500, -3900, x);
  h -= 470 * sm(900, 3500, (x - z) / 1.414);
  h -= 120 * sm(1200, 3900, -z) + 60 * sm(3000, 4000, Math.abs(x));
  // Vulkane
  // Ngāuruhoe: nahezu perfekter Kegel (unverzerrt), ~34 Grad Flankenneigung, Rinnen strahlenförmig
  const ngAng = Math.atan2(z - NG.z, x - NG.x), ngD = Math.hypot(x - NG.x, z - NG.z);
  let ng = cone(x, z, NG.x, NG.z, 1500, 800, 1.25, .05, 80, 1);
  ng *= 1 + .13 * Math.pow(Math.abs(Math.sin(ngAng * 17 + noise(Math.cos(ngAng) * 2.2, Math.sin(ngAng) * 2.2) * 4)), .7) * sm(.06, .45, ngD / 1500) - .06;
  h += ng;
  let ru = cone(wx, wz, RU.x, RU.z, 2700, 800, 1.25, .03, 110, 2) + cone(wx, wz, RU.x + 900, RU.z - 700, 2100, 420, 1.3, .03, 0, 3) + cone(wx, wz, RU.x - 1000, RU.z + 400, 2000, 380, 1.3, .03, 0, 4) + cone(wx, wz, RU.x + 300, RU.z + 900, 1600, 250, 1.3, .03, 0, 5);
  ru *= .82 + .36 * ridged(wx / 900, wz / 900, 5);
  h += ru;
  h += (cone(wx, wz, TO.x, TO.z, 2300, 430, 1.25, .1, 70, 6) + cone(wx, wz, TO.x + 850, TO.z + 150, 1300, 230, 1.35, .13, 60, 7) + cone(wx, wz, TO.x - 900, TO.z + 450, 1100, 170, 1.4, .1, 40, 8)) * (.8 + .5 * ridged(wx / 500, wz / 500, 4));
  // Gebirgsränder rund um das Hochplateau (damit der Horizont in alle Richtungen lebt)
  h += (ridged(wx / 1900 + 11, wz / 1900, 5) * 330 - 70) * sm(1400, 3200, Math.hypot(x, z)) * (1 - sm(3300, 3950, Math.hypot(x, z)) * .6);
  // Ebenen (Krater) abflachen
  const flat = (c, elev, soft, rim) => { const wr = c.r * (1 + .28 * fbm(x / 420 + c.x, z / 420, 3)), d = Math.hypot(x - c.x, z - c.z), k = 1 - sm(wr, wr + soft, d); h = lerp(h, elev + fbm(x / 60, z / 60, 2) * 2.2, k); h += rim * Math.exp(-Math.pow((d - wr - soft * .7) / (soft * .45), 2)) * (.6 + .8 * fbm(x / 250, z / 250, 3)); };
  flat(SC, 705, 260, 85); flat(CC, 700, 300, 60);
  // Red-Crater-Kamm und Krater
  let rd = 1e9; for (let i = 0; i < RIDGE.length - 1; i++) rd = Math.min(rd, dist2seg(x, z, RIDGE[i], RIDGE[i + 1]));
  h += 255 * Math.pow(Math.cos(clamp(rd / 190, 0, 1) * Math.PI / 2), 1.8) * (.85 + .3 * fbm(x / 300, z / 300, 3));
  const rcd = Math.hypot(x - 170, z + 225);
  h -= 190 * Math.pow(1 - sm(0, 150, rcd), 1.5);                    // Krater südlich des Kamms
  // Emerald-Terrasse und Blue-Lake-Krater
  { const d = Math.hypot(x - EM.x, z - EM.z), k = 1 - sm(EM.r * .6, EM.r + 160, d); h = lerp(h, 790 + fbm(x / 90, z / 90, 2) * 3, k * .92); }
  { const d = Math.hypot(x - BL.x, z - BL.z); h += 55 * Math.exp(-Math.pow((d - BL.r) / 70, 2)); h = lerp(h, 652 + fbm(x / 70, z / 70, 2) * 2, 1 - sm(BL.r * .55, BL.r * .85, d)); }
  // Becken der Emerald Lakes
  for (const p of POOLS) {
    const q = poolQ(p, x, z);
    h = lerp(h, 790.6 + fbm(x / 30, z / 30, 2) * .22, 1 - sm(1.25, 2.1, q));          // flache Terrasse
    h -= (3.2 + .05 * p.a) * (1 - sm(.3, 1.0, q));                                       // sanft abfallendes Becken
    h += .5 * Math.exp(-Math.pow((q - 1.08) / .1, 2));                                    // heller Sinterrand
  }
  return h;
}
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = baseHeight((i + .5) * CELL - HALF, (j + .5) * CELL - HALF);
lap('Grundform');

// ---------- Feindetail: zerklüftet an Hängen, glatt in Ebenen ----------
const slopeAt = (i, j) => { const a = H[j * N + Math.min(N - 1, i + 1)], b = H[j * N + Math.max(0, i - 1)], c = H[Math.min(N - 1, j + 1) * N + i], d = H[Math.max(0, j - 1) * N + i]; return Math.hypot(a - b, c - d) / (2 * CELL); };
{
  const S = new Float32Array(N * N); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) S[j * N + i] = slopeAt(i, j);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF, s = S[j * N + i], sa = sm(.12, .75, s);
    const hi = clamp((H[j * N + i] - 700) / 500, 0, 1);
    let d = ridged(x / 180, z / 180, 5) * 38 + ridged(x / 60 + 40, z / 60, 4) * 9 + fbm(x / 22, z / 22, 3) * 2.2;
    d = (d - 18) * (.15 + sa * 1.2) * (.5 + .5 * hi);
    const flatLow = 1 - sm(.03, .16, s);
    H[j * N + i] += d + fbm(x / 14, z / 14, 3) * 1.1 * (.5 + flatLow);
  }
  lap('Feindetail');
}

// ---------- Wassererosion (Tropfen) ----------
function erode(drops) {
  const inertia = .06, capacityK = 5, minCap = .01, deposit = .25, erodeK = .28, evap = .012, grav = 4, life = 48, R = 2;
  const brush = []; let ws = 0; for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const d = Math.hypot(di, dj); if (d <= R) { const w = 1 - d / (R + 1); brush.push([di, dj, w]); ws += w; } } for (const b of brush) b[2] /= ws;
  for (let n = 0; n < drops; n++) {
    let px = 6 + rnd() * (N - 12), pz = 6 + rnd() * (N - 12);
    // bevorzugt an Hängen starten
    const s0 = slopeAt(px | 0, pz | 0); if (rnd() > Math.min(1, .15 + s0 * 2.5)) { n--; if (rnd() < .5) continue; }
    let dx = 0, dz = 0, speed = 1, water = 1, sed = 0;
    for (let l = 0; l < life; l++) {
      const ix = px | 0, iz = pz | 0; if (ix < 3 || iz < 3 || ix >= N - 4 || iz >= N - 4) break;
      const fx = px - ix, fz = pz - iz, o = iz * N + ix;
      const h00 = H[o], h10 = H[o + 1], h01 = H[o + N], h11 = H[o + N + 1];
      const gx = (h10 - h00) * (1 - fz) + (h11 - h01) * fz, gz = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      dx = dx * inertia - gx * (1 - inertia); dz = dz * inertia - gz * (1 - inertia);
      const len = Math.hypot(dx, dz) || 1; dx /= len; dz /= len;
      px += dx; pz += dz; if (px < 3 || pz < 3 || px >= N - 4 || pz >= N - 4) break;
      const nh = H[(pz | 0) * N + (px | 0)] * 1, hOld = h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
      const fx2 = px - (px | 0), fz2 = pz - (pz | 0), o2 = (pz | 0) * N + (px | 0);
      const hNew = H[o2] * (1 - fx2) * (1 - fz2) + H[o2 + 1] * fx2 * (1 - fz2) + H[o2 + N] * (1 - fx2) * fz2 + H[o2 + N + 1] * fx2 * fz2;
      const dh = hNew - hOld;
      const cap = Math.max(-dh * speed * water * capacityK, minCap);
      if (sed > cap || dh > 0) {
        const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * deposit; sed -= amt;
        H[o] += amt * (1 - fx) * (1 - fz); H[o + 1] += amt * fx * (1 - fz); H[o + N] += amt * (1 - fx) * fz; H[o + N + 1] += amt * fx * fz;
      } else {
        const amt = Math.min((cap - sed) * erodeK, -dh);
        for (const [di, dj, w] of brush) { const k = (iz + dj) * N + ix + di; const take = Math.min(amt * w, H[k] * .5); H[k] -= take; sed += take; }
      }
      speed = Math.sqrt(Math.max(0, speed * speed + dh * grav)); water *= (1 - evap);
      if (water < .01) break;
    }
  }
}
erode(520000); lap('Erosion');

// ---------- Thermische Erosion (Schutthalden, Böschungswinkel) ----------
{
  const tmax = Math.tan(36 * Math.PI / 180) * CELL;
  for (let it = 0; it < 14; it++) for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
    const o = j * N + i, h = H[o]; let best = 0, bo = -1, tot = 0;
    for (const k of [1, -1, N, -N]) { const d = h - H[o + k]; if (d > tmax) { tot += d - tmax; if (d > best) { best = d; bo = o + k; } } }
    if (bo >= 0) { const m = (best - tmax) * .35; H[o] -= m; H[bo] += m; }
  }
  lap('Thermische Erosion');
}
// leicht glätten (Rasterartefakte)
{ const T = new Float32Array(H); for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const o = j * N + i; H[o] = T[o] * .5 + (T[o - 1] + T[o + 1] + T[o - N] + T[o + N]) * .125; } }

// ---------- Wege und Seebecken einarbeiten ----------
const pathPts = [];     // dichte Wegpunkte (Catmull-Rom)
const pathPts2 = [];    // Stichweg zum Wasserfall
{
  const P = PATH, cr = (p0, p1, p2, p3, t) => .5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
  for (let i = 0; i < P.length - 1; i++) for (let t = 0; t < 1; t += .05) { const a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; pathPts.push([cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t)]); }
  pathPts.push(P[P.length - 1]);
}
// Weg: Gelände entlang des Weges etwas einebnen (Querneigung)
const hAt = (x, z) => { const fx = (x + HALF) / CELL - .5, fz = (z + HALF) / CELL - .5, i = clamp(Math.floor(fx), 0, N - 2), j = clamp(Math.floor(fz), 0, N - 2), tx = fx - i, tz = fz - j; const o = j * N + i; return (H[o] * (1 - tx) + H[o + 1] * tx) * (1 - tz) + (H[o + N] * (1 - tx) + H[o + N + 1] * tx) * tz; };
for (let k = 0; k < pathPts.length - 1; k++) {
  const [x0, z0] = pathPts[k], [x1, z1] = pathPts[k + 1], hc = hAt(x0, z0), dxn = x1 - x0, dzn = z1 - z0, L = Math.hypot(dxn, dzn) || 1, nx = -dzn / L, nz = dxn / L;
  for (let s = -5; s <= 5; s += CELL * .5) { const x = x0 + nx * s, z = z0 + nz * s, i = Math.round((x + HALF) / CELL - .5), j = Math.round((z + HALF) / CELL - .5); if (i < 0 || j < 0 || i >= N || j >= N) continue; const w = 1 - sm(1.5, 5, Math.abs(s)); H[j * N + i] = lerp(H[j * N + i], hc - .15, w * .8); }
}
lap('Wege');

// ---------- Taranaki Falls: Lavastrom-Rand (Felskante), Bach über die Ebene, Plunge-Pool ----------
const FDX = 3160, FDZ = -950;   // Wasserfall auf die Zentralebene verschoben (alle Wege <= 500 m)
const FALLS = { x: -1870 + FDX, z: 330 + FDZ, drop: 27 };
const CREEK = [[1540, -590], [1470, -608], [1405, -620], [1345, -625], [1290, -620], [1230, -613], [1180, -607], [1130, -615]];
const ROAD = [[1530, -830], [1495, -800], [1450, -770], [1400, -745], [1340, -725], [1290, -705]];
const PATH2 = [[-1815, 548], [-1860, 520], [-1893, 478], [-1928, 436], [-1960, 400], [-1985, 372]].map(([x, z]) => [x + FDX, z + FDZ]);
const frontX = (z) => FALLS.x - 46 * Math.max(0, 1 - Math.pow((z - FALLS.z) / 96, 2)) + (fbm(z / 24 + 5, 2.5, 3) - .0) * 16;
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF; if (x > FALLS.x + 370 || x < FALLS.x - 530 || Math.abs(z - FALLS.z) > 130) continue;
  const xf = frontX(z), west = xf - x; if (west <= -2) continue;
  const dz = Math.abs(z - FALLS.z) + (fbm(z / 40 + 9, 2.5, 3) - .5) * 60, lat = Math.pow(1 - sm(20, 135, dz), 1.3);
  const talus = sm(0, 1.7, west) + (fbm(x / 9, z / 9, 3) - .5) * .05 * sm(0, 6, west);   // drei Stufen: 13 m, 8 m, 5 m mit Absätzen
  H[j * N + i] -= FALLS.drop * Math.min(1, talus) * lat * (1 - sm(80, 240, west));
}
// Bachverlauf (Catmull-Rom, dicht) und Sohle: monoton fallend, folgt der Oberfläche (springt an der Kante)
const creekPts = [];
{ const P = CREEK, cr = (a, b, c, d, t) => .5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t);
  for (let i = 0; i < P.length - 1; i++) { const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]), n = Math.max(2, Math.round(L / 5)); for (let k = 0; k < n; k++) { const t = k / n, a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(P.length - 1, i + 2)]; creekPts.push([cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t), 0]); } }
  creekPts.push([...P[P.length - 1], 0]);
}
{
  let prev = 1e9;
  for (const q of creekPts) { let m = 0, c = 0; for (let a = -1; a <= 1; a++) { m += hAt(q[0] + a * 2, q[1]); c++; } const h0 = m / c - .95; q[2] = Math.min(h0, prev - .04); prev = q[2]; }
}
const creekD = (x, z) => { let d = 1e9, bi = 0, bt = 0; for (let k = 0; k < creekPts.length - 1; k++) { const a = creekPts[k], b = creekPts[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)), dd = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); if (dd < d) { d = dd; bi = k; bt = t; } } return [d, creekPts[bi][2] * (1 - bt) + creekPts[bi + 1][2] * bt]; };
// ===== Taranaki Falls, sauber neu aufgebaut (nach Foto): Klippe -> kleiner Plunge-Pool -> flaches Kiesbett mit dünnem, mäandrierendem Bach -> Stromschnellen =====
let lipK = 0; { let best = 0; for (let k = 1; k < creekPts.length; k++) { const dd = creekPts[k - 1][2] - creekPts[k][2]; if (dd > best && Math.abs(creekPts[k][0] - FALLS.x) < 120) { best = dd; lipK = k; } } }
const lip = creekPts[lipK - 1], foot = creekPts[Math.min(creekPts.length - 1, lipK + 3)];
const B0 = hAt(lip[0] - 45, lip[1] + 2); let XB = lip[0] - 4; while (XB > lip[0] - 45 && hAt(XB, lip[1] + 2) > B0 + 2.2) XB--;   // tatsächlicher Fuß der Felswand
const XF = XB + 1, Y0 = B0 + .6, PC = [XB - 1.5, lip[1] + 2], L = Y0 - .5, RR = 21, BEDLEN = 58;
console.log('Wandfuß bei x =', XB, ' Grund', B0.toFixed(1));
const FlA = (x) => L - .3 - .045 * Math.max(0, XF - x - 24);            // Bachsohle (Meter) im Kiesbett
// Mäander und Sohle der Bachpunkte unterhalb der Klippe
for (const q of creekPts) { const u = XF - q[0]; if (u > 4 && u < 150) q[1] += 5.5 * Math.sin(u / 17) * sm(12, 42, u) * (1 - sm(100, 150, u)); }
for (const q of creekPts) { const u = XF - q[0]; if (u > 4 && u <= BEDLEN) q[2] = FlA(q[0]) - .32; }
// oberhalb der Klippe: Bachbett einschneiden
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF; if (x > CREEK[0][0] + 30 || x < XF + 3 || z < FALLS.z - 130 || z > FALLS.z + 130) continue;
  const [d, bed] = creekD(x, z); if (d > 26) continue;
  const bank = bed + .35 + Math.max(0, d - 5.2) * .9, k = H[j * N + i];
  if (bank < k) H[j * N + i] = bank; else if (d < 9) H[j * N + i] = k + (bed + .45 - k) * (1 - sm(5.5, 11, d));
}
// Kiesbett: flache Terrasse mit leichtem Gefälle, schmale Rinne, danach Rampe (Stromschnellen) in das natürliche Gelände
const COB = new Float32Array(N * N);
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF; if (x > XF + 3 || x < XF - 105 || z < PC[1] - 70 || z > PC[1] + 80) continue;
  const [d] = creekD(x, z); if (d > 30) continue;
  const fl = FlA(x), hb = fl + 1.0 + (noise(x / 6, z / 6) - .5) * .55 + sm(7, 16, d) * .6, hc = fl - .85 + (noise(x / 3.2 + 7, z / 3.2) - .5) * .6 * (1 - sm(6, 9.5, d)) + 1.85 * sm(4.5, 9.5, d), T = Math.min(hb, hc);
  const w = (1 - sm(11, 22, d)) * sm(XF + 3, XF - 8, x) * (1 - sm(XF - 60, XF - 100, x)), o = j * N + i;
  H[o] += (T - H[o]) * w; COB[o] = Math.max(COB[o], w * (1 - sm(XF - 62, XF - 80, x)));
}
// Plunge-Pool: glatte Schüssel mit sanfter Böschung, Spiegel L
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF, ddx = x - PC[0], d = Math.hypot(ddx > 0 ? ddx * .72 : ddx, z - PC[1]); if (d > RR * 1.6 || x > XB + 14) continue;
  if (x > XB + 3.5 && H[j * N + i] > L + 3.2) continue;   // Becken bis an die Wand, ohne die Wand selbst anzuschneiden   // zur Felswand hin gestreckt: Wasser reicht bis an die Wand
  const q = d / RR, rim = FlA(PC[0]) + 1.0, bowl = (L - 2.6) + (rim - (L - 2.6)) * sm(0, 1, q), o = j * N + i;
  if (q < 1.5) { const w = 1 - sm(1.0, 1.5, q); H[o] = Math.min(H[o], bowl) * w + H[o] * (1 - w) * 1 + (bowl < H[o] ? 0 : 0); if (bowl < H[o]) H[o] = H[o]; }
  if (q < 1) { H[o] = Math.min(H[o], bowl); COB[o] = Math.max(COB[o], 1 - sm(.7, 1, q)); }
}
// weiter unten: Bachbett normal einschneiden (Sohle folgt dem Gelände)
{ let prev = FlA(XF - BEDLEN) - .32; for (const q of creekPts) { const u = XF - q[0]; if (u <= BEDLEN) continue; let m = 0, c = 0; for (let a = -1; a <= 1; a++) { m += hAt(q[0] + a * 2, q[1]); c++; } q[2] = Math.min(m / c - .95, prev - .03); prev = q[2]; } }
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF; if (x > XF - BEDLEN + 4 || x < CREEK[CREEK.length - 1][0] - 40 || z < FALLS.z - 130 || z > FALLS.z + 130) continue;
  const [d, bed] = creekD(x, z); if (d > 26) continue;
  const bank = bed + .35 + Math.max(0, d - 5.2) * .9, k = H[j * N + i];
  if (bank < k) H[j * N + i] = bank; else if (d < 9) H[j * N + i] = k + (bed + .45 - k) * (1 - sm(5.5, 11, d));
}
// Zulauf: der Bach mündet in den Blue Lake (Schlucht durch den Kraterrand, Sohle fällt gleichmäßig bis unter den Seespiegel)
{
  const INL = [[1130, -615], [1060, -635], [990, -655], [920, -672], [870, -684], [840, -690]], pts = [];
  for (let i = 0; i < INL.length - 1; i++) { const L2 = Math.hypot(INL[i + 1][0] - INL[i][0], INL[i + 1][1] - INL[i][1]), n = Math.max(2, Math.round(L2 / 5)); for (let k = 0; k < n; k++) { const t = k / n; pts.push([INL[i][0] + (INL[i + 1][0] - INL[i][0]) * t, INL[i][1] + (INL[i + 1][1] - INL[i][1]) * t]); } }
  pts.push(INL[INL.length - 1]);
  const b0 = creekPts[creekPts.length - 1][2], b1 = 670.6; pts.forEach((q, k) => { q[2] = b0 + (b1 - b0) * Math.pow(k / (pts.length - 1), .8); });
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF; if (x < 720 || x > 1260 || z < -830 || z > -470) continue;
    let d = 1e9, bed = 0; for (let k = 0; k < pts.length - 1; k++) { const a = pts[k], b = pts[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)), dd = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); if (dd < d) { d = dd; bed = a[2] + (b[2] - a[2]) * t; } }
    if (d > 120) continue; const bank = bed + .35 + Math.max(0, d - 5.2) * .5, o = j * N + i; if (bank < H[o]) H[o] = bank;
  }
  for (let k = 1; k < pts.length; k++) creekPts.push(pts[k]);
}
const poolC = PC, PL = L, poolBed = L - 2.6;
console.log('Wasserfall: Kante', lip.map(v => v.toFixed(0)).join(','), 'Fuß', foot.map(v => v.toFixed(0)).join(','), 'Pool', PC.map(v => v.toFixed(0)).join(','), 'Pegel', L.toFixed(1));
// Kleiner See Nr. 3: Becken nachträglich sauber einarbeiten (Gelände dort war fast eben -> Wasser wirkte weiß)
{
  const p = POOLS[2], L = 788.2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF; if (Math.abs(x - p.x) > 60 || Math.abs(z - p.z) > 60) continue;
    const q = poolQ(p, x, z); if (q > 1.9) continue;
    const bowl = L - 3.6 * (1 - sm(.2, .95, q)), rim = L + .55 + .25 * sm(1.1, 1.8, q), target = q < 1 ? bowl : rim, w = 1 - sm(1.25, 1.9, q);
    H[j * N + i] += (target - H[j * N + i]) * w * (q < 1 ? 1 : .9);
  }
}
lap('Wasserfall');
// ---------- Autostraßen (Trampelpfade): Absturzstelle <-> Emerald Lakes <-> Blue Lake, Absturzstelle <-> Wasserfall-Parkplatz ----------
const ROADM = new Float32Array(N * N).fill(99);
const roadsOut = [];
{
  const G = 4, GN = Math.floor(N / G), gh = (gi, gj) => H[(gj * G + 2) * N + gi * G + 2];   // grobes Raster (16 m)
  const gx = (x) => Math.round((x + HALF) / (CELL * G)), gz = (z) => Math.round((z + HALF) / (CELL * G)), wx = (i) => (i * G + 2 + .5) * CELL - HALF;
  const blocked = (i, j) => { const x = wx(i), z = wx(j); for (const p of POOLS) if (poolQ(p, x, z) < 1.8) return true; if (Math.hypot(x - BL.x, z - BL.z) < BL.r * .68) return true; if (Math.hypot(x - poolC[0], z - poolC[1]) < 30) return true; if (Math.abs(x) > 3500 || Math.abs(z) > 3500) return true; return false; };
  const slopeG = (i, j) => { const a = gh(Math.min(GN - 1, i + 1), j), b = gh(Math.max(0, i - 1), j), c = gh(i, Math.min(GN - 1, j + 1)), d = gh(i, Math.max(0, j - 1)); return Math.hypot(a - b, c - d) / (2 * G * CELL); };
  const astar = (A, B) => {
    const si = gx(A[0]), sj = gz(A[1]), ti = gx(B[0]), tj = gz(B[1]), key = (i, j) => j * GN + i, dist = new Float32Array(GN * GN).fill(1e30), prev = new Int32Array(GN * GN).fill(-1), open = [[0, si, sj]]; dist[key(si, sj)] = 0;
    const heap = open; const push = (e) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let m = i, a = 2 * i + 1, b = a + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
    while (heap.length) {
      const [f, i, j] = pop(); if (i === ti && j === tj) break; if (f - Math.hypot(ti - i, tj - j) * G * CELL > dist[key(i, j)] + 1e-3 && false) continue;
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { if (!di && !dj) continue; const ni = i + di, nj = j + dj; if (ni < 1 || nj < 1 || ni >= GN - 1 || nj >= GN - 1 || blocked(ni, nj)) continue;
        const sl = Math.max(slopeG(ni, nj), Math.abs(gh(ni, nj) - gh(i, j)) / (Math.hypot(di, dj) * G * CELL)), st = Math.hypot(di, dj) * G * CELL; const c = st * (1 + Math.pow(sl / .22, 2) * 3 + (sl > .5 ? 400 : 0) + (inWaterG(ni, nj) ? 3 : 0));
        const nd = dist[key(i, j)] + c; if (nd < dist[key(ni, nj)]) { dist[key(ni, nj)] = nd; prev[key(ni, nj)] = key(i, j); push([nd + Math.hypot(ti - ni, tj - nj) * G * CELL, ni, nj]); } }
    }
    const out = []; let k = key(ti, tj); if (prev[k] < 0 && !(ti === si && tj === sj)) return null; while (k >= 0) { out.push([wx(k % GN), wx(Math.floor(k / GN))]); k = prev[k]; } return out.reverse();
  };
  const inWaterG = (i, j) => false;
  // Stützpunkte
  const CRASHP = [-60, -190], EMP = [480, -350], BLP = [800, -505], CARP = [1250, -575];
  const routes = [[CRASHP, EMP], [EMP, BLP], [BLP, [1000, -480], CARP]];
  for (const rt of routes) {
    const A = rt[0], B = rt[rt.length - 1]; let raw = []; for (let q = 0; q < rt.length - 1; q++) { const part = astar(rt[q], rt[q + 1]); if (!part) { raw = null; break; } raw = raw.concat(q ? part.slice(1) : part); }
    if (!raw) { console.log('Straße fehlt:', A, B); continue; }
    // glätten (gleitender Mittelwert) und auf 6 m verdichten
    let pts = raw.map(p => [p[0], p[1]]); for (let it = 0; it < 14; it++) pts = pts.map((p, i) => i === 0 || i === pts.length - 1 ? p : [(pts[i - 1][0] + p[0] * 2 + pts[i + 1][0]) / 4, (pts[i - 1][1] + p[1] * 2 + pts[i + 1][1]) / 4]);
    const dense = []; for (let i = 0; i < pts.length - 1; i++) { const L = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]), n = Math.max(1, Math.round(L / 5)); for (let k = 0; k < n; k++) dense.push([pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k / n, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k / n]); } dense.push(pts[pts.length - 1]);
    // Höhenprofil: gleitender Mittelwert (Planum), Gefälle begrenzen
    let hp = dense.map(p => hAt(p[0], p[1])); for (let it = 0; it < 3; it++) hp = hp.map((v, i) => { let a = 0, c = 0; for (let k = -4; k <= 4; k++) { const j = i + k; if (j >= 0 && j < hp.length) { a += hp[j]; c++; } } return a / c; });
    for (let i = 1; i < hp.length; i++) hp[i] = Math.max(hp[i - 1] - .2 * 5, Math.min(hp[i - 1] + .2 * 5, hp[i]));
    for (let i = hp.length - 2; i >= 0; i--) hp[i] = Math.max(hp[i + 1] - .2 * 5, Math.min(hp[i + 1] + .2 * 5, hp[i]));
    // in das Gelände schneiden/auffüllen
    const R0 = 6.5, R1 = 80;
    dense.forEach((p, k) => { const r = Math.ceil(R1 / CELL) + 1, ci = Math.floor((p[0] + HALF) / CELL), cj = Math.floor((p[1] + HALF) / CELL); for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= N || j >= N) continue; const x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF, d = Math.hypot(x - p[0], z - p[1]); if (d > R1) continue; const o = j * N + i; if (d < ROADM[o]) ROADM[o] = d; if (poolQ(POOLS[0], x, z) < 1.6 || poolQ(POOLS[1], x, z) < 1.6 || poolQ(POOLS[2], x, z) < 1.6 || Math.hypot(x - FALLS.x, z - FALLS.z) < 150 || Math.hypot(x - BL.x, z - BL.z) < BL.r * .7) continue;
      const tgt = hp[k] + (d <= R0 ? 0 : Math.min(25, (d - R0) * .22)), w = d <= 14 ? 1 - sm(R0, 14, d) * .3 : .8 * (1 - sm(14, R1, d));   // breites offenes Tal statt Schlucht: Berge zwischen den Stationen werden abgetragen
      if (H[o] > tgt) H[o] += (tgt - H[o]) * w; else if (d <= 14) H[o] += (tgt - H[o]) * w; } });
    roadsOut.push(dense.map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]));
    console.log('Straße', A, '->', B, (dense.length * 5 / 1000).toFixed(1), 'km');
  }
}
lap('Straßen');


for (const [n, c] of Object.entries({ Ngauruhoe: NG, Ruapehu: RU, Tongariro: TO, 'South Crater': SC, 'Central Crater': CC, 'Emerald-Terrasse': EM })) { let mx = -1e9; for (let dj = -40; dj <= 40; dj++) for (let di = -40; di <= 40; di++) { const i = Math.round((c.x + HALF) / CELL) + di, j = Math.round((c.z + HALF) / CELL) + dj; if (i >= 0 && j >= 0 && i < N && j < N) mx = Math.max(mx, H[j * N + i]); } console.log('  ' + n.padEnd(18), 'max ca.', (mx + 900).toFixed(0), 'm ü. M.'); }
// ---------- Ausgabe Höhen (16 Bit, Zeilen-Differenzen) ----------
let hmin = 1e9, hmax = -1e9; for (let i = 0; i < N * N; i++) { hmin = Math.min(hmin, H[i]); hmax = Math.max(hmax, H[i]); }
console.log('Höhe min/max:', hmin.toFixed(0), hmax.toFixed(0), '(Meter über Bezug 900 m)');
const U16 = new Uint16Array(N * N); for (let i = 0; i < N * N; i++) U16[i] = clamp(Math.round((H[i] + 100) / (HMAX + 100) * 65535), 0, 65535);
{
  const D = new Int16Array(N * N); for (let j = 0; j < N; j++) { let prev = 0; for (let i = 0; i < N; i++) { const v = U16[j * N + i]; D[j * N + i] = v - prev; prev = v; } }
  fs.writeFileSync(OUT + 'height.bin', Buffer.from(D.buffer));
  console.log('height.bin', (D.byteLength / 1e6).toFixed(1), 'MB roh,', (zlib.gzipSync(Buffer.from(D.buffer)).length / 1e6).toFixed(1), 'MB gzip');
}

// ---------- Masken ----------
const world_bl_r = BL.r * .62; const M = new Uint8Array(N * N * 4); const roadPts = [];
{
  const NP = pathPts;
  for (let i = 0; i < PATH2.length - 1; i++) { const [ax, az] = PATH2[i], [bx, bz] = PATH2[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 4); for (let k = 0; k <= n; k++) pathPts2.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); }
  for (let i = 0; i < ROAD.length - 1; i++) { const [ax, az] = ROAD[i], [bx, bz] = ROAD[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.ceil(L / 4); for (let k = 0; k <= n; k++) roadPts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); }
  const roadD = (x, z) => { let d = 99; if (x > -1900 && x < -1300 && z > 500 && z < 760) for (let k = 0; k < roadPts.length - 1; k++) { const a = roadPts[k], b = roadPts[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)); d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return d; };
  const trailD2 = (x, z) => { let d = 99; for (let k = 0; k < pathPts2.length - 1; k++) { const a = pathPts2[k], b = pathPts2[k + 1], dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)); d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return d; };
  // Kandidaten für schnelle Wegdistanz: Raster
  const GR = 64, grid = new Map(); const key = (a, b) => a * 1000 + b;
  NP.forEach((p, idx) => { const gi = Math.floor((p[0] + HALF) / (SIZE / GR)), gj = Math.floor((p[1] + HALF) / (SIZE / GR)); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(gi + a, gj + b); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(idx); } });
  const trailD = (x, z) => { const gi = Math.floor((x + HALF) / (SIZE / GR)), gj = Math.floor((z + HALF) / (SIZE / GR)); const c = grid.get(key(gi, gj)); if (!c) return 99; let d = 99; for (const idx of c) { if (idx >= NP.length - 1) continue; d = Math.min(d, dist2seg(x, z, NP[idx], NP[idx + 1])); } return d; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const o = j * N + i, x = (i + .5) * CELL - HALF, z = (j + .5) * CELL - HALF, h = H[o], s = slopeAt(i, j);
    // Rot: Schlacke nahe Red Crater / Emerald-Terrasse / Ngāuruhoe-Hänge
    const dRC = Math.hypot(x - 230, z + 290), dNG = Math.hypot(x - NG.x, z - NG.z), dTO = Math.hypot(x - TO.x, z - TO.z);
    let red = Math.max(1 - sm(250, 850, dRC), .8 * (1 - sm(500, 1500, dNG)), .6 * (1 - sm(500, 1100, dTO)));
    red = clamp(red * (.55 + .9 * fbm(x / 140, z / 140, 3) + .6 * fbm(x / 20, z / 20, 2)) + .1, 0, 1);
    // Vegetation: tiefe Lagen, flaches Gelände, kein Schlacke-Bereich
    const lowZone = 1 - sm(690, 820, h), steepOK = 1 - sm(.45, .85, s);
    let veg = lowZone * steepOK * (.55 + .9 * fbm(x / 70 + 9, z / 70, 3)) + (1 - sm(.1, .5, s)) * .22 * (.5 + fbm(x / 50 + 3, z / 50, 2) * 1.5) * (1 - sm(850, 1100, h));
    // Bachtal und Wasserfall: üppiger Bewuchs (Büsche, Tussock, Bäume), kaum Schlacke
    let dC = 99; if (x < -1050 && x > -3100 && z > 80 && z < 960) dC = creekD(x, z)[0];
    const dF = Math.hypot(x - FALLS.x, z - FALLS.z), greenZ = Math.max((1 - sm(230, 560, dF)) * .95, (1 - sm(30, 140, dC)) * .85) * (1 - sm(.5, .9, s));
    veg *= 1 - red * .8; veg = clamp(Math.max(veg, greenZ * (.7 + .6 * fbm(x / 55 + 4, z / 55, 3))), 0, 1);
    if (greenZ > .2) red = red * (1 - greenZ * .9);
    // Nässe/Ufer um Seen
    let wet = 0; for (const p of POOLS) wet = Math.max(wet, 1 - sm(1.0, 1.5, poolQ(p, x, z)));      // Sinterzone um die Seen
    const td = Math.min(trailD(x, z), trailD2(x, z)), trail = Math.max(1 - sm(.9, 2.6, td), 1 - sm(3.4, 5.2, roadD(x, z)), 1 - sm(2.6, 4.2, ROADM[o])) * sm(world_bl_r * 1.08, world_bl_r * 1.25, Math.hypot(x - BL.x, z - BL.z));
    wet = Math.max(wet, (1 - sm(2.5, 13, dC)) * .85);   // feuchter Boden am Bach (im Westen als Moos/Nässe gedeutet)
    const cb = COB[o]; if (cb > 0) { veg *= 1 - cb; red *= 1 - cb; wet = Math.max(wet, cb); }
    M[o * 4] = red * 255; M[o * 4 + 1] = veg * 255; M[o * 4 + 2] = wet * 255; M[o * 4 + 3] = trail * 255 * (1 - cb);
  }
}
lap('Masken');

// ---------- PNG schreiben ----------
function crc32(b) { return zlib.crc32 ? zlib.crc32(b) : (() => { let c, crc = 0xFFFFFFFF; for (let n = 0; n < b.length; n++) { c = (crc ^ b[n]) & 0xFF; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xFFFFFFFF) >>> 0; })(); }
function writePNG(file, w, h, channels, data) {
  const raw = Buffer.alloc((w * channels + 1) * h); for (let y = 0; y < h; y++) { raw[y * (w * channels + 1)] = 0; Buffer.from(data.buffer, data.byteOffset + y * w * channels, w * channels).copy(raw, y * (w * channels + 1) + 1); }
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td) >>> 0); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = channels === 4 ? 6 : channels === 3 ? 2 : 0;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
}
writePNG(OUT + 'mask.png', N, N, 4, M);
console.log('mask.png', (fs.statSync(OUT + 'mask.png').size / 1e6).toFixed(1), 'MB');

// ---------- world.json ----------
const world = { size: SIZE, n: N, hmax: HMAX, hoff: -100, datum: 900,
  pools: POOLS.map(p => ({ ...p, y: 0 })),
  blueLake: { x: BL.x, z: BL.z, r: BL.r * .62, y: 676 + 3.2 },
  path: pathPts.filter((_, i) => i % 2 === 0).map(p => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]),
  path2: PATH2, road: ROAD, roads: roadsOut,
  creek: creekPts.map(q => [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, Math.round(q[2] * 100) / 100]),
  falls: { x: Math.round(lip[0] * 10) / 10, z: Math.round(lip[1] * 10) / 10, lipY: Math.round(lip[2] * 100) / 100, footY: Math.round(foot[2] * 100) / 100, pool: { x: Math.round(poolC[0] * 10) / 10, z: Math.round(poolC[1] * 10) / 10, bed: Math.round(poolBed * 100) / 100, lvl: Math.round(PL * 100) / 100, r: RR }, nx: -1, nz: 0 },
  places: { fallsArea: { x: FALLS.x, z: FALLS.z }, ngauruhoe: NG, ruapehu: RU, tongariro: TO, emerald: EM, southCrater: SC, centralCrater: CC, blueLake: BL, redCrater: { x: 170, z: -225 } } };
// Seehöhen: Wasserspiegel knapp unter dem Beckenrand
for (const p of world.pools) {   // Wasserspiegel knapp unter der Terrasse (Rand 1,3-fach)
  const c = Math.cos(p.rot), s = Math.sin(p.rot); let m = 1e9;
  for (let t = 0; t < 6.28; t += .3) { const ex = p.a * 1.3 * Math.cos(t), ez = p.b * 1.3 * Math.sin(t); m = Math.min(m, hAt(p.x + c * ex - s * ez, p.z + s * ex + c * ez)); }
  p.y = Math.round((m - .35) * 10) / 10;
}
world.blueLake.y = 672;
// Flugzeug-Standort am Wasserfall: flache Stelle abseits von Bach, Weg und Becken, dazu eine freie Startrichtung
{
  const sg = roadsOut[2][roadsOut[2].length - 1];
  const slopeAround = (x, z, r) => { let mx = 0, mn = 1e9, mxx = -1e9; for (let a = 0; a < 6.28; a += .52) for (const rr of [r * .5, r]) { const h = hAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr); mn = Math.min(mn, h); mxx = Math.max(mxx, h); } return mxx - mn; };
  const nearRoad = (x, z) => { let d = 1e9; for (const r of roadsOut) for (const q of r) d = Math.min(d, Math.hypot(q[0] - x, q[1] - z)); return d; };
  const nearCreek = (x, z) => { let d = 1e9; for (const q of creekPts) d = Math.min(d, Math.hypot(q[0] - x, q[1] - z)); return d; };
  let best = null, bs = 1e9;
  for (let x = world.falls.pool.x; x < world.falls.pool.x + 260; x += 8) for (let z = world.falls.pool.z - 200; z < world.falls.pool.z + 200; z += 8) {
    const ds = Math.hypot(x - sg[0], z - sg[1]); if (ds < 50 || ds > 120) continue;
    if (nearCreek(x, z) < 45 || nearRoad(x, z) < 14) continue;
    if (Math.hypot(x - BL.x, z - BL.z) < BL.r * 1.1) continue;
    const sl = slopeAround(x, z, 22); if (sl > 1.4) continue;
    // Startrichtung: das Gelände darf auf den ersten 260 m kaum ansteigen
    let bdir = null, bc = 1e9; for (let a = 0; a < 6.28; a += Math.PI / 12) { const dx = Math.cos(a), dz = Math.sin(a), h0 = hAt(x, z); let worst = 0; for (let d = 20; d <= 380; d += 20) worst = Math.max(worst, hAt(x + dx * d, z + dz * d) - h0 - d * .035); if (worst < bc) { bc = worst; bdir = [dx, dz]; } }
    const score = sl * 6 + ds * .05 + bc * .5; if (score < bs) { bs = score; best = { x: Math.round(x), z: Math.round(z), dx: Math.round(bdir[0] * 1000) / 1000, dz: Math.round(bdir[1] * 1000) / 1000, y: Math.round(hAt(x, z) * 10) / 10, rise: Math.round(bc) }; }
  }
  world.plane = best; console.log('Flugzeug-Standort:', JSON.stringify(best));
}
   // Wasserspiegel knapp ueber dem Kraterboden (Boden 676 m)
fs.writeFileSync(OUT + 'world.json', JSON.stringify(world));
lap('world.json');

// ---------- Vorschau: Schummerung ----------
if (process.argv.includes('--preview')) {
  const W = 1024, P = new Uint8Array(W * W * 3), sun = [-.62, .5, .6], sl = Math.hypot(...sun);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
    const ii = i * 2, jj = j * 2, o = jj * N + ii;
    const gx = (H[o + 1] - H[o - 1 < 0 ? o : o - 1]) / (2 * CELL), gz = (H[o + N] - H[o - N < 0 ? o : o - N]) / (2 * CELL);
    const nx = -gx, ny = 1, nz = -gz, nl = Math.hypot(nx, ny, nz), lit = clamp((nx * sun[0] + ny * sun[1] + nz * sun[2]) / (nl * sl), 0, 1);
    const h = H[o], r = M[o * 4] / 255, v = M[o * 4 + 1] / 255, wt = M[o * 4 + 2] / 255, tr = M[o * 4 + 3] / 255;
    let R = lerp(.5, .66, r) * (1 - v * .3), G = lerp(.46, .28, r) + v * .1, B = lerp(.4, .22, r);
    const sn = sm(1550, 1750, h - 0); if (h > 1000) { R = lerp(R, .95, sn); G = lerp(G, .95, sn); B = lerp(B, .97, sn); }
    if (wt > .5) { R = .1; G = .7; B = .75; }
    if (tr > .3) { R = 1; G = .45; B = 0; }
    const sh = .25 + .9 * lit, k = (i + j * W) * 3; P[k] = clamp(R * sh) * 255; P[k + 1] = clamp(G * sh) * 255; P[k + 2] = clamp(B * sh) * 255;
  }
  writePNG('/tmp/claude-0/gpu/preview.png', W, W, 3, P); console.log('Vorschau: /tmp/claude-0/gpu/preview.png');
}
