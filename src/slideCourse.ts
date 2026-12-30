/**
 * The water slide's course (?level=slide): where the flume runs, its loops, jumps and tunnel, and everything lying
 * along it. The rules for riding it are in src/slide.ts.
 *
 * The slide is laid like toy track, piece after piece: each piece has a length, how far it turns and the pitch it ends
 * at, and eases in and out of its bend. Plain code (no drawing). Positions are Blender axes (z up), in units of 10 cm.
 */
import * as THREE from "three";

export type Kind = "flume" | "tunnel" | "gap" | "pool";
/** The slide's stretches, each its own colour. */
export type Stretch = "drop" | "bends" | "hill" | "loop" | "jump" | "tunnel" | "alley" | "twins" | "plunge";

export interface Piece {
  long: number;
  /** Degrees it turns (+ = left) and the pitch it ends at (degrees, + = climbing; a loop ends at 360 more). */
  turn?: number;
  pitch?: number;
  /** How far it slides over to the right as it goes (units): so a loop's way out clears its way in. */
  side?: number;
  kind?: Kind;
  /** Starts a new stretch; and a name to place things by. */
  stretch?: Stretch;
  name?: string;
  /** What's shouted once the duck is past it, and the goal that does. */
  cheer?: string;
  goal?: string;
}

/** What lays things along a slide: spots by piece name, and lists to add to. */
export type Layer = ReturnType<typeof layer>;
/** A whole slide: its pieces, top to bottom, and what lies along it. src/slideMaker.ts makes new ones. */
export interface Plan {
  pieces: readonly Piece[];
  things(l: Layer): void;
  /** The middle of the park round it (worked out from where it runs if it's left out). */
  mid?: { x: number; y: number };
}

export const loop = (name: string, side: number, long = 66): Piece => ({ long, pitch: 360, side, name, cheer: "Loop the loop!", goal: "loop" });

/** The first slide, top to bottom. */
const PIECES: Piece[] = [
  { long: 16, pitch: -3, stretch: "drop", name: "start" },
  { long: 22, pitch: -48 },
  { long: 34, pitch: -48, name: "drop" },
  { long: 30, pitch: -4 },
  { long: 48, turn: 110, pitch: -9, stretch: "bends", name: "bend1" },
  { long: 60, turn: -150, pitch: -9, name: "bend2" },
  { long: 48, turn: 100, pitch: -10, name: "bend3" },
  { long: 24, pitch: 16, stretch: "hill", name: "hill" },
  { long: 30, pitch: -24, name: "crest" },
  { long: 26, pitch: 0 },
  { long: 14, stretch: "loop", name: "runIn" },
  loop("loop", 7),
  { long: 16, pitch: -6 },
  { long: 44, turn: 80, pitch: -12, name: "bend4" },
  { long: 18, pitch: 22, stretch: "jump", name: "ramp1" },
  { long: 32, pitch: -30, kind: "gap", name: "jump1" },
  { long: 26, pitch: -6, name: "land1" },
  { long: 170, turn: 560, pitch: -11, kind: "tunnel", stretch: "tunnel", name: "tunnel" },
  { long: 20, pitch: -4, stretch: "alley" },
  { long: 60, pitch: -10, name: "alley" },
  { long: 56, turn: -120, pitch: -8, name: "bend5" },
  { long: 14, pitch: 0, stretch: "twins", name: "runIn2" },
  { ...loop("twin1", 7, 60), cheer: undefined, goal: undefined },
  { long: 12, pitch: 0 },
  { ...loop("twin2", 7, 60), cheer: "Double loop!", goal: "twin2" },
  { long: 34, turn: -50, pitch: -10, name: "bend6" },
  { long: 20, pitch: 30, stretch: "jump", name: "ramp2" },
  { long: 56, pitch: -40, kind: "gap", name: "jump2" },
  { long: 26, pitch: -8, name: "land2" },
  { long: 56, turn: 130, pitch: -8, stretch: "plunge", name: "bend7" },
  { long: 22, pitch: -50 },
  { long: 22, pitch: -50, name: "plunge" },
  { long: 34, pitch: 18, name: "ramp3" },
  { long: 50, pitch: -34, kind: "gap", name: "jump3" },
];
/** The slide everyone rides first. */
export const FIRST: Plan = { pieces: PIECES, things: (l) => firstThings(l), mid: { x: 125, y: 100 } };
/** The paddling pool at the bottom: its water's height, how long and wide it is, and how far in the slide's flight ends. */
export const POOL = { z: 3, long: 150, half: 24, in: 16 };

