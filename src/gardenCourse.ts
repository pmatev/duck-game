/**
 * The garden's plan (?level=garden): the stream that runs from the dog flap down to the pond, and everything in it.
 *
 * Most of it is given along the stream: `s` units down its middle line, `d` units to the left of it. `Course`
 * turns that into Blender xy and back. Heights are measured from the water at the top; the garden slopes down.
 */
import * as THREE from "three";

const { clamp, smoothstep, lerp } = THREE.MathUtils;

/** Stretches of the stream: where each starts, its half width, how fast the water runs (units/s) and how steeply it drops (units per unit). */
export const STRETCHES = [
  { name: "flowerbed", from: 0, half: 3.6, flow: 3.2, slope: 0.012 },
  { name: "rockery", from: 100, half: 2.9, flow: 4.6, slope: 0.02 },
  { name: "sprinkler", from: 192, half: 5.6, flow: 2.6, slope: 0.006 },
  { name: "vegetables", from: 288, half: 6.4, flow: 3.4, slope: 0.012 },
  { name: "chute", from: 384, half: 2.9, flow: 6.4, slope: 0.05 },
] as const;
/** One stretch turns into the next over this many units. */
const BLEND = 14;

export interface Stone { s: number; d: number; r: number; top: number }
export interface Log { s: number; from: number; to: number; top: number }
export interface Ramp { s: number; long: number; d: number; half: number; high: number }
export interface Jet { s: number; d: number; phase: number }

export const STREAM = {
  length: 452,
  /** Little waterfalls: where, and how far down. */
  falls: [{ s: 118, drop: 1.3 }, { s: 143, drop: 1.8 }, { s: 172, drop: 2.6 }, { s: 296, drop: 1.2 }],
  /** Each waterfall's water curves down over this many units. */
  fallLong: 0.9,
  stones: [
    { s: 24, d: 1.2, r: 0.8, top: 1 }, { s: 40, d: -1.8, r: 1, top: 1.2 }, { s: 55, d: 1.6, r: 0.9, top: 1 },
    { s: 84, d: 0, r: 1.1, top: 1.3 }, { s: 107, d: -1.4, r: 0.8, top: 1.1 }, { s: 126, d: 1.1, r: 0.8, top: 1 },
    { s: 134, d: -1.3, r: 0.9, top: 1.2 }, { s: 153, d: 0, r: 0.9, top: 1.1 }, { s: 163, d: 1.7, r: 0.8, top: 1.2 },
    { s: 184, d: -1.2, r: 0.8, top: 1 }, { s: 208, d: 3, r: 1, top: 1.2 }, { s: 272, d: 1.4, r: 1, top: 1.2 },
    { s: 326, d: -3.1, r: 0.8, top: 1 }, { s: 338, d: -5, r: 0.8, top: 1.1 }, { s: 350, d: -3, r: 0.8, top: 1 },
  ] as Stone[],
  /** Logs right across the water, to hop over. */
  logs: [{ s: 68, from: -9, to: 9, top: 0.55 }, { s: 398, from: -9, to: 9, top: 0.55 }, { s: 416, from: -9, to: 9, top: 0.65 }] as Log[],
  /** Planks leaning up out of the water: `s` is the foot, `long` units on is the top, `high` up. */
  ramps: [
    { s: 91, long: 4, d: 0, half: 1.5, high: 1.6 }, { s: 322, long: 4.5, d: 4.2, half: 1.7, high: 1.6 },
    { s: 445, long: 7, d: 0, half: 9, high: 2.4 },
  ] as Ramp[],
  /** A leaky garden hose under the water: jets that come and go. */
  jets: [{ s: 240, d: -2.6, phase: 0 }, { s: 250, d: 0.6, phase: 0.45 }, { s: 260, d: 3, phase: 0.8 }] as Jet[],
  /** The lawn sprinkler on its stone, with two spinning arms of water. */
  sprinkler: { s: 222, d: 0, r: 0.8, top: 1.6, reach: 6.5 },
  /** An island that splits the vegetable patch's stream: a fast side with a ramp (left) and a stony one (right). */
  island: { s: 338, d: 0.4, long: 30, half: 1.9, top: 1.2 },
  /** Windfall apples bobbing along. */
  apples: [{ s: 300, d: 2 }, { s: 303, d: -2.5 }, { s: 309, d: 4 }, { s: 313, d: -4 }, { s: 364, d: 0 }, { s: 371, d: 3 }],
};

