/**
 * The water slide (?level=slide): one long, fast ride down an open flume, with loops, jumps and a pool to skim across.
 *
 * The duck has a place along the slide (`s`), an angle round its wall (`a`, 0 = the bottom, + = the right-hand wall) and
 * a height off the water (`h`). Bends throw it up the walls and steering pushes it round them. Space hops, and in the
 * air it turns a flip. There is no losing: jumps always land, and the worst a foam noodle does is slow the duck down.
 *
 * Plain code on a fixed step (no drawing), so tests can play it. Positions are Blender axes, in units of 10 cm.
 */
import * as THREE from "three";
import { POOL, SlideCourse, slideThings, type Frame, type Spot } from "./slideCourse";
import { Brood, PER } from "./slideDucklings";
import { Whirl, WHIRL, type Rider } from "./slideWhirl";

export const SLIDE = {
  /** The water's speed on the level, how much steepness adds or takes, and its limits (units/s). */
  flow: 17, slope: 20, slowest: 13, fastest: 30,
  /** How quickly the duck takes up the water's speed (per second), and the most paddling adds or takes. */
  carry: 0.9, paddle: 3,
  /** Pull down to the water (units/s²), and the least it feels over the top of a hill. */
  gravity: 24, lightest: 9,
  /** The steering push round the wall (units/s²), how quickly sliding round it dies down (per second), and the highest it rides (radians). */
  steer: 34, damp: 3.6, highest: 1.25,
  /** How much of a bend's throw steering against it cancels. */
  against: 0.8,
  /** A hop's push off, a press remembered this long before landing (s), and the most room over the duck in the tunnel. */
  hop: 10, early: 0.15, roof: 1.9,
  /** Whooshes: extra speed (units/s), and how quickly it wears off (per second). Every so many bubbles gives a small one. */
  whoosh: 12, smallWhoosh: 6, wears: 0.6, streak: 10,
  /** A foam noodle takes this share of the speed. */
  noodle: 0.4,
  /** Seconds a flip takes. */
  flip: 0.42,
  /** Skimming the pool: speed kept at each skip, kept with a well-timed Space, how hard it bounces, and too slow to skip. */
  skip: 0.78, goodSkip: 0.9, bounce: 0.3, highSkip: 7.5, slow: 8, timing: 0.22,
  /** How close counts: along and across for bubbles, rings and the rest. */
  reach: { bubble: 1.15, ring: 1.75, ball: 1.35, whoosh: 1.3, noodle: 0.75 },
  /** Dropped in by the wave from the garden: how high, and how fast along. */
  dropped: { h: 5, v: 12 },
  /** Seconds after it comes to rest before the card shows (it goes again when the plug pops out: see WHIRL). */
  cardAfter: 1.2,
  points: { bubble: 10, ring: 100, flip: 50, skip: 25, ball: 20 },
} as const;

export interface Ball { spot: Spot; hit: number; from: THREE.Vector3; fly: THREE.Vector3 }
export interface SlideState {
  s: number; speed: number; a: number; h: number; x: number; y: number; z: number; kind: string; afloat: boolean;
  bubbles: number; rings: number; flips: number; skips: number; balls: number; score: number; time: number; t: number; /** The plughole: seconds since it began to glug (-1: not yet), and where it is. */ whirl: { t: number; s: number; y: number }; finished: boolean; goalsDone: string[]; squeak: number;
}

const KEYS = { left: ["ArrowLeft", "KeyA"], right: ["ArrowRight", "KeyD"], up: ["ArrowUp", "KeyW"], down: ["ArrowDown", "KeyS"] };
const { clamp } = THREE.MathUtils;

