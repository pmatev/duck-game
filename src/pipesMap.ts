/**
 * Level 2's map and tuning: the numbers that set how the pipes feel (PIPES), where every pipe runs, and where
 * things sit in the chamber, plus `Pipe`, a pipe's centre line sampled for riding along it.
 * The level's behaviour lives in src/pipes.ts, which re-exports all of this.
 *
 * Plain code (no drawing). Positions are Blender axes (x, y ground, z up), in units of 10 cm.
 */
import * as THREE from "three";
import type { Bounds } from "./sim";
import { chutePoints, windStart } from "./pipesWind";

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
   * How high a surge lifts a pipe's water, per unit of its height (its height still sets how big a wave it makes
   * in the chamber). Under 1, so a surge rolls along the bottom half of the pipe rather than filling it.
   */
  surgeRise: 0.6,
  /** A U-bend lets the duck through only when the water there is at least trapFill above resting (a surge of 1 lifts it 0.6). */
  trapFill: 0.42,
  /** How far before the U-bend's bottom the duck waits (units). */
  trapWait: 1.2,
  /** Gravity in the air (units/s²): floatier than real (98) so the jump reads. The water shoots the duck out at least jumpSpeed, with a little hop. */
  jumpGravity: 30,
  jumpSpeed: 5,
  jumpHop: 1.5,
  /** Landing: share of the flight speed the duck keeps on the water, and the splash height per unit/s of fall. */
  landKeep: 0.5,
  splashPerSpeed: 0.05,
  /** A popped sock's wave (0..1 of a full run-up's bow wave), and seconds before the pipe jams again. */
  damWave: 1,
  damRefill: 8,
  /** A duck within damShove units of a popped sock is turned to face the burst and pushed off at damKick units/s. */
  damShove: 2.5,
  damKick: 2.6,
  /** How close to a dam (units along the wall) a bump has to be to pop it. */
  damReach: 1.2,
  /**
   * The flush: the duck drops straight down the plughole's shaft from fallFrom units above the waste pipe's
   * water, still spinning from the whirlpool at spin radians/s. The spin dies away over spinFade seconds
   * once it lands, then the duck turns to face downstream.
   */
  fallFrom: 7,
  spin: 11,
  spinFade: 0.7,
  /**
   * Rising water: a loose sock floats in the chamber. Pushed into the outfall's mouth it plugs it, and the chamber
   * fills at fillRate units/s up to floodTop, lifting the duck to the washing machine pipe high on the north wall.
   * The plug holds plugHold seconds (or until the duck bumps it out), then the chamber drains at drainRate.
   */
  fillRate: 0.45,
  floodTop: 2.4,
  drainRate: 0.6,
  plugHold: 40,
  /** Bumping the plug out takes a hit of at least unplugHit (0..1 of top speed), once it has been in unplugAfter seconds. */
  unplugHit: 0.35,
  unplugAfter: 1.5,
  /** The loose sock: its radius plus the duck's (contact distance), how much of the duck's push it takes, and its drag (1/s). */
  sockReach: 0.95,
  sockPush: 1.15,
  sockDrag: 1.2,
  /** Within sockPullReach units of the outfall's mouth, the outflow draws the sock in (units/s per second). */
  sockPullReach: 2.5,
  sockPull: 2.5,
  /**
   * The water swirling along the walls turns a sock that drifts within sockEddy units of one back out into the open
   * (sockEddyPush units/s per second at the wall, fading to nothing at sockEddy), so the duck can always get round
   * behind it. A sock pushed into a corner used to stay there for good. Not near the outfall, whose outflow draws it in.
   */
  sockEddy: 1.4,
  sockEddyPush: 3,
  /**
   * The washing machine set: when the machine empties (the duck reaching it starts a cycle, and it runs on its own
   * every setEvery seconds) it sends setCount surges setGap seconds apart down its pipe. Each one rolls out of the
   * mouth into the chamber as a wave of size setWave. Three catches in one set is the "surf the set" goal; a set
   * counts setLinger seconds after its last surge leaves.
   */
  setCount: 3,
  setGap: 1.6,
  setHeight: 1,
  setWave: 1,
  setEvery: 45,
  setFirst: 20,
  setLinger: 5,
  /**
   * The kitchen pipe, behind the kitchen sock: a short flat run with an air vent at ventAt units from its mouth,
   * then a steep riser up to the kitchen sink's plughole. Every burpEvery seconds the vent burps a big bubble;
   * a duck within ventReach of it is bounced up the pipe at burpSpeed for burpTime seconds, enough to reach the
   * sink, where it peeks out for peekTime seconds before the water takes it back down.
   */
  ventAt: 1.8,
  ventReach: 0.8,
  burpEvery: 3.5,
  burpSpeed: 9,
  burpTime: 1.8,
  peekTime: 2,
  /** Echo squeak: a squeak in the chamber runs down every pipe; ones that lead somewhere new glow for echoTime seconds. */
  echoTime: 2.5,
  /**
   * Stacking a monster wave: a wave at least chainPop high reaching a sock knocks it out, and its burst meets
   * the wave head-on. A duck surfing that wave (or off it under surfedAgo seconds) within monsterReach of the
   * sock is thrown up by the stacked peak at monsterUp units/s (and monsterOn towards the wall), up onto the
   * high ledge above the sock. Any push on the stick hops it back down after ledgeSettle seconds.
   */
  chainPop: 0.5,
  monsterReach: 2.2,
  surfedAgo: 0.6,
  monsterUp: 11,
  monsterOn: 1.2,
  ledgeSettle: 0.6,
  /**
   * The gutter pipe, behind the gutter sock: a snug downpipe (gutterRadius) that climbs gently south to a drain
   * grate in the garden. Its trickle is slow enough to paddle up. At the top the duck peeks out through the grate
   * for gullyPeek seconds (lifted gullyRise units into the grate's shaft), then a rain shower (showerHeight) comes
   * down the gutter and sweeps the duck onto it, surfing back down into the chamber, where it rolls out as a wave
   * of showerWave.
   */
  gutterRadius: 0.85,
  gullyPeek: 3,
  gullyRise: 1.25,
  showerHeight: 1,
  showerWave: 0.8,
  /**
   * The finale (Peter's pick, "Garden stream finale"): the outfall shoots the duck out into the garden stream.
   * It splashes down and floats south with the stream at streamFlow units/s; left/right steer it across at
   * streamSteer. finaleAfter seconds after the splash the to-do list comes up with "Ride again".
   */
  streamFlow: 0.9,
  /** Shooting out of the outfall: at least gardenSpeed, with gardenHop more lift than a jump into the chamber, so it clears the bank. */
  gardenSpeed: 6,
  gardenHop: 3,
  streamSteer: 1.6,
  finaleAfter: 2.5,
} as const;

