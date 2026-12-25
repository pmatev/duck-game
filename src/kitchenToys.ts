/**
 * The kitchen's toys, up on the counter: a top shelf to get to, and what gets you there and back. Kitchen scales
 * (sit in one pan, an orange drops in the other, and up you go), a washing-up liquid bottle that blows giant
 * bubbles to ride, and a baking tray that sledges off the shelf's end and across the floor.
 *
 * Plain logic, stepped by the level (src/kitchen.ts), which owns the duck. Positions are Blender xy; heights are
 * measured from the counter top.
 */
import * as THREE from "three";

/** The top shelf, along the back wall. `body`: how far below its top it still stops a duck coming up from under it. */
export const SHELF = { minX: 9, maxX: 26, minY: 1.2, maxY: 3.8, top: 6, body: 1.5, magnet: { x: 11.5, y: 2.2 } };

export const SCALES = {
  y: 0.5,
  /** The duck's pan, the orange's pan and the stand between them. */
  panX: 16, farX: 19.2, standX: 17.6, standR: 0.35, panR: 0.95,
  /** The duck's pan's height at rest, and how far it swings up (the other one starts that much higher). */
  low: 0.55, swing: 1.35,
  /** Sat on, the orange wobbles this long (s), then falls. */
  wobble: 0.7,
  orangeR: 0.5,
  /** How many there are before the furthest one is used again. */
  oranges: 5,
  /** The fling: speed up, and towards the shelf unless the player points somewhere. */
  up: 13.5, along: 1, steered: 2.6,
  /** The beam stays tipped, then swings back (s). */
  tipped: 1, back: 0.9,
};

export const BUBBLES = {
  /** The bottle stands here. */
  bottle: { x: 7.7, y: 3, r: 0.55, top: 2.6 },
  /** Bumped this fast (units/s), or leant on this long (s), it blows a bubble; then not for `rest` s. */
  bump: 0.7, lean: 0.2, rest: 2.5,
  r: 1.15,
  /** Growing (s), then drifting off (units/s) for as long as it lasts (s). */
  grow: 0.9, drift: 0.4, life: 16,
  most: 3,
  /** Riding one: how fast it climbs and to where, how fast it can be steered and how quickly it answers; it pops after `ride` s. */
  climb: 1.8, ceiling: 7.6, steer: 2.4, ease: 1.6, ride: 14,
};

export const TRAY = {
  x: 23.7, y: 2.1, halfX: 1.3, halfY: 0.95,
  /** How long the duck sits before it starts to slide (s), how hard it slides, and the hop off the shelf's end. */
  sit: 0.45, accel: 11, up: 2,
  /** Skimming over the floor: speed kept off a stool leg or a wall, drag, turning (degrees/s), and the speed at which it stops and tips the duck off. */
  bounce: 0.8, drag: 0.15, turn: 110, stop: 2.4, tipUp: 3,
};

export interface Bubble { pos: THREE.Vector2; z: number; age: number }

const smooth = THREE.MathUtils.smoothstep;

export const onShelf = (x: number, y: number) => x > SHELF.minX && x < SHELF.maxX && y > SHELF.minY && y < SHELF.maxY;
export const onPan = (x: number, y: number) => Math.hypot(x - SCALES.panX, y - SCALES.y) < SCALES.panR;
export const onTray = (x: number, y: number) => Math.abs(x - TRAY.x) < TRAY.halfX && Math.abs(y - TRAY.y) < TRAY.halfY;

/** The scales: seconds since they were set off (Infinity: at rest). */
export class Scales {
  t = Infinity;
  /** Set for the one step in which the orange lands. */
  landed = false;
  /** How long the orange takes to fall from the shelf to its pan. */
  static readonly fall = Math.sqrt((2 * (SHELF.top - SCALES.low - SCALES.swing)) / 12);
  static readonly hitAt = SCALES.wobble + Scales.fall;

