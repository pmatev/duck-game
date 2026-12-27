/**
 * The swimming pool (?level=pool), rough version: big coloured plugs, each with its own whirlpool game.
 *
 * Bump a plug's buoy and the plug pops out. The red one sucks in every toy the duck shoves its way, until its time is up
 * and it burps the lot back out. The yellow one carries the duck round and round, winding it up, until Space lets go and
 * flings it at ten floating bottles. The green one whirls ten ducklings round to be gathered up, and the blue one swallows
 * the duck and shoots it out somewhere else. Each game done takes a chain off the giant plug in the middle, and once it's
 * free, pulling it spins everything down and back to the bath (src/poolFinale.ts). There is no losing: whatever goes down comes back up.
 *
 * Plain code on a fixed step (no drawing), so tests can play it. Positions are Blender axes in units of 10 cm, with the
 * water's surface at z = 0; "up" on the screen is +y.
 */
import * as THREE from "three";
import { easeLevel } from "./floaters";
import { DucklingGame, ROUND } from "./poolDucklings";
import { FINALE, PoolFinale, type Swept } from "./poolFinale";
import { GOAL, type PoolGoal } from "./poolGoals";
import { PLACES, TRIP, type PlaceName, type Trip } from "./poolTrips";
import { angleTo, seededRandom } from "./sums";

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** The pool: half its length and width, and how round its corners are. */
export const BASIN = { x: 30, y: 19, corner: 7 };
/** Where the slide drops the duck in: the end of the flume, over the back edge. */
export const SPOUT = { x: -3, y: 18.5, z: 4.6 };

export const SWIM = {
  /** Paddling speed (units/s), how fast the duck turns (radians/s), and how quickly it takes up speed or glides to a stop (per second). */
  paddle: 4.6, turn: 7, pickUp: 3.2, glide: 1.5,
  /** Going faster than it can paddle, it skims: it slows this gently (per second), and steering bends its way this much (radians/s). */
  skim: 0.42, bend: 0.7,
  gravity: 22, hop: 6.5,
  /** Speed kept bouncing off the sides. */
  bounce: 0.6,
  /** Size of the duck, for bumping into things. */
  size: 0.7,
  /** Seconds the whirlpools take to spin up and to settle. */
  ramp: 1.4,
  /** How strongly a whirlpool takes hold of the duck (per second). */
  grip: 5,
  /** A plug's buoy is pulled when the duck comes this close. */
  tug: 1.7,
} as const;

/** Feeding the plughole. */
export const FEED = {
  /** Seconds the plug stays out, how close to the hole a toy (or the duck) is swallowed, and how long the duck stays down. */
  time: 45, mouth: 1.05, stuck: 0.75,
  /** Seconds it hiccups before the burp, between toys flying out, and how near the duck has to be to go up with them. */
  hiccup: 1.7, every: 0.09, blast: 6,
  up: 17,
  /** Toys to feed it for the red chain to come off. */
  need: 3,
} as const;

/** The slingshot. */
export const FLING = {
  /** Seconds the plug stays out once the duck has left the whirlpool, and seconds to wind right up (paddling with the spin is quicker). */
  time: 14, wind: 3.6, quicker: 1.9,
  /** Round the ring: the speed at first and when wound up, and how gently the duck is held to the ring. */
  slow: 5.2, fast: 8, hold: 2.2,
  /** Let go: speed barely wound and fully wound (units/s), and seconds it flies free of every whirlpool. */
  weak: 13, strong: 25, free: 1.6,
  /** Aim help: let go within this angle of the bottles (radians) and only this share of the miss is left. */
  help: 0.65, miss: 0.4,
  /** A knock of this speed topples a bottle, and seconds from the first knock until they stand up again. */
  topple: 2.2, stand: 5.5,
  bottle: 0.5, weight: 0.22, springy: 0.85,
  /** Bottles down in one go for the yellow chain to come off. */
  need: 7,
} as const;

export type PlugName = "red" | "yellow" | "green" | "blue" | "giant";
export interface Plug {
  name: PlugName; x: number; y: number;
  /** How far its whirlpool reaches, how wide and deep its funnel is, and how fast it spins (units/s). */
  reach: number; wide: number; deep: number; spin: number;
  /** 0..1, how hard it is swirling, and seconds until the plug goes back in (0 = it's in). */
  level: number; out: number;
}
/** How much a whirlpool draws things in, next to how fast it spins them round: the green one lets the duck go round and round, the blue one always gets it. */
const PULL: Partial<Record<PlugName, number>> = { green: 0.16, blue: 1 };
/** The slingshot's ring, round the yellow plug. */
export const RING = 4;

function plugs(): Plug[] {
  const plug = (name: PlugName, x: number, y: number, reach = 0, wide = 1, deep = 0, spin = 0): Plug => ({ name, x, y, reach, wide, deep, spin, level: 0, out: 0 });
  return [plug("red", -17, 5.5, 11, 1.7, 2.6, 5), plug("yellow", 8, 9, 7, 2.8, 2.6, 5.2), plug("green", -18, -10, 8.8, 1.5, 2, 4.2), plug("blue", 18, -10, 6.5, 1.5, 2.6, 5), plug("giant", 0, -5.5, 36, 4.5, 7, 10)];
}

export type ToyKind = "ball" | "float" | "flipflop" | "ring";
export interface Toy {
  kind: ToyKind; r: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number;
  /** Where it drifts back to. */
  homeX: number; homeY: number;
  /** Afloat, being swallowed (seconds so far in `down`), inside the plughole, or flying back out. */
  state: "afloat" | "swallowed" | "inside" | "flying"; down: number;
}
export interface Bottle { homeX: number; homeY: number; x: number; y: number; vx: number; vy: number; down: boolean; /** Radians it has toppled, and which way. */ tip: number; way: number; }

const TOYS: [ToyKind, number, number][] = [
  ["ball", -5.5, 10], ["ring", -6, 1], ["flipflop", -8.5, 14.5], ["float", -26, -2], ["ball", -11, -8], ["flipflop", -23, -5.5],
  ["ring", -25, 14], ["float", -7, -13], ["ball", -26, -13], ["flipflop", -10, -4.5], ["ring", -13, -14.5], ["float", -13, 17.3],
];
const SIZES: Record<ToyKind, number> = { ball: 1, float: 0.95, flipflop: 0.65, ring: 1.05 };

/** The ten bottles: a triangle pointing at the slingshot, on the line the duck takes from the bottom of its ring. */
export const RACK = { x: 19, y: 5, gap: 1.45 };
function rack(): Bottle[] {
  const list: Bottle[] = [];
  for (let row = 0; row < 4; row++) for (let i = 0; i <= row; i++) {
    const x = RACK.x + row * RACK.gap * 0.87, y = RACK.y + (i - row / 2) * RACK.gap;
    list.push({ homeX: x, homeY: y, x, y, vx: 0, vy: 0, down: false, tip: 0, way: 0 });
  }
  return list;
}

