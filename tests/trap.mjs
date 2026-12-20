// Ground-truth trap check: copies the live traffic, runs the REAL traffic
// simulation forward (no new spawns or new lane-change decisions), records
// exact future positions, then searches lanes x time with forgiving margins.
export async function makeTrap() {
  const { Traffic } = await import(new URL('../src/traffic.js', import.meta.url));
  const { PLAYER, LANES, KMH_TO_PX, laneOfX } = await import(new URL('../src/config.js', import.meta.url));
  return function trapped(game, H = 2.5) {
    const p = game.player;
    const tr = new Traffic();
    tr.vehicles = game.traffic.vehicles.filter(v => !v.crashed).map(v => ({ ...v, lcTimer: 999 }));
    const ghost = { x: -9999, y: p.y, speed: p.speed, targetLane: -1, occupiedLanes: () => new Set() };
    const env = { player: ghost, vp: p.speed, cruise: p.speed, d: game.d, view: game.view, spawning: false, coins: false, laneChanges: true };
    const DT = 1 / 60, steps = Math.ceil(H / DT);
    const frames = [];
    for (let k = 0; k <= steps; k++) {
      frames.push(tr.vehicles.map(v => ({ x: v.x, y: v.y, h: v.h, w: v.w })));
      ghost.y += p.speed * KMH_TO_PX * DT;
      tr.update(DT, env);
    }
    const hit = (L, k) => {
      const py = p.y + p.speed * KMH_TO_PX * k * DT;
      const cx = 9 + 22 * (L + 0.5);
      for (const v of frames[k]) {
        if (Math.abs(v.x - cx) >= (v.w + PLAYER.w) / 2 - 2) continue;
        if (Math.abs(v.y - py) < (PLAYER.h + v.h) / 2 - 2) return true;
      }
      return false;
    };
    const LC = Math.ceil(0.12 / DT);
    let masks = [];
    let m0 = 0; for (let L = 0; L < LANES; L++) if (!hit(L, 0)) m0 |= 1 << L;
    masks.push(m0); if (!m0) return true;
    for (let k = 1; k <= steps; k++) {
      let m = 0;
      for (let L = 0; L < LANES; L++) {
        if (hit(L, k)) continue;
        if (masks[k - 1] & (1 << L)) { m |= 1 << L; continue; }
        if (k < LC) continue;
        for (const S of [L - 1, L + 1]) {
          if (S < 0 || S >= LANES || !(masks[k - LC] & (1 << S))) continue;
          let ok = true;
          for (let j = k - LC; j <= k; j++) {
            // during the move the car straddles both lanes; check the midpoint lane x
            if (hit(S, j) && j < k - LC / 2) { ok = false; break; }
            if (hit(L, j) && j >= k - LC / 2) { ok = false; break; }
          }
          if (ok) { m |= 1 << L; break; }
        }
      }
      masks.push(m);
      if (!m) return true;
    }
    return false;
  };
}
