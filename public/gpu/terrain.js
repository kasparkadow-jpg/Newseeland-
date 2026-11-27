// Gelände: Geometrie-Clipmaps (8 Stufen) + Shader mit Höhenfeld-Schatten, Vulkangestein, Tussock-Boden, Schnee, Weg.
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, vec4, If, uniform, mix, smoothstep, clamp, dot, normalize, pow, max, min, abs, sqrt, exp, length, positionLocal, positionWorld, cameraPosition, texture, attribute, mx_noise_float, saturate, reflect, floor, fract, sin, select, step } from 'three/tsl';
import { W } from './world.js';
import { sun, timeU } from './sky.js';
import { cloudShadow } from './lighting.js';

const M = 128;                         // Quads pro Seite je Stufe
const LEVELS = 9;                      // Stufen: 2 m, 4 m, ... 512 m
export const SPACING0 = 2.0;
export const terrainQ = { shadowSteps: 22, shadowGrow: 1.34, detail: 2 };

function buildLevelGeometry(level) {
  const pos = [], skirt = [], idx = [];
  const vi = (i, j) => j * (M + 1) + i;
  for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) { pos.push(i - M / 2, 0, j - M / 2); skirt.push(0); }
  const hole = level === 0 ? -1 : 28;   // Innenloch (Stufe 0 hat keins), etwas kleiner als die feinere Stufe -> Überlappung
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    if (hole > 0 && Math.abs(i + .5 - M / 2) < hole && Math.abs(j + .5 - M / 2) < hole) continue;
    const a = vi(i, j), b = vi(i + 1, j), c = vi(i, j + 1), d = vi(i + 1, j + 1);
    idx.push(a, c, b, b, c, d);
  }
  // Schürze am Außenrand gegen Risse
  const base = pos.length / 3;
  const edge = [];
  for (let i = 0; i <= M; i++) { edge.push([i, 0]); }
  for (let j = 1; j <= M; j++) { edge.push([M, j]); }
  for (let i = M - 1; i >= 0; i--) { edge.push([i, M]); }
  for (let j = M - 1; j >= 1; j--) { edge.push([0, j]); }
  edge.forEach(([i, j]) => { pos.push(i - M / 2, 0, j - M / 2); skirt.push(1); });
  const E = edge.length;
  for (let k = 0; k < E; k++) {
    const k2 = (k + 1) % E, a = vi(edge[k][0], edge[k][1]), b = vi(edge[k2][0], edge[k2][1]), c = base + k, d = base + k2;
    idx.push(a, b, c, b, d, c, a, c, b, b, c, d);   // beidseitig sichtbar
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('skirt', new THREE.Float32BufferAttribute(skirt, 1));
  g.setIndex(idx);
  return g;
}

// Rauschen (0..1)
const nz = (p) => mx_noise_float(p).mul(.5).add(.5);
// ---- Kiesel-Zellen (Voronoi, 3x3) mit analytischer Wölbung und Zufallswert je Zelle ----
const hash22 = Fn(([p]) => {
  let p3 = fract(vec3(p.x, p.y, p.x).mul(vec3(.1031, .1030, .0973)));
  p3 = p3.add(dot(p3, p3.yzx.add(33.33)));
  return fract(p3.xx.add(p3.yz).mul(p3.zy));
});
// liefert vec4(Höhe 0..1, Gradient x, Gradient z, Zell-Zufall)
const pebbles = (p, jitter = .8, cover = .45) => {
  const ip = floor(p), fp = fract(p);
  let d1 = float(9), cid = float(0), cvec = vec2(0, 0), rad = float(.5);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const o = vec2(i, j), h = hash22(ip.add(o)), pt = o.add(h.mul(jitter)).add(.5 * (1 - jitter));
    const dv = fp.sub(pt), d = length(dv);
    const present = h.x.mul(7.3).fract().lessThan(cover).select(float(1), float(.0001));   // nur ein Teil der Zellen trägt einen Stein
    const r = h.y.mul(.35).add(.5).mul(present);                // Steinradius je Zelle
    const dd = d.div(r);
    const better = dd.lessThan(d1);
    d1 = select(better, dd, d1); cid = select(better, h.x, cid); cvec = select(better, dv.div(r), cvec); rad = select(better, r, rad);
  }
  const t = clamp(float(1).sub(d1), 0.0, 1.0), dome = sqrt(clamp(float(1).sub(d1.mul(d1)), 0.0, 1.0));
  const gscale = float(1).div(max(dome, .25)).mul(.9);
  return vec4(dome, cvec.x.mul(gscale), cvec.y.mul(gscale), cid);
};


