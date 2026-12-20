// Procedural pixel art. Every sprite is drawn pixel by pixel at 1 art-pixel
// resolution into small offscreen canvases, then scaled up with nearest
// neighbour by the renderer. No image files needed.
import {
  BIOMES, LANES, LANE_W, SHOULDER, RAIL, ROAD_W, CHUNK, carById,
} from './config.js';
import { mulberry32 } from './utils.js';

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  let r = n >> 16;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt >= 0) {
    r += (255 - r) * amt;
    g += (255 - g) * amt;
    b += (255 - b) * amt;
  } else {
    r *= 1 + amt;
    g *= 1 + amt;
    b *= 1 + amt;
  }
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}

const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

class Pix {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.c = makeCanvas(w, h);
    this.g = this.c.getContext('2d');
  }
  r(x, y, w, h, col) {
    if (w <= 0 || h <= 0) return;
    this.g.fillStyle = col;
    this.g.fillRect(x, y, w, h);
  }
  p(x, y, col) {
    this.r(x, y, 1, 1, col);
  }
  /** Rect plus its horizontal mirror. */
  m(x, y, w, h, col) {
    this.r(x, y, w, h, col);
    this.r(this.w - x - w, y, w, h, col);
  }
  blob(cx, cy, r, col) {
    this.g.fillStyle = col;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r * r) this.g.fillRect(x, y, 1, 1);
      }
    }
  }
  clear(x, y, w = 1, h = 1) {
    this.g.clearRect(x, y, w, h);
  }
}

// --------------------------------------------------------------- tiny font
// 3x5 glyphs for road signs.
const GLYPHS = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111',
  4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001010010010',
  8: '111101111101111', 9: '111101111001111', E: '111100111100111', X: '101101010101101',
  I: '111010010010111', T: '111010010010010', K: '101110100110101', M: '101111111101101',
};
function text3x5(P, str, x, y, col) {
  for (const ch of str) {
    const g = GLYPHS[ch];
    if (g) for (let i = 0; i < 15; i++) if (g[i] === '1') P.p(x + (i % 3), y + Math.floor(i / 3), col);
    x += 4;
  }
}

// --------------------------------------------------------------- cars
const STYLES = {
  hatch: { ws: 0.3, wsH: 0.17, roofEnd: 0.74, rw: 0.12 },
  sedan: { ws: 0.3, wsH: 0.15, roofEnd: 0.64, rw: 0.11 },
  muscle: { ws: 0.37, wsH: 0.14, roofEnd: 0.66, rw: 0.09 },
  coupe: { ws: 0.39, wsH: 0.15, roofEnd: 0.67, rw: 0.09 },
  rally: { ws: 0.29, wsH: 0.16, roofEnd: 0.72, rw: 0.12 },
  hyper: { ws: 0.4, wsH: 0.14, roofEnd: 0.63, rw: 0.08, narrow: true },
  suv: { ws: 0.24, wsH: 0.13, roofEnd: 0.8, rw: 0.08 },
  sports: { ws: 0.37, wsH: 0.15, roofEnd: 0.63, rw: 0.1, narrow: true },
  small: { ws: 0.27, wsH: 0.19, roofEnd: 0.76, rw: 0.13 },
};

const GLASS = '#1f2b40';
const GLASS_DARK = '#161f30';
const GLASS_HI = '#86acd4';
const TIRE = '#141418';
const TIRE_HI = '#3a3a44';
const HEAD = '#fff4c2';
const TAIL = '#e8343a';

