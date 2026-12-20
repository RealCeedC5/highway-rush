// DOM user interface: screens, HUD, garage, settings, dialogs. One delegated
// click listener handles every button, so re-rendering never leaks listeners.
import { MODES, MODE_ORDER, CARS, COMBO, NITRO, carById } from './config.js';
import { formatInt, formatTime } from './utils.js';

const SETTINGS = [
  { key: 'sound', label: 'Sound', opts: [[true, 'On'], [false, 'Off']] },
  { key: 'shake', label: 'Screen shake', opts: [[true, 'On'], [false, 'Off']] },
  { key: 'time', label: 'Time of day', opts: [['cycle', 'Cycle'], ['day', 'Day'], ['night', 'Night']] },
  { key: 'touch', label: 'Touch buttons', opts: [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']] },
  { key: 'effects', label: 'Effects', opts: [['full', 'Full'], ['lite', 'Lite']] },
];

const SCREENS = ['menu', 'garage', 'settings', 'pause', 'over'];

export class UI {
  constructor({ store, sprites, sound, handlers }) {
    this.store = store;
    this.sprites = sprites;
    this.sound = sound;
    this.h = handlers;
    this.$ = (id) => document.getElementById(id);
    this.screen = 'menu';
    this.modeIdx = Math.max(0, MODE_ORDER.indexOf(store.data.lastMode));
    this.viewCar = store.data.selectedCar;
    this.viewPaint = store.paintOf(this.viewCar);
    this.text = new Map();
    this.dialogResolve = null;
    this.touchMode = false;
    this.lastMult = 1;
    this.lastFill = -1;
    this.previewFrame = -1;
    this.toastTimer = 0;

    this.el = {
      hud: this.$('hud'),
      combo: this.$('hud-combo'),
      mult: this.$('hud-mult'),
      comboBar: this.$('hud-combo-bar'),
      nitro: this.$('hud-nitro'),
      nitroFill: this.$('hud-nitro-fill'),
      timer: this.$('hud-timer'),
      touch: this.$('touch'),
      nitroBtn: document.querySelector('.tnitro'),
      countdown: this.$('countdown'),
      dialog: this.$('dialog'),
      toast: this.$('toast'),
      preview: this.$('garage-preview'),
    };

    document.addEventListener('click', (e) => this.onClick(e));
    this.renderMenu();
    this.renderSettings();
    this.updateHint();
  }

  // ------------------------------------------------------------ helpers
  setText(id, value) {
    const v = String(value);
    if (this.text.get(id) === v) return;
    this.text.set(id, v);
    const el = this.$(id);
    if (el) el.textContent = v;
  }

  setCoins() {
    const c = formatInt(this.store.data.coins);
    document.querySelectorAll('.coin-count').forEach((el) => { el.textContent = c; });
  }

  get mode() {
    return MODE_ORDER[this.modeIdx];
  }

  setMode(id) {
    const i = MODE_ORDER.indexOf(id);
    if (i >= 0) this.modeIdx = i;
    this.renderMenu();
  }

  show(name) {
    this.screen = name;
    for (const s of SCREENS) this.$(`screen-${s}`).classList.toggle('active', s === name);
    if (name === 'menu') this.renderMenu();
    if (name === 'garage') {
      this.viewCar = this.store.data.selectedCar;
      this.viewPaint = this.store.paintOf(this.viewCar);
      this.renderGarage();
    }
    if (name === 'settings') this.renderSettings();
    const focusTarget = {
      menu: '#btn-play', pause: '[data-action="resume"]', over: '#btn-restart',
      garage: '#car-action', settings: '#screen-settings [data-action="back"]',
    }[name];
    if (focusTarget) {
      const el = document.querySelector(focusTarget);
      if (el) setTimeout(() => el.focus({ preventScroll: true }), 30);
    }
  }

  showHUD(on, game) {
    this.el.hud.classList.toggle('on', on);
    this.el.touch.hidden = !(on && this.touchMode);
    if (on && game) {
      this.text.clear();
      this.lastMult = 1;
      this.el.timer.hidden = !game.mode.timeLimit;
      this.el.combo.classList.remove('on');
    }
  }

  setTouchMode(on) {
    this.touchMode = on;
    document.body.classList.toggle('touch-mode', on);
    document.body.classList.toggle('touch-device', on);
    this.el.hud.classList.toggle('touch-mode', on);
    if (!on) this.el.touch.hidden = true;
    else if (this.el.hud.classList.contains('on')) this.el.touch.hidden = false;
    this.updateHint();
  }

  updateHint() {
    this.$('controls-hint').textContent = this.touchMode
      ? 'Tap the left or right side to change lane · NOS for nitro'
      : 'A/D or ←/→ steer · W boost · S brake · Space nitro · P pause';
    this.setText('hud-nitro-key', this.touchMode ? '' : 'Space');
  }

  toast(msg) {
    const t = this.el.toast;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
  }

  countdown(label) {
    const el = this.el.countdown;
    el.textContent = label;
    el.classList.remove('show', 'go');
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('show');
    if (label === 'GO!') el.classList.add('go');
  }

  comboBump() {
    const m = this.el.mult;
    m.classList.remove('bump');
    void m.offsetWidth;
    m.classList.add('bump');
  }

  get dialogOpen() {
    return !this.el.dialog.hidden;
  }

  confirm(text, okLabel = 'OK') {
    this.$('dialog-text').textContent = text;
    this.$('dialog-ok').textContent = okLabel;
    this.el.dialog.hidden = false;
    setTimeout(() => this.$('dialog-cancel').focus({ preventScroll: true }), 30);
    return new Promise((resolve) => { this.dialogResolve = resolve; });
  }

  closeDialog(result) {
    this.el.dialog.hidden = true;
    const r = this.dialogResolve;
    this.dialogResolve = null;
    if (r) r(result);
  }

  // ------------------------------------------------------------ input
  onClick(e) {
    if (e.target.closest('#dialog-ok')) { this.sound.play('click'); this.closeDialog(true); return; }
    if (e.target.closest('#dialog-cancel')) { this.sound.play('click'); this.closeDialog(false); return; }
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    const a = el.dataset.action;
    this.sound.unlock();
    this.sound.play('click');
    switch (a) {
      case 'play': this.h.play(this.mode); break;
      case 'mode-prev': this.cycleMode(-1); break;
      case 'mode-next': this.cycleMode(1); break;
      case 'garage': this.show('garage'); break;
      case 'settings': this.show('settings'); break;
      case 'back': this.show('menu'); break;
      case 'pause': this.h.pause(); break;
      case 'resume': this.h.resume(); break;
      case 'restart': this.h.restart(); break;
      case 'menu': this.h.menu(); break;
      case 'car-pick': this.viewCar = el.dataset.id; this.viewPaint = this.store.paintOf(this.viewCar); this.renderGarage(); break;
      case 'paint': this.pickPaint(+el.dataset.idx); break;
      case 'car-action': this.carAction(); break;
      case 'set': this.changeSetting(el.dataset.key, el.dataset.val); break;
      case 'reset': this.resetProgress(); break;
      default: break;
    }
  }

  /** Keyboard actions while not driving. Returns true if handled. */
  handleKey(a) {
    if (this.dialogOpen) {
      if (a === 'pause') this.closeDialog(false);
      return true;
    }
    if (this.screen === 'menu') {
      if (a === 'left') this.cycleMode(-1);
      else if (a === 'right') this.cycleMode(1);
      else if (a === 'confirm') this.h.play(this.mode);
      else return false;
      return true;
    }
    if (this.screen === 'garage') {
      if (a === 'pause') this.show('menu');
      else if (a === 'left' || a === 'right') {
        const i = CARS.findIndex((c) => c.id === this.viewCar);
        const n = CARS[(i + (a === 'left' ? -1 : 1) + CARS.length) % CARS.length];
        this.viewCar = n.id;
        this.viewPaint = this.store.paintOf(n.id);
        this.renderGarage();
      } else return false;
      return true;
    }
    if (this.screen === 'settings' && a === 'pause') {
      this.show('menu');
      return true;
    }
    return false;
  }

  cycleMode(dir) {
    this.modeIdx = (this.modeIdx + dir + MODE_ORDER.length) % MODE_ORDER.length;
    this.store.setMode(this.mode);
    this.renderMenu();
  }

  // ------------------------------------------------------------ menu
  renderMenu() {
    const m = MODES[this.mode];
    this.setText('mode-name', m.name);
    this.setText('mode-tag', m.tag);
    this.setText('mode-desc', m.desc);
    this.setText('mode-best', formatInt(this.store.data.best[m.id] || 0));
    this.$('mode-dots').innerHTML = MODE_ORDER.map((id, i) => `<i class="${i === this.modeIdx ? 'on' : ''}"></i>`).join('');
    this.setCoins();
  }

  // ------------------------------------------------------------ HUD
  updateHUD(game) {
    const run = game.run;
    if (!run) return;
    const p = game.player;
    const best = this.store.data.best[run.mode] || 0;
    this.setText('hud-score', formatInt(run.score));
    this.setText('hud-best', formatInt(Math.max(best, run.score)));
    this.setText('hud-speed', Math.round(p.speed));
    this.setText('hud-dist', (run.distance / 1000).toFixed(2));

    const comboOn = run.combo > 0;
    this.el.combo.classList.toggle('on', comboOn);
    if (comboOn) {
      this.setText('hud-mult', `x${run.mult.toFixed(1)}`);
      this.setText('hud-combo-count', `Combo ${run.combo}`);
      this.el.comboBar.style.transform = `scaleX(${Math.max(0, run.comboTimer / COMBO.window).toFixed(3)})`;
    }
    this.setText('hud-passes', `${run.overtakes} passed`);

    this.el.nitroFill.style.width = `${p.nitro.toFixed(1)}%`;
    const ready = p.nitro >= NITRO.min && !p.nitroActive;
    this.el.nitro.classList.toggle('ready', ready);
    this.el.nitro.classList.toggle('active', p.nitroActive);
    if (this.el.nitroBtn && this.touchMode) {
      this.el.nitroBtn.classList.toggle('ready', ready);
      this.el.nitroBtn.classList.toggle('active', p.nitroActive);
      const f = Math.round(p.nitro);
      if (f !== this.lastFill) {
        this.lastFill = f;
        this.el.nitroBtn.style.setProperty('--fill', `${f}%`);
      }
    }

    if (game.mode.timeLimit) {
      this.setText('hud-timer', formatTime(run.timeLeft));
      this.el.timer.classList.toggle('low', run.timeLeft <= 10);
    }
  }

  // ------------------------------------------------------------ game over
  showGameOver(r, banked) {
    const panel = document.querySelector('.over-panel');
    panel.classList.toggle('time', r.reason === 'time');
    this.$('over-title').textContent = r.reason === 'time' ? 'Time up!' : 'Wrecked!';
    this.$('over-mode').textContent = `${r.modeName} · ${formatTime(r.time)}`;
    this.$('over-score').textContent = formatInt(r.score);
    this.$('over-newbest').hidden = !banked.newBest || r.score <= 0;
    this.$('over-best').textContent = formatInt(this.store.data.best[r.mode]);
    this.$('over-overtakes').textContent = formatInt(r.overtakes);
    this.$('over-near').textContent = formatInt(r.nearMisses);
    this.$('over-perfect').textContent = formatInt(r.perfects);
    this.$('over-distance').textContent = `${(r.distance / 1000).toFixed(2)} km`;
    this.$('over-combo').textContent = formatInt(r.maxCombo);
    this.$('over-coins').textContent = formatInt(banked.coinsEarned);
    const affordable = CARS.find((c) => !this.store.owns(c.id) && c.price <= this.store.data.coins);
    this.$('over-unlock').textContent = affordable ? `You can afford the ${affordable.name} in the garage!` : '';
    this.setCoins();
    this.show('over');
  }

  // ------------------------------------------------------------ garage
  renderGarage() {
    const st = this.store;
    const car = carById(this.viewCar);
    const owned = st.owns(car.id);
    const selected = st.data.selectedCar === car.id;
    this.setCoins();
    this.$('car-name').textContent = car.name;
    this.$('car-status').textContent = owned ? (selected ? 'In use' : 'Owned') : `Locked · ${formatInt(car.price)} coins`;
    this.$('car-blurb').textContent = car.blurb;
    this.$('car-paints').innerHTML = car.paints
      .map((c, i) => `<button class="swatch${i === this.viewPaint ? ' on' : ''}" data-action="paint" data-idx="${i}" style="background:${c}" aria-label="Paint ${i + 1}" aria-pressed="${i === this.viewPaint}"></button>`)
      .join('');
    const btn = this.$('car-action');
    btn.disabled = false;
    btn.classList.add('primary');
    if (owned && selected) {
      btn.textContent = 'Selected';
      btn.disabled = true;
    } else if (owned) btn.textContent = 'Select';
    else if (st.data.coins >= car.price) btn.textContent = `Buy · ${formatInt(car.price)}`;
    else {
      btn.textContent = `Need ${formatInt(car.price)}`;
      btn.disabled = true;
    }

    const grid = this.$('car-grid');
    grid.innerHTML = CARS.map((c) => {
      const own = st.owns(c.id);
      const afford = !own && st.data.coins >= c.price;
      const price = own ? (st.data.selectedCar === c.id ? 'In use' : 'Owned') : `<i class="coin-ico"></i>${formatInt(c.price)}`;
      return `<button class="car-card${own ? '' : ' locked'}${c.id === this.viewCar ? ' viewing' : ''}" data-action="car-pick" data-id="${c.id}" aria-label="${c.name}">
        ${st.data.selectedCar === c.id ? '<span class="sel">Use</span>' : ''}
        <canvas width="32" height="56" data-car="${c.id}"></canvas>
        <span class="nm">${c.name}</span><span class="pr${afford ? ' afford' : ''}">${price}</span></button>`;
    }).join('');
    grid.querySelectorAll('canvas[data-car]').forEach((cv) => {
      const id = cv.dataset.car;
      this.sprites.drawPreview(cv, id, st.paintOf(id), 2);
    });
    this.previewFrame = -1;
    this.drawPreview(0);
  }

  drawPreview(frame) {
    this.sprites.drawPreview(this.el.preview, this.viewCar, this.viewPaint, 5, frame);
  }

  pickPaint(idx) {
    this.viewPaint = idx;
    if (this.store.owns(this.viewCar)) this.store.setPaint(this.viewCar, idx);
    this.renderGarage();
  }

  async carAction() {
    const st = this.store;
    const car = carById(this.viewCar);
    if (st.owns(car.id)) {
      st.select(car.id);
      st.setPaint(car.id, this.viewPaint);
      this.toast(`${car.name} selected`);
      this.renderGarage();
      return;
    }
    if (st.data.coins < car.price) return;
    const ok = await this.confirm(`Buy ${car.name} for ${formatInt(car.price)} coins?`, 'Buy');
    if (!ok) return;
    const res = st.buy(car.id);
    if (res.ok) {
      st.setPaint(car.id, this.viewPaint);
      this.sound.play('buy');
      this.toast(`${car.name} unlocked!`);
    }
    this.renderGarage();
  }

  /** Animates the garage preview (police lights). Called every frame. */
  tick(now) {
    if (this.screen !== 'garage') return;
    const car = carById(this.viewCar);
    if (car.extra !== 'police') return;
    const f = Math.floor(now / 160) % 2;
    if (f !== this.previewFrame) {
      this.previewFrame = f;
      this.drawPreview(f);
    }
  }

  // ------------------------------------------------------------ settings
  renderSettings() {
    const s = this.store.data.settings;
    this.$('settings-list').innerHTML = SETTINGS.map((def) => `
      <div class="setting"><span>${def.label}</span><div class="seg" role="group" aria-label="${def.label}">
        ${def.opts.map(([v, label]) => `<button data-action="set" data-key="${def.key}" data-val="${v}" class="${s[def.key] === v ? 'on' : ''}" aria-pressed="${s[def.key] === v}">${label}</button>`).join('')}
      </div></div>`).join('');
  }

  changeSetting(key, raw) {
    const val = raw === 'true' ? true : raw === 'false' ? false : raw;
    this.store.setSetting(key, val);
    this.renderSettings();
    this.h.settingChanged(key, val);
  }

  async resetProgress() {
    const ok = await this.confirm('Erase all coins, cars and best scores?', 'Erase');
    if (!ok) return;
    this.store.reset();
    this.h.progressReset();
    this.viewCar = 'rookie';
    this.viewPaint = 0;
    this.renderSettings();
    this.renderMenu();
    this.toast('Progress reset');
  }
}
