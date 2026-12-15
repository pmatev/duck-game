/**
 * Level 2 grey-box: the pipes under the house (plan: "Duck game: level 2, the pipes").
 *
 * The duck rides one-way water down a run of round pipes, then drops into a brick junction chamber.
 *   - In a pipe the duck has a place along it (`s`), a speed along it, and an angle round the pipe wall
 *     (0 = the bottom, positive = up the right-hand wall). Water flows downhill, faster on steep runs, and
 *     carries the duck; paddling adds a little either way. Bends throw the duck up the outside wall
 *     (half-pipe carving) and steering pushes it round the wall.
 *   - Surges are waves running down a pipe. One that reaches a paddling duck is caught and surfed at the
 *     wave's speed; a duck waiting at the U-bend is swept through by any surge big enough to fill it.
 *   - A pipe that ends in the chamber throws the duck out in an arc; it lands with a splash and paddles
 *     about as in the bath (DuckSim and Waves on the chamber's water).
 *   - Socks jam two side pipes. Bump one and the water behind it bursts out as a wave; two waves meeting
 *     stack up. Paddle into the outfall pipe to ride out into the garden stream: the level's finale.
 *
 * Plain code on a fixed step (no drawing), so play tests and unit tests can inspect it.
 * Positions are Blender axes (x, y ground, z up), in units of 10 cm.
 */
import * as THREE from "three";
import { DuckSim, EDGE_PAD, type Bounds } from "./sim";
import { Waves } from "./waves";
import { WIND, WindRoute, buttonSpot, chutePoints, windStart } from "./pipesWind";
import { seeded } from "./pipesLight";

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

/** A surge: its front is `front` along pipe `pipe`. `out` once its front has poured out of the pipe's end (its tail is still in it). */
export interface Surge { pipe: number; front: number; height: number; speed: number; length: number; out?: boolean }

export type Mode = "fall" | "pipe" | "air" | "chamber" | "ledge" | "daylight";

export interface PipesState {
  mode: Mode;
  pipe: string;
  s: number;
  /** Speed along the pipe (units/s), and the water's there. */
  speed: number;
  water: number;
  /** Degrees round the pipe wall: 0 = the bottom, + = up the right-hand wall. */
  angle: number;
  surfing: boolean;
  /** Waiting at the U-bend for a surge. */
  waiting: boolean;
  /** Water height above resting at the duck (units). */
  level: number;
  x: number; y: number; z: number;
  heading: number;
  squeak: number;
  /** Tallest wave in the chamber (units), and which socks are out. */
  chamberPeak: number;
  dams: { name: string; popped: boolean }[];
  /** Times the duck has reached the chamber, and the garden stream. */
  landings: number;
  exits: number;
  t: number;
  /** The chamber's flood (units above normal), the loose sock, and whether the duck has floated up to the washing machine. */
  flood: number;
  sock: { x: number; y: number; plugged: boolean };
  washerReached: boolean;
  /** The washing machine set: catches so far in the running set, whether one is running, and whether three have been caught in one. */
  setCatches: number;
  setLive: boolean;
  /** Lost things picked up, and which to-do goals are done. */
  found: string[];
  goalsDone: string[];
  /** Thrown onto the high ledge by a stacked monster wave. */
  monsterWave: boolean;
  /** The kitchen pipe: reached the sink, riding a burp up, peeking out of the sink; and which mouths glow after an echo squeak. */
  kitchenReached: boolean;
  /** Peeked out of the garden's drain grate. */
  gutterReached: boolean;
  lifting: boolean;
  peeking: boolean;
  echo: string[];
  setSurfed: boolean;
  /** Which way the duck faces along its pipe: 1 downstream, -1 upstream. */
  facing: number;
  /** Afloat on the garden stream, and the finale's to-do list showing. */
  afloat: boolean;
  finished: boolean;
  /** The whirlpool's spin still on the duck (radians/s), and how far it still has to fall (units). */
  spinRate: number;
  fallHeight: number;
  /** The long pipe: lost buttons caught on this ride, how many it takes, and whether it has turned for home. */
  buttons: number;
  buttonsNeeded: number;
  homeward: boolean;
  /** The ride level is over: the duck has shot out of the spout (the hub level loads). */
  rideOver: boolean;
}

const UP_KEYS = ["ArrowUp", "KeyW"], DOWN_KEYS = ["ArrowDown", "KeyS"], LEFT_KEYS = ["ArrowLeft", "KeyA"], RIGHT_KEYS = ["ArrowRight", "KeyD"];

