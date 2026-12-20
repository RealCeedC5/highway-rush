// Game rules and state machine: countdown, running, crashing, over, plus the
// attract-mode "demo" behind the menus. No DOM: talks to the outside world
// only through the onEvent callback, so it runs headlessly in tests.
import {
  PLAYER, NITRO, COMBO, SCORE, NEAR, KMH_TO_PX, PX_TO_M, MODES, LANES, DAY_CYCLE,
  cruiseSpeed, difficultyAt, laneCenter,
} from './config.js';
import { Player } from './player.js';
import { Traffic } from './traffic.js';
import { Effects } from './effects.js';
import { rand } from './utils.js';

const STEP = 1 / 120;

export class Game {
  constructor(onEvent = () => {}) {
    this.emit = onEvent;
    this.player = new Player();
    this.traffic = new Traffic();
    this.effects = new Effects();
    this.view = { ahead: 244, behind: 56, w: 150, h: 300 };
    this.held = { boost: false, brake: false };
    this.mode = MODES.endless;
    this.run = null;
    this.state = 'demo';
    this.clock = 0;
    this.d = 0.4;
    this.slowmo = 0;
    this.countdown = 0;
    this.lastCount = 0;
    this.crashTimer = 0;
    this.demoTimer = 0;
    this.timeOffset = 0;
    this.startDemo();
  }

  setView(view) {
    this.view = view;
  }

  /** Attract mode behind the menu: AI drives, nothing is scored. */
  startDemo() {
    this.player.reset(1);
    this.traffic.reset();
    this.effects.reset();
    this.state = 'demo';
    this.run = null;
    this.mode = MODES.endless;
    this.d = 0.45;
    this.player.speed = cruiseSpeed(this.d);
    this.player.nitro = 0;
    this.slowmo = 0;
    this.traffic.spawnTimer = 0.2;
  }

  startRun(modeId) {
    this.mode = MODES[modeId] || MODES.endless;
    this.player.reset(1);
    this.player.nitro = 40;
    this.traffic.reset();
    this.effects.reset();
    this.state = 'countdown';
    this.countdown = 3;
    this.lastCount = 0;
    this.slowmo = 0;
    this.crashTimer = 0;
    this.d = this.mode.startDifficulty;
    this.timeOffset = Math.random() * DAY_CYCLE; // every run starts at a different time of day
    this.run = {
      mode: this.mode.id,
      score: 0,
      distance: 0,
      overtakes: 0,
      nearMisses: 0,
      perfects: 0,
      combo: 0,
      maxCombo: 0,
      comboTimer: 0,
      mult: 1,
      coins: 0,
      time: 0,
      timeLeft: this.mode.timeLimit,
      crashes: 0,
      reason: '',
      lastTick: 99,
    };
  }

  get isRunning() {
    return this.state === 'running';
  }

  /** Seconds into the day/night cycle. */
  get dayTime() {
    return (this.run ? this.run.time : this.clock) + this.timeOffset;
  }

  // ---------------------------------------------------------------- frame
  update(dt, actions = [], held = null) {
    if (held) this.held = held;
    let sdt = dt;
    if (this.slowmo > 0) {
      this.slowmo -= dt;
      sdt = dt * 0.3;
    }

    if (this.state === 'running' || this.state === 'countdown') {
      for (const a of actions) {
        if (a === 'left' || a === 'right') this.steer(a === 'left' ? -1 : 1);
        else if (a === 'nitro' && this.state === 'running') this.activateNitro();
      }
    }

    const steps = Math.min(10, Math.max(1, Math.ceil(sdt / STEP)));
    const h = sdt / steps;
    for (let i = 0; i < steps; i++) this.step(h);

    const p = this.player;
    this.effects.update(dt, sdt, {
      speedKmh: p.speed,
      speedPx: p.speed * KMH_TO_PX,
      nitro: p.nitroActive,
      w: this.view.w,
      h: this.view.h,
    });
    this.emitExhaust(sdt);
  }

  steer(dir) {
    const r = this.player.steer(dir);
    if (r === 'lane') this.emit('lane', { dir });
    else if (r === 'bump') {
      this.emit('bump', { dir });
      this.effects.shake(0.12);
    }
  }

