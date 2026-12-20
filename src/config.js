// All tunable numbers live here. Units: art pixels (px), km/h, seconds.
import { clamp, lerp } from './utils.js';

// ---- Road geometry -------------------------------------------------------
export const LANES = 4;
export const LANE_W = 22;
export const SHOULDER = 9;
export const RAIL = 5; // guard-rail strip drawn outside each shoulder
export const ROAD_W = LANES * LANE_W + SHOULDER * 2; // 106
export const laneCenter = (i) => SHOULDER + LANE_W * (i + 0.5);
export const laneOfX = (x) => clamp(Math.floor((x - SHOULDER) / LANE_W), 0, LANES - 1);

// ---- World scale ---------------------------------------------------------
export const KMH_TO_PX = 1.5; // 1 km/h moves 1.5 art px per second
export const PX_TO_M = 1 / (3.6 * KMH_TO_PX);
export const CHUNK = 48; // world strip height used for tiles and scenery
export const VIEW_TARGET_H = 300; // art px of road visible vertically
export const VIEW_MIN_W = 150; // art px that must fit horizontally
export const PLAYER_FROM_BOTTOM = 56; // player centre, art px above bottom edge

// ---- Player --------------------------------------------------------------
export const PLAYER = {
  w: 14,
  h: 26,
  lateral: 190, // px/s sideways during a lane change (~0.12 s per lane)
  accel: 70, // km/h per second
  launchAccel: 160,
  nitroAccel: 230,
  decel: 170,
  boostFactor: 1.15,
  brakeFactor: 0.6,
};

export const NITRO = { min: 30, drain: 34, passive: 4, kmh: 75, overtake: 5, near: 14, perfect: 22 };
export const COMBO = { window: 3.2, step: 5, maxMult: 5 };
export const SCORE = { perMeter: 1, overtake: 50, near: 150, perfect: 300, coin: 25 };
export const COIN_VALUE = 5; // garage coins per collected road coin
export const SCORE_PER_COIN = 150; // plus 1 garage coin per 150 points
// A near miss: very close side-by-side, or within NEAR.time seconds of a rear impact.
export const NEAR = { lateral: 4, time: 0.22, minPx: 10, cutWindow: 0.7 };

// ---- Traffic -------------------------------------------------------------
export const VEHICLES = {
  small: { id: 'small', w: 14, h: 22, speed: [74, 92] },
  sports: { id: 'sports', w: 14, h: 25, speed: [104, 126] },
  suv: { id: 'suv', w: 16, h: 28, speed: [82, 100] },
  truck: { id: 'truck', w: 18, h: 52, speed: [62, 76] },
  bus: { id: 'bus', w: 18, h: 58, speed: [66, 80] },
};

export function vehicleWeights(d) {
  const k = clamp(d, 0, 1.3);
  return [
    ['small', 0.36 - 0.08 * k],
    ['sports', 0.12 + 0.06 * k],
    ['suv', 0.26],
    ['truck', 0.14 + 0.05 * k],
    ['bus', 0.08 + 0.05 * k],
  ];
}

// Difficulty d runs 0 → 1 over a mode's ramp, then creeps toward 1.35.
export const cruiseSpeed = (d) => 140 + 95 * Math.min(d, 1) + 45 * Math.max(0, d - 1);
export const trafficFactor = (d) => 1 + 0.28 * Math.min(d, 1.35);
export const targetTraffic = (d) => 3 + 6 * Math.min(d, 1) + 3 * Math.max(0, d - 1);
export const spawnInterval = (d) => Math.max(0.28, lerp(1.15, 0.36, Math.min(d, 1)) - 0.1 * Math.max(0, d - 1));
export const laneChangeChance = (d) => (d < 0.3 ? 0 : Math.min(0.5, (d - 0.3) * 0.65));
export const patternChance = (d) => (d < 0.35 ? 0 : Math.min(0.45, (d - 0.35) * 0.6));

// ---- Modes ---------------------------------------------------------------
export const MODES = {
  endless: {
    id: 'endless',
    name: 'Endless',
    tag: 'Classic',
    desc: 'Survive as long as you can. Speed and traffic keep rising. One crash ends the run.',
    startDifficulty: 0,
    ramp: 150,
    timeLimit: 0,
    scoreMult: 1,
    crashPenalty: 0,
    nitroRate: 1,
  },
  timeattack: {
    id: 'timeattack',
    name: 'Time Attack',
    tag: '90 seconds',
    desc: 'Score as much as you can in 90 seconds. A crash costs 5 seconds and your combo.',
    startDifficulty: 0.3,
    ramp: 80,
    timeLimit: 90,
    scoreMult: 1,
    crashPenalty: 5,
    nitroRate: 1.3,
  },
  onelife: {
    id: 'onelife',
    name: 'One Life',
    tag: 'Hardcore',
    desc: 'Starts fast with dense traffic and slow nitro. No second chances. Score x1.5.',
    startDifficulty: 0.5,
    ramp: 110,
    timeLimit: 0,
    scoreMult: 1.5,
    crashPenalty: 0,
    nitroRate: 0.6,
  },
};
export const MODE_ORDER = ['endless', 'timeattack', 'onelife'];

