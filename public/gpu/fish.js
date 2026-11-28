// Fische (Forellen) in Blue Lake und Wasserfallbecken: kleine Schwärme, die sich unter Wasser bewegen
import * as THREE from 'three/webgpu';
import { heightAt, rng } from './world.js';

function fishGeo() {
  // Körper (Spindel) + Schwanzflosse + Rückenflosse, Länge 1 entlang +z
  const g = new THREE.SphereGeometry(.5, 10, 8); g.scale(.17, .22, 1);
  const tail = new THREE.ConeGeometry(.22, .42, 4); tail.rotateX(-Math.PI / 2); tail.scale(.12, 1, 1); tail.translate(0, 0, -.62);
  const fin = new THREE.ConeGeometry(.11, .3, 3); fin.translate(0, .27, -.05);
  const geos = [g, tail, fin].map(x => x.toNonIndexed());
  let n = 0; for (const x of geos) n += x.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
  for (const x of geos) { x.computeVertexNormals(); pos.set(x.attributes.position.array, o * 3); nor.set(x.attributes.normal.array, o * 3); o += x.attributes.position.count; }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return out;
}

export function createFish(scene, info) {
  const R = rng(321), schools = [];
  const b = info.blueLake;
  for (let i = 0; i < 9; i++) { const a = R() * 6.28, d = b.r * (.15 + R() * .55), x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d, fl = heightAt(x, z); if (fl < b.y - 1.4) schools.push({ x, z, lvl: b.y, floor: fl, r: 5 + R() * 9, n: 8 + Math.floor(R() * 6) }); }
  const F = info.falls; if (F && F.pool.lvl) for (let i = 0; i < 2; i++) schools.push({ x: F.pool.x + (R() - .5) * 8, z: F.pool.z + (R() - .5) * 8, lvl: F.pool.lvl, floor: F.pool.bed, r: 3 + R() * 3, n: 7 });
  const fish = []; schools.forEach((s, si) => { for (let k = 0; k < s.n; k++) fish.push({ s, a: R() * 6.28, w: (.25 + R() * .25) * (R() < .5 ? 1 : -1) / Math.max(.6, s.r / 8), rr: s.r * (.4 + R() * .6), dy: R(), len: .35 + R() * .25, ph: R() * 6 }); });
  const mat = new THREE.MeshStandardNodeMaterial({ color: 0xaab4b0, roughness: .5, metalness: .15, emissive: 0x2d3836 });
  const im = new THREE.InstancedMesh(fishGeo(), mat, fish.length); im.frustumCulled = false; scene.add(im);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  fish.forEach((f, i) => { col.setHSL(.08 + (i % 5) * .02, .2 + (i % 3) * .1, .5 + (i % 4) * .06); im.setColorAt(i, col); });
  return function update(t) {
    fish.forEach((f, i) => {
      const s = f.s, a = f.a + t * f.w, x = s.x + Math.cos(a) * f.rr, z = s.z + Math.sin(a) * f.rr, depth = s.lvl - s.floor;
      const y = s.floor + .5 + (depth - 1.4) * (.2 + .6 * (.5 + .5 * Math.sin(t * .3 + f.ph))) * f.dy + .1;
      const sg = Math.sign(f.w); q.setFromAxisAngle(up, Math.atan2(-Math.sin(a) * sg, Math.cos(a) * sg) + Math.sin(t * 7 + f.ph) * .22);
      m.compose(V.set(x, Math.min(y, s.lvl - .5), z), q, S.set(f.len * 1.7, f.len * 1.7, f.len * 3.6)); im.setMatrixAt(i, m);
    });
    im.instanceMatrix.needsUpdate = true;
  };
}
