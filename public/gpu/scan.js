// Gescannte Poly-Haven-Modelle (CC0) im Wasserfall-Gebiet: Felsblöcke, Totholz, Grasbüschel
import * as THREE from 'three/webgpu';
import { loadGlb, instanced } from './models.js';
import { heightAt, slopeAt, maskAt, inLake, rng, wetSpot } from './world.js';

export async function createScanned(scene, info, density = 1) {
  const F = info.falls, creek = info.creek; if (!F || !creek) return;
  const R = rng(9090), r = () => R();
  let boulder, trunk, grass, stones, mossy, face, fern, cabbage, pack;
  const safe = (u, o) => loadGlb(u, o).catch(e => { console.warn('Modell fehlt', u, e); return []; });
  try { [boulder, trunk, grass, stones, mossy, face, fern, cabbage, pack] = await Promise.all([safe('/models/boulder_01_game.glb'), safe('/models/dead_tree_trunk_02_game.glb'), safe('/models/grass_medium_02_game.glb'), safe('/models/namaqualand_stones_01_game.glb'), safe('/models/rock_moss_set_02_game.glb'), safe('/models/rock_face_01_game.glb'), safe('/models/tree_fern_1_game.glb', { height: 5 }), safe('/models/realistic_hd_cabbage_tree_950_game.glb', { height: 5 }), safe('/models/low_poly_forest_tree_pack_game.glb')]); } catch (e) { console.warn('Modelle nicht geladen', e); return; }
  try {
  const dc = (x, z) => { let d = 1e9; for (let k = 0; k < creek.length; k += 2) { const dx = x - creek[k][0]; if (dx > 60 || dx < -60) continue; d = Math.min(d, Math.hypot(dx, z - creek[k][1])); } return d; };
  const near = (x, z, rad) => Math.hypot(x - F.x + 20, z - F.z) < rad;

  // ---- Felsblöcke: im Bach, am Becken, am Wandfuß ----
  const rocks = [];
  for (const [x, y, z, rr, wl] of (info.rockSpots || [])) rocks.push([x, heightAt(x, z) - .12, z, rr * 1.05, r() * 6.28, (r() - .5) * .25, (r() - .5) * .25]);
  // Gruppen: ein größerer Felsen mit einigen kleineren daneben, nur auf flachem Boden, leicht eingesunken
  const flat = (x, z) => slopeAt(x, z) < .3 && !inLake(x, z, 2) && maskAt(x, z, 3) < .1 && !(Math.hypot(x - F.pool.x, z - F.pool.z) < 14 && heightAt(x, z) < F.pool.lvl + .3);
  const cluster = (x, z, big, n, spread, out) => {
    if (!flat(x, z)) return false; const yaw = r() * 6.28;
    out.push([x, heightAt(x, z) - big * .22, z, big, yaw, (r() - .5) * .2, (r() - .5) * .2]);
    for (let i = 0; i < n; i++) { const an = r() * 6.28, d = big * (.9 + r() * spread), px = x + Math.cos(an) * d, pz = z + Math.sin(an) * d; if (!flat(px, pz)) continue; const sc = big * (.25 + r() * .4); out.push([px, heightAt(px, pz) - sc * .25, pz, sc, r() * 6.28, (r() - .5) * .3, (r() - .5) * .3]); }
    return true;
  };
  for (let a = 0; a < 4000 && rocks.length < 90 * density; a++) {
    const x = F.pool.x - 70 + r() * 110, z = F.pool.z - 45 + r() * 90;
    const wet = maskAt(x, z, 2) > .6, bank = Math.hypot(x - F.pool.x, z - F.pool.z) > 15 && Math.hypot(x - F.pool.x, z - F.pool.z) < 35;
    if (!(wet || bank)) continue;
    cluster(x, z, .7 + Math.pow(r(), 2) * 1.5, 2 + Math.floor(r() * 3), 1.4, rocks);
  }
  boulder[0].mat.color.setRGB(.72, .74, .8);
  instanced(scene, boulder[0], rocks, { emissive: .05 });

  // ---- Kiesel (Namaqualand-Steine, 5 Formen) ----
  { const pk = info.pebbleSpots || [], groups = stones.map(() => []);
    pk.forEach(([x, y, z, rr], i) => groups[i % groups.length].push([x, y + rr * .1, z, Math.max(1.4, rr * 17), r() * 6.28, (r() - .5) * .5, (r() - .5) * .5]));
    stones.forEach((m, i) => { if (groups[i].length) instanced(scene, m, groups[i], { emissive: .06 }); }); }
  // ---- Bemooste Felsen (7 Formen) am Becken, Ufer und Wandfuß ----
  { const items = [];
    for (let a = 0; a < 6000 && items.length < 70 * density; a++) {
      const x = F.x - 150 + r() * 190, z = F.z - 100 + r() * 200, d = (() => { let m = 1e9; for (let k = 0; k < creek.length; k += 3) { const dx = x - creek[k][0]; if (dx > 70 || dx < -70) continue; m = Math.min(m, Math.hypot(dx, z - creek[k][1])); } return m; })();
      if (!(d > 6 && d < 40) || Math.hypot(x - F.x, z - F.z) < 25) continue;
      if (r() > .35) continue; cluster(x, z, 1.0 + r() * 1.3, 1 + Math.floor(r() * 3), 1.2, items);
    }
    const groups = mossy.map(() => []); items.forEach((it, i) => groups[i % groups.length].push(it));
    mossy.forEach((m, i) => { if (groups[i].length) instanced(scene, m, groups[i], { emissive: .05 }); }); }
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
  // ---- Neuseeländische Bäume: Baumfarn, Kohlbaum (Tī kōuka), hohe Waldbäume ----
  const sp = info.spots || { podo: [], tfern: [], cabbage: [] };
  if (info.useScans) {
    const grp = (meshes, list, hmin, hmax) => { const items = list.map(([x, y, z]) => [x, y - .05, z, hmin + r() * (hmax - hmin), r() * 6.28, (r() - .5) * .06, (r() - .5) * .06]); meshes.forEach(m => instanced(scene, m, items, { alphaTest: .45, emissive: .05 })); };
    grp(fern, sp.tfern, .55, 1.0); grp(cabbage, sp.cabbage, .6, 1.1);
    // Waldbäume aus dem Paket (hohe Einzelbäume, jeweils auf Höhe 1 normiert)
    const tall = pack.filter(m => { m.geo.computeBoundingBox(); return m.geo.boundingBox.max.y - m.geo.boundingBox.min.y > 15; });
    tall.forEach(m => { const b = m.geo.boundingBox, k = 1 / (b.max.y - b.min.y), cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2; m.geo.translate(-cx, -b.min.y, -cz); m.geo.scale(k, k, k); });
    const per = tall.map(() => []); sp.podo.forEach((p, i) => per[i % tall.length].push([p[0], p[1] - .1, p[2], 11 + r() * 9, r() * 6.28, 0, 0]));
    tall.forEach((m, i) => per[i].length && instanced(scene, m, per[i], { alphaTest: .45, emissive: .05 }));
  }
  return { rocks: rocks.length, logs: logs.length, tufts: tufts.map(l => l.length) };
  } catch (e) { console.warn('Scans teilweise nicht geladen', e); }
}
