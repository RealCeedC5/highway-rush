// Small math / random helpers shared by every module.

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (lo, hi) => lo + Math.random() * (hi - lo);
export const randInt = (lo, hi) => Math.floor(lo + Math.random() * (hi - lo + 1));
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const smoothstep = (t) => {
  t = clamp(t, 0, 1);
  return t * t * (3 - 2 * t);
};

/** entries: [[value, weight], ...] */
export function weighted(entries, rng = Math.random) {
  let total = 0;
  for (const e of entries) total += Math.max(0, e[1]);
  let r = rng() * total;
  for (const e of entries) {
    r -= Math.max(0, e[1]);
    if (r <= 0) return e[0];
  }
  return entries[entries.length - 1][0];
}

export function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}

/** Deterministic PRNG so roadside scenery is identical every time a chunk is drawn. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const formatInt = (n) => Math.floor(n).toLocaleString('en-US');

export function formatTime(sec) {
  sec = Math.max(0, Math.ceil(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/** Merge overlapping [lo, hi] intervals (input may be unsorted). */
export function mergeIntervals(list) {
  if (list.length < 2) return list.slice();
  const arr = list.slice().sort((a, b) => a[0] - b[0]);
  const out = [[arr[0][0], arr[0][1]]];
  for (let i = 1; i < arr.length; i++) {
    const last = out[out.length - 1];
    if (arr[i][0] <= last[1]) last[1] = Math.max(last[1], arr[i][1]);
    else out.push([arr[i][0], arr[i][1]]);
  }
  return out;
}

/** Intersection of two sorted, merged interval lists. */
export function intersectIntervals(A, B) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < A.length && j < B.length) {
    const lo = Math.max(A[i][0], B[j][0]);
    const hi = Math.min(A[i][1], B[j][1]);
    if (lo < hi) out.push([lo, hi]);
    if (A[i][1] < B[j][1]) i++;
    else j++;
  }
  return out;
}