export class PipesLevel {
  readonly pipes: Pipe[];
  readonly surges: Surge[] = [];
  readonly chamberWaves = new Waves(CHAMBER);
  readonly chamberSim: DuckSim;
  readonly dams = DAMS.map((d) => ({ ...d, popped: false, refill: 0, burst: 0 }));
  mode: Mode = "fall";
  /** The fall down the plughole: height above the waste pipe's water (units) and speed (units/s, + = down). */
  fallHeight: number = PIPES.fallFrom;
  fallSpeed = 0;
  /** The whirlpool's spin, carried down with the duck: extra turn (radians) and how fast it turns. */
  spinAngle = 0;
  spinRate: number = PIPES.spin;
  pipe = 0;
  s = 0;
  v = 0;
  /** Which way the duck faces along the pipe: 1 downstream (the usual), -1 upstream (paddling up the washing machine pipe). */
  facing = 1;
  /** Rising water: how far the chamber has filled above normal, and the loose sock that plugs the outfall. */
  flood = 0;
  readonly sock = { pos: new THREE.Vector2(SOCK_START.x, SOCK_START.y), vel: new THREE.Vector2(), plugged: false, held: 0, /** seconds before the outflow can draw it back in after it pops out */ cool: 0 };
  washerReached = false;
  /** The washing machine: seconds to its next cycle, surges still to send in this set and when, and the set's catches. */
  washerIn: number = PIPES.setFirst;
  readonly set = { left: 0, nextIn: 0, live: 0, catches: 0, best: 0, /** when its last wave rolled into the chamber */ waveAt: -Infinity };
  setSurfed = false;
  /** The kitchen pipe: seconds to the vent's next burp, the duck's ride up on a burp, its peek out of the sink, and the goal. */
  burpIn: number = PIPES.burpEvery;
  lift = 0;
  peek = 0;
  kitchenReached = false;
  /** Peeked out of the garden's drain grate at the top of the gutter pipe. */
  gutterReached = false;
  /** Stacked a monster wave (thrown onto the ledge by it), and how long the duck has sat on the ledge. */
  monsterWave = false;
  ledgeFor = 0;
  /** Lost things picked up, and the to-do list's other ticks. */
  readonly found = new Set<string>();
  /** Set for one step when a lost thing is picked up (its name). */
  picked: string | null = null;
  /**
   * The long pipe (src/pipesWind.ts): its pieces on this ride (indices into `pipes`, oldest first), pieces no longer
   * drawn (the view drops their meshes), the lost buttons lying in it, and how many have been caught this ride.
   */
  readonly need: number;
  private seed: number;
  private ride = 0;
  private route!: WindRoute;
  private rand!: () => number;
  windPieces: number[] = [];
  /** Which piece of the long pipe has the duck reached (index into windPieces; -1 before it). */
  private reached = -1;
  private windDone = false;
  readonly retired = new Set<number>();
  buttons: Button[] = [];
  caught = 0;
  /** Caught all the buttons on some ride (for the to-do list). */
  buttonsDone = false;
  passedUBend = false;
  rodeDrop = false;
  private ledgeArmed = false;
  /** Seconds since the duck last surfed in the chamber. */
  private sinceSurf = Infinity;
  /** The last echo squeak: seconds since, and which pipes' mouths glow back (they lead somewhere not yet found). */
  echo = { age: Infinity, glowing: [] as string[] };
  private wasSurfing = false;
  angle = 0;
  angleVel = 0;
  surfing: Surge | null = null;
  waiting = false;
  squeak = 0;
  t = 0;
  landings = 0;
  exits = 0;
  /** Set for one step when something happens that the view shows: the duck landed (fall speed), or a sock popped. */
  splashed = 0;
  popped: string | null = null;
  readonly air = { pos: new THREE.Vector3(), vel: new THREE.Vector3() };
  /** Out in the garden: flying from the outfall's end, then afloat on the stream, and for how long. */
  readonly garden = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), afloat: false, for: 0, heading: new THREE.Vector3(0, -1, 0),
    /** Which ways screen-right and screen-up point on the stream (Blender xy, unit), set by the camera: the stick steers across it. */
    right: new THREE.Vector2(-1, 0), ahead: new THREE.Vector2(0, -1) };
  /** Floating down the garden stream long enough for the finale's to-do list and "Ride again". */
  get finished() { return this.mode === "daylight" && this.garden.afloat && this.garden.for >= PIPES.finaleAfter; }
  private glugIn: number = PIPES.glugFirst;
  readonly keys = new Set<string>();
  readonly stick = new THREE.Vector2();

  /**
   * `forward`: which way screen-up points on the chamber's water (Blender xy), for paddling there. `need`: buttons to
   * catch on the long pipe before it turns for home (0: straight home); `seed`: its twists and turns. `part`: which of
   * the two levels this is (Peter's split): the ride, from the plughole until the duck shoots out of the spout, or the
   * hub, the chamber with its socks and side pipes, which starts with the duck flying in from the spout. Left out,
   * the whole route in one (for tests).
   */
  constructor(forward: THREE.Vector2, opts: { need?: number; seed?: number; part?: Part } = {}) {
    this.pipes = PIPE_SPECS.map((p) => new Pipe({ ...p }));
    this.chamberSim = new DuckSim(CHAMBER, forward, new THREE.Vector2((CHAMBER.minX + CHAMBER.maxX) / 2, 0), 0);
    this.need = opts.need ?? WIND.need;
    this.seed = opts.seed ?? 1;
    this.part = opts.part;
    if (this.part === "hub") this.flyIn();
    else this.startWind();
  }
  readonly part?: Part;
  /** The ride is over: the duck has shot out of the spout (the hub level takes over from here). */
  rideOver = false;

  /** The hub's start: shot out of the spout's mouth, flying into the chamber. */
  private flyIn() {
    this.mode = "pipe";
    this.pipe = this.pipeIndex("spout");
    this.s = this.current.length;
    this.v = this.current.at(this.s).water;
    this.angle = this.angleVel = 0;
    this.spinRate = this.spinAngle = 0;
    this.leavePipe();
  }

  /** A fresh long pipe for a new ride: new twists and turns, no buttons caught yet. */
  private startWind() {
    for (const i of this.windPieces) this.retired.add(i);
    this.surges.splice(0, this.surges.length, ...this.surges.filter((g) => !this.retired.has(g.pipe)));
    this.rand = seeded(this.seed * 7919 + this.ride++ * 104729);
    this.route = new WindRoute(this.rand);
    this.windPieces = [];
    this.windFirst = [];
    this.buttons = [];
    this.caught = 0;
    this.reached = -1;
    this.windDone = false;
    this.addPiece();
    this.pipes[0].spec.next = this.pipes[this.windPieces[0]].spec.name;
    this.windAhead();
  }

  /** Make the long pipe's next piece (the last one leads into the chute), maybe with a button in it. */
  private addPiece() {
    const home = this.caught >= this.need;
    const piece = this.route.piece(home);
    const name = `wind${this.ride}.${this.windPieces.length}`;
    const pipe = new Pipe({ name, kind: "plastic", flow: home ? WIND.homeFlow : WIND.flow, next: piece.final ? "chute" : `wind${this.ride}.${this.windPieces.length + 1}`, points: piece.points });
    this.pipes.push(pipe);
    this.windPieces.push(this.pipes.length - 1);
    this.windFirst.push(piece.first);
    if (piece.final) this.windDone = true;
    // A button in some pieces, and always after two without (none once enough are caught)
    const recent = this.windPieces.slice(-3, -1);
    const due = recent.length === 2 && !this.buttons.some((b) => recent.includes(b.pipe));
    if (!home && !piece.final && (this.rand() < WIND.buttonChance || due)) {
      const { s, angle } = buttonSpot(this.rand, pipe.length, (at) => pipe.at(at).bend);
      this.buttons.push({ pipe: this.pipes.length - 1, s, angle, colour: Math.floor(this.rand() * 1000), taken: false });
    }
  }
  private windFirst: number[] = [];

  /** All the buttons caught: the piece made but not yet drawn is made again, heading home. */
  private turnForHome() {
    const last = this.windPieces.length - 1;
    if (this.windDone || last <= this.reached + 1) return;
    this.retired.add(this.windPieces[last]);
    this.route.unmake(this.windFirst[last]);
    this.windPieces.pop();
    this.windFirst.pop();
    this.buttons = this.buttons.filter((b) => !this.retired.has(b.pipe));
    this.windAhead(); // (made again under the same name, so the piece before leads into it)
  }

  /**
   * Keep two pieces made ahead of the one the duck is in (the view draws a piece once the one after it is made, so the
   * next is always drawn, lit to match where they join), and forget old ones.
   */
  private windAhead() {
    if (!this.route) return; // (the hub has no long pipe)
    const k = this.windPieces.indexOf(this.pipe);
    if (k > this.reached) this.reached = k;
    while (!this.windDone && this.windPieces.length < this.reached + 3) this.addPiece();
    // Pieces two behind the duck are out of sight: drop them, and let the pipe use their cells again
    for (let i = 0; i < this.reached - 1; i++) {
      const p = this.windPieces[i];
      if (this.retired.has(p)) continue;
      this.retired.add(p);
      this.route.forget(this.windFirst[i + 1]);
    }
  }

  /** The long pipe's piece the duck is in, counted from its start (-1: not in it). */
  windPiece(index = this.pipe) { return this.windPieces.indexOf(index); }

  pipeIndex(name: string) {
    if (name === "wind") return this.windPieces[0] ?? -1;
    // (the newest of that name: a long pipe's piece made again heading home keeps its name)
    for (let i = this.pipes.length - 1; i >= 0; i--) if (this.pipes[i].spec.name === name) return i;
    return -1;
  }
  get current() { return this.pipes[this.pipe]; }

  keyDown(code: string) {
    this.keys.add(code);
    this.chamberSim.keyDown(code);
    if (code === "Space") this.squeakAloud();
  }
  keyUp(code: string) { this.keys.delete(code); this.chamberSim.keyUp(code); }
  releaseAll() { this.keys.clear(); this.stick.set(0, 0); this.chamberSim.releaseAll(); }
  setStick(x: number, y: number) { this.stick.set(x, y); this.chamberSim.setStick(x, y); }
  squeakNow() { this.squeak = 1; this.chamberSim.squeakNow(); }
  /** The player squeaks: in the chamber it echoes down every pipe, and the ones leading somewhere new glow back. */
  squeakAloud() {
    this.squeakNow();
    if (this.mode !== "chamber") return;
    const fresh: [string, boolean][] = [["kitchen", !this.kitchenReached], ["washer", !this.washerReached], ["gutter", !this.gutterReached], ["outfall", this.exits === 0]];
    this.echo = { age: 0, glowing: fresh.filter(([, f]) => f).map(([n]) => n) };
  }

  /** Stick or keys, screen terms: x right, y up, each -1..1. */
  private input() {
    const held = (c: string[]) => (c.some((k) => this.keys.has(k)) ? 1 : 0);
    const kx = held(RIGHT_KEYS) - held(LEFT_KEYS), ky = held(UP_KEYS) - held(DOWN_KEYS);
    if (kx !== 0 || ky !== 0) return { x: kx, y: ky };
    const l = this.stick.length();
    return l > 0.15 ? { x: this.stick.x, y: this.stick.y } : { x: 0, y: 0 };
  }

  /** Water height above resting at `s` along pipe `p` (units): the surges passing there. */
  levelAt(p: number, s: number) {
    let h = 0;
    if (this.pipes[p].spec.floods && this.flood > 0) {
      // Backed up from the flooded chamber: level with the chamber's water, up to the pipe's crown
      const r = radiusOf(this.pipes[p].spec);
      const rest = this.pipes[p].at(s).pos.z - (r - PIPES.depth);
      h = clamp(CHAMBER.z + this.flood - rest, 0, r - PIPES.depth);
    }
    for (const g of this.surges) h += PIPES.surgeRise * g.height * surgeShape(this.behindFront(g, p, s), g.length);
    // (a narrow pipe's water never rises above its crown, less a little headroom for the duck)
    const spec = this.pipes[p].spec;
    return spec.radius === undefined ? h : Math.min(h, spec.radius - PIPES.depth - 0.1);
  }

  /** Water speed at `s` along pipe `p` (units/s): the pipe's own flow plus the surges' push. */
  waterAt(p: number, s: number) {
    if (this.flooded(p, s)) return 0;
    let w = this.pipes[p].at(s).water;
    for (const g of this.surges) w += 0.6 * g.speed * g.height * surgeShape(this.behindFront(g, p, s), g.length);
    return w;
  }

  /**
   * How far behind surge `g`'s front the point `s` along pipe `p` is (units; negative = ahead of it, NaN = not on its way).
   * A surge's front runs on into the next pipe while its tail is still coming out of this one, so the water rises and
   * falls smoothly across the joint rather than jumping.
   */
  behindFront(g: Surge, p: number, s: number) {
    if (g.pipe === p) return g.front - s;
    const next = this.pipes[p].spec.next;
    if (next === "chamber" || next === "daylight" || this.pipeIndex(next) !== g.pipe) return NaN;
    return g.front + this.pipes[p].length - s;
  }

  /** The chamber's water surface height (Blender z) at (x, y): normal level, plus the flood, plus the waves. */
  chamberWaterZ(x: number, y: number) { return CHAMBER.z + this.flood + this.chamberWaves.heightAt(x, y); }

  /** Whether the chamber's flood has backed up pipe `p` as far as `s` (its water there lies still, level with the chamber). */
  flooded(p: number, s: number) {
    const pipe = this.pipes[p];
    if (!pipe.spec.floods || this.flood <= 0) return false;
    return pipe.at(s).pos.z - (radiusOf(pipe.spec) - PIPES.depth) <= CHAMBER.z + this.flood + 0.05;
  }

  /** Start a surge at the top of a pipe (as when something upstairs empties). */
  surge(pipeName: string, height: number = PIPES.glugHeight, at = 0) {
    const pipe = this.pipeIndex(pipeName);
    this.surges.push({ pipe, front: at, height, speed: this.pipes[pipe].at(at).water + PIPES.surgeBoost, length: PIPES.surgeLength });
  }

  step(dt: number) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    this.t += dt;
    this.splashed = 0;
    this.popped = null;
    this.burped = false;
    this.picked = null;
    this.squeak = Math.max(0, this.squeak - dt * 2.5);
    // The bath empties in glugs
    this.glugIn -= dt;
    if (this.glugIn <= 0) { this.surge("bath"); this.glugIn += PIPES.glugEvery; }
    this.runWasher(dt);
    this.echo.age += dt;
    if ((this.burpIn -= dt) <= 0) { this.burpIn += PIPES.burpEvery; this.burp(); }
    this.moveSurges(dt);
    const input = this.input();
    this.spinDown(dt);
    if (this.mode === "fall") this.fall(dt);
    else if (this.mode === "pipe") this.ridePipe(dt, input);
    else if (this.mode === "air") this.fly(dt);
    else if (this.mode === "ledge") this.sitOnLedge(dt, input);
    else if (this.mode === "chamber") this.paddleChamber(dt);
    else this.floatStream(dt, input);
    if (this.mode !== "chamber") this.stepChamberWater(dt);
    if (this.mode === "pipe") this.windAhead();
    this.pickUp();
  }

  /** Distance along the bath pipe where the plughole's shaft comes down. */
  get landAt() { return closestS(this.pipes[0], PLUGHOLE.x, PLUGHOLE.y); }

  /** Down the plughole's shaft, spinning, into the waste pipe's flowing water. */
  private fall(dt: number) {
    this.fallSpeed += PIPES.jumpGravity * dt;
    this.fallHeight -= this.fallSpeed * dt;
    if (this.fallHeight > 0) return;
    this.splashed = this.fallSpeed;
    this.fallHeight = 0;
    this.mode = "pipe";
    this.pipe = 0;
    this.s = this.landAt;
    this.v = this.waterAt(0, this.s);
    this.angle = this.angleVel = 0;
  }

  /** The whirlpool's spin keeps turning the duck as it falls, then dies away once it's in the pipe's flow, ending beak downstream. */
  private spinDown(dt: number) {
    if (this.mode !== "fall") {
      this.spinRate *= Math.exp(-dt / PIPES.spinFade);
      if (this.spinRate < 1.5) {
        // Settle on the nearest whole turn, so the beak points downstream
        const home = Math.round(this.spinAngle / (2 * Math.PI)) * 2 * Math.PI;
        this.spinRate = 0;
        this.spinAngle += (home - this.spinAngle) * (1 - Math.exp(-dt / 0.25));
        return;
      }
    }
    this.spinAngle += this.spinRate * dt;
  }

  /** The kitchen pipe's vent burps: a duck sitting over it is bounced up the pipe. */
  private burp() {
    this.burped = true;
    if (this.mode !== "pipe" || this.current.spec.name !== "kitchen") return;
    const vent = this.current.length - PIPES.ventAt;
    if (Math.abs(this.s - vent) > PIPES.ventReach) return;
    this.lift = PIPES.burpTime;
    this.facing = -1;
    this.surfing = null;
    this.squeakNow();
  }
  /** Set for one step when the kitchen vent burps (for the view's bubble). */
  burped = false;

  /** Start the washing machine emptying: a set of surges down its pipe. */
  startSet() {
    this.set.left = PIPES.setCount;
    this.set.nextIn = 0;
    this.set.catches = 0;
    this.washerIn = PIPES.setEvery;
  }

  /** The washing machine's cycle, the surges of a set going out one by one, and counting catches while a set is running. */
  private runWasher(dt: number) {
    const set = this.set;
    if (set.left === 0 && (this.washerIn -= dt) <= 0) this.startSet();
    if (set.left > 0 && (set.nextIn -= dt) <= 0) {
      this.surge("washer", PIPES.setHeight);
      set.left--;
      set.nextIn = PIPES.setGap;
      // Live until the last surge has crossed the pipe and its wave has rolled across the chamber
      set.live = (set.left + 1) * PIPES.setGap + this.pipes[this.pipeIndex("washer")].length / 2 + PIPES.setLinger;
    }
    // Only the set's own surges count: in its pipe, or one of its waves crossing the chamber (about 4 s from the mouth)
    const surfing = this.mode === "pipe" ? this.surfing?.pipe === this.pipeIndex("washer")
      : this.mode === "chamber" && this.chamberSim.surfing && this.t - set.waveAt < 4;
    if (set.live > 0) {
      set.live -= dt;
      if (surfing && !this.wasSurfing) {
        set.catches++;
        set.best = Math.max(set.best, set.catches);
        if (set.catches >= PIPES.setCount && !this.setSurfed) { this.setSurfed = true; this.squeakNow(); }
      }
    }
    this.wasSurfing = surfing;
  }

  private moveSurges(dt: number) {
    for (const g of [...this.surges]) {
      const p = this.pipes[g.pipe];
      // Rides on the pipe's own flow, so it is always faster than the water around it
      g.speed = p.at(g.front).water + PIPES.surgeBoost;
      g.front += g.speed * dt;
      if (g.front <= p.length) continue;
      // Poured out of the end: gone once its tail has followed it
      if (g.out) {
        if (g.front - g.length > p.length) this.surges.splice(this.surges.indexOf(g), 1);
        continue;
      }
      // The surge's front has reached the end of this pipe: it carries on into the next one, or out into the chamber as a wave
      const next = p.spec.next;
      if (next === "chamber") {
        const end = p.samples[p.samples.length - 1];
        const washer = p.spec.name === "washer";
        const size = washer ? PIPES.setWave : p.spec.name === "gutter" ? PIPES.showerWave : 0.5;
        this.chamberWaves.launch(end.pos.x, end.pos.y, Math.atan2(end.tangent.y, end.tangent.x), size * g.height);
        if (washer) this.set.waveAt = this.t;
        g.out = true;
      } else if (next === "daylight") g.out = true;
      else {
        // (into the long pipe's next piece, if it has been made yet)
        const into = this.pipeIndex(next);
        if (into < 0 || this.retired.has(into)) g.out = true;
        else { g.pipe = into; g.front -= p.length; }
      }
    }
  }

  private ridePipe(dt: number, input: { x: number; y: number }) {
    const P = PIPES;
    let pipe = this.current;
    // A surfed surge that has already crossed into the next pipe takes the duck with it
    if (this.surfing && this.surfing.pipe !== this.pipe && this.surfing.pipe === this.pipeIndex(pipe.spec.next)) {
      this.s -= pipe.length;
      this.pipe = this.surfing.pipe;
      pipe = this.current;
    }
    // Bounced up by a burp: rising at burp speed whatever the water does, then the water takes over again
    if (this.lift > 0) {
      this.lift -= dt;
      this.v = -PIPES.burpSpeed;
      this.s = Math.max(0, this.s + this.v * dt);
      if (this.s === 0) this.reachTop(pipe.spec.name);
      return;
    }
    // Peeking out of the kitchen sink's plughole, or the garden's drain grate
    if (this.peek > 0) {
      this.peek -= dt;
      this.v = 0;
      if (this.peek <= 0) {
        this.facing = 1;
        if (pipe.spec.name === "gutter") this.shower();
      }
      return;
    }
    const water = this.waterAt(this.pipe, this.s);
    // Surfing: carried at the surge's speed, seated just behind its front, until it runs out or the duck brakes
    // (a surge that has poured out of the pipe's end only has its tail left: it can't be ridden)
    if (this.surfing && (!this.surges.includes(this.surfing) || this.surfing.out || input.y < -0.5)) this.surfing = null;
    if (this.surfing && this.surfing.pipe !== this.pipe) this.surfing = null;
    if (!this.surfing) {
      for (const g of this.surges) {
        if (g.pipe !== this.pipe || g.out || g.height < 0.3) continue;
        const behind = g.front - this.s;
        if (behind < 0 || behind > P.surgeFace) continue;
        // Caught: paddling with it, or swept up while waiting at the U-bend
        if (input.y > 0.3 || this.waiting) { this.surfing = g; this.squeakNow(); }
      }
    }
    this.waiting = false;
    if (this.surfing) {
      this.v = this.surfing.speed;
      // Eases onto its seat just behind the front, never falling far behind it
      this.s += (this.surfing.front - P.surfSeat - this.s) * (1 - Math.exp(-6 * dt));
      this.s = Math.max(this.s, this.surfing.front - P.surfSeat - 0.3);
    } else {
      // The water carries the duck; paddling adds or takes a little
      this.v += (water - this.v) * (1 - Math.exp(-P.carry * dt));
      if (input.y !== 0) this.v = clamp(this.v + input.y * this.facing * P.paddle * dt, water - P.paddleTop, water + P.paddleTop);
    }
    // Round the wall: bends throw the duck to the outside, steering pushes it round, gravity pulls it back down
    const here = pipe.at(this.s);
    let throwOut = -this.v * this.v * here.bend; // bending right throws it up the left wall
    // Steering beats bends (Peter's pick): steering against the throw cancels it, so either wall can be ridden anywhere
    if (input.x * throwOut < 0) throwOut *= 1 - Math.min(1, Math.abs(input.x));
    const a = THREE.MathUtils.degToRad(this.angle);
    const r = radiusOf(pipe.spec);
    const acc = throwOut * Math.cos(a) - P.wallGravity * Math.sin(a) + input.x * this.facing * P.steer - P.wallDamp * this.angleVel * r;
    this.angleVel += (acc / r) * dt;
    this.angle += THREE.MathUtils.radToDeg(this.angleVel * dt);
    if (Math.abs(this.angle) > P.maxAngle) { this.angle = Math.sign(this.angle) * P.maxAngle; this.angleVel = 0; }
    let ds = this.surfing ? 0 : this.v * dt;
    // The U-bend: a floating duck can't get under its dip until a surge fills it
    const trap = pipe.spec.trapAt;
    if (trap !== undefined && this.s <= trap && this.s + ds > trap - P.trapWait && this.levelAt(this.pipe, this.s) < P.trapFill && !this.surfing) {
      ds = Math.max(0, trap - P.trapWait - this.s);
      this.v = 0;
      this.waiting = true;
    }
    this.s += ds;
    if (this.surfing) this.s = Math.min(this.s, this.surfing.front);
    if (this.s <= 0) {
      // The pipe's capped top end: at the washing machine the duck has made it, and turns round to ride back down
      this.s = 0;
      this.v = Math.max(0, this.v);
      this.reachTop(pipe.spec.name);
    }
    if (trap !== undefined && this.s > trap + 0.5) this.passedUBend = true;
    if (this.s >= pipe.length) this.leavePipe();
  }

  /** At a pipe's capped top: the washing machine starts emptying; at the kitchen sink the duck peeks out. Then it turns to ride back down. */
  private reachTop(name: string) {
    this.lift = 0;
    this.facing = 1;
    if (name === "washer") {
      if (!this.washerReached) { this.washerReached = true; this.squeakNow(); }
      if (this.set.left === 0 && this.set.live <= 0) this.startSet(); // the duck's arrival starts the drum draining
    } else if (name === "kitchen") {
      if (!this.kitchenReached) this.kitchenReached = true;
      this.peek = PIPES.peekTime;
      this.facing = -1; // still looking up, out of the plughole
      this.squeakNow();
    } else if (name === "gutter") {
      if (!this.gutterReached) this.gutterReached = true;
      this.peek = PIPES.gullyPeek;
      this.facing = -1; // still looking out through the grate
      this.squeakNow();
    }
  }

  /** A rain shower comes down the gutter; a duck at the top (done peeking) is swept onto it and surfs it down. */
  shower() {
    // (starting just far enough down that the duck's seat behind its front is inside the pipe)
    this.surge("gutter", PIPES.showerHeight, PIPES.surfSeat + 0.1);
    const g = this.surges[this.surges.length - 1];
    if (this.mode === "pipe" && this.current.spec.name === "gutter" && this.s < PIPES.surgeFace + 0.3) {
      this.surfing = g;
      this.facing = 1;
      this.squeakNow();
    }
  }

  private leavePipe() {
    const pipe = this.current, next = pipe.spec.next;
    this.facing = 1;
    if (pipe.spec.name === "spout") {
      this.rodeDrop = true;
      if (this.part === "ride") this.rideOver = true;
    }
    if (next === "chamber") {
      const end = pipe.samples[pipe.samples.length - 1];
      this.mode = "air";
      this.surfing = null;
      this.air.pos.copy(end.pos).addScaledVector(end.up, -(radiusOf(pipe.spec) - PIPES.depth));
      this.air.vel.copy(end.tangent).multiplyScalar(Math.max(this.v, PIPES.jumpSpeed));
      this.air.vel.z += PIPES.jumpHop;
    } else if (next === "daylight") {
      // Shot out of the pipe's end, over the bank, into the garden stream
      const end = pipe.samples[pipe.samples.length - 1];
      this.mode = "daylight";
      this.exits++;
      this.surfing = null;
      const g = this.garden;
      g.afloat = false;
      g.for = 0;
      g.pos.copy(end.pos).addScaledVector(end.up, -(radiusOf(pipe.spec) - PIPES.depth));
      g.vel.copy(end.tangent).multiplyScalar(Math.max(this.v, PIPES.gardenSpeed));
      g.vel.z += PIPES.jumpHop + PIPES.gardenHop;
    } else {
      const over = this.s - pipe.length;
      const surf = this.surfing;
      this.pipe = this.pipeIndex(next);
      this.s = over;
      if (surf) this.surfing = surf; // the surge carries on into the next pipe with the duck on it
    }
  }

  private fly(dt: number) {
    this.air.vel.z -= PIPES.jumpGravity * dt;
    this.air.pos.addScaledVector(this.air.vel, dt);
    const c = CHAMBER;
    // Coming down on the high ledge
    const a = this.air.pos;
    if (this.air.vel.z < 0 && a.z <= LEDGE.z && a.z > LEDGE.z - 0.5 && a.x >= LEDGE.minX && a.x <= LEDGE.maxX && a.y >= LEDGE.minY && a.y <= LEDGE.maxY) {
      a.z = LEDGE.z;
      a.y = Math.max(a.y, LEDGE.minY + 0.5);
      this.air.vel.set(0, 1, 0); // (facing out over the chamber)
      this.mode = "ledge";
      this.ledgeFor = 0;
      this.ledgeArmed = false;
      this.landings++;
      this.squeakNow();
      return;
    }
    if (this.air.pos.z > this.chamberWaterZ(this.air.pos.x, this.air.pos.y)) return;
    // Splash down: the duck keeps some of its speed on the water, and the splash makes a wave
    const fall = -this.air.vel.z;
    const x = clamp(this.air.pos.x, c.minX + EDGE_PAD, c.maxX - EDGE_PAD), y = clamp(this.air.pos.y, c.minY + EDGE_PAD, c.maxY - EDGE_PAD);
    const heading = Math.atan2(this.air.vel.y, this.air.vel.x);
    this.chamberSim.teleport(x, y, THREE.MathUtils.radToDeg(heading));
    this.chamberSim.vel.set(this.air.vel.x, this.air.vel.y).multiplyScalar(PIPES.landKeep);
    this.chamberWaves.splash(x, y, PIPES.splashPerSpeed * fall, 0.8, 0.8);
    this.splashed = fall;
    this.sinceSurf = Infinity;
    this.mode = "chamber";
    this.landings++;
  }

  private paddleChamber(dt: number) {
    const sim = this.chamberSim, w = this.chamberWaves;
    const here = w.sample(sim.pos.x, sim.pos.y);
    sim.step(dt, here);
    this.sinceSurf = sim.surfing ? 0 : this.sinceSurf + dt;
    if (sim.release > 0) w.launch(sim.pos.x, sim.pos.y, sim.releaseHeading, sim.release);
    const hit = sim.hit;
    if (hit) {
      for (const d of this.dams) {
        if (d.popped || d.axis !== hit.axis || d.away !== hit.away) continue;
        const along = d.axis === "y" ? d.x : d.y;
        if (Math.abs(hit.along - along) <= PIPES.damReach) this.popDam(d.name);
      }
    }
    this.stepChamberWater(dt);
    this.pushSock(dt);
    // Bumping the plug out of the outfall's mouth
    // (a hard bump, a while after it went in, so the shove that plugged it doesn't knock it straight out again)
    if (this.sock.plugged && this.sock.held > PIPES.unplugAfter && hit?.axis === "x" && hit.away === -1 && hit.strength >= PIPES.unplugHit
      && Math.abs(hit.along - OUTFALL.y) <= OUTFALL.halfWidth + 0.5) this.unplug();
    // Up into the washing machine pipe: only once the flood has lifted the duck to its mouth
    const c = CHAMBER;
    const washer = this.pipeIndex("washer");
    if (this.flooded(washer, this.pipes[washer].length) && sim.pos.y >= c.maxY - EDGE_PAD - 0.05 && Math.abs(sim.pos.x - WASHER.x) <= WASHER.halfWidth
      && (sim.vel.y > 0.2 || (hit?.axis === "y" && hit.away === -1))) {
      this.mode = "pipe";
      this.pipe = washer;
      this.s = this.pipes[washer].length - 0.3;
      this.facing = -1;
      this.v = -Math.max(0.8, sim.vel.y);
      this.angle = this.angleVel = 0;
      this.surfing = null;
      return;
    }
    // Into the kitchen or gutter pipe: only while its sock is out, paddling into the wall at its mouth
    // (not on the bump that knocked the sock out, which turns the duck round onto the wave instead)
    for (const [name, x, halfWidth] of [["kitchen", KITCHEN.x, KITCHEN.halfWidth], ["gutter", GUTTER.x, GUTTER.halfWidth]] as const) {
      const dam = this.dams.find((d) => d.name === name)!;
      const wallY = dam.away < 0 ? c.maxY - EDGE_PAD - 0.05 : c.minY + EDGE_PAD + 0.05;
      const atWall = dam.away < 0 ? sim.pos.y >= wallY : sim.pos.y <= wallY;
      const into = -dam.away; // which way along y is into the wall
      if (!dam.popped || dam.refill >= PIPES.damRefill - 0.5 || !atWall || Math.abs(sim.pos.x - x) > halfWidth) continue;
      // (not while the flood has risen over its mouth: the duck floats above it)
      const i = this.pipeIndex(name), mouth = this.pipes[i].samples.at(-1)!.pos;
      if (CHAMBER.z + this.flood > mouth.z + radiusOf(this.pipes[i].spec) - PIPES.depth) continue;
      if (!(sim.vel.y * into > 0.2 || (hit?.axis === "y" && hit.away === dam.away))) continue;
      this.mode = "pipe";
      this.pipe = i;
      this.s = this.pipes[i].length - 0.3;
      this.facing = -1;
      this.v = -Math.max(0.8, sim.vel.y * into);
      this.angle = this.angleVel = 0;
      this.surfing = null;
      return;
    }
    // Into the outfall: paddling against the east wall at its mouth (not while the sock plugs it)
    if (!this.sock.plugged && sim.pos.x >= c.maxX - EDGE_PAD - 0.05 && Math.abs(sim.pos.y - OUTFALL.y) <= OUTFALL.halfWidth && (sim.vel.x > 0.2 || (hit?.axis === "x" && hit.away === -1))) {
      this.mode = "pipe";
      this.pipe = this.pipeIndex("outfall");
      this.s = 0.2;
      this.v = Math.max(1, sim.vel.x);
      this.angle = 0;
      this.angleVel = 0;
      this.surfing = null;
    }
  }

  /** The finale: flying out of the outfall, splashing into the garden stream, then floating south with it. */
  private floatStream(dt: number, input: { x: number; y: number }) {
    const g = this.garden, S = STREAM, pad = 0.7;
    if (!g.afloat) {
      g.vel.z -= PIPES.jumpGravity * dt;
      g.pos.addScaledVector(g.vel, dt);
      if (g.pos.z > S.water || g.vel.z > 0) return;
      this.splashed = -g.vel.z;
      g.afloat = true;
      g.pos.z = S.water;
      g.vel.set(g.vel.x * PIPES.landKeep, g.vel.y * PIPES.landKeep, 0);
      this.squeakNow();
      return;
    }
    g.for += dt;
    // Left/right steer across the stream, whichever way the camera looks along it
    const slow = clamp((g.pos.y - S.endY) / 4, 0, 1); // the stream widens into a still pool at its end
    const across = clamp(input.x * g.right.x + input.y * g.ahead.x, -1, 1) * PIPES.streamSteer;
    const want = new THREE.Vector3(across, -PIPES.streamFlow * slow, 0);
    g.vel.lerp(want, 1 - Math.exp(-2 * dt));
    g.pos.addScaledVector(g.vel, dt);
    // The banks: a duck that lands near one is nudged off it, and can't steer into it
    if (g.pos.x < S.fromX + pad) { g.pos.x += (S.fromX + pad - g.pos.x) * (1 - Math.exp(-6 * dt)); g.vel.x = Math.max(0, g.vel.x); }
    if (g.pos.x > S.toX - pad) { g.pos.x += (S.toX - pad - g.pos.x) * (1 - Math.exp(-6 * dt)); g.vel.x = Math.min(0, g.vel.x); }
    g.pos.x = clamp(g.pos.x, S.fromX + 0.2, S.toX - 0.2);
    if (g.vel.x * g.vel.x + g.vel.y * g.vel.y > 0.01) g.heading.set(g.vel.x, g.vel.y, 0).normalize();
    g.pos.y = Math.max(g.pos.y, S.endY);
    g.pos.z = S.water + 0.04 * Math.sin(this.t * 2.2); // a gentle bob
  }

  /** "Ride again" from the finale: back to the plughole (the to-do list keeps its ticks). */
  rideAgain() { this.restart(); }

  /** Pick up a lost thing the duck is touching. */
  private pickUp() {
    // Lost buttons in the long pipe (only until enough are caught)
    if (this.mode === "pipe" && this.caught < this.need) {
      for (const b of this.buttons) {
        if (b.taken || b.pipe !== this.pipe || Math.abs(this.s - b.s) > LOST_REACH || Math.abs(this.angle - b.angle) > 20) continue;
        b.taken = true;
        this.caught++;
        this.picked = "button";
        this.squeakNow();
        if (this.caught >= this.need) {
          this.buttonsDone = true;
          this.turnForHome();
          break;
        }
      }
    }
    for (const l of this.lost) {
      if (this.found.has(l.name)) continue;
      const here = l.ledge ? this.mode === "ledge"
        : this.mode === "pipe" && this.current.spec.name === l.pipe && Math.abs(this.s - l.s!) <= LOST_REACH && Math.abs(this.angle - l.angle!) <= 20;
      if (!here) continue;
      this.found.add(l.name);
      this.picked = l.name;
      this.squeakNow();
    }
  }

  /** The lost things in this level: the ride's (in its pipes) or the hub's (the rest). */
  get lost() { return this.part ? LOST.filter((l) => RIDE_PIPES.includes(l.pipe ?? "") === (this.part === "ride")) : LOST; }

  /** The to-do list: each goal and whether it's done (lost things: how many of them found). */
  goals(): { name: string; label: string; done: boolean; count?: string }[] {
    const done: Record<string, boolean> = {
      uBend: this.passedUBend, buttons: this.buttonsDone, bigDrop: this.rodeDrop, monster: this.monsterWave, set: this.setSurfed, washer: this.washerReached,
      kitchen: this.kitchenReached, gutter: this.gutterReached, daylight: this.exits > 0, lost: this.found.size === this.lost.length,
    };
    return GOALS.filter((g) => (g.name !== "buttons" || this.need > 0) && (!this.part || g.part === this.part || g.name === "lost")).map((g) => ({
      ...g, label: g.name === "buttons" ? `Catch ${this.need} lost buttons on the long pipe` : g.label, done: done[g.name],
      ...(g.name === "lost" ? { count: `${this.found.size}/${this.lost.length}` } : g.name === "buttons" && !this.buttonsDone ? { count: `${this.caught}/${this.need}` } : {}),
    }));
  }

  /** Sitting on the high ledge; a push on the stick hops back down into the chamber. */
  private sitOnLedge(dt: number, input: { x: number; y: number }) {
    this.ledgeFor += dt;
    // (a fresh push: the stick held from the ride up doesn't hop straight back off)
    const pushing = Math.hypot(input.x, input.y) >= 0.3;
    if (!pushing) this.ledgeArmed = true;
    if (this.ledgeFor < PIPES.ledgeSettle || !pushing || !this.ledgeArmed) return;
    this.mode = "air";
    this.air.pos.y = LEDGE.maxY + 0.05; // steps off the edge
    this.air.vel.set(0, 2.5, 3);
  }

  /** Bump a sock out of a side pipe: the water behind it bursts into the chamber as a wave. */
  popDam(name: string, byWave = false) {
    const d = this.dams.find((x) => x.name === name);
    if (!d || d.popped) return;
    d.popped = true;
    d.refill = PIPES.damRefill;
    const heading = d.axis === "y" ? (d.away > 0 ? Math.PI / 2 : -Math.PI / 2) : d.away > 0 ? 0 : Math.PI;
    // Starts a little inside the wall so the whole crest rolls into the chamber
    this.chamberWaves.launch(d.x - 0.6 * Math.cos(heading), d.y - 0.6 * Math.sin(heading), heading, PIPES.damWave);
    this.popped = name;
    const sim = this.chamberSim;
    const near = Math.hypot(sim.pos.x - d.x, sim.pos.y - d.y);
    // Knocked out by a wave (whether the wave or the duck surfing it hit the sock first): its burst slams into that
    // wave head-on, and the duck riding it is thrown up by the stacked peak onto the ledge
    const riding = this.mode === "chamber" && near < PIPES.monsterReach && this.sinceSurf < PIPES.surfedAgo;
    if (byWave || riding) {
      if (riding) {
        this.mode = "air";
        this.air.pos.set(sim.pos.x, sim.pos.y, this.chamberWaterZ(sim.pos.x, sim.pos.y));
        this.air.vel.set(-Math.cos(heading) * PIPES.monsterOn, -Math.sin(heading) * PIPES.monsterOn, PIPES.monsterUp);
        if (!this.monsterWave) this.monsterWave = true;
        this.squeakNow();
      }
      return;
    }
    // A duck that bumped it out is spun round and shoved ahead of the burst, ready to surf it
    if (near < PIPES.damShove) {
      sim.heading = heading;
      sim.vel.set(Math.cos(heading), Math.sin(heading)).multiplyScalar(PIPES.damKick);
    }
  }

  private stepChamberWater(dt: number) {
    this.chamberWaves.update(dt);
    // (a side pipe's sock stays out while the duck is up that pipe, or a surge is still coming down it)
    for (const d of this.dams) {
      const i = this.pipeIndex(d.name);
      const busy = i >= 0 && ((this.mode === "pipe" && this.pipe === i) || this.surges.some((g) => g.pipe === i && !g.out));
      if (d.popped && !busy && (d.refill -= dt) <= 0) d.popped = false;
    }
    // A big enough wave reaching a sock knocks it out
    for (const d of this.dams) {
      if (d.popped) continue;
      const inX = d.axis === "x" ? d.away * 0.8 : 0, inY = d.axis === "y" ? d.away * 0.8 : 0;
      if (this.chamberWaves.heightAt(d.x + inX, d.y + inY) >= PIPES.chainPop) this.popDam(d.name, true);
    }
    // Rising water: the plugged chamber fills; unplugged, it drains back down the outfall
    const sock = this.sock;
    if (sock.plugged) {
      this.flood = Math.min(PIPES.floodTop, this.flood + PIPES.fillRate * dt);
      if ((sock.held += dt) >= PIPES.plugHold) this.unplug();
    } else {
      this.flood = Math.max(0, this.flood - PIPES.drainRate * dt);
      if (this.mode !== "chamber") this.driftSock(dt);
    }
  }

  /** The duck shoves the loose sock along; it drifts to a stop, and plugs the outfall if it reaches its mouth. */
  private pushSock(dt: number) {
    const sock = this.sock, sim = this.chamberSim;
    if (sock.plugged) return;
    const gap = sock.pos.clone().sub(sim.pos);
    const d = gap.length();
    if (d < PIPES.sockReach && d > 1e-6) {
      const n = gap.divideScalar(d);
      sock.pos.copy(sim.pos).addScaledVector(n, PIPES.sockReach);
      const shove = sim.vel.dot(n) * PIPES.sockPush;
      const now = sock.vel.dot(n);
      if (shove > now) sock.vel.addScaledVector(n, shove - now);
    }
    this.driftSock(dt);
  }

  private driftSock(dt: number) {
    const sock = this.sock, c = CHAMBER, pad = 0.55;
    // The water running out of the chamber draws a nearby sock into the outfall's mouth
    const toMouth = new THREE.Vector2(c.maxX - 0.3, OUTFALL.y).sub(sock.pos);
    const d = toMouth.length();
    sock.cool = Math.max(0, sock.cool - dt);
    if (sock.cool === 0 && d < PIPES.sockPullReach && d > 1e-6) sock.vel.addScaledVector(toMouth, (PIPES.sockPull * dt) / d);
    else {
      // Off the walls, except the east wall either side of the outfall's mouth, where a sock is slid along into it
      const e = PIPES.sockEddy, push = PIPES.sockEddyPush * dt;
      const off = (gap: number) => Math.max(0, 1 - gap / e) * push;
      const byMouth = Math.abs(sock.pos.y - OUTFALL.y) < OUTFALL.halfWidth + PIPES.sockPullReach;
      sock.vel.x += off(sock.pos.x - c.minX) - (byMouth ? 0 : off(c.maxX - sock.pos.x));
      sock.vel.y += off(sock.pos.y - c.minY) - off(c.maxY - sock.pos.y);
    }
    sock.vel.multiplyScalar(Math.exp(-PIPES.sockDrag * dt));
    sock.pos.addScaledVector(sock.vel, dt);
    if (sock.cool === 0 && sock.pos.x >= c.maxX - pad && Math.abs(sock.pos.y - OUTFALL.y) <= OUTFALL.halfWidth) {
      sock.plugged = true;
      sock.held = 0;
      sock.pos.set(c.maxX - 0.3, OUTFALL.y);
      sock.vel.set(0, 0);
      this.squeakNow();
      return;
    }
    for (const [axis, lo, hi] of [["x", c.minX + pad, c.maxX - pad], ["y", c.minY + pad, c.maxY - pad]] as const) {
      if (sock.pos[axis] < lo) { sock.pos[axis] = lo; sock.vel[axis] *= -0.3; }
      if (sock.pos[axis] > hi) { sock.pos[axis] = hi; sock.vel[axis] *= -0.3; }
    }
  }

  /** Push the sock into the outfall's mouth (for tests), or let it go: it pops back out and the chamber drains. */
  plugOutfall() {
    this.sock.pos.set(CHAMBER.maxX - 0.4, OUTFALL.y);
    this.sock.vel.set(0, 0);
    this.sock.cool = 0;
    this.driftSock(0);
  }
  unplug() {
    const sock = this.sock;
    if (!sock.plugged) return;
    sock.plugged = false;
    sock.pos.set(CHAMBER.maxX - 1.2, OUTFALL.y);
    sock.vel.set(-2.5, 0);
    sock.cool = 4;
  }

  /** Back to the top, under the plughole. */
  restart() {
    this.rideOver = false;
    this.mode = "fall";
    this.fallHeight = PIPES.fallFrom;
    this.fallSpeed = 0;
    this.spinAngle = 0;
    this.spinRate = PIPES.spin;
    this.pipe = 0;
    this.s = this.landAt;
    this.v = 0;
    this.angle = this.angleVel = 0;
    this.surfing = null;
    this.waiting = false;
    this.garden.afloat = false;
    this.garden.for = 0;
    this.garden.heading.set(0, -1, 0);
    this.facing = 1;
    this.lift = this.peek = 0;
    this.sinceSurf = Infinity;
    // A fresh chamber: drained, the sock back where it lay (goals like washerReached stay done)
    this.flood = 0;
    this.sock.plugged = false;
    this.sock.cool = 0;
    this.sock.pos.set(SOCK_START.x, SOCK_START.y);
    this.sock.vel.set(0, 0);
    // A new long pipe, with new buttons to catch (or, in the hub, back in through the spout)
    if (this.part === "hub") this.flyIn();
    else this.startWind();
  }

  /** Put the duck somewhere in a pipe (for tests), or on the chamber water with `pipe` = "chamber". */
  place(pipe: string, s: number, angle = 0, speed?: number) {
    this.surfing = null;
    this.spinRate = this.spinAngle = 0;
    this.waiting = false;
    if (pipe === "chamber") {
      this.mode = "chamber";
      this.chamberSim.teleport(s, angle, 0);
      return;
    }
    this.mode = "pipe";
    this.pipe = this.pipeIndex(pipe);
    this.s = s;
    this.facing = 1;
    this.lift = this.peek = 0;
    this.angle = angle;
    this.angleVel = 0;
    this.v = speed ?? this.waterAt(this.pipe, s);
  }

  /** Where the duck is in the world (Blender units), which way it faces, and which way is up for it. */
  pose(): { pos: THREE.Vector3; forward: THREE.Vector3; up: THREE.Vector3 } {
    const spun = (f: THREE.Vector3, up: THREE.Vector3) => (this.spinAngle === 0 ? f : f.applyAxisAngle(up, this.spinAngle));
    if (this.mode === "fall") {
      const p = this.pipes[0].at(this.landAt);
      const pos = p.pos.clone().addScaledVector(p.up, -(PIPES.radius - PIPES.depth)).add(new THREE.Vector3(0, 0, this.fallHeight));
      const up = new THREE.Vector3(0, 0, 1);
      return { pos, forward: spun(p.tangent.clone().setZ(0).normalize(), up), up };
    }
    if (this.mode === "daylight") {
      const g = this.garden;
      // (afloat, it keeps facing the way it last drifted)
      const forward = !g.afloat ? g.vel.clone().normalize() : g.heading.clone();
      return { pos: g.pos.clone(), forward, up: new THREE.Vector3(0, 0, 1) };
    }
    if (this.mode === "pipe") {
      const p = this.current.at(this.s);
      const a = THREE.MathUtils.degToRad(this.angle);
      // Round the wall: down is -up; positive angles climb the right-hand wall
      const out = p.up.clone().multiplyScalar(-Math.cos(a)).addScaledVector(p.right, Math.sin(a));
      const lift = this.levelAt(this.pipe, this.s);
      const pos = p.pos.clone().addScaledVector(out, radiusOf(this.current.spec) - PIPES.depth - lift);
      // Peeking out of the drain grate: up on tiptoe in the grate's shaft, head out in the garden
      const up = out.negate();
      if (this.peek > 0 && this.current.spec.name === "gutter") {
        pos.z += PIPES.gullyRise * Math.min(1, (PIPES.gullyPeek - this.peek) / 0.4, this.peek / 0.3);
        // looking out east over the lawn, towards the stream
        return { pos, forward: new THREE.Vector3(1, -0.6, 0).normalize(), up: new THREE.Vector3(0, 0, 1) };
      }
      return { pos, forward: spun(p.tangent.clone().multiplyScalar(this.facing), up), up };
    }
    if (this.mode === "ledge") return { pos: this.air.pos.clone(), forward: new THREE.Vector3(0, 1, 0), up: new THREE.Vector3(0, 0, 1) };
    if (this.mode === "air") {
      const f = this.air.vel.clone().normalize();
      return { pos: this.air.pos.clone(), forward: f, up: new THREE.Vector3(0, 0, 1) };
    }
    const s = this.chamberSim;
    const z = this.chamberWaterZ(s.pos.x, s.pos.y);
    return { pos: new THREE.Vector3(s.pos.x, s.pos.y, z), forward: new THREE.Vector3(Math.cos(s.heading), Math.sin(s.heading), 0), up: new THREE.Vector3(0, 0, 1) };
  }

  state(): PipesState {
    const { pos, forward } = this.pose();
    const inPipe = this.mode === "pipe";
    // (a falling duck reports its fall speed and height)
    return {
      mode: this.mode, pipe: this.current.spec.name, s: this.s,
      speed: this.mode === "chamber" ? this.chamberSim.vel.length() : this.mode === "air" ? this.air.vel.length() : this.mode === "fall" ? this.fallSpeed
        : this.mode === "daylight" ? this.garden.vel.length() : this.v,
      water: inPipe ? this.waterAt(this.pipe, this.s) : 0, angle: this.angle, surfing: inPipe ? !!this.surfing : this.chamberSim.surfing,
      waiting: this.waiting, level: inPipe ? this.levelAt(this.pipe, this.s) : 0,
      x: pos.x, y: pos.y, z: pos.z, heading: THREE.MathUtils.radToDeg(Math.atan2(forward.y, forward.x)), squeak: this.squeak,
      chamberPeak: this.chamberWaves.peak(), dams: this.dams.map((d) => ({ name: d.name, popped: d.popped })),
      landings: this.landings, exits: this.exits, t: this.t, facing: this.facing,
      found: [...this.found], goalsDone: this.goals().filter((g) => g.done).map((g) => g.name),
      monsterWave: this.monsterWave, kitchenReached: this.kitchenReached, gutterReached: this.gutterReached, lifting: this.lift > 0, peeking: this.peek > 0, echo: this.echo.age < PIPES.echoTime ? this.echo.glowing : [],
      setCatches: this.set.catches, setLive: this.set.live > 0 || this.set.left > 0, setSurfed: this.setSurfed,
      flood: this.flood, sock: { x: this.sock.pos.x, y: this.sock.pos.y, plugged: this.sock.plugged }, washerReached: this.washerReached, afloat: this.mode === "daylight" && this.garden.afloat, finished: this.finished, spinRate: this.spinRate, fallHeight: this.mode === "fall" ? this.fallHeight : 0,
      buttons: this.caught, buttonsNeeded: this.need, homeward: this.caught >= this.need,
      rideOver: this.rideOver,
    };
  }
}