type V3 = [number, number, number];

export interface PipeSpec {
  name: string;
  points: V3[];
  /** Water speed on the level (units/s). */
  flow: number;
  /** What the pipe runs into: another pipe, the chamber (the duck flies out) or the open air. */
  next: string | "chamber" | "daylight";
  /** Distance along the pipe of a U-bend's bottom, if it has one. */
  trapAt?: number;
  /** "plastic", "iron" or "clay": only the look. */
  kind: "plastic" | "iron" | "clay";
  /** Its lower end opens into the chamber, so when the chamber floods the water backs up it and lies still. */
  floods?: boolean;
  /** Its own radius (units), if narrower than the storybook pipes', and its own extra speed per unit of slope. */
  radius?: number;
  slopeBoost?: number;
}

/** A pipe's radius (units). */
export function radiusOf(spec: PipeSpec) { return spec.radius ?? PIPES.radius; }

/** Where the plughole's shaft comes down into the bath's waste pipe (Blender xy), just past the pipe's capped upstream end. */
export const PLUGHOLE = { x: 0, y: 0 };

/** The chamber's water (Blender xy), its surface height, and its wall tops. */
export const CHAMBER: Bounds & { z: number; wall: number } = { minX: 27, maxX: 39, minY: -5, maxY: 5, z: 0, wall: 4 };

export interface DamSpec { name: string; x: number; y: number; /** which wall: the side's axis and which way is into the water */ axis: "x" | "y"; away: 1 | -1 }
export const DAMS: DamSpec[] = [
  // Facing each other across the chamber, so their waves meet head-on in the middle and stack
  { name: "kitchen", x: 33, y: CHAMBER.maxY, axis: "y", away: -1 },
  { name: "gutter", x: 33, y: CHAMBER.minY, axis: "y", away: 1 },
];
/** The garden stream the outfall pours into: it runs south between fromX and toX, its water at z, and slows to a stop at endY. */
export const STREAM = { fromX: 56.2, toX: 62.5, water: -2.6, endY: -34 };

/** Where the outfall leaves the chamber (east wall), and how wide its mouth is (units). */
export const OUTFALL = { y: 2, halfWidth: 1.1 };
/**
 * The washing machine pipe: its mouth high on the chamber's north wall (centre height mouthZ, so its water is
 * out of reach until the chamber floods), and where the loose sock starts.
 */
export const WASHER = { x: 29.5, mouthZ: 3.6, halfWidth: 1.1 };
export const SOCK_START = { x: 34.5, y: -1.75 };
/** The high ledge: a brick shelf along the south wall above the gutter sock, its top at z. */
export const LEDGE = { minX: 31.2, maxX: 34.8, minY: CHAMBER.minY, maxY: CHAMBER.minY + 1.1, z: 1.6 };

/** The kitchen pipe's mouth: behind the kitchen sock on the north wall, at water level. */
export const KITCHEN = { x: 33, halfWidth: 1.1 };
/** The gutter pipe's mouth, behind the gutter sock on the south wall under the high ledge (its centre at mouthZ). */
export const GUTTER = { x: 33, halfWidth: 0.9, mouthZ: CHAMBER.z + PIPES.gutterRadius - PIPES.depth };
/** The drain grate at the gutter's top, in the garden lawn (Blender xy, the lawn's height there). */
export const GRATE = { x: 33.6, y: -14.2, z: 4.3 };

