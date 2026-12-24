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
import { CHAMBER, DAMS, GUTTER, KITCHEN, LEDGE, OUTFALL, PIPES, PIPE_SPECS, PLUGHOLE, Pipe, STREAM, WASHER, radiusOf } from "./pipesMap";
import { DuckSim, EDGE_PAD } from "./sim";
import { Waves } from "./waves";
import { LongPipe, WIND, touchesButton, type Drift, type Lean } from "./pipesWind";
import { LooseSock } from "./pipesSock";

// The level's map and tuning live in src/pipesMap.ts; re-exported so everything else keeps importing the level from here.
export * from "./pipesMap";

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

/** One step round a pipe's wall: thrown out by the bend, pulled back to the bottom, pushed by steering (all units/s²), damped. */
function stepRound(from: Lean, throwOut: number, push: number, r: number, dt: number): Lean {
  const P = PIPES, a = THREE.MathUtils.degToRad(from.angle);
  const acc = throwOut * Math.cos(a) - P.wallGravity * Math.sin(a) + push - P.wallDamp * from.vel * r;
  const vel = from.vel + (acc / r) * dt;
  const angle = from.angle + THREE.MathUtils.radToDeg(vel * dt);
  return Math.abs(angle) > P.maxAngle ? { angle: Math.sign(angle) * P.maxAngle, vel: 0 } : { angle, vel };
}

/** Where the water carries a duck that only paddles down `pipe`, entering it leaning `from`. */
function driftDown(pipe: Pipe, from: Lean): Drift {
  const r = radiusOf(pipe.spec), ds = pipe.length / (pipe.samples.length - 1);
  let lean = from;
  const angles = pipe.samples.map((p) => {
    const v = p.water + PIPES.paddleTop;
    lean = stepRound(lean, -v * v * p.bend, 0, r, ds / v);
    return lean.angle;
  });
  return { at: (s) => angles[Math.min(angles.length - 1, Math.max(0, Math.round(s / ds)))], end: lean };
}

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
  readonly sock = new LooseSock();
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
  /** The long pipe (src/pipesWind.ts), with its lost buttons; and the pipes it no longer draws (the view drops their meshes). */
  readonly wind: LongPipe;
  readonly retired = new Set<number>();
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
    this.wind = new LongPipe(this.pipes, this.retired, (spec) => new Pipe(spec), driftDown, opts.need ?? WIND.need, opts.seed ?? 1);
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
    this.wind.start(this.pipe);
    this.surges.splice(0, this.surges.length, ...this.surges.filter((g) => !this.retired.has(g.pipe)));
  }

  /** The long pipe's piece the duck is in, counted from its start (-1: not in it). */
  windPiece(index = this.pipe) { return this.wind.piece(index); }

  pipeIndex(name: string) {
    if (name === "wind") return this.wind.pieces[0] ?? -1;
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

  /** The current at `s` along pipe `p` (units/s): the pipe's own flow, and the rush home once the last button is caught. Surges ride on this. */
  currentAt(p: number, s: number) { return this.pipes[p].at(s).water + this.wind.rush(p); }

  /** Water speed at `s` along pipe `p` (units/s): the current plus the surges' push. */
  waterAt(p: number, s: number) {
    if (this.flooded(p, s)) return 0;
    let w = this.currentAt(p, s);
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
    this.surges.push({ pipe, front: at, height, speed: this.currentAt(pipe, at) + PIPES.surgeBoost, length: PIPES.surgeLength });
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
    if (this.mode === "pipe") this.wind.ahead(this.pipe);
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
      g.speed = this.currentAt(g.pipe, g.front) + PIPES.surgeBoost;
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
    const round = stepRound({ angle: this.angle, vel: this.angleVel }, throwOut, input.x * this.facing * P.steer, radiusOf(pipe.spec), dt);
    this.angle = round.angle;
    this.angleVel = round.vel;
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
    if (this.sock.push(this.chamberSim.pos, this.chamberSim.vel, dt)) this.squeakNow();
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
    const wind = this.wind;
    if (this.mode === "pipe" && wind.caught < wind.need) {
      const water = radiusOf(this.current.spec) - PIPES.depth;
      for (const b of wind.buttons) {
        if (b.taken || b.pipe !== this.pipe || Math.abs(this.s - b.s) > WIND.catchAlong) continue;
        if (!touchesButton(this.angle, b.angle, water, this.levelAt(this.pipe, this.s))) continue;
        b.taken = true;
        wind.caught++;
        this.picked = "button";
        this.squeakNow();
        if (wind.caught >= wind.need) {
          this.buttonsDone = true;
          wind.turnForHome(this.pipe);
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
    const { caught, need } = this.wind;
    const done: Record<string, boolean> = {
      uBend: this.passedUBend, buttons: this.buttonsDone, bigDrop: this.rodeDrop, monster: this.monsterWave, set: this.setSurfed, washer: this.washerReached,
      kitchen: this.kitchenReached, gutter: this.gutterReached, daylight: this.exits > 0, lost: this.found.size === this.lost.length,
    };
    return GOALS.filter((g) => (g.name !== "buttons" || need > 0) && (!this.part || g.part === this.part || g.name === "lost")).map((g) => ({
      ...g, label: g.name === "buttons" ? `Catch ${need} lost buttons on the long pipe` : g.label, done: done[g.name],
      ...(g.name === "lost" ? { count: `${this.found.size}/${this.lost.length}` } : g.name === "buttons" && !this.buttonsDone ? { count: `${caught}/${need}` } : {}),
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
      if (this.mode !== "chamber" && sock.drift(dt)) this.squeakNow();
    }
  }

  /** Push the sock into the outfall's mouth (for tests), or let it go: it pops back out and the chamber drains. */
  plugOutfall() { if (this.sock.plugOutfall()) this.squeakNow(); }
  unplug() { this.sock.unplug(); }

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
    this.sock.reset();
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
      buttons: this.wind.caught, buttonsNeeded: this.wind.need, homeward: this.wind.caught >= this.wind.need,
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