  activateNitro() {
    const p = this.player;
    if (p.nitroActive) return;
    if (p.nitro < NITRO.min) {
      this.emit('nitroEmpty');
      return;
    }
    p.nitroActive = true;
    this.effects.shake(0.25);
    this.emit('nitro');
  }

  gainNitro(n) {
    const p = this.player;
    p.nitro = Math.min(100, p.nitro + n * this.mode.nitroRate);
  }

  // ---------------------------------------------------------------- simulation step
  step(h) {
    const p = this.player;
    const run = this.run;
    this.clock += h;

    if (this.state === 'countdown') {
      this.countdown -= h;
      const n = Math.ceil(this.countdown);
      if (n > 0 && n !== this.lastCount) {
        this.lastCount = n;
        this.emit('count', { n });
      }
      if (this.countdown <= 0) {
        this.state = 'running';
        this.traffic.spawnTimer = 0.4;
        this.traffic.coinTimer = 3;
        this.emit('go');
      }
    }

    if (this.state === 'running') {
      run.time += h;
      this.d = difficultyAt(this.mode, run.time);
    }
    const cruise = cruiseSpeed(this.d);
    const autopilot = this.state === 'demo' || (this.state === 'over' && !p.crashed);

    let target = cruise;
    if (this.state === 'countdown' || p.crashed) target = 0;
    else if (this.state === 'running') {
      p.boosting = !!this.held.boost && !this.held.brake;
      p.braking = !!this.held.brake;
      if (p.boosting) target *= PLAYER.boostFactor;
      if (p.braking) target *= PLAYER.brakeFactor;
      if (p.nitroActive) target += NITRO.kmh;
    } else {
      p.boosting = false;
      p.braking = false;
    }
    p.update(h, target);

    if (p.nitroActive) {
      p.nitro -= NITRO.drain * h;
      if (p.nitro <= 0) {
        p.nitro = 0;
        p.nitroActive = false;
      }
    } else if (this.state === 'running') {
      this.gainNitro(NITRO.passive * h);
    }

    this.traffic.update(h, {
      player: p,
      vp: p.speed,
      cruise,
      d: this.d,
      view: this.view,
      spawning: this.state === 'running' || autopilot,
      coins: this.state === 'running',
      laneChanges: true,
    });

    if (autopilot) this.autoSteer(h);

    if (this.state === 'running') {
      const dm = p.speed * KMH_TO_PX * h * PX_TO_M;
      run.distance += dm;
      run.score += dm * SCORE.perMeter * (p.speed / 150) * (p.nitroActive ? 1.5 : 1) * this.mode.scoreMult;
      this.checkInteractions();
      if (this.state === 'running') this.updateTimers(h);
    } else if (this.state === 'crashing') {
      this.crashTimer -= h;
      if (this.crashTimer <= 0) {
        this.state = 'over';
        this.emit('gameover', this.results());
      }
    }
  }

  updateTimers(h) {
    const run = this.run;
    if (run.comboTimer > 0) {
      run.comboTimer -= h;
      if (run.comboTimer <= 0) {
        if (run.combo >= COMBO.step) this.emit('comboLost', { combo: run.combo });
        run.combo = 0;
        run.mult = 1;
        run.comboTimer = 0;
      }
    }
    if (this.mode.timeLimit) {
      run.timeLeft -= h;
      const sec = Math.ceil(run.timeLeft);
      if (sec <= 10 && sec !== run.lastTick && sec > 0) {
        run.lastTick = sec;
        this.emit('tick', { sec });
      }
      if (run.timeLeft <= 0) {
        run.timeLeft = 0;
        run.reason = 'time';
        this.player.nitroActive = false;
        this.state = 'over';
        this.effects.float('TIME UP!', this.player.x, -40, '#f6c945', true);
        this.emit('gameover', this.results());
      }
    }
  }

