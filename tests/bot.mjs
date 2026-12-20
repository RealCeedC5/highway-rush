// A planning bot: picks the reachable lane with the longest time-to-impact.
export function makeBot({ PLAYER, LANES, laneCenter, KMH_TO_PX }) {
  return function bot(game) {
    const p = game.player, vs = game.traffic.vehicles;
    if (p.moving) return [];
    const LC = 1 / 190 * 22 + 0.02; // seconds per lane change
    const relAt = (v, t) => v.y - p.y + (v.speed - p.speed) * KMH_TO_PX * t;
    const inLane = (v, L) => v.lane === L || ((v.changing || v.signal) && v.targetLane === L);
    const blockedAlongside = (L, t0, t1) => {
      for (const v of vs) {
        if (v.crashed || !inLane(v, L)) continue;
        for (let t = t0; t <= t1 + 1e-6; t += 0.03) {
          const rel = relAt(v, t);
          if (Math.abs(rel) < (PLAYER.h + v.h) / 2 + 3) return true;
        }
      }
      return false;
    };
    const tti = (L, t0) => {
      let best = 9;
      for (const v of vs) {
        if (v.crashed || !inLane(v, L)) continue;
        const rel = relAt(v, t0);
        const gap = rel - (PLAYER.h + v.h) / 2;
        if (gap < -2) continue; // behind/alongside handled elsewhere
        const closing = (p.speed - v.speed) * KMH_TO_PX;
        if (closing <= 0) continue;
        best = Math.min(best, t0 + gap / closing);
      }
      return best;
    };
    const cur = p.targetLane;
    const curT = tti(cur, 0);
    let bestL = cur, bestS = curT;
    for (let L = 0; L < LANES; L++) {
      if (L === cur) continue;
      const dir = Math.sign(L - cur); let ok = true; let t = 0;
      for (let k = cur + dir; ; k += dir) {
        if (blockedAlongside(k, t, t + LC)) { ok = false; break; }
        t += LC;
        if (k === L) break;
      }
      if (!ok) continue;
      const s = tti(L, t) - 0.02 * Math.abs(L - cur);
      if (s > bestS + 0.15) { bestS = s; bestL = L; }
    }
    if (curT > 1.4 && bestS < curT + 1) return [];
    if (bestL !== cur) return [bestL < cur ? 'left' : 'right'];
    return [];
  };
}