const KEYS = { left: ["ArrowLeft", "KeyA"], right: ["ArrowRight", "KeyD"], up: ["ArrowUp", "KeyW"], down: ["ArrowDown", "KeyS"] };

/** Something that happened this step, for the view: splashes, glugs, burps. */
export interface Happening { what: "splash" | "glug" | "hiccup" | "burp" | "pop" | "plug" | "knock" | "fling" | "bump" | "chain" | "join" | "rumble" | "spout" | "dive"; x: number; y: number; hard: number; /** How high, when that isn't the pool's own water. */ z?: number }

export class PoolLevel {
  readonly plugs = plugs();
  readonly red = this.plugs[0];
  readonly yellow = this.plugs[1];
  readonly green = this.plugs[2];
  readonly blue = this.plugs[3];
  readonly giant = this.plugs[4];
  readonly round = new DucklingGame(this.green.x, this.green.y, SPOUT);
  toys: Toy[] = [];
  bottles: Bottle[] = [];
  x = 0; y = 0; h = 0; vx = 0; vy = 0; vh = 0;
  heading = -Math.PI / 2;
  /** Off the water; `h` is then its height over the calm surface (which can be below it, in a funnel), and 0 otherwise. */
  air = true;
  squeak = 0; bump = 0; paddling = 0;
  t = 0;
  /** 0..1, how wound up the slingshot is; -1 when the duck isn't on its ring. */
  wind = -1;
  /** Seconds left of flying free after being let go. */
  free = 0;
  /** The duck's trip through the blue plughole (null: none), and the places it has been. */
  trip: Trip | null = null;
  /** The giant plug is out: everything is going down (null: not yet). And the other plugs' buoys, swept along with it. */
  finale: PoolFinale | null = null;
  buoys: (Swept & { name: PlugName })[] = [];
  /** Diving off the board: the splash will be a big one. */
  diving = false;
  readonly found = new Set<PlaceName>();
  /** The lilo, with the hen asleep on it: where it is, and how awake she is (1 = just woken). */
  lilo = { x: 0, y: 0, vx: 0, vy: 0, awake: 0 };
  /** Seconds the duck has been down a plughole (-1: it isn't). */
  gulped = -1;
  /** Toys swallowed this time, and seconds until the burp (-1: no hiccups). */
  fed = 0;
  hiccup = -1;
  /** Bottles down this go, and seconds since the first fell (-1: all standing). */
  down = 0;
  since = -1;
  /** The last finished go at each game, so the score can say how it went; and how many goes there have been. */
  last = { fed: 0, down: 0, time: 0 };
  goes = { fed: 0, down: 0, time: 0 };
  /** The goals done since the level (re)started (src/poolGoals.ts); src/goals.ts remembers them between visits. */
  readonly done = new Set<PoolGoal>();
  /** The rubber ring the duck is sitting in, after landing in the middle of it (null: none). */
  worn: Toy | null = null;
  /** The one it has just hopped out of, which it can't come straight back down into. */
  private left: Toy | null = null;
  /** Let go of the slingshot and still flying along: whether it has hit a side, and whether the player has paddled (null: not flung). */
  private flight: { banked: boolean; paddled: boolean } | null = null;
  /** Chains off the giant plug. */
  readonly loose = new Set<PlugName>();
  happened: Happening[] = [];
  cheer = "";
  private burping: Toy[] = [];
  private burpIn = 0;
  private stuckFor = 0;
  private pressed = false;
  /** The plughole that has the duck. */
  private by = this.red;
  /** Where a flight between places comes down. */
  private to = { x: 0, y: 0, z: 0 };
  private readonly keys = new Set<string>();
  private readonly stick = new THREE.Vector2();
  private random = seededRandom(11);

  constructor() { this.restart(); }

  restart() {
    this.t = 0;
    for (const p of this.plugs) p.level = p.out = 0;
    this.random = seededRandom(11);
    this.toys = TOYS.map(([kind, x, y], i) => ({ kind, r: SIZES[kind], x, y, z: 0, vx: 0, vy: 0, vz: 0, turn: i * 1.3, homeX: x, homeY: y, state: "afloat", down: 0 }));
    this.bottles = rack();
    this.x = SPOUT.x; this.y = SPOUT.y; this.h = SPOUT.z; this.air = true; this.pressed = this.diving = false;
    this.vx = 0; this.vy = -9; this.vh = 3;
    this.heading = -Math.PI / 2;
    this.squeak = this.bump = this.free = this.fed = this.down = this.burpIn = this.stuckFor = 0;
    this.wind = this.gulped = this.hiccup = this.since = -1;
    this.last = { fed: 0, down: 0, time: 0 };
    this.goes = { fed: 0, down: 0, time: 0 };
    this.round.restart();
    this.trip = this.finale = this.worn = this.left = this.flight = null;
    this.buoys = this.plugs.slice(0, 4).map(({ name, x, y }) => ({ name, x, y }));
    this.found.clear();
    this.lilo = { x: PLACES[2].x - TRIP.seat, y: PLACES[2].y, vx: 0, vy: 0, awake: 0 };
    this.burping = [];
    this.done.clear();
    this.loose.clear();
  }

  keyDown(code: string, repeat = false) { this.keys.add(code); if (code === "Space" && !repeat) this.press(); }
  keyUp(code: string) { this.keys.delete(code); }
  releaseAll() { this.keys.clear(); this.stick.set(0, 0); }
  setStick(x: number, y: number) { this.stick.set(x, y); }

  get speed() { return Math.hypot(this.vx, this.vy); }
  get afloat() { return !this.air && this.gulped < 0 && !this.trip; }
  /** Standing (or floating) somewhere that isn't the pool: `h` is how high. */
  get perched() { return this.trip?.phase === "there" && !this.air; }
  /** Going faster than it can paddle: it skims over the water. */
  get skimming() { return this.speed > 1.25 * SWIM.paddle; }

  /** Space, a tap or the pad's button: let go of the slingshot, or squeak and hop. */
  press() { this.pressed = true; }

  /** (handled in the step, so that what it sets off is there for the view to see) */
  private act() {
    this.pressed = false;
    if (this.trip) { this.choose(this.trip); return; }
    if (this.gulped >= 0) return;
    this.squeak = 1;
    if (this.wind >= 0) this.letGo();
    else if (this.afloat && (!this.finale || this.finale.left)) this.jump(SWIM.hop); // (no hopping out once it's the duck's turn to go down)
  }

  /** Up off the water, from wherever its surface is just here. */
  private jump(speed: number) {
    if (!this.air) this.h = this.waterAt(this.x, this.y);
    this.air = true;
    this.vh = speed;
  }

  private input() {
    const held = (codes: string[]) => (codes.some((k) => this.keys.has(k)) ? 1 : 0);
    const x = held(KEYS.right) - held(KEYS.left), y = held(KEYS.up) - held(KEYS.down), l = Math.hypot(x, y);
    if (l) return { x: x / l, y: y / l, hard: 1 };
    const s = this.stick.length();
    return s > 0.15 ? { x: this.stick.x / s, y: this.stick.y / s, hard: Math.min(1, s) } : { x: 0, y: 0, hard: 0 };
  }

