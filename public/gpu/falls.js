// Taranaki Falls: Bach über die Ebene, Wasserfall über die Lavakante, Plunge-Pool, Gischt
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, sin, abs, mix, smoothstep, clamp, dot, normalize, pow, max, reflect, min, positionWorld, cameraPosition, texture, mx_noise_float, If, Discard, uv, attribute, length, instancedBufferAttribute, fract, cos } from 'three/tsl';
import { sun, timeU, buildSkyFn } from './sky.js';
import { W, heightAt, rng } from './world.js';
import { rockGeo } from './rocks.js';

const nz = (p) => mx_noise_float(p).mul(.5).add(.5);

export function createFalls(scene, info, heightTex) {
  const F = info.falls, creek = info.creek; if (!F || !creek) return;
  const half = W.half, size = W.size;
  const terrainH = (xz) => { const t = texture(heightTex, clamp(xz.add(half).div(size), 0.0, 1.0)); return t.x.add(t.y).mul(16.0).sub(200.0); };
  const reflFn = buildSkyFn(3, false);

  // Index von Kante und Fuß im Bachverlauf
  let lipK = 0, best = 1e9; for (let k = 0; k < creek.length; k++) { const d = Math.hypot(creek[k][0] - F.x, creek[k][1] - F.z); if (d < best) { best = d; lipK = k; } }
  const footY = F.footY, lipY = F.lipY;
  let footK = lipK; while (footK < creek.length - 1 && creek[footK][2] > footY + .3) footK++;
  const footP = creek[footK], poolC = F.pool;

  // ---- Bachband (Teil A bis zur Kante, Teil B ab Pool) ----
  const ribbon = (from, to, hw) => {
    const pos = [], uvs = [], foam = [], fade = [], idx = []; let acc = 0;
    for (let k = from; k <= to; k++) {
      const p = creek[k], a = creek[Math.max(0, k - 1)], b = creek[Math.min(creek.length - 1, k + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (k > from) acc += Math.hypot(p[0] - creek[k - 1][0], p[1] - creek[k - 1][1]);
      const slope = Math.max(0, (a[2] - b[2]) / (l || 1));
      const wid = hw * (1 + .35 * Math.sin(k * .37) + .25 * Math.sin(k * .11));
      const y = p[2] + .62;
      pos.push(p[0] - tz * wid, y, p[1] + tx * wid, p[0] + tz * wid, y, p[1] - tx * wid);
      const fd = Math.min(1, (k - from) / 5, (to - k) / 5); fade.push(fd, fd); uvs.push(0, acc, 1, acc); const f = Math.min(1, slope * 3.2); foam.push(f, f);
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
    const Nw = normalize(vec3(ripple.sub(.5).mul(.5), 1.0, flow(1.7).sub(.5).mul(.5)));
    const Fr = pow(float(1).sub(max(dot(Nw, V), 0.0)), 5.0).mul(.18).add(.02);
    const Rv = reflect(V.negate(), Nw), sky = min(reflFn(normalize(vec3(Rv.x, max(Rv.y, .02), Rv.z))), vec3(.42, .42, .46));
    let col = mix(vec3(.1, .17, .13), vec3(.02, .1, .1), smoothstep(.03, .3, depth));   // flach: Kies/Moos, tiefer: grünlich dunkel
    col = mix(col, sky, Fr.mul(.6));
    const fm = attribute('aFoam', 'float');
    col = mix(col, vec3(.96, .95, .92), smoothstep(.55, .9, ripple.add(fm.mul(.6))).mul(.2).add(fm.mul(.1)).mul(float(1).sub(across.mul(.3))));
    const sp = max(dot(Rv, sun.dirU), 0.0); col = col.add(sun.colU.mul(pow(sp, 120.0).mul(5.0)));
    return vec4(col, smoothstep(0.0, .06, depth).mul(smoothstep(1.0, .8, across)).mul(.95).mul(attribute('aFade', 'float')));
  })();
  const addMesh = (g, m, ro = -9) => { const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = ro; scene.add(me); return me; };
  addMesh(ribbon(0, Math.max(2, lipK - 1), 4.2), streamMat);
  let startB = footK; while (startB < creek.length - 2 && creek[startB][0] > (F.pool.outX ?? -1e9) - 3) startB++;
  addMesh(ribbon(startB, creek.length - 1, 1.8), streamMat);

  // ---- Wasserfall: zwei Schleier, die der Felskante folgen (Hauptstrahl + breiter, dünner Schleier) ----
  const curtain = (hw, zoff, seed, speed) => {
    const lipX = F.x + 6, endX = poolC.x - 3, n = 64, pos = [], uvs = [], idx = [], z0 = F.z + zoff, z1 = poolC.z + zoff;
    for (let i = 0; i <= n; i++) {
      const s = i / n, x = lipX + (endX - lipX) * s, z = z0 + (z1 - z0) * s;
      let y = heightAt(x, z) + .45 + .25 * Math.sin(s * 9 + seed); y = Math.max(y, footY - .1);
      // jede Seite folgt dem Gelände (Fels), nie schwebend oder im Boden
      const fl = (F.pool.lvl ?? footY) + .15, yl = Math.max(heightAt(x, z - hw) + .4, fl), yr = Math.max(heightAt(x, z + hw) + .4, fl), ym = Math.max(heightAt(x, z) + .5, fl); const wet = s > .86;
      pos.push(x, wet ? fl + .05 : Math.max(yl, ym - .6), z - hw, x, wet ? fl + .05 : Math.max(yr, ym - .6), z + hw); uvs.push(0, s, 1, s);
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    m.colorNode = Fn(() => {
      const u = uv(), t = timeU;
      const st1 = nz(vec3(u.x.mul(7.0).add(seed), u.y.mul(2.2).sub(t.mul(2.6 * speed)), 2.0)), st2 = nz(vec3(u.x.mul(19.0).add(seed * 2.0), u.y.mul(6.0).sub(t.mul(4.6 * speed)), 5.0)), st3 = nz(vec3(u.x.mul(41.0), u.y.mul(11.0).sub(t.mul(6.0 * speed)), 9.0));
      const streak = st1.mul(.5).add(st2.mul(.32)).add(st3.mul(.18));
      const edge = smoothstep(1.0, .45, u.x.sub(.5).abs().mul(2.0).add(st2.sub(.5).mul(.35)));
      let col = mix(vec3(.42, .5, .5), vec3(.9, .94, .94), smoothstep(.3, .85, streak));       // Wasser im Schatten der Klippe: graublau, Strähnen weiß
      col = mix(col, vec3(.98, .98, .96), smoothstep(.6, 1.0, u.y).mul(.7).add(smoothstep(.62, .95, streak).mul(.3)));
      const a = edge.mul(smoothstep(.12, .6, streak.add(.25))).mul(smoothstep(.0, .06, u.y)).mul(float(1).sub(smoothstep(.9, 1.0, u.y).mul(.35)));
      return vec4(min(col, vec3(.95)), a.mul(.9));
    })();
    return addMesh(g, m, -8);
  };
  curtain(3.4, 0.0, 1.0, 1.0); curtain(4.4, 0.8, 3.7, .8);

  // ---- Kleiner Abfluss-Wasserfall vom Becken in den Bach ----
  if (F.pool.outX != null) {
    const ox = F.pool.outX, oz = poolC.z + 1, top = (F.pool.lvl) + .2, bot = creek[startB][2] + .75, n = 14, pos = [], uvs = [], idx = [], hw = 1.5;
    for (let i = 0; i <= n; i++) { const t = i / n, x = ox + 2.5 - 7.5 * t, y = top - (top - bot) * Math.pow(t, 1.6); pos.push(x, y, oz - hw * (1 + .15 * t), x, y, oz + hw * (1 + .15 * t)); uvs.push(0, t, 1, t); if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    m.colorNode = Fn(() => { const u = uv(), t = timeU; const st = nz(vec3(u.x.mul(10.0), u.y.mul(3.0).sub(t.mul(3.0)), 2.0)).mul(.6).add(nz(vec3(u.x.mul(26.0), u.y.mul(8.0).sub(t.mul(5.0)), 6.0)).mul(.4));
      const edge = smoothstep(1.0, .6, u.x.sub(.5).abs().mul(2.0)); let c = mix(vec3(.45, .55, .55), vec3(.95, .97, .96), smoothstep(.3, .8, st).add(smoothstep(.55, 1.0, u.y).mul(.5)));
      return vec4(min(c, vec3(.96)), edge.mul(smoothstep(.15, .5, st.add(.3))).mul(.88)); })();
    addMesh(g, m, -8);
    // Schaumteppich am Fuß
    const fg = new THREE.PlaneGeometry(1, 1); fg.rotateX(-Math.PI / 2);
    const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    fm.colorNode = Fn(() => vec3(.95, .96, .95).mul(sun.colU.mul(.3).add(.72)))();
    fm.opacityNode = Fn(() => { const u = uv().sub(.5), t = timeU, d = length(u.mul(vec2(1.0, 1.4))), n = nz(vec3(u.x.mul(12.0), u.y.mul(9.0).add(t.mul(1.2)), 3.0)); return clamp(smoothstep(.5, .1, d).mul(smoothstep(.3, .7, n)).mul(1.1), 0.0, .85); })();
    const fo = new THREE.Mesh(fg, fm); fo.scale.set(9, 1, 9); fo.position.set(ox - 6, bot - .55 + .12, oz); fo.renderOrder = -7; fo.frustumCulled = false; scene.add(fo);
  }

  // ---- Plunge-Pool: dunkles, moosiges Becken, klar am Ufer ----
  const poolMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  const lvl = (F.pool.lvl ?? footY - .45) + .27;
  poolMat.colorNode = Fn(() => {
    const wp = positionWorld, depth = wp.y.sub(.08).sub(terrainH(wp.xz));
    If(depth.lessThan(0.0).or(length(wp.xz.sub(vec2(poolC.x, poolC.z))).greaterThan(19.0)).or(wp.x.lessThan(float((F.pool.outX ?? -1e9) - 0.5)).and(abs(wp.z.sub(float(poolC.z + 1))).lessThan(7.0))).or(cameraPosition.y.lessThan(lvl)), () => { Discard(); });
    const t = timeU, V = normalize(cameraPosition.sub(wp));
    const w1 = nz(vec3(wp.x.mul(.7).add(t.mul(.3)), t.mul(.1), wp.z.mul(.7))), w2 = nz(vec3(wp.x.mul(2.1), t.mul(.35), wp.z.mul(2.1).sub(t.mul(.3))));
    const Nw = normalize(vec3(w1.sub(.5).mul(.3), 1.0, w2.sub(.5).mul(.3)));
    const Fr = pow(float(1).sub(max(dot(Nw, V), 0.0)), 5.0).mul(.2).add(.02), Rv = reflect(V.negate(), Nw);
    const sky = min(reflFn(normalize(vec3(Rv.x, max(Rv.y, .02), Rv.z))), vec3(.4, .4, .44));
    let col = mix(vec3(.07, .15, .1), vec3(.015, .09, .085), smoothstep(.1, 1.0, depth));      // flach: Kies/Moos, tiefer: dunkles Blaugrün
    col = mix(col, vec3(.015, .07, .09), smoothstep(1.4, 3.2, depth).mul(.8));
    col = mix(col, sky, Fr);
    // Schaum: stark an der Einschlagstelle, Schlieren auf dem Becken
    const dI = length(wp.xz.sub(vec2(poolC.x - 1.0, poolC.z)));
    const impact = smoothstep(8.0, 1.5, dI).mul(smoothstep(.3, .75, w2.add(w1.mul(.4))));
    const trail = smoothstep(.62, .82, nz(vec3(wp.x.mul(1.3).sub(t.mul(.5)), 3.0, wp.z.mul(1.3)))).mul(smoothstep(10.0, 3.0, dI)).mul(.14);
    col = mix(col, vec3(.95, .95, .92), clamp(impact.mul(.85).add(trail), 0.0, 1.0));
    const sp = max(dot(Rv, sun.dirU), 0.0); col = col.add(sun.colU.mul(pow(sp, 140.0).mul(2.0)));
    return vec4(min(col, vec3(.95)), smoothstep(0.0, .1, depth).mul(mix(float(.8), float(.98), smoothstep(.1, 1.2, depth))));
  })();
  const pg = new THREE.PlaneGeometry(50, 50, 1, 1); pg.rotateX(-Math.PI / 2);
  const pm = addMesh(pg, poolMat, -9); pm.position.set(poolC.x, lvl + .08, poolC.z);

  // ---- Felsbrocken und Sträucher um Becken und Bachbett ----
  const R = rng(91), rockPos = [], bushPos = [];
  for (let a = 0; a < 400 && rockPos.length < 26; a++) {
    const ang = R() * 6.283, d = 17 + R() * 12, x = poolC.x + Math.cos(ang) * d, z = poolC.z + Math.sin(ang) * d;
    if (x > F.x - 8) continue; if (Math.hypot(x - (poolC.x + 8), z - poolC.z) < 5) continue;
    rockPos.push([x, heightAt(x, z), z, .5 + R() * R() * 1.7]);
  }
  for (let k = lipK + 8; k < creek.length - 4 && rockPos.length < 90; k += 3) { const q = creek[k]; rockPos.push([q[0] + (R() - .5) * 9, q[2], q[1] + (R() - .5) * 9, .35 + R() * .8]); }
  for (let a = 0; a < 300 && bushPos.length < 0; a++) {
    const ang = R() * 6.283, d = 14 + R() * 20, x = poolC.x + Math.cos(ang) * d, z = poolC.z + Math.sin(ang) * d;
    if (x > F.x - 14) continue; const y = heightAt(x, z); if (y < footY + .3) continue; bushPos.push([x, y, z, .9 + R() * 1.4]);
  }
  const rocks = new THREE.InstancedMesh(rockGeo(1, .34, 5), new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 1, emissive: 0x1d1c1b, flatShading: true }), rockPos.length);
  const m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), eu = new THREE.Euler(), cc = new THREE.Color();
  rockPos.forEach(([x, y, z, r], i) => { eu.set(R() * 3, R() * 6, R() * 3); qt.setFromEuler(eu); m4.compose(new THREE.Vector3(x, y + r * .15, z), qt, new THREE.Vector3(r * (1 + R() * .5), r * (.55 + R() * .4), r * (1 + R() * .4))); rocks.setMatrixAt(i, m4); { const moss = R() < .5; cc.setHSL(moss ? .26 : .07, moss ? .3 : .12, moss ? .1 + R() * .08 : .12 + R() * .1); } rocks.setColorAt(i, cc); });
  const shrubs = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardNodeMaterial({ roughness: 1, emissive: 0x16240d }), bushPos.length);
  bushPos.forEach(([x, y, z, r], i) => { m4.compose(new THREE.Vector3(x, y + r * .4, z), qt.identity(), new THREE.Vector3(r * 1.3, r * .8, r * 1.3)); shrubs.setMatrixAt(i, m4); cc.setHSL(.24 + R() * .07, .4, .17 + R() * .08); shrubs.setColorAt(i, cc); });
  rocks.frustumCulled = false; scene.add(rocks);


  // ---- Steine im Bach mit Schaum, wo das Wasser dagegen strömt ----
  { const Rr = rng(515), rp = [], tan = [];
    const spots = []; for (let k = 6; k < creek.length - 2; k += 2) { if (k > lipK - 8 && k < startB + 3) continue; if (Rr() < .55) spots.push(k); }
    for (const k of spots) { const p = creek[k], a = creek[k - 1], b = creek[k + 1]; let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const off = (Rr() - .5) * 2 * 2.6, x = p[0] - tz * off, z = p[1] + tx * off, r = .55 + Rr() * Rr() * 1.0; rp.push([x, heightAt(x, z), z, r, p[2] + .62]); tan.push(Math.atan2(tx, tz)); }
    const rg = rockGeo(1, .3, 21), rm = new THREE.InstancedMesh(rg, new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 1, emissive: 0x23201d, flatShading: true }), rp.length);
    const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), eu = new THREE.Euler(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), cc = new THREE.Color();
    rp.forEach(([x, y, z, r, wl], i) => { eu.set((Rr() - .5) * .4, Rr() * 6, (Rr() - .5) * .4); qq.setFromEuler(eu); m4.compose(V.set(x, Math.max(y, wl - r * .5) + r * .08, z), qq, Sc.set(r * 1.1, r * .95, r * 1.1)); rm.setMatrixAt(i, m4); cc.setHSL(.07, .08, .13 + Rr() * .12); rm.setColorAt(i, cc); });
    rm.frustumCulled = false; scene.add(rm);
    // Schaumfelder: längliche Flecken stromabwärts hinter jedem Stein (Strömungsrichtung = Bachverlauf)
    const fg = new THREE.PlaneGeometry(1, 1); fg.rotateX(-Math.PI / 2);
    const fm = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    fm.colorNode = Fn(() => vec3(.95, .96, .95).mul(sun.colU.mul(.35).add(.7)))();
    fm.opacityNode = Fn(() => { const u = uv().sub(.5), t = timeU, d = length(vec2(u.x.mul(1.6), u.y.mul(.8).add(.12)));
      const n = nz(vec3(u.x.mul(9.0), u.y.mul(5.0).add(t.mul(1.4)), 1.0)).mul(.6).add(nz(vec3(u.x.mul(21.0), u.y.mul(11.0).add(t.mul(2.4)), 4.0)).mul(.4));
      const core = smoothstep(.62, .12, d), ring = smoothstep(.1, .26, d).mul(smoothstep(.62, .3, d));
      return clamp(core.mul(smoothstep(.25, .65, n).mul(.9)).add(ring.mul(.45)).mul(smoothstep(.5, .38, length(u))), 0.0, .9); })();
    const fi = new THREE.InstancedMesh(fg, fm, rp.length); fi.frustumCulled = false; fi.renderOrder = -7;
    rp.forEach(([x, y, z, r, wl], i) => { eu.set(0, tan[i], 0); qq.setFromEuler(eu); const L = r * 5.5, Wd = r * 3.4; m4.compose(V.set(x + Math.sin(tan[i]) * L * .3, wl + .06, z + Math.cos(tan[i]) * L * .3), qq, Sc.set(Wd, 1, L)); fi.setMatrixAt(i, m4); });
    scene.add(fi); }

  // ---- Kiesel und Flussschotter auf dem Kiesbett ----
  if (F.pool.outX != null) {
    const Rc = rng(2024), ox = F.pool.outX, cp = [];
    for (let a = 0; a < 16000 && cp.length < 2600; a++) {
      const x = ox - 4 - Rc() * 78, zc = 340.8 + (-1944.7 - x) * .2, z = zc + (Rc() - .5) * 30, dz = Math.abs(z - zc);
      if (Rc() > Math.max(0, 1 - Math.max(0, dz - 6) / 10) * Math.min(1, (ox - 6 - x) / 4) * Math.min(1, (x + 2030) / 12)) continue;
      const big = Rc() < .03, r = big ? .45 + Rc() * .5 : .07 + Rc() * Rc() * .22; cp.push([x, heightAt(x, z), z, r]);
    }
    const geo = rockGeo(2, .08, 31), im = new THREE.InstancedMesh(geo, new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: .9, emissive: 0x1e1c1a }), cp.length);
    const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), eu = new THREE.Euler(), V = new THREE.Vector3(), Sc = new THREE.Vector3(), cc = new THREE.Color();
    cp.forEach(([x, y, z, r], i) => { eu.set(Rc() * 3, Rc() * 6, Rc() * 3); qq.setFromEuler(eu); m4.compose(V.set(x, y + r * .15, z), qq, Sc.set(r * 1.2, r * .7, r)); im.setMatrixAt(i, m4); const t = Rc(); if (t < .62) cc.setHSL(.09, .04, .16 + Rc() * .24); else if (t < .92) cc.setHSL(.08, .12, .2 + Rc() * .14); else cc.setHSL(.05, .25, .24 + Rc() * .08); im.setColorAt(i, cc); });
    im.frustumCulled = false; scene.add(im);
  }

  // ---- Gischt am Fuß ----
  const r = rng(5), pos = [], seed = [], size_ = [], N = 48;
  for (let i = 0; i < N; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 7; pos.push(poolC.x + 9 + Math.cos(a) * d * .8, lvl + .3, poolC.z + Math.sin(a) * d); seed.push(r()); size_.push(3 + r() * 3.5); }
  const P = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)), SD = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(seed), 1)), SZ = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(size_), 1));
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  const phase = () => fract(timeU.mul(.16).add(SD));
  mat.positionNode = Fn(() => { const t = phase(); return P.add(vec3(t.mul(-4.0), t.mul(8.0), sin(SD.mul(30.0).add(timeU.mul(.6))).mul(t.mul(2.5)))); })();
  mat.scaleNode = Fn(() => vec2(SZ.mul(float(.5).add(phase().mul(1.2)))))();
  mat.colorNode = Fn(() => vec4(vec3(.9, .88, .88).mul(sun.colU.mul(.45).add(.55)), 1.0))();
  mat.opacityNode = Fn(() => { const t = phase(), d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .1, d).mul(smoothstep(0.0, .1, t)).mul(float(1).sub(t)).mul(.075); })();
  const sp = new THREE.Sprite(mat); sp.count = N; sp.frustumCulled = false; sp.renderOrder = 5; scene.add(sp);
  return { lvl };
}
