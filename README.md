# Highway Rush

A retro pixel-art arcade game about overtaking traffic on an endless highway.
Weave between cars, trucks and buses, chain near misses into combos, fire
nitro, and unlock cosmetic cars in the garage.

**Play it: https://realceedc5.github.io/highway-rush/**

![Gameplay](assets/screenshot-desktop.png)

## Play locally

The game uses ES modules, so it has to be served over http (opening
`index.html` straight from disk shows a short notice instead).

```bash
cd highway-rush
python3 -m http.server 8000
# open http://localhost:8000
```

## Deploy to GitHub Pages

1. Create a repository and push the contents of this folder to it
   (`index.html` must be at the repository root).
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick
   `main` and `/ (root)`, then save.
4. After a minute the game is live at `https://<user>.github.io/<repo>/`.

All paths are relative and there is no build step, backend or paid asset.
The only external request is the two Google Fonts (Press Start 2P and VT323);
without them the game falls back to a monospace font.

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Change lane | A / D or ← / → | Tap left or right half, or the arrow buttons |
| Boost (hold) | W or ↑ | — |
| Brake (hold) | S or ↓ | — |
| Nitro | Space | NOS button |
| Pause | P or Esc | II button |
| Mute | M | Settings |

## Rules

* **Distance** scores continuously, multiplied by your speed (150 km/h = x1).
* **Overtake** a car: +50. Every pass builds your **combo**; each 5 adds
  x0.5 to the multiplier, up to x5. Three seconds without a pass resets it.
* **Near miss** (+150): dodge out of a car's lane at the last moment, or cut
  in tight right in front of it. The window scales with closing speed
  (about a fifth of a second before impact).
* **Perfect overtake** (+300): do both on the same car.
* **Nitro** fills slowly on its own and faster with passes and near misses.
  Fire it when the meter is past the mark: +75 km/h and x1.5 on all points.
* **Coins** on the road are worth 5 garage coins each, and every 150 points
  scored adds 1 more.

### Modes

* **Endless**: speed and traffic ramp up over about two and a half minutes,
  then keep creeping up. One crash ends the run.
* **Time Attack**: 90 seconds, starts busier. A crash costs 5 seconds and your
  combo, then you carry on.
* **One Life**: hardcore. Starts fast and dense, nitro recharges slowly,
  score x1.5.

## How the traffic stays fair

Before any car spawns or changes lanes, the game predicts the next few
seconds of traffic (including cars queuing behind slower ones) and runs a
small search over lanes and time: starting from some lane, driving at your
current speed and changing lanes a little slower than your car really can,
is there still a way through? If adding the car would remove the last way
through, it does not spawn. A watchdog re-checks every 0.15 s; if a trap
forms anyway, an offscreen car quietly leaves or a visible one floors it and
pulls away. In headless tests (about five hours of simulated driving across
all modes and difficulty levels, checked four times a second against the real
traffic simulation) a dead end showed up once.

## Project structure

```
index.html          DOM screens, HUD and canvas
src/main.js         entry point and the single requestAnimationFrame loop
src/config.js       every tunable number: speeds, scoring, modes, cars
src/game.js         rules and state machine (no DOM, testable in Node)
src/player.js       player car physics
src/traffic.js      spawning, car-following AI, lane changes, fairness guard
src/effects.js      particles, floating text, speed lines, shake (data only)
src/renderer.js     low-res pixel buffer, day/night lighting, upscaling
src/sprites.js      procedural pixel-art sprites (no image files)
src/scenery.js      deterministic roadside decoration per road chunk
src/input.js        keyboard and touch input
src/audio.js        WebAudio synthesised sound effects and engine
src/ui.js           menus, garage, settings, HUD
src/storage.js      validated LocalStorage save
src/styles.css      UI styling
assets/             screenshots for this README
```

`game.js`, `traffic.js`, `player.js` and `effects.js` never touch the DOM, so
the whole game can be simulated in Node for testing:

```js
import { Game } from './src/game.js';
const g = new Game((event, data) => console.log(event));
g.startRun('endless');
for (let i = 0; i < 600; i++) g.update(1 / 60, [], {});
```

## Tests

```bash
node tests/simulate.mjs            # 3 runs x 300 s per mode
node tests/simulate.mjs 420 6      # longer
```

A planning bot drives the real game code at every difficulty while the test
checks that traffic never overlaps and that a way through always exists.

## Save data

Progress (best scores per mode, coins, unlocked cars, paint choices and
settings) is stored in LocalStorage under `highwayRush.save.v1` and is
validated on load. **Settings → Reset progress** clears it.