/** A surge's height profile, 0..1, at `behind` units behind its front: a steep front face, then a long tail. */
export function surgeShape(behind: number, length: number) {
  if (!(behind >= 0 && behind <= length)) return 0; // (NaN: not on its way)
  const face = 0.6;
  return behind < face ? behind / face : 1 - (behind - face) / (length - face);
}

/** Distance along a pipe of its point nearest (x, y) on the ground plane. */
function closestS(p: Pipe, x: number, y: number) {
  let best = 0, d = Infinity;
  p.samples.forEach((q, i) => {
    const e = (q.pos.x - x) ** 2 + (q.pos.y - y) ** 2;
    if (e < d) { d = e; best = (i / (p.samples.length - 1)) * p.length; }
  });
  return best;
}

function clamp(x: number, lo: number, hi: number) { return Math.min(Math.max(x, lo), hi); }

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

/**
 * Lost things that went down the plugholes: each lies in a pipe (distance along it, and degrees round the wall
 * from the bottom; picked up within reach along and 20 degrees round) or on the high ledge.
 */
export interface LostThing { name: string; label: string; pipe?: string; s?: number; angle?: number; ledge?: boolean }
export const LOST: LostThing[] = [
  // Caught in the U-bend, where every duck waits for the glug
  { name: "razor", label: "Dad's razor cap", pipe: "bath", s: PIPE_SPECS[0].trapAt! - PIPES.trapWait, angle: 0 },
  // Up the outside wall of the big drop: carve for it
  { name: "teaspoon", label: "a teaspoon", pipe: "drop", s: 26, angle: 76 },
  // Snagged just under the kitchen sink's plughole
  { name: "clip", label: "Grandma's hair clip", pipe: "kitchen", s: 1, angle: 0 },
  // Rolled up onto the high ledge
  { name: "marble", label: "Pip's marble", ledge: true },
];
export const LOST_REACH = 0.7;

