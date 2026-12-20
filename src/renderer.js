// Canvas rendering. The world is drawn into a small low-resolution buffer
// (1 px = 1 art pixel) and scaled up by a whole number with nearest-neighbour
// sampling, so every pixel stays crisp at any screen size. Text callouts are
// drawn afterwards on the full-resolution canvas.
import {
  ROAD_W, RAIL, CHUNK, PLAYER, PLAYER_FROM_BOTTOM, VIEW_TARGET_H, VIEW_MIN_W, DAY_CYCLE, carById,
} from './config.js';
import { SpriteBank } from './sprites.js';
import { chunkDecor, biomeIndexAt } from './scenery.js';
import { clamp, lerp, smoothstep } from './utils.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.buf = document.createElement('canvas');
    this.b = this.buf.getContext('2d');
    this.sprites = new SpriteBank();
    this.s = 3;
    this.bufW = 150;
    this.bufH = 300;
    this.visH = 300;
    this.pY = 244;
    this.vignette = null;
  }

  /** Returns the view the game logic needs (in art px). */
  resize(cssW, cssH, dpr = 1, bottomInset = 0) {
    dpr = clamp(dpr || 1, 1, 3);
    const W = Math.max(1, Math.round(cssW * dpr));
    const H = Math.max(1, Math.round(cssH * dpr));
    this.canvas.width = W;
    this.canvas.height = H;
    const ideal = Math.max(1.5, Math.min(cssH / VIEW_TARGET_H, cssW / VIEW_MIN_W));
    const s = Math.max(1, Math.round(ideal * dpr));
    this.s = s;
    this.bufW = Math.ceil(W / s);
    this.bufH = Math.ceil(H / s);
    this.buf.width = this.bufW;
    this.buf.height = this.bufH;
    this.visH = H / s;
    // Keep the car clear of on-screen touch buttons.
    const cssPerArt = s / dpr;
    const fromBottom = Math.max(PLAYER_FROM_BOTTOM, bottomInset / cssPerArt + PLAYER.h / 2 + 4);
    this.pY = Math.floor(this.visH - fromBottom);
    this.ctx.imageSmoothingEnabled = false;
    this.b.imageSmoothingEnabled = false;
    const g = this.ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(79,216,240,0)');
    g.addColorStop(1, 'rgba(79,216,240,0.32)');
    this.vignette = g;
    return { ahead: this.pY, behind: this.visH - this.pY, w: this.bufW, h: Math.ceil(this.visH) };
  }

  dayPhase(t, mode) {
    if (mode === 'day') return { night: 0, dusk: 0 };
    if (mode === 'night') return { night: 1, dusk: 0 };
    const c = ((t % DAY_CYCLE) + DAY_CYCLE) % DAY_CYCLE;
    if (c < 35) return { night: 0, dusk: 0 };
    if (c < 45) {
      const k = (c - 35) / 10;
      return { night: smoothstep(k), dusk: Math.sin(k * Math.PI) };
    }
    if (c < 80) return { night: 1, dusk: 0 };
    const k = (c - 80) / 10;
    return { night: 1 - smoothstep(k), dusk: Math.sin(k * Math.PI) * 0.8 };
  }

  vehicleSprite(v) {
    const set = this.sprites.traffic[v.type];
    const spr = set[v.variant % set.length];
    if (v.changing && spr.lean && !v.crashed) {
      const dir = Math.sign(this.laneDir(v));
      return { img: spr.lean[dir < 0 ? 0 : 1], shadow: spr.shadow, ox: -1 };
    }
    return { img: spr.img, shadow: spr.shadow, ox: 0 };
  }

  laneDir(v) {
    return v.targetLane - v.lane;
  }

  /** opts: { shake, timeOfDay, carId, paint, lite } */
  render(game, o) {
    const b = this.b;
    const S = this.sprites;
    const W = this.bufW;
    const H = this.bufH;
    const p = game.player;
    const fx = game.effects;
    const time = game.clock;
    const car = carById(o.carId);

    let sx = 0;
    let sy = 0;
    if (o.shake && fx.trauma > 0) {
      const m = fx.trauma * fx.trauma * 7;
      sx = Math.round((Math.random() * 2 - 1) * m);
      sy = Math.round((Math.random() * 2 - 1) * m);
    }
    const roadX = Math.floor((W - ROAD_W) / 2) + sx;
    const pY = this.pY + sy;
    const base = Math.round(pY + p.y); // screen y of world y = base - worldY
    const yTop = p.y + pY + 80;
    const yBot = p.y - (H - pY) - 80;
    const i0 = Math.floor(yBot / CHUNK);
    const i1 = Math.floor(yTop / CHUNK);

    b.globalCompositeOperation = 'source-over';
    b.globalAlpha = 1;

    // ---- ground
    const tileX0 = (((roadX - RAIL) % 64) + 64) % 64 - 64;
    for (let i = i0; i <= i1; i++) {
      const bi = biomeIndexAt(i * CHUNK);
      const below = biomeIndexAt((i - 1) * CHUNK);
      const tile = bi !== below ? S.transition[below] : S.ground[bi];
      const top = base - (i + 1) * CHUNK;
      for (let x = tileX0; x < W; x += 64) b.drawImage(tile, x, top);
    }

    // ---- road
    for (let i = i0; i <= i1; i++) b.drawImage(S.road, roadX - RAIL, base - (i + 1) * CHUNK);

    // ---- scenery
    const lamps = [];
    for (let i = i0; i <= i1; i++) {
      for (const it of chunkDecor(i)) {
        const set = S.decor[it.kind];
        if (!set) continue;
        const spr = set[it.v % set.length];
        const iw = spr.img.width;
        const ih = spr.img.height;
        const cy = base - (i * CHUNK + it.y);
        if (cy < -30 || cy > H + 30) continue;
        let x;
        if (it.kind === 'lampL') {
          x = roadX - 7;
          lamps.push({ x: roadX + 1, y: cy });
        } else if (it.kind === 'lampR') {
          x = roadX + ROAD_W - 3;
          lamps.push({ x: roadX + ROAD_W - 2, y: cy });
        } else if (it.side < 0) x = roadX - RAIL - it.dx - iw;
        else x = roadX + ROAD_W + RAIL + it.dx;
        if (x > W || x + iw < 0) continue;
        const y = cy - (ih >> 1);
        if (it.kind !== 'lampL' && it.kind !== 'lampR') b.drawImage(spr.shadow, x + 2, y + 2);
        b.drawImage(spr.img, x, y);
      }
    }

    // ---- coins
    const cf = Math.floor(time * 10);
    for (const c of game.traffic.coins) {
      if (c.taken) continue;
      const x = roadX + Math.round(c.x) - 3;
      const y = Math.round(base - c.y) - 3;
      if (y < -10 || y > H + 10) continue;
      b.drawImage(S.coinShadow, x + 1, y + 2);
      b.drawImage(S.coins[(cf + c.phase) % 4], x, y);
    }

    // ---- traffic
    const vs = game.traffic.vehicles;
    const blink = Math.floor(time * 6) % 2 === 0;
    const placed = [];
    for (const v of vs) {
      const top = Math.round(base - v.y - v.h / 2);
      if (top > H + 4 || top + v.h < -4) continue;
      if (v.removeT > 0 && Math.floor(v.removeT * 20) % 2 === 0) continue;
      const spr = this.vehicleSprite(v);
      const left = roadX + Math.round(v.x - v.w / 2) + spr.ox;
      placed.push({ v, spr, left, top });
    }
    for (const q of placed) {
      if (q.v.crashed && q.v.angle) this.drawRotated(q.spr.shadow, q.left + 2, q.top + 2, q.v.angle);
      else b.drawImage(q.spr.shadow, q.left + 2, q.top + 2);
    }
    for (const q of placed) {
      const { v, spr, left, top } = q;
      if (v.crashed && v.angle) {
        this.drawRotated(spr.img, left, top, v.angle);
        continue;
      }
      b.drawImage(spr.img, left, top);
      const x0 = roadX + Math.round(v.x - v.w / 2);
      if (v.braking) {
        b.fillStyle = '#ff6a6a';
        b.fillRect(x0 + 3, top + v.h - 2, 2, 1);
        b.fillRect(x0 + v.w - 5, top + v.h - 2, 2, 1);
      }
      if (v.signal && blink) {
        b.fillStyle = '#ffb02e';
        const bx = v.signal < 0 ? x0 + 1 : x0 + v.w - 2;
        b.fillRect(bx, top + 1, 1, 2);
        b.fillRect(bx, top + v.h - 3, 1, 2);
      }
    }

    // ---- player
    const lean = p.crashed ? 0 : p.moving;
    const ps = S.player(o.carId, o.paint, lean, Math.floor(time * 6));
    let px = roadX + Math.round(p.x - PLAYER.w / 2) + ps.ox;
    const py = Math.round(base - p.y - PLAYER.h / 2);
    if (p.bumpT > 0) px += Math.round(Math.sin(((0.18 - p.bumpT) / 0.18) * Math.PI) * 2 * p.bump);
    const hidden = p.invuln > 0 && Math.floor(p.invuln * 12) % 2 === 0;
    const showPlayer = game.state !== 'demo' || o.showDemoCar !== false;
    if (showPlayer && !hidden) {
      if (car.extra === 'neon' && !p.crashed) {
        const ng = S.neon(car.neon[o.paint] || car.neon[0]);
        b.globalCompositeOperation = 'lighter';
        b.globalAlpha = 0.45 + 0.1 * Math.sin(time * 6);
        b.drawImage(ng, px + 7 - 20, py + 13 - 20);
        b.globalAlpha = 1;
        b.globalCompositeOperation = 'source-over';
      }
      if (p.crashed && p.angle) {
        this.drawRotated(ps.shadow, px + 2, py + 2, p.angle);
        this.drawRotated(ps.img, px, py, p.angle);
      } else {
        b.drawImage(ps.shadow, px + 2, py + 2);
        b.drawImage(ps.img, px, py);
        const cx = roadX + Math.round(p.x - PLAYER.w / 2);
        if (p.nitroActive) {
          const f = car.flame || ['#ff9d2e', '#ffe36b'];
          const len = 5 + ((Math.floor(time * 30) % 3) * 2);
          for (const fx0 of [cx + 3, cx + PLAYER.w - 5]) {
            b.fillStyle = f[0];
            b.fillRect(fx0, py + PLAYER.h, 2, len);
            b.fillStyle = f[1];
            b.fillRect(fx0, py + PLAYER.h, 2, len - 3);
            b.fillStyle = '#ffffff';
            b.fillRect(fx0, py + PLAYER.h, 2, 1);
          }
        }
        if (p.braking) {
          b.fillStyle = '#ff6a6a';
          b.fillRect(cx + 3, py + PLAYER.h - 2, 2, 1);
          b.fillRect(cx + PLAYER.w - 5, py + PLAYER.h - 2, 2, 1);
        }
      }
    }

    // ---- particles
    for (const q of fx.parts) {
      const a = q.fade ? q.life / q.max : Math.min(1, (q.life / q.max) * 2.5);
      b.globalAlpha = clamp(a, 0, 1);
      b.fillStyle = q.color;
      const s = Math.max(1, Math.round(q.size));
      b.fillRect(Math.round(roadX + q.x - s / 2), Math.round(pY + q.y - s / 2), s, s);
    }
    b.globalAlpha = 1;

    // ---- day / night
    const { night, dusk } = this.dayPhase(game.dayTime, o.timeOfDay);
    if (night > 0.01 || dusk > 0.01) {
      let r = lerp(255, 255, dusk);
      let g = lerp(255, 184, dusk);
      let bl = lerp(255, 150, dusk);
      r = lerp(r, 70, night);
      g = lerp(g, 82, night);
      bl = lerp(bl, 146, night);
      b.globalCompositeOperation = 'multiply';
      b.fillStyle = `rgb(${r | 0},${g | 0},${bl | 0})`;
      b.fillRect(0, 0, W, H);
      const la = Math.max(night, dusk * 0.45);
      if (la > 0.02) {
        b.globalCompositeOperation = 'lighter';
        b.globalAlpha = la;
        for (const l of lamps) b.drawImage(S.warmGlow, l.x - 32, l.y - 32);
        for (const q of placed) {
          const v = q.v;
          if (v.crashed) continue;
          const cx = roadX + v.x;
          b.drawImage(S.cone, Math.round(cx - 15), q.top - 68);
          const rear = q.top + v.h;
          b.drawImage(S.redGlow, Math.round(cx - v.w / 2 + 4 - 6), rear - 7);
          b.drawImage(S.redGlow, Math.round(cx + v.w / 2 - 4 - 6), rear - 7);
          if (v.signal && blink) {
            const bx = v.signal < 0 ? cx - v.w / 2 : cx + v.w / 2;
            b.drawImage(S.orangeGlow, Math.round(bx - 5), q.top - 3);
            b.drawImage(S.orangeGlow, Math.round(bx - 5), rear - 7);
          }
        }
        if (showPlayer && !p.crashed) {
          const cx = roadX + p.x;
          b.drawImage(S.bigCone, Math.round(cx - 20), py - 94);
          const k = p.braking ? 2 : 1;
          for (let i = 0; i < k; i++) {
            b.drawImage(S.redGlow, Math.round(cx - 7 + 1 - 6), py + PLAYER.h - 7);
            b.drawImage(S.redGlow, Math.round(cx + 7 - 4 - 6), py + PLAYER.h - 7);
          }
          if (car.extra === 'police' && Math.floor(time * 6) % 2 === 0) b.drawImage(S.glow, Math.round(cx - 16), py - 6);
          if (car.extra === 'neon') b.drawImage(S.neon(car.neon[o.paint] || car.neon[0]), Math.round(cx - 20), py + 13 - 20);
        }
        b.globalAlpha = la * 0.5;
        for (const c of game.traffic.coins) {
          if (!c.taken) b.drawImage(S.orangeGlow, Math.round(roadX + c.x - 5), Math.round(base - c.y - 5));
        }
        b.globalAlpha = 1;
      }
      b.globalCompositeOperation = 'source-over';
    }

    // ---- speed lines
    if (fx.lines.length) {
      for (const l of fx.lines) {
        if (!p.nitroActive && l.x > roadX && l.x < roadX + ROAD_W) continue;
        b.globalAlpha = l.a;
        b.fillStyle = l.cyan ? '#9ff3ff' : '#ffffff';
        b.fillRect(l.x, Math.round(l.y), 1, Math.round(l.len));
      }
      b.globalAlpha = 1;
    }

    // ---- upscale to the screen
    const ctx = this.ctx;
    const s = this.s;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.buf, 0, 0, W * s, H * s);

    if (p.nitroActive && this.vignette) {
      ctx.fillStyle = this.vignette;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    this.drawFloats(fx, roadX, pY);

    if (fx.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${(fx.flash * 0.7).toFixed(3)})`;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  drawRotated(img, x, y, angle) {
    const b = this.b;
    b.save();
    b.translate(x + img.width / 2, y + img.height / 2);
    b.rotate(angle);
    b.drawImage(img, -img.width / 2, -img.height / 2);
    b.restore();
  }

  drawFloats(fx, roadX, pY) {
    if (!fx.floats.length) return;
    const ctx = this.ctx;
    const s = this.s;
    const cw = this.canvas.width;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const f of fx.floats) {
      const t = 1 - f.life / f.max;
      const alpha = clamp((f.life / f.max) * 3.5, 0, 1);
      const pop = t < 0.1 ? 0.55 + (t / 0.1) * 0.6 : t < 0.18 ? 1.15 - ((t - 0.1) / 0.08) * 0.15 : 1;
      const lines = f.text.split('\n');
      const maxChars = Math.max(...lines.map((l) => l.length));
      let px = (f.big ? 8 : 5.5) * s;
      px = Math.min(px, (cw * 0.92) / maxChars);
      px = Math.max(8, Math.floor(px * pop));
      const u = Math.max(1, Math.round(px / 8));
      const half = (maxChars * px) / 2;
      const x = clamp((roadX + f.x) * s, half + 6, cw - half - 6);
      const y0 = (pY + f.y) * s - ((lines.length - 1) * px * 1.25) / 2;
      ctx.globalAlpha = alpha;
      ctx.font = `${px}px "Press Start 2P", "Courier New", monospace`;
      lines.forEach((line, i) => {
        const y = y0 + i * px * 1.25;
        ctx.fillStyle = '#120e1a';
        ctx.fillText(line, x + u, y + u);
        ctx.fillText(line, x - u, y + u);
        ctx.fillText(line, x, y + u * 2);
        ctx.fillStyle = f.color;
        ctx.fillText(line, x, y);
      });
    }
    ctx.globalAlpha = 1;
  }
}