  reset() { this.t = Infinity; this.landed = false; }

  step(dt: number, sat: boolean) {
    this.landed = false;
    if (this.t === Infinity) { if (sat) this.t = 0; return; }
    const was = this.t;
    this.t += dt;
    this.landed = was < Scales.hitAt && this.t >= Scales.hitAt;
    if (this.t > Scales.hitAt + SCALES.tipped + SCALES.back) this.t = Infinity;
  }

  /** 0 (the duck's pan down) to 1 (swung up). */
  get tilt() {
    const s = this.t - Scales.hitAt;
    if (!(s >= 0) || s === Infinity) return 0;
    return smooth(s, 0, 0.09) * (1 - smooth(s, SCALES.tipped, SCALES.tipped + SCALES.back));
  }

  get panTop() { return SCALES.low + SCALES.swing * this.tilt; }

  /** Where the next orange is: on the shelf's edge, wobbling, then falling into its pan. */
  orange(): { x: number; y: number; z: number } {
    const falling = this.t === Infinity ? 0 : Math.min(Scales.fall, Math.max(0, this.t - SCALES.wobble)), f = falling / Scales.fall;
    const wobble = this.t < SCALES.wobble ? 0.1 * Math.sin(this.t * 24) * smooth(this.t, 0, 0.3) : 0;
    const from = SHELF.minY + 0.25;
    return { x: SCALES.farX + wobble, y: THREE.MathUtils.lerp(from, SCALES.y, Math.sqrt(f)), z: SHELF.top - 6 * falling * falling };
  }
}

/** The washing-up liquid bottle and the bubbles it has blown. */
export class Bubbles {
  all: Bubble[] = [];
  /** Seconds since the last squirt. */
  sinceSquirt = Infinity;
  private leaning = 0;

  reset() { this.all = []; this.sinceSquirt = Infinity; this.leaning = 0; }

  /** The duck by the bottle: `hit` is how fast it ran into it, `pushing` whether the player is steering at it. */
  feel(dt: number, touching: boolean, pushing: boolean, hit: number) {
    this.leaning = touching && pushing ? this.leaning + dt : 0;
    if (this.sinceSquirt < BUBBLES.rest || !touching || !(hit > BUBBLES.bump || this.leaning > BUBBLES.lean)) return;
    this.sinceSquirt = 0;
    if (this.all.length >= BUBBLES.most) this.all.shift();
    const b = BUBBLES.bottle;
    this.all.push({ pos: new THREE.Vector2(b.x + 0.3, b.y - 0.4), z: b.top + 0.6, age: 0 });
  }

  /** `level`: the height bubbles float over (the water, or the counter top). `flowing`: is there a river to drift on? */
  step(dt: number, level: number, flowing: boolean) {
    this.sinceSquirt += dt;
    for (const o of this.all) {
      o.age += dt;
      const free = smooth(o.age, 0.4, BUBBLES.grow + 0.6);
      o.z += (level + BUBBLES.r - o.z) * (1 - Math.exp(-1.6 * free * dt)) + 0.12 * Math.sin(o.age * 2.2) * dt;
      o.pos.x += free * (flowing ? 2 : 1) * BUBBLES.drift * dt;
      o.pos.y += free * (0.9 - o.pos.y) * 0.5 * dt;
    }
    this.all = this.all.filter((o) => o.age < BUBBLES.life && o.pos.x < 15);
  }

  /** A grown bubble the duck (at height `z`) has paddled into: taken out of the air for it to ride. */
  take(x: number, y: number, z: number): Bubble | undefined {
    const i = this.all.findIndex((o) => o.age > BUBBLES.grow && Math.hypot(o.pos.x - x, o.pos.y - y) < BUBBLES.r && Math.abs(o.z - z - 0.4) < BUBBLES.r + 0.3);
    return i < 0 ? undefined : this.all.splice(i, 1)[0];
  }
}
