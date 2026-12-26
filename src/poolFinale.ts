/**
 * The swimming pool's finale: with all four chains off, the giant plug comes out and everything afloat spins down the
 * hole, the nearest first and the duck last of all. Plain code, stepped by src/pool.ts, which moves the duck itself.
 */
import * as THREE from "three";

const { clamp, lerp, smoothstep } = THREE.MathUtils;

export const FINALE = {
  /** Seconds until the first thing goes down, and the last. */
  first: 4.5, last: 13,
  /** How fast things go round: at first, and by the hole (units/s). How close they come before they drop in. */
  slow: 3.5, fast: 9, hole: 2,
  /** Until the rest has gone the duck rides round the rim, no closer than this. Then it's drawn in harder over this many seconds. */
  rim: 3.4, reel: 2.5,
  /** How much the whirlpool draws the duck in, next to how fast it spins it: before and after the rest has gone. */
  loose: 0.3, tight: 1.8,
  /** Seconds a thing takes to shrink down the hole, and from the duck going down until the bath. */
  drop: 0.45, leave: 1.5,
} as const;

/** Anything afloat that can be swept along. */
export interface Swept { x: number; y: number; turn?: number }
interface Ride { o: Swept; r: number; a: number; goes: number; gone: number }

export class PoolFinale {
  t = 0;
  private readonly rides: Ride[];
  private readonly byThing = new Map<Swept, Ride>();

  constructor(private readonly x: number, private readonly y: number, things: readonly Swept[], private readonly keepIn: (o: Swept) => void) {
    this.rides = things.map((o) => ({ o, r: Math.hypot(o.x - x, o.y - y), a: Math.atan2(o.y - y, o.x - x), goes: 0, gone: 0 })).sort((p, q) => p.r - q.r);
    this.rides.forEach((k, i) => { k.goes = lerp(FINALE.first, FINALE.last, i / Math.max(1, this.rides.length - 1)); this.byThing.set(k.o, k); });
  }

  /** Things still going round. */
  get left() { return this.rides.filter((k) => this.t < k.goes).length; }

  /** 1 while a thing is afloat, shrinking to 0 as it drops down the hole. */
  size(o: Swept) { return clamp(1 - (this.byThing.get(o)?.gone ?? 0) / FINALE.drop, 0, 1); }

  /** How much the duck is drawn in (see FINALE.loose); ever harder, so that nobody can paddle round for good. */
  get pull() { return lerp(FINALE.loose, FINALE.tight, smoothstep(this.t - FINALE.last, 0, FINALE.reel)) + Math.max(0, this.t - FINALE.last - FINALE.reel); }

  /** `level`: how hard it swirls (0..1). Returns how many dropped in. */
  step(dt: number, level: number) {
    this.t += dt;
    let dropped = 0;
    for (const k of this.rides) {
      const how = Math.min(1, this.t / k.goes), r = lerp(k.r, FINALE.hole, how ** 1.7), v = level * lerp(FINALE.slow, FINALE.fast, how);
      if (how >= 1) { if (!k.gone) dropped++; k.gone += dt; }
      k.a += (v / Math.max(r, 2.5)) * dt;
      const inner = r * this.size(k.o);
      k.o.x = this.x + inner * Math.cos(k.a); k.o.y = this.y + inner * Math.sin(k.a);
      if (k.o.turn !== undefined) k.o.turn += (0.6 * v / Math.max(r, 2.5)) * dt;
      this.keepIn(k.o);
    }
    return dropped;
  }
}