  // ---------------------------------------------------------------- scoring
  checkInteractions() {
    const p = this.player;
    const run = this.run;
    const pw = PLAYER.w;
    const ph = PLAYER.h;
    const prear = p.y - ph / 2;

    for (const v of this.traffic.vehicles) {
      if (v.crashed) continue;
      const rel = v.y - p.y;
      if (rel > 220 || rel < -170) continue;
      const gx = Math.abs(p.x - v.x) - (pw + v.w) / 2;
      const gy = Math.abs(rel) - (ph + v.h) / 2;

      // Hitboxes are 1px smaller than the sprites on every side: forgiving but honest.
      if (gx < -2 && gy < -2) {
        if (p.invuln > 0) continue;
        this.crash(v);
        if (this.state !== 'running') return;
        continue;
      }
      if (v.ghost) continue;

      if (!v.passed && prear > v.y + v.h / 2) {
        v.passed = true;
        v.passTime = run.time;
        this.onOvertake(v);
      }

      const closing = Math.max(0, (p.speed - v.speed) * KMH_TO_PX);
      const nearY = Math.max(NEAR.minPx, closing * NEAR.time);
      const near = (gy < 0 && gx < NEAR.lateral) || (gx < 0 && gy < nearY) || (gx < NEAR.lateral && gy < nearY * 0.6);
      if (!near) continue;
      if (!v.passed) v.nearBefore = true;
      else if (!v.cutDone && gx < 1 && run.time - v.passTime < NEAR.cutWindow) {
        // Cut back into its lane right in front of it.
        v.cutDone = true;
        if (v.nearAwarded) this.onPerfect(v);
        else {
          v.nearAwarded = true;
          this.onNear(v);
        }
      }
    }

    for (const c of this.traffic.coins) {
      if (c.taken) continue;
      if (Math.abs(c.x - p.x) < pw / 2 + 3 && Math.abs(c.y - p.y) < ph / 2 + 3) {
        c.taken = true;
        run.coins++;
        run.score += SCORE.coin * this.mode.scoreMult;
        this.effects.coinSparkle(c.x, -(c.y - p.y));
        this.emit('coin');
      }
    }
  }

  award(base) {
    const pts = Math.round(base * this.run.mult * (this.player.nitroActive ? 1.5 : 1) * this.mode.scoreMult);
    this.run.score += pts;
    return pts;
  }

  addCombo(n) {
    const run = this.run;
    const before = run.mult;
    run.combo += n;
    run.maxCombo = Math.max(run.maxCombo, run.combo);
    run.comboTimer = COMBO.window;
    run.mult = Math.min(COMBO.maxMult, 1 + Math.floor(run.combo / COMBO.step) * 0.5);
    if (run.mult > before) {
      this.effects.float(`COMBO x${run.mult.toFixed(1)}`, this.player.x, -62, '#ff9b3d', true);
      this.emit('combo', { mult: run.mult });
    }
  }

  onOvertake(v) {
    const p = this.player;
    this.run.overtakes++;
    this.addCombo(1);
    const pts = this.award(SCORE.overtake);
    this.effects.float(`+${pts}`, v.x, -(v.y - p.y) - 6, '#ffffff', false);
    this.gainNitro(NITRO.overtake);
    this.emit('overtake');
    if (v.nearBefore) {
      v.nearAwarded = true;
      this.onNear(v);
    }
  }

  onNear(v) {
    const p = this.player;
    this.run.nearMisses++;
    this.addCombo(1);
    const pts = this.award(SCORE.near);
    this.effects.float(`NEAR MISS! +${pts}`, p.x, -30, '#f6c945', true);
    this.effects.sparks((p.x + v.x) / 2, 0, Math.sign(v.x - p.x));
    this.effects.shake(0.16);
    this.gainNitro(NITRO.near);
    this.emit('near');
  }

  onPerfect(v) {
    const p = this.player;
    this.run.perfects++;
    this.addCombo(2);
    const pts = this.award(SCORE.perfect);
    this.effects.float(`PERFECT\nOVERTAKE! +${pts}`, p.x, -34, '#4fd8f0', true);
    this.effects.sparks(p.x, PLAYER.h / 2, 0);
    this.effects.shake(0.3);
    this.effects.flash = Math.max(this.effects.flash, 0.18);
    this.gainNitro(NITRO.perfect);
    this.emit('perfect');
  }

