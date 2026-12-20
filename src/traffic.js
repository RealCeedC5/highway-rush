// Traffic: spawning, car-following AI, signalled lane changes, coins and the
// fairness guard that never lets every lane be blocked in front of the player.
// No DOM here, so it can be simulated headlessly.
import {
  LANES, KMH_TO_PX, PLAYER, VEHICLES, laneCenter,
  vehicleWeights, trafficFactor, targetTraffic, spawnInterval, laneChangeChance, patternChance,
} from './config.js';
import { rand, randInt, pick, shuffle, weighted } from './utils.js';

const PDT = 0.05; // prediction time step (s)
const LC_STEPS = 3; // assume a lane change takes 0.15 s (the car needs ~0.12 s)
const FAIR_MARGIN = 3; // px of clearance the predicted path must keep
const FAIR_HORIZON = 3.5; // seconds looked ahead by the runtime guard
const ALL_LANES = [0, 1, 2, 3];
const CRUISE_ACC = 35; // km/h per second
const BOOST_ACC = 180; // a car told to clear a trap floors it
const COIN_GAP = 16;
const COIN_COUNT = 5;

export class Traffic {
  constructor() {
    this._byLane = Array.from({ length: LANES }, () => []);
    this._masks = new Uint8Array(512);
    this.reset();
  }

  reset() {
    this.vehicles = [];
    this.coins = [];
    this.nextId = 1;
    this.spawnTimer = 1.2;
    this.coinTimer = 4;
    this.checkTimer = 0;
    this.stats = { spawned: 0, boosts: 0, removed: 0, walls: 0 };
  }

  // ---------------------------------------------------------------- update
  update(h, env) {
    const { player } = env;
    const vs = this.vehicles;

    if (env.spawning) {
      this.spawnTimer -= h;
      if (this.spawnTimer <= 0) {
        this.spawnTimer = spawnInterval(env.d) * rand(0.7, 1.3);
        this.trySpawn(env);
      }
      if (env.coins) {
        this.coinTimer -= h;
        if (this.coinTimer <= 0) {
          this.coinTimer = rand(3.5, 7.5);
          this.trySpawnCoins(env);
        }
      }
    }

    const playerBox = { x: player.x, y: player.y, w: PLAYER.w, h: PLAYER.h, speed: player.speed };

    // Decide speeds (car following) and lane changes.
    for (const v of vs) {
      if (v.crashed) {
        v.speed = Math.max(0, v.speed - 140 * h);
        v.angle += v.spin * h;
        v.spin *= Math.max(0, 1 - 2 * h);
        continue;
      }
      if (env.laneChanges) this.laneLogic(v, h, env);

      let target = v.desired;
      if (v.boost > 0) v.boost -= h;
      const lead = this.leaderOf(v, playerBox);
      if (lead) {
        const follow = 26 + v.speed * 0.12;
        if (lead.gap < follow) target = Math.min(target, lead.speed + Math.max(0, lead.gap - 6) * 1.2);
      }
      const rate = target > v.speed ? (v.boost > 0 ? BOOST_ACC : CRUISE_ACC) : 220;
      const dv = target - v.speed;
      v.speed += Math.max(-rate * h, Math.min(rate * h, dv));
      if (v.speed < 0) v.speed = 0;
      v.braking = dv < -8;
    }

    // Integrate.
    for (const v of vs) {
      v.y += v.speed * KMH_TO_PX * h;
      if (v.changing) {
        const tx = laneCenter(v.targetLane);
        const dx = tx - v.x;
        const s = 30 * h;
        if (Math.abs(dx) <= s) {
          v.x = tx;
          v.lane = v.targetLane;
          v.changing = false;
          v.signal = 0;
        } else v.x += Math.sign(dx) * s;
      }
    }

    this.separate();

    this.checkTimer -= h;
    if (this.checkTimer <= 0) {
      this.checkTimer = 0.15;
      this.enforceFairness(env);
    }

    // Cull.
    const { ahead, behind } = env.view;
    for (let i = vs.length - 1; i >= 0; i--) {
      const v = vs[i];
      const rel = v.y - player.y;
      if (v.removeT > 0) {
        v.removeT -= h;
        if (v.removeT <= 0) {
          vs.splice(i, 1);
          continue;
        }
      }
      if (rel < -behind - v.h - 60) {
        vs.splice(i, 1);
        continue;
      }
      if (rel - v.h / 2 > ahead + 10) {
        v.offT += h;
        if (v.offT > 7 || rel > ahead + 700) {
          vs.splice(i, 1);
          continue;
        }
      } else v.offT = 0;
    }
    const cs = this.coins;
    for (let i = cs.length - 1; i >= 0; i--) {
      const c = cs[i];
      if (c.taken || c.y < player.y - behind - 20 || c.y > player.y + ahead + 900) cs.splice(i, 1);
    }
  }