export class SlideLevel {
  readonly things: ReturnType<typeof slideThings>;
  s = 2; v = 0; a = 0; av = 0; h = 0; vh = 0;
  /** Extra speed from whooshes. */
  extra = 0;
  /** The ducklings from the garden, coming down behind. */
  readonly brood: Brood;
  /** The whirlpool that takes everyone on to the swimming pool. */
  readonly whirl = new Whirl();
  /** The way the duck is turned from straight along the slide (radians, + = left), and how far down the plughole it is (0..1): both only in the whirlpool. */
  turn = 0; down = 0;
  private riders: Rider[] = [];
  popped = new Set<number>();
  threaded = new Set<number>();
  balls: Ball[] = [];
  flips = 0; skips = 0;
  /** The flip being turned: 0..1 (-1: none), and which way: 0 = over forwards, -1 / 1 = rolling left / right. */
  flipping = -1; flipSide = 0;
  /** Seconds of riding (stops when the duck does), and all the time that has passed. */
  time = 0; t = 0;
  squeak = 0; wobble = 0; paddle = 0;
  /** Seconds since the duck came to rest on the pool (-1: still going). */
  rest = -1;
  /** Set for one step, for the view: how hard the duck hit the water, and something to cheer about. */
  splashed = 0;
  cheer = "";
  /** What to cheer in the first step. */
  private opening = "";
  readonly done = new Set<string>();
  private asked = Infinity;
  private flipAsked = false;
  private readonly keys = new Set<string>();
  private readonly stick = new THREE.Vector2();
  private readonly f: Frame;

  /** `dropped`: start by falling in at the top, off the garden's wave. `stay`: seconds at rest until the plug glugs. */
  constructor(dropped = false, readonly course = new SlideCourse(), private readonly stay: number = WHIRL.after) {
    this.things = slideThings(course);
    this.brood = new Brood(course.length);
    this.f = course.frame(0);
    this.restart(dropped);
  }

  restart(dropped = false) {
    this.s = 2; this.v = 6; this.a = this.av = this.h = this.vh = this.extra = 0;
    this.popped.clear(); this.threaded.clear();
    this.balls = this.things.balls.map((spot) => ({ spot, hit: -1, from: new THREE.Vector3(), fly: new THREE.Vector3() }));
    this.flips = this.skips = this.time = this.squeak = this.wobble = 0;
    this.flipping = this.rest = -1;
    this.asked = Infinity;
    this.flipAsked = false;
    if (dropped) { this.h = SLIDE.dropped.h; this.v = SLIDE.dropped.v; }
    this.whirl.reset();
    this.turn = this.down = 0;
    this.opening = dropped ? "Wheee!" : "";
    this.brood.reset(this);
  }

  keyDown(code: string, repeat = false) { this.keys.add(code); if (code === "Space" && !repeat) this.press(); }
  keyUp(code: string) { this.keys.delete(code); }
  releaseAll() { this.keys.clear(); this.stick.set(0, 0); }
  setStick(x: number, y: number) { this.stick.set(x, y); }

  get kind() { return this.course.kindAt(this.s); }
  /** On the water (not hopping, flying or skipping). */
  get afloat() { return this.h <= 0 && this.kind !== "gap"; }
  /** Time for the score card: at rest on the pool, until the plug pops out. */
  get carded() { return this.rest > SLIDE.cardAfter && this.whirl.since < 0; }
  /** The duck has gone down the plughole, on its way to the swimming pool. */
  get finished() { return this.whirl.finished; }
  get score() {
    const p = SLIDE.points;
    return this.popped.size * p.bubble + this.threaded.size * p.ring + this.flips * p.flip + this.skips * p.skip + this.balls.filter((b) => b.hit >= 0).length * p.ball;
  }

  /** Space, a tap or the pad's button: hop, flip in the air, or time a skip on the pool. */
  press() {
    if (this.rest >= 0) { this.squeak = 1; return; }
    this.asked = 0;
    if (!this.afloat && this.kind !== "pool") {
      if (this.flipping < 0) this.startFlip(); else this.flipAsked = true;
    }
  }

  private startFlip() {
    const x = this.input().x;
    this.flipping = 0;
    this.flipSide = Math.abs(x) > 0.4 ? Math.sign(x) : 0;
    this.squeak = 1;
  }

