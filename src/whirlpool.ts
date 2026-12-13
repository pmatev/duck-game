/**
 * The plug and its whirlpool: the duck bumps the far end next to the plug chain to tug the plug out,
 * and the water swirls round the plug hole for a while until the plug pops back. A duck that stays in the
 * swirl's calm eye for WHIRL.gulpAfter seconds is gulped down the plughole: the flush into the pipes level.
 * Floating things circle the plug, drawn slowly inwards; a duck that paddles round with the swirl
 * and then heads off straight shoots out (see TUNING.coastDrag in sim.ts).
 * Plain logic in Blender's ground plane, so tests can inspect it; src/whirlView.ts draws it.
 */
import type { Bounds } from "./sim";

export const WHIRL = {
  /** The plug hole: this far in from the far end (+x), on the centre line (units). */
  plugIn: 2.0,
  /** The chain runs up to a ring on the far end rim this far from the centre line; a hit within chainReach of it tugs it. */
  chainY: -1.5,
  chainReach: 0.9,
  /** Softest hit (0..1 of top speed into the end) that tugs the chain. */
  tugHit: 0.2,
  /** Swirl speed (units/s) at the edge of the calm-ish core, the core's radius, and where the swirl fades out (units). */
  spin: 2.5,
  core: 0.9,
  reach: 3.0,
  /** Inward pull, as a share of the swirl speed. */
  pull: 0.2,
  /** Seconds the plug stays out, and to spin up and settle down. */
  duration: 20,
  ramp: 1.5,
  /** How fast floating things turn round as they circle, as a share of the swirl's turning rate (and the most, radians/s). */
  turn: 0.5,
  maxTurn: 3,
  /** Foam motes marking the swirl: how many a second, radius (units), most at once. */
  moteRate: 10,
  moteR: 0.07,
  maxMotes: 70,
  moteLife: 7,
  /**
   * The flush (Peter's pick): with the swirl at least gulpLevel strong, a duck within gulpR of the plug for
   * gulpAfter seconds is gulped, then squashes down the hole over gulpTime seconds before the pipes load.
   */
  gulpLevel: 0.8,
  gulpR: 0.9,
  gulpAfter: 2,
  gulpTime: 0.9,
};

export interface Mote { x: number; y: number; r: number; age: number }

export class Whirlpool {
  /** Seconds left with the plug out (0 = plug in). */
  out = 0;
  /** 0..1, how hard it is swirling. */
  level = 0;
  readonly x: number;
  readonly y = 0;
  readonly motes: Mote[] = [];
  private spawn = 0;
  private seed = 3;

  constructor(readonly bounds: Bounds) {
    this.x = bounds.maxX - WHIRL.plugIn;
  }

  get plugOut() { return this.out > 0; }

  /** Pull the plug (if it's in): the water swirls for WHIRL.duration seconds. */
  tug() {
    if (this.out > 0) return false;
    this.out = WHIRL.duration;
    return true;
  }

  /** The duck hit a side (see DuckSim.hit). Returns true if that tugged the chain. */
  bumped(axis: "x" | "y", away: 1 | -1, along: number, hit: number) {
    if (axis !== "x" || away !== -1 || hit < WHIRL.tugHit) return false;
    if (Math.abs(along - WHIRL.chainY) > WHIRL.chainReach) return false;
    return this.tug();
  }

  /** Seconds the duck has sat in the swirl's eye, and seconds since it was gulped (-1 = not gulped). */
  eyeFor = 0;
  gulped = -1;

  /** Track the duck at (x, y): sitting in the strong swirl's eye long enough gets it gulped. Returns true on the gulp. */
  watchDuck(dt: number, x: number, y: number) {
    if (this.gulped >= 0) { this.gulped += dt; return false; }
    const inEye = this.level >= WHIRL.gulpLevel && Math.hypot(x - this.x, y - this.y) <= WHIRL.gulpR;
    this.eyeFor = inEye ? this.eyeFor + dt : 0;
    if (this.eyeFor < WHIRL.gulpAfter) return false;
    this.gulped = 0;
    return true;
  }

  /** Swirl speed (units/s) at distance r from the plug, before the inward pull. */
  private speedAt(r: number) {
    const w = WHIRL, t = r < w.core ? r / w.core : w.core / r;
    const edge = Math.min(1, Math.max(0, (w.reach - r) / (0.35 * w.reach))); // fades out towards the reach
    return this.level * w.spin * t * edge * edge * (3 - 2 * edge);
  }

  /** The swirl's flow at (x, y) (units/s): round the plug anticlockwise, and a little inwards. */
  flowAt(x: number, y: number): { x: number; y: number } {
    if (this.level <= 0) return { x: 0, y: 0 };
    const dx = x - this.x, dy = y - this.y, r = Math.hypot(dx, dy);
    if (r < 1e-6 || r >= WHIRL.reach) return { x: 0, y: 0 };
    const v = this.speedAt(r) / r, p = WHIRL.pull;
    return { x: (-dy - p * dx) * v, y: (dx - p * dy) * v };
  }

  /** How fast the swirl turns a floating thing at (x, y) round (radians/s, anticlockwise). */
  spinAt(x: number, y: number) {
    const r = Math.hypot(x - this.x, y - this.y);
    if (this.level <= 0 || r >= WHIRL.reach) return 0;
    return Math.min(WHIRL.maxTurn, (WHIRL.turn * this.speedAt(r)) / Math.max(r, WHIRL.core));
  }

  /** Advance `dt` seconds; motes drift on `flowAt` (the whole water's flow). */
  step(dt: number, flowAt: (x: number, y: number) => { flowX: number; flowY: number } = (x, y) => {
    const f = this.flowAt(x, y);
    return { flowX: f.x, flowY: f.y };
  }) {
    if (!(dt > 0)) return;
    this.out = Math.max(0, this.out - dt);
    const target = this.out > 0 ? 1 : 0;
    this.level += Math.sign(target - this.level) * Math.min(Math.abs(target - this.level), dt / WHIRL.ramp);
    const b = this.bounds;
    for (const m of this.motes) {
      const f = flowAt(m.x, m.y);
      m.x = Math.min(b.maxX - m.r, Math.max(b.minX + m.r, m.x + f.flowX * dt));
      m.y = Math.min(b.maxY - m.r, Math.max(b.minY + m.r, m.y + f.flowY * dt));
      m.age += dt;
    }
    for (let i = this.motes.length - 1; i >= 0; i--) {
      const m = this.motes[i];
      // Swallowed by the plug hole, or faded away
      if (m.age > WHIRL.moteLife || Math.hypot(m.x - this.x, m.y - this.y) < 0.2) this.motes.splice(i, 1);
    }
    this.spawn += dt * WHIRL.moteRate * this.level;
    while (this.spawn >= 1) {
      this.spawn -= 1;
      if (this.motes.length >= WHIRL.maxMotes) continue;
      const a = this.random() * Math.PI * 2, r = 0.6 + 1.8 * this.random();
      const x = this.x + Math.cos(a) * r, y = this.y + Math.sin(a) * r;
      if (x > b.maxX - 0.1 || y < b.minY + 0.1 || y > b.maxY - 0.1) continue;
      this.motes.push({ x, y, r: WHIRL.moteR * (0.6 + 0.8 * this.random()), age: 0 });
    }
  }

  reset() {
    this.out = this.level = this.spawn = this.eyeFor = 0;
    this.gulped = -1;
    this.motes.length = 0;
  }

  private random() {
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
}
