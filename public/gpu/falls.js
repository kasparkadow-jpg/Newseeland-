// Taranaki Falls: Bach über die Ebene, Wasserfall über die Lavakante, Plunge-Pool, Gischt
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, sin, mix, smoothstep, clamp, dot, normalize, pow, max, reflect, positionWorld, cameraPosition, texture, mx_noise_float, If, Discard, uv, attribute, length, instancedBufferAttribute, fract, cos } from 'three/tsl';
import { sun, timeU, buildSkyFn } from './sky.js';
import { W, heightAt, rng } from './world.js';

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
    const pos = [], uvs = [], foam = [], idx = []; let acc = 0;
    for (let k = from; k <= to; k++) {
      const p = creek[k], a = creek[Math.max(0, k - 1)], b = creek[Math.min(creek.length - 1, k + 1)];
      let tx = b[0] - a[0], tz = b[1] - a[1]; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      if (k > from) acc += Math.hypot(p[0] - creek[k - 1][0], p[1] - creek[k - 1][1]);
      const slope = Math.max(0, (a[2] - b[2]) / (l || 1));
      const wid = hw * (1 + .35 * Math.sin(k * .37) + .25 * Math.sin(k * .11));
      const y = p[2] + .8;
      pos.push(p[0] - tz * wid, y, p[1] + tx * wid, p[0] + tz * wid, y, p[1] - tx * wid);
      uvs.push(0, acc, 1, acc); const f = Math.min(1, slope * 3.2); foam.push(f, f);
      if (k < to) { const i = (k - from) * 2; idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('aFoam', new THREE.Float32BufferAttribute(foam, 1)); g.setIndex(idx);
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
    const Fr = pow(float(1).sub(max(dot(Nw, V), 0.0)), 5.0).mul(.4).add(.04);
    const Rv = reflect(V.negate(), Nw), sky = reflFn(normalize(vec3(Rv.x, max(Rv.y, .02), Rv.z)));
    let col = mix(vec3(.30, .38, .30), vec3(.12, .26, .24), smoothstep(.04, .5, depth));   // flach: Kies/Moos, tiefer: grünlich dunkel
    col = mix(col, sky, Fr);
    const fm = attribute('aFoam', 'float');
    col = mix(col, vec3(.96, .95, .92), smoothstep(.55, .9, ripple.add(fm.mul(.6))).mul(.2).add(fm.mul(.1)).mul(float(1).sub(across.mul(.3))));
    const sp = max(dot(Rv, sun.dirU), 0.0); col = col.add(sun.colU.mul(pow(sp, 120.0).mul(5.0)));
    return vec4(col, smoothstep(0.0, .07, depth).mul(smoothstep(1.0, .8, across)).mul(.92));
  })();
  const addMesh = (g, m, ro = -9) => { const me = new THREE.Mesh(g, m); me.frustumCulled = false; me.renderOrder = ro; scene.add(me); return me; };
  addMesh(ribbon(0, Math.max(2, lipK - 1), 3.6), streamMat);
  addMesh(ribbon(Math.min(creek.length - 2, footK + 3), creek.length - 1, 4.6), streamMat);

  // ---- Wasserfall: Streifen, der der Felskante folgt ----
  const wf = (() => {
    const lipX = F.x + 6, dx = poolC.x - lipX; // Richtung nach Westen (-x)
    const n = 60, pos = [], uvs = [], idx = [], hw = 2.7; const z0 = F.z, z1 = footP[1];
    for (let i = 0; i <= n; i++) {
      const s = i / n, x = lipX - Math.abs(dx) * .72 * s * 1.0, z = z0 + (z1 - z0) * s;
      // Hang aus Höhenfeld: Wasser liegt 0.5 m über dem Fels, am Fuß in den Pool auslaufend
      let y = heightAt(x, z) + .55; y = Math.max(y, footY - .1);
      pos.push(x, y, z - hw, x, y, z + hw); uvs.push(0, s, 1, s);
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); return g;
  })();
  const fallMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  fallMat.colorNode = Fn(() => {
    const u = uv(), t = timeU, wp = positionWorld;
    const streak = nz(vec3(u.x.mul(9.0).add(sin(u.y.mul(6.0).add(t)).mul(.25)), u.y.mul(3.0).sub(t.mul(3.2)), 2.0)).mul(.65).add(nz(vec3(u.x.mul(21.0), u.y.mul(7.0).sub(t.mul(5.0)), 5.0)).mul(.35));
    const edge = smoothstep(1.0, .55, u.x.sub(.5).abs().mul(2.0));
    const lit = vec3(.78, .86, .88), warm = vec3(1.0, .82, .66), sh = vec3(.33, .45, .5);
    let col = mix(sh, lit, smoothstep(.25, .8, streak));
    col = mix(col, warm, pow(max(dot(normalize(vec3(-1.0, .2, 0.0)), sun.dirU), 0.0), 2.0).mul(.12));
    col = mix(col, vec3(1.0, .99, .96), smoothstep(.55, 1.0, streak).mul(.7).add(smoothstep(.78, 1.0, u.y).mul(.55)));   // Gischtweiß, unten am stärksten
    const a = edge.mul(smoothstep(.1, .45, streak.add(.35))).mul(.92).mul(smoothstep(.0, .04, u.y));
    return vec4(col, a);
  })();
  addMesh(wf, fallMat, -8);

  // ---- Plunge-Pool ----
  const poolMat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
  const lvl = footY - .25;
  poolMat.colorNode = Fn(() => {
    const wp = positionWorld, depth = wp.y.sub(terrainH(wp.xz));
    If(depth.lessThan(0.0).or(length(wp.xz.sub(vec2(poolC.x, poolC.z))).greaterThan(24.0)), () => { Discard(); });
    const t = timeU, V = normalize(cameraPosition.sub(wp));
    const w1 = nz(vec3(wp.x.mul(.7).add(t.mul(.3)), t.mul(.1), wp.z.mul(.7))), w2 = nz(vec3(wp.x.mul(2.1), t.mul(.35), wp.z.mul(2.1).sub(t.mul(.3))));
    const Nw = normalize(vec3(w1.sub(.5).mul(.35), 1.0, w2.sub(.5).mul(.35)));
    const Fr = pow(float(1).sub(max(dot(Nw, V), 0.0)), 5.0).mul(.6).add(.03), Rv = reflect(V.negate(), Nw);
    const sky = reflFn(normalize(vec3(Rv.x, max(Rv.y, .02), Rv.z)));
    let col = mix(vec3(.32, .42, .34), vec3(.07, .24, .24), smoothstep(.1, 1.6, depth));
    col = mix(col, vec3(.03, .13, .16), smoothstep(1.8, 3.4, depth).mul(.8));
    col = mix(col, sky, Fr);
    // Schaum, wo der Wasserfall einschlägt, und am Ufer
    const dI = length(wp.xz.sub(vec2(poolC.x + 8.0, poolC.z)));
    const impact = smoothstep(9.0, 1.0, dI).mul(smoothstep(.35, .8, w2.add(w1.mul(.4))));
    const shore = smoothstep(.22, .0, depth).mul(.6).mul(smoothstep(.3, .7, w2));
    col = mix(col, vec3(.97, .97, .94), clamp(impact.mul(.85).add(shore), 0.0, 1.0));
    const sp = max(dot(Rv, sun.dirU), 0.0); col = col.add(sun.colU.mul(pow(sp, 140.0).mul(6.0)));
    return vec4(col, smoothstep(0.0, .06, depth));
  })();
  const pg = new THREE.PlaneGeometry(50, 50, 1, 1); pg.rotateX(-Math.PI / 2);
  const pm = addMesh(pg, poolMat, -9); pm.position.set(poolC.x, lvl, poolC.z);

  // ---- Gischt am Fuß ----
  const r = rng(5), pos = [], seed = [], size_ = [], N = 46;
  for (let i = 0; i < N; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 6; pos.push(poolC.x + 9 + Math.cos(a) * d * .8, lvl + .3, poolC.z + Math.sin(a) * d); seed.push(r()); size_.push(4 + r() * 4); }
  const P = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(pos), 3)), SD = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(seed), 1)), SZ = instancedBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(size_), 1));
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  const phase = () => fract(timeU.mul(.18).add(SD));
  mat.positionNode = Fn(() => { const t = phase(); return P.add(vec3(t.mul(-3.0), t.mul(9.0), sin(SD.mul(30.0).add(timeU.mul(.6))).mul(t.mul(2.0)))); })();
  mat.scaleNode = Fn(() => vec2(SZ.mul(float(.5).add(phase().mul(1.3)))))();
  mat.colorNode = Fn(() => vec4(vec3(.92, .9, .9).mul(sun.colU.mul(.5).add(.6)), 1.0))();
  mat.opacityNode = Fn(() => { const t = phase(), d = length(uv().sub(.5)).mul(2.0); return smoothstep(1.0, .1, d).mul(smoothstep(0.0, .1, t)).mul(float(1).sub(t)).mul(.16); })();
  const sp = new THREE.Sprite(mat); sp.count = N; sp.frustumCulled = false; sp.renderOrder = 5; scene.add(sp);
  return { lvl };
}