  // ---------------------------------------------------------------- helpers
  static occupies(v, L) {
    return v.lane === L || ((v.changing || v.signal) && v.targetLane === L);
  }

  /** Nearest thing ahead that overlaps v sideways (other cars or the player). */
  leaderOf(v, playerBox) {
    let best = null;
    const check = (u) => {
      if (u === v || u.y <= v.y) return;
      const lateral = (u.w + v.w) / 2 + 1;
      const overlapNow = Math.abs(u.x - v.x) < lateral;
      const overlapTarget = v.changing && Math.abs(u.x - laneCenter(v.targetLane)) < lateral;
      if (!overlapNow && !overlapTarget) return;
      const gap = u.y - u.h / 2 - (v.y + v.h / 2);
      if (!best || gap < best.gap) best = { gap, speed: u.speed };
    };
    for (const u of this.vehicles) check(u);
    if (playerBox) check(playerBox);
    return best;
  }

  /** Hard guarantee that traffic never overlaps traffic. */
  separate() {
    const vs = this.vehicles;
    if (vs.length < 2) return;
    vs.sort((a, b) => b.y - a.y); // front first
    for (let i = 0; i < vs.length; i++) {
      const f = vs[i];
      for (let j = i + 1; j < vs.length; j++) {
        const r = vs[j];
        if (Math.abs(f.x - r.x) >= (f.w + r.w) / 2) continue;
        const minDy = (f.h + r.h) / 2 + 1;
        if (f.y - r.y < minDy) {
          r.y = f.y - minDy;
          if (!r.crashed) r.speed = Math.min(r.speed, f.speed);
        }
      }
    }
  }

  laneClear(L, y, h, speed, ignore = null) {
    for (const v of this.vehicles) {
      if (v === ignore || !Traffic.occupies(v, L)) continue;
      const margin = 26 + Math.abs(v.speed - speed) * KMH_TO_PX * 0.6;
      if (Math.abs(v.y - y) < (v.h + h) / 2 + margin) return false;
    }
    return true;
  }

  makeVehicle(type, lane, y, speed, ghost = false) {
    const T = VEHICLES[type];
    return {
      id: this.nextId++,
      type,
      variant: randInt(0, 9999),
      w: T.w,
      h: T.h,
      lane,
      targetLane: lane,
      x: laneCenter(lane),
      y,
      desired: speed,
      speed,
      changing: false,
      signal: 0,
      signalT: 0,
      lcTimer: rand(1, 4),
      boost: 0,
      braking: false,
      passed: ghost, // cars that come from behind never count as overtakes
      ghost,
      nearBefore: false,
      nearAwarded: false,
      cutDone: false,
      passTime: 0,
      crashed: false,
      angle: 0,
      spin: 0,
      removeT: 0,
      offT: 0,
    };
  }

  // ---------------------------------------------------------------- spawning
  countRelevant(env) {
    const { player, view } = env;
    let n = 0;
    for (const v of this.vehicles) {
      if (v.crashed) continue;
      const rel = v.y - player.y;
      if (rel > -view.behind - 20 && rel < view.ahead + 160) n++;
    }
    return n;
  }

  trySpawn(env) {
    if (this.countRelevant(env) >= targetTraffic(env.d)) return false;
    if (Math.random() < patternChance(env.d) && this.trySpawnPattern(env)) return true;
    return this.trySpawnSingle(env);
  }

  spawnYAhead(env, h) {
    return env.player.y + env.view.ahead + 30 + h / 2;
  }

  horizonFor(env, rel, speed) {
    const closing = Math.max(8, (env.vp - speed) * KMH_TO_PX);
    return Math.max(FAIR_HORIZON, Math.min(7, (rel + 60) / closing));
  }

