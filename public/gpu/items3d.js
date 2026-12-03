// 3D-Modelle der Gegenstände (aus Grundformen gebaut, Fuß bei y = 0) und passende Vektor-Symbole für das Inventar
import * as THREE from 'three/webgpu';

const M = (c, o = {}) => new THREE.MeshStandardNodeMaterial({ color: c, roughness: .6, ...o });
const glow = (c, k = .22) => new THREE.Color(c).multiplyScalar(k).getHex();
const add = (g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); g.add(m); return m; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (rt, rb, h, s = 14) => new THREE.CylinderGeometry(rt, rb, h, s), sph = (r, a = 14, b = 10) => new THREE.SphereGeometry(r, a, b), tor = (r, t, a = 10, b = 20, arc = Math.PI * 2) => new THREE.TorusGeometry(r, t, a, b, arc);
const canvasTex = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

const BUILD = {
  key() {   // Autoschlüssel mit Ring und Anhänger
    const g = new THREE.Group(), brass = M(0xd8b04a, { metalness: .8, roughness: .3, emissive: glow(0xd8b04a, .25) }), tag = M(0xc83a2a, { emissive: glow(0xc83a2a, .3) });
    add(g, tor(.07, .014), brass, 0, .09, 0, Math.PI / 2, 0, 0);
    add(g, box(.026, .26, .02), brass, 0, .035, 0, Math.PI / 2, 0, 0).position.set(.2, .09, 0);
    for (const [x, h] of [[.28, .045], [.24, .06], [.2, .04]]) add(g, box(.022, h, .02), brass, x, .09 - h / 2, 0);
    add(g, box(.1, .02, .14), tag, -.13, .02, .04, 0, .4, 0); add(g, tor(.05, .008, 8, 16), brass, -.1, .1, .02, Math.PI / 2, 0, 0);
    return g;
  },
  battery() {   // Funk-Batterie (Blockbatterie mit Polen und Etikett)
    const g = new THREE.Group(), body = M(0x1d2330, { roughness: .5, emissive: glow(0x1d2330, .3) }), label = M(0xf0c030, { emissive: glow(0xf0c030, .3) });
    add(g, box(.34, .22, .2), body, 0, .11, 0); add(g, box(.3, .1, .205), label, 0, .12, 0); add(g, box(.34, .03, .22), M(0x2a3040), 0, .235, 0);
    add(g, cyl(.028, .028, .05, 10), M(0xd03030, { emissive: 0x401010 }), -.1, .255, -.04); add(g, cyl(.028, .028, .05, 10), M(0x303030), .1, .255, -.04);
    add(g, box(.12, .03, .02), M(0x101010), 0, .12, .105);
    return g;
  },
  medkit() {    // Erste-Hilfe-Tasche: weißer Koffer mit rotem Kreuz
    const g = new THREE.Group(), white = M(0xf2f2ee, { emissive: glow(0xf2f2ee, .3), roughness: .45 }), red = M(0xd02828, { emissive: glow(0xd02828, .35) });
    add(g, box(.5, .3, .18), white, 0, .15, 0); add(g, box(.52, .03, .2), M(0xd8d8d0), 0, .31, 0);
    add(g, box(.18, .05, .004), red, 0, .17, .092); add(g, box(.05, .18, .004), red, 0, .17, .092); add(g, box(.18, .05, .004), red, 0, .17, -.092); add(g, box(.05, .18, .004), red, 0, .17, -.092);
    add(g, tor(.09, .012, 8, 18, Math.PI), M(0x303030), 0, .32, 0, 0, 0, 0);
    for (const x of [-.17, .17]) add(g, box(.05, .06, .02), M(0xa0a0a0, { metalness: .7 }), x, .27, .1);
    return g;
  },
  backpack() {  // Rucksack mit Deckel, Seitentaschen, Trägern
    const g = new THREE.Group(), blue = M(0x2f6a8a, { emissive: glow(0x2f6a8a, .3), roughness: .8 }), dark = M(0x20323e, { emissive: 0x08121a, roughness: .85 }), strap = M(0x1a1a1a);
    add(g, box(.42, .56, .26), blue, 0, .3, 0); add(g, box(.43, .2, .28), dark, 0, .56, 0); add(g, sph(.2, 14, 8), blue, 0, .64, 0).scale.set(1.05, .5, .7);
    for (const x of [-.24, .24]) add(g, box(.08, .26, .2), dark, x, .2, .02);
    add(g, box(.3, .22, .08), dark, 0, .28, .15);
    for (const x of [-.12, .12]) add(g, box(.05, .5, .03), strap, x, .32, -.15);
    add(g, box(.34, .035, .03), strap, 0, .5, .14); add(g, box(.06, .05, .035), M(0xc0c0c0, { metalness: .8 }), 0, .5, .16);
    add(g, tor(.05, .012, 8, 14, Math.PI), strap, 0, .74, 0, 0, 0, 0);
    return g;
  },
  drone() {     // Transportkoffer mit Drohne
    const g = new THREE.Group(), shell = M(0x2a2f36, { roughness: .5, metalness: .3, emissive: glow(0x2a2f36, .3) }), alu = M(0xb0b6bc, { metalness: .8, roughness: .35, emissive: 0x181a1c });
    add(g, box(.6, .2, .46), shell, 0, .1, 0); add(g, box(.62, .02, .48), alu, 0, .2, 0); add(g, box(.62, .02, .48), alu, 0, .0, 0).position.y = .01;
    for (const x of [-.25, .25]) add(g, box(.05, .08, .03), alu, x, .13, .24);
    add(g, box(.16, .04, .01), M(0xf07a20, { emissive: 0x4a2008 }), 0, .15, .236); add(g, tor(.08, .012, 8, 16, Math.PI), M(0x202020), 0, .22, 0, 0, 0, 0);
    for (const [x, z] of [[-.28, -.2], [.28, -.2], [-.28, .2], [.28, .2]]) add(g, box(.05, .22, .05), alu, x, .11, z);
    return g;
  },
  map() {       // gefaltete Wanderkarte mit Höhenlinien
    const g = new THREE.Group();
    const tex = canvasTex(256, 192, (c, w, h) => { c.fillStyle = '#e8dcb0'; c.fillRect(0, 0, w, h); c.strokeStyle = '#a08850'; c.lineWidth = 1.2; for (let k = 0; k < 9; k++) { c.beginPath(); for (let x = 0; x <= w; x += 8) c.lineTo(x, 40 + k * 14 + Math.sin(x * .05 + k) * 12 + Math.sin(x * .13) * 4); c.stroke(); } c.strokeStyle = '#4a8ac8'; c.lineWidth = 3; c.beginPath(); c.moveTo(20, 20); c.bezierCurveTo(90, 100, 40, 140, 200, 170); c.stroke(); c.fillStyle = '#4a8ac8'; c.beginPath(); c.ellipse(170, 60, 22, 12, .3, 0, 7); c.fill(); c.strokeStyle = '#c84a30'; c.setLineDash([6, 4]); c.lineWidth = 2; c.beginPath(); c.moveTo(10, 150); c.lineTo(120, 100); c.lineTo(240, 40); c.stroke(); c.setLineDash([]); c.strokeStyle = '#6a5a30'; c.lineWidth = 3; c.strokeRect(2, 2, w - 4, h - 4); });
    const mat = M(0xffffff, { map: tex, roughness: .9, emissive: 0x302c20, side: THREE.DoubleSide });
    for (let i = 0; i < 3; i++) { const p = add(g, new THREE.PlaneGeometry(.12, .24), mat, (i - 1) * .115, .04, 0, -Math.PI / 2, 0, 0); p.rotation.set(-Math.PI / 2, 0, (i % 2 ? .3 : -.3) * .6); }
    return g;
  },
  radio() {     // kaputtes Funkgerät: Gehäuse, Lautsprecher, Drehknöpfe, geknickte Antenne
    const g = new THREE.Group(), olive = M(0x4a5a40, { roughness: .55, emissive: glow(0x4a5a40, .3) }), dark = M(0x16191c);
    add(g, box(.4, .26, .18), olive, 0, .13, 0); add(g, box(.34, .2, .01), M(0x30382c), 0, .13, .095);
    for (let i = 0; i < 6; i++) add(g, box(.12, .01, .012), dark, -.08, .06 + i * .02, .1);
    add(g, box(.1, .06, .012), M(0x6a8a50, { emissive: 0x1a2a12 }), .1, .2, .1); for (const x of [.07, .14]) add(g, cyl(.025, .025, .03, 12), M(0xc0c0c0, { metalness: .7 }), x, .09, .11, Math.PI / 2, 0, 0);
    add(g, cyl(.008, .008, .36, 6), M(0xb8b8b8, { metalness: .8 }), .16, .38, -.02, 0, 0, .35); add(g, cyl(.008, .008, .2, 6), M(0xb8b8b8, { metalness: .8 }), .3, .52, -.02, 0, 0, -.5);
    add(g, box(.06, .1, .01), dark, -.14, .18, .1, 0, 0, .5);
    return g;
  },
  fuel() {      // Benzinkanister (roter Kanister mit Griff und Ausguss)
    const g = new THREE.Group(), red = M(0xc83a2a, { emissive: glow(0xc83a2a, .3), roughness: .5 }), dk = M(0x8a2018);
    add(g, box(.38, .46, .15), red, 0, .23, 0); add(g, box(.34, .06, .16), dk, 0, .47, 0);
    add(g, box(.1, .08, .12), M(0x2a2a2a), -.1, .54, 0); add(g, tor(.06, .012, 8, 12, Math.PI), M(0x2a2a2a), -.1, .58, 0);
    add(g, cyl(.035, .04, .07, 10), M(0xe8c030, { emissive: 0x403008 }), .12, .52, 0);
    add(g, box(.34, .02, .004), dk, 0, .3, .076, 0, 0, .6); add(g, box(.34, .02, .004), dk, 0, .3, .076, 0, 0, -.6);
    add(g, box(.2, .1, .004), M(0xf0f0e0), 0, .14, .076);
    return g;
  },
  water() {     // Wasserflasche aus durchscheinendem Kunststoff
    const g = new THREE.Group(), pl = M(0x9ad8f0, { transparent: true, opacity: .62, roughness: .15, emissive: 0x16303a }), cap = M(0x2a7ac8, { emissive: 0x0a2040 });
    add(g, cyl(.075, .075, .3, 16), pl, 0, .17, 0); add(g, cyl(.04, .075, .08, 16), pl, 0, .36, 0); add(g, cyl(.04, .04, .03, 14), cap, 0, .42, 0);
    add(g, cyl(.058, .058, .17, 16), M(0x4a9ad8, { transparent: true, opacity: .8, emissive: 0x0a2840 }), 0, .1, 0);
    add(g, cyl(.078, .078, .06, 16), M(0xf0f0f0, { emissive: 0x303030 }), 0, .2, 0);
    return g;
  },
  mask() {      // Staubmasken: Packung mit Maske
    const g = new THREE.Group(), pack = M(0x2a6ac8, { emissive: glow(0x2a6ac8, .3) }), white = M(0xf4f4f0, { emissive: 0x303030 });
    add(g, box(.3, .1, .22), pack, 0, .05, 0); add(g, box(.24, .01, .16), white, 0, .105, 0);
    const m = add(g, new THREE.SphereGeometry(.1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), white, 0, .11, 0); m.scale.set(1.15, .7, .9);
    for (const x of [-.12, .12]) add(g, tor(.07, .005, 6, 12, Math.PI), M(0xe0e0e0), x, .13, 0, 0, Math.PI / 2, Math.PI);
    return g;
  },
  antenna() {   // zusammensetzbare Funk-Antenne: Fuß, Teleskopmast, Querstreben
    const g = new THREE.Group(), alu = M(0xc0c6cc, { metalness: .8, roughness: .3, emissive: 0x1c1e20 }), base = M(0x303338);
    add(g, cyl(.1, .12, .05, 14), base, 0, .025, 0); add(g, cyl(.03, .03, .1, 10), base, 0, .1, 0);
    let y = .15; for (const [r, h] of [[.022, .3], [.017, .3], [.012, .3]]) { add(g, cyl(r, r, h, 8), alu, 0, y + h / 2, 0); y += h; }
    for (let i = 0; i < 5; i++) add(g, cyl(.005, .005, .4 - i * .05, 5), alu, 0, .35 + i * .15, 0, 0, 0, Math.PI / 2);
    add(g, sph(.025, 8, 6), M(0xe03030, { emissive: 0x501010 }), 0, y + .02, 0);
    return g;
  },
  mic() {       // Handmikrofon mit Gitterkopf und Kabel
    const g = new THREE.Group(), body = M(0x25282c, { roughness: .45, emissive: 0x0a0b0c }), mesh = M(0x9aa0a6, { metalness: .8, roughness: .35, emissive: 0x181a1c });
    add(g, cyl(.03, .036, .22, 12), body, 0, .15, 0); add(g, sph(.058, 14, 10), mesh, 0, .31, 0); add(g, tor(.056, .006, 6, 16), body, 0, .27, 0, Math.PI / 2, 0, 0);
    add(g, cyl(.034, .034, .03, 10), M(0xd0d0d0, { metalness: .8 }), 0, .2, 0); add(g, box(.025, .018, .006), M(0xe03030), 0, .12, .037);
    add(g, tor(.1, .008, 6, 22, Math.PI * 1.6), M(0x101010), .02, .03, .03, Math.PI / 2, 0, 0);
    return g;
  },
  accu() {      // Funk-Akku: Block mit Orangestreifen, Anschlüssen und Kabelschlaufen
    const g = new THREE.Group(), body = M(0x3a3f46, { roughness: .45, emissive: glow(0x3a3f46, .3) }), orange = M(0xf07a20, { emissive: 0x4a2008 });
    add(g, box(.36, .22, .14), body, 0, .11, 0); add(g, box(.3, .04, .142), orange, 0, .06, 0); add(g, box(.3, .04, .142), orange, 0, .16, 0);
    for (const x of [-.09, .09]) add(g, cyl(.025, .025, .04, 10), M(0xb0b0b0, { metalness: .7 }), x, .24, 0);
    add(g, tor(.07, .01, 6, 16), M(0x181818), .26, .06, 0, 0, Math.PI / 2, 0); add(g, tor(.07, .01, 6, 16), M(0xc82828), .26, .06, .06, 0, Math.PI / 2, 0);
    add(g, box(.1, .05, .004), M(0xe8e8e0), 0, .11, .072);
    return g;
  },
  scuba() {     // Pressluftflasche mit Ventil, Schlauch und Tauchmaske
    const g = new THREE.Group(), yel = M(0xf0c020, { metalness: .3, roughness: .4, emissive: glow(0xf0c020, .25) }), blk = M(0x15181c, { emissive: 0x050505 });
    add(g, cyl(.09, .09, .42, 14), yel, 0, .3, 0); add(g, sph(.09, 14, 8), yel, 0, .51, 0); add(g, cyl(.025, .025, .08, 8), M(0xb0b0b0, { metalness: .8 }), 0, .6, 0);
    add(g, tor(.1, .01, 6, 14), blk, 0, .18, 0, Math.PI / 2, 0, 0);
    add(g, tor(.16, .012, 6, 20, Math.PI * 1.3), blk, .1, .5, .05, 0, 0, 0.4);
    add(g, box(.22, .12, .04), blk, 0, .12, .2); add(g, box(.18, .08, .02), M(0x7fd0ff, { transparent: true, opacity: .6, emissive: 0x103040 }), 0, .12, .222);
    return g;
  },
  torch() {     // Stabtaschenlampe mit Reflektorkopf
    const g = new THREE.Group(), blk = M(0x202428, { metalness: .5, roughness: .4, emissive: 0x08090a });
    add(g, cyl(.03, .03, .26, 12), blk, 0, .15, 0, 0, 0, Math.PI / 2 * 0); add(g, cyl(.055, .035, .09, 14), M(0xf0c020, { emissive: glow(0xf0c020, .3) }), 0, .31, 0);
    add(g, cyl(.045, .045, .01, 14), M(0xfff6c0, { emissive: 0xc0a040 }), 0, .36, 0); add(g, box(.02, .02, .03), M(0xd03020), .035, .15, 0);
    return g;
  },
};
export function build3d(id) { const f = BUILD[id]; return f ? f() : new THREE.Group(); }