/** spec: { w, h, color, style, extra, frame, roofColor } → canvas */
function drawCar(spec) {
  const { w, h, color } = spec;
  const st = STYLES[spec.style] || STYLES.sedan;
  const P = new Pix(w, h);
  const outline = shade(color, -0.62);
  const dark = shade(color, -0.3);
  const light = shade(color, 0.3);
  const roof = spec.roofColor || shade(color, 0.14);

  // wheels poke out one pixel either side
  const wh = Math.max(4, Math.round(h * 0.17));
  const fa = Math.round(h * 0.15);
  const ra = Math.round(h * 0.69);
  for (const y of [fa, ra]) {
    P.m(0, y, 2, wh, TIRE);
    P.m(0, y + 1, 1, wh - 2, TIRE_HI);
  }

  // body with rounded corners
  const inset = (y) => (y === 0 || y === h - 1 ? 3 : y === 1 || y === h - 2 ? 2 : 1);
  for (let y = 0; y < h; y++) {
    const i = inset(y);
    P.r(i, y, w - 2 * i, 1, color);
  }
  if (spec.extra === 'stripes' || spec.extra === 'rally') {
    const sc = luminance(color) > 0.6 ? '#1d1d24' : '#f2efe6';
    if (spec.extra === 'stripes') {
      P.r(Math.floor(w / 2) - 2, 1, 1, h - 2, sc);
      P.r(Math.floor(w / 2) + 1, 1, 1, h - 2, sc);
    } else {
      P.r(Math.floor(w / 2) - 3, 1, 2, h - 2, sc);
    }
  }
  for (let y = 2; y < h - 2; y++) {
    P.p(2, y, light);
    P.p(w - 3, y, dark);
  }
  for (let y = 0; y < h; y++) {
    const i = inset(y);
    P.p(i, y, outline);
    P.p(w - 1 - i, y, outline);
  }
  P.r(3, 0, w - 6, 1, outline);
  P.r(3, h - 1, w - 6, 1, outline);

  const ws = Math.round(h * st.ws);
  const wsH = Math.max(3, Math.round(h * st.wsH));
  const roofEnd = Math.round(h * st.roofEnd);
  const rw = Math.max(2, Math.round(h * st.rw));
  const ci = st.narrow ? 3 : 2;

  // windscreen, a trapezoid with a glint
  for (let y = ws; y < ws + wsH; y++) {
    const e = y === ws ? 1 : 0;
    P.r(ci + e, y, w - 2 * (ci + e), 1, GLASS);
  }
  P.p(ci + 1, ws + wsH - 2, GLASS_HI);
  P.p(ci + 2, ws + wsH - 3, GLASS_HI);
  // roof
  const roofH = roofEnd - ws - wsH;
  P.r(ci, ws + wsH, w - 2 * ci, roofH, roof);
  P.r(ci, ws + wsH, 1, roofH, shade(roof, 0.18));
  P.r(w - ci - 1, ws + wsH, 1, roofH, shade(roof, -0.12));
  // rear window
  for (let y = roofEnd; y < roofEnd + rw; y++) {
    const e = y === roofEnd + rw - 1 ? 1 : 0;
    P.r(ci + e, y, w - 2 * (ci + e), 1, GLASS_DARK);
  }
  // lights and mirrors
  P.m(3, 1, 2, 1, HEAD);
  P.m(3, h - 2, 2, 1, TAIL);
  P.m(0, ws + 1, 1, 1, dark);

  const cx = Math.floor(w / 2);
  const roofMid = ws + wsH + Math.floor(roofH / 2);
  switch (spec.extra) {
    case 'taxi':
      P.r(cx - 2, ws + wsH + 1, 4, 2, '#fff8d6');
      P.r(cx - 1, ws + wsH + 1, 2, 1, '#b88f1c');
      break;
    case 'police': {
      const on = spec.frame ? 1 : 0;
      const y = ws + wsH + 1;
      P.r(ci, y, cx - ci, 2, on ? '#ff6b6b' : '#a81d1d');
      P.r(cx, y, w - ci - cx, 2, on ? '#2848b8' : '#6b9bff');
      P.r(ci, y, w - 2 * ci, 1, 'rgba(255,255,255,0.25)');
      break;
    }
    case 'rally':
      P.r(cx - 2, roofMid - 2, 4, 4, '#f2efe6');
      P.p(cx - 1, roofMid - 1, '#1d1d24');
      P.p(cx, roofMid - 1, '#1d1d24');
      P.p(cx, roofMid, '#1d1d24');
      P.p(cx - 1, roofMid + 1, '#1d1d24');
      P.m(3, 3, 2, 1, '#1d1d24');
      break;
    case 'spoiler':
    case 'neon':
      P.r(0, h - 3, w, 2, '#18181e');
      P.m(0, h - 4, 1, 3, dark);
      P.m(2, Math.round(h * 0.55), 1, 3, '#0e0e12');
      P.r(cx - 2, 3, 1, 3, shade(color, -0.45));
      P.r(cx + 1, 3, 1, 3, shade(color, -0.45));
      break;
    default:
      break;
  }
  if (spec.style === 'suv') {
    P.r(ci, ws + wsH + 1, 1, roofH - 2, '#c7c9cf');
    P.r(w - ci - 1, ws + wsH + 1, 1, roofH - 2, '#c7c9cf');
  }
  if (spec.style === 'sports') {
    P.r(0, h - 3, w, 1, shade(color, -0.5));
  }
  return P.c;
}