  private input() {
    const held = (codes: string[]) => (codes.some((k) => this.keys.has(k)) ? 1 : 0);
    const x = held(KEYS.right) - held(KEYS.left), y = held(KEYS.up) - held(KEYS.down);
    if (x || y) return { x, y };
    return this.stick.length() > 0.15 ? { x: this.stick.x, y: this.stick.y } : { x: 0, y: 0 };
  }

  /** The water's speed at `s`: faster down steep slopes, slower up. */
  flowAt(s: number) { return clamp(SLIDE.flow - SLIDE.slope * this.course.frame(s, this.f).along.z, SLIDE.slowest, SLIDE.fastest); }

  /** What pulls the duck about at `s` and speed `v` (units/s²): into the slide, and towards its right-hand wall. */
  pull(s: number, v: number) {
    const f = this.course.frame(s, this.f), g = SLIDE.gravity;
    return { down: Math.max(SLIDE.lightest, g * f.up.z + v * v * f.curve.dot(f.up)), right: -g * f.right.z - v * v * f.curve.dot(f.right) };
  }

  step(dt: number) {
    this.splashed = 0;
    this.cheer = this.opening;
    this.opening = "";
    // In small steps, so a slow screen plays the same game as a fast one
    this.brood.clearSplashes();
    this.whirl.clear();
    for (let left = clamp(dt, 0, 0.1); left > 1e-6; left -= 1 / 60) {
      const part = Math.min(left, 1 / 60);
      this.move(part);
      if (this.whirl.on) this.swirl(part); else this.brood.step(part, this, (s) => this.course.kindAt(s));
    }
    if (this.whirl.cheer) this.cheer = this.whirl.cheer;
  }

  /** Round the plughole and down, the ducklings first. */
  private swirl(dt: number) {
    const { list } = this.brood;
    if (this.whirl.t === 0) this.riders = [...list, this].map((k) => ({ s: k.s, y: k.a * PER, h: 0, turn: k.turn, down: 0 }));
    this.whirl.step(dt, this.riders);
    this.riders.forEach((r, i) => {
      const k = list[i] ?? this;
      k.s = r.s; k.a = r.y / PER; k.h = r.h; k.turn = r.turn; k.down = r.down;
    });
  }

  private move(dt: number) {
    const S = SLIDE, input = this.input(), was = this.s, before = this.kind;
    this.t += dt;
    this.squeak = Math.max(0, this.squeak - 2.5 * dt);
    this.wobble = Math.max(0, this.wobble - 1.6 * dt);
    this.asked += dt;
    this.paddle = input.y;
    this.extra *= Math.exp(-S.wears * dt);
    for (const b of this.balls) if (b.hit >= 0) b.hit += dt;
    this.turnFlip(dt);
    if (before === "pool") { this.skim(dt, input); return; }
    this.time += dt;

    this.v += (this.flowAt(this.s) + this.extra + S.paddle * input.y - this.v) * (1 - Math.exp(-S.carry * dt));
    this.s += this.v * dt;

    // Round the wall
    const { down, right } = this.pull(this.s, this.v), r = this.course.frame(this.s, this.f).radius, flying = this.kind === "gap";
    let push = flying ? 0 : right * Math.cos(this.a);
    if (input.x * push < 0) push *= 1 - S.against * Math.abs(input.x);
    const back = flying ? 5 : Math.min(down, 45);
    this.av += ((push - back * Math.sin(this.a) + S.steer * input.x) / r - S.damp * this.av) * dt;
    this.a += this.av * dt;
    if (Math.abs(this.a) > S.highest) { this.a = Math.sign(this.a) * S.highest; this.av = 0; }

    // Off the water
    const kind = this.kind;
    if (this.h > 0 || this.vh > 0) {
      this.vh -= down * dt;
      this.h += this.vh * dt;
      if (kind === "tunnel" && this.h > S.roof) { this.h = S.roof; this.vh = Math.min(0, this.vh); }
      if (this.h <= 0) {
        if (kind !== "gap") this.splashed = clamp(-this.vh / 14, 0.2, 0.8);
        this.h = this.vh = 0;
      }
    } else if (kind !== "gap" && this.asked < S.early) {
      this.asked = Infinity;
      this.vh = S.hop;
      this.h = 0.01;
      this.squeak = 1;
    }
    if (before !== "gap" && kind === "gap") { this.cheer = "Wheee!"; this.asked = Infinity; }
    if (before === "gap" && kind !== "gap") {
      this.splashed = 1;
      if (kind === "pool") { this.done.add("splash"); this.touch(); }
      this.done.add("jump");
    }
    this.pick(was);
    for (const m of this.course.marks) if (was < m.s && this.s >= m.s) { if (m.goal) this.done.add(m.goal); if (m.cheer) this.cheer = m.cheer; }
  }