// Vektor-Symbole (weiß/gelb, 48 x 48) für das Inventar
const ICONS = {
  key: '<circle cx="15" cy="24" r="8" fill="none" stroke="#e8c13a" stroke-width="4"/><path d="M23 24h20M35 24v8M41 24v6" stroke="#e8c13a" stroke-width="4" stroke-linecap="round" fill="none"/>',
  battery: '<rect x="6" y="14" width="36" height="24" rx="3" fill="#2a3040" stroke="#fff" stroke-width="3"/><rect x="12" y="8" width="6" height="6" fill="#d03030"/><rect x="30" y="8" width="6" height="6" fill="#aaa"/><path d="M26 18l-6 8h6l-4 8" stroke="#f0c030" stroke-width="3" fill="none" stroke-linejoin="round"/>',
  medkit: '<rect x="5" y="14" width="38" height="26" rx="4" fill="#f4f4f0"/><path d="M19 14v-4h10v4" stroke="#fff" stroke-width="3" fill="none"/><path d="M24 20v14M17 27h14" stroke="#d02828" stroke-width="5"/>',
  backpack: '<rect x="11" y="12" width="26" height="30" rx="8" fill="#2f6a8a" stroke="#fff" stroke-width="2.5"/><path d="M17 10a7 5 0 0114 0" stroke="#fff" stroke-width="3" fill="none"/><rect x="16" y="26" width="16" height="10" rx="3" fill="#20323e"/><path d="M11 30h-3v8h3M37 30h3v8h-3" stroke="#fff" stroke-width="2.5" fill="none"/>',
  drone: '<rect x="20" y="20" width="8" height="8" rx="2" fill="#fff"/><path d="M12 14l8 8M36 14l-8 8M12 34l8-8M36 34l-8-8" stroke="#fff" stroke-width="3"/><circle cx="10" cy="12" r="5" fill="none" stroke="#6ab8e8" stroke-width="2.5"/><circle cx="38" cy="12" r="5" fill="none" stroke="#6ab8e8" stroke-width="2.5"/><circle cx="10" cy="36" r="5" fill="none" stroke="#6ab8e8" stroke-width="2.5"/><circle cx="38" cy="36" r="5" fill="none" stroke="#6ab8e8" stroke-width="2.5"/>',
  map: '<path d="M6 12l12-4 12 4 12-4v28l-12 4-12-4-12 4z" fill="#e8dcb0" stroke="#6a5a30" stroke-width="2"/><path d="M18 8v28M30 12v28" stroke="#6a5a30" stroke-width="1.6"/><path d="M10 28c5-8 9 2 14-6s10 0 14-8" stroke="#4a8ac8" stroke-width="2.5" fill="none"/>',
  radio: '<rect x="6" y="18" width="36" height="24" rx="4" fill="#4a5a40" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="30" r="7" fill="none" stroke="#fff" stroke-width="2.5"/><path d="M14 27l6 6M20 27l-6 6" stroke="#fff" stroke-width="2"/><circle cx="35" cy="26" r="3" fill="#fff"/><circle cx="35" cy="34" r="3" fill="#fff"/><path d="M34 18l6-12" stroke="#fff" stroke-width="3" stroke-linecap="round"/>',
  fuel: '<path d="M10 14h22l6 6v22H10z" fill="#c83a2a" stroke="#fff" stroke-width="2.5"/><rect x="12" y="6" width="10" height="8" fill="none" stroke="#fff" stroke-width="3"/><path d="M16 22h14v10H16z" fill="#fff"/><path d="M20 27h6" stroke="#c83a2a" stroke-width="3"/>',
  water: '<path d="M19 6h10v6l4 6v24a3 3 0 01-3 3H18a3 3 0 01-3-3V18l4-6z" fill="#9ad8f0" fill-opacity=".7" stroke="#fff" stroke-width="2.5"/><path d="M16 26h16" stroke="#fff" stroke-width="3"/><rect x="19" y="3" width="10" height="4" fill="#2a7ac8"/>',
  mask: '<path d="M6 24c0-10 8-12 18-12s18 2 18 12-8 14-18 14S6 34 6 24z" fill="#f4f4f0" stroke="#fff" stroke-width="2.5"/><path d="M14 22h20M14 28h20" stroke="#aaa" stroke-width="2"/><path d="M6 24H2M42 24h4" stroke="#fff" stroke-width="3"/>',
  antenna: '<path d="M24 44V10M14 18h20M16 26h16M18 34h12" stroke="#c0c6cc" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="8" r="3.5" fill="#e03030"/><path d="M12 6c-4 4-4 8 0 12M36 6c4 4 4 8 0 12" stroke="#f0c030" stroke-width="2.5" fill="none"/>',
  mic: '<rect x="19" y="24" width="10" height="20" rx="4" fill="#25282c" stroke="#fff" stroke-width="2.5"/><circle cx="24" cy="15" r="10" fill="#9aa0a6" stroke="#fff" stroke-width="2.5"/><path d="M17 12h14M17 17h14M24 5v20" stroke="#25282c" stroke-width="1.5"/>',
  accu: '<rect x="6" y="14" width="36" height="24" rx="3" fill="#3a3f46" stroke="#fff" stroke-width="2.5"/><rect x="6" y="20" width="36" height="5" fill="#f07a20"/><rect x="12" y="8" width="6" height="6" fill="#bbb"/><rect x="30" y="8" width="6" height="6" fill="#bbb"/><path d="M42 30c6 0 6 8 0 8" stroke="#c82828" stroke-width="3" fill="none"/>',
  scuba: '<rect x="14" y="14" width="14" height="28" rx="6" fill="#f0c020" stroke="#fff" stroke-width="2.5"/><path d="M21 14V8M18 8h6" stroke="#fff" stroke-width="3" stroke-linecap="round"/><rect x="30" y="28" width="14" height="9" rx="3" fill="#25282c" stroke="#fff" stroke-width="2.5"/><rect x="33" y="30" width="8" height="5" rx="1.5" fill="#7fd0ff"/>',
  torch: '<rect x="20" y="20" width="9" height="24" rx="3" fill="#25282c" stroke="#fff" stroke-width="2.5"/><path d="M16 8h17l-4 12h-9z" fill="#f0c020" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/><path d="M24 2v3M12 6l2 2M36 6l-2 2" stroke="#ffe680" stroke-width="2.5" stroke-linecap="round"/>',
};
export const icon = (id, size = 36) => `<svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">${ICONS[id] || ''}</svg>`;
