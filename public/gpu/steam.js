// Dampf: weiche, instanzierte Sprites über den Seen und an Dampflöchern, vom Abendlicht gefärbt
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, instancedBufferAttribute, fract, sin, cos, smoothstep, length, mix, uv, uniform } from 'three/tsl';
import { heightAt, rng } from './world.js';
import { sun, timeU } from './sky.js';

export function createSteam(scene, info) {
  const r = rng(77), pos = [], seed = [], size = [];
  const emit = (x, z, y, n, rad, sz) => { for (let i = 0; i < n; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * rad; pos.push(x + Math.cos(a) * d, y, z + Math.sin(a) * d); seed.push(r()); size.push(sz * (.7 + r() * .6)); } };
  for (const p of info.pools) emit(p.x, p.z, p.y + .1, Math.round(p.r * 1.1), p.r * .9, 5.5);
  const vents = [[395, -290], [358, -238], [506, -160], [298, -332], [248, -252], [462, -318], [575, -230]];
  for (const [x, z] of vents) emit(x, z, heightAt(x, z) + .2, 18, 1.8, 2.6);
  const N = seed.length;
  const aPos = new THREE.InstancedBufferAttribute(new Float32Array(pos), 3), aSeed = new THREE.InstancedBufferAttribute(new Float32Array(seed), 1), aSize = new THREE.InstancedBufferAttribute(new Float32Array(size), 1);
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false });
  const P = instancedBufferAttribute(aPos), SD = instancedBufferAttribute(aSeed), SZ = instancedBufferAttribute(aSize);
  const phase = () => fract(timeU.mul(.07).add(SD));
  mat.positionNode = Fn(() => {
    const t = phase();
    const wob = vec3(sin(timeU.mul(.5).add(SD.mul(20.0))), 0.0, cos(timeU.mul(.4).add(SD.mul(13.0)))).mul(t.mul(1.4));
    const wind = vec3(.8, 0.0, .6).mul(t.mul(t).mul(5.0));
    return P.add(vec3(0.0, t.mul(11.0), 0.0)).add(wob).add(wind);
  })();
  mat.scaleNode = Fn(() => vec2(SZ.mul(float(.4).add(phase().mul(1.6)))))();
  mat.colorNode = Fn(() => {
    const t = phase(), warm = mix(vec3(1.0, .72, .5), vec3(.7, .62, .8), t);
    return vec4(warm.mul(sun.colU.mul(.8).add(.55)), 1.0);
  })();
  mat.opacityNode = Fn(() => {
    const t = phase(), d = length(uv().sub(.5)).mul(2.0);
    return smoothstep(1.0, .15, d).mul(smoothstep(0.0, .12, t)).mul(float(1).sub(t)).mul(.11);
  })();
  const sp = new THREE.Sprite(mat); sp.count = N; sp.frustumCulled = false; sp.renderOrder = 5; scene.add(sp);
  return sp;
}
