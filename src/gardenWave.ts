/**
 * The way out of the garden: Mum's quack sends a big wave across the pond. It picks everyone up, bursts through the
 * fence and climbs to the top of the water slide in the park next door, where the next level starts.
 *
 * Plain logic (no drawing). Distances are from the end of the stream, as for everything on the pond; heights are from
 * the pond's water.
 */
import * as THREE from "three";

const { smoothstep, lerp, clamp } = THREE.MathUtils;

/** The park next door, seen over the fence: where the slide's tower stands, and the size it's drawn at from here. */
export const PARK = { x: 185, scale: 0.6 };
/** The fence between the garden and the park, and how much of it (either side of the middle) the wave knocks out. */
export const FENCE = { x: 44, gap: 6.6 };

export const SURGE = {
  from: -1,
  /** How fast it runs: across the pond, and up to the slide (units/s). */
  slow: 8, fast: 27,
  /** Its height across the pond, and where it leaves the ground for the slide. */
  high: 4.5, climbFrom: 46,
  /** From its foot to its crest, the flat behind the crest, and where the water has all run out behind. */
  foot: 6, flat: 6.5, tail: 46,
  /** Half as wide: on the pond, through the fence, and at the slide. */
  wide: 12.3, gate: 6, narrow: 3.2,
  /** It's over this far short of the tower; the light starts to fill the picture this much earlier. */
  short: 6, light: 26,
};

/** The share of a climb done `u` of the way along it: easing in and out, steady between. */
function climbed(u: number) {
  const e = 0.25, k = clamp(u, 0, 1), x = Math.min(k, 1 - k), part = (x < e ? (x * x) / (2 * e) : x - e / 2) / (1 - e);
  return k > 0.5 ? 1 - part : part;
}

export class Surge {
  /** Where its crest is. */
  at = SURGE.from;
  on = false;

  /** `top`: how high it climbs, to the slide's top end. */
  constructor(readonly top: number) {}

  start() { this.on = true; this.at = SURGE.from; }
  reset() { this.on = false; this.at = SURGE.from; }

  get speed() { return lerp(SURGE.slow, SURGE.fast, smoothstep(this.at, 10, 90)); }
  get foot() { return this.at + SURGE.foot; }
  get end() { return PARK.x - SURGE.short; }
  get over() { return this.on && this.at >= this.end; }
  /** How much of the picture the light has filled (0..1). */
  get light() { return this.on ? smoothstep(this.at, this.end - SURGE.light, this.end - 2) : 0; }

  step(dt: number) { if (this.on) this.at = Math.min(this.end, this.at + this.speed * dt); }

  /** How high the crest is when it gets to `x`. */
  crestAt(x: number) {
    return SURGE.high * smoothstep(x, SURGE.from - 1, 28) + (this.top - SURGE.high) * climbed((x - SURGE.climbFrom) / (PARK.x - SURGE.climbFrom));
  }
  /** Half its width at `x`. */
  halfAt(x: number) {
    return x < FENCE.x ? lerp(SURGE.wide, SURGE.gate, smoothstep(x, 18, FENCE.x - 2)) : lerp(SURGE.gate, SURGE.narrow, smoothstep(x, FENCE.x, 150));
  }
  /** How high its water is over (x, y), y from the middle; 0 where there is none. */
  heightAt(x: number, y: number) {
    if (!this.on) return 0;
    const g = SURGE, back = this.at - x, u = Math.abs(y) / this.halfAt(x);
    if (back <= -g.foot || back >= g.tail || u >= 1) return 0;
    const along = back < 0 ? smoothstep(back, -g.foot, 0) : 1 - smoothstep(back, g.flat, g.tail);
    return Math.max(0, this.crestAt(x) * along * (1 - smoothstep(u, 0.85, 1)) - 0.4 * u * u * along);
  }
}
