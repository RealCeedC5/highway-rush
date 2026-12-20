// Keyboard and touch input. Listeners are attached exactly once. Discrete
// actions (steer, nitro, pause...) are queued and consumed once per frame;
// held keys (boost, brake) are read as state. Key auto-repeat is ignored so a
// single press can never change two lanes.
const KEYMAP = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'boost', KeyW: 'boost',
  ArrowDown: 'brake', KeyS: 'brake',
  Space: 'nitro',
  Escape: 'pause', KeyP: 'pause',
  Enter: 'confirm',
  KeyR: 'restart',
  KeyM: 'mute',
};

export class Input {
  constructor(root) {
    this.root = root;
    this.queue = [];
    this.held = { boost: false, brake: false };
    this.steering = false; // true while a run is in progress
    this.touchSeen = false;
    this.onTouchSeen = null;

    this._kd = (e) => this.keyDown(e);
    this._ku = (e) => this.keyUp(e);
    this._blur = () => this.releaseAll();
    this._pd = (e) => this.pointerDown(e);
    this._pu = (e) => this.pointerUp(e);
    window.addEventListener('keydown', this._kd);
    window.addEventListener('keyup', this._ku);
    window.addEventListener('blur', this._blur);
    root.addEventListener('pointerdown', this._pd);
    window.addEventListener('pointerup', this._pu);
    window.addEventListener('pointercancel', this._pu);
    this.heldPointers = new Map();
  }

  destroy() {
    window.removeEventListener('keydown', this._kd);
    window.removeEventListener('keyup', this._ku);
    window.removeEventListener('blur', this._blur);
    this.root.removeEventListener('pointerdown', this._pd);
    window.removeEventListener('pointerup', this._pu);
    window.removeEventListener('pointercancel', this._pu);
  }

  releaseAll() {
    this.held.boost = false;
    this.held.brake = false;
    this.heldPointers.clear();
  }

  keyDown(e) {
    const a = KEYMAP[e.code];
    if (!a) return;
    const onControl = e.target && e.target.closest && e.target.closest('button, input, select, a');
    if (a === 'boost' || a === 'brake') {
      this.held[a] = true;
      e.preventDefault();
      if (!e.repeat) this.queue.push(a === 'boost' ? 'up' : 'down');
      return;
    }
    if (a === 'left' || a === 'right' || a === 'nitro') e.preventDefault();
    if (e.repeat) return;
    // In menus, Enter/Space on a focused button should just press that button.
    if (onControl && !this.steering && (a === 'confirm' || a === 'nitro')) return;
    if (a === 'confirm' && this.steering) e.preventDefault();
    this.queue.push(a);
  }

  keyUp(e) {
    const a = KEYMAP[e.code];
    if (a === 'boost' || a === 'brake') this.held[a] = false;
  }

  markTouch() {
    if (!this.touchSeen) {
      this.touchSeen = true;
      if (this.onTouchSeen) this.onTouchSeen();
    }
  }

  pointerDown(e) {
    if (e.pointerType !== 'mouse') this.markTouch();
    const btn = e.target.closest && e.target.closest('[data-input]');
    if (btn) {
      e.preventDefault();
      const a = btn.dataset.input;
      if (a === 'boost' || a === 'brake') {
        this.held[a] = true;
        this.heldPointers.set(e.pointerId, a);
      } else this.queue.push(a);
      return;
    }
    if (!this.steering || e.pointerType === 'mouse') return;
    if (e.target.closest && e.target.closest('button, .plate, .dialog')) return;
    const rect = this.root.getBoundingClientRect();
    this.queue.push(e.clientX - rect.left < rect.width / 2 ? 'left' : 'right');
    e.preventDefault();
  }

  pointerUp(e) {
    const a = this.heldPointers.get(e.pointerId);
    if (a) {
      this.held[a] = false;
      this.heldPointers.delete(e.pointerId);
    }
  }

  consume() {
    if (!this.queue.length) return this.queue;
    const q = this.queue;
    this.queue = [];
    return q;
  }
}