/** Lean a sprite into a lane change by shifting its front rows one pixel. */
function leanSprite(src, dir) {
  const c = makeCanvas(src.width + 2, src.height);
  const g = c.getContext('2d');
  const front = Math.round(src.height * 0.32);
  g.drawImage(src, 0, 0, src.width, front, 1 + dir, 0, src.width, front);
  g.drawImage(src, 0, front, src.width, src.height - front, 1, front, src.width, src.height - front);
  return c;
}

/** Same shape filled with a single colour (for shadows). */
function silhouette(src, color) {
  const c = makeCanvas(src.width, src.height);
  const g = c.getContext('2d');
  g.drawImage(src, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = color;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

// --------------------------------------------------------------- big vehicles
function drawTruck(cab, trailer, stripe) {
  const w = 18;
  const h = 52;
  const P = new Pix(w, h);
  const cabO = shade(cab, -0.6);
  // wheels
  P.m(1, 3, 2, 4, TIRE);
  P.m(0, 37, 2, 5, TIRE);
  P.m(0, 44, 2, 5, TIRE);
  // cab
  for (let y = 0; y < 13; y++) {
    const i = y === 0 ? 4 : y === 1 ? 3 : 2;
    P.r(i, y, w - 2 * i, 1, cab);
    P.p(i, y, cabO);
    P.p(w - 1 - i, y, cabO);
  }
  P.r(4, 0, w - 8, 1, cabO);
  P.r(4, 3, w - 8, 3, GLASS);
  P.r(5, 3, w - 10, 1, '#2c3d58');
  P.p(5, 4, GLASS_HI);
  P.r(3, 7, w - 6, 5, shade(cab, 0.15));
  P.r(4, 8, w - 8, 1, shade(cab, 0.32));
  P.m(1, 4, 1, 2, '#2a2a30'); // mirrors
  P.m(3, 1, 2, 1, HEAD);
  // coupling
  P.r(7, 13, 4, 3, '#232329');
  // trailer box
  const tO = shade(trailer, -0.55);
  P.r(1, 16, w - 2, h - 16, trailer);
  P.r(1, 16, 1, h - 16, tO);
  P.r(w - 2, 16, 1, h - 16, tO);
  P.r(1, 16, w - 2, 1, tO);
  P.r(1, h - 1, w - 2, 1, tO);
  P.r(2, 17, 1, h - 19, shade(trailer, 0.22));
  P.r(w - 3, 17, 1, h - 19, shade(trailer, -0.14));
  for (let y = 22; y < h - 2; y += 6) P.r(3, y, w - 6, 1, shade(trailer, -0.08));
  if (stripe) {
    P.r(5, 19, 2, h - 23, stripe);
    P.r(w - 7, 19, 2, h - 23, stripe);
  }
  P.m(2, h - 2, 2, 1, TAIL);
  return P.c;
}

function drawBus(body, stripe, roofCol) {
  const w = 18;
  const h = 58;
  const P = new Pix(w, h);
  const o = shade(body, -0.6);
  P.m(0, 8, 2, 5, TIRE);
  P.m(0, 44, 2, 5, TIRE);
  for (let y = 0; y < h; y++) {
    const i = y === 0 || y === h - 1 ? 3 : y === 1 || y === h - 2 ? 2 : 1;
    P.r(i, y, w - 2 * i, 1, body);
    P.p(i, y, o);
    P.p(w - 1 - i, y, o);
  }
  P.r(3, 0, w - 6, 1, o);
  P.r(3, h - 1, w - 6, 1, o);
  P.r(3, 2, w - 6, 4, GLASS);
  P.p(4, 3, GLASS_HI);
  P.r(3, 7, w - 6, h - 10, roofCol);
  P.r(3, 7, 1, h - 10, shade(roofCol, 0.15));
  // side windows along both edges
  for (let y = 9; y < h - 5; y += 4) {
    P.r(2, y, 1, 3, GLASS);
    P.r(w - 3, y, 1, 3, GLASS);
  }
  if (stripe) {
    P.r(4, 7, 1, h - 10, stripe);
    P.r(w - 5, 7, 1, h - 10, stripe);
  }
  // roof units
  P.r(6, 14, 6, 7, '#c9ccd3');
  P.r(6, 14, 6, 1, '#e7e9ee');
  P.r(7, 16, 4, 3, '#9a9ea8');
  P.r(6, 36, 6, 6, '#c9ccd3');
  P.r(6, 36, 6, 1, '#e7e9ee');
  P.r(7, 27, 4, 3, shade(roofCol, -0.15));
  P.m(3, 1, 2, 1, HEAD);
  P.m(3, h - 2, 2, 1, TAIL);
  return P.c;
}

// --------------------------------------------------------------- scenery
function treeRound(palette, seed) {
  const rng = mulberry32(seed);
  const P = new Pix(18, 18);
  P.blob(9, 9, 8, palette[0]);
  P.blob(8.2, 8.2, 6.6, palette[1]);
  P.blob(7, 7, 3.6, palette[2]);
  for (let i = 0; i < 10; i++) P.p(3 + Math.floor(rng() * 12), 3 + Math.floor(rng() * 12), palette[0]);
  for (let i = 0; i < 5; i++) P.p(4 + Math.floor(rng() * 7), 4 + Math.floor(rng() * 7), palette[3] || palette[2]);
  return P.c;
}

function treePine(dark, mid, light, snow) {
  const P = new Pix(16, 16);
  const ring = (r, col) => {
    P.g.fillStyle = col;
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const dx = x + 0.5 - 8;
        const dy = y + 0.5 - 8;
        const a = Math.atan2(dy, dx);
        const rr = r * (0.78 + 0.22 * Math.cos(a * 7));
        if (dx * dx + dy * dy <= rr * rr) P.g.fillRect(x, y, 1, 1);
      }
    }
  };
  ring(7.8, dark);
  ring(5.6, mid);
  ring(3.2, light);
  if (snow) {
    ring(2, '#ffffff');
    P.p(5, 5, '#ffffff');
    P.p(10, 4, '#ffffff');
    P.p(4, 9, '#ffffff');
  }
  P.p(8, 8, shade(light, 0.3));
  return P.c;
}