export const FLUME = {
  /** The flume's inside radius, and how much it opens out where a jump lands. */
  radius: 2.6, flare: 0.9, flareLong: 9,
  /** Depth of the water along the bottom. */
  depth: 0.35,
  /** How far up the sides reach (degrees from the bottom). */
  sides: 88,
  /** Leans into its bends: radians per (radian per unit) of turn, at most. */
  bank: 11, bankMax: 0.55,
};
/** The distance between samples. */
const STEP = 0.25;
const { clamp, degToRad, lerp } = THREE.MathUtils;

/** The slide at one spot: its middle line, the way it runs, its up and right, and how it curves (1/units, towards the inside of the curve). */
export interface Frame { pos: THREE.Vector3; along: THREE.Vector3; up: THREE.Vector3; right: THREE.Vector3; curve: THREE.Vector3; radius: number }
/** Something lying on the slide: how far along, radians round from the bottom (+ = right), and how high off the water. */
export interface Spot { s: number; a: number; h: number }

/** How a piece eases into and out of its bend: the share of the bend done `u` of the way along. */
function eased(u: number) {
  const e = 0.25, k = u > 0.5 ? 1 - u : u, x = Math.min(1, k / e);
  const part = (k <= e ? e * (x ** 3 - x ** 4 / 2) : e / 2 + k - e) / (1 - e);
  return u > 0.5 ? 1 - part : part;
}

export class SlideCourse {
  private readonly frames: Frame[] = [];
  /** Where each named piece starts and ends, the stretches, and the kinds of slide. */
  readonly at: Record<string, { from: number; to: number }> = {};
  readonly stretches: { name: Stretch; from: number; to: number }[] = [];
  readonly kinds: { kind: Kind; from: number; to: number }[] = [];
  /** Where the pool starts (the end of the slide), and its far side. */
  readonly length: number;
  readonly end: number;
  /** Where something is shouted or a goal is done, on passing the end of a piece. */
  readonly marks: { s: number; cheer?: string; goal?: string }[] = [];
  /** The middle of the park, on the ground. */
  readonly mid: { x: number; y: number };

  constructor(readonly plan: Plan = FIRST) {
    const p = new THREE.Vector3(), way = (h: number, k: number) => new THREE.Vector3(Math.cos(k) * Math.cos(h), Math.cos(k) * Math.sin(h), Math.sin(k));
    const tilt: { up: THREE.Vector3; roll: number }[] = [];
    let heading = 0, pitch = 0, s = 0;
    const put = (h: number, k: number, roll: number) => {
      this.frames.push({ pos: p.clone(), along: way(h, k), up: new THREE.Vector3(), right: new THREE.Vector3(), curve: new THREE.Vector3(), radius: FLUME.radius });
      tilt.push({ up: new THREE.Vector3(-Math.sin(k) * Math.cos(h), -Math.sin(k) * Math.sin(h), Math.cos(k)), roll });
    };
    put(0, 0, 0);
    const run = (from: number, to: number, kind: Kind) => {
      const last = this.kinds[this.kinds.length - 1];
      if (last?.kind === kind) last.to = to; else this.kinds.push({ kind, from, to });
    };
    for (const piece of plan.pieces) {
      const n = Math.round(piece.long / STEP), turn = degToRad(piece.turn ?? 0), to = piece.pitch === undefined ? pitch : degToRad(piece.pitch);
      const over = new THREE.Vector3(Math.sin(heading), -Math.cos(heading), 0).multiplyScalar(piece.side ?? 0);
      for (let i = 1; i <= n; i++) {
        const u = eased((i - 0.5) / n), h = heading + turn * u, k = lerp(pitch, to, u), rate = (turn * (eased(i / n) - eased((i - 1) / n))) / STEP;
        p.addScaledVector(way(h, k), STEP).addScaledVector(over, eased(i / n) - eased((i - 1) / n));
        put(heading + turn * eased(i / n), lerp(pitch, to, eased(i / n)), clamp(-rate * FLUME.bank, -FLUME.bankMax, FLUME.bankMax));
      }
      const from = s;
      s += n * STEP;
      heading += turn;
      pitch = to > Math.PI ? to - 2 * Math.PI : to;
      if (piece.name) this.at[piece.name] = { from, to: s };
      if (piece.cheer || piece.goal) this.marks.push({ s, cheer: piece.cheer, goal: piece.goal });
      if (piece.stretch) this.stretches.push({ name: piece.stretch, from, to: s }); else this.stretches[this.stretches.length - 1].to = s;
      run(from, s, piece.kind ?? "flume");
    }
    this.length = s;
    // Straight on across the pool
    const flat = way(heading, 0);
    for (let i = 1; i <= (POOL.long - POOL.in) / STEP; i++) { p.addScaledVector(flat, STEP); put(heading, 0, 0); s += STEP; }
    this.end = s;
    run(this.length, this.end, "pool");
    // The whole slide stands so that it ends at the pool's water
    const drop = POOL.z + FLUME.radius - FLUME.depth - p.z, fs = this.frames, last = Math.round(this.length / STEP);
    for (const f of fs) f.pos.z += drop;
    const middle = (axis: "x" | "y") => { let low = Infinity, high = -Infinity; for (const f of fs) { low = Math.min(low, f.pos[axis]); high = Math.max(high, f.pos[axis]); } return (low + high) / 2; };
    this.mid = plan.mid ?? { x: middle("x"), y: middle("y") };
    fs.forEach((f, i) => {
      if (i > 0 && i < last) f.along.copy(fs[i + 1].pos).sub(fs[i - 1].pos).normalize();
      const { up, roll } = tilt[i];
      f.right.crossVectors(f.along, up).normalize();
      f.up.crossVectors(f.right, f.along);
      const r = f.right.clone();
      f.right.multiplyScalar(Math.cos(roll)).addScaledVector(f.up, -Math.sin(roll));
      f.up.multiplyScalar(Math.cos(roll)).addScaledVector(r, Math.sin(roll));
    });
    for (let i = 2; i < last - 2; i++) fs[i].curve.copy(fs[i + 2].along).sub(fs[i - 2].along).divideScalar(4 * STEP);
    for (const k of this.kinds) if (k.kind === "gap") for (let d = 0; d < FLUME.flareLong; d += STEP) {
      const f = fs[Math.round((k.to + d) / STEP)];
      if (k.to < this.length) f.radius += FLUME.flare * (1 - d / FLUME.flareLong) ** 2;
    }
  }

