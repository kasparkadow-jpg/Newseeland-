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
  const cliffTex = data.cliffTex;
  const { heightTex, maskTex } = data, gravelAlb = data.gravel.albedo, gravelNrm = data.gravel.normal;
  const group = new THREE.Group(); scene.add(group);
  const half = W.half, size = W.size;
  const heightAtNode = (xz) => { // Höhe (Meter) an der Stelle xz
    const t = texture(heightTex, clamp(xz.add(half).div(size), 0.0, 1.0)).level(0);
    return t.x.add(t.y).mul(16.0).sub(200.0);
  };
  const uvOf = (xz) => clamp(xz.add(half).div(size), 0.0, 1.0);
  const sunDir = sun.dirU;
  const levels = [];
  const lakesList = [].concat(data.info.pools.map(p => ({ x: p.x, z: p.z, y: p.y, r: p.r, deep: 3.2, shallow: vec3(.28, .62, .55), deepC: vec3(.0, .18, .22) }))).slice(0, 0);   // Wasser ist jetzt deckend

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
    const inS1 = float(0).toVar('inS1'), reliefV = float(.5).toVar('reliefV'), fmV = float(0).toVar('fmV');
    // Schichtung und Rinnen an Hängen (nur bis mittlere Entfernung)
    If(dist.lessThan(300.0), () => {
      const e = float(.35);
      const gv = (q) => nz(q.mul(vec3(.11, .42, .11)).add(vec3(2.2, 5.1, 7.4)));
      const g0 = gv(wp), gX = gv(wp.add(vec3(e, 0, 0))), gZ = gv(wp.add(vec3(0, 0, e)));
      strataV.assign(nz(vec3(wp.x.mul(.035), wp.y.mul(.9), wp.z.mul(.035))));
      const steep = smoothstep(.12, .5, float(1).sub(Nv.y));
      Nv.assign(normalize(Nv.add(vec3(g0.sub(gX).mul(1.5).mul(f1).mul(steep), 0.0, g0.sub(gZ).mul(1.5).mul(f1).mul(steep)))));
    });
    // Mittleres Relief (Meter-Maßstab): bei tiefer Sonne entscheidet das über den Eindruck von Oberfläche
    const hpF = (q) => nz(vec3(q.x.mul(.45).add(3.1), 0.0, q.y.mul(.45).add(7.7))).mul(.55).add(nz(vec3(q.x.mul(1.6).add(9.0), 0.0, q.y.mul(1.6).add(2.0))).mul(.3)).add(nz(vec3(q.x.mul(5.3).add(1.0), 0.0, q.y.mul(5.3).add(6.0))).mul(.15));
    If(dist.lessThan(320.0), () => {
      const fm = float(1).sub(smoothstep(60.0, 300.0, dist)).mul(float(1).sub(smoothstep(1250.0, 1500.0, wp.y)));
      const q = wp.xz, e2 = float(.32), h0 = hpF(q), hX = hpF(q.add(vec2(e2, 0.0))), hZ = hpF(q.add(vec2(0.0, e2)));
      Nv.assign(normalize(Nv.add(vec3(h0.sub(hX).mul(3.4).mul(fm), 0.0, h0.sub(hZ).mul(3.4).mul(fm)))));
      reliefV.assign(h0); fmV.assign(fm);
    });
    // Geröll-Textur (nahtlos, mit Mip-Maps): grobe und feine Lage, Normalen nur auf flacherem Gelände
    If(dist.lessThan(420.0), () => {
      const uA = wp.xz.div(2.1), uB = wp.xz.div(.66).add(vec2(.37, .11)), uC = wp.xz.div(.13).add(vec2(.71, .29));
      const aA = texture(gravelAlb, uA), aB = texture(gravelAlb, uB), aC = texture(gravelAlb, uC);
      const nA = texture(gravelNrm, uA).xy.mul(2.0).sub(1.0), nB = texture(gravelNrm, uB).xy.mul(2.0).sub(1.0), nC2 = texture(gravelNrm, uC).xy.mul(2.0).sub(1.0);
      const flatW = float(1).sub(smoothstep(.45, .85, float(1).sub(Nv.y)));
      const kA = float(1).sub(smoothstep(60.0, 300.0, dist)).mul(.42), kB = f2.mul(.85), kC = f3.mul(.9);
      Nv.assign(normalize(Nv.add(vec3(nA.x.mul(kA).add(nB.x.mul(kB)).add(nC2.x.mul(kC)).mul(.55).mul(flatW), 0.0, nA.y.mul(kA).add(nB.y.mul(kB)).add(nC2.y.mul(kC)).mul(.55).mul(flatW)))));
      const la = aA.r, lb = aB.r, lc = aC.r;
      stoneH.assign(aA.a.mul(.55).add(aB.a.mul(.3).mul(f2)).add(aC.a.mul(.15).mul(f3)));
      cellVar.assign(clamp(la.mul(.9).add(lb.sub(.5).mul(.55).mul(f2)).add(lc.sub(.5).mul(.35).mul(f3)), 0.0, 1.5));
      inS1.assign(smoothstep(.12, .5, la));
      crevice.assign(float(1).sub(smoothstep(.1, .5, la.mul(lb.mul(.5).add(.55)))).mul(.26).mul(f1));
      microV.assign(lc);
    });
    const N = Nv, strata = strataV, micro = microV;
    const reliefMul = float(1).sub(fmV.mul(.3)).add(reliefV.mul(fmV).mul(.62));
    const slope = float(1).sub(N.y);
    const h = wp.y;
    const grain = nz(wp.mul(1.15).add(vec3(5.5, 8, 2.2))).mul(.45).add(nC.mul(.4)).add(stoneH.mul(.35));
    // --- Materialien (linear) ---
    const red = mk.x, veg = mk.y, wet = mk.z, trail = mk.w;
    const ash = mix(vec3(.07, .063, .058), vec3(.2, .175, .15), grain.mul(.9).add(cellVar.mul(.3)));
    const scor = mix(mix(vec3(.22, .09, .045), vec3(.46, .22, .09), nB), vec3(.05, .043, .04), smoothstep(.45, .9, cellVar.mul(.7).add(nC.mul(.35))).mul(.85)).mul(grain.mul(.55).add(.55));
    const tus = mix(vec3(.26, .17, .07), vec3(.46, .33, .14), nB.mul(.7).add(nC.mul(.3))).mul(cellVar.mul(.3).add(.85));
    const sand = mix(vec3(.30, .26, .20), vec3(.52, .46, .36), nB).mul(cellVar.mul(.35).add(.82));
    const rockC = mix(vec3(.07, .062, .058), vec3(.24, .17, .13), strata.mul(.9).add(nC.mul(.2))).mul(nC.mul(.4).add(.65));
    const orange = smoothstep(.66, .82, nz(wp.mul(.09).add(vec3(1.3, 2.2, 3.1)))).mul(.55);
    const rockCol = mix(rockC, vec3(.42, .15, .05).mul(cellVar.mul(.5).add(.55)), orange.mul(red.mul(.7).add(.3)));
    // Taranaki-Falls: dunkle rotbraune Lava-Klippe mit senkrechten Rissen und orangem Flechtenbewuchs
    const fz = float(1).sub(smoothstep(95.0, 170.0, length(wp.xz.sub(vec2(-1905.0, 336.0)))));
    const col2 = nz(vec3(wp.x.add(wp.z).mul(.9), wp.y.mul(.03), 3.0)), col3 = nz(vec3(wp.x.add(wp.z).mul(1.9), wp.y.mul(.16), 7.0));
    const lavaC = mix(vec3(.05, .045, .042), vec3(.13, .1, .085), smoothstep(.3, .9, col2).mul(.35).add(col3.mul(.25)));
    const lichen = smoothstep(.62, .8, nz(wp.mul(vec3(.6, .35, .6)).add(vec3(9.0, 2.0, 4.0)))).mul(.6);
    const mossP = smoothstep(.3, .62, nz(wp.mul(vec3(.5, .16, .5)).add(vec3(4.0, 7.0, 1.0)))).mul(.88);
    // Basaltwand: Felstextur (dreiseitig projiziert), dunkel, mit senkrechten Streifen, Rostflecken und nur wenig Moos in Rissen
    const tx = texture(cliffTex, vec2(wp.z, wp.y).div(6.5)).rgb, tz = texture(cliffTex, vec2(wp.x, wp.y).div(6.5)).rgb, ty = texture(cliffTex, wp.xz.div(6.5)).rgb;
    const wx = pow(abs(N.x), 3.0), wz = pow(abs(N.z), 3.0), wyy = pow(abs(N.y), 3.0), wsum = wx.add(wz).add(wyy).add(.001);
    const rt = tx.mul(wx).add(tz.mul(wz)).add(ty.mul(wyy)).div(wsum);
    const streak = nz(vec3(wp.x.add(wp.z).mul(1.4), wp.y.mul(.025), 1.0)), grey = dot(rt, vec3(.333)), basalt = mix(rt, vec3(grey), .75).mul(vec3(.24, .235, .25)).mul(streak.mul(.6).add(.55));
    const rust = smoothstep(.62, .84, nz(vec3(wp.x.add(wp.z).mul(.35), wp.y.mul(.07), 5.0)));
    const lavaCol = mix(mix(basalt, vec3(.36, .17, .08), rust.mul(.18)), vec3(.05, .1, .035), mossP.mul(.1));
    // Gewichte
    const flat = smoothstep(.12, .03, slope);
    const FL = data.info.falls;
    const ledgeBox = smoothstep(FL.pool.lvl + 1.2, FL.pool.lvl + 2.4, wp.y).mul(smoothstep(FL.lipY + .5, FL.lipY - 1.0, wp.y)).mul(smoothstep(FL.x + 5.0, FL.x + 1.0, wp.x)).mul(smoothstep(FL.x - 55.0, FL.x - 45.0, wp.x).oneMinus().oneMinus()).mul(smoothstep(90.0, 70.0, abs(wp.z.sub(FL.z))));
    const rockW = max(smoothstep(.2, .42, slope.add(nB.sub(.5).mul(.1))), ledgeBox);
    let col = mix(ash, sand, flat.mul(float(1).sub(veg)).mul(.6));
    col = mix(col, scor, smoothstep(.15, .65, red).mul(float(1).sub(rockW.mul(.6))));
    col = mix(col, tus, veg.mul(float(1).sub(rockW)).mul(smoothstep(.2, .5, veg.add(nB.sub(.5).mul(.5)))));
    col = mix(col, mix(rockCol, lavaCol, fz), rockW);
    // Wasserfall-Gebiet: sattes Grün (Gras, Moos, Farnboden)
    const lush = float(1).sub(smoothstep(80.0, 430.0, length(wp.xz.sub(vec2(-1905.0, 336.0))))).mul(float(1).sub(rockW.mul(.85)));
    const grass = mix(vec3(.045, .095, .03), vec3(.14, .22, .06), nB.mul(.6).add(nC.mul(.4))).mul(cellVar.mul(.3).add(.85));
    col = mix(col, grass, lush.mul(.9));
    // Kiesbett unter dem Becken: Flussschotter aus grauen, braunen, rostigen Steinen
    const apron = smoothstep(.86, .98, wet).mul(smoothstep(-950.0, -1100.0, wp.x));
    const cb1 = nz(wp.mul(vec3(2.6, 2.6, 2.6))), cb2 = nz(wp.mul(vec3(7.5, 7.5, 7.5)).add(vec3(3.0, 1.0, 8.0))), cb3 = nz(wp.mul(vec3(18.0, 18.0, 18.0)));
    const stone = smoothstep(.42, .58, cb1.mul(.6).add(cb2.mul(.4)));
    const cobC = mix(mix(vec3(.3, .3, .3), vec3(.62, .62, .6), cb2), mix(vec3(.36, .31, .27), vec3(.6, .56, .5), cb3), smoothstep(.45, .7, cb1)).mul(stone.mul(.45).add(.62)).mul(cb3.mul(.3).add(.85));
    col = mix(col, cobC, apron.mul(.94)); col = mix(col, lavaCol, rockW.mul(fz));


    // Schnee (Ruapehu, hohe Lagen)
    const ngc = vec2(data.info.places.ngauruhoe.x, data.info.places.ngauruhoe.z), noSnow = float(1).sub(smoothstep(900.0, 1700.0, length(wp.xz.sub(ngc)))).mul(900.0);
    const snowLine = float(1300.0).add(nA.sub(.5).mul(260.0)).add(nB.sub(.5).mul(90.0)).add(noSnow);
    const snow = smoothstep(snowLine, snowLine.add(160.0), h).mul(smoothstep(.62, .35, slope.add(nC.sub(.5).mul(.12)))).add(smoothstep(snowLine.add(300), snowLine.add(500), h).mul(.6));
    col = mix(col, vec3(.86, .88, .95).mul(nC.mul(.15).add(.9)), clamp(snow, 0.0, 1.0));
    // nasser Boden, Weg
    // heller Sinter (Kieselsäure) um die Emerald Lakes: Creme, Ocker, rostige Schlieren
    const sinterC = mix(vec3(.30, .24, .13), vec3(.50, .42, .24), nB.mul(.6).add(nC.mul(.4))).mul(nC.mul(.3).add(.8));
    const sinterR = mix(sinterC, vec3(.62, .34, .12), smoothstep(.62, .85, nz(wp.mul(.28).add(vec3(3.0, 1.0, 5.0)))).mul(.5));
    const creekZ = smoothstep(-950.0, -1100.0, wp.x);                       // Westen: Nässe = dunkle Moos-/Moorerde, kein Sinter
    const moss = mix(vec3(.06, .07, .035), vec3(.14, .13, .06), nB.mul(.7).add(nC.mul(.3)));
    col = mix(col, mix(sinterR, moss, creekZ), smoothstep(.05, .7, wet).mul(mix(.92, .8, creekZ)).mul(float(1).sub(rockW.mul(.97))));
    // dunkles Vulkanufer am Blue Lake
    const blc = vec2(data.info.blueLake.x, data.info.blueLake.z), blr = data.info.blueLake.r;
    col = mix(col, vec3(.05, .045, .04).mul(nC.mul(.5).add(.7)), float(1).sub(smoothstep(blr * 1.0, blr * 1.7, length(wp.xz.sub(blc)))).mul(.75));
    col = mix(col, mix(vec3(.30, .25, .19), vec3(.44, .37, .28), cellVar).mul(.9), trail.mul(.8));
    col = col.mul(float(1).sub(crevice)).mul(micro.mul(f3).mul(.38).add(float(1).sub(f3.mul(.19)))).mul(reliefMul);
    // Seen: Grund unter Wasser türkis-sandig und mit der Tiefe dunkler
    for (const L of lakesList) {
      const dl = length(wp.xz.sub(vec2(L.x, L.z))), under = smoothstep(L.y.valueOf() + .06, L.y.valueOf() - .25, wp.y).mul(float(1).sub(smoothstep(L.r * .95, L.r * 1.5, dl)));
      const depthL = clamp(float(L.y).sub(wp.y).div(L.deep), 0.0, 1.0);
      col = mix(col, mix(L.shallow, L.deepC, depthL), under.mul(.9));
    }
    // Hohlraum-Verschattung (konkav = dunkler, Kamm = heller)
    const Hn = (o) => { const t = texture(heightTex, uvOf(wp.xz.add(o))).level(0); return t.x.add(t.y).mul(16.0).sub(200.0); };
    const curv = Hn(vec2(7.0, 0.0)).add(Hn(vec2(-7.0, 0.0))).add(Hn(vec2(0.0, 7.0))).add(Hn(vec2(0.0, -7.0))).mul(.25).sub(wp.y);
    const ao = float(1).sub(clamp(curv.mul(.11), 0.0, .5)).add(clamp(curv.negate().mul(.05), 0.0, .14));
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
    let lit = col.mul(direct.add(skyAmb).add(bounce)).mul(ao);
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
