// Mehrspieler: bis zu 4 Spieler (server.js), Figuren mit Namensschild
import * as THREE from 'three/webgpu';
import { heightAt } from './world.js';

export class Net {
  constructor(scene, getState, setSpawnShift) {
    this.scene = scene; this.getState = getState; this.others = new Map(); this.id = -1; this.roster = []; this.ws = null; this.retry = 0; this.full = false; this.acc = 0; this.name = ''; this.onRoster = () => { }; this.onEv = () => { }; this.onGame = () => { }; this.G = null; this.gOff = 0; this.onShared = () => { }; this.onOpen = () => { }; this.car = { x: 1045, z: -478, yaw: 1.57, driver: -1, pass: [], v: 0 }; this.carGot = false; this.extra = {};
    try { this.name = localStorage.getItem('rangerName') || ''; } catch (_) { }
    this.connect();
  }
  connect() {
    if (location.protocol === 'file:' || !location.host) return;
    let ws; try { ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws'); } catch (_) { return; }
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; ws.send(JSON.stringify({ t: 'hello', name: this.name })); this.onRoster(); this.onOpen(); };
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch (_) { return; }
      if (m.t === 'welcome') { this.id = m.id; this.spawnSlot = m.id; this.onRoster(); }
      else if (m.t === 'roster') this.syncRoster(m.players);
      else if (m.t === 'full') { this.full = true; this.onRoster(); }
      else if (m.t === 'ev') this.onEv(m);
      else if (m.t === 'g') { this.G = m; this.gOff = m.now - Date.now(); this.onGame(m); }
      else if (m.t === 'gfull') this.onFull && this.onFull();
      else if (m.t === 'reload') location.reload();
      else if (m.t === 'shared') this.onShared(m);
      else if (m.t === 'snap') { const nowT = performance.now(); if (m.c) { this.car = m.c; this.carGot = true; this.carT = nowT; } for (const s of m.p) { const o = this.others.get(s.id); if (!o) continue; if (o.seen && o.tt) { const age = Math.max(.02, (nowT - o.tt) / 1000), dx = s.x - o.tx, dy = s.y - o.ty, dz = s.z - o.tz; if (Math.hypot(dx, dz) > 25) { o.x = s.x; o.y = s.y; o.z = s.z; o.vx = o.vy = o.vz = 0; } else { const cl = (v) => Math.max(-16, Math.min(16, v)); o.vx = cl(dx / age); o.vy = cl(dy / age); o.vz = cl(dz / age); } } o.tt = nowT; o.tx = s.x; o.ty = s.y; o.tz = s.z; o.tyaw = s.yaw; o.ic = s.ic; o.dr = s.dr; o.th = s.th; if (!o.seen) { o.seen = true; o.x = s.x; o.y = s.y; o.z = s.z; o.yaw = s.yaw; o.g.visible = true; } } }
    };
    ws.onclose = () => { for (const o of this.others.values()) this.scene.remove(o.g); this.others.clear(); this.roster = []; this.id = -1; this.onRoster(); if (!this.full) setTimeout(() => this.connect(), Math.min(10000, 1500 * (++this.retry))); };
    ws.onerror = () => { try { ws.close(); } catch (_) { } };
  }
  send(o) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); }
  setName(n) { this.name = n; try { localStorage.setItem('rangerName', n); } catch (_) { } if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ t: 'hello', name: n })); }
  syncRoster(list) {
    this.roster = list; const ids = new Set(list.map(p => p.id));
    for (const [id, o] of this.others) { const p = list.find(q => q.id === id); if (!p || p.name !== o.name) { this.scene.remove(o.g); this.others.delete(id); } }
    for (const p of list) if (p.id !== this.id && !this.others.has(p.id)) this.others.set(p.id, this.makeAvatar(p));
    this.onRoster();
  }
  nameSprite(txt, color) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const x = c.getContext('2d'); x.font = '600 30px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    const w = Math.min(240, x.measureText(txt).width + 40); x.fillStyle = 'rgba(8,10,18,.6)'; x.beginPath(); x.roundRect(128 - w / 2, 8, w, 48, 24); x.fill(); x.fillStyle = color; x.beginPath(); x.arc(128 - w / 2 + 18, 32, 6, 0, 7); x.fill(); x.fillStyle = '#fff'; x.fillText(txt.slice(0, 16), 134, 33);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteNodeMaterial({ map: t, transparent: true, depthWrite: false, fog: false })); s.scale.set(1.5, .375, 1); s.position.y = 2.1; return s;
  }
  makeAvatar(p) {
    const g = new THREE.Group(), pack = new THREE.MeshStandardNodeMaterial({ color: new THREE.Color(p.color), roughness: .7 });
    const skin = new THREE.MeshStandardNodeMaterial({ color: 0xd9a98a, roughness: .8 }), cloth = new THREE.MeshStandardNodeMaterial({ color: 0x3a4a5a, roughness: .9 }), dark = new THREE.MeshStandardNodeMaterial({ color: 0x2a2623, roughness: .9 });
    const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    add(new THREE.CapsuleGeometry(.2, .5, 4, 10), cloth, 0, 1.15, 0); add(new THREE.SphereGeometry(.14, 14, 10), skin, 0, 1.68, 0);
    add(new THREE.CylinderGeometry(.16, .17, .07, 12), pack, 0, 1.78, 0); add(new THREE.BoxGeometry(.32, .45, .17), pack, 0, 1.2, .22);
    const legs = [-.1, .1].map(x => { const pv = new THREE.Group(); pv.position.set(x, .85, 0); g.add(pv); const m = new THREE.Mesh(new THREE.CapsuleGeometry(.08, .55, 3, 8), dark); m.position.y = -.4; pv.add(m); return pv; });
    const arms = [-.27, .27].map(x => { const pv = new THREE.Group(); pv.position.set(x, 1.45, 0); g.add(pv); const m = new THREE.Mesh(new THREE.CapsuleGeometry(.06, .4, 3, 8), cloth); m.position.y = -.27; pv.add(m); return pv; });
    g.add(this.nameSprite(p.name, p.color)); g.visible = false; this.scene.add(g);
    return { g, legs, arms, name: p.name, x: 0, y: 0, z: 0, yaw: 0, tx: 0, ty: 0, tz: 0, tyaw: 0, ph: 0, spd: 0, seen: false };
  }
  update(dt, me) {
    const k = 1 - Math.exp(-dt * 16), nowT = performance.now();
    for (const o of this.others.values()) {
      if (!o.seen) continue; const px = o.x, pz = o.z, ex = Math.min(.12, (nowT - (o.tt || nowT)) / 1000);
      o.x += (o.tx + (o.vx || 0) * ex - o.x) * k; o.y += (o.ty + (o.vy || 0) * ex - o.y) * k; o.z += (o.tz + (o.vz || 0) * ex - o.z) * k;
      let d = o.tyaw - o.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); o.yaw += d * k;
      o.spd += ((Math.hypot(o.x - px, o.z - pz) / Math.max(dt, 1e-3)) - o.spd) * Math.min(1, dt * 8);
      o.ph += dt * Math.min(9, o.spd * 3.0); const sw = Math.sin(o.ph) * Math.min(.9, o.spd * .3);
      o.g.position.set(o.x, o.y - 1.7, o.z); o.g.rotation.y = o.yaw + Math.PI; o.g.visible = !o.ic;
      o.legs[0].rotation.x = sw; o.legs[1].rotation.x = -sw; o.arms[0].rotation.x = -sw * .8; o.arms[1].rotation.x = sw * .8;
    }
    this.acc += dt;
    if (this.acc >= .05 && this.ws && this.ws.readyState === 1 && this.id >= 0) { this.acc = 0; const r = v => Math.round(v * 100) / 100; this.ws.send(JSON.stringify({ t: 's', x: r(me.x), y: r(me.y), z: r(me.z), yaw: r(me.yaw), pitch: r(me.pitch), sw: 0, ic: me.ic ? 1 : 0, dr: me.dr || null, th: me.th ? 1 : 0 })); }
  }
}