/** How far the stream's last drop falls into the pond. */
const POND_DROP = 4.5;
/** The pond, from the end of the stream (x along its last stretch, y to the left of it). */
export const POND = {
  long: 35, half: 13, corner: 7,
  /** Lily pads, to bounce on. */
  pads: [{ x: 11, y: 5.6, r: 1.7 }, { x: 15.4, y: 8.4, r: 1.7 }, { x: 15.5, y: -3, r: 1.6 }, { x: 19.5, y: -7.2, r: 1.8 }, { x: 23, y: 4, r: 1.6 }],
  /** An old tree stump between two of them: a bounce, or a good hop right beside it, reaches the duckling on top. */
  stump: { x: 11.9, y: 9.4, r: 0.9, top: 1.9 },
  /** Mum's nest. */
  nest: { x: 29.5, y: 0, r: 2.2, top: 0.5 },
  /** Where ducklings missed on the stream turn up, one spot each. */
  washed: [[9, -7], [18, 0.5], [14, -9], [26, 7.5], [20, 7], [10, 1.8], [24, -4.5]],
};

/** The lost ducklings on the stream; `up` is how far above the water. The pond has three more. */
export const LOST = [
  { s: 32, d: -0.8, up: 0 }, { s: 74, d: 0.8, up: 0 }, { s: 98.5, d: 0, up: 1.6 }, { s: 156.5, d: 0.2, up: 0 },
  { s: 250, d: 0.6, up: 2.6 }, { s: 330.5, d: 4.2, up: 1.8 }, { s: 344, d: -4.2, up: 0 },
];
export const LOST_POND = [{ x: 21, y: 9, up: 0, shy: true }, { x: 25, y: -8.5, up: 0, shy: true }, { x: POND.stump.x, y: POND.stump.y, up: POND.stump.top, shy: false }];

/** Sample spacing down the middle line (units). */
const STEP = 0.25;

/** Something that changes from stretch to stretch, blended where they meet. */
function along(s: number, key: "half" | "flow" | "slope"): number {
  let v: number = STRETCHES[0][key];
  for (const st of STRETCHES.slice(1)) v = lerp(v, st[key], smoothstep(s, st.from - BLEND / 2, st.from + BLEND / 2));
  return v;
}

export interface Spot { s: number; d: number }

export class Course {
  readonly length = STREAM.length;
  /** Middle line samples every STEP: position, heading (radians) and water height without ramps. */
  private readonly px: number[] = [];
  private readonly py: number[] = [];
  private readonly th: number[] = [];
  private readonly pz: number[] = [];
  /** The pond's box, and its water's height. */
  readonly pond: { minX: number; maxX: number; minY: number; maxY: number };
  readonly pondZ: number;
  /** The end of the stream, where it drops into the pond. */
  readonly mouth: { x: number; y: number };

  constructor() {
    let x = 0, y = 0, z = 0;
    for (let i = 0; i <= Math.ceil(this.length / STEP); i++) {
      const s = i * STEP;
      // It winds, but starts straight out of the door and runs straight into the pond
      const wind = smoothstep(s, 4, 40) * (1 - smoothstep(s, this.length - 60, this.length - 18));
      const th = wind * (0.55 * Math.sin(s / 17) + 0.3 * Math.sin(s / 41 + 1));
      this.px.push(x); this.py.push(y); this.th.push(th);
      this.pz.push(z - STREAM.falls.reduce((sum, f) => sum + f.drop * smoothstep(s, f.s, f.s + STREAM.fallLong), 0));
      x += Math.cos(th) * STEP;
      y += Math.sin(th) * STEP;
      z -= along(s, "slope") * STEP;
    }
    this.mouth = this.toWorld(this.length, 0);
    this.pond = { minX: this.mouth.x - 0.75, maxX: this.mouth.x + POND.long, minY: this.mouth.y - POND.half, maxY: this.mouth.y + POND.half };
    this.pondZ = this.zAt(this.length) - POND_DROP;
  }