  trySpawnSingle(env) {
    const { player, vp, d, cruise } = env;
    const type = weighted(vehicleWeights(d));
    const T = VEHICLES[type];
    let speed = rand(T.speed[0], T.speed[1]) * trafficFactor(d);
    let ahead = true;
    if (speed > vp - 12) {
      if (vp < cruise * 0.85) {
        // Player is braking (or recovering from a crash): bring traffic up from behind.
        ahead = false;
        speed = Math.max(speed, vp + rand(15, 30));
      } else {
        speed = vp - rand(15, 35);
      }
    }
    const y = ahead ? this.spawnYAhead(env, T.h) : player.y - env.view.behind - 30 - T.h / 2;
    const lanes = shuffle([0, 1, 2, 3]);
    const pl = player.occupiedLanes();
    for (const L of lanes) {
      if (!this.laneClear(L, y, T.h, speed)) continue;
      if (!ahead && pl.has(L)) continue;
      const cand = this.makeVehicle(type, L, y, speed, !ahead);
      if (ahead && this.breaksFairness(env, [cand], this.horizonFor(env, y - player.y, speed))) continue;
      this.vehicles.push(cand);
      this.stats.spawned++;
      return true;
    }
    return false;
  }

  trySpawnPattern(env) {
    const { vp, d } = env;
    const f = trafficFactor(d);
    const kinds = ['pair', 'stagger', 'convoy'];
    if (d > 0.7) kinds.push('gate');
    const kind = pick(kinds);
    const specs = []; // [type, lane, yOffset]
    let speed;
    if (kind === 'pair') {
      const L = randInt(0, LANES - 2);
      const type = pick(['small', 'suv', 'sports']);
      speed = rand(74, 92) * f;
      specs.push([type, L, 0], [pick(['small', 'suv']), L + 1, 0]);
    } else if (kind === 'stagger') {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const start = dir === 1 ? randInt(0, 1) : randInt(2, 3);
      speed = rand(72, 88) * f;
      for (let i = 0; i < 3; i++) specs.push([pick(['small', 'suv', 'sports']), start + dir * i, i * 64]);
    } else if (kind === 'convoy') {
      const L = randInt(0, LANES - 1);
      speed = rand(62, 74) * f;
      const n = randInt(2, 3);
      let off = 0;
      for (let i = 0; i < n; i++) {
        const type = pick(['truck', 'truck', 'bus']);
        specs.push([type, L, off + VEHICLES[type].h / 2]);
        off += VEHICLES[type].h + 16;
      }
    } else {
      const gap = randInt(0, LANES - 1);
      speed = rand(70, 84) * f;
      for (let L = 0; L < LANES; L++) {
        if (L === gap) continue;
        specs.push([pick(['small', 'suv', 'truck']), L, rand(0, 30)]);
      }
    }
    speed = Math.min(speed, vp - 15);
    if (speed < 30) return false;

    const base = env.player.y + env.view.ahead + 40;
    const group = specs.map(([type, L, off]) => this.makeVehicle(type, L, base + off + VEHICLES[type].h / 2, speed));
    for (const c of group) if (!this.laneClear(c.lane, c.y, c.h, speed)) return false;
    const far = Math.max(...group.map((c) => c.y - env.player.y));
    if (this.breaksFairness(env, group, this.horizonFor(env, far, speed))) return false;
    for (const c of group) this.vehicles.push(c);
    this.stats.spawned += group.length;
    return true;
  }

