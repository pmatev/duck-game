/**
 * Soap foam and bubbles on the pipes' water (?level=pipes): the bath's foam (src/foam.ts), drifting down the ride.
 * It lives on the ride's line (src/pipesRide.ts; x across the water, y along the whole ride) in a stretch that keeps up
 * with the duck, so it floats from one pipe into the next. Foam left behind goes; new clumps froth up far ahead.
 *
 * Plain code (no drawing), so unit tests can check it.
 */
import { Foam, FOAM } from "./foam";
import { FLOW, SHEET_HALF } from "./pipesFlow";

export const SOAP = {
  /** The stretch with foam: this far behind the duck and ahead of it (units; ahead is where the fog closes in). */
  behind: 8,
  ahead: 30,
  /** New foam ahead comes a clump at a time, one for each this many units. */
  clump: 4,
  /** The duck further than this from where it last was (units) has been put somewhere new: fresh foam there. */
  jump: 5,
};

/** Where the water starts and ends on the ride's line, as far as it is drawn. */
export interface Reach { from: number; to: number }

export class PipeSoap {
  foam!: Foam;
  private y = NaN;
  private lo = 0;
  private hi = 0;
  /** Water that has come into the stretch without foam yet: ahead (units), and from upstream (puffs). */
  private bareAhead = 0;
  private owed = 0;

  constructor(y: number, reach: Reach) { this.fresh(y, reach); }

  private stretch(y: number, reach: Reach) { return { lo: Math.max(reach.from, y - SOAP.behind), hi: Math.min(reach.to, y + SOAP.ahead) }; }

  /** Spread fresh foam round the duck. */
  private fresh(y: number, reach: Reach) {
    const w = SHEET_HALF * 0.55, { lo, hi } = this.stretch(y, reach);
    Object.assign(this, { y, lo, hi, bareAhead: 0, owed: 0 });
    const count = Math.min(FLOW.pipeFoamMax, Math.round((hi - lo) * FLOW.pipeFoam));
    this.foam = new Foam({ minX: -w, maxX: w, minY: lo, maxY: hi }, 13, undefined, count, { bubbles: FLOW.bubbles });
  }

  /**
   * Advance by dt with the duck `y` along the ride. `duck`: its place and speed, if it's on the water;
   * `flowAt`: how fast the foam is carried along there (units/s).
   */
  step(dt: number, y: number, reach: Reach, duck: { x: number; y: number; vx: number; vy: number } | undefined, flowAt: (y: number) => number) {
    if (!(Math.abs(y - this.y) <= SOAP.jump)) this.fresh(y, reach);
    this.y = y;
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05); // (as the duck and the foam do after a long pause)
    const driftAt = (at: number) => Math.min(flowAt(at), FOAM.maxSpeed);
    const { foam } = this, { lo, hi } = this.stretch(y, reach), was = { lo: this.lo, hi: this.hi };
    this.lo = lo;
    this.hi = hi;
    foam.bounds.minY = reach.from;
    foam.bounds.maxY = reach.to;
    foam.step(dt, duck, (_x, at) => ({ flowX: 0, flowY: flowAt(at) }));
    // Gone: left behind, or carried past the end of the water drawn
    for (let i = foam.puffs.length - 1; i >= 0; i--) if (foam.puffs[i].y < lo - 0.01 || foam.puffs[i].y > reach.to - 0.6) foam.puffs.splice(i, 1);
    // The stretch reaches further than the foam at its far end has drifted: a new clump for each bare bit
    this.bareAhead = Math.max(0, this.bareAhead + hi - was.hi - driftAt(hi) * dt);
    for (; this.bareAhead >= SOAP.clump; this.bareAhead -= SOAP.clump) {
      this.froth(Math.round(SOAP.clump * FLOW.pipeFoam), hi - this.bareAhead + SOAP.clump / 2);
    }
    // Water flowing in from upstream (while the duck is slower than the foam) brings foam with it
    this.owed = Math.max(0, this.owed + (driftAt(lo) * dt - (lo - was.lo)) * FLOW.pipeFoam);
    for (; this.owed >= 1; this.owed--) this.froth(1, lo + 1.3);
  }

  /** `n` puffs in a clump round `y`, swelling up from nothing. */
  private froth(n: number, y: number) {
    for (let i = 0; i < n && this.foam.puffs.length < FLOW.pipeFoamMax; i++) this.foam.spawn(0, y, 1);
  }

  /** Share of the foam in the last fifth of its stretch (it never piles up there). */
  atEnd() {
    const P = this.foam.puffs, from = this.lo + 0.8 * (this.hi - this.lo);
    return P.length ? P.filter((p) => p.y > from).length / P.length : 0;
  }
}
