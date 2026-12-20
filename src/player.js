// The player's car: lane changes, speed, nitro energy and crash spin. No DOM.
import { LANES, PLAYER, KMH_TO_PX, ROAD_W, laneCenter, laneOfX } from './config.js';

export class Player {
  constructor() {
    this.w = PLAYER.w;
    this.h = PLAYER.h;
    this.reset();
  }

  reset(lane = 1) {
    this.lane = lane;
    this.targetLane = lane;
    this.x = laneCenter(lane);
    this.y = 0;
    this.speed = 0; // km/h
    this.nitro = 40; // 0..100
    this.nitroActive = false;
    this.moving = 0; // -1 / 0 / 1 while sliding between lanes
    this.bump = 0;
    this.bumpT = 0;
    this.crashed = false;
    this.angle = 0;
    this.spin = 0;
    this.vx = 0;
    this.invuln = 0;
    this.braking = false;
    this.boosting = false;
  }

  /** One input = one lane. Returns 'lane', 'bump' (hit the road edge) or null. */
  steer(dir) {
    if (this.crashed) return null;
    const t = this.targetLane + dir;
    if (t < 0 || t >= LANES) {
      this.bump = dir;
      this.bumpT = 0.18;
      return 'bump';
    }
    this.targetLane = t;
    return 'lane';
  }

  update(h, targetSpeed) {
    // Speed eases toward its target: quick launch from a standstill, strong nitro kick.
    let up = PLAYER.accel;
    if (this.nitroActive) up = PLAYER.nitroAccel;
    else if (this.speed < targetSpeed * 0.7) up = PLAYER.launchAccel;
    if (this.speed < targetSpeed) this.speed = Math.min(targetSpeed, this.speed + up * h);
    else this.speed = Math.max(targetSpeed, this.speed - PLAYER.decel * h);

    this.y += this.speed * KMH_TO_PX * h;

    if (!this.crashed) {
      const tx = laneCenter(this.targetLane);
      const dx = tx - this.x;
      const stepX = PLAYER.lateral * h;
      if (Math.abs(dx) <= stepX) {
        this.x = tx;
        this.moving = 0;
      } else {
        this.x += Math.sign(dx) * stepX;
        this.moving = Math.sign(dx);
      }
      this.lane = laneOfX(this.x);
      if (this.bumpT > 0) this.bumpT = Math.max(0, this.bumpT - h);
    } else {
      this.angle += this.spin * h;
      this.spin *= Math.max(0, 1 - 2.4 * h);
      this.x += this.vx * h;
      this.vx *= Math.max(0, 1 - 3 * h);
      this.x = Math.max(this.w / 2, Math.min(ROAD_W - this.w / 2, this.x));
    }
    if (this.invuln > 0) this.invuln = Math.max(0, this.invuln - h);
  }

  /** Lanes the car body currently touches, plus the lane it is heading for. */
  occupiedLanes() {
    const a = laneOfX(this.x - this.w / 2 + 1);
    const b = laneOfX(this.x + this.w / 2 - 1);
    const set = new Set([a, b, this.targetLane]);
    return set;
  }
}
