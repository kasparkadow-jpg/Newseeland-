// Spielersteuerung: gehen/rennen auf dem Höhenfeld, Maus-/Touch-Blick, Seen sind gesperrt
import { heightAt, slopeAt, inPool, inWorld, inPlay, waterAt, inSolid, W } from './world.js';

export class Player {
  constructor(dom, hudHint) {
    this.x = 300; this.z = -330; this.yaw = 0; this.pitch = 0; this.y = 0; this.eye = 1.7; this.bob = 0; this.speed = 0;
    this.keys = {}; this.joy = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 }; this.look = { id: null, x: 0, y: 0 };
    this.dom = dom; this.locked = false; this.moving = false; this.runFlag = false; this.stepAcc = 0; this.onStep = null; this.mode = 'walk'; this.speedMul = 1; this.ropeBoost = 0; this.freeze = false; this.ic = 0; this.dr = null; this.th = 0; this.view = null; this.yawOff = 0; this.alt = 0; this.vj = { id: null, y0: 0 };
    this.touch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    addEventListener('keydown', e => { this.keys[e.code] = true; if (['Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); });
    addEventListener('keyup', e => { this.keys[e.code] = false; });
    addEventListener('blur', () => { this.keys = {}; });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === dom; });
    document.addEventListener('mousemove', e => { if (this.locked) this.turn(e.movementX * .0022, e.movementY * .0022); });
    dom.addEventListener('pointerdown', e => {
      if (e.pointerType === 'touch') {
        if (this.mode === 'drone' && e.clientX > innerWidth * .62 && e.clientY > innerHeight * .4 && this.vj.id === null) { this.vj = { id: e.pointerId, y0: e.clientY }; this.alt = 0; const j2 = document.getElementById('joy2'); if (j2) { j2.style.left = e.clientX + 'px'; j2.style.top = e.clientY + 'px'; j2.dataset.on = 1; } try { dom.setPointerCapture(e.pointerId); } catch (_) { } return; }
        if (e.clientX < innerWidth * .45 && this.joy.id === null) { this.joy = { id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0 }; this.showJoy(true, e.clientX, e.clientY); }
        else if (this.look.id === null) this.look = { id: e.pointerId, x: e.clientX, y: e.clientY };
        try { dom.setPointerCapture(e.pointerId); } catch (_) { }
      } else if (!this.locked) { try { dom.requestPointerLock(); } catch (_) { } this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; }
    });
    dom.addEventListener('pointermove', e => {
      if (e.pointerType !== 'touch') { if (!this.locked && this.drag && this.drag.id === e.pointerId && e.buttons) { this.turn((e.clientX - this.drag.x) * .004, (e.clientY - this.drag.y) * .004); this.drag.x = e.clientX; this.drag.y = e.clientY; } return; }
      if (e.pointerId === this.vj.id) { this.alt = Math.max(-1, Math.min(1, (this.vj.y0 - e.clientY) / 55)); const k = document.getElementById('knob2'); if (k) k.style.transform = `translateY(${-this.alt * 38}px)`; return; }
      if (e.pointerId === this.joy.id) { let dx = (e.clientX - this.joy.x0) / 55, dy = (e.clientY - this.joy.y0) / 55; const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } this.joy.dx = dx; this.joy.dy = dy; this.moveKnob(dx, dy); }
      else if (e.pointerId === this.look.id) { this.turn((e.clientX - this.look.x) * .0058, (e.clientY - this.look.y) * .0058); this.look.x = e.clientX; this.look.y = e.clientY; }
    });
    const up = e => { if (e.pointerId === this.vj.id) { this.vj.id = null; this.alt = 0; const j2 = document.getElementById('joy2'); if (j2) delete j2.dataset.on; const k = document.getElementById('knob2'); if (k) k.style.transform = ''; } if (e.pointerId === this.joy.id) { this.joy = { id: null, x0: 0, y0: 0, dx: 0, dy: 0 }; this.showJoy(false); } if (e.pointerId === this.look.id) this.look.id = null; if (this.drag && this.drag.id === e.pointerId) this.drag = null; };
    dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up);
  }
  showJoy(on, x = 0, y = 0) { const j = document.getElementById('joy'); if (!j) return; j.style.display = on ? 'block' : 'none'; if (on) { j.style.left = x + 'px'; j.style.top = y + 'px'; this.moveKnob(0, 0); } }
  moveKnob(dx, dy) { const k = document.getElementById('knob'); if (k) k.style.transform = `translate(${dx * 38}px,${dy * 38}px)`; }
  turn(dx, dy) { if (this.freeze) return; if (this.mode === 'car') { this.pitch = Math.max(-.9, Math.min(.5, this.pitch - dy)); this.yawOff = Math.max(-2.4, Math.min(2.4, this.yawOff - dx)); return; } this.yaw -= dx; this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - dy)); }
  spawn(x, z, yaw = 0) { this.x = x; this.z = z; this.yaw = yaw; this.pitch = 0; this.y = heightAt(x, z) + this.eye; }
  update(dt) {
    if (this.mode !== 'walk') { this.moving = false; this.speed = 0; return; }
    const k = this.keys;
    let ix = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + this.joy.dx, iz = (k.KeyS || k.ArrowDown ? 1 : 0) - (k.KeyW || k.ArrowUp ? 1 : 0) + this.joy.dy;
    const l = Math.hypot(ix, iz); if (l > 1) { ix /= l; iz /= l; }
    const run = k.ShiftLeft || k.ShiftRight || Math.hypot(this.joy.dx, this.joy.dy) > .93;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const mx = cy * ix + sy * iz, mz = -sy * ix + cy * iz;     // Welt-Richtung
    const here = slopeAt(this.x, this.z);
    const wl = waterAt(this.x, this.z), gnd0 = heightAt(this.x, this.z), depth = wl != null ? wl - gnd0 : 0, swim = depth > 1.3;
    let sp = (run ? 9.0 : 4.0) * this.speedMul * (this.ropeBoost ? 1.2 : 1) * (1 - Math.min(.55, here * (this.ropeBoost ? 0 : .55))) * (swim ? .5 : depth > .25 ? .75 : 1);
    this.moving = l > .05;
    if (this.moving) {
      const step = sp * dt;
      const tx = this.x + mx * step, tz = this.z + mz * step;
      const ok = (x, z) => inWorld(x, z, 40) && inPlay(x, z) && !inPool(x, z, 1.2) && !inSolid(x, z) && slopeAt(x, z) < 1.55;
      if (ok(tx, tz)) { this.x = tx; this.z = tz; }
      else if (ok(tx, this.z)) this.x = tx; else if (ok(this.x, tz)) this.z = tz;
      this.bob += step * (run ? 2.3 : 2.0); this.stepAcc += step;
      const stride = run ? 2.6 : 1.55; if (this.stepAcc > stride) { this.stepAcc = 0; this.onStep && this.onStep(run); }
    }
    this.speed = this.moving ? sp : 0; this.runFlag = run;
    const gy = heightAt(this.x, this.z) + this.eye;
    if (swim) {
      // Schwimmen/Tauchen: Blickrichtung bestimmt, ob man abtaucht oder auftaucht
      const fwd = -iz; this.y += Math.sin(this.pitch) * Math.max(0, fwd) * sp * dt * 1.2;
      if (this.y < wl - .5 && !(fwd > .1 && this.pitch < -.1)) this.y += .35 * dt;                 // leichter Auftrieb
      this.y = Math.max(gnd0 + .5, Math.min(wl + .1, this.y)); this.camY = this.y;
    } else {
      this.y += (gy - this.y) * Math.min(1, dt * 14);
      this.camY = this.y + (this.moving ? Math.sin(this.bob * 3.1) * .035 * (run ? 1.4 : 1) : 0);
    }
    this.waterLevel = wl; this.swimming = swim; this.underwater = wl != null && this.camY < wl - .03;
  }
}
