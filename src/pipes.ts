/**
 * Level 2: the pipes under the house (plan: "Duck game: level 2, the pipes").
 *
 * The duck rides one-way water down a run of round pipes, then up a spiral into the kitchen sink.
 *   - In a pipe the duck has a place along it (`s`), a speed along it, and an angle round the pipe wall
 *     (0 = the bottom, positive = up the right-hand wall). Water runs faster on steep runs down, is pushed up
 *     the spiral at the end, and carries the duck; paddling adds a little either way. Bends throw the duck up the
 *     outside wall (half-pipe carving) and steering pushes it round the wall.
 *   - Surges are waves running down a pipe. One that reaches a paddling duck is caught and surfed at the
 *     wave's speed; a duck waiting at the U-bend is swept through by any surge big enough to fill it.
 *   - The top of the spiral is the kitchen sink's plughole: the ride is over there, and the kitchen level takes on.
 *
 * Plain code on a fixed step (no drawing), so play tests and unit tests can inspect it.
 * Positions are Blender axes (x, y ground, z up), in units of 10 cm.
 */
import type { NoteGoal } from "./goalNote";
import * as THREE from "three";
import { PIPES, PIPE_SPECS, PLUGHOLE, Pipe } from "./pipesMap";
import { LongPipe, WIND, touchesButton, type Drift, type Lean } from "./pipesWind";

// The level's map and tuning live in src/pipesMap.ts; re-exported so everything else keeps importing the level from here.
export * from "./pipesMap";

/** A surge: its front is `front` along pipe `pipe`. `out` once its front has poured out of the pipe's end (its tail is still in it). */
export interface Surge { pipe: number; front: number; height: number; speed: number; length: number; out?: boolean }

