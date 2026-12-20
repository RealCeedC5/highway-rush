// Save data in LocalStorage, validated on load so a corrupt or old save can
// never break the game. Every write is wrapped: private mode or a full quota
// simply means progress lasts for this session only.
import { CARS, MODE_ORDER, COIN_VALUE, SCORE_PER_COIN, carById } from './config.js';

const KEY = 'highwayRush.save.v1';

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const defaults = () => ({
  version: 1,
  best: { endless: 0, timeattack: 0, onelife: 0 },
  coins: 0,
  unlocked: ['rookie'],
  selectedCar: 'rookie',
  paints: {},
  lastMode: 'endless',
  settings: { sound: true, shake: !prefersReducedMotion(), touch: 'auto', time: 'cycle', effects: 'full' },
  stats: { runs: 0, overtakes: 0, nearMisses: 0, distance: 0 },
});

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
const oneOf = (v, list, d) => (list.includes(v) ? v : d);

function sanitize(raw) {
  const d = defaults();
  if (!raw || typeof raw !== 'object') return d;
  const ids = CARS.map((c) => c.id);
  const out = d;
  for (const m of MODE_ORDER) out.best[m] = Math.floor(num(raw.best && raw.best[m]));
  out.coins = Math.floor(num(raw.coins));
  if (Array.isArray(raw.unlocked)) {
    out.unlocked = Array.from(new Set(['rookie', ...raw.unlocked.filter((id) => ids.includes(id))]));
  }
  out.selectedCar = out.unlocked.includes(raw.selectedCar) ? raw.selectedCar : 'rookie';
  if (raw.paints && typeof raw.paints === 'object') {
    for (const id of ids) {
      const p = raw.paints[id];
      if (Number.isInteger(p) && p >= 0 && p < carById(id).paints.length) out.paints[id] = p;
    }
  }
  out.lastMode = oneOf(raw.lastMode, MODE_ORDER, 'endless');
  const s = raw.settings || {};
  out.settings.sound = typeof s.sound === 'boolean' ? s.sound : true;
  out.settings.shake = typeof s.shake === 'boolean' ? s.shake : out.settings.shake;
  out.settings.touch = oneOf(s.touch, ['auto', 'on', 'off'], 'auto');
  out.settings.time = oneOf(s.time, ['cycle', 'day', 'night'], 'cycle');
  out.settings.effects = oneOf(s.effects, ['full', 'lite'], 'full');
  const st = raw.stats || {};
  for (const k of Object.keys(out.stats)) out.stats[k] = num(st[k]);
  return out;
}

export class Store {
  constructor() {
    this.available = true;
    let raw = null;
    try {
      const txt = window.localStorage.getItem(KEY);
      raw = txt ? JSON.parse(txt) : null;
    } catch {
      this.available = false;
    }
    this.data = sanitize(raw);
  }

  save() {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(this.data));
      return true;
    } catch {
      this.available = false;
      return false;
    }
  }

  paintOf(id) {
    return this.data.paints[id] || 0;
  }

  owns(id) {
    return this.data.unlocked.includes(id);
  }

  buy(id) {
    const car = carById(id);
    if (this.owns(id)) return { ok: true, already: true };
    if (this.data.coins < car.price) return { ok: false, reason: 'coins' };
    this.data.coins -= car.price;
    this.data.unlocked.push(id);
    this.data.selectedCar = id;
    this.save();
    return { ok: true };
  }

  select(id) {
    if (!this.owns(id)) return false;
    this.data.selectedCar = id;
    this.save();
    return true;
  }

  setPaint(id, idx) {
    if (!this.owns(id)) return false;
    this.data.paints[id] = idx;
    this.save();
    return true;
  }

  setSetting(key, value) {
    this.data.settings[key] = value;
    this.data.settings = sanitize(this.data).settings;
    this.save();
  }

  setMode(mode) {
    this.data.lastMode = oneOf(mode, MODE_ORDER, 'endless');
    this.save();
  }

  /** Banks a finished run. Returns { coinsEarned, newBest, previousBest }. */
  recordRun(r) {
    const d = this.data;
    const previousBest = d.best[r.mode] || 0;
    const newBest = r.score > previousBest;
    if (newBest) d.best[r.mode] = r.score;
    const coinsEarned = r.coins * COIN_VALUE + Math.floor(r.score / SCORE_PER_COIN);
    d.coins += coinsEarned;
    d.stats.runs += 1;
    d.stats.overtakes += r.overtakes;
    d.stats.nearMisses += r.nearMisses;
    d.stats.distance += r.distance;
    this.save();
    return { coinsEarned, newBest, previousBest };
  }

  reset() {
    const keepSettings = { ...this.data.settings };
    this.data = defaults();
    this.data.settings = keepSettings;
    this.save();
  }
}