function bush(a, b) {
  const P = new Pix(9, 7);
  P.blob(3, 4, 3, a);
  P.blob(6, 3.5, 3, a);
  P.blob(4, 3, 2, b);
  P.p(6, 2, b);
  return P.c;
}

function rock(seed) {
  const rng = mulberry32(seed);
  const P = new Pix(8, 6);
  P.blob(4, 3.4, 3, '#7d7a80');
  P.blob(3.4, 2.8, 2, '#a3a0a6');
  P.p(2 + Math.floor(rng() * 3), 2, '#c8c5ca');
  P.p(5, 4, '#5f5c63');
  return P.c;
}

function cactus() {
  const P = new Pix(11, 11);
  const g = '#4f9a4a';
  const d = '#3a7a37';
  P.r(4, 1, 3, 9, g);
  P.r(1, 4, 9, 3, g);
  P.r(4, 1, 1, 9, '#6cb867');
  P.r(1, 6, 9, 1, d);
  P.p(5, 0, d);
  P.p(0, 5, d);
  P.p(10, 5, d);
  P.p(5, 10, d);
  for (const [x, y] of [[3, 3], [7, 3], [3, 7], [7, 7], [5, 5]]) P.p(x, y, '#f3e6b0');
  return P.c;
}

function deadBush() {
  const P = new Pix(9, 7);
  const c = '#9a7246';
  const d = '#7a5634';
  P.r(4, 1, 1, 5, c);
  P.p(3, 2, c); P.p(2, 1, c); P.p(5, 3, c); P.p(6, 2, c); P.p(7, 1, d);
  P.p(1, 4, d); P.p(2, 4, c); P.p(3, 5, c); P.p(6, 5, d); P.p(5, 4, c);
  return P.c;
}