  private turnFlip(dt: number) {
    if (this.flipping < 0) return;
    this.flipping += dt / SLIDE.flip;
    if (this.flipping < 1) return;
    this.flips++;
    this.cheer = this.flipSide ? "Barrel roll!" : "Flip!";
    if (this.flips >= 5) this.done.add("flips");
    this.flipping = -1;
    if (this.flipAsked && !this.afloat && this.kind !== "pool") this.startFlip();
    this.flipAsked = false;
  }

  /** Skipping over the pool like a flat stone, slower each time, then gliding to a stop. */
  private skim(dt: number, input: { x: number; y: number }) {
    const S = SLIDE, edge = this.course.end - 5;
    if (this.rest >= 0) {
      this.rest += dt;
      if (this.whirl.on) return;
      this.v *= Math.exp(-1.5 * dt);
      this.s = Math.min(edge, this.s + this.v * dt);
      if (this.rest > this.stay) { this.v = this.av = 0; this.whirl.start([...this.brood.list, this].map((k) => ({ s: k.s, y: k.a * PER })), this.course.end, POOL.half); }
      return;
    }
    this.time += dt;
    const was = this.s;
    this.s = Math.min(edge, this.s + this.v * dt);
    this.av += (3 * input.x - 2.5 * this.av) * dt;
    this.a = clamp(this.a + this.av * dt, -7, 7);
    if (this.h > 0 || this.vh > 0) {
      this.vh -= S.gravity * dt;
      this.h += this.vh * dt;
      if (this.h <= 0) this.touch();
    } else this.v *= Math.exp(-0.9 * dt);
    this.pick(was);
    if (this.h <= 0 && (this.v < 1.6 || this.s >= edge)) { this.rest = 0; this.squeak = 1; }
  }

  /** Touching the pool: a skip while it's fast enough, a better one with Space pressed just before. */
  private touch() {
    const S = SLIDE, good = this.asked < S.timing;
    this.h = this.vh = 0;
    this.asked = Infinity;
    this.splashed = Math.max(this.splashed, clamp(this.v / 28, 0.3, 1));
    if (this.v < S.slow) return;
    this.skips++;
    this.v *= good ? S.goodSkip : S.skip;
    this.vh = Math.min(S.highSkip, S.bounce * this.v);
    this.h = 0.01;
    this.cheer = good ? "Perfect skip!" : "Skip!";
    if (this.skips >= 7) this.done.add("skips");
  }