  /** The water's height at a spot: the funnels of the whirlpools, and the bulge before the burp. */
  waterAt(x: number, y: number) {
    let z = 0;
    for (const p of this.plugs) {
      if (p.level <= 0) continue;
      const r = Math.hypot(x - p.x, y - p.y);
      if (r < p.reach) z -= (p.deep * p.level * (1 - smoothstep(r / p.reach, 0.45, 1))) / (1 + (r / p.wide) ** 2);
    }
    return z + this.bulge * Math.exp(-(((x - this.red.x) ** 2 + (y - this.red.y) ** 2) / 6));
  }

  /** How far the water bulges up over the red plughole while it hiccups. */
  get bulge() {
    if (this.hiccup < 0) return 0;
    const k = 1 - this.hiccup / FEED.hiccup;
    return 1.5 * k * (0.6 + 0.4 * Math.sin(k * 26));
  }

  /** A sucking whirlpool's flow (units/s): round it anticlockwise and inwards. The giant one is as strong in every corner. */
  private suck(p: Plug, x: number, y: number) {
    const dx = x - p.x, dy = y - p.y, r = Math.hypot(dx, dy);
    if (p.level <= 0 || r >= p.reach || r < 1e-6) return { x: 0, y: 0 };
    const v = (p.level * p.spin * Math.min(1, r / 1.6) * (p === this.giant ? 1 : 1 - smoothstep(r / p.reach, 0.55, 1))) / r, pull = p === this.giant && this.finale ? this.finale.pull : PULL[p.name] ?? 0.38;
    return { x: (-dy - pull * dx) * v, y: (dx - pull * dy) * v };
  }

  /** The way to the bottles from the duck (radians), and how far off it the duck is heading. */
  get aim() {
    const to = Math.atan2(RACK.y - this.y, RACK.x + RACK.gap - this.x);
    return { to, off: angleTo(Math.atan2(this.vy, this.vx), to) };
  }

  private letGo() {
    const F = FLING, { to, off } = this.aim, speed = lerp(F.weak, F.strong, this.wind);
    const way = Math.abs(off) < F.help ? to + off * F.miss : to + off;
    this.vx = Math.cos(way) * speed;
    this.vy = Math.sin(way) * speed;
    this.heading = way;
    this.free = F.free;
    this.cheer = this.wind > 0.95 ? "Super fling!" : "Wheee!";
    this.happen("fling", this.x, this.y, 0.4 + 0.6 * this.wind);
    this.done.add("fling");
    this.flight = { banked: false, paddled: false };
    this.wind = -1;
  }

  private happen(what: Happening["what"], x: number, y: number, hard = 1, z?: number) { this.happened.push({ what, x, y, hard, z }); }

  step(dt: number) {
    this.happened = [];
    this.cheer = "";
    // In small steps, so a slow screen plays the same game as a fast one
    for (let left = clamp(dt, 0, 0.1); left > 1e-6; left -= 1 / 120) this.move(Math.min(left, 1 / 120));
  }

  private move(dt: number) {
    this.t += dt;
    this.squeak = Math.max(0, this.squeak - 2.5 * dt);
    this.bump = Math.max(0, this.bump - 3 * dt);
    this.free = Math.max(0, this.free - dt);
    if (this.pressed) this.act();
    this.turnPlugs(dt);
    if (this.trip) this.travel(dt, this.trip); else if (this.gulped >= 0) this.stuck(dt); else this.swim(dt);
    if (this.finale) { this.spinDown(dt, this.finale); return; }
    this.whirlDucklings(dt);
    this.moveLilo(dt);
    this.moveToys(dt);
    this.moveBottles(dt);
  }

  // --- The plugs ---

  private turnPlugs(dt: number) {
    for (const p of this.plugs) {
      if (p.out <= 0 && this.afloat && !this.finale && Math.hypot(this.x - p.x, this.y - p.y) < SWIM.tug) this.tug(p);
      p.level = easeLevel(p.level, p.out > 0 ? 1 : 0, dt, SWIM.ramp);
    }
    const { red, yellow } = this;
    if (red.out > 0) {
      red.out = Math.max(0, red.out - dt);
      const all = this.toys.every((k) => k.state === "inside");
      if (red.out <= 0 || all) {
        red.out = 0;
        if (this.fed > 0) { this.hiccup = FEED.hiccup; this.cheer = all ? "It ate everything!" : "Uh-oh…"; this.happen("hiccup", red.x, red.y); }
        else this.cheer = "Still hungry!";
      }
    }
    if (this.hiccup >= 0) {
      const before = this.hiccup;
      this.hiccup -= dt;
      if (Math.floor(before / 0.55) !== Math.floor(this.hiccup / 0.55)) this.happen("hiccup", red.x, red.y);
      if (this.hiccup < 0) this.burp();
    }
    // (the blue plug waits for the duck to come back)
    if (this.blue.out > 0 && !this.trip) this.blue.out = Math.max(0, this.blue.out - dt);
    if (yellow.out > 0) yellow.out = this.wind >= 0 ? FLING.time : Math.max(0, yellow.out - dt);
  }

  /** The duck is at a plug's buoy: pull it. */
  private tug(p: Plug) {
    if (p.name === "red") {
      // (not while it's settling, hiccupping or still burping)
      if (p.level > 0 || this.hiccup >= 0 || this.burping.length || this.toys.some((k) => k.state === "flying")) return;
      p.out = FEED.time;
      this.fed = 0;
      this.cheer = "Feed the plughole!";
    } else if (p.name === "yellow") {
      if (p.level > 0) return;
      p.out = FLING.time;
      this.cheer = "Round and round!";
    } else if (p.name === "green") {
      if (p.level > 0 || !this.round.ready) return;
      p.out = ROUND.time;
      this.round.begin();
      this.cheer = "Catch the ducklings!";
    } else if (p.name === "blue") {
      if (p.level > 0) return;
      p.out = TRIP.time;
      this.cheer = "Down you go!";
    } else if (this.loose.size === 4) {
      this.pullGiant();
      return;
    } else {
      this.shove(p.x, p.y, 1.4);
      if (this.bump < 0.2) this.cheer = `${4 - this.loose.size} ${this.loose.size === 3 ? "chain" : "chains"} to go!`;
      this.bump = 1;
      return;
    }
    this.squeak = 1;
    this.happen("plug", p.x, p.y);
    if ([this.red, this.yellow, this.green, this.blue].every((o) => o.out > 0)) this.done.add("whirls");
  }

  // --- The finale ---