function house(roofA, roofB, seed) {
  const rng = mulberry32(seed);
  const P = new Pix(22, 18);
  P.r(1, 1, 20, 16, roofA);
  P.r(1, 9, 20, 8, roofB);
  P.r(1, 8, 20, 1, shade(roofA, 0.25));
  P.r(1, 1, 20, 1, shade(roofA, -0.35));
  P.r(1, 16, 20, 1, shade(roofB, -0.35));
  P.r(1, 1, 1, 16, shade(roofA, -0.4));
  P.r(20, 1, 1, 16, shade(roofB, -0.4));
  for (let x = 3; x < 20; x += 3) P.r(x, 2, 1, 6, shade(roofA, -0.1));
  const cx = 4 + Math.floor(rng() * 12);
  P.r(cx, 3, 3, 3, '#7a4a3a');
  P.r(cx, 3, 3, 1, '#3a2a24');
  return P.c;
}

function snowman() {
  const P = new Pix(9, 13);
  P.blob(4.5, 9, 4, '#ffffff');
  P.blob(4.5, 3.5, 3, '#ffffff');
  P.p(4, 2, '#222');
  P.p(4, 4, '#ff8a2a');
  P.p(5, 4, '#ff8a2a');
  P.r(1, 6, 7, 1, '#d33b3b');
  return P.c;
}

function lampPost(dir) {
  // top-down street light: base on the verge, arm reaching over the shoulder
  const P = new Pix(10, 4);
  const base = dir < 0 ? 0 : 7;
  P.r(base, 1, 3, 3, '#4a4c55');
  P.p(base + 1, 2, '#6d707a');
  const armX = dir < 0 ? 3 : 1;
  P.r(armX, 1, 6, 1, '#5d606a');
  const head = dir < 0 ? 7 : 0;
  P.r(head, 0, 3, 3, '#9ea1aa');
  P.p(head + 1, 1, '#fff2c4');
  return P.c;
}

function signBoard(kind) {
  if (kind === 'speed') {
    const P = new Pix(11, 15);
    P.r(5, 9, 1, 6, '#6b6e77');
    P.blob(5.5, 5.5, 5.5, '#d8343a');
    P.blob(5.5, 5.5, 4.2, '#f5f2ea');
    text3x5(P, '90', 2, 3, '#1d1d24');
    return P.c;
  }
  if (kind === 'exit') {
    const P = new Pix(22, 14);
    P.r(3, 10, 1, 4, '#6b6e77');
    P.r(18, 10, 1, 4, '#6b6e77');
    P.r(0, 0, 22, 11, '#f5f2ea');
    P.r(1, 1, 20, 9, '#1d7a4c');
    text3x5(P, 'EXIT', 3, 3, '#f5f2ea');
    P.p(18, 3, '#f5f2ea');
    P.r(17, 4, 3, 1, '#f5f2ea');
    P.r(18, 5, 1, 3, '#f5f2ea');
    return P.c;
  }
  // distance marker
  const P = new Pix(16, 13);
  P.r(7, 9, 1, 4, '#6b6e77');
  P.r(0, 0, 16, 10, '#f5f2ea');
  P.r(1, 1, 14, 8, '#2457a6');
  text3x5(P, '1KM', 2, 3, '#f5f2ea');
  return P.c;
}

