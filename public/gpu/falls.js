// Taranaki Falls (nach Foto): Bach -> Wasserfall über dunkle Basaltklippe -> kleiner Plunge-Pool -> Kiesbett mit dünnem Bach
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, sin, abs, mix, smoothstep, clamp, dot, normalize, pow, max, min, reflect, positionWorld, cameraPosition, texture, mx_noise_float, If, Discard, uv, attribute, length, instancedBufferAttribute, fract } from 'three/tsl';
import { sun, timeU, buildSkyFn } from './sky.js';
import { W, heightAt, maskAt, rng } from './world.js';
import { rockGeo, pebbleGeo } from './rocks.js';

const nz = (p) => mx_noise_float(p).mul(.5).add(.5);

export function createFalls(scene, info, heightTex) {
  const F = info.falls, creek = info.creek; if (!F || !creek) return;
  const PC = F.pool, L = PC.lvl, R = PC.r || 15, half = W.half, size = W.size;
  const terrainH = (xz) => { const t = texture(heightTex, clamp(xz.add(half).div(size), 0.0, 1.0)); return t.x.add(t.y).mul(16.0).sub(200.0); };
  const reflFn = buildSkyFn(3, false);
  const addMesh = (g, m, ro = -9) => { const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = ro; scene.add(me); return me; };

  let lipK = 0, best = 1e9; for (let k = 0; k < creek.length; k++) { const d = Math.hypot(creek[k][0] - F.x, creek[k][1] - F.z); if (d < best) { best = d; lipK = k; } }
  let startB = lipK; while (startB < creek.length - 2 && creek[startB][0] > PC.x - 6) startB++;

  // ---- Bachband: folgt der Sohle, blendet an den Enden aus ----
  const ribbon = (from, to, hw, hw2 = hw, g0 = 12, g1 = 8) => {
    const pos = [], uvs = [], foam = [], fade = [], idx = []; let acc = 0;
    for (let k = from; k <= to; k++) {
      const p = creek[k], a = creek[Math.max(0, k - 1)], b = creek[Math.min(creek.length - 1, k + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (k > from) acc += Math.hypot(p[0] - creek[k - 1][0], p[1] - creek[k - 1][1]);
      const slope = Math.max(0, (a[2] - b[2]) / (l || 1)), wid = (hw + (hw2 - hw) * Math.min(1, Math.max(0, (k - from - g0) / g1))) * (1 + .18 * Math.sin(k * .37) + .12 * Math.sin(k * .11)), y = p[2] + .62;
      pos.push(p[0] - tz * wid, y, p[1] + tx * wid, p[0] + tz * wid, y, p[1] - tx * wid);
      const fd = Math.min(1, (k - from) / 2, (to - k) / 2); fade.push(fd, fd); uvs.push(0, acc, 1, acc); const f = Math.min(1, slope * 10); foam.push(f, f);
      if (k < to) { const i = (k - from) * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('aFoam', new THREE.Float32BufferAttribute(foam, 1)); g.setAttribute('aFade', new THREE.Float32BufferAttribute(fade, 1)); g.setIndex(idx);
    return g;
  };
  const streamMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  streamMat.colorNode = Fn(() => {
    const wp = positionWorld, depth = wp.y.sub(terrainH(wp.xz));
    If(depth.lessThan(0.0), () => { Discard(); });
    const t = timeU, u = uv(), across = u.x.sub(.5).abs().mul(2.0);
    const flow = (s) => nz(vec3(u.x.mul(6.0 * s), u.y.mul(.5 * s).sub(t.mul(1.6 * s)), t.mul(.1)));
    const ripple = flow(1.0).mul(.6).add(flow(2.3).mul(.4));
    const V = normalize(cameraPosition.sub(wp));
    const Nw = normalize(vec3(ripple.sub(.5).mul(1.1), 1.0, flow(1.7).sub(.5).mul(1.1)));
    const Fr = pow(float(1).sub(max(dot(Nw, V), 0.0)), 5.0).mul(.18).add(.02);
    const Rv = reflect(V.negate(), Nw), sky = min(reflFn(normalize(vec3(Rv.x, max(Rv.y, .02), Rv.z))), vec3(.42, .42, .46));
    let col = mix(vec3(.26, .38, .34), vec3(.05, .17, .15), smoothstep(.04, .5, depth));
    col = mix(col, vec3(.02, .12, .12), smoothstep(.55, .85, nz(vec3(u.x.mul(2.0), u.y.mul(.25), 5.0))).mul(.5));
    col = mix(col, sky, Fr);
    const fm = attribute('aFoam', 'float');
    const wild = float(1).sub(smoothstep(.05, .45, depth)), chop = nz(vec3(u.x.mul(14.0), u.y.mul(3.2).sub(t.mul(4.0)), 7.0)).mul(.6).add(nz(vec3(u.x.mul(31.0), u.y.mul(7.0).sub(t.mul(7.0)), 2.0)).mul(.4)), lane = nz(vec3(u.x.mul(3.0), u.y.mul(.35).sub(t.mul(.5)), 11.0));
    col = mix(col, vec3(.97, .96, .93), clamp(smoothstep(.5, .78, chop.add(wild.mul(.3)).add(lane.sub(.5).mul(.5))).mul(.75).add(smoothstep(.62, .92, ripple.add(fm.mul(.6))).mul(.25)).add(fm.mul(.15)), 0.0, .85));
    const sp = max(dot(Rv, sun.dirU), 0.0); col = col.add(sun.colU.mul(pow(sp, 120.0).mul(4.0)));
    return vec4(col, smoothstep(0.0, .12, depth).mul(smoothstep(1.0, .86, across)).mul(.92).mul(attribute('aFade', 'float')));
  })();
  addMesh(ribbon(0, Math.max(2, lipK - 1), .9, 4.4, 0, 70), streamMat);
  addMesh(ribbon(startB, creek.length - 1, 8.0, 2.6), streamMat);

  // ---- Wasserfall: zwei Schleier, die der Felswand folgen und im Becken eintauchen ----
  let endX = PC.x + 2; { const zz = PC.z; let x = F.x; while (x > PC.x - 12 && heightAt(x, zz) > L + .25) x -= .5; endX = x - 1.4; }   // Wandfuß am Wasser
  const curtain = (hw, zoff, seed, speed) => {
    const lipP = creek[Math.max(0, lipK - 1)], pos = [], uvs = [], idx = [], bot = L - .55, stepX = .12; let acc = 0, px = 0, py = 0, cnt = 0;
    // Profil der Wand in Strömungsrichtung: der Schleier liegt direkt auf der Oberfläche (leicht davor), von der Kante bis ins Wasser
    for (let x = lipP[0]; x >= endX - .01; x -= stepX) {
      const f = (lipP[0] - x) / Math.max(1, lipP[0] - endX), zc = lipP[1] + (PC.z - lipP[1]) * f + zoff;
      let y = Math.max(heightAt(x, zc) + .1, bot); if (cnt === 0) y = lipP[2] + .62;
      const xo = x - .28 - .0 * f;   // knapp vor der Wand
      if (cnt) acc += Math.hypot(xo - px, y - py); px = xo; py = y;
      const widen = 1 + .22 * f;
      pos.push(xo, y, zc - hw * widen, xo, y, zc + hw * widen); uvs.push(0, acc);
      cnt++; if (cnt > 1) { const i = (cnt - 2) * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    for (let i = 0; i < uvs.length / 2; i++) { const s = uvs[i * 2 + 1] / (acc || 1); uvs[i * 2 + 1] = s; uvs.splice(i * 2, 1, 0); }
    // uv: pro Vertexpaar (u=0 links / 1 rechts)
    const uv2 = []; for (let i = 0; i < pos.length / 6; i++) { const s = uvs[i * 2 + 1]; uv2.push(0, s, 1, s); }
    uvs.length = 0; uvs.push(...uv2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    m.colorNode = Fn(() => {
      const u = uv(), t = timeU;
      const st1 = nz(vec3(u.x.mul(7.0).add(seed), u.y.mul(2.2).sub(t.mul(2.6 * speed)), 2.0)), st2 = nz(vec3(u.x.mul(19.0).add(seed * 2.0), u.y.mul(6.0).sub(t.mul(4.6 * speed)), 5.0)), st3 = nz(vec3(u.x.mul(41.0), u.y.mul(11.0).sub(t.mul(6.0 * speed)), 9.0));
      const streak = st1.mul(.5).add(st2.mul(.32)).add(st3.mul(.18));
      const edge = smoothstep(1.0, .45, u.x.sub(.5).abs().mul(2.0).add(st2.sub(.5).mul(.35)));
      let col = mix(vec3(.42, .5, .5), vec3(.9, .94, .94), smoothstep(.3, .85, streak));
      col = mix(col, vec3(.98, .98, .96), smoothstep(.6, 1.0, u.y).mul(.7).add(smoothstep(.62, .95, streak).mul(.3)));
      const a = edge.mul(smoothstep(.12, .6, streak.add(.25))).mul(smoothstep(.0, .06, u.y)).mul(float(1).sub(smoothstep(.93, 1.0, u.y).mul(.3)));
      return vec4(min(col, vec3(.95)), a.mul(.9));
    })();
    return addMesh(g, m, -8);
  };
  curtain(2.6, 0.0, 1.0, 1.0); curtain(4.0, 0.4, 8.1, .7);

  // ---- Plunge-Pool ----
  const poolMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  poolMat.colorNode = Fn(() => {
    const wp = positionWorld, depth = wp.y.sub(.03).sub(terrainH(wp.xz));
    If(depth.lessThan(0.0).or(length(wp.xz.sub(vec2(PC.x, PC.z))).greaterThan(R * .85)).or(cameraPosition.y.lessThan(L)), () => { Discard(); });
    const t = timeU, V = normalize(cameraPosition.sub(wp));
    const w1 = nz(vec3(wp.x.mul(.7).add(t.mul(.3)), t.mul(.1), wp.z.mul(.7))), w2 = nz(vec3(wp.x.mul(2.1), t.mul(.35), wp.z.mul(2.1).sub(t.mul(.3))));
    const Nw = normalize(vec3(w1.sub(.5).mul(.3), 1.0, w2.sub(.5).mul(.3)));
    const Fr = pow(float(1).sub(max(dot(Nw, V), 0.0)), 5.0).mul(.2).add(.02), Rv = reflect(V.negate(), Nw);
    const sky = min(reflFn(normalize(vec3(Rv.x, max(Rv.y, .02), Rv.z))), vec3(.4, .4, .44));
    let col = mix(vec3(.09, .17, .12), vec3(.02, .1, .1), smoothstep(.1, 1.0, depth));
    col = mix(col, vec3(.01, .07, .09), smoothstep(1.2, 2.5, depth).mul(.8));
    col = mix(col, sky, Fr);
    const dI = length(wp.xz.sub(vec2(endX, PC.z)));
    const impact = smoothstep(10.0, 1.0, dI).mul(smoothstep(.2, .65, w2.add(w1.mul(.5))));
    const trail = smoothstep(.62, .82, nz(vec3(wp.x.mul(1.3).sub(t.mul(.5)), 3.0, wp.z.mul(1.3)))).mul(smoothstep(11.0, 3.0, dI)).mul(.14);
    col = mix(col, vec3(.95, .95, .92), clamp(impact.mul(.85).add(trail), 0.0, 1.0));
    const sp = max(dot(Rv, sun.dirU), 0.0); col = col.add(sun.colU.mul(pow(sp, 140.0).mul(2.0)));
    return vec4(min(col, vec3(.95)), smoothstep(0.0, .1, depth).mul(mix(float(.8), float(.98), smoothstep(.1, 1.0, depth))));
  })();
  const pg = new THREE.PlaneGeometry(R * 2, R * 2, 1, 1); pg.rotateX(-Math.PI / 2);
  addMesh(pg, poolMat, -9).position.set(PC.x, L + .03, PC.z);

  // ---- Kiesbett: runde Flusskiesel in Grau- und Brauntönen, einige größere Blöcke ----
  const Rc = rng(2024), cp = [], bed0 = PC.x - 8, bed1 = PC.x - 56;
  const hs = (x, y) => { const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return n - Math.floor(n); };
  const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); return hs(xi, yi) * (1 - u) * (1 - v) + hs(xi + 1, yi) * u * (1 - v) + hs(xi, yi + 1) * (1 - u) * v + hs(xi + 1, yi + 1) * u * v; };
  const nearCreek = (x, z) => { let d = 1e9; for (let k = startB; k < creek.length && creek[k][0] > bed1 - 6; k++) { const dx = x - creek[k][0]; if (dx > 8 || dx < -8) continue; d = Math.min(d, Math.hypot(dx, z - creek[k][1])); } return d; };
  const push = (x, z, r) => { const el = 1 + Rc() * .25; cp.push([x, heightAt(x, z) - r * .3, z, r, el]); };
  for (let a = 0; a < 60000 && cp.length < 1900; a++) {
    const x = bed1 + Rc() * (bed0 - bed1), z = PC.z - 32 + Rc() * 70; if (maskAt(x, z, 2) < .75) continue;
    const dc = nearCreek(x, z), patch = Math.pow(vn(x / 5.5, z / 5.5), 2) * 1.3 + Math.pow(vn(x / 17 + 9, z / 17), 2) * .5;
    if (Rc() > Math.min(1, .08 + patch * (dc < 7 ? 1.4 : .8))) continue;
    const big = Rc() < .018 * (1 + patch * 2), r = big ? .45 + Rc() * .6 : .05 + Math.pow(Rc(), 2.6) * .42;
    push(x, z, r);
    if (big) for (let c = 0; c < 6; c++) { const an = Rc() * 6.28, dd = r * (1.1 + Rc() * 1.6); push(x + Math.cos(an) * dd, z + Math.sin(an) * dd, .06 + Rc() * .2); }
  }
  if (cp.length) {
    const im = new THREE.InstancedMesh(pebbleGeo(2, .11, 31), new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: .75, emissive: 0x24221f }), cp.length);
    const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), eu = new THREE.Euler(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), cc = new THREE.Color();
    cp.forEach(([x, y, z, r, el], i) => { eu.set(Rc() * 3, Rc() * 6, Rc() * 3); qq.setFromEuler(eu); m4.compose(V.set(x, y + r * .1, z), qq, Sc.set(r * el, r * (.75 + Rc() * .3), r * (.85 + Rc() * .25))); im.setMatrixAt(i, m4); const t = Rc(); if (t < .65) cc.setHSL(.58, .04, .2 + Rc() * .22); else if (t < .92) cc.setHSL(.09, .1, .17 + Rc() * .12); else cc.setHSL(.05, .3, .22 + Rc() * .06); im.setColorAt(i, cc); });
    im.frustumCulled = false; scene.add(im);
  }

  // ---- Schaum an Steinen im Bach ----
  { const Rr = rng(515), rp = [], tan = [];
    for (let k = startB + 2; k < Math.min(creek.length - 2, startB + 14); k += 1) for (let c = 0; c < 4; c++) { if (Rr() < .65) continue; const p = creek[k], a = creek[k - 1], b = creek[k + 1]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; const off = (Rr() - .5) * 11, x = p[0] - tz * off, z = p[1] + tx * off, r = .7 + Rr() * Rr() * 1.0; rp.push([x, heightAt(x, z) + r * .3, z, r, p[2] + .62, Math.atan(Math.max(0, (a[2] - b[2]) / (l * 4.7))) ]); tan.push(Math.atan2(tx, tz)); }
    if (rp.length) {
      const rm = new THREE.InstancedMesh(pebbleGeo(2, .1, 21), new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: .7, emissive: 0x24221f }), rp.length);
      const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), eu = new THREE.Euler(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), cc = new THREE.Color();
      rp.forEach(([x, y, z, r, wl], i) => { eu.set((Rr() - .5) * .4, Rr() * 6, (Rr() - .5) * .4); qq.setFromEuler(eu); m4.compose(V.set(x, y + r * .05, z), qq, Sc.set(r * 1.1, r * .9, r)); rm.setMatrixAt(i, m4); cc.setHSL(.58, .04, .22 + Rr() * .18); rm.setColorAt(i, cc); });
      info.rockSpots = rp;   // Felsen aus den gescannten Modellen (models.js)
      const fg = new THREE.PlaneGeometry(1, 1); fg.rotateX(-Math.PI / 2);
      const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
      fm.colorNode = Fn(() => vec3(.93, .95, .95).mul(sun.colU.mul(.12).add(.88)))();
      
      fm.opacityNode = Fn(() => { const hh = positionWorld.y.sub(terrainH(positionWorld.xz)), above = smoothstep(2.2, 1.0, hh).mul(smoothstep(.05, .35, hh)); const u = uv().sub(.5), t = timeU, d = length(vec2(u.x.mul(1.6), u.y.mul(.8).add(.12)));
        const n = nz(vec3(u.x.mul(9.0), u.y.mul(5.0).add(t.mul(1.4)), 1.0)).mul(.6).add(nz(vec3(u.x.mul(21.0), u.y.mul(11.0).add(t.mul(2.4)), 4.0)).mul(.4));
        return clamp(smoothstep(.62, .12, d).mul(smoothstep(.25, .65, n).mul(.9)).add(smoothstep(.1, .26, d).mul(smoothstep(.62, .3, d)).mul(.45)).mul(smoothstep(.5, .38, length(u))).mul(above), 0.0, .9); })();
      const fi = new THREE.InstancedMesh(fg, fm, rp.length); fi.frustumCulled = false; fi.renderOrder = -7;
      rp.forEach(([x, y, z, r, wl, sl], i) => { eu.set(sl, tan[i], 0, 'YXZ'); qq.setFromEuler(eu); const Ln = r * 3.2, Wd = r * 2.6; m4.compose(V.set(x + Math.sin(tan[i]) * Ln * .3, wl + .05, z + Math.cos(tan[i]) * Ln * .3), qq, Sc.set(Wd, 1, Ln)); fi.setMatrixAt(i, m4); });
      scene.add(fi); }
  }

  // ---- Gischt am Aufprall ----
  const r = rng(5), pos = [], seed = [], size_ = [], N = 110;
  for (let i = 0; i < N; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 6; pos.push(endX + Math.cos(a) * d * .8, L + .3, PC.z + Math.sin(a) * d); seed.push(r()); size_.push(3 + r() * 3); }
  const P = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)), SD = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(seed), 1)), SZ = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(size_), 1));
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  const phase = () => fract(timeU.mul(.16).add(SD));
  mat.positionNode = Fn(() => { const t = phase(); return P.add(vec3(t.mul(-3.0), t.mul(7.0), sin(SD.mul(30.0).add(timeU.mul(.6))).mul(t.mul(2.0)))); })();
  mat.scaleNode = Fn(() => vec2(SZ.mul(float(.5).add(phase().mul(1.2)))))();
  mat.colorNode = Fn(() => vec4(vec3(.9, .88, .88).mul(sun.colU.mul(.45).add(.55)), 1.0))();
  mat.opacityNode = Fn(() => { const t = phase(), d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .1, d).mul(smoothstep(0.0, .1, t)).mul(float(1).sub(t)).mul(.1); })();
  const sp = new THREE.Sprite(mat); sp.count = N; sp.frustumCulled = false; sp.renderOrder = 5; scene.add(sp);
  return { lvl: L };
}