export type Mode = "fall" | "pipe";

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
  t: number;
  /** Lost things picked up, and which to-do goals are done. */
  found: string[];
  goalsDone: string[];
  /** The whirlpool's spin still on the duck (radians/s), and how far it still has to fall (units). */
  spinRate: number;
  fallHeight: number;
  /** The long pipe: lost buttons caught on this ride, how many it takes, and whether it has turned for home. */
  buttons: number;
  buttonsNeeded: number;
  homeward: boolean;
  /** The ride is over: the duck has reached the kitchen sink's plughole (the kitchen level loads). */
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
  const r = PIPES.radius, ds = pipe.length / (pipe.samples.length - 1);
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
  rodeSpiral = false;
  angle = 0;
  angleVel = 0;
  surfing: Surge | null = null;
  waiting = false;
  squeak = 0;
  t = 0;
  /** Set for one step when something happens that the view shows: the duck landed (fall speed). */
  splashed = 0;
  private glugIn: number = PIPES.glugFirst;
  readonly keys = new Set<string>();
  readonly stick = new THREE.Vector2();

  /** `need`: buttons to catch on the long pipe before it turns for home (0: straight home); `seed`: its twists and turns. */
  constructor(opts: { need?: number; seed?: number } = {}) {
    this.pipes = PIPE_SPECS.map((p) => new Pipe({ ...p }));
    this.wind = new LongPipe(this.pipes, this.retired, (spec) => new Pipe(spec), driftDown, opts.need ?? WIND.need, opts.seed ?? 1);
    this.startWind();
  }
  /** The ride is over: the duck has reached the kitchen sink's plughole (the kitchen level takes over from here). */
  rideOver = false;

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
    const again = this.keys.has(code); // a held key repeats: that's one squeak, not many
    this.keys.add(code);
    if (code === "Space" && !again) this.squeakNow();
  }
  keyUp(code: string) { this.keys.delete(code); }
  releaseAll() { this.keys.clear(); this.stick.set(0, 0); }
  setStick(x: number, y: number) { this.stick.set(x, y); }
  squeakNow() { this.squeak = 1; }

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
    for (const g of this.surges) h += PIPES.surgeRise * g.height * surgeShape(this.behindFront(g, p, s), g.length);
    return h;
  }

  /** The current at `s` along pipe `p` (units/s): the pipe's own flow, and the rush home once the last button is caught. Surges ride on this. */
  currentAt(p: number, s: number) { return this.pipes[p].at(s).water + this.wind.rush(p); }

  /** Water speed at `s` along pipe `p` (units/s): the current plus the surges' push. */
  waterAt(p: number, s: number) {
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
    if (this.pipeIndex(this.pipes[p].spec.next) === g.pipe) return g.front + this.pipes[p].length - s;
    // (just ahead of it, in the pipe it is about to reach: its foam shows there a moment before it does)
    if (this.pipeIndex(this.pipes[g.pipe].spec.next) === p) return g.front - this.pipes[g.pipe].length - s;
    return NaN;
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
    this.picked = null;
    this.squeak = Math.max(0, this.squeak - dt * 2.5);
    // The bath empties in glugs
    this.glugIn -= dt;
    if (this.glugIn <= 0) { this.surge("bath"); this.glugIn += PIPES.glugEvery; }
    this.moveSurges(dt);
    const input = this.input();
    this.spinDown(dt);
    if (this.mode === "fall") this.fall(dt);
    else if (!this.rideOver) this.ridePipe(dt, input);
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
      // The surge's front has reached the end of this pipe: it carries on into the next one
      // (into the long pipe's next piece, if it has been made yet; or out into the kitchen sink)
      const into = this.pipeIndex(p.spec.next);
      if (into < 0 || this.retired.has(into)) g.out = true;
      else { g.pipe = into; g.front -= p.length; }
    }
  }

  private ridePipe(dt: number, input: { x: number; y: number }) {
    const P = PIPES;
    const pipe = this.current;
    const water = this.waterAt(this.pipe, this.s);
    // Surfing: carried at the surge's speed, seated just behind its front, until it runs out or the duck brakes
    // (a surge that has poured out of the pipe's end only has its tail left: it can't be ridden)
    if (this.surfing && (!this.surges.includes(this.surfing) || this.surfing.out || input.y < -0.5)) this.surfing = null;
    // (its front runs on into the next pipe a moment before the duck does: `front` is how far that is along the duck's own)
    let front = this.surfing ? this.s + this.behindFront(this.surfing, this.pipe, this.s) : NaN;
    if (this.surfing && !(front >= this.s - 1)) this.surfing = null;
    if (!this.surfing) {
      for (const g of this.surges) {
        if (g.pipe !== this.pipe || g.out || g.height < 0.3) continue;
        const behind = g.front - this.s;
        if (behind < 0 || behind > P.surgeFace) continue;
        // Caught: paddling with it, or swept up while waiting at the U-bend
        if (input.y > 0.3 || this.waiting) { this.surfing = g; front = g.front; this.squeakNow(); }
      }
    }
    this.waiting = false;
    if (this.surfing) {
      this.v = this.surfing.speed;
      // Eases onto its seat just behind the front, never falling far behind it
      this.s += (front - P.surfSeat - this.s) * (1 - Math.exp(-6 * dt));
      this.s = Math.max(this.s, front - P.surfSeat - 0.3);
    } else {
      // The water carries the duck; paddling adds or takes a little
      this.v += (water - this.v) * (1 - Math.exp(-P.carry * dt));
      if (input.y !== 0) this.v = clamp(this.v + input.y * P.paddle * dt, water - P.paddleTop, water + P.paddleTop);
    }
    // Round the wall: bends throw the duck to the outside, steering pushes it round, gravity pulls it back down
    const here = pipe.at(this.s);
    let throwOut = -this.v * this.v * here.bend; // bending right throws it up the left wall
    // Steering beats bends (Peter's pick): steering against the throw cancels it, so either wall can be ridden anywhere
    if (input.x * throwOut < 0) throwOut *= 1 - Math.min(1, Math.abs(input.x));
    const round = stepRound({ angle: this.angle, vel: this.angleVel }, throwOut, input.x * P.steer, PIPES.radius, dt);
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
    if (this.surfing) this.s = Math.min(this.s, front);
    if (trap !== undefined && this.s > trap + 0.5) this.passedUBend = true;
    if (this.s >= pipe.length) this.leavePipe();
  }

  private leavePipe() {
    const pipe = this.current;
    if (pipe.spec.next === "kitchen") {
      this.rodeSpiral = this.rideOver = true;
      this.surfing = null;
      this.s = pipe.length;
      this.squeakNow();
      return;
    }
    // (a surge the duck is on carries on into the next pipe with it)
    this.s -= pipe.length;
    this.pipe = this.pipeIndex(pipe.spec.next);
  }

  /** Pick up a lost thing the duck is touching. */
  private pickUp() {
    // Lost buttons in the long pipe (only until enough are caught)
    const wind = this.wind;
    if (this.mode === "pipe" && wind.caught < wind.need) {
      const water = PIPES.radius - PIPES.depth;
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
    for (const l of LOST) {
      if (this.found.has(l.name)) continue;
      const here = this.mode === "pipe" && this.current.spec.name === l.pipe && Math.abs(this.s - l.s) <= LOST_REACH && Math.abs(this.angle - l.angle) <= 20;
      if (!here) continue;
      this.found.add(l.name);
      this.picked = l.name;
      this.squeakNow();
    }
  }

  /** The to-do list: each goal and whether it's done (lost things: how many of them found). */
  goals(): NoteGoal[] {
    const { caught, need } = this.wind;
    const done: Record<string, boolean> = {
      uBend: this.passedUBend, buttons: this.buttonsDone, spiral: this.rodeSpiral, lost: this.found.size === LOST.length,
    };
    return GOALS.filter((g) => g.name !== "buttons" || need > 0).map((g) => ({
      ...g, label: g.name === "buttons" ? `Catch ${need} lost buttons on the long pipe` : g.label, done: done[g.name],
      ...(g.name === "lost" ? { count: `${this.found.size}/${LOST.length}`, steps: true } : g.name === "buttons" && !this.buttonsDone ? { count: `${caught}/${need}` } : {}),
    }));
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
    // A new long pipe, with new buttons to catch (the to-do list keeps its ticks)
    this.startWind();
  }

  /** Put the duck somewhere in a pipe (for tests). */
  place(pipe: string, s: number, angle = 0, speed?: number) {
    this.surfing = null;
    this.spinRate = this.spinAngle = 0;
    this.waiting = this.rideOver = false;
    this.mode = "pipe";
    this.pipe = this.pipeIndex(pipe);
    this.s = s;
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
    const p = this.current.at(this.s);
    const a = THREE.MathUtils.degToRad(this.angle);
    // Round the wall: down is -up; positive angles climb the right-hand wall
    const out = p.up.clone().multiplyScalar(-Math.cos(a)).addScaledVector(p.right, Math.sin(a));
    const pos = p.pos.clone().addScaledVector(out, PIPES.radius - PIPES.depth - this.levelAt(this.pipe, this.s));
    const up = out.negate();
    return { pos, forward: spun(p.tangent.clone(), up), up };
  }

  state(): PipesState {
    const { pos, forward } = this.pose();
    const inPipe = this.mode === "pipe";
    // (a falling duck reports its fall speed and height)
    return {
      mode: this.mode, pipe: this.current.spec.name, s: this.s,
      speed: inPipe ? this.v : this.fallSpeed,
      water: inPipe ? this.waterAt(this.pipe, this.s) : 0, angle: this.angle, surfing: !!this.surfing,
      waiting: this.waiting, level: inPipe ? this.levelAt(this.pipe, this.s) : 0,
      x: pos.x, y: pos.y, z: pos.z, heading: THREE.MathUtils.radToDeg(Math.atan2(forward.y, forward.x)), squeak: this.squeak,
      t: this.t,
      found: [...this.found], goalsDone: this.goals().filter((g) => g.done).map((g) => g.name),
      spinRate: this.spinRate, fallHeight: inPipe ? 0 : this.fallHeight,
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

/** Lost things that went down the plugholes: each lies in a pipe, `s` units along and `angle` degrees round the wall (picked up within reach along and 20 degrees round). */
export interface LostThing { name: string; label: string; pipe: string; s: number; angle: number }
export const LOST: LostThing[] = [
  // Caught in the U-bend, where every duck waits for the glug
  { name: "razor", label: "Dad's razor cap", pipe: "bath", s: PIPE_SPECS[0].trapAt! - PIPES.trapWait, angle: 0 },
  // Up the spiral's outside wall: carve for it
  { name: "teaspoon", label: "a teaspoon", pipe: "spiral", s: 20, angle: 76 },
  // Up the spiral's inside wall, just below the kitchen sink's plughole: steer across for it
  { name: "clip", label: "Grandma's hair clip", pipe: "spiral", s: 36, angle: -30 },
];
export const LOST_REACH = 0.7;

/** A lost button lying in the long pipe: its piece (index into `pipes`), distance along it, degrees up the wall, a colour pick. */
export interface Button { pipe: number; s: number; angle: number; colour: number; taken: boolean }

/** The loose to-do list for the ride. */
export const GOALS = [
  { name: "uBend", label: "Get past the U-bend" },
  { name: "buttons", label: "Catch the lost buttons on the long pipe" },
  { name: "spiral", label: "Ride the spiral up to the kitchen" },
  { name: "lost", label: "Find the lost things" },
];