// --------------------------------------------------------------- ground and road
function groundTile(b, seed) {
  const rng = mulberry32(seed);
  const P = new Pix(64, CHUNK);
  P.r(0, 0, 64, CHUNK, b.ground);
  for (let i = 0; i < 170; i++) P.p(Math.floor(rng() * 64), Math.floor(rng() * CHUNK), rng() < 0.55 ? b.dark : b.light);
  for (let i = 0; i < 14; i++) {
    const x = Math.floor(rng() * 62);
    const y = 1 + Math.floor(rng() * (CHUNK - 2));
    P.p(x, y, b.dark);
    P.p(x + 1, y - 1, b.dark);
    P.p(x + 2, y, b.dark);
  }
  for (let i = 0; i < 9; i++) P.p(Math.floor(rng() * 64), Math.floor(rng() * CHUNK), b.accents[Math.floor(rng() * b.accents.length)]);
  return P.c;
}

/** Tile whose upper part is biome `top` dithering into biome `bottom`. */
function transitionTile(top, bottom, seed) {
  const rng = mulberry32(seed);
  const c = makeCanvas(64, CHUNK);
  const g = c.getContext('2d');
  g.drawImage(groundTile(top, seed), 0, 0);
  const lower = groundTile(bottom, seed + 7);
  for (let y = 0; y < CHUNK; y++) {
    const t = y / (CHUNK - 1); // 0 top → 1 bottom
    for (let x = 0; x < 64; x++) {
      const bayer = ((x & 1) * 2 + (y & 1) * 3 + ((x >> 1) & 1)) / 6;
      if (t * 1.1 - 0.05 + (rng() - 0.5) * 0.12 > bayer) g.drawImage(lower, x, y, 1, 1, x, y, 1, 1);
    }
  }
  return c;
}

function roadTile() {
  const rng = mulberry32(99);
  const W = ROAD_W + RAIL * 2;
  const P = new Pix(W, CHUNK);
  const ox = RAIL;
  // guard rails
  for (const x of [1, W - 3]) {
    P.r(x, 0, 2, CHUNK, '#a9acb5');
    P.r(x, 0, 1, CHUNK, '#d4d6dc');
    for (let y = 2; y < CHUNK; y += 12) P.r(x, y, 2, 2, '#5b5e67');
  }
  // shoulders and lanes
  P.r(ox, 0, ROAD_W, CHUNK, '#3a3c46');
  P.r(ox + SHOULDER, 0, LANES * LANE_W, CHUNK, '#2c2e37');
  for (let i = 0; i < 260; i++) {
    const x = ox + Math.floor(rng() * ROAD_W);
    const y = Math.floor(rng() * CHUNK);
    P.p(x, y, rng() < 0.5 ? '#25272f' : '#363844');
  }
  // tyre wear: slightly darker strip in each lane
  for (let l = 0; l < LANES; l++) {
    const lx = ox + SHOULDER + l * LANE_W;
    P.r(lx + 5, 0, 3, CHUNK, 'rgba(0,0,0,0.07)');
    P.r(lx + LANE_W - 8, 0, 3, CHUNK, 'rgba(0,0,0,0.07)');
  }
  // rumble strips
  for (let y = 0; y < CHUNK; y += 12) {
    P.r(ox, y, 3, 6, '#d9433b');
    P.r(ox, y + 6, 3, 6, '#ece7da');
    P.r(ox + ROAD_W - 3, y, 3, 6, '#d9433b');
    P.r(ox + ROAD_W - 3, y + 6, 3, 6, '#ece7da');
  }
  // edge lines: yellow left, white right
  P.r(ox + SHOULDER - 2, 0, 2, CHUNK, '#f1c84b');
  P.r(ox + SHOULDER + LANES * LANE_W, 0, 2, CHUNK, '#ece7da');
  // lane dashes (period 24 divides the tile, so it scrolls seamlessly)
  for (let k = 1; k < LANES; k++) {
    const x = ox + SHOULDER + k * LANE_W - 1;
    for (let y = 0; y < CHUNK; y += 24) P.r(x, y, 2, 12, '#ece7da');
  }
  return P.c;
}

