/**
 * Level 2's map and tuning: the numbers that set how the pipes feel (PIPES), where every pipe runs, plus `Pipe`, a pipe's centre line sampled for riding along it.
 * The level's behaviour lives in src/pipes.ts, which re-exports all of this.
 *
 * Plain code (no drawing). Positions are Blender axes (x, y ground, z up), in units of 10 cm.
 */
import * as THREE from "three";
import { chutePoints, WIND_START, windStart } from "./pipesWind";

export const PIPES = {
  /** Pipe radius (units): storybook pipes 35 cm across (Peter's pick). */
  radius: 1.75,
  /** Resting water depth at the bottom of a pipe (units). Shallow, so the pipes feel roomy. */
  depth: 0.3,
  /** How quickly the duck's speed follows the water's (per second). */
  carry: 2.2,
  /** Paddling push along the pipe (units/s²), and the most it adds to or takes from the water's speed. */
  paddle: 4,
  paddleTop: 1.6,
  /** Extra water speed per unit of slope (steep runs are fast), and the fastest water anywhere (units/s). */
  slopeBoost: 7,
  maxWater: 7,
  /** Round the wall: what pulls the duck back to the bottom (units/s²), the steering push, damping, and the highest it rides (degrees). */
  wallGravity: 9,
  steer: 6,
  wallDamp: 3,
  maxAngle: 80,
  /** Surges: how much faster than the pipe's water they run (units/s), length (units), and the front part (units) where a duck catches and rides it. */
  surgeBoost: 2.5,
  surgeLength: 3,
  surgeFace: 0.9,
  /** Where a surfing duck sits behind the surge's front (units). */
  surfSeat: 0.45,
  /** The bath empties in glugs: one every glugEvery seconds (the first after glugFirst), glugHeight tall. */
  glugEvery: 5,
  glugFirst: 2,
  glugHeight: 1,
  /**
   * How high a surge lifts a pipe's water, per unit of its height. Under 1, so a surge rolls along the bottom half of the pipe rather than filling it.
   */
  surgeRise: 0.6,
  /** A U-bend lets the duck through only when the water there is at least trapFill above resting (a surge of 1 lifts it 0.6). */
  trapFill: 0.42,
  /** How far before the U-bend's bottom the duck waits (units). */
  trapWait: 1.2,
  /** Gravity down the plughole's shaft (units/s²): floatier than real (98) so the fall reads. */
  jumpGravity: 30,
  /**
   * The flush: the duck drops straight down the plughole's shaft from fallFrom units above the waste pipe's
   * water, still spinning from the whirlpool at spin radians/s. The spin dies away over spinFade seconds
   * once it lands, then the duck turns to face downstream.
   */
  fallFrom: 7,
  spin: 11,
  spinFade: 0.7,
} as const;

type V3 = [number, number, number];

export interface PipeSpec {
  name: string;
  points: V3[];
  /** Which way it heads at its start and its end, where it meets another pipe: both must agree, so they meet exactly in line. */
  heads?: [V3 | undefined, V3 | undefined];
  /** Water speed on the level (units/s). */
  flow: number;
  /** The speed it builds up to by its end, if it is pushed along harder and harder (units/s). */
  flowTo?: number;
  /** What the pipe runs into: another pipe, or the kitchen sink (the end of the ride). */
  next: string;
  /** Distance along the pipe of a U-bend's bottom, if it has one. */
  trapAt?: number;
  /** "plastic" or "iron": only the look. */
  kind: "plastic" | "iron";
}

/** Where the plughole's shaft comes down into the bath's waste pipe (Blender xy), just past the pipe's capped upstream end. */
export const PLUGHOLE = { x: 0, y: 0 };

/**
 * The spiral up to the kitchen, at the end of the ride: a helix south of the bath pipe, clear of the long pipe's grid.
 * Its centre and radius, the heights it starts and ends at, and its turns: starting on the west side heading south,
 * turning left all the way. It starts level (over `ease` of its length), so the chute's dive sweeps round into the climb.
 */
export const SPIRAL = { cx: 18, cy: -10, r: 4, bottom: 13, top: 30, turns: 1.5, ease: 0.25 };

function spiralPoints(): V3[] {
  const S = SPIRAL, n = 36, pts: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const f = i / n, a = Math.PI + f * S.turns * 2 * Math.PI;
    const climb = (f < S.ease ? (f * f) / (2 * S.ease) : f - S.ease / 2) / (1 - S.ease / 2);
    pts.push([S.cx + S.r * Math.cos(a), S.cy + S.r * Math.sin(a), S.bottom + (S.top - S.bottom) * climb]);
  }
  // Off the top of the helix, heading north: curving up into a riser, straight up at the kitchen sink's plughole
  const x = S.cx + S.r, y = S.cy, z = S.top;
  pts.push([x, y + 1.9, z + 1.3], [x, y + 3.2, z + 3], [x, y + 3.9, z + 5], [x, y + 4.2, z + 7]);
  return pts;
}

