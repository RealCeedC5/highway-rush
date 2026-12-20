// Tiny WebAudio synth: every sound is generated, nothing is downloaded.
// The context is created on the first user gesture (browsers require it).
export class Sound {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.enabled = true;
    this.engine = null;
  }

  unlock() {
    if (!this.enabled) return;
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.55;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate;
        this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.makeEngine();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
    }
  }

  setEnabled(on) {
    this.enabled = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.02);
    if (on) this.unlock();
  }

  suspend() {
    if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ctx && this.enabled && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  tone(freq, dur, { type = 'square', vol = 0.15, slide = null, delay = 0, attack = 0.004 } = {}) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise(dur, { vol = 0.2, freq = 1200, to = null, type = 'lowpass', delay = 0, q = 0.8 } = {}) {
    const c = this.ctx;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(freq, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  play(name) {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return;
    switch (name) {
      case 'lane': this.noise(0.09, { vol: 0.09, freq: 900, to: 2600, type: 'bandpass', q: 1.2 }); break;
      case 'bump': this.tone(90, 0.12, { type: 'triangle', vol: 0.25, slide: 50 }); break;
      case 'overtake': this.tone(520, 0.05, { vol: 0.05 }); break;
      case 'near':
        this.tone(880, 0.07, { vol: 0.12 });
        this.tone(1318, 0.12, { vol: 0.12, delay: 0.06 });
        break;
      case 'perfect':
        [660, 880, 1320, 1760].forEach((f, i) => this.tone(f, 0.12, { vol: 0.11, delay: i * 0.055 }));
        break;
      case 'combo':
        this.tone(523, 0.1, { vol: 0.09, type: 'triangle' });
        this.tone(784, 0.16, { vol: 0.09, type: 'triangle', delay: 0.07 });
        break;
      case 'coin':
        this.tone(988, 0.06, { vol: 0.09 });
        this.tone(1319, 0.14, { vol: 0.09, delay: 0.05 });
        break;
      case 'nitro':
        this.noise(0.7, { vol: 0.22, freq: 300, to: 3000, type: 'bandpass', q: 0.9 });
        this.tone(110, 0.6, { type: 'sawtooth', vol: 0.08, slide: 330 });
        break;
      case 'nitroEmpty': this.tone(200, 0.08, { vol: 0.08, slide: 140 }); break;
      case 'crash':
        this.noise(0.8, { vol: 0.5, freq: 2400, to: 120 });
        this.tone(110, 0.5, { type: 'sine', vol: 0.5, slide: 30 });
        break;
      case 'softcrash':
        this.noise(0.4, { vol: 0.35, freq: 1800, to: 200 });
        this.tone(90, 0.3, { type: 'sine', vol: 0.3, slide: 40 });
        break;
      case 'count': this.tone(440, 0.14, { vol: 0.12 }); break;
      case 'go': this.tone(880, 0.35, { vol: 0.14 }); break;
      case 'tick': this.tone(1200, 0.04, { vol: 0.06 }); break;
      case 'click': this.tone(700, 0.035, { vol: 0.06 }); break;
      case 'buy':
        [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.12, { vol: 0.1, delay: i * 0.07, type: 'triangle' }));
        break;
      case 'over':
        [392, 330, 262].forEach((f, i) => this.tone(f, 0.2, { vol: 0.1, delay: i * 0.14, type: 'triangle' }));
        break;
      case 'best':
        [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.14, { vol: 0.1, delay: i * 0.08 }));
        break;
      default: break;
    }
  }

  makeEngine() {
    const c = this.ctx;
    const o1 = c.createOscillator();
    const o2 = c.createOscillator();
    o1.type = 'sawtooth';
    o2.type = 'square';
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 400;
    const g = c.createGain();
    g.gain.value = 0;
    o1.connect(f);
    o2.connect(f);
    f.connect(g).connect(this.master);
    o1.start();
    o2.start();
    this.engine = { o1, o2, f, g };
  }

  /** Called every frame. norm: 0..1 speed, active: whether the engine is audible. */
  setEngine(active, norm, nitro) {
    if (!this.engine || !this.ctx) return;
    const t = this.ctx.currentTime;
    const e = this.engine;
    const base = 45 + norm * 80 + (nitro ? 25 : 0);
    e.o1.frequency.setTargetAtTime(base, t, 0.08);
    e.o2.frequency.setTargetAtTime(base * 1.505, t, 0.08);
    e.f.frequency.setTargetAtTime(260 + norm * 700 + (nitro ? 500 : 0), t, 0.1);
    e.g.gain.setTargetAtTime(active && this.enabled ? 0.035 + norm * 0.02 : 0, t, 0.12);
  }
}
