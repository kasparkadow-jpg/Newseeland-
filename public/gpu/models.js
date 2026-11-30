// Gescannte Modelle (Poly Haven, CC0): Felsblöcke, Totholz, Gras. Werden als Instanzen verteilt.
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const loader = new GLTFLoader();
export async function loadGlb(url, opt = {}) {
  const g = await loader.loadAsync(url); const meshes = [];
  g.scene.updateMatrixWorld(true);
  g.scene.traverse(o => { if (o.isMesh) { const geo = o.geometry.clone(); geo.applyMatrix4(o.matrixWorld); meshes.push({ geo, mat: o.material }); } });
  if (opt.height) {   // auf Zielhöhe skalieren, Fuß auf y=0, Mitte auf x=z=0
    const b = new THREE.Box3(); meshes.forEach(m => { m.geo.computeBoundingBox(); b.union(m.geo.boundingBox); });
    const k = opt.height / (b.max.y - b.min.y), cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    meshes.forEach(m => { m.geo.translate(-cx, -b.min.y, -cz); m.geo.scale(k, k, k); });
  }
  return meshes;
}
// Instanz-Menge aus einem Mesh: items = [[x,y,z,scale,rotY,tiltX,tiltZ]]
export function instanced(scene, mesh, items, opts = {}) {
  const mat = mesh.mat; if (opts.alphaTest) { mat.alphaTest = opts.alphaTest; mat.transparent = false; mat.side = THREE.DoubleSide; }
  if (opts.emissive != null && mat.emissive) { mat.emissive.setScalar(opts.emissive); }
  const im = new THREE.InstancedMesh(mesh.geo, mat, items.length), m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  items.forEach(([x, y, z, sc, ry, tx = 0, tz = 0], i) => { e.set(tx, ry, tz); q.setFromEuler(e); m.compose(p.set(x, y, z), q, s.set(sc, sc, sc)); im.setMatrixAt(i, m); });
  im.frustumCulled = false; scene.add(im); return im;
}
