// Schwebende Staub- und Pollenflocken, die im tiefen Sonnenlicht glitzern (folgen dem Spieler)
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, instancedBufferAttribute, fract, sin, cos, smoothstep, length, mix, uv, uniform, floor, abs, dot, pow, max, cameraPosition, normalize } from 'three/tsl';
import { sun, timeU } from './sky.js';
import { rng } from './world.js';

export function createDust(scene, count = 420) {
  const r = rng(909), a = new Float32Array(count * 3), sd = new Float32Array(count);
  for (let i = 0; i < count; i++) { a[i * 3] = r(); a[i * 3 + 1] = r(); a[i * 3 + 2] = r(); sd[i] = r(); }
  const A = instancedBufferAttribute(new THREE.InstancedBufferAttribute(a, 3)), S = instancedBufferAttribute(new THREE.InstancedBufferAttribute(sd, 1));
  const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const BOX = 46.0;
  mat.positionNode = Fn(() => {
    const drift = vec3(timeU.mul(.55), timeU.mul(.08).add(sin(timeU.mul(.6).add(S.mul(30.0))).mul(.5)), timeU.mul(.4));
    const p = A.mul(BOX).add(drift.mul(1.0).add(vec3(sin(timeU.mul(.7).add(S.mul(11.0))).mul(1.2), cos(timeU.mul(.9).add(S.mul(17.0))).mul(.6), cos(timeU.mul(.5).add(S.mul(7.0))).mul(1.2))));
    const rel = p.sub(cameraPosition.mul(1.0));
    const w = rel.sub(floor(rel.div(BOX)).mul(BOX)).sub(BOX * .5);        // um die Kamera herum umbrechen
    return cameraPosition.add(vec3(w.x, w.y.mul(.35).add(S.mul(5.0)).sub(1.0), w.z));
  })();
  mat.scaleNode = Fn(() => vec2(float(.035).add(S.mul(.05))))();
  mat.colorNode = Fn(() => vec4(mix(vec3(1.0, .8, .55), vec3(1.0, .95, .8), S).mul(sun.colU).mul(2.2), 1.0))();
  mat.opacityNode = Fn(() => {
    const d = length(uv().sub(.5)).mul(2.0), tw = sin(timeU.mul(1.7).add(S.mul(40.0))).mul(.5).add(.5);
    return smoothstep(1.0, .1, d).mul(float(.25).add(tw.mul(.75))).mul(.7);
  })();
  const sp = new THREE.Sprite(mat); sp.count = count; sp.frustumCulled = false; sp.renderOrder = 6; scene.add(sp); return sp;
}