  private sample(list: number[], s: number) {
    const f = clamp(s / STEP, 0, list.length - 1), i = Math.min(Math.floor(f), list.length - 2);
    return lerp(list[i], list[i + 1], f - i);
  }
  half(s: number) { return along(s, "half"); }
  /** The water's speed down the middle. Over the waterfalls it runs faster. */
  flow(s: number) { return along(s, "flow"); }
  headingAt(s: number) { return this.sample(this.th, s); }
  /** The water's height at `s`, without its ramps. */
  zAt(s: number) { return this.sample(this.pz, s); }

  toWorld(s: number, d: number) {
    const th = this.headingAt(s), over = s - clamp(s, 0, this.length); // (straight on past either end)
    return { x: this.sample(this.px, s) - Math.sin(th) * d + Math.cos(th) * over, y: this.sample(this.py, s) + Math.cos(th) * d + Math.sin(th) * over };
  }

  /** Where (x, y) is along the stream, looking near `hint` (the last known `s`). */
  locate(x: number, y: number, hint: number, reach = 6): Spot {
    let best = clamp(Math.round(hint / STEP), 0, this.px.length - 1), least = Infinity;
    const n = Math.ceil(reach / STEP), mid = best;
    for (let i = Math.max(0, mid - n); i <= Math.min(this.px.length - 1, mid + n); i++) {
      const q = (x - this.px[i]) ** 2 + (y - this.py[i]) ** 2;
      if (q < least) { least = q; best = i; }
    }
    const th = this.th[best], dx = x - this.px[best], dy = y - this.py[best];
    return { s: best * STEP + dx * Math.cos(th) + dy * Math.sin(th), d: -dx * Math.sin(th) + dy * Math.cos(th) };
  }

  /** How far a ramp lifts things at (s, d). Its sides slope off. */
  rampAt(s: number, d: number) {
    let up = 0;
    for (const r of STREAM.ramps) {
      const k = (s - r.s) / r.long;
      if (k > 0 && k <= 1) up = Math.max(up, r.high * k * clamp((r.half - Math.abs(d - r.d)) / 0.5, 0, 1));
    }
    return up;
  }

  /** The vegetable patch's island: how far across it reaches at `s`, either side of its middle. */
  islandHalf(s: number) {
    const i = STREAM.island, k = (s - i.s) / (i.long / 2);
    return Math.abs(k) < 1 ? i.half * Math.sqrt(1 - k * k) : 0;
  }

  /** The stream's current at (s, d), in Blender xy: quickest in the middle, and round the island. */
  currentAt(s: number, d: number) {
    const w = this.half(s), speed = this.flow(s) * (1 - 0.35 * clamp(Math.abs(d) / w, 0, 1) ** 2) * (this.islandHalf(s) > 0 && d > STREAM.island.d ? 1.45 : 1);
    // Ahead of the island the water parts
    const i = STREAM.island, ahead = i.s - i.long / 2 - s;
    const part = ahead > 0 && ahead < 8 ? 1.2 * (1 - ahead / 8) * Math.exp(-(((d - i.d) / 2.5) ** 2)) * (d >= i.d ? 1 : -1) : 0;
    let ahd = speed, side = part;
    // Round each stone, as water flows round a post
    for (const o of [...STREAM.stones, STREAM.sprinkler]) {
      const ds = s - o.s, dd = d - o.d;
      if (Math.abs(ds) > 6) continue;
      const r = o.r + 0.5, r2 = Math.max(ds * ds + dd * dd, r * r), a = (speed * r * r) / (r2 * r2);
      ahd -= a * (ds * ds - dd * dd);
      // (dead ahead of the middle it still has to go one way: the side with more room)
      side -= a * 2 * ds * dd + (ds < 0 ? 0.9 * a * r * Math.max(0, r - Math.abs(dd)) * Math.sign(o.d || 1) : 0);
    }
    const th = this.headingAt(s), c = Math.cos(th), n = Math.sin(th);
    return { x: c * ahd - n * side, y: n * ahd + c * side };
  }

  stretchAt(s: number) { return [...STRETCHES].reverse().find((st) => s >= st.from) ?? STRETCHES[0]; }
}