  private pullGiant() {
    const { giant } = this, out = Math.atan2(this.y - giant.y, this.x - giant.x);
    // Whatever was going on stops, and everything afloat is swept along
    for (const p of this.plugs) p.out = 0;
    giant.out = Infinity;
    this.hiccup = this.since = -1;
    this.burping = [];
    for (const k of this.toys) if (k.state === "flying") { k.state = "afloat"; k.z = 0; } else if (k.state === "swallowed") k.state = "inside";
    this.round.line = [];
    this.round.over = -1;
    this.finale = new PoolFinale(giant.x, giant.y, [...this.toys.filter((k) => k.state === "afloat"), ...this.bottles, ...this.round.list, ...this.buoys, this.lilo], (o) => {
      const inside = { x: o.x, y: o.y, vx: 0, vy: 0 };
      this.keepIn(inside, 0.9, 0);
      o.x = inside.x; o.y = inside.y;
    });
    // The duck is thrown clear of the hole, for a ride round it
    this.jump(12);
    this.vx = 8 * Math.cos(out); this.vy = 8 * Math.sin(out);
    this.heading = out;
    this.squeak = this.bump = 1;
    this.done.add("giant");
    this.cheer = "Everybody down!";
    this.happen("burp", giant.x, giant.y);
  }

  private spinDown(dt: number, finale: PoolFinale) {
    const { giant } = this, before = finale.left, dropped = finale.step(dt, giant.level);
    for (const k of this.round.list) { k.state = "whirling"; k.z = this.waterAt(k.x, k.y); }
    this.lilo.awake = 1;
    if (dropped) this.happen("glug", giant.x, giant.y);
    if (before && !finale.left) this.cheer = "Your turn!";
    if (this.afloat && finale.left) {
      // Round the rim, until everyone else has gone
      const dx = this.x - giant.x, dy = this.y - giant.y, r = Math.hypot(dx, dy) || 0.01;
      if (r < FINALE.rim) { this.x = giant.x + (dx / r) * FINALE.rim; this.y = giant.y + (dy / r) * FINALE.rim; }
    }
  }

  /** The duck has gone down the giant plughole and it's time for the bath. */
  get leaving() { return this.finale !== null && this.gulped >= FINALE.leave; }

  /** Bounce the duck back from something round at (x, y), at `speed` or more. */
  private shove(x: number, y: number, speed: number) {
    const dx = this.x - x || 0.01, dy = this.y - y, r = Math.hypot(dx, dy), nx = dx / r, ny = dy / r, into = Math.max(speed, -(this.vx * nx + this.vy * ny));
    this.x = x + nx * SWIM.tug; this.y = y + ny * SWIM.tug;
    this.vx = nx * into * 0.7; this.vy = ny * into * 0.7;
  }

  private unhook(name: PlugName) {
    if (this.loose.has(name)) return;
    this.loose.add(name);
    this.cheer = "A chain's come off!";
    this.happen("chain", this.giant.x, this.giant.y);
  }

  private burp() {
    const { red } = this;
    this.burping = this.toys.filter((k) => k.state === "inside");
    this.burpIn = 0;
    this.cheer = "BUUURP!";
    this.happen("burp", red.x, red.y, Math.min(1, 0.4 + this.fed / 10));
    this.last.fed = this.fed;
    this.goes.fed++;
    if (this.gulped < 0 && Math.hypot(this.x - red.x, this.y - red.y) < FEED.blast) {
      // Up goes the duck, on top of it all (off the lilo too)
      if (this.trip) this.leave();
      this.done.add("burp");
      this.jump(lerp(9, FEED.up, Math.min(1, this.fed / 8)));
      this.vx = (this.x - red.x) * 0.5; this.vy = (this.y - red.y) * 0.5;
      this.squeak = 1;
    }
    this.hiccup = -1;
    if (this.fed >= FEED.need) this.unhook("red");
  }

  // --- The duck ---

  /** Down the plughole: stuck for a moment, then out it pops. */
  private stuck(dt: number) {
    this.gulped += dt;
    if (this.finale || this.gulped < FEED.stuck) return; // (no way back up the giant one)
    const way = this.random() * 2 * Math.PI;
    this.gulped = -1;
    this.air = false;
    this.jump(13);
    this.vx = 7.5 * Math.cos(way); this.vy = 7.5 * Math.sin(way);
    this.heading = way;
    this.squeak = 1;
    this.cheer = "Pop!";
    this.done.add("pop");
    this.happen("pop", this.by.x, this.by.y);
  }

  private swim(dt: number) {
    const S = SWIM, input = this.input(), wish = Math.atan2(input.y, input.x);
    this.paddling += ((input.hard && this.afloat ? 1 : 0) - this.paddling) * (1 - Math.exp(-6 * dt));
    if (this.air) {
      this.vh -= S.gravity * dt;
      this.h += this.vh * dt;
      if (input.hard) {
        // Steering in the air turns it, or gets it up to paddling speed, but never faster than it was going
        const most = Math.max(S.paddle, this.speed);
        this.vx += input.x * 5 * dt; this.vy += input.y * 5 * dt;
        const k = Math.min(1, most / (this.speed || 1));
        this.vx *= k; this.vy *= k;
        this.heading += clamp(angleTo(wish, this.heading), -3 * dt, 3 * dt);
      }
      if (this.vh < 0 && this.h <= this.waterAt(this.x, this.y)) { this.land(); }
    } else if (!this.ride(dt, input)) this.paddle(dt, input, wish);
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.sides();
    this.follow(input.hard > 0);
    // Sucked down
    const hole = this.afloat && [this.red, this.green, this.blue, this.giant].find((p) => p.level > 0.7 && p.out > 0 && Math.hypot(this.x - p.x, this.y - p.y) < (p === this.giant ? FINALE.hole : FEED.mouth));
    this.stuckFor = hole ? this.stuckFor + dt : 0;
    if (hole && this.stuckFor > 0.15) {
      this.gulped = this.stuckFor = 0;
      this.flight = null;
      this.by = hole;
      this.x = hole.x; this.y = hole.y; this.vx = this.vy = 0;
      this.happen("glug", hole.x, hole.y);
      if (hole === this.blue) { this.trip = { phase: "under", t: 0, at: 0, bounces: 0 }; this.endRound(); this.round.away(); }
    }
  }

  private land() {
    this.happen(this.diving ? "dive" : "splash", this.x, this.y, clamp(-this.vh / 15, 0.2, 1));
    const ring = this.toys.find((k) => k.kind === "ring" && k !== this.left && k.state === "afloat" && Math.hypot(k.x - this.x, k.y - this.y) < GOAL.ring);
    if (ring) { this.worn = ring; this.done.add(this.diving ? "bullseye" : "ring"); }
    if (this.diving) { this.cheer = ring ? "BULLSEYE!" : "SPLOOOSH!"; this.done.add("dive"); }
    this.h = this.vh = 0;
    this.air = this.diving = false;
  }

  /** How a fling is going: it's over once the duck has slowed to paddling speed, or gone down a plughole. */
  private follow(paddling: boolean) {
    if (!this.flight) return;
    this.flight.paddled ||= paddling;
    if (!this.flight.paddled && this.x < GOAL.farEnd) this.done.add("far");
    if (this.wind >= 0 || (!this.air && !this.skimming)) this.flight = null;
  }

