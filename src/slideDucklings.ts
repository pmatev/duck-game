/**
 * The ten ducklings from the garden, sliding down behind the duck in two files: they do whatever it did where it did it
 * (hops, flips and skips over the pool), and gather round it when it comes to rest. Plain logic; src/slideView.ts draws them.
 */
import * as THREE from "three";
import { FLUME, type Kind } from "./slideCourse";

export const BROOD = {
  count: 10,
  /** How far behind the duck the first is, the gap to the next in its file (the files are half a gap out of step), and how far round the wall to either side (radians). */
  back: 1.6, gap: 1.2, side: 0.42,
  /** The highest up the wall they go (radians). */
  highest: 1.4,
  /** Resting round the duck: how far off (units), and how quickly they get there (units/s, and radians/s round it). */
  ring: 2.3, swim: 1.8, round: 1,
};

/** What the duck was doing at a spot. */
interface Mark { s: number; a: number; h: number; vh: number; flipping: number; flipSide: number }
export interface SlideDuckling extends Mark {
  /** The way it faces, from straight along the slide (radians, + = left). */
  turn: number;
  /** Set for one step: it hit the water. */
  splashed: boolean;
  /** 0..1, how far down the plughole it has gone. */
  down: number;
}
interface Leader extends Mark { rest: number }

/** The pool's across is measured in radians too: this many units each. */
export const PER = FLUME.radius - FLUME.depth;

export class Brood {
  readonly list: SlideDuckling[] = Array.from({ length: BROOD.count }, () => ({ s: 0, a: 0, h: 0, vh: 0, flipping: -1, flipSide: 0, turn: 0, splashed: false, down: 0 }));
  /** The way the duck has come, newest last. */
  private trail: Mark[] = [];

  /** `poolFrom`: where the slide ends and the pool begins. */
  constructor(private readonly poolFrom: number) {}

  /** Line them up behind the duck, wherever it has been put. */
  reset(duck: Leader) {
    this.trail = [];
    this.list.forEach((k, i) => Object.assign(k, this.placeBehind(duck, i), { turn: 0, splashed: false, down: 0 }));
  }

  /** `kindAt`: what the slide is like at a spot. Call `clearSplashes` before a batch of these. */
  step(dt: number, duck: Leader, kindAt: (s: number) => Kind) {
    if (duck.rest >= 0) { this.gather(dt, duck); return; }
    const { s, a, h, vh, flipping, flipSide } = duck;
    this.trail.push({ s, a, h, vh, flipping, flipSide });
    const last = s - BROOD.back - BROOD.gap * (BROOD.count / 2);
    while (this.trail.length > 2 && this.trail[1].s < last) this.trail.shift();
    this.list.forEach((k, i) => {
      const to = this.placeBehind(duck, i);
      const landed = k.vh < 0 && to.vh >= 0, jumped = kindAt(k.s) === "gap" && kindAt(to.s) !== "gap";
      Object.assign(k, to);
      k.splashed ||= landed || jumped;
    });
  }

  clearSplashes() { for (const k of this.list) k.splashed = false; }

  private placeBehind(duck: Mark, i: number): Mark {
    const s = duck.s - BROOD.back - (BROOD.gap * i) / 2, side = i % 2 ? 1 : -1;
    let mark = this.trail[0] ?? duck;
    for (let n = this.trail.length - 1; n >= 0; n--) if (this.trail[n].s <= s) { mark = this.trail[n]; break; }
    const next = this.trail[this.trail.indexOf(mark) + 1] ?? mark, u = next.s > mark.s ? THREE.MathUtils.clamp((s - mark.s) / (next.s - mark.s), 0, 1) : 0;
    const a = THREE.MathUtils.lerp(mark.a, next.a, u) + side * BROOD.side;
    // (the pool is flat: nothing to climb there)
    return { ...mark, s, a: s >= this.poolFrom ? a : THREE.MathUtils.clamp(a, -BROOD.highest, BROOD.highest), h: Math.max(0, THREE.MathUtils.lerp(mark.h, next.h, u)) };
  }

  /** The duck has stopped: swim round to a place each in a ring about it. */
  private gather(dt: number, duck: Mark) {
    const g = BROOD;
    this.list.forEach((k, i) => {
      const side = i % 2 ? 1 : -1, row = Math.floor(i / 2), x = k.s - duck.s, y = (k.a - duck.a) * PER;
      k.vh -= 24 * dt;
      k.h = Math.max(0, k.h + k.vh * dt);
      if (k.h <= 0) k.vh = 0;
      k.flipping = -1;
      // Round from behind it, each to its own side: 0 = straight behind, + = right
      const r = Math.hypot(x, y), round = Math.atan2(y, -x), wantRound = side * (row + 0.5) * (Math.PI / (g.count / 2));
      const toward = (from: number, to: number, most: number) => from + THREE.MathUtils.clamp(to - from, -most, most);
      const r2 = toward(r, g.ring, g.swim * dt), round2 = r > g.ring + 1.5 ? round : toward(round, wantRound, g.round * dt);
      const nx = -r2 * Math.cos(round2), ny = r2 * Math.sin(round2), moved = Math.hypot(nx - x, ny - y) > 0.3 * g.swim * dt;
      const face = moved ? Math.atan2(-(ny - y), nx - x) : Math.atan2(ny, -nx), d = face - k.turn;
      k.turn += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-5 * dt));
      k.s = duck.s + nx;
      k.a = duck.a + ny / PER;
    });
  }
}
