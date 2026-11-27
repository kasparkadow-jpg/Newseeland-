// Ton: Wind (böig), Dampfzischen an den Seen, Schritte auf Geröll — alles synthetisch
export class Sound {
  constructor() { this.ac = null; }
  start() {
    if (this.ac) return; const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ac = this.ac = new AC(), sr = ac.sampleRate, len = sr * 3, buf = ac.createBuffer(1, len, sr), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b0 = .99765 * b0 + w * .099; b1 = .963 * b1 + w * .2965; b2 = .57 * b2 + w * 1.0526; d[i] = (b0 + b1 + b2 + w * .1848) * .16; }   // rosa Rauschen
    const noise = () => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.start(Math.random() * 2); return s; };
    this.master = ac.createGain(); this.master.gain.value = .0; this.master.connect(ac.destination); this.master.gain.linearRampToValueAtTime(.9, ac.currentTime + 3);
    // Wind
    const wn = noise(), wf = ac.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 380; wf.Q.value = .5; this.windG = ac.createGain(); this.windG.gain.value = .25; wn.connect(wf); wf.connect(this.windG); this.windG.connect(this.master); this.windF = wf;
    const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = .09; lg.gain.value = .12; lfo.connect(lg); lg.connect(this.windG.gain); lfo.start();
    const lfo2 = ac.createOscillator(), lg2 = ac.createGain(); lfo2.frequency.value = .13; lg2.gain.value = 140; lfo2.connect(lg2); lg2.connect(wf.frequency); lfo2.start();
    // tiefes Grollen des Berges
    const rn = noise(), rf = ac.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 90; const rg = ac.createGain(); rg.gain.value = .5; rn.connect(rf); rf.connect(rg); rg.connect(this.master);
    // Dampf
    const sn = noise(), sf = ac.createBiquadFilter(); sf.type = 'highpass'; sf.frequency.value = 2600; this.steamG = ac.createGain(); this.steamG.gain.value = 0; sn.connect(sf); sf.connect(this.steamG); this.steamG.connect(this.master);
    this.noiseBuf = buf;
  }
  update(nearLake) { if (!this.ac) return; this.steamG.gain.setTargetAtTime(.05 * nearLake, this.ac.currentTime, .4); }
  step(run) {
    if (!this.ac) return; const ac = this.ac, t = ac.currentTime, s = ac.createBufferSource(); s.buffer = this.noiseBuf;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1400 + Math.random() * 1600; f.Q.value = .9; const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime((run ? .5 : .32) * (.7 + Math.random() * .5), t + .006); g.gain.exponentialRampToValueAtTime(.001, t + .13);
    s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 2, .2);
  }
}