/** A lost button lying in the long pipe: its piece (index into `pipes`), distance along it, degrees up the wall, a colour pick. */
export interface Button { pipe: number; s: number; angle: number; colour: number; taken: boolean }

/** The loose to-do list for the pipes (any order after the first two). */
export const GOALS: { name: string; label: string; part: Part }[] = [
  { name: "uBend", label: "Get past the U-bend", part: "ride" },
  { name: "buttons", label: "Catch the lost buttons on the long pipe", part: "ride" },
  { name: "bigDrop", label: "Ride the big drop", part: "ride" },
  { name: "monster", label: "Stack a monster wave", part: "hub" },
  { name: "set", label: "Surf the washing machine set", part: "hub" },
  { name: "washer", label: "Float up the washing machine pipe", part: "hub" },
  { name: "kitchen", label: "Peek into the kitchen", part: "hub" },
  { name: "gutter", label: "Peek out into the garden", part: "hub" },
  { name: "daylight", label: "Ride out to the garden stream", part: "hub" },
  { name: "lost", label: "Find the lost things", part: "hub" },
];

/** The two levels the pipes are split into: the ride down from the plughole, and the chamber hub. */
export type Part = "ride" | "hub";
/** The ride's pipes (lost things in them belong to the ride; the rest to the hub). */
export const RIDE_PIPES = ["bath", "chute", "drop", "spout"];
