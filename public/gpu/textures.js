// Prozedurale Geröll-Textur (nahtlos): eckige Steine mit Kanten, Rissen, Farbunterschieden; liefert Albedo(+Höhe) und Normalen
import * as THREE from 'three/webgpu';

function ih(x, y, s) { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
const mod = (a, n) => ((a % n) + n) % n;
// periodisches Wertrauschen
function vnoise(x, y, n, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = ih(mod(xi, n), mod(yi, n), seed), b = ih(mod(xi + 1, n), mod(yi, n), seed), c = ih(mod(xi, n), mod(yi + 1, n), seed), d = ih(mod(xi + 1, n), mod(yi + 1, n), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// eine Steinlage: periodisches Voronoi mit Facetten (jede Zelle hat eine geneigte Fläche)
function stones(px, py, n, seed, warp) {
  let x = px * n, y = py * n;
  x += (vnoise(px * n * .9, py * n * .9, n, seed + 50) - .5) * warp; y += (vnoise(px * n * .9 + 7, py * n * .9, n, seed + 51) - .5) * warp;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  let d1 = 9, d2 = 9, bi = 0, bj = 0, bx = 0, by = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = mod(ix + i, n), cy = mod(iy + j, n), jx = .5 + (ih(cx, cy, seed) - .5) * .9, jy = .5 + (ih(cx, cy, seed + 1) - .5) * .9;
    const dx = i + jx - fx, dy = j + jy - fy, d = dx * dx + dy * dy;
    if (d < d1) { d2 = d1; d1 = d; bi = cx; bj = cy; bx = dx; by = dy; } else if (d < d2) d2 = d;
  }
  const f1 = Math.sqrt(d1), f2 = Math.sqrt(d2), edge = f2 - f1;
  const tx = (ih(bi, bj, seed + 4) - .5) * .9, ty = (ih(bi, bj, seed + 5) - .5) * .9, top = .55 + ih(bi, bj, seed + 6) * .45;
  const bevel = Math.min(1, edge / .2), rounded = 1 - Math.min(1, f1 * f1 * .55);
  const h = (top + (-bx * tx - by * ty) * .5) * (.55 + .45 * bevel) * (.7 + .3 * rounded);
  return { h, edge, bright: ih(bi, bj, seed + 3), tint: ih(bi, bj, seed + 7), crack: 1 - Math.min(1, edge / .12) };
}

export function makeGravelTextures(S = 1024) {
  const alb = new Uint8Array(S * S * 4), H = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const px = x / S, py = y / S;
    const A = stones(px, py, 6, 11, .55), B = stones(px, py, 17, 23, .5), C = stones(px, py, 47, 37, .35);
    const fine = vnoise(px * 120, py * 120, 120, 5) * .6 + vnoise(px * 300, py * 300, 300, 6) * .4;
    const h = A.h * 1.0 + B.h * .32 + C.h * .1 + fine * .05;
    const crack = Math.max(A.crack * .85, B.crack * .55, C.crack * .3);
    let L = (A.bright * .55 + .45) * (B.bright * .35 + .65) * (C.bright * .2 + .8) * (1 - crack * .6) * (.88 + fine * .24);
    const t = (A.tint - .5) * .22 + (B.tint - .5) * .12;
    const o = (y * S + x) * 4; H[y * S + x] = h;
    alb[o] = Math.max(0, Math.min(255, L * (1 + t) * 255)); alb[o + 1] = Math.max(0, Math.min(255, L * 255)); alb[o + 2] = Math.max(0, Math.min(255, L * (1 - t) * 255));
    alb[o + 3] = Math.max(0, Math.min(255, h * 150));
  }
  const nrm = new Uint8Array(S * S * 4), k = 9.0;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const xm = (x + S - 1) % S, xp = (x + 1) % S, ym = (y + S - 1) % S, yp = (y + 1) % S;
    const gx = (H[y * S + xp] - H[y * S + xm]) * k, gy = (H[yp * S + x] - H[ym * S + x]) * k, l = 1 / Math.hypot(gx, gy, 1), o = (y * S + x) * 4;
    nrm[o] = (-gx * l * .5 + .5) * 255; nrm[o + 1] = (-gy * l * .5 + .5) * 255; nrm[o + 2] = (l * .5 + .5) * 255; nrm[o + 3] = 255;
  }
  const mk = (data) => {
    const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t;
  };
  return { albedo: mk(alb), normal: mk(nrm) };
}