  private paddle(dt: number, input: { x: number; y: number; hard: number }, wish: number) {
    const S = SWIM, flow = { x: 0, y: 0 };
    if (this.free <= 0) for (const p of [this.red, this.green, this.blue, this.giant]) { const f = this.suck(p, this.x, this.y); flow.x += f.x; flow.y += f.y; }
    const carried = Math.hypot(flow.x, flow.y);
    if (this.skimming && carried < 0.5) {
      // Skimming along: slowing gently, and steering only bends its way
      const keep = Math.exp(-S.skim * dt), way = Math.atan2(this.vy, this.vx), to = input.hard ? way + clamp(angleTo(wish, way), -S.bend * dt, S.bend * dt) : way, v = this.speed * keep;
      this.vx = Math.cos(to) * v; this.vy = Math.sin(to) * v;
      this.heading += angleTo(to, this.heading) * (1 - Math.exp(-9 * dt));
      return;
    }
    if (input.hard) this.heading += clamp(angleTo(wish, this.heading) * Math.min(1, 14 * dt), -S.turn * dt, S.turn * dt);
    else if (carried > 0.8) this.heading += angleTo(Math.atan2(flow.y, flow.x), this.heading) * (1 - Math.exp(-3 * dt));
    const push = S.paddle * input.hard * Math.max(0, Math.cos(angleTo(wish, this.heading))) * (1 + 0.12 * Math.sin(this.t * 19));
    const ease = 1 - Math.exp(-dt * (carried > 0.5 ? S.grip : input.hard ? S.pickUp : S.glide));
    this.vx += (flow.x + push * Math.cos(this.heading) - this.vx) * ease;
    this.vy += (flow.y + push * Math.sin(this.heading) - this.vy) * ease;
  }

  // --- The ducklings ---

  private whirlDucklings(dt: number) {
    const { green, round } = this, z = this.gulped >= 0 ? -3 : this.air || this.perched ? this.h : this.waterAt(this.x, this.y);
    round.step(dt, green.level, { x: this.x, y: this.y, z, heading: this.heading, canTouch: green.out > 0 && this.gulped < 0 && this.h < 1.5 }, (x, y) => this.waterAt(x, y));
    for (const p of round.popped) this.happen("splash", p.x, p.y, 0.3);
    if (round.joined) {
      this.happen("join", this.x, this.y);
      this.squeak = 1;
      if (round.line.length >= GOAL.line) this.done.add("three");
      this.cheer = round.all ? "All ten ducklings!" : `${round.line.length} in line!`;
    }
    if (green.out <= 0) return;
    green.out = Math.max(0, green.out - dt);
    if (round.all || green.out <= 0) this.endRound();
  }

  private endRound() {
    const { green, round } = this;
    if (round.over >= 0 || round.list.every((k) => k.state === "dozing" || k.state === "home" || k.state === "arriving")) return;
    green.out = 0;
    // (only a whole line counts for the best time)
    if (round.all) { this.last.time = round.took; this.goes.time++; this.done.add("line"); if (round.took <= GOAL.quick) this.done.add("quick"); }
    else this.cheer = `${round.line.length} of 10 in line!`;
    if (round.line.length >= ROUND.need) this.unhook("green");
    round.end();
  }

  // --- Down the blue plughole ---

  /** What Space does on a trip. */
  private choose(trip: Trip) {
    this.squeak = 1;
    if (trip.phase === "pick") this.go(trip, "rumble");
    if (trip.phase !== "there" || this.air) return;
    const place = PLACES[trip.at].name;
    if (place === "lilo") {
      // Off the front of it, faster than it sails
      this.leave();
      this.vx += TRIP.off * Math.cos(this.heading); this.vy += TRIP.off * Math.sin(this.heading);
      this.air = true;
      this.vh = SWIM.hop + 1;
    }
    else if (place === "baby") { this.fly({ x: 25, y: -12, z: 0 }, 3.5); this.go(trip, "back"); }
    else {
      const last = trip.bounces === TRIP.bounces.length - 1;
      this.air = true;
      this.vh = TRIP.bounces[trip.bounces++];
      this.happen("bump", this.x, this.y, 0.1, this.h);
      if (last) {
        this.leave();
        this.vx = -TRIP.dive; this.vy = 0;
        this.heading = Math.PI;
        this.diving = true;
        this.cheer = "Geronimo!";
      } else this.cheer = "Boing!";
    }
  }

  private go(trip: Trip, phase: Trip["phase"]) { trip.phase = phase; trip.t = 0; if (phase === "rumble") this.happen("rumble", PLACES[trip.at].fountain.x, PLACES[trip.at].fountain.y); }

  /** The trip is over: back to swimming. */
  private leave() { this.trip = null; this.blue.out = 0; this.gulped = -1; }

  /** Up in an arc, `over` units higher than the higher end, to come down exactly at `to`. */
  private fly(to: { x: number; y: number; z: number }, over: number) {
    const g = SWIM.gravity, top = Math.max(this.h, to.z) + over, up = Math.sqrt(2 * g * (top - this.h)), time = up / g + Math.sqrt((2 * (top - to.z)) / g);
    this.to = to;
    this.air = true;
    this.vh = up;
    this.vx = (to.x - this.x) / time; this.vy = (to.y - this.y) / time;
    this.heading = Math.atan2(this.vy, this.vx);
  }