  /** The slide `s` units along (straight on from either end). */
  frame(s: number, out: Frame = blank()): Frame {
    const last = this.frames.length - 1, x = clamp(s / STEP, 0, last), i = Math.min(last - 1, Math.floor(x)), k = x - i, a = this.frames[i], b = this.frames[i + 1];
    out.pos.lerpVectors(a.pos, b.pos, k);
    out.along.lerpVectors(a.along, b.along, k).normalize();
    out.up.lerpVectors(a.up, b.up, k).normalize();
    out.right.lerpVectors(a.right, b.right, k).normalize();
    out.curve.lerpVectors(a.curve, b.curve, k);
    out.radius = lerp(a.radius, b.radius, k);
    out.pos.addScaledVector(out.along, s - x * STEP);
    return out;
  }

  kindAt(s: number): Kind { return (this.kinds.find((k) => s < k.to) ?? this.kinds[this.kinds.length - 1]).kind; }

  /** Across and up from the slide's middle line for a spot: round the flume's wall, or flat across the pool. */
  across(spot: Spot, radius: number = FLUME.radius) {
    const r = radius - FLUME.depth;
    if (spot.s >= this.length) return { x: spot.a * r, y: spot.h - r };
    return { x: Math.sin(spot.a) * (r - spot.h), y: -Math.cos(spot.a) * (r - spot.h) };
  }

  /** A spot on the slide in the world. */
  place(spot: Spot, out = new THREE.Vector3()) {
    const f = this.frame(spot.s, scratch), q = this.across(spot, f.radius);
    return out.copy(f.pos).addScaledVector(f.right, q.x).addScaledVector(f.up, q.y);
  }
}
const blank = (): Frame => ({ pos: new THREE.Vector3(), along: new THREE.Vector3(), up: new THREE.Vector3(), right: new THREE.Vector3(), curve: new THREE.Vector3(), radius: 0 });
const scratch = blank();

/** `part`: put before every piece's name, for a slide made of parts. */
export function layer(c: SlideCourse, part = "", things = { bubbles: [] as Spot[], rings: [] as Spot[], whooshes: [] as Spot[], noodles: [] as Spot[], balls: [] as Spot[] }) {
  const at = (name: string, u: number) => lerp(c.at[part + name].from, c.at[part + name].to, u);
  /** A line of bubbles between two spots, `bow` higher in the middle. */
  const line = (from: number, to: number, count: number, a0: number, a1 = a0, h = 0.35, bow = 0) => {
    for (let i = 0; i < count; i++) { const u = count > 1 ? i / (count - 1) : 0; things.bubbles.push({ s: lerp(from, to, u), a: lerp(a0, a1, u), h: h + bow * 4 * u * (1 - u) }); }
  };
  return { ...things, at, line, part: (name: string) => layer(c, name, things) };
}

