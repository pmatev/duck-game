/**
 * The pipe ride as one line (?level=pipes): the pipes that join on from each other, measured by a single distance
 * from the plughole's pipe. The water's ripples, foam and streaks all live on this line rather than in one pipe or
 * another, so nothing about them starts again where two pipes meet.
 *
 * Plain code (no drawing), so unit tests can check it. Distances are in units of 10 cm.
 */
import type { PipesLevel } from "./pipes";

/** How far each way (units) `RideLine.smooth` looks, and how far apart its samples are. */
const SMOOTH_REACH = 1.6, SMOOTH_STEP = 0.2;
/** Where on the line a pipe is put while nothing runs into it yet (the chute, until the long pipe turns for home): clear of the ride. */
const APART = -1000;

/** The samples `smooth` takes: a bell of weights, adding up to 1. None is at 0, so none is ever exactly on a joint. */
const BELL: { d: number; w: number }[] = [];
for (let d = -SMOOTH_REACH + SMOOTH_STEP / 2; d < SMOOTH_REACH; d += SMOOTH_STEP) BELL.push({ d, w: 1 + Math.cos((Math.PI * d) / SMOOTH_REACH) });
const total = BELL.reduce((t, b) => t + b.w, 0);
for (const b of BELL) b.w /= total;

export class RideLine {
  /** Which pipe each one runs into, and which runs into it (missing: none, or it's gone). */
  private readonly into = new Map<number, number>();
  private readonly from = new Map<number, number>();
  private readonly starts = new Map<number, number>();
  constructor(private readonly level: PipesLevel) { this.link(); }

  /** Look again at which pipes join which (the long pipe makes and drops pieces as the duck rides). */
  link() {
    const { level, into, from } = this;
    into.clear();
    from.clear();
    level.pipes.forEach((p, i) => {
      if (level.retired.has(i)) return;
      const n = level.pipeIndex(p.spec.next);
      if (n < 0 || level.retired.has(n)) return;
      into.set(i, n);
      from.set(n, i);
    });
  }

  /** The pipe that runs into pipe `i`, and the one it runs into (-1: none). */
  before(i: number) { return this.from.get(i) ?? -1; }
  after(i: number) { return this.into.get(i) ?? -1; }

  /** Fix pipe `i`'s place on the line: straight on from the pipe before it. */
  place(i: number) {
    const b = this.before(i), at = b >= 0 ? this.starts.get(b) : undefined;
    this.starts.set(i, i === 0 ? 0 : at === undefined ? APART : at + this.level.pipes[b].length);
  }
  /** How far along the line pipe `i` starts. */
  start(i: number) { return this.starts.get(i) ?? APART; }

  /** The point `s` along pipe `i` (before its start or past its end: in the pipes it joins, or the end of the last of them). */
  walk(i: number, s: number): { pipe: number; s: number } {
    const { pipes } = this.level;
    while (s < 0) {
      const b = this.before(i);
      if (b < 0) return { pipe: i, s: 0 };
      i = b;
      s += pipes[i].length;
    }
    while (s > pipes[i].length) {
      const a = this.after(i);
      if (a < 0) return { pipe: i, s: pipes[i].length };
      s -= pipes[i].length;
      i = a;
    }
    return { pipe: i, s };
  }

  /** `value` along the line, averaged softly round `s` along pipe `i`: it runs smoothly through the joints, and is the same at a joint from either side. */
  smooth(i: number, s: number, value: (pipe: number, s: number) => number) {
    let v = 0;
    for (const b of BELL) {
      const at = this.walk(i, s + b.d);
      v += b.w * value(at.pipe, at.s);
    }
    return v;
  }
}
