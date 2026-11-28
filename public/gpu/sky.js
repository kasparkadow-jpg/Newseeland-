// Himmel: Sonnenuntergangs-Atmosphäre, Wolken in zwei Schichten, Luftperspektive (Dunst), Sonne
import * as THREE from 'three/webgpu';
import { Fn, float, vec2, vec3, uniform, mix, smoothstep, clamp, dot, normalize, pow, max, min, exp, length, abs, positionWorld, cameraPosition, mx_noise_float, select, sqrt, saturate, fog, acos } from 'three/tsl';

export const sun = {
  elev: uniform(9.0), az: uniform(-60.0),       // Grad; az: 0 = Süden, negativ = Richtung Westen
  dir: new THREE.Vector3(),
  dirU: uniform(new THREE.Vector3(0, 1, 0)),
  col: new THREE.Color(1.0, .52, .24),
  colU: uniform(new THREE.Color(1.0, .52, .24)),
};
export function updateSun(elevDeg, azDeg) {
  sun.elev.value = elevDeg; sun.az.value = azDeg;
  const e = elevDeg * Math.PI / 180, a = azDeg * Math.PI / 180;
  // az 0 = +z (Süden); negativ = Westen (-x)
  sun.dir.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).normalize();
  sun.dirU.value.copy(sun.dir);
  // Sonnenfarbe: je tiefer, desto röter
  const t = Math.min(1, Math.max(0, elevDeg / 40));
  sun.col.setRGB(1.0, .42 + .5 * t, .15 + .6 * t * t); sun.colU.value.copy(sun.col);
}
updateSun(9, -62);

const cloudQuality = { octaves: 5, light: true };
export function setSkyQuality(level) { cloudQuality.octaves = level >= 2 ? 5 : level === 1 ? 4 : 3; cloudQuality.light = level >= 1; }

const fbm3 = (p, oct) => {
  let s = float(0), a = .5, q = p;
  for (let i = 0; i < oct; i++) { s = s.add(mx_noise_float(q).mul(a)); q = q.mul(2.03).add(vec3(1.7, 9.2, 3.1)); a *= .5; }
  return s.mul(1.0 / (1 - Math.pow(.5, oct)) ).mul(.5).add(.5);   // ca. 0..1
};

export const timeU = uniform(0);
export const cloudCover = uniform(.1);