  private travel(dt: number, trip: Trip) {
    const T = TRIP, place = PLACES[trip.at];
    trip.t += dt;
    if (trip.phase === "under") { this.gulped += dt; if (trip.t > T.under) this.go(trip, "pick"); return; }
    if (trip.phase === "pick") {
      trip.at = Math.floor(trip.t / T.turn) % PLACES.length;
      if (trip.t >= T.most - dt) { trip.at = PLACES.length - 1; this.go(trip, "rumble"); }
      return;
    }
    if (trip.phase === "rumble") {
      if (trip.t < T.rumble) return;
      this.gulped = -1;
      this.blue.out = 0;
      this.x = place.fountain.x; this.y = place.fountain.y;
      this.h = place.name === "baby" ? place.z : 0;
      this.fly(place.name === "lilo" ? { x: this.lilo.x + TRIP.seat, y: this.lilo.y, z: place.z } : place, T.over);
      this.squeak = 1;
      this.happen("spout", place.fountain.x, place.fountain.y);
      this.go(trip, "fly");
      return;
    }
    const input = this.input(), wish = Math.atan2(input.y, input.x);
    this.paddling += ((input.hard && !this.air ? 1 : 0) - this.paddling) * (1 - Math.exp(-6 * dt));
    if (this.air) {
      this.vh -= SWIM.gravity * dt;
      this.h += this.vh * dt;
      this.x += this.vx * dt; this.y += this.vy * dt;
      const floor = trip.phase === "there" ? place.z : this.to.z;
      if (this.vh > 0 || this.h > floor) return;
      this.h = floor; this.vh = 0; this.air = false;
      this.bump = 0.7;
      if (trip.phase === "back") { this.h = 0; this.happen("splash", this.x, this.y, 0.6); this.leave(); return; }
      if (trip.phase === "fly") this.arrive(trip);
      this.vx = this.vy = 0;
      return;
    }
    if (input.hard) this.heading += clamp(angleTo(wish, this.heading) * Math.min(1, 14 * dt), -SWIM.turn * dt, SWIM.turn * dt);
    if (place.name === "baby") {
      const ease = 1 - Math.exp(-4 * dt), c = place.fountain, far = T.baby - SWIM.size;
      this.vx += (input.x * input.hard * T.dabble - this.vx) * ease; this.vy += (input.y * input.hard * T.dabble - this.vy) * ease;
      this.x += this.vx * dt; this.y += this.vy * dt;
      const r = Math.hypot(this.x - c.x, this.y - c.y);
      if (r > far) { this.x = c.x + ((this.x - c.x) * far) / r; this.y = c.y + ((this.y - c.y) * far) / r; }
    } else if (place.name === "lilo") {
      // Riding the lilo: it goes where it's steered
      const ease = 1 - Math.exp(-1.6 * dt), l = this.lilo;
      l.vx += (input.x * input.hard * T.cruise - l.vx) * ease; l.vy += (input.y * input.hard * T.cruise - l.vy) * ease;
    }
  }

  private arrive(trip: Trip) {
    const place = PLACES[trip.at];
    trip.bounces = 0;
    this.go(trip, "there");
    this.found.add(place.name);
    if (place.name !== "board") this.done.add(place.name);
    this.cheer = place.name === "lilo" ? "QUACK?!" : `${place.label}!`;
    if (place.name === "lilo") this.lilo.awake = 1;
    if (place.name === "board") this.heading = Math.PI;
    this.happen("splash", this.x, this.y, place.name === "baby" ? 0.6 : 0.2, place.name === "lilo" ? undefined : place.z);
    if (this.found.size === PLACES.length) this.unhook("blue");
  }

  /** Keep something round clear of the lilo, which is two circles side by side. Pushed out gently, so that landing on it doesn't fling it across the pool. */
  private clearOfLilo(o: { x: number; y: number; vx: number; vy: number }, size: number, dt: number) {
    const l = this.lilo;
    for (const side of [-TRIP.half, TRIP.half]) {
      const dx = o.x - l.x - side, dy = o.y - l.y, r = Math.hypot(dx, dy) || 0.01, over = TRIP.lilo + size - r;
      if (over <= 0) continue;
      const nx = dx / r, ny = dy / r, out = Math.min(over, 9 * dt), into = (l.vx - o.vx) * nx + (l.vy - o.vy) * ny;
      o.x += nx * out; o.y += ny * out;
      if (into <= 0) continue;
      o.vx += 1.2 * into * nx; o.vy += 1.2 * into * ny;
      l.vx -= 0.1 * into * nx; l.vy -= 0.1 * into * ny;
    }
  }

  private moveLilo(dt: number) {
    const l = this.lilo, home = PLACES[2], { trip } = this, chosen = !!trip && PLACES[trip.at].name === "lilo", riding = chosen && this.perched;
    l.awake = riding ? 1 : Math.max(0, l.awake - dt / 5);
    if (chosen && (trip.phase === "rumble" || trip.phase === "fly")) l.vx = l.vy = 0; // (it waits for the duck to come down on it)
    else if (!riding) {
      // Left alone it drifts back, and she nods off again
      const dx = home.x - TRIP.seat - l.x, dy = home.y - l.y, r = Math.hypot(dx, dy), v = Math.min(1.2, r), ease = 1 - Math.exp(-0.8 * dt);
      l.vx += ((r > 0.1 ? (dx / r) * v : 0) - l.vx) * ease; l.vy += ((r > 0.1 ? (dy / r) * v : 0) - l.vy) * ease;
      if (this.afloat) this.clearOfLilo(this, SWIM.size, dt);
    }
    l.x += l.vx * dt; l.y += l.vy * dt;
    // It slides along the sides and round the buoys; adrift it keeps off the bottles too, but steered at them it bowls them over
    const posts = this.plugs.map((p) => ({ x: p.x, y: p.y, r: p.name === "giant" ? 1.7 : 1 }));
    if (!riding) posts.push({ x: RACK.x + 1.3 * RACK.gap, y: RACK.y, r: 2.6 });
    for (const side of [-TRIP.half, TRIP.half]) {
      const end = { x: l.x + side, y: l.y, vx: l.vx, vy: l.vy };
      for (const p of posts) {
        const dx = end.x - p.x, dy = end.y - p.y, r = Math.hypot(dx, dy) || 0.01, far = p.r + TRIP.lilo;
        // (eased out, as the duck may hop off in the middle of the bottles)
        const out = Math.min(far - r, GOAL.easeOut * dt);
        if (out > 0) { end.x += (dx / r) * out; end.y += (dy / r) * out; }
      }
      this.keepIn(end, TRIP.lilo, 0.6);
      l.x = end.x - side; l.y = end.y; l.vx = end.vx; l.vy = end.vy;
    }
    if (riding) { this.h = home.z + this.waterAt(l.x, l.y); this.x = l.x + TRIP.seat; this.y = l.y; this.vx = l.vx; this.vy = l.vy; }
  }

  /** Round the slingshot's ring, winding up. False when the duck isn't on it. */
  private ride(dt: number, input: { x: number; y: number; hard: number }) {
    const F = FLING, p = this.yellow, dx = this.x - p.x, dy = this.y - p.y, r = Math.hypot(dx, dy);
    if (this.free > 0 || p.out <= 0 || p.level < 0.3 || r > (this.wind >= 0 ? p.reach + 1 : p.reach - 0.8)) { this.wind = -1; return false; }
    const nx = r > 0.01 ? dx / r : 0, ny = r > 0.01 ? dy / r : -1, with_ = input.hard * Math.max(0, -ny * input.x + nx * input.y);
    this.wind = Math.min(1, Math.max(0, this.wind) + (dt / F.wind) * (1 + (F.quicker - 1) * with_));
    const v = p.level * lerp(F.slow, F.fast, this.wind), out = clamp((RING - r) * F.hold, -4, 4), ease = 1 - Math.exp(-6 * dt);
    this.vx += (-ny * v + nx * out - this.vx) * ease;
    this.vy += (nx * v + ny * out - this.vy) * ease;
    this.heading += angleTo(Math.atan2(this.vy, this.vx), this.heading) * (1 - Math.exp(-12 * dt));
    return true;
  }

