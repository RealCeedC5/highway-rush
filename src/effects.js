// Visual effect state (particles, floating text, speed lines, shake, flash).
// Pure data: the renderer draws it. Particle/floater coordinates are
// "player-local": x is road-relative, y is screen px below the player centre.
import { rand, pick } from './utils.js';

const MAX_PARTICLES = 520;

export class Effects {
  constructor() {
    this.lite = false; // reduced particle counts (settings)
    this.reset();
  }

  reset() {
    this.parts = [];
    this.floats = [];
    this.lines = [];
    this.trauma = 0;
    this.flash = 0;
    this.t = 0;
    this.lastFloatAt = -10;
    this.stack = 0;
    this.lineAcc = 0;
  }

  burst(x, y, n, o) {
    if (this.lite) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const a = rand(o.a0 ?? 0, o.a1 ?? Math.PI * 2);
      const sp = rand(o.s0 ?? 10, o.s1 ?? 40);
      const life = rand(o.l0 ?? 0.3, o.l1 ?? 0.8);
      this.parts.push({
        x: x + rand(-(o.spread ?? 0), o.spread ?? 0),
        y: y + rand(-(o.spread ?? 0), o.spread ?? 0),
        vx: Math.cos(a) * sp + (o.vx ?? 0),
        vy: Math.sin(a) * sp + (o.vy ?? 0),
        life,
        max: life,
        size: o.size ?? 1,
        grow: o.grow ?? 0,
        color: pick(o.colors),
        drag: o.drag ?? 2,
        g: o.g ?? 0,
        fade: o.fade ?? false,
      });
    }
    if (this.parts.length > MAX_PARTICLES) this.parts.splice(0, this.parts.length - MAX_PARTICLES);
  }

  explode(x, y) {
    this.burst(x, y, 36, { s0: 30, s1: 110, l0: 0.25, l1: 0.7, colors: ['#fff6c2', '#ffd23f', '#ff8a2a', '#ff4b2b'], size: 2, drag: 3 });
    this.burst(x, y, 18, { s0: 8, s1: 30, l0: 0.8, l1: 1.6, colors: ['#5d5a63', '#7b7782', '#45424b'], size: 3, grow: 2, drag: 1.5, vy: 12, fade: true, spread: 3 });
    this.burst(x, y, 14, { s0: 40, s1: 90, l0: 0.5, l1: 1.0, colors: ['#22232b', '#3a3c46', '#c9c4b5'], size: 1, drag: 2.5 });
  }

  sparks(x, y, dir = 0) {
    const a0 = dir === 0 ? 0 : dir > 0 ? -0.9 : Math.PI - 0.9;
    const a1 = dir === 0 ? Math.PI * 2 : a0 + 1.8;
    this.burst(x, y, 12, { a0, a1, s0: 40, s1: 90, l0: 0.15, l1: 0.35, colors: ['#ffffff', '#fff3a0', '#ffd23f'], size: 1, drag: 4, vy: 60 });
  }

  coinSparkle(x, y) {
    this.burst(x, y, 8, { s0: 20, s1: 55, l0: 0.2, l1: 0.45, colors: ['#fff3a0', '#ffd23f', '#ffffff'], size: 1, drag: 3, vy: 40 });
  }

  /** Floating text. big=true for the headline callouts. "\n" splits lines. */
  float(text, x, y, color = '#ffffff', big = false) {
    if (this.t - this.lastFloatAt < 0.4) this.stack = Math.min(this.stack + 1, 4);
    else this.stack = 0;
    this.lastFloatAt = this.t;
    const life = big ? 1.25 : 0.85;
    this.floats.push({ text, x, y: y - this.stack * 12, color, big, life, max: life });
  }

  shake(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** env: { dt (sim time), speedPx, nitro, w, h } */
  update(dt, simDt, env) {
    this.t += dt;
    this.trauma = Math.max(0, this.trauma - 1.5 * dt);
    this.flash = Math.max(0, this.flash - 2.8 * dt);

    const ps = this.parts;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      p.life -= simDt;
      if (p.life <= 0) {
        ps.splice(i, 1);
        continue;
      }
      const k = Math.max(0, 1 - p.drag * simDt);
      p.vx *= k;
      p.vy = p.vy * k + p.g * simDt;
      p.x += p.vx * simDt;
      p.y += p.vy * simDt;
      p.size += p.grow * simDt;
    }

    const fs = this.floats;
    for (let i = fs.length - 1; i >= 0; i--) {
      const f = fs[i];
      f.life -= dt;
      f.y -= (f.big ? 16 : 24) * dt;
      if (f.life <= 0) fs.splice(i, 1);
    }

    // Speed lines: more of them the faster you go, a blizzard on nitro.
    const ls = this.lines;
    const rate = env.nitro ? 70 : Math.max(0, (env.speedKmh - 175) * 0.35);
    this.lineAcc += rate * simDt * (this.lite ? 0.5 : 1);
    while (this.lineAcc >= 1) {
      this.lineAcc -= 1;
      ls.push({
        x: Math.floor(rand(0, env.w)),
        y: -30,
        len: rand(10, 26) * (env.nitro ? 1.7 : 1),
        v: env.speedPx * rand(1.6, 2.4),
        a: rand(0.18, 0.5) * (env.nitro ? 1.4 : 1),
        cyan: env.nitro && Math.random() < 0.6,
      });
    }
    for (let i = ls.length - 1; i >= 0; i--) {
      const l = ls[i];
      l.y += l.v * simDt;
      if (l.y > env.h + 40) ls.splice(i, 1);
    }
    if (ls.length > 140) ls.splice(0, ls.length - 140);
  }
}
