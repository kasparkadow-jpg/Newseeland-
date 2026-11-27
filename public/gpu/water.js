// Seen: Emerald Lakes (türkis, mineralisch, leuchtend), Blue Lake (tiefblau). Spiegelung des Abendhimmels, Sonnenglitzer, Wellen.
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, sin, mix, smoothstep, clamp, dot, normalize, pow, max, reflect, abs, positionWorld, cameraPosition, texture, mx_noise_float, If, Discard, saturate, length } from 'three/tsl';
import { sun, timeU, buildSkyFn } from './sky.js';
import { W } from './world.js';

const nz = (p) => mx_noise_float(p).mul(.5).add(.5);

export function createWater(scene, info, heightTex) {
  const half = W.half, size = W.size;
  const terrainH = (xz) => { const t = texture(heightTex, clamp(xz.add(half).div(size), 0.0, 1.0)); return t.x.add(t.y).mul(16.0).sub(200.0); };
  const reflFn = buildSkyFn(3, false);
  const make = (kind, cx, cz, rr) => {
    const emerald = kind === 'emerald';
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false });
    mat.colorNode = Fn(() => {
      const wp = positionWorld, wy = wp.y;
      const depth = wy.sub(terrainH(wp.xz)).negate();             // Wassertiefe: Spiegel liegt über dem Grund -> terrainH < wy => positiv
      const d = terrainH(wp.xz);
      const water = wy.sub(d);                                    // >0: Wasser
      const mask = length(wp.xz.sub(vec2(cx, cz))).sub(rr.mul(float(1.0).add(nz(vec3(wp.x.mul(.04), 0.0, wp.z.mul(.04))).mul(.16))));
      If(water.lessThan(0.0).or(mask.greaterThan(0.0)), () => { Discard(); });
      const V = normalize(cameraPosition.sub(wp));
      // Wellen: Normale aus Rauschen
      const q = wp.xz.mul(emerald ? .9 : .35), t = timeU, e = float(.04);
      const wv = (a) => nz(vec3(a.x.add(t.mul(.12)), t.mul(.05), a.y)).add(nz(vec3(a.x.mul(2.3).sub(t.mul(.17)), t.mul(.06), a.y.mul(2.3).add(5.0))).mul(.5)).add(nz(vec3(a.x.mul(5.1), t.mul(.2), a.y.mul(5.1).sub(t.mul(.25)))).mul(.2));
      const h0 = wv(q);
      const amp = emerald ? .11 : .16;
      const Nw = normalize(vec3(wv(q.add(vec2(e, 0.0))).sub(h0).div(e).mul(amp), 1.0, wv(q.add(vec2(0.0, e))).sub(h0).div(e).mul(amp)));
      const F = pow(float(1).sub(max(dot(Nw, V), 0.0)), 4.0).mul(.85).add(.04);
      const Rv = reflect(V.negate(), Nw);
      const Rg = vec3(Rv.x, max(Rv.y, .02), Rv.z);
      const sky = reflFn(normalize(Rg));
      // Farbe: Smaragd-Türkis (milchig, mineralhaltig) bzw. tiefes Blau
      const shallow = emerald ? vec3(.04, .66, .62) : vec3(.04, .26, .46), deep = emerald ? vec3(.0, .2, .3) : vec3(.01, .07, .18);
      const tdepth = smoothstep(0.0, emerald ? 3.2 : 9.0, water);
      // milchige Farbwirbel (Mineralien), langsam ziehend
      const warp = nz(vec3(wp.x.mul(.7).add(t.mul(.05)), 1.0, wp.z.mul(.7))).mul(2.2);
      const swirl = nz(vec3(wp.x.mul(.26).add(warp), t.mul(.03), wp.z.mul(.26).sub(warp)));
      const milk = emerald ? vec3(.2, .82, .7) : vec3(.07, .30, .52);
      let col = mix(shallow, deep, tdepth.mul(emerald ? .8 : .9));
      col = mix(col, milk, smoothstep(.45, .8, swirl).mul(emerald ? .55 : .25));
      col = col.add(nz(vec3(wp.x.mul(.6), t.mul(.04), wp.z.mul(.6))).mul(emerald ? .08 : .02).mul(vec3(.0, .8, .6)));
      // mineralischer, heller Uferrand
      const rim = smoothstep(emerald ? .9 : .35, 0.0, water);
      col = mix(col, vec3(.85, .86, .72), rim.mul(emerald ? .85 : .25));
      col = mix(col, sky, F.mul(emerald ? .62 : .9));
      // Schaum und Salzkruste am Ufer, wellenartig auslaufend
      const lap = water.sub(float(.06).add(sin(t.mul(1.3).add(wp.x.mul(.8)).add(wp.z.mul(.6))).mul(.05)));
      const foamN = nz(vec3(wp.x.mul(4.0), t.mul(.25), wp.z.mul(4.0)));
      const foam = smoothstep(.2, .0, lap).mul(smoothstep(.3, .7, foamN)).mul(emerald ? .85 : .5);
      col = mix(col, vec3(.95, .96, .9), foam);
      // Sonnenglitzer
      const Ls = sun.dirU, sp = max(dot(Rv, Ls), 0.0);
      col = col.add(sun.colU.mul(pow(sp, 160.0).mul(8.0).add(pow(sp, 18.0).mul(.35))));
      if (emerald) col = col.add(vec3(.0, .1, .09));              // Eigenleuchten
      const alpha = mix(float(emerald ? .5 : .55), float(.98), smoothstep(0.0, emerald ? 2.4 : 7.0, water)).mul(smoothstep(0.0, .07, water));
      return vec4(col, alpha);
    })();
    return mat;
  };
  const meshes = [];
  const add = (x, y, z, r, mat) => { const g = new THREE.PlaneGeometry(r * 3.2, r * 3.2, 1, 1); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mat); m.position.set(x, y, z); m.frustumCulled = false; m.renderOrder = -10; scene.add(m); meshes.push(m); };
  for (const p of info.pools) add(p.x, p.y, p.z, p.r * 1.25, make('emerald', p.x, p.z, float(p.r * 1.35)));
  const b = info.blueLake; add(b.x, b.y, b.z, b.r * 1.9, make('blue', b.x, b.z, float(b.r * 1.2)));
  return { meshes };
}