/** The helix of the big drop: centre, radius, start and end height, turns (whole turns, so it ends heading east towards the chamber). */
const HELIX = { cx: 18, cy: 6, r: 4, top: 22.5, bottom: 4, turns: 2 };

function helixPoints(): V3[] {
  const pts: V3[] = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const f = i / n;
    const a = -Math.PI / 2 + f * HELIX.turns * 2 * Math.PI; // starts south of the centre, heading east, turning anticlockwise
    pts.push([HELIX.cx + HELIX.r * Math.cos(a), HELIX.cy + HELIX.r * Math.sin(a), HELIX.top + (HELIX.bottom - HELIX.top) * f]);
  }
  return pts;
}

const helix = helixPoints();
const helixEnd = helix[helix.length - 1];

/**
 * The grey-box route: plughole -> under the bath (U-bend) -> the long pipe (src/pipesWind.ts, made up as the duck rides it) ->
 * the chute -> the big drop -> the chamber; outfall -> the garden stream ("daylight").
 */
export const PIPE_SPECS: PipeSpec[] = [
  {
    // (its `next` is the long pipe's first piece, set for each ride)
    name: "bath", kind: "plastic", flow: 1.6, next: "wind",
    points: [[-3, 0, 26.9], [0, 0, 26.7], [2, 0, 26.5], [3.6, 0, 25.5], [5.2, 0, 26.3],
      // (turning north on a quarter circle into the long pipe)
      [6.27, 0.21, 26.25], [7.18, 0.82, 26.2], [7.79, 1.73, 26.15], [7.99, 2.56, 26.12], windStart()],
  },
  // From the long pipe's gate down to the top of the big drop
  { name: "chute", kind: "plastic", flow: 1.8, next: "drop", points: chutePoints(helix[0]) },
  { name: "drop", kind: "iron", flow: 2, next: "spout", points: helix },
  {
    name: "spout", kind: "iron", flow: 2, next: "chamber",
    points: [helixEnd, [helixEnd[0] + 3, helixEnd[1] - 0.3, 3.6], [24, 0.6, 3.1], [CHAMBER.minX, 0, 2.6]],
  },
  {
    name: "outfall", kind: "clay", flow: 1.8, next: "daylight",
    points: [[CHAMBER.maxX, OUTFALL.y, CHAMBER.z], [42, OUTFALL.y, -0.15], [46, 3.6, -0.4], [50, 3.6, -0.65], [55, 2.4, -0.95]],
  },
  {
    // From the kitchen sink's plughole: down a steep riser, then a short flat run to its mouth behind the kitchen sock
    name: "kitchen", kind: "iron", flow: 0.6, next: "chamber", floods: true,
    points: [[KITCHEN.x, 11.8, 14], [KITCHEN.x, 11, 11.5], [KITCHEN.x, 10.8, 8], [KITCHEN.x, 10.4, 4.8], [KITCHEN.x, 9.2, 2.3],
      [KITCHEN.x, 7.6, 1.42], [KITCHEN.x, 6.3, 1.34], [KITCHEN.x, CHAMBER.maxY, 1.3]],
  },
  {
    // From the drain grate in the garden, gently down and round under the house to its mouth behind the gutter sock
    name: "gutter", kind: "iron", flow: 0.2, slopeBoost: 0.4, next: "chamber", floods: true, radius: PIPES.gutterRadius,
    points: [[GRATE.x, GRATE.y, 3.05], [GRATE.x, -13, 2.95], [34.6, -10.8, 2.3], [34.4, -8.4, 1.5], [33.3, -6.4, GUTTER.mouthZ + 0.08], [GUTTER.x, CHAMBER.minY, GUTTER.mouthZ]],
  },
  {
    // From the washing machine down to its mouth high in the chamber's north wall; only reachable when the chamber floods
    name: "washer", kind: "plastic", flow: 0.3, next: "chamber", floods: true,
    points: [[WASHER.x, 13, WASHER.mouthZ + 0.35], [WASHER.x, 10, WASHER.mouthZ + 0.2], [WASHER.x, 7.5, WASHER.mouthZ + 0.06], [WASHER.x, CHAMBER.maxY, WASHER.mouthZ]],
  },
];

export interface PipeSample { pos: THREE.Vector3; tangent: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; /** sideways curvature (1/units), + = bending right */ bend: number; water: number }

/** One pipe, sampled every `step` units along its centre line. */
export class Pipe {
  readonly curve: THREE.CatmullRomCurve3;
  readonly length: number;
  readonly samples: PipeSample[] = [];
  static readonly step = 0.1;

  constructor(readonly spec: PipeSpec) {
    this.curve = new THREE.CatmullRomCurve3(spec.points.map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, "centripetal");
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
      const water = Math.min(PIPES.maxWater, spec.flow + (spec.slopeBoost ?? PIPES.slopeBoost) * Math.max(0, -tangent.z));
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