export function difficultyAt(mode, t) {
  const s = mode.startDifficulty;
  const ramp = s + (1 - s) * clamp(t / mode.ramp, 0, 1);
  return Math.min(1.35, ramp + Math.max(0, t - mode.ramp) / 500);
}

// ---- Garage (cosmetic only: every car drives identically) ----------------
export const CARS = [
  {
    id: 'rookie', name: 'Rookie', price: 0, style: 'hatch',
    paints: ['#e2433a', '#3a7be2', '#efece3'], flame: ['#ff9d2e', '#ffe36b'],
    blurb: 'Plucky little hatchback. Everybody starts somewhere.',
  },
  {
    id: 'cabbie', name: 'Cabbie', price: 400, style: 'sedan', extra: 'taxi',
    paints: ['#f5c02f', '#2fb36b', '#efece3'], flame: ['#ffb12e', '#fff1a8'],
    blurb: 'Off duty and very late for dinner.',
  },
  {
    id: 'muscle', name: 'Muscle 68', price: 900, style: 'muscle', extra: 'stripes',
    paints: ['#2f5fd0', '#c92c2c', '#26262e'], flame: ['#ff6a2e', '#ffd36b'],
    blurb: 'Twin stripes, big hood, zero subtlety.',
  },
  {
    id: 'coupe', name: 'Coupe GT', price: 1600, style: 'coupe',
    paints: ['#f07a1d', '#18b5a5', '#8f3ad6'], flame: ['#ff8a3d', '#fff0b0'],
    blurb: 'Long nose, short tail, grand touring.',
  },
  {
    id: 'interceptor', name: 'Interceptor', price: 2600, style: 'sedan', extra: 'police',
    paints: ['#1c1d26', '#efece3', '#24407c'], flame: ['#3b6bff', '#ff3b4e'],
    blurb: 'Retired from the force. Lights still work.',
  },
  {
    id: 'rally', name: 'Rally 77', price: 4000, style: 'rally', extra: 'rally',
    paints: ['#1c5fd6', '#efece3', '#d61c4e'], flame: ['#ff5a2e', '#ffe06b'],
    blurb: 'Built for gravel, happy on tarmac.',
  },
  {
    id: 'hyperion', name: 'Hyperion', price: 6500, style: 'hyper', extra: 'spoiler',
    paints: ['#e01f5a', '#86e83b', '#f2cf3b'], flame: ['#38e8ff', '#e9ffff'],
    blurb: 'Carbon wing, mid engine, no cupholders.',
  },
  {
    id: 'midnight', name: 'Midnight', price: 10000, style: 'hyper', extra: 'neon',
    paints: ['#17171f', '#2b1650', '#0d3b30'], neon: ['#3ff2ff', '#ff4fd8', '#7dff6b'],
    flame: ['#ff4fd8', '#ffffff'],
    blurb: 'Glows in the dark. Best enjoyed after sunset.',
  },
];
export const carById = (id) => CARS.find((c) => c.id === id) || CARS[0];

// ---- Scenery -------------------------------------------------------------
export const BIOMES = [
  {
    id: 'meadow', ground: '#5ca84d', dark: '#4c963f', light: '#71bd5b', accents: ['#f2e66b', '#f49ac1', '#ffffff'],
    decor: [['tree', 5], ['bush', 3], ['rock', 1], ['house', 0.5]],
  },
  {
    id: 'autumn', ground: '#76983f', dark: '#638535', light: '#8aab4d', accents: ['#e7a43a', '#d0553a'],
    decor: [['autumnTree', 5], ['pine', 3], ['bush', 2], ['rock', 1], ['house', 0.3]],
  },
  {
    id: 'desert', ground: '#e0b66a', dark: '#cfa35a', light: '#ecc883', accents: ['#b9844b', '#f3d99d'],
    decor: [['cactus', 4], ['rock', 3], ['deadBush', 3]],
  },
  {
    id: 'snow', ground: '#e6edf4', dark: '#cdd8e5', light: '#ffffff', accents: ['#b9c8d8'],
    decor: [['snowPine', 6], ['rock', 1], ['snowman', 0.4]],
  },
];
export const BIOME_LEN = 9600; // world px per biome (~1.8 km)
export const DAY_CYCLE = 90; // seconds: day 35, dusk 10, night 35, dawn 10
