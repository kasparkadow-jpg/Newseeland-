// Kāhu (Sumpfweihen) kreisen langsam über der Hochebene
import * as THREE from 'three/webgpu';
import { heightAt, rng } from './world.js';

export function createBirds(scene, info) {
  const r = rng(404), birds = [];
  const hm = new THREE.MeshStandardNodeMaterial({ color: 0x3b2d22, roughness: .9, side: THREE.DoubleSide }), pm = new THREE.MeshStandardNodeMaterial({ color: 0xd8cfc2, roughness: .9, side: THREE.DoubleSide });
  const centers = [[430, -240], [700, -420], [150, -300]];
  centers.forEach(([cx, cz], i) => {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.CapsuleGeometry(.12, .5, 3, 6), hm); body.rotation.x = Math.PI / 2; g.add(body);
    const tail = new THREE.Mesh(new THREE.PlaneGeometry(.26, .4), pm); tail.rotation.x = -Math.PI / 2; tail.position.set(0, 0, .5); g.add(tail);
    const wing = (sx) => { const w = new THREE.Group(), m = new THREE.Mesh(new THREE.PlaneGeometry(1.0, .42), hm); m.rotation.x = -Math.PI / 2; m.position.x = sx * .5; w.add(m); g.add(w); return w; };
    const wl = wing(1), wr = wing(-1); g.scale.setScalar(2.6); scene.add(g);
    birds.push({ g, wl, wr, a: r() * 6.28, w: (.1 + r() * .08) * (i % 2 ? -1 : 1), cx, cz, rad: 60 + r() * 80, y: 70 + r() * 60, ph: r() * 6 });
  });
  return { update(t, dt) {
    for (const b of birds) {
      b.a += dt * b.w; const x = b.cx + Math.cos(b.a) * b.rad, z = b.cz + Math.sin(b.a) * b.rad, y = heightAt(x, z) + b.y + Math.sin(b.a * .7 + b.ph) * 8;
      b.g.position.set(x, y, z); b.g.rotation.set(0, b.w > 0 ? Math.PI - b.a : -b.a, Math.sin(b.a * .7 + b.ph) * .05); b.g.rotateZ(.28);
      const f = Math.sin(t * 1.4 + b.ph) * .07; b.wl.rotation.z = .1 + f; b.wr.rotation.z = -.1 - f;
    }
  } };
}