function coinFrames() {
  const frames = [];
  const widths = [7, 5, 3, 1];
  for (const fw of widths) {
    const P = new Pix(7, 7);
    const x0 = Math.floor((7 - fw) / 2);
    if (fw === 1) {
      P.r(3, 0, 1, 7, '#c9971c');
    } else {
      for (let y = 0; y < 7; y++) {
        const inset = y === 0 || y === 6 ? 1 : 0;
        P.r(x0 + inset, y, fw - inset * 2, 1, '#f6c945');
      }
      P.r(x0, 2, 1, 3, '#c9971c');
      P.r(x0 + fw - 1, 2, 1, 3, '#c9971c');
      if (fw >= 5) {
        P.r(3, 2, 1, 3, '#c9971c');
        P.p(x0 + 1, 1, '#fff3b0');
      }
    }
    frames.push(P.c);
  }
  return frames;
}

// --------------------------------------------------------------- lights
function radialSprite(size, color, inner = 0) {
  const c = makeCanvas(size, size);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, inner, size / 2, size / 2, size / 2);
  grd.addColorStop(0, color);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

function coneSprite(w, h, color) {
  const c = makeCanvas(w, h);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, h, 0, 0);
  grd.addColorStop(0, color);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.beginPath();
  g.moveTo(w / 2 - 3, h);
  g.lineTo(w / 2 + 3, h);
  g.lineTo(w, 0);
  g.lineTo(0, 0);
  g.closePath();
  g.fill();
  return c;
}

// --------------------------------------------------------------- bank
const TRAFFIC_COLORS = {
  small: ['#d94a3d', '#3f7fd9', '#e8c33a', '#5fb85a', '#e8e6df', '#8a5cc9', '#f08c3a', '#45b3b3'],
  sports: ['#ff3355', '#ffcc00', '#22c3de', '#9bd13a', '#f97316', '#f2f2f2'],
  suv: ['#34465a', '#7a1f2b', '#e5e3dc', '#4b6b3a', '#1f4f8a', '#9a7b4f'],
};
const TRUCKS = [
  ['#c9342c', '#ece9e2', '#c9342c'], ['#2858b8', '#d9dde4', null], ['#f2f0ea', '#e8a33a', '#8a4b12'],
  ['#2f8a4a', '#ece9e2', '#2f8a4a'], ['#e07a1f', '#5b6170', '#f2c14b'], ['#1d1d24', '#b52d4b', '#f2efe6'],
];
const BUSES = [['#f2b632', '#1d1d24', '#f2b632'], ['#eceae4', '#d8343a', '#eceae4'], ['#2c6fd1', '#f2efe6', '#3b80e0']];