  /** Keep the duck in the pool, bouncing off its sides and rounded corners. */
  private sides() {
    const n = this.keepIn(this, SWIM.size, SWIM.bounce);
    if (n > 1.5 && this.flight) this.flight.banked = true;
    if (n > 1.5 && this.h < 1) {
      this.bump = Math.max(this.bump, Math.min(1, n / 8));
      this.happen("bump", this.x, this.y, Math.min(1, n / 16));
      if (n > 6) { this.squeak = 1; this.heading = Math.atan2(this.vy, this.vx); }
    }
  }

  /** Keep something round inside the pool. Returns how hard it hit a side (units/s). */
  private keepIn(o: { x: number; y: number; vx: number; vy: number }, r: number, bounce: number) {
    const B = BASIN, qx = Math.abs(o.x) - (B.x - B.corner), qy = Math.abs(o.y) - (B.y - B.corner);
    const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - B.corner + r;
    if (outside <= 0) return 0;
    let nx = qx > 0 ? qx : 0, ny = qy > 0 ? qy : 0;
    if (!nx && !ny) { if (qx > qy) nx = 1; else ny = 1; }
    const l = Math.hypot(nx, ny);
    nx = (nx / l) * Math.sign(o.x || 1); ny = (ny / l) * Math.sign(o.y || 1);
    o.x -= nx * outside; o.y -= ny * outside;
    const into = o.vx * nx + o.vy * ny;
    if (into <= 0) return 0;
    o.vx -= (1 + bounce) * into * nx; o.vy -= (1 + bounce) * into * ny;
    return into;
  }

  // --- The toys ---

  private moveToys(dt: number) {
    const { red, yellow } = this;
    if (this.burping.length && (this.burpIn -= dt) <= 0) {
      this.burpIn = FEED.every;
      const k = this.burping.shift()!, way = this.random() * 2 * Math.PI, far = 5 + 6 * this.random();
      Object.assign(k, { state: "flying", x: red.x, y: red.y, z: 0.2, vx: far * Math.cos(way), vy: far * Math.sin(way), vz: 12 + 6 * this.random() });
    }
    for (const k of this.toys) {
      if (k.state === "inside") continue;
      if (k === this.worn) {
        // Round the duck's middle, until it hops out or goes somewhere else
        if (!this.afloat || this.finale) { this.left = k; this.worn = null; }
        else { Object.assign(k, { x: this.x, y: this.y, vx: this.vx, vy: this.vy }); continue; }
      }
      if (k === this.left && !this.air && Math.hypot(k.x - this.x, k.y - this.y) > k.r + 0.5) this.left = null;
      if (k.state === "swallowed") {
        k.down += dt;
        k.turn += 14 * dt;
        k.x = red.x + (k.x - red.x) * Math.exp(-8 * dt); k.y = red.y + (k.y - red.y) * Math.exp(-8 * dt);
        if (k.down > 0.5) k.state = "inside";
        continue;
      }
      if (k.state === "flying") {
        k.vz -= SWIM.gravity * dt;
        k.z += k.vz * dt;
        k.turn += 6 * dt;
        if (k.z <= 0 && k.vz < 0) { k.z = 0; k.vz = 0; k.state = "afloat"; this.happen("splash", k.x, k.y, 0.35); }
      } else {
        const flow = this.suck(red, k.x, k.y), swirl = Math.hypot(flow.x, flow.y), home = Math.hypot(k.homeX - k.x, k.homeY - k.y);
        // Left alone they wander home, so they never all end up in one corner
        if (swirl < 0.3 && home > 1) { flow.x += (0.35 * (k.homeX - k.x)) / home; flow.y += (0.35 * (k.homeY - k.y)) / home; }
        // The other whirlpools spit them out
        for (const p of [yellow, this.green, this.blue]) {
          const sx = k.x - p.x, sy = k.y - p.y, sr = Math.hypot(sx, sy) || 1;
          if (p.level > 0 && sr < p.reach + 1) { flow.x += (4 * p.level * sx) / sr; flow.y += (4 * p.level * sy) / sr; }
        }
        const ease = 1 - Math.exp(-dt * (swirl > 0.3 ? 9 : 0.65));
        k.vx += (flow.x - k.vx) * ease; k.vy += (flow.y - k.vy) * ease;
        k.turn += (0.08 * Math.sin(k.homeX) + 0.18 * swirl) * dt;
        this.shoveToy(k);
        this.clearOfLilo(k, k.r, dt);
        if (red.out > 0 && red.level > 0.5 && Math.hypot(k.x - red.x, k.y - red.y) < FEED.mouth) this.swallow(k);
      }
      k.x += k.vx * dt; k.y += k.vy * dt;
      this.keepIn(k, k.r, 0.5);
    }
    // Toys jostle each other apart
    for (let i = 0; i < this.toys.length; i++) for (let j = i + 1; j < this.toys.length; j++) {
      const p = this.toys[i], q = this.toys[j];
      if (p.state !== "afloat" || q.state !== "afloat") continue;
      const dx = q.x - p.x, dy = q.y - p.y, r = Math.hypot(dx, dy) || 0.01, over = p.r + q.r - r;
      if (over <= 0) continue;
      const nx = dx / r, ny = dy / r, v = Math.min(0, (q.vx - p.vx) * nx + (q.vy - p.vy) * ny);
      for (const [o, side] of [[p, -1], [q, 1]] as const) { o.x += side * nx * over * 0.5; o.y += side * ny * over * 0.5; o.vx -= side * nx * v * 0.8; o.vy -= side * ny * v * 0.8; }
    }
  }

  private swallow(k: Toy) {
    k.state = "swallowed";
    k.down = 0;
    this.fed++;
    if (this.fed >= GOAL.feed) this.done.add("feed");
    if (this.fed >= GOAL.feast) this.done.add("feast");
    if (this.fed >= GOAL.banquet) this.done.add("banquet");
    this.cheer = this.fed === 1 ? "Glug!" : `Glug! ${this.fed}`;
    this.happen("glug", this.red.x, this.red.y);
  }

  /** The duck pushes a toy along in front of it. */
  private shoveToy(k: Toy) {
    if (this.gulped >= 0 || this.trip || this.h > 0.8 || (k.kind === "ring" && this.air)) return; // (it can drop into a ring)
    const dx = k.x - this.x, dy = k.y - this.y, r = Math.hypot(dx, dy) || 0.01, over = k.r + SWIM.size - r;
    if (over <= 0) return;
    const nx = dx / r, ny = dy / r, into = (this.vx - k.vx) * nx + (this.vy - k.vy) * ny;
    k.x += nx * over; k.y += ny * over;
    if (into <= 0) return;
    k.vx += 1.7 * into * nx; k.vy += 1.7 * into * ny;
    this.vx -= 0.12 * into * nx; this.vy -= 0.12 * into * ny;
    if (into > 5) this.happen("knock", k.x, k.y, Math.min(1, into / 18));
  }

  // --- The bottles ---