  crash(v) {
    const p = this.player;
    const run = this.run;
    const cx = (p.x + v.x) / 2;
    const cy = -((p.y + v.y) / 2 - p.y);
    this.effects.explode(cx, cy);
    this.effects.shake(0.95);
    this.effects.flash = 0.55;

    if (this.mode.crashPenalty) {
      run.crashes++;
      run.timeLeft = Math.max(0, run.timeLeft - this.mode.crashPenalty);
      run.combo = 0;
      run.mult = 1;
      run.comboTimer = 0;
      v.crashed = true;
      v.removeT = 0.9;
      v.spin = rand(5, 9) * (v.x < p.x ? -1 : 1);
      p.invuln = 2.2;
      p.speed *= 0.45;
      p.nitroActive = false;
      this.effects.float(`CRASH! -${this.mode.crashPenalty}s`, p.x, -26, '#ff5a4f', true);
      this.emit('crash', { soft: true });
      return;
    }

    this.state = 'crashing';
    this.crashTimer = 1.5;
    this.slowmo = 0.55;
    const side = p.x < v.x ? -1 : 1;
    p.crashed = true;
    p.spin = side * rand(7, 11);
    p.vx = side * rand(20, 40);
    p.nitroActive = false;
    v.crashed = true;
    v.spin = -side * rand(3, 6);
    v.speed = Math.max(v.speed, p.speed * 0.5);
    run.reason = 'crash';
    this.emit('crash', { soft: false });
  }

  results() {
    const r = this.run;
    return {
      mode: this.mode.id,
      modeName: this.mode.name,
      score: Math.floor(r.score),
      distance: r.distance,
      overtakes: r.overtakes,
      nearMisses: r.nearMisses,
      perfects: r.perfects,
      maxCombo: r.maxCombo,
      coins: r.coins,
      time: r.time,
      crashes: r.crashes,
      reason: r.reason,
    };
  }

  // ---------------------------------------------------------------- demo AI
  autoSteer(h) {
    this.demoTimer -= h;
    if (this.demoTimer > 0) return;
    this.demoTimer = 0.12;
    const p = this.player;
    if (p.moving) return;
    const vs = this.traffic.vehicles;
    const clearAhead = (L) => {
      const cx = laneCenter(L);
      let clear = 400;
      for (const v of vs) {
        if (Math.abs(v.x - cx) >= (v.w + PLAYER.w) / 2 + 1 && !(v.signal && v.targetLane === L)) continue;
        const gap = v.y - v.h / 2 - (p.y + PLAYER.h / 2);
        if (gap < -(PLAYER.h + v.h) - 6) continue; // well behind us
        if (gap < 0 && L !== p.targetLane) return -1; // something alongside: blocked
        clear = Math.min(clear, Math.max(0, gap));
      }
      return clear;
    };
    const cur = clearAhead(p.targetLane);
    if (cur > 150) return;
    let best = p.targetLane;
    let bestScore = cur + 25;
    for (const dir of [-1, 1]) {
      const L = p.targetLane + dir;
      if (L < 0 || L >= LANES) continue;
      const s = clearAhead(L);
      if (s > bestScore) {
        best = L;
        bestScore = s;
      }
    }
    if (best !== p.targetLane) p.steer(Math.sign(best - p.targetLane));
  }

  emitExhaust(sdt) {
    const p = this.player;
    if (p.crashed || this.state === 'countdown') return;
    const fx = this.effects;
    if (p.nitroActive && Math.random() < sdt * 60) {
      fx.burst(p.x + rand(-3, 3), PLAYER.h / 2 + 2, 1, {
        a0: Math.PI / 2 - 0.3, a1: Math.PI / 2 + 0.3, s0: 30, s1: 70, l0: 0.15, l1: 0.35,
        colors: ['#ffffff', '#9ff3ff', '#4fd8f0'], size: 1, drag: 2, vy: 80,
      });
    } else if (p.boosting && Math.random() < sdt * 18) {
      fx.burst(p.x + (Math.random() < 0.5 ? -3 : 3), PLAYER.h / 2 + 1, 1, {
        a0: Math.PI / 2 - 0.4, a1: Math.PI / 2 + 0.4, s0: 10, s1: 25, l0: 0.25, l1: 0.5,
        colors: ['#8d8a94', '#b5b1bb'], size: 1, grow: 1.5, drag: 1, vy: 60, fade: true,
      });
    }
  }
}
