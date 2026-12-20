// Deterministic roadside scenery. Each world chunk always produces the same
// trees, rocks and signs, so scenery scrolls consistently and costs nothing to store.
import { BIOMES, BIOME_LEN, CHUNK } from './config.js';
import { mulberry32, weighted } from './utils.js';

export const biomeIndexAt = (worldY) => {
  if (worldY < BIOME_LEN) return 0; // every run starts in the meadow
  return Math.floor(worldY / BIOME_LEN) % BIOMES.length;
};

const SIZES = {
  tree: 18, autumnTree: 18, pine: 16, snowPine: 16, bush: 9, rock: 8, cactus: 11,
  deadBush: 9, house: 22, snowman: 9,
};

const cache = new Map();

/**
 * Items: { kind, side (-1 left / 1 right), dx (px out from the guard rail),
 * y (px into the chunk), v (variant) }.
 */
export function chunkDecor(i) {
  let items = cache.get(i);
  if (items) return items;
  const rng = mulberry32((i * 2654435761) ^ 0x5bd1e995);
  const biome = BIOMES[biomeIndexAt(i * CHUNK)];
  items = [];

  if (i % 5 === 0) {
    items.push({ kind: 'lampL', side: -1, dx: -4, y: 24, v: 0 });
    items.push({ kind: 'lampR', side: 1, dx: -4, y: 24, v: 0 });
  }
  if (((i % 41) + 41) % 41 === 17) items.push({ kind: 'sign', side: 1, dx: 3, y: 18, v: Math.floor(rng() * 3) });

  for (const side of [-1, 1]) {
    const n = 2 + Math.floor(rng() * 3);
    for (let k = 0; k < n; k++) {
      const kind = weighted(biome.decor, rng);
      const size = SIZES[kind] || 10;
      // Bias toward the road so narrow phone screens still see some scenery.
      const dx = 4 + Math.floor(Math.pow(rng(), 1.6) * 320);
      if (kind === 'house' && dx < 30) continue;
      items.push({ kind, side, dx, y: Math.floor(rng() * CHUNK), v: Math.floor(rng() * 3), size });
    }
  }
  items.sort((a, b) => b.y - a.y);
  cache.set(i, items);
  if (cache.size > 600) cache.delete(cache.keys().next().value);
  return items;
}
