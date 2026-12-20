// Entry point: wires game logic, rendering, input, audio, storage and UI
// together and runs the single requestAnimationFrame loop.
import { Game } from './game.js';
import { Renderer } from './renderer.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Store } from './storage.js';
import { UI } from './ui.js';
import { MODES } from './config.js';
import { clamp } from './utils.js';

const app = document.getElementById('app');
const canvas = document.getElementById('game');

const store = new Store();
const sound = new Sound();
sound.enabled = store.data.settings.sound;
const renderer = new Renderer(canvas);
const input = new Input(app);

// menu | playing | paused | over
let appState = 'menu';
let currentMode = store.data.lastMode;

const game = new Game(onGameEvent);
game.effects.lite = store.data.settings.effects === 'lite';

const ui = new UI({
  store,
  sprites: renderer.sprites,
  sound,
  handlers: {
    play: startRun,
    restart: () => startRun(currentMode),
    menu: toMenu,
    pause,
    resume,
    settingChanged,
    progressReset,
  },
});

// ------------------------------------------------------------------ layout
let resizeQueued = false;
function resize() {
  resizeQueued = false;
  const r = app.getBoundingClientRect();
  game.setView(renderer.resize(r.width, r.height, window.devicePixelRatio || 1, ui.touchMode ? 100 : 0));
}
function queueResize() {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(resize);
}
window.addEventListener('resize', queueResize);
window.addEventListener('orientationchange', queueResize);
if (window.visualViewport) window.visualViewport.addEventListener('resize', queueResize);
resize();

const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
function applyTouch() {
  const t = store.data.settings.touch;
  const on = t === 'on' || (t === 'auto' && (coarse || input.touchSeen));
  if (on !== ui.touchMode) {
    ui.setTouchMode(on);
    resize();
  }
}
input.onTouchSeen = applyTouch;
applyTouch();

// ------------------------------------------------------------------ state changes
function startRun(modeId) {
  if (modeId && MODES[modeId]) currentMode = modeId;
  store.setMode(currentMode);
  sound.unlock();
  game.startRun(currentMode);
  appState = 'playing';
  input.steering = true;
  input.consume();
  ui.show(null);
  ui.showHUD(true, game);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function toMenu() {
  game.startDemo();
  appState = 'menu';
  input.steering = false;
  ui.showHUD(false);
  ui.setMode(currentMode);
  ui.show('menu');
}

function pause() {
  if (appState !== 'playing') return;
  appState = 'paused';
  input.steering = false;
  input.releaseAll();
  ui.show('pause');
}

function resume() {
  if (appState !== 'paused') return;
  appState = 'playing';
  input.steering = true;
  input.consume();
  ui.show(null);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
}

function onGameOver(result) {
  appState = 'over';
  input.steering = false;
  const banked = store.recordRun(result);
  ui.showHUD(false);
  ui.showGameOver(result, banked);
  sound.play(banked.newBest && result.score > 0 ? 'best' : 'over');
}

function settingChanged(key, val) {
  if (key === 'sound') sound.setEnabled(val);
  if (key === 'effects') game.effects.lite = val === 'lite';
  if (key === 'touch') applyTouch();
}

function progressReset() {
  sound.setEnabled(store.data.settings.sound);
  ui.setMode(currentMode);
}

function vibrate(pattern) {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    /* not allowed here */
  }
}

function onGameEvent(type, data) {
  switch (type) {
    case 'lane': sound.play('lane'); break;
    case 'bump': sound.play('bump'); vibrate(8); break;
    case 'overtake': sound.play('overtake'); break;
    case 'near': sound.play('near'); vibrate(15); break;
    case 'perfect': sound.play('perfect'); vibrate([10, 30, 10]); break;
    case 'combo': sound.play('combo'); ui.comboBump(); break;
    case 'coin': sound.play('coin'); break;
    case 'nitro': sound.play('nitro'); break;
    case 'nitroEmpty': sound.play('nitroEmpty'); break;
    case 'crash': sound.play(data && data.soft ? 'softcrash' : 'crash'); vibrate(data && data.soft ? 60 : 160); break;
    case 'count': sound.play('count'); ui.countdown(String(data.n)); break;
    case 'go': sound.play('go'); ui.countdown('GO!'); break;
    case 'tick': sound.play('tick'); break;
    case 'gameover': if (appState === 'playing') onGameOver(data); break;
    default: break;
  }
}

function handleActions(actions) {
  for (const a of actions) {
    if (a === 'mute') {
      const on = !store.data.settings.sound;
      store.setSetting('sound', on);
      sound.setEnabled(on);
      ui.renderSettings();
      ui.toast(on ? 'Sound on' : 'Sound off');
      continue;
    }
    if (ui.dialogOpen) {
      ui.handleKey(a);
      continue;
    }
    if (appState === 'playing') {
      if (a === 'pause') pause();
      continue;
    }
    if (appState === 'paused') {
      if (a === 'pause' || a === 'confirm') resume();
      else if (a === 'restart') startRun(currentMode);
      continue;
    }
    if (appState === 'over') {
      if (a === 'confirm' || a === 'restart') startRun(currentMode);
      else if (a === 'pause') toMenu();
      continue;
    }
    ui.handleKey(a);
  }
}

// ------------------------------------------------------------------ browser events
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pause();
    sound.suspend();
  } else sound.resume();
});
window.addEventListener('blur', () => pause());
const unlockAudio = () => sound.unlock();
window.addEventListener('pointerdown', unlockAudio, { passive: true });
window.addEventListener('keydown', unlockAudio);

// Keep the chosen mode across a live reload of this page (claude.ai hosting); harmless elsewhere.
try {
  const hot = window.claude && window.claude.hot;
  if (hot) {
    hot.snapshot(() => ({ mode: currentMode }));
    const boot = (d) => {
      if (d && MODES[d.mode]) {
        currentMode = d.mode;
        ui.setMode(currentMode);
      }
    };
    if (hot.ready) hot.ready(boot);
    else boot(hot.data || {});
  }
} catch {
  /* optional */
}

// ------------------------------------------------------------------ main loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (!(dt > 0)) dt = 0;
  if (dt > 0.05) dt = 0.05; // tab switches and hiccups never teleport the car

  const actions = input.consume();
  handleActions(actions);
  if (appState !== 'paused') game.update(dt, appState === 'playing' ? actions : [], input.held);

  const s = store.data.settings;
  const carId = store.data.selectedCar;
  renderer.render(game, {
    shake: s.shake && appState !== 'paused',
    timeOfDay: s.time,
    carId,
    paint: store.paintOf(carId),
  });
  if (appState === 'playing' || appState === 'paused') ui.updateHUD(game);
  const p = game.player;
  sound.setEngine(appState === 'playing' && !p.crashed && game.state === 'running', clamp((p.speed - 80) / 240, 0, 1), p.nitroActive);
  ui.tick(now);
}
requestAnimationFrame(frame);

// Exposed for automated tests and the curious.
window.__highwayRush = { game, store, ui, renderer, get state() { return appState; } };