const spiral = spiralPoints();
/** Level, heading south: how the long pipe leaves its gate into the chute, and the chute meets the spiral. */
const SOUTH: V3 = [0, -1, 0];

/**
 * The route: plughole -> under the bath (U-bend) -> the long pipe (src/pipesWind.ts, made up as the duck rides it) ->
 * the chute, a dive down under the house -> the spiral, where the water is pushed up to the kitchen sink.
 */
export const PIPE_SPECS: PipeSpec[] = [
  {
    // (its `next` is the long pipe's first piece, set for each ride)
    name: "bath", kind: "plastic", flow: 1.6, next: "wind",
    points: [[-3, 0, 26.9], [0, 0, 26.7], [2, 0, 26.5], [3.6, 0, 25.5], [5.2, 0, 26.3],
      // (turning north on a quarter circle into the long pipe)
      [6.27, 0.21, 26.25], [7.18, 0.82, 26.2], [7.79, 1.73, 26.15], [7.99, 2.56, 26.12], windStart()],
    heads: [undefined, WIND_START],
  },
  // From the long pipe's gate down to the bottom of the spiral
  { name: "chute", kind: "plastic", flow: 3, flowTo: 5, next: "spiral", points: chutePoints(spiral[0]), heads: [SOUTH, SOUTH] },
  { name: "spiral", kind: "iron", flow: 5, flowTo: 7, next: "kitchen", points: spiral, heads: [SOUTH, undefined] },
];

export interface PipeSample { pos: THREE.Vector3; tangent: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; /** sideways curvature (1/units), + = bending right */ bend: number; water: number }

/** A smooth curve through `points` that sets off and arrives exactly along `heads` (left to its points where there's none). */
class PipeCurve extends THREE.CatmullRomCurve3 {
  constructor(points: THREE.Vector3[], [from, to]: [V3 | undefined, V3 | undefined]) {
    // An extra point beyond each end shapes the curve there: the mirror image of the point inside makes it head straight out
    const beyond = (end: THREE.Vector3, inside: THREE.Vector3, head?: V3) => {
      const v = inside.clone().sub(end);
      if (!head) return end.clone().sub(v);
      const h = new THREE.Vector3(...head).normalize();
      return end.clone().add(v).addScaledVector(h, -2 * v.dot(h));
    };
    const n = points.length;
    super([beyond(points[0], points[1], from), ...points, beyond(points[n - 1], points[n - 2], to)], false, "centripetal");
  }
  /** (only the stretch between the real ends) */
  override getPoint(t: number, out?: THREE.Vector3) {
    const spans = this.points.length - 1;
    return super.getPoint((1 + t * (spans - 2)) / spans, out);
  }
}

/** One pipe, sampled every `step` units along its centre line. */
export class Pipe {
  readonly curve: THREE.CatmullRomCurve3;
  readonly length: number;
  readonly samples: PipeSample[] = [];
  static readonly step = 0.1;

  constructor(readonly spec: PipeSpec) {
    this.curve = new PipeCurve(spec.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), spec.heads ?? [undefined, undefined]);
    this.length = this.curve.getLength();
    const n = Math.max(2, Math.ceil(this.length / Pipe.step));
    let prevRight = new THREE.Vector3(0, -1, 0);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const pos = this.curve.getPointAt(u);
      const tangent = this.curve.getTangentAt(u).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, new THREE.Vector3(0, 0, 1));
      if (right.lengthSq() < 1e-6) right.copy(prevRight); else right.normalize();
      prevRight = right;
      const up = new THREE.Vector3().crossVectors(right, tangent).normalize();
      const flow = spec.flow + ((spec.flowTo ?? spec.flow) - spec.flow) * u;
      const water = Math.min(PIPES.maxWater, flow + PIPES.slopeBoost * Math.max(0, -tangent.z));
      this.samples.push({ pos, tangent, right, up, bend: 0, water });
    }
    for (let i = 0; i <= n; i++) {
      const a = this.samples[Math.max(0, i - 2)], b = this.samples[Math.min(n, i + 2)];
      const ds = (Math.min(n, i + 2) - Math.max(0, i - 2)) * (this.length / n);
      this.samples[i].bend = ds > 0 ? b.tangent.clone().sub(a.tangent).dot(this.samples[i].right) / ds : 0;
    }
  }

  /** The sample nearest to `s` units along. */
  at(s: number): PipeSample {
    const n = this.samples.length - 1;
    return this.samples[Math.min(n, Math.max(0, Math.round((s / this.length) * n)))];
  }
}

/** Distance along the bath pipe of the U-bend's lowest point (for the trap). */
function trapBottom(p: Pipe) {
  let best = 0, low = Infinity;
  for (let i = 0; i < p.samples.length; i++) {
    const s = (i / (p.samples.length - 1)) * p.length;
    if (s < 4 || s > 12) continue;
    if (p.samples[i].pos.z < low) { low = p.samples[i].pos.z; best = s; }
  }
  return best;
}
PIPE_SPECS[0].trapAt = trapBottom(new Pipe(PIPE_SPECS[0]));
