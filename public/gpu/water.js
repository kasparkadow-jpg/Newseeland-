// Seen: Emerald Lakes (leuchtend aqua mit Farbverlauf Cremerand -> Mint -> Türkis), Blue Lake (tiefblau). Spiegelung, Sonnenglitzer, Wellen.
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, sin, cos, mix, smoothstep, clamp, dot, normalize, pow, max, reflect, abs, min, positionWorld, cameraPosition, texture, mx_noise_float, If, Discard, saturate, length } from 'three/tsl';
import { sun, timeU, buildSkyFn } from './sky.js';
import { W } from './world.js';

const nz = (p) => mx_noise_float(p).mul(.5).add(.5);
const SCHEMES = {
  emerald: { rim: [.86, .8, .5], shallow: [.45, .9, .72], mid: [.04, .72, .78], center: [.01, .5, .7], deep: [.0, .32, .55], scale: 1.0 },
  teal: { rim: [.84, .8, .52], shallow: [.4, .88, .7], mid: [.04, .68, .72], center: [.0, .48, .62], deep: [.0, .3, .5], scale: .9 },
  pale: { rim: [.86, .82, .52], shallow: [.5, .9, .78], mid: [.14, .8, .84], center: [.03, .62, .78], deep: [.0, .42, .64], scale: 1.1 },
  blue: { rim: [.14, .3, .3], shallow: [.06, .36, .46], mid: [.03, .24, .44], center: [.01, .14, .34], deep: [.0, .07, .22], scale: .55 },
};

export function createWater(scene, info, heightTex) {
  const half = W.half, size = W.size;
  const terrainH = (xz) => { const t = texture(heightTex, clamp(xz.add(half).div(size), 0.0, 1.0)); return t.x.add(t.y).mul(16.0).sub(200.0); };
  const reflFn = buildSkyFn(3, false);
  const make = (kind, cx, cz, a, b, rot, py) => {
    const S = SCHEMES[kind], emerald = kind !== 'blue', C = (v) => vec3(v[0], v[1], v[2]);
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    mat.colorNode = Fn(() => {
      const wp = positionWorld, wy = wp.y;
      const water = wy.sub(.06).sub(terrainH(wp.xz));                          // Wassertiefe in Metern (> 0: unter dem Spiegel)
      // großzügige Maske (die Uferlinie bestimmt das Gelände)
      const dx = wp.x.sub(cx), dz = wp.z.sub(cz), cr = Math.cos(rot), sr = Math.sin(rot);
      const q = length(vec2(dx.mul(cr).add(dz.mul(sr)).div(a), dx.mul(-sr).add(dz.mul(cr)).div(b)));
      If(water.lessThan(0.0).or(q.greaterThan(1.3)).or(cameraPosition.y.lessThan(py)), () => { Discard(); });   // nicht von unten ("Decke") und nur in Seenähe
      const V = normalize(cameraPosition.sub(wp));
      const t = timeU, e = float(.04);
      const wv = (p2) => nz(vec3(p2.x.add(t.mul(.12)), t.mul(.05), p2.y)).add(nz(vec3(p2.x.mul(2.3).sub(t.mul(.17)), t.mul(.06), p2.y.mul(2.3).add(5.0))).mul(.5)).add(nz(vec3(p2.x.mul(5.1), t.mul(.2), p2.y.mul(5.1).sub(t.mul(.25)))).mul(emerald ? .2 : .0));
      const qq = wp.xz.mul(emerald ? .9 : .35), h0 = wv(qq), amp = emerald ? float(.1) : float(.05).div(float(1).add(length(wp.sub(cameraPosition)).mul(.02)));
      const Nw = normalize(vec3(wv(qq.add(vec2(e, 0.0))).sub(h0).div(e).mul(amp), 1.0, wv(qq.add(vec2(0.0, e))).sub(h0).div(e).mul(amp)));
      const F = pow(float(1).sub(max(dot(Nw, V), 0.0)), 5.0).mul(emerald ? .3 : .6).add(.02);
      const Rv = reflect(V.negate(), Nw), sky = min(reflFn(normalize(vec3(Rv.x, max(Rv.y, .02), Rv.z))), vec3(.85, .8, .85));
      // Farbverlauf nach Tiefe: Cremerand -> Mint -> Aqua -> tiefes Türkis
      const d = water.mul(S.scale).mul(1.5);
      let col = mix(C(S.rim), C(S.shallow), smoothstep(.04, .55, d));
      col = mix(col, C(S.mid), smoothstep(.4, 1.6, d));
      col = mix(col, C(S.center), smoothstep(1.3, 3.2, d));
      col = mix(col, C(S.deep), smoothstep(3.0, 6.5, d).mul(.7));
      // milchige Mineralwolken
      const warp = nz(vec3(wp.x.mul(.55).add(t.mul(.04)), 1.0, wp.z.mul(.55))).mul(2.4);
      const swirl = nz(vec3(wp.x.mul(.22).add(warp), t.mul(.025), wp.z.mul(.22).sub(warp)));
      col = mix(col, col.mul(1.28).add(vec3(.03, .07, .05)), smoothstep(.5, .85, swirl).mul(emerald ? .6 : .2));
      col = mix(col, col.mul(.82), smoothstep(.55, .15, swirl).mul(.35));
      col = mix(col, sky, F.mul(emerald ? .5 : .8));
      // Schaum/Salzkruste, wellenartig auslaufend
      const lap = water.sub(float(.05).add(sin(t.mul(1.3).add(wp.x.mul(.8)).add(wp.z.mul(.6))).mul(.04)));
      const foam = smoothstep(.14, .0, lap).mul(smoothstep(.3, .7, nz(vec3(wp.x.mul(4.0), t.mul(.25), wp.z.mul(4.0))))).mul(emerald ? .7 : .4);
      col = mix(col, vec3(.96, .95, .86), foam);
      // Sonnenglitzer
      const sp = max(dot(Rv, sun.dirU), 0.0);
      col = col.add(sun.colU.mul(pow(sp, 160.0).mul(2.5).add(pow(sp, 18.0).mul(.12))));
      if (emerald) col = col.add(col.mul(.12));                          // leuchtet von innen
      return vec4(min(col, vec3(.95)), emerald ? smoothstep(0.0, .12, water) : smoothstep(0.0, .12, water).mul(mix(float(.55), float(1.0), smoothstep(.2, 2.4, water))));
    })();
    return mat;
  };
  const meshes = [];
  const add = (x, y, z, w, mat) => { const g = new THREE.PlaneGeometry(w, w, 1, 1); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.set(x, y + .06, z); m.frustumCulled = false; m.renderOrder = -10; scene.add(m); meshes.push(m); };
  for (const p of info.pools) add(p.x, p.y, p.z, Math.max(p.a, p.b) * 3.9, make(p.color || 'emerald', p.x, p.z, p.a, p.b, p.rot, p.y));
  const b = info.blueLake; add(b.x, b.y, b.z, b.r * 3.8, make('blue', b.x, b.z, b.r * 1.2, b.r * 1.2, 0, b.y));
  return { meshes };
}