/** Everything to pop, fly through, ride over and hop over. */
export function slideThings(c: SlideCourse) {
  const l = layer(c);
  c.plan.things(l);
  return { bubbles: l.bubbles, rings: l.rings, whooshes: l.whooshes, noodles: l.noodles, balls: l.balls };
}

/** What lies along the first slide. */
function firstThings({ at, line, rings, whooshes, noodles, balls }: Layer) {
  // The first drop: straight down the middle, faster and faster
  line(at("start", 0.75), at("drop", 0.2), 6, 0);
  whooshes.push({ s: at("drop", 0.4), a: 0, h: 0 });
  // The bends: up one wall and over to the other
  line(at("bend1", 0.25), at("bend1", 0.75), 8, 0.7);
  whooshes.push({ s: at("bend1", 0.9), a: 0.6, h: 0 });
  line(at("bend2", 0.2), at("bend2", 0.5), 6, -0.8);
  rings.push({ s: at("bend2", 0.65), a: 0.85, h: 0.6 });
  line(at("bend3", 0.2), at("bend3", 0.8), 8, 0.8, -0.3);
  // Over the hill: a hop at the top floats a long way
  noodles.push({ s: at("hill", 0.5), a: 0, h: 0 });
  line(at("crest", 0.1), at("crest", 0.6), 6, 0, 0, 0.6, 1.3);
  rings.push({ s: at("crest", 0.35), a: 0, h: 1.7 });
  // The loop
  whooshes.push({ s: at("runIn", 0.6), a: 0, h: 0 });
  line(at("loop", 0.15), at("loop", 0.85), 12, 0);
  line(at("bend4", 0.2), at("bend4", 0.7), 7, 0.75, 0.2);
  // The first jump
  whooshes.push({ s: at("ramp1", 0.3), a: 0, h: 0 });
  rings.push({ s: at("jump1", 0.5), a: 0, h: 0.2 });
  line(at("land1", 0.3), at("land1", 0.9), 5, 0);
  // Round and round the tunnel, from wall to wall
  for (let i = 0; i < 5; i++) line(at("tunnel", 0.06 + 0.18 * i), at("tunnel", 0.17 + 0.18 * i), 6, i % 2 ? -0.35 : 0.95);
  for (const u of [0.38, 0.74]) whooshes.push({ s: at("tunnel", u), a: 0.55, h: 0 });
  // The alley: beach balls to knock flying, and foam noodles to hop
  for (let i = 0; i < 7; i++) balls.push({ s: at("alley", 0.04 + 0.13 * i), a: [0, -0.5, 0.5, 0, 0.6, -0.6, 0][i], h: 0.45 });
  noodles.push({ s: at("alley", 0.5), a: 0, h: 0 }, { s: at("bend5", 0.12), a: 0, h: 0 });
  line(at("bend5", 0.3), at("bend5", 0.75), 8, -0.8);
  // Two loops, one after the other
  whooshes.push({ s: at("runIn2", 0.6), a: 0, h: 0 });
  line(at("twin1", 0.15), at("twin1", 0.85), 10, 0.5, -0.5);
  line(at("twin2", 0.15), at("twin2", 0.85), 10, -0.5, 0.5);
  // The big jump over the trees: a ring to each side
  whooshes.push({ s: at("ramp2", 0.3), a: 0, h: 0 });
  rings.push({ s: at("jump2", 0.3), a: -0.7, h: 0.2 }, { s: at("jump2", 0.72), a: 0.7, h: 0.2 });
  line(at("land2", 0.3), at("land2", 0.9), 5, 0);
  noodles.push({ s: at("bend7", 0.12), a: 0, h: 0 });
  line(at("bend7", 0.25), at("bend7", 0.8), 8, 0.8);
  // The plunge, and off the end into the pool
  whooshes.push({ s: at("plunge", 0.3), a: 0, h: 0 }, { s: at("ramp3", 0.7), a: 0, h: 0 });
  line(at("plunge", 0.5), at("ramp3", 0.5), 7, 0);
  rings.push({ s: at("jump3", 0.5), a: 0, h: 0.2 });
}