  trySpawnCoins(env) {
    const y0 = env.player.y + env.view.ahead + 30;
    for (const L of shuffle([0, 1, 2, 3])) {
      let ok = true;
      for (const v of this.vehicles) {
        if (!Traffic.occupies(v, L)) continue;
        const rel = v.y - y0;
        if (rel > -v.h / 2 - 20 && rel < COIN_COUNT * COIN_GAP + v.h / 2 + 30) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (let i = 0; i < COIN_COUNT; i++) {
        this.coins.push({ x: laneCenter(L), y: y0 + i * COIN_GAP, taken: false, phase: i });
      }
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- fairness
  // The guard asks one question: starting in some lane right now, driving at the
  // current speed and changing lanes a little slower than the real car can,
  // is there any path through the traffic for the next few seconds? Traffic is
  // extrapolated with car-following, so queued cars never pass through each other.

  fairnessItems(env, extra = null, skip = null, override = null) {
    const out = [];
    const list = extra ? this.vehicles.concat(extra) : this.vehicles;
    for (const v of list) {
      if (v.crashed || v === skip) continue;
      const rel0 = v.y - env.player.y;
      if (rel0 + v.h / 2 < -PLAYER.h - 40 || rel0 - v.h / 2 > env.view.ahead + 700) continue;
      const lanes = (v.changing || v.signal) && v.targetLane !== v.lane ? [v.lane, v.targetLane] : [v.lane];
      const target = override && override.v === v ? override.target : v.desired;
      const acc = override && override.v === v ? BOOST_ACC : v.boost > 0 ? BOOST_ACC : CRUISE_ACC;
      out.push({ lane: v.lane, lanes, h: v.h, rel0, speed: v.speed, target, acc });
    }
    return out;
  }

  /** Marks, for each time step and lane, whether the player would be hit there. */
  buildHits(items, vp, horizon) {
    const steps = Math.floor(horizon / PDT) + 1;
    const hits = new Uint8Array(steps * LANES);
    const byLane = this._byLane;
    for (const a of byLane) a.length = 0;
    for (const it of items) byLane[it.lane].push(it);
    for (const arr of byLane) {
      arr.sort((a, b) => b.rel0 - a.rel0); // front first
      let prev = null;
      for (const it of arr) {
        const pos = new Float32Array(steps);
        const half = (PLAYER.h + it.h) / 2 + FAIR_MARGIN;
        // Cars below their desired speed accelerate toward it; others hold speed.
        const accel = it.target > it.speed;
        const ta = accel ? (it.target - it.speed) / it.acc : 0;
        const da = accel ? it.speed * ta + 0.5 * it.acc * ta * ta : 0;
        for (let k = 0; k < steps; k++) {
          const t = k * PDT;
          let d;
          if (!accel) d = it.speed * t;
          else if (t < ta) d = it.speed * t + 0.5 * it.acc * t * t;
          else d = da + it.target * (t - ta);
          let r = it.rel0 + (d - vp * t) * KMH_TO_PX;
          if (prev) {
            const lim = prev.pos[k] - (prev.h + it.h) / 2 - 2;
            if (r > lim) r = lim;
          }
          pos[k] = r;
          if (r > -half && r < half) for (const L of it.lanes) hits[k * LANES + L] = 1;
        }
        prev = { pos, h: it.h };
      }
    }
    return { hits, steps };
  }

  /** Dynamic programme over (time step, lane): is any lane still alive at the horizon? */
  survive(H, startLanes) {
    const { hits, steps } = H;
    const masks = this._masks.length >= steps ? this._masks : (this._masks = new Uint8Array(steps * 2));
    let m0 = 0;
    for (const L of startLanes) if (!hits[L]) m0 |= 1 << L;
    if (!m0) return false;
    masks[0] = m0;
    for (let k = 1; k < steps; k++) {
      let m = 0;
      for (let L = 0; L < LANES; L++) {
        if (hits[k * LANES + L]) continue;
        if (masks[k - 1] & (1 << L)) {
          m |= 1 << L;
          continue;
        }
        if (k < LC_STEPS) continue;
        for (let S = L - 1; S <= L + 1; S += 2) {
          if (S < 0 || S >= LANES || !(masks[k - LC_STEPS] & (1 << S))) continue;
          let ok = true;
          for (let j = k - LC_STEPS; j <= k; j++) {
            if (hits[j * LANES + S] || hits[j * LANES + L]) {
              ok = false;
              break;
            }
          }
          if (ok) {
            m |= 1 << L;
            break;
          }
        }
      }
      masks[k] = m;
      if (!m) return false;
    }
    return true;
  }

  /** True if adding `extra` (or applying a lane-change signal) takes away a way out that existed. */
  breaksFairness(env, extra, horizon) {
    const vp = env.vp;
    const pl = [env.player.targetLane];
    const before = this.buildHits(this.fairnessItems(env), vp, horizon);
    const allBefore = this.survive(before, ALL_LANES);
    const plBefore = this.survive(before, pl);
    if (!allBefore && !plBefore) return false;
    const after = this.buildHits(this.fairnessItems(env, extra), vp, horizon);
    if (allBefore && !this.survive(after, ALL_LANES)) return true;
    if (plBefore && !this.survive(after, pl)) return true;
    return false;
  }

  /** Fixes a trap that formed anyway: offscreen cars vanish, visible ones floor it. */
  enforceFairness(env) {
    const vp = env.vp;
    if (vp < 20) return;
    const items = this.fairnessItems(env);
    if (this.survive(this.buildHits(items, vp, FAIR_HORIZON), ALL_LANES)) return;
    this.stats.walls++;
    const ahead = this.vehicles
      .filter((v) => !v.crashed && v.y > env.player.y)
      .sort((a, b) => b.y - a.y);
    for (const v of ahead) {
      const offscreen = v.y - v.h / 2 - env.player.y > env.view.ahead + 4;
      if (offscreen) {
        const test = this.fairnessItems(env, null, v);
        if (this.survive(this.buildHits(test, vp, FAIR_HORIZON), ALL_LANES)) {
          this.vehicles.splice(this.vehicles.indexOf(v), 1);
          this.stats.removed++;
          return;
        }
      } else if (v.boost <= 0) {
        const target = this.boostSpeed(v, vp);
        const test = this.fairnessItems(env, null, null, { v, target });
        if (this.survive(this.buildHits(test, vp, FAIR_HORIZON), ALL_LANES)) {
          this.boostCar(v, vp);
          return;
        }
      }
    }
    // Nothing single fixes it: send the car in front of the player on its way.
    const pl = env.player.targetLane;
    const front = ahead.filter((v) => Traffic.occupies(v, pl) && v.boost <= 0).pop();
    if (front) this.boostCar(front, vp);
  }

  boostSpeed(v, vp) {
    return Math.max(v.desired * 1.5 + 20, vp + 35);
  }

  /** The car becomes a speeder and pulls away from the player for good. */
  boostCar(v, vp) {
    v.desired = this.boostSpeed(v, vp);
    v.boost = 3;
    this.stats.boosts++;
  }

  // ---------------------------------------------------------------- lane changes
  laneLogic(v, h, env) {
    if (v.signal) {
      if (v.changing) return;
      v.signalT -= h;
      if (v.signalT <= 0) {
        if (this.canChange(v, v.targetLane, env)) v.changing = true;
        else {
          v.signal = 0;
          v.targetLane = v.lane;
        }
      }
      return;
    }
    v.lcTimer -= h;
    if (v.lcTimer > 0) return;
    v.lcTimer = rand(1.5, 4);
    let chance = laneChangeChance(env.d);
    if (v.type === 'truck' || v.type === 'bus') chance *= 0.5;
    if (Math.random() >= chance) return;
    const rel = v.y - env.player.y;
    if (rel < 80 || rel > env.view.ahead - 20) return; // only where the player can see the signal
    for (const dir of shuffle([-1, 1])) {
      const L = v.lane + dir;
      if (L < 0 || L >= LANES) continue;
      if (!this.canChange(v, L, env)) continue;
      // Test the move with the car occupying both lanes, then commit or undo.
      const before = this.buildHits(this.fairnessItems(env), env.vp, FAIR_HORIZON);
      const okAll = this.survive(before, ALL_LANES);
      const okPl = this.survive(before, [env.player.targetLane]);
      v.targetLane = L;
      v.signal = dir;
      v.signalT = 0.95;
      const after = this.buildHits(this.fairnessItems(env), env.vp, FAIR_HORIZON);
      if ((okAll && !this.survive(after, ALL_LANES)) || (okPl && !this.survive(after, [env.player.targetLane]))) {
        v.signal = 0;
        v.targetLane = v.lane;
        continue;
      }
      return;
    }
  }

  canChange(v, L, env) {
    for (const u of this.vehicles) {
      if (u === v || u.crashed || !Traffic.occupies(u, L)) continue;
      const margin = 18 + Math.abs(u.speed - v.speed) * KMH_TO_PX * 0.9;
      if (Math.abs(u.y - v.y) < (u.h + v.h) / 2 + margin) return false;
    }
    const p = env.player;
    if (p.occupiedLanes().has(L)) {
      const closing = Math.max(0, p.speed - v.speed) * KMH_TO_PX;
      if (Math.abs(p.y - v.y) < (PLAYER.h + v.h) / 2 + 40 + closing) return false;
    }
    return true;
  }
}