// Farbe des Himmels in Blickrichtung d (linear, HDR)
export function buildSkyFn(oct = 5, withClouds = true) {
  return Fn(([d]) => {
    const sd = sun.dirU, e = d.y, sdot = max(dot(d, sd), 0.0);
    const hxz = normalize(vec3(d.x, 0.0, d.z).add(vec3(1e-4, 0, 1e-4)));
    const sxz = normalize(vec3(sd.x, 0.0, sd.z));
    const side = pow(max(dot(hxz, sxz), 0.0), 2.2);                  // 1 = zur Sonne
    // Horizontfarbe: orange-gold zur Sonne, violett-blau gegenüber
    const horizon = mix(vec3(.42, .40, .66), vec3(1.0, .50, .22), side);
    const horizon2 = mix(horizon, vec3(.95, .62, .62), smoothstep(.0, .18, e).mul(.35).mul(side));
    const t = clamp(e, 0.0, 1.0);
    const mid = mix(vec3(.34, .34, .66), vec3(.07, .13, .38), smoothstep(.1, .85, pow(t, .6)));
    let col = mix(horizon2, mid, smoothstep(.0, .42, pow(t, .55)));
    // Mie-Streuung um die Sonne + Scheibe
    col = col.add(vec3(1.0, .62, .26).mul(pow(sdot, 9.0).mul(1.0).add(pow(sdot, 3.0).mul(.3)).add(pow(sdot, 60.0).mul(2.5))));
    col = col.add(vec3(1.0, .9, .7).mul(smoothstep(.9991, .99978, sdot)).mul(22.0));
    col = col.add(vec3(1.0, .78, .48).mul(pow(sdot, 900.0).mul(3.0).add(pow(sdot, 220.0).mul(.9))));            // Korona
    const ang = acos(clamp(sdot, 0.0, 1.0)), halo = exp(pow(ang.sub(.385).div(.022), 2.0).negate()).mul(.07);   // 22°-Halo, innen rötlich, außen bläulich
    col = col.add(mix(vec3(1.0, .5, .3), vec3(.45, .65, 1.0), smoothstep(.36, .41, ang)).mul(halo));
    // unterhalb des Horizonts: dunstiger Boden
    const below = smoothstep(.0, -.25, e);
    col = mix(col, vec3(.30, .22, .30), below);
    if (withClouds) {
      const up = max(e, .0), p = d.xz.div(up.add(.2));
      const wind = vec3(timeU.mul(.0035), 0.0, timeU.mul(.002));
      const base = vec3(p.x.mul(.55), p.y.mul(.55), 0.0).add(wind);
      const n0 = fbm3(base, oct);
      const hole = mix(float(.28), float(1.0), smoothstep(.012, .17, float(1).sub(sdot)));   // Wolkenlücke an der Sonne
      const dens0 = n0.add(fbm3(base.mul(.37).add(vec3(7, 3, 1)), 2).mul(.25));
      const cov = smoothstep(float(.46).sub(cloudCover), float(.7).sub(cloudCover), dens0).mul(smoothstep(.0, .09, e)).mul(hole);
      const heavy = smoothstep(.62, .95, dens0);
      // Beleuchtung: Dichteunterschied in Richtung Sonne
      const so = vec3(sxz.x, sxz.z, 0.0).mul(.07);
      const n1 = fbm3(base.add(so), cloudQuality.light ? Math.max(3, oct - 1) : 3);
      const lit = clamp(n0.sub(n1).mul(8.0).add(.5), 0.0, 1.0);
      const dark = mix(vec3(.16, .12, .17), vec3(.34, .22, .26), side);
      const bright = mix(vec3(.85, .62, .52), vec3(1.0, .66, .3), side);
      let cc = mix(dark, bright, lit.mul(float(1).sub(heavy.mul(.55))));
      cc = mix(cc, vec3(1.0, .86, .55), pow(lit, 2.5).mul(side.mul(.8).add(.15)).mul(float(1).sub(heavy.mul(.4))));
      col = mix(col, cc.mul(mix(vec3(.5), vec3(1.0), smoothstep(.0, .25, e))), cov.mul(.94));
      // hoher Schleierwolken-Streifen (Cirrus)
      const cp = vec3(p.x.mul(.28), p.y.mul(1.5), 3.0).add(wind.mul(.5));
      const ci = smoothstep(.55, .85, fbm3(cp, 4)).mul(.38).mul(smoothstep(.04, .3, e));
      col = mix(col, mix(vec3(.85, .62, .6), vec3(1.0, .75, .5), side), ci);
    }
    return col;
  });
}

// Himmelskuppel + Dunst
export function makeSky(scene, oct = 5) {
  const skyFn = buildSkyFn(oct, true);
  const dirOf = () => normalize(positionWorld.sub(cameraPosition));
  const mat = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, fog: false });
  mat.colorNode = skyFn(dirOf());
  const dome = new THREE.Mesh(new THREE.SphereGeometry(30000, 48, 32), mat);
  dome.frustumCulled = false; dome.renderOrder = -100;
  scene.add(dome);

  // Dunst: Farbe aus dem Himmel am Horizont in Blickrichtung, Dichte nimmt mit der Höhe ab
  const horizFn = buildSkyFn(3, false);
  const toFrag = positionWorld.sub(cameraPosition);
  const dist = length(toFrag);
  const vdir = normalize(toFrag);
  const fogColor = horizFn(normalize(vec3(vdir.x, max(vdir.y, 0.0).mul(.15), vdir.z))).mul(vec3(.92, .88, .95));
  const hNode = positionWorld.y.add(cameraPosition.y).mul(.5);
  const density = uniform(.00022);
  const heightFall = exp(clamp(hNode.sub(1200.0).mul(-.0009), -3.0, 1.0));  // dichter in tiefen Lagen
  const factor = float(1).sub(exp(dist.mul(density).mul(heightFall).negate()));
  scene.fogNode = fog(fogColor, clamp(factor, 0.0, .96));
  const rebuild = (o) => { mat.colorNode = buildSkyFn(o, true)(dirOf()); mat.needsUpdate = true; };
  return { dome, fogDensity: density, skyFn, rebuild };
}
