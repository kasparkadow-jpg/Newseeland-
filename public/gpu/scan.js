// Gescannte Poly-Haven-Modelle (CC0) im Wasserfall-Gebiet: Felsblöcke, Totholz, Grasbüschel
import * as THREE from 'three/webgpu';
import { loadGlb, instanced } from './models.js';
import { heightAt, slopeAt, maskAt, inLake, rng, wetSpot } from './world.js';

export async function createScanned(scene, info, density = 1) {
  const F = info.falls, creek = info.creek; if (!F || !creek) return;
  const R = rng(9090), r = () => R();
  let boulder, trunk, grass;
  try { [boulder, trunk, grass] = await Promise.all([loadGlb('/models/boulder_01_game.glb'), loadGlb('/models/dead_tree_trunk_02_game.glb'), loadGlb('/models/grass_medium_02_game.glb')]); } catch (e) { console.warn('Modelle nicht geladen', e); return; }
  const dc = (x, z) => { let d = 1e9; for (let k = 0; k < creek.length; k += 2) { const dx = x - creek[k][0]; if (dx > 60 || dx < -60) continue; d = Math.min(d, Math.hypot(dx, z - creek[k][1])); } return d; };
  const near = (x, z, rad) => Math.hypot(x - F.x + 20, z - F.z) < rad;

  // ---- Felsblöcke: im Bach, am Becken, am Wandfuß ----
  const rocks = [];
  for (const [x, y, z, rr, wl] of (info.rockSpots || [])) rocks.push([x, heightAt(x, z) - .12, z, rr * 1.05, r() * 6.28, (r() - .5) * .25, (r() - .5) * .25]);
  for (let a = 0; a < 4000 && rocks.length < 160 * density; a++) {
    const x = F.x - 110 + r() * 140, z = F.z - 70 + r() * 150, sl = slopeAt(x, z), y = heightAt(x, z);
    if (inLake(x, z, 2) || maskAt(x, z, 3) > .1) continue;
    const dp = Math.hypot(x - F.pool.x, z - F.pool.z), wall = sl > .55 && x < F.x - 4;
    if (dp < 12 && y < F.pool.lvl + .2) continue;                         // nicht ins Becken
    if (!(wall || (dp > 12 && dp < 26) || (maskAt(x, z, 2) > .6 && x < F.pool.x - 10 && r() < .5))) continue;
    if (wetSpot(x, z) && maskAt(x, z, 2) < .6) continue;
    rocks.push([x, y - .15, z, .6 + Math.pow(r(), 2.2) * 2.4, r() * 6.28, (r() - .5) * .35, (r() - .5) * .35]);
  }
  boulder[0].mat.color && boulder[0].mat.color.setRGB(.72, .74, .8);
  instanced(scene, boulder[0], rocks, { emissive: .05 });

  // ---- Totholz ----
  const logs = [];
  for (let a = 0; a < 6000 && logs.length < 22; a++) {
    const x = F.x - 330 + r() * 460, z = F.z - 200 + r() * 420, y = heightAt(x, z);
    if (slopeAt(x, z) > .3 || inLake(x, z, 4) || maskAt(x, z, 3) > .1 || maskAt(x, z, 2) > .5 || wetSpot(x, z)) continue;
    if (Math.hypot(x - F.x, z - F.z) < 30 || (dc(x, z) > 90 && r() < .6)) continue;
    logs.push([x, y + .22, z, .9 + r() * .7, r() * 6.28, (r() - .5) * .12, (r() - .5) * .12]);
  }
  instanced(scene, trunk[0], logs, { emissive: .05 });

  // ---- Grasbüschel (alpha-Karten), drei Varianten, nur auf Vegetationsboden ----
  const tufts = [[], [], []];
  for (let a = 0; a < 40000 && tufts[0].length + tufts[1].length + tufts[2].length < 3600 * density; a++) {
    const x = F.x - 420 + r() * 520, z = F.z - 260 + r() * 520; if (!near(x, z, 380)) continue;
    const y = heightAt(x, z); if (slopeAt(x, z) > .5 || inLake(x, z, 3) || maskAt(x, z, 3) > .08 || maskAt(x, z, 1) < .35 || wetSpot(x, z)) continue;
    if (r() > maskAt(x, z, 1) * .9) continue;
    const s = 4 + r() * 5; tufts[Math.floor(r() * 3)].push([x, y - .02, z, s, r() * 6.28, (r() - .5) * .2, (r() - .5) * .2]);
  }
  tufts.forEach((list, i) => { if (grass[i] && list.length) instanced(scene, grass[i], list, { alphaTest: .45, emissive: .06 }); });
  return { rocks: rocks.length, logs: logs.length, tufts: tufts.map(l => l.length) };
}
