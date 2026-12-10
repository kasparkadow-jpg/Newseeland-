// Flugzeugteile: Modelle, Flug-Animation (Teil schwebt vom Kiwi zum Auto bzw. zum Flugzeug), Zerfall bei falscher Antwort.
import * as THREE from 'three/webgpu';

export const PART_KINDS = {
  prop: { st: 'em', name: 'Propeller', ic: '🌀', glow: 0x7affb0 },
  engine: { st: 'bl', name: 'Engine', ic: '⚙️', glow: 0x7ad0ff },
  wing: { st: 'wf', name: 'Wing flap', ic: '🪽', glow: 0xffe080 },
};
export const PART_OF_STATION = { em: 'prop', bl: 'engine', wf: 'wing' };

export function createParts({ scene, M, mesh, haloTex }) {
  const glowMat = (c, o = .8) => new THREE.SpriteNodeMaterial({ map: haloTex, color: c, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: o, fog: false });
  const dark = M(0x2a323c, { metalness: .6, roughness: .35, emissive: 0x06080a }), orange = M(0xf07a20, { emissive: 0x3a1a04 }), white = M(0xf4f4f2, { emissive: 0x2a2a2a, roughness: .5 }), steel = M(0x9aa2aa, { metalness: .6, roughness: .3, emissive: 0x101214 });

  // Modell eines Teils (ca. 1 m gross, Mittelpunkt im Ursprung)
  function make(kind, withGlow = true) {
    const g = new THREE.Group();
    if (kind === 'prop') {
      g.add(mesh(new THREE.CylinderGeometry(.13, .16, .34, 14), steel, 0, 0, 0)).rotation.x = Math.PI / 2;
      for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3, bl = new THREE.Group(); bl.add(mesh(new THREE.BoxGeometry(.2, 1.15, .05), dark, 0, .62, 0)); bl.add(mesh(new THREE.BoxGeometry(.2, .22, .055), orange, 0, 1.08, 0)); bl.rotation.z = a; bl.rotation.x = .12; g.add(bl); }
    } else if (kind === 'engine') {
      g.add(mesh(new THREE.BoxGeometry(.9, .55, .6), dark, 0, 0, 0));
      for (const x of [-.28, 0, .28]) { g.add(mesh(new THREE.CylinderGeometry(.12, .12, .34, 10), orange, x, .42, 0)); g.add(mesh(new THREE.CylinderGeometry(.06, .06, .5, 8), steel, x, -.3, .3)).rotation.x = Math.PI / 2; }
      g.add(mesh(new THREE.CylinderGeometry(.18, .18, .12, 12), steel, .5, 0, 0)).rotation.z = Math.PI / 2;
    } else {   // wing
      g.add(mesh(new THREE.BoxGeometry(1.7, .09, .78), white, 0, 0, 0)); g.add(mesh(new THREE.BoxGeometry(1.7, .1, .2), orange, 0, .005, -.29));
      g.add(mesh(new THREE.CylinderGeometry(.05, .05, 1.7, 8), steel, 0, 0, .39)).rotation.z = Math.PI / 2;
    }
    if (withGlow) { const s = new THREE.Sprite(glowMat(PART_KINDS[kind].glow, .65)); s.scale.set(3.4, 3.4, 1); g.add(s); g.userData.glow = s; }
    g.userData.kind = kind; return g;
  }

  // Funken-Pool fuer Schweif und Staub
  const mkPool = (n, additive) => { const a = []; for (let i = 0; i < n; i++) { const m = new THREE.SpriteNodeMaterial({ map: haloTex, color: 0xffffff, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, opacity: 0, fog: false }), sp = new THREE.Sprite(m); sp.visible = false; scene.add(sp); a.push({ sp, life: 0, vx: 0, vy: 0, vz: 0, grow: 0, size: 1, dust: !additive }); } return a; };
  const poolG = mkPool(60, true), poolD = mkPool(40, false), pool = [...poolG, ...poolD]; let pi = 0, pd = 0;
  const emit = (x, y, z, o = {}) => { const p = o.dust ? poolD[pd = (pd + 1) % poolD.length] : poolG[pi = (pi + 1) % poolG.length]; p.sp.position.set(x, y, z); p.life = 1; p.vx = o.vx || 0; p.vy = o.vy || 0; p.vz = o.vz || 0; p.size = o.size || .5; p.grow = o.grow || 0; p.decay = o.decay || 1.4; p.op = o.op || .7; p.sp.material.color.setHex(o.color || 0xffffff); p.sp.visible = true; };

  const flights = [];
  const ease = (t) => t * t * (3 - 2 * t);
  // Teil fliegt von A nach B (B darf sich bewegen: to() liefert die aktuelle Position)
  function fly(kind, from, to, { dur = 2.4, arc = 7, scale = 1, endScale = .4, onDone, spin = 3 } = {}) {
    const g = make(kind); g.scale.setScalar(scale); g.position.set(...from); scene.add(g);
    const f = { g, from: from.slice(), to, t: 0, dur, arc, scale, endScale, onDone, spin, kind, trail: 0 }; flights.push(f); return f;
  }
  // Teil zerfaellt: faellt zu Boden, wird grau und loest sich in Staub auf
  function crumble(kind, at, { onDone } = {}) {
    const g = make(kind, false); g.position.set(...at); scene.add(g);
    const f = { g, crumble: true, t: 0, dur: 2.6, y0: at[1], onDone, kind }; flights.push(f); return f;
  }
  // Teil erscheint kurz (z. B. beim Heben aus dem See)
  function burst(x, y, z, color = 0xffe080, n = 16) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 1.5 + Math.random() * 3; emit(x, y, z, { vx: Math.cos(a) * s, vy: 1.5 + Math.random() * 3.5, vz: Math.sin(a) * s, size: .35 + Math.random() * .4, color, decay: 1, op: .9 }); } }

  function tick(dt) {
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i]; f.t += dt; const g = f.g;
      if (f.crumble) {
        const u = f.t / f.dur; g.position.y = Math.max(f.y0 - 1.4, f.y0 - u * u * 6); g.rotation.x += dt * 1.4; g.rotation.z += dt * .9;
        g.traverse(o => { if (o.isMesh && !o.userData.gray) { o.userData.gray = 1; o.material = o.material.clone(); o.material.color.setHex(0x6a625a); o.material.emissive && o.material.emissive.setHex(0x000000); } });
        if (Math.random() < dt * 40) emit(g.position.x + (Math.random() - .5) * .8, g.position.y + (Math.random() - .5) * .5, g.position.z + (Math.random() - .5) * .8, { vx: (Math.random() - .5) * 1.2, vy: .6 + Math.random(), vz: (Math.random() - .5) * 1.2, size: .8 + Math.random() * .8, grow: 1.4, decay: .8, op: .55, dust: true, color: 0xa09080 });
        g.scale.setScalar(Math.max(.01, 1 - Math.pow(Math.max(0, u - .35) / .65, 2)));
        if (f.t >= f.dur) { scene.remove(g); flights.splice(i, 1); f.onDone && f.onDone(); }
        continue;
      }
      const u = Math.min(1, f.t / f.dur), e = ease(u), to = typeof f.to === 'function' ? f.to() : f.to;
      g.position.set(f.from[0] + (to[0] - f.from[0]) * e, f.from[1] + (to[1] - f.from[1]) * e + Math.sin(e * Math.PI) * f.arc, f.from[2] + (to[2] - f.from[2]) * e);
      g.rotation.y += dt * f.spin; g.scale.setScalar(f.scale + (f.endScale - f.scale) * e);
      if (g.userData.glow) g.userData.glow.material.opacity = .5 + .25 * Math.sin(f.t * 9);
      f.trail -= dt; if (f.trail <= 0) { f.trail = .03; emit(g.position.x + (Math.random() - .5) * .6, g.position.y + (Math.random() - .5) * .6, g.position.z + (Math.random() - .5) * .6, { vy: -.4, size: .5 + Math.random() * .4, color: PART_KINDS[f.kind].glow, decay: 1.6, op: .75 }); }
      if (u >= 1) { scene.remove(g); flights.splice(i, 1); burst(to[0], to[1], to[2], PART_KINDS[f.kind].glow, 12); f.onDone && f.onDone(); }
    }
    for (const p of pool) { if (p.life <= 0) { if (p.sp.visible) p.sp.visible = false; continue; } p.life -= dt * p.decay; p.sp.position.x += p.vx * dt; p.sp.position.y += p.vy * dt; p.sp.position.z += p.vz * dt; p.vy -= dt * (p.dust ? -.2 : 2.2); p.size += p.grow * dt; p.sp.material.opacity = Math.max(0, p.life) * p.op; p.sp.scale.setScalar(Math.max(.05, p.size)); }
  }
  return { make, fly, crumble, burst, emit, tick, busy: () => flights.length > 0 };
}
