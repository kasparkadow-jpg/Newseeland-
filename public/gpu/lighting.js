// Gemeinsame Beleuchtung für Pflanzen, Felsen, Props: Sonne (mit Höhenfeld-Schatten je Objekt), Himmelslicht, Gegenlicht-Durchschein
import { Fn, float, vec2, vec3, max, mix, dot, normalize, pow, saturate, clamp, smoothstep, cameraPosition, positionWorld, mx_noise_float } from 'three/tsl';
import { sun, timeU } from './sky.js';

export const SUN_I = 5.0;
// Wolkenschatten: große, langsam ziehende Flecken (0 = Schatten ... 1 = sonnig)
export const cloudShadow = (wp) => {
  const q = vec3(wp.x.mul(.0011).add(timeU.mul(.012)), timeU.mul(.004), wp.z.mul(.0011).add(timeU.mul(.007)));
  const n = mx_noise_float(q).mul(.5).add(.5).add(mx_noise_float(q.mul(2.7).add(vec3(5, 1, 3))).mul(.12));
  return float(1).sub(smoothstep(.52, .72, n).mul(.55));
};
export function lit(albedo, N, vis, translucency = null) {
  const L = sun.dirU;
  const ndl = max(dot(N, L), 0.0);
  const wrap = clamp(dot(N, L).mul(.85).add(.15), 0.0, 1.0);
  const sunC = sun.colU.mul(SUN_I);
  const direct = sunC.mul(mix(ndl, wrap, .4)).mul(vis).mul(cloudShadow(positionWorld));
  const amb = mix(vec3(.32, .20, .16), vec3(.34, .33, .62), N.y.mul(.5).add(.5)).mul(.95);
  let c = albedo.mul(direct.add(amb));
  if (translucency) {            // Licht scheint durch Gräser/Blätter (Gegenlicht)
    const V = normalize(cameraPosition.sub(positionWorld));
    const back = pow(saturate(dot(V.negate(), L)), 3.0).mul(translucency).mul(vis);
    c = c.add(albedo.mul(sunC).mul(back).mul(.8));
  }
  return c;
}

// CPU: Sonnenschatten durch das Gelände für einen Punkt (0 = Schatten, 1 = sonnig)
import { heightAt } from './world.js';
export function sunVisibility(x, y, z) {
  const d = sun.dir; let t = 6, vis = 1;
  for (let k = 0; k < 16; k++) {
    const px = x + d.x * t, py = y + d.y * t, pz = z + d.z * t, hh = heightAt(px, pz);
    vis = Math.min(vis, Math.max(0, Math.min(1, (py - hh) / (t * .05 + 3))));
    t *= 1.38;
  }
  return vis * vis * (3 - 2 * vis);
}