  private moveBottles(dt: number) {
    const F = FLING;
    const topple = (b: Bottle, vx: number, vy: number) => {
      if (b.down || Math.hypot(vx, vy) < F.topple) return;
      b.down = true;
      b.way = Math.atan2(vy, vx);
      this.down++;
      if (this.since < 0) this.since = 0;
      this.happen("knock", b.x, b.y, Math.min(1, Math.hypot(vx, vy) / 18));
      if (this.down === this.bottles.length) { this.cheer = "STRIKE!"; this.squeak = 1; this.done.add("strike"); }
    };
    if (this.gulped < 0 && !this.trip && this.h < 1.2) for (const b of this.bottles) {
      const dx = b.x - this.x, dy = b.y - this.y, r = Math.hypot(dx, dy) || 0.01, over = F.bottle + SWIM.size - r;
      if (over <= 0) continue;
      const nx = dx / r, ny = dy / r, into = (this.vx - b.vx) * nx + (this.vy - b.vy) * ny;
      b.x += nx * over; b.y += ny * over;
      if (into <= 0) continue;
      const push = ((1 + F.springy) * into) / (1 + F.weight);
      b.vx += push * nx; b.vy += push * ny;
      this.vx -= F.weight * push * nx; this.vy -= F.weight * push * ny;
      // (paddling into them only nudges them along)
      if (into <= 1.6 * SWIM.paddle) continue;
      if (this.flight?.banked && this.since < 0) this.done.add("bank"); // (the first one hit: not one it comes back to after running through the rest)
      topple(b, b.vx, b.vy);
    }
    // Bowling: the lilo, steered by the duck, sweeps them aside
    if (this.perched && PLACES[this.trip!.at].name === "lilo") for (const b of this.bottles) for (const side of [-TRIP.half, TRIP.half]) {
      const l = this.lilo, dx = b.x - l.x - side, dy = b.y - l.y, r = Math.hypot(dx, dy) || 0.01, over = F.bottle + TRIP.lilo - r;
      if (over <= 0) continue;
      const nx = dx / r, ny = dy / r, into = (l.vx - b.vx) * nx + (l.vy - b.vy) * ny;
      b.x += nx * over; b.y += ny * over;
      if (into <= 0) continue;
      b.vx += 1.5 * into * nx; b.vy += 1.5 * into * ny;
      l.vx -= 0.03 * into * nx; l.vy -= 0.03 * into * ny;
      const before = this.down;
      topple(b, b.vx, b.vy);
      if (this.down > before) this.done.add("bowl");
    }
    for (let i = 0; i < this.bottles.length; i++) for (let j = i + 1; j < this.bottles.length; j++) {
      const p = this.bottles[i], q = this.bottles[j], dx = q.x - p.x, dy = q.y - p.y, r = Math.hypot(dx, dy) || 0.01, over = 2 * F.bottle - r;
      if (over <= 0) continue;
      const nx = dx / r, ny = dy / r, into = (p.vx - q.vx) * nx + (p.vy - q.vy) * ny, fell = p.down || q.down;
      p.x -= nx * over * 0.5; p.y -= ny * over * 0.5; q.x += nx * over * 0.5; q.y += ny * over * 0.5;
      if (into <= 0) continue;
      const push = 0.5 * (1 + F.springy) * into;
      p.vx -= push * nx; p.vy -= push * ny; q.vx += push * nx; q.vy += push * ny;
      if (fell) { topple(p, p.vx, p.vy); topple(q, q.vx, q.vy); }
    }
    for (const b of this.bottles) {
      // Standing ones are tethered to their spot; fallen ones slide away
      if (!b.down) { b.vx += (b.homeX - b.x) * 5 * dt; b.vy += (b.homeY - b.y) * 5 * dt; }
      const keep = Math.exp(-(b.down ? 0.9 : 2.5) * dt);
      b.vx *= keep; b.vy *= keep;
      b.x += b.vx * dt; b.y += b.vy * dt;
      b.tip += ((b.down ? Math.PI / 2 : 0) - b.tip) * (1 - Math.exp(-9 * dt));
      this.keepIn(b, F.bottle, 0.6);
    }
    if (this.since < 0) return;
    this.since += dt;
    if (this.since < F.stand) return;
    // Counted: they all stand up again
    this.last.down = this.down;
    this.goes.down++;
    if (this.down >= F.need) this.unhook("yellow");
    else this.cheer = `${this.down} down!`;
    this.down = 0;
    this.since = -1;
    for (const b of this.bottles) Object.assign(b, { x: b.homeX, y: b.homeY, vx: 0, vy: 0, down: false });
    this.shoveClear();
  }

  /** If the duck is among the bottles as they stand up, it's bounced up and out the nearest way. */
  private shoveClear() {
    const dx = this.x - RACK.x - 1.3 * RACK.gap, dy = this.y - RACK.y || 0.01, r = Math.hypot(dx, dy);
    if (r > 3.4 || this.gulped >= 0 || this.trip) return;
    this.vx = (6 * dx) / r; this.vy = (6 * dy) / r;
    this.jump(9);
  }

  /** Put the duck somewhere, still (for tests). */
  place(x: number, y: number, headingDeg = 0) {
    Object.assign(this, { x, y, h: 0, air: false, trip: null, worn: null, left: null, flight: null, diving: false, vx: 0, vy: 0, vh: 0, free: 0, wind: -1, gulped: -1, heading: THREE.MathUtils.degToRad(headingDeg) });
  }

  /** Have `n` toys down the red plughole already, about to be burped (for tests). */
  stuff(n: number) {
    this.toys.slice(0, n).forEach((k) => { k.state = "inside"; });
    this.fed = n;
    this.red.out = 0;
    this.hiccup = FEED.hiccup;
  }

  /** All four chains off (for tests). */
  unchain() { for (const p of this.plugs.slice(0, 4)) this.loose.add(p.name); }

  state() {
    return {
      x: this.x, y: this.y, h: this.h, air: this.air, vx: this.vx, vy: this.vy, speed: this.speed, heading: THREE.MathUtils.radToDeg(this.heading),
      wind: this.wind, aimOff: this.aim.off, gulped: this.gulped, fed: this.fed, hiccup: this.hiccup, down: this.down, last: { ...this.last }, goes: { ...this.goes },
      red: this.red.out, redLevel: this.red.level, yellow: this.yellow.out, yellowLevel: this.yellow.level,
      green: this.green.out, blue: this.blue.out, line: this.round.line.length, ducklings: this.round.list.map((k) => ({ x: k.x, y: k.y, state: k.state })),
      trip: this.trip && { phase: this.trip.phase, place: PLACES[this.trip.at].name }, found: [...this.found], finale: this.finale && { t: this.finale.t, left: this.finale.left, leaving: this.leaving }, lilo: { x: this.lilo.x, y: this.lilo.y },
      toys: this.toys.map((k) => ({ x: k.x, y: k.y, r: k.r, state: k.state })), worn: !!this.worn, loose: [...this.loose], goalsDone: [...this.done], squeak: this.squeak, t: this.t,
    };
  }
}
export type PoolState = ReturnType<PoolLevel["state"]>;