export class SpriteBank {
  constructor() {
    this.cache = new Map();
    this.traffic = {};
    for (const [type, colors] of Object.entries(TRAFFIC_COLORS)) {
      const T = type === 'small' ? { w: 14, h: 22 } : type === 'sports' ? { w: 14, h: 25 } : { w: 16, h: 28 };
      this.traffic[type] = colors.map((color) => {
        const img = drawCar({ w: T.w, h: T.h, color, style: type });
        return { img, shadow: silhouette(img, 'rgba(0,0,0,0.3)'), lean: [leanSprite(img, -1), leanSprite(img, 1)] };
      });
    }
    this.traffic.truck = TRUCKS.map(([c, t, s]) => {
      const img = drawTruck(c, t, s);
      return { img, shadow: silhouette(img, 'rgba(0,0,0,0.3)') };
    });
    this.traffic.bus = BUSES.map(([b, s, r]) => {
      const img = drawBus(b, s, r);
      return { img, shadow: silhouette(img, 'rgba(0,0,0,0.3)') };
    });

    this.road = roadTile();
    this.ground = BIOMES.map((b, i) => groundTile(b, 1000 + i * 31));
    this.transition = BIOMES.map((b, i) => transitionTile(BIOMES[(i + 1) % BIOMES.length], b, 2000 + i * 17));
    this.coins = coinFrames();
    this.coinShadow = silhouette(this.coins[0], 'rgba(0,0,0,0.3)');

    const D = {};
    D.tree = [0, 1, 2].map((i) => treeRound([['#2f6b34', '#3f8a3f', '#5aa84f', '#7cc46a'], ['#2a6040', '#3a7d4e', '#56a065'], ['#3a6b2a', '#4f8a33', '#6faa45']][i], 10 + i));
    D.autumnTree = [0, 1, 2].map((i) => treeRound([['#9a3a1f', '#c8462e', '#e8763f'], ['#a8641a', '#e08a2c', '#f3b04a'], ['#9a7a1a', '#d9b02e', '#f0d35a']][i], 20 + i));
    D.pine = [treePine('#1f4a30', '#2f6b3a', '#3f8448'), treePine('#234a2a', '#335f36', '#4a7a42')];
    D.snowPine = [treePine('#24483e', '#2e5a46', '#d8e6ef', true), treePine('#203f38', '#2b5245', '#eef4f8', true)];
    D.bush = [bush('#3c7d38', '#57a04c'), bush('#4a8a3a', '#68b050')];
    D.rock = [rock(1), rock(2), rock(3)];
    D.cactus = [cactus()];
    D.deadBush = [deadBush()];
    D.house = [house('#b8453a', '#8f3129', 5), house('#4a5a7a', '#36435e', 6), house('#8a6a4a', '#6a4f36', 7)];
    D.snowman = [snowman()];
    D.lampL = [lampPost(-1)];
    D.lampR = [lampPost(1)];
    D.sign = [signBoard('speed'), signBoard('exit'), signBoard('km')];
    this.decor = {};
    for (const [k, arr] of Object.entries(D)) {
      this.decor[k] = arr.map((img) => ({ img, shadow: silhouette(img, 'rgba(0,0,0,0.22)') }));
    }

    this.glow = radialSprite(32, 'rgba(255,255,255,0.9)');
    this.warmGlow = radialSprite(64, 'rgba(255,214,140,0.55)');
    this.redGlow = radialSprite(12, 'rgba(255,60,60,0.85)');
    this.orangeGlow = radialSprite(10, 'rgba(255,170,40,0.9)');
    this.cone = coneSprite(30, 70, 'rgba(255,244,200,0.55)');
    this.bigCone = coneSprite(40, 96, 'rgba(255,248,215,0.7)');
    this.neonGlow = {};
  }

  /** Player car sprite for a car id + paint index. lean: -1/0/1, frame for lightbars. */
  player(carId, paint, lean = 0, frame = 0) {
    const car = carById(carId);
    const pi = Math.max(0, Math.min(car.paints.length - 1, paint | 0));
    const f = car.extra === 'police' ? frame & 1 : 0;
    const key = `${car.id}:${pi}:${lean}:${f}`;
    let s = this.cache.get(key);
    if (!s) {
      const color = car.paints[pi];
      const roofColor = car.extra === 'police' && pi === 0 ? '#efece3' : null;
      const base = drawCar({ w: 14, h: 26, color, style: car.style, extra: car.extra, frame: f, roofColor });
      const img = lean ? leanSprite(base, lean) : base;
      s = { img, shadow: silhouette(img, 'rgba(0,0,0,0.3)'), ox: lean ? -1 : 0 };
      this.cache.set(key, s);
    }
    return s;
  }

  neon(color) {
    if (!this.neonGlow[color]) this.neonGlow[color] = radialSprite(40, color);
    return this.neonGlow[color];
  }

  /** Draw a car big into a canvas (garage previews). */
  drawPreview(canvas, carId, paint, scale, frame = 0) {
    const g = canvas.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, canvas.width, canvas.height);
    const s = this.player(carId, paint, 0, frame);
    const w = s.img.width * scale;
    const h = s.img.height * scale;
    const x = Math.round((canvas.width - w) / 2);
    const y = Math.round((canvas.height - h) / 2);
    g.drawImage(s.shadow, x + scale * 2, y + scale * 2, w, h);
    g.drawImage(s.img, x, y, w, h);
  }
}