  /** Everything the duck passed since `was`. */
  private pick(was: number) {
    const S = SLIDE, c = this.course, me = { s: this.s, a: this.a, h: this.h }, here = c.across(me);
    const near = (o: Spot, reach: number, long = 0.6) => {
      if (o.s < was - long || o.s > this.s + long) return false;
      const q = c.across(o);
      return Math.hypot(q.x - here.x, q.y - here.y) < reach;
    };
    const { bubbles, rings, whooshes, noodles } = this.things;
    bubbles.forEach((o, i) => {
      if (this.popped.has(i) || !near(o, S.reach.bubble)) return;
      this.popped.add(i);
      if (this.popped.size % S.streak === 0) { this.extra += S.smallWhoosh; this.cheer = `${this.popped.size} bubbles!`; this.squeak = 1; }
      if (this.popped.size >= 0.75 * bubbles.length) this.done.add("bubbles");
    });
    rings.forEach((o, i) => {
      if (this.threaded.has(i) || !near(o, S.reach.ring, 0)) return;
      this.threaded.add(i);
      this.extra += S.smallWhoosh;
      this.squeak = 1;
      this.cheer = this.threaded.size === rings.length ? "Every ring!" : "Through the ring!";
      if (this.threaded.size === rings.length) this.done.add("rings");
    });
    for (const o of whooshes) if (this.h < 0.4 && was < o.s && this.s >= o.s && near(o, S.reach.whoosh)) { this.extra = Math.max(this.extra, S.whoosh); this.squeak = 1; this.cheer = "Whoosh!"; }
    for (const o of noodles) if (this.h < 0.55 && was < o.s && this.s >= o.s && near(o, 2 * S.reach.noodle + 0.6)) { this.v *= 1 - S.noodle; this.extra = 0; this.wobble = 1; this.vh = 4; this.h = 0.01; this.cheer = "Boing!"; }
    for (const b of this.balls) if (b.hit < 0 && near(b.spot, S.reach.ball)) {
      const f = c.frame(b.spot.s, this.f), side = Math.sign(c.across(b.spot).x - here.x) || 1;
      b.hit = 0;
      b.from.copy(c.place(b.spot));
      c.frame(b.spot.s, this.f);
      b.fly.copy(f.along).multiplyScalar(1.15 * this.v).addScaledVector(f.right, 5 * side).addScaledVector(f.up, 11);
      this.squeak = 1;
    }
  }

  goals() {
    const list: [string, string, string?][] = [
      ...(this.course.marks.some((m) => m.goal === "loop") ? [["loop", "Loop the loop"] as [string, string]] : []), ["bubbles", "Pop most of the bubbles", `${this.popped.size}/${this.things.bubbles.length}`],
      ["rings", "Fly through every rubber ring", `${this.threaded.size}/${this.things.rings.length}`],
      ["flips", "Turn 5 flips in one ride", `${Math.min(5, this.flips)}/5`], ["skips", "Skip 7 times across the pool"],
    ];
    // Once too many have gone by there's no catching up on this ride, so they aren't asked for
    const { bubbles, rings } = this.things, missed = (all: readonly { s: number }[], got: ReadonlySet<number>) => all.filter((o, i) => o.s < this.s - 1 && !got.has(i)).length;
    const away: Record<string, boolean> = { bubbles: missed(bubbles, this.popped) > 0.25 * bubbles.length, rings: missed(rings, this.threaded) > 0, flips: this.kind === "pool" };
    return list.map(([name, label, count]) => ({ name, label, away: !!away[name], done: this.done.has(name), ...(count && !this.done.has(name) ? { count } : {}) }));
  }

  /** Put the duck somewhere on the slide, at the water's speed (for tests). */
  place(s: number, a = 0) { this.s = s; this.a = a; this.av = this.h = this.vh = this.extra = 0; this.v = this.flowAt(s); this.rest = this.flipping = -1; this.whirl.reset(); this.turn = this.down = 0; this.brood.reset(this); }

  state(): SlideState {
    const p = this.course.place(this);
    return {
      s: this.s, speed: this.v, a: this.a, h: this.h, x: p.x, y: p.y, z: p.z, kind: this.kind, afloat: this.afloat,
      bubbles: this.popped.size, rings: this.threaded.size, flips: this.flips, skips: this.skips, balls: this.balls.filter((b) => b.hit >= 0).length,
      score: this.score, time: this.time, t: this.t, whirl: { t: this.whirl.t, s: this.whirl.s, y: this.whirl.y }, finished: this.finished, goalsDone: [...this.done], squeak: this.squeak,
    };
  }
}
