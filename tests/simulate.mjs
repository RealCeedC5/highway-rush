// Headless fairness and stability test. Run from the project root:
//   node tests/simulate.mjs [secondsPerRun] [runsPerMode]
// Drives the real game logic with a planning bot (crashes are ignored so the
// run reaches top difficulty) and checks, four times a second, whether any
// lane still offers a way through the next 2.5 s of real traffic simulation.
import { makeBot } from './bot.mjs';
import { makeTrap } from './trap.mjs';

const secs = +(process.argv[2] || 300);
const runs = +(process.argv[3] || 3);
const { Game } = await import(new URL('../src/game.js', import.meta.url));
const C = await import(new URL('../src/config.js', import.meta.url));
const bot = makeBot(C);
const trapped = await makeTrap();

let failures = 0;
for (const mode of C.MODE_ORDER) {
  let checks = 0, traps = 0, overlaps = 0, hits = 0, maxD = 0;
  for (let r = 0; r < runs; r++) {
    const g = new Game(() => {});
    g.crash = (v) => { hits++; v.crashed = true; v.removeT = 0.01; };
    g.setView({ ahead: 244, behind: 56, w: 150, h: 300 });
    g.startRun(mode);
    let t = 0, acc = 0;
    while (t < secs && g.state !== 'over') {
      g.update(1 / 60, g.state === 'running' ? bot(g) : [], {});
      t += 1 / 60;
      acc += 1 / 60;
      const vs = g.traffic.vehicles;
      for (let i = 0; i < vs.length; i++) for (let j = i + 1; j < vs.length; j++) {
        const a = vs[i], b = vs[j];
        if (a.crashed || b.crashed) continue;
        if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 - 0.5 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 - 0.5) overlaps++;
      }
      if (acc >= 0.25 && g.state === 'running') {
        acc = 0;
        checks++;
        if (trapped(g)) traps++;
      }
      maxD = Math.max(maxD, g.d);
    }
  }
  console.log(`${mode.padEnd(10)} checks ${checks}  dead ends ${traps}  traffic overlaps ${overlaps}  bot bumps ${hits}  peak difficulty ${maxD.toFixed(2)}`);
  if (overlaps) failures++;
}
process.exit(failures ? 1 : 0);
