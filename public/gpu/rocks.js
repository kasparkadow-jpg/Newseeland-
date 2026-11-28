// Eckige, unregelmäßige Felsbrocken (Basalt) und Laubkronen als flach schattierte Geometrie
import * as THREE from 'three/webgpu';
const h = (x, y, z) => { let n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return n - Math.floor(n); };
export function rockGeo(detail = 1, rough = .32, seed = 0) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  const cache = new Map();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const k = v.x.toFixed(3) + v.y.toFixed(3) + v.z.toFixed(3);
    let f = cache.get(k); if (f === undefined) { f = 1 + (h(v.x + seed, v.y, v.z) - .5) * rough * 2 + (h(v.x * 3.1, v.y * 3.1 + seed, v.z * 3.1) - .5) * rough; cache.set(k, f); }
    p.setXYZ(i, v.x * f, v.y * f * (v.y < 0 ? .5 : 1), v.z * f);
  }
  g.computeVertexNormals(); return g;
}
export function coneGeo() { const g = new THREE.ConeGeometry(1, 1, 7, 1); g.translate(0, .5, 0); return g; }