export function createTerrain(scene, data) {
  const { heightTex, maskTex } = data;
  const group = new THREE.Group(); scene.add(group);
  const half = W.half, size = W.size;
  const heightAtNode = (xz) => { // Höhe (Meter) an der Stelle xz
    const t = texture(heightTex, clamp(xz.add(half).div(size), 0.0, 1.0)).level(0);
    return t.x.add(t.y).mul(16.0).sub(200.0);
  };
  const uvOf = (xz) => clamp(xz.add(half).div(size), 0.0, 1.0);
  const sunDir = sun.dirU;
  const levels = [];

  // ---- Fragment-Shader-Funktion (gemeinsam) ----
  const shade = Fn(([wp]) => {
    const uv = uvOf(wp.xz);
    const hm = texture(heightTex, uv), mk = texture(maskTex, uv);
    const nx = hm.z, nzz = hm.w;
    const ny = sqrt(max(float(1).sub(nx.mul(nx)).sub(nzz.mul(nzz)), .0001));
    const dist = length(wp.sub(cameraPosition));
    const f1 = float(1).sub(smoothstep(40.0, 160.0, dist)), f2 = float(1).sub(smoothstep(10.0, 55.0, dist)), f3 = float(1).sub(smoothstep(3.0, 18.0, dist));
    // Rauschen in mehreren Maßstäben
    const nA = nz(wp.mul(.0045)), nB = nz(wp.mul(.031).add(vec3(3.1, 0, 7.7))), nC = nz(wp.mul(.19).add(vec3(9.3, 2, 1.1)));
    const Nv = normalize(vec3(nx, ny, nzz)).toVar('Nv');
    const stoneH = float(0).toVar('stoneH'), cellVar = float(0).toVar('cellVar'), crevice = float(0).toVar('crevice'), microV = float(.5).toVar('microV'), strataV = float(.5).toVar('strataV');
    const inS1 = float(0).toVar('inS1');
    // Schichtung und Rinnen an Hängen (nur bis mittlere Entfernung)
    If(dist.lessThan(300.0), () => {
      const e = float(.35);
      const gv = (q) => nz(q.mul(vec3(.11, .42, .11)).add(vec3(2.2, 5.1, 7.4)));
      const g0 = gv(wp), gX = gv(wp.add(vec3(e, 0, 0))), gZ = gv(wp.add(vec3(0, 0, e)));
      strataV.assign(nz(vec3(wp.x.mul(.035), wp.y.mul(.9), wp.z.mul(.035))));
      const steep = smoothstep(.12, .5, float(1).sub(Nv.y));
      Nv.assign(normalize(Nv.add(vec3(g0.sub(gX).mul(1.5).mul(f1).mul(steep), 0.0, g0.sub(gZ).mul(1.5).mul(f1).mul(steep)))));
    });
    // Kiesel und Brocken (nur in der Nähe)
    If(dist.lessThan(70.0), () => {
      const pb1 = pebbles(wp.xz.mul(5.6).add(vec2(2.0, 8.0)), .98, .55), pb2 = pebbles(wp.xz.mul(1.7).add(vec2(17.0, 3.0)), .98, .35), pb3 = pebbles(wp.xz.mul(19.0).add(vec2(5.0, 31.0)), 1.0, .6);
      const kA = f3.mul(.3), kB = f2.mul(.1), kC = f3.mul(f3).mul(.22);
      Nv.assign(normalize(Nv.add(vec3(pb1.y.mul(kA).add(pb2.y.mul(kB)).add(pb3.y.mul(kC)), 0.0, pb1.z.mul(kA).add(pb2.z.mul(kB)).add(pb3.z.mul(kC))))));
      const s1 = smoothstep(.0, .22, pb1.x), s2 = smoothstep(.0, .22, pb2.x), s3 = smoothstep(.0, .25, pb3.x);
      inS1.assign(s1);
      stoneH.assign(pb1.x.mul(f3).mul(.5).add(pb2.x.mul(f2).mul(.4)).add(pb3.x.mul(f3).mul(.2)));
      cellVar.assign(pb1.w.mul(s1).mul(f3).add(pb2.w.mul(s2).mul(f2).mul(.25)).add(pb3.w.mul(s3).mul(f3).mul(.4)));
      crevice.assign(float(1).sub(s1.mul(.6).add(s3.mul(.4))).mul(.12).mul(f3));
      microV.assign(nz(wp.mul(31.0).add(vec3(4.0, 1.0, 9.0))).mul(.5).add(nz(wp.mul(83.0)).mul(.5)));
    });
    const N = Nv, strata = strataV, micro = microV;
    const slope = float(1).sub(N.y);
    const h = wp.y;
    const grain = nz(wp.mul(1.15).add(vec3(5.5, 8, 2.2))).mul(.45).add(nC.mul(.4)).add(stoneH.mul(.35));
    // --- Materialien (linear) ---
    const red = mk.x, veg = mk.y, wet = mk.z, trail = mk.w;
    const ash = mix(vec3(.07, .063, .058), vec3(.2, .175, .15), grain.mul(.9).add(cellVar.mul(.3)));
    const scor = mix(mix(vec3(.28, .07, .03), vec3(.60, .2, .075), nB), vec3(.05, .043, .04), smoothstep(.45, .9, cellVar.mul(.7).add(nC.mul(.35))).mul(.85)).mul(grain.mul(.55).add(.55));
    const tus = mix(vec3(.26, .17, .07), vec3(.46, .33, .14), nB.mul(.7).add(nC.mul(.3))).mul(cellVar.mul(.3).add(.85));
    const sand = mix(vec3(.30, .26, .20), vec3(.52, .46, .36), nB).mul(cellVar.mul(.35).add(.82));
    const rockC = mix(vec3(.07, .062, .058), vec3(.24, .17, .13), strata.mul(.9).add(nC.mul(.2))).mul(nC.mul(.4).add(.65));
    const orange = smoothstep(.66, .82, nz(wp.mul(.09).add(vec3(1.3, 2.2, 3.1)))).mul(.55);
    const rockCol = mix(rockC, vec3(.42, .15, .05).mul(cellVar.mul(.5).add(.55)), orange.mul(red.mul(.7).add(.3)));
    // Gewichte
    const flat = smoothstep(.12, .03, slope);
    const rockW = smoothstep(.2, .42, slope.add(nB.sub(.5).mul(.1)));
    let col = mix(ash, sand, flat.mul(float(1).sub(veg)).mul(.6));
    col = mix(col, scor, smoothstep(.15, .65, red).mul(float(1).sub(rockW.mul(.6))));
    col = mix(col, tus, veg.mul(float(1).sub(rockW)).mul(smoothstep(.2, .5, veg.add(nB.sub(.5).mul(.5)))));
    col = mix(col, rockCol, rockW);
    // Schnee (Ruapehu, hohe Lagen)
    const ngc = vec2(data.info.places.ngauruhoe.x, data.info.places.ngauruhoe.z), noSnow = float(1).sub(smoothstep(900.0, 1700.0, length(wp.xz.sub(ngc)))).mul(900.0);
    const snowLine = float(1300.0).add(nA.sub(.5).mul(260.0)).add(nB.sub(.5).mul(90.0)).add(noSnow);
    const snow = smoothstep(snowLine, snowLine.add(160.0), h).mul(smoothstep(.62, .35, slope.add(nC.sub(.5).mul(.12)))).add(smoothstep(snowLine.add(300), snowLine.add(500), h).mul(.6));
    col = mix(col, vec3(.86, .88, .95).mul(nC.mul(.15).add(.9)), clamp(snow, 0.0, 1.0));
    // nasser Boden, Weg
    col = mix(col, col.mul(.55), wet.mul(.8));
    col = mix(col, mix(vec3(.30, .25, .19), vec3(.44, .37, .28), cellVar).mul(.9), trail.mul(.8));
    col = col.mul(float(1).sub(crevice)).mul(micro.mul(f3).mul(.38).add(float(1).sub(f3.mul(.19))));
    // Beleuchtung: Sonne + Schatten aus dem Höhenfeld
    const L = sunDir;
    const ndl = max(dot(N, L), 0.0);
    // Schatten-Marsch durch das Höhenfeld
    let vis = float(1);
    const p0 = wp.add(vec3(nx, ny, nzz).mul(1.5));
    let t = float(terrainQ.shadowGrow > 0 ? 8.0 : 8.0);
    for (let k = 0; k < terrainQ.shadowSteps; k++) {
      const q = p0.add(L.mul(t));
      const hh = heightAtNode(q.xz);
      vis = min(vis, clamp(q.y.sub(hh).div(t.mul(.05).add(3.0)), 0.0, 1.0));
      t = t.mul(terrainQ.shadowGrow);
    }
    vis = smoothstep(0.0, 1.0, vis);
    const sunC = sun.colU.mul(5.0);
    const wrap = clamp(dot(N, L).mul(.85).add(.15), 0.0, 1.0);      // weiches Streiflicht
    const direct = sunC.mul(mix(ndl, wrap, .35)).mul(vis).mul(cloudShadow(wp));
    const skyAmb = mix(vec3(.32, .20, .16), vec3(.34, .33, .62), N.y.mul(.5).add(.5)).mul(.95);
    const bounce = sunC.mul(.04).mul(float(1).sub(N.y).mul(.5).add(.5));
    let lit = col.mul(direct.add(skyAmb).add(bounce));
    // Glitzern auf Schnee und nassem Gestein
    const V = normalize(cameraPosition.sub(wp));
    const Hh = normalize(L.add(V));
    const spec = pow(max(dot(N, Hh), 0.0), 70.0).mul(snow.mul(.7).add(wet.mul(.5)).add(.02)).mul(vis);
    lit = lit.add(sunC.mul(spec).mul(.5));
    return vec4(lit, 1.0);
  });

  const makeMat = (L, spacing, center) => {
    const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide });
    mat.positionNode = Fn(() => {
      const lp = positionLocal, sk = attribute('skirt', 'float');
      const wx = lp.x.mul(spacing).add(center.x), wz = lp.z.mul(spacing).add(center.y);
      const xz = vec2(wx, wz);
      const out = max(abs(wx), abs(wz)).sub(half);
      const hMap = heightAtNode(xz);
      // außerhalb des Datenfelds: sanft in Hügel übergehen
      const far = nz(vec3(wx.mul(.0007), 0.0, wz.mul(.0007))).mul(900.0).add(nz(vec3(wx.mul(.003), 3.0, wz.mul(.003))).mul(180.0)).sub(150.0);
      const hh = mix(hMap, far.add(hMap.mul(.12)), smoothstep(0.0, 500.0, out));
      const y = hh.sub(sk.mul(spacing * 3.0 + 8.0)).sub(spacing * (L > 0 ? .06 : 0.0));
      return vec3(wx, y, wz);
    })();
    mat.colorNode = shade(positionWorld).rgb;
    return mat;
  };
  for (let L = 0; L < LEVELS; L++) {
    const spacing = SPACING0 * Math.pow(2, L);
    const center = uniform(new THREE.Vector2(0, 0));
    const mesh = new THREE.Mesh(buildLevelGeometry(L), makeMat(L, spacing, center));
    mesh.frustumCulled = false; mesh.renderOrder = -50 + L;
    group.add(mesh);
    levels.push({ mesh, center, spacing, L });
  }
  function rebuild() { for (const lv of levels) { const old = lv.mesh.material; lv.mesh.material = makeMat(lv.L, lv.spacing, lv.center); old.dispose(); } }
  function update(cam) {
    for (const lv of levels) {
      const s = lv.spacing;
      lv.center.value.set(Math.round(cam.x / s) * s, Math.round(cam.z / s) * s);
    }
  }
  return { group, levels, update, rebuild, heightAtNode };
}
