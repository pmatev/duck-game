/**
 * Soap foam on the bath water: puffs that drift on a slow swirl, stick to their neighbours so
 * they gather into clumps, merge into bigger puffs, and get shoved softly out of the duck's way
 * (a hard bump breaks a big puff in two). Plain logic in Blender's ground plane, on a fixed
 * timestep, so tests can inspect it; src/foamView.ts draws it in one of several looks.
 *
 * Sizes are in units (1 unit = 10 cm): puffs are 1.5 to 5 cm across-ish, the duck about 14 cm long.
 */
import type { Bounds } from "./sim";

export const FOAM = {
  /** How many puffs the bath starts with, in how many clumps, and their radii (units). */
  count: 84,
  clumps: 7,
  minR: 0.16,
  maxR: 0.5,
  /** Never more puffs than this (splits stop), to keep the cost fixed. */
  maxCount: 120,
  /** The slow swirl the foam drifts on: top speed of the current (units/s) and how fast it changes. */
  drift: 0.16,
  driftChange: 0.12,
  /** Neighbours within this gap (units) pull together; how strongly; how much clumped puffs share velocity. */
  stickRange: 0.35,
  stick: 0.9,
  stickDrag: 2.5,
  /** Overlapping puffs push apart like springs (soft, so foam can squash a little). */
  squash: 14,
  /** Each pair of puffs resting against each other merges at this rate (per second), up to maxR. */
  mergeRate: 0.012,
  /** Puffs at full size slowly break apart on their own (per second), so the foam never all ends up one size. */
  fizzRate: 0.03,
  /** The duck: radius it clears (units), how stiffly it pushes, how much of its speed it passes on. */
  duckR: 0.62,
  duckPush: 40,
  duckCarry: 0.85,
  /** A bump faster than this (units/s) breaks a puff bigger than splitR in two. */
  splitSpeed: 0.9,
  splitR: 0.3,
  /** Water drag on the puffs, and how far they keep from the tub sides. */
  drag: 1.6,
  /** Mixed foam (bubbles > 0): how many of the clusters are loose soap bubbles that pop at a touch,
   * how fast new bubble clusters froth up off the foam (per second), and how long a pop shows. */
  bubbleSize: 0.26,
  bubbleRate: 0.5,
  popLife: 0.45,
  wallPad: 0.12,
  maxSpeed: 3,
};

export interface Puff {
  id: number;
  x: number; y: number;
  vx: number; vy: number;
  /** Radius in units; area is conserved when puffs merge or split. */
  r: number;
  /** Radius to draw: eases towards r, so merges and splits swell and shrink instead of popping. */
  shown: number;
  /** 0..1, how squashed it is from a recent bump; fades out. */
  squish: number;
  /** Seconds until this puff may split again. */
  cooldown: number;
  /** Random 0..1 for per-puff variety in the looks. */
  seed: number;
  /** A cluster of loose soap bubbles rather than foam: pops when the duck touches it. */
  bubbly: boolean;
}

/** A bubble cluster that just popped, for the looks to show a little burst. */
export interface Pop { x: number; y: number; r: number; age: number }

export interface FoamOptions {
  /** Share of the starting clusters that are loose bubbles (0 = all foam, the default). */
  bubbles?: number;
}

export interface FoamState {
  count: number;
  /** Total area of foam (pi r^2 summed): stays the same through merges and splits. */
  area: number;
  /** Groups of puffs touching (within stickRange). */
  clumps: number;
  /** Closest any puff edge comes to the duck's clearance circle (negative = squashed into it). */
  duckGap: number;
  merges: number;
  splits: number;
  /** Bubble clusters popped by the duck so far, and how many are on the water now. */
  popped: number;
  bubbly: number;
  /** Largest puff radius. */
  biggest: number;
  /** Whether every puff is on the water, edges included. */
  inside: boolean;
}

/** Seeded random numbers, so the foam starts and behaves the same every run. */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Foam {
  readonly puffs: Puff[] = [];
  t = 0;
  merges = 0;
  splits = 0;
  popped = 0;
  /** Recent pops, newest last; each lasts FOAM.popLife seconds. */
  readonly pops: Pop[] = [];
  private nextId = 0;
  private readonly rand: () => number;

  /** `avoid` keeps the starting clumps clear of the duck's starting spot. */
  private readonly bubbleTarget: number;

  constructor(readonly bounds: Bounds, seed = 7, avoid?: { x: number; y: number }, count = FOAM.count, readonly options: FoamOptions = {}) {
    this.rand = mulberry32(seed);
    const r = this.rand;
    const b = bounds;
    const pad = 0.8;
    const centres: [number, number][] = [];
    for (let c = 0; c < FOAM.clumps; c++) {
      // Spread the clumps along the tub, away from the duck
      for (let tries = 0; tries < 50; tries++) {
        const x = b.minX + pad + (c + r()) * (b.maxX - b.minX - 2 * pad) / FOAM.clumps;
        const y = b.minY + pad + r() * (b.maxY - b.minY - 2 * pad);
        if (!avoid || Math.hypot(x - avoid.x, y - avoid.y) > FOAM.duckR + 1.4 || tries === 49) { centres.push([x, y]); break; }
      }
    }
    for (let i = 0; i < count; i++) {
      const [cx, cy] = centres[i % centres.length];
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 1.1;
      const rad = FOAM.minR + (FOAM.maxR * 0.7 - FOAM.minR) * r() * r();
      const p = this.add(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, rad, 0, 0);
      // Mixed foam: some clusters in each clump are loose bubbles
      if (options.bubbles && r() < options.bubbles) { p.bubbly = true; p.r = p.shown = FOAM.bubbleSize * (0.7 + 0.6 * r()); }
    }
    this.bubbleTarget = this.puffs.filter((p) => p.bubbly).length;
    for (const p of this.puffs) this.keepInside(p);
  }

  /** A new puff (or cluster of bubbles, in mixed foam) within `spread` of (x, y), swelling up from nothing. */
  spawn(x: number, y: number, spread: number) {
    const r = this.rand, a = r() * Math.PI * 2, d = Math.sqrt(r()) * spread;
    const bubbly = r() < (this.options.bubbles ?? 0);
    const size = bubbly ? FOAM.bubbleSize * (0.7 + 0.6 * r()) : FOAM.minR + (FOAM.maxR * 0.7 - FOAM.minR) * r() * r();
    const p = this.add(x + Math.cos(a) * d, y + Math.sin(a) * d, size, 0, 0);
    p.bubbly = bubbly;
    p.shown = 0.01;
    this.keepInside(p);
  }

  private add(x: number, y: number, r: number, vx: number, vy: number): Puff {
    const p: Puff = { id: this.nextId++, x, y, vx, vy, r, shown: r, squish: 0, cooldown: 0, seed: this.rand(), bubbly: false };
    this.puffs.push(p);
    return p;
  }

  /**
   * Advance by dt seconds. `duck` is where the duck is and how fast it is going (units, units/s);
   * `flowAt` gives the water's movement from big waves (units/s), which carries the foam along too.
   */
  step(dt: number, duck?: { x: number; y: number; vx: number; vy: number }, flowAt?: (x: number, y: number) => { flowX: number; flowY: number }) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05);
    this.t += dt;
    const P = this.puffs;
    const n = P.length;
    const t = this.t;

    // The slow swirl: a smooth current that turns over time
    const k = FOAM.drift, w = FOAM.driftChange;
    for (const p of P) {
      const cx = k * Math.sin(0.33 * p.y + w * t * 1.7 + 1.3) + 0.5 * k * Math.sin(0.21 * p.x - w * t + 4.0);
      const cy = k * 0.7 * Math.cos(0.29 * p.x - w * t * 1.3 + 0.4) + 0.4 * k * Math.cos(0.4 * p.y + w * t);
      // Drag pulls each puff towards the current's speed (so a lone puff just floats along)
      const a = 1 - Math.exp(-FOAM.drag * dt);
      const f = flowAt?.(p.x, p.y);
      p.vx += (cx + (f?.flowX ?? 0) - p.vx) * a;
      p.vy += (cy + (f?.flowY ?? 0) - p.vy) * a;
    }

    // Neighbours: soft springs when overlapping, a gentle pull when close, shared drift when touching
    const range = FOAM.stickRange;
    let mergeA = -1, mergeB = -1;
    for (let i = 0; i < n; i++) {
      const a = P[i];
      for (let j = i + 1; j < n; j++) {
        const b = P[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const touch = a.r + b.r;
        if (Math.abs(dx) > touch + range || Math.abs(dy) > touch + range) continue;
        const d = Math.hypot(dx, dy);
        const gap = d - touch * 0.85; // foam overlaps a little when resting together
        if (gap > range) continue;
        // Exactly on top of each other: part them in a direction of their own
        const nx = d > 1e-6 ? dx / d : Math.cos(a.seed * 6.2832), ny = d > 1e-6 ? dy / d : Math.sin(a.seed * 6.2832);
        const ma = a.r * a.r, mb = b.r * b.r, m = ma + mb;
        let f: number;
        if (gap < 0) f = FOAM.squash * gap; // push apart
        else f = FOAM.stick * Math.sin(Math.PI * gap / range) * 0.5; // pull together, fading at the edge of range
        a.vx += nx * f * dt * (mb / m) * 2; a.vy += ny * f * dt * (mb / m) * 2;
        b.vx -= nx * f * dt * (ma / m) * 2; b.vy -= ny * f * dt * (ma / m) * 2;
        // Touching puffs drift together like one clump
        const s = (1 - Math.exp(-FOAM.stickDrag * dt)) * 0.5;
        const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
        a.vx += rvx * s * (mb / m) * 2; a.vy += rvy * s * (mb / m) * 2;
        b.vx -= rvx * s * (ma / m) * 2; b.vy -= rvy * s * (ma / m) * 2;
        // Resting together: now and then two puffs become one bigger one
        if (mergeA < 0 && gap < 0 && a.bubbly === b.bubbly && Math.hypot(rvx, rvy) < 0.25 && Math.hypot(a.r, b.r) <= FOAM.maxR
          && this.rand() < FOAM.mergeRate * dt) { mergeA = i; mergeB = j; }
      }
    }
    if (mergeA >= 0) this.merge(mergeA, mergeB);

    // The duck: a soft but firm push out of its way, carrying puffs along ahead of it
    let split: Puff | undefined;
    const popping: Puff[] = [];
    if (duck) {
      for (const p of P) {
        const dx = p.x - duck.x, dy = p.y - duck.y;
        if (Math.abs(dx) > FOAM.duckR + p.r || Math.abs(dy) > FOAM.duckR + p.r) continue;
        const clear = FOAM.duckR + p.r * 0.6; // foam squashes against the duck a little
        const d = Math.hypot(dx, dy);
        if (d >= clear) continue;
        if (p.bubbly) { popping.push(p); continue; } // loose bubbles pop at a touch
        const nx = d > 1e-6 ? dx / d : 1, ny = d > 1e-6 ? dy / d : 0;
        const over = clear - d;
        p.vx += nx * FOAM.duckPush * over * dt;
        p.vy += ny * FOAM.duckPush * over * dt;
        // Moving into it: pass on the duck's speed along the push
        const into = duck.vx * nx + duck.vy * ny;
        const own = p.vx * nx + p.vy * ny;
        if (into > own) {
          p.vx += nx * (into - own) * FOAM.duckCarry;
          p.vy += ny * (into - own) * FOAM.duckCarry;
        }
        p.squish = Math.min(1, Math.max(p.squish, over / (p.r + 0.05) + Math.max(0, into) * 0.5));
        if (into > FOAM.splitSpeed && p.r > FOAM.splitR && p.cooldown <= 0 && !split) split = p;
        // Never deeper than the squash allows
        const minD = FOAM.duckR + p.r * 0.2;
        if (d < minD) { p.x = duck.x + nx * minD; p.y = duck.y + ny * minD; }
      }
    }
    for (const p of popping) {
      P.splice(P.indexOf(p), 1);
      this.pops.push({ x: p.x, y: p.y, r: p.shown, age: 0 });
      this.popped++;
    }
    for (const q of this.pops) q.age += dt;
    while (this.pops.length && this.pops[0].age > FOAM.popLife) this.pops.shift();
    if (this.options.bubbles) this.froth(dt, duck);
    if (split && P.length < FOAM.maxCount) this.split(split, -(split.y - duck!.y), split.x - duck!.x, 0.6);
    // Fizz: now and then a full-size puff breaks in two by itself
    for (const p of P) {
      if (P.length >= FOAM.maxCount) break;
      if (!p.bubbly && p.r > FOAM.maxR * 0.9 && p.cooldown <= 0 && this.rand() < FOAM.fizzRate * dt) {
        const a = this.rand() * Math.PI * 2;
        this.split(p, Math.cos(a), Math.sin(a), 0.15);
        break;
      }
    }

    const vmax = FOAM.maxSpeed;
    for (const p of P) {
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > vmax) { p.vx *= vmax / sp; p.vy *= vmax / sp; }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      this.keepInside(p);
      if (duck) this.squeezePast(p, duck);
      p.shown += (p.r - p.shown) * (1 - Math.exp(-6 * dt));
      p.squish = Math.max(0, p.squish - dt * 2.2);
      p.cooldown = Math.max(0, p.cooldown - dt);
    }
  }

  /**
   * Mixed foam: popped bubbles slowly come back, frothing up beside a foam puff that is well away
   * from the duck, so the bath never runs out of bubbles to pop.
   */
  private froth(dt: number, duck?: { x: number; y: number }) {
    const P = this.puffs;
    if (P.length >= FOAM.maxCount) return;
    const bubbly = P.reduce((n, p) => n + (p.bubbly ? 1 : 0), 0);
    if (bubbly >= this.bubbleTarget || this.rand() >= FOAM.bubbleRate * dt) return;
    const foam = P.filter((p) => !p.bubbly && (!duck || Math.hypot(p.x - duck.x, p.y - duck.y) > FOAM.duckR + 1.2));
    if (!foam.length) return;
    const host = foam[Math.floor(this.rand() * foam.length)];
    const a = this.rand() * Math.PI * 2, r = FOAM.bubbleSize * (0.7 + 0.6 * this.rand());
    const p = this.add(host.x + Math.cos(a) * (host.r + r) * 0.8, host.y + Math.sin(a) * (host.r + r) * 0.8, r, host.vx, host.vy);
    p.bubbly = true;
    p.shown = 0.01; // swells up from nothing
    this.keepInside(p);
  }

  /** Two puffs become one, keeping their area, at their area-weighted middle. */
  private merge(i: number, j: number) {
    const a = this.puffs[i], b = this.puffs[j];
    const ma = a.r * a.r, mb = b.r * b.r, m = ma + mb;
    const big = ma >= mb ? a : b, small = big === a ? b : a;
    big.x = (a.x * ma + b.x * mb) / m; big.y = (a.y * ma + b.y * mb) / m;
    big.vx = (a.vx * ma + b.vx * mb) / m; big.vy = (a.vy * ma + b.vy * mb) / m;
    big.r = Math.sqrt(m);
    big.shown = Math.max(big.shown, small.shown); // swells from the bigger one's size
    this.puffs.splice(this.puffs.indexOf(small), 1);
    this.merges++;
  }

  /** Break a puff into two halves (same total area), flung apart along (sx, sy) at `kick` units/s. */
  private split(p: Puff, sx: number, sy: number, kick: number) {
    const r = p.r / Math.SQRT2;
    const l = Math.hypot(sx, sy);
    if (l > 1e-6) { sx /= l; sy /= l; } else { sx = Math.cos(p.seed * 6.2832); sy = Math.sin(p.seed * 6.2832); }
    p.r = r; p.shown = r * 1.2; p.cooldown = 1.2; p.squish = 1;
    const q = this.add(p.x - sx * r * 0.6, p.y - sy * r * 0.6, r, p.vx - sx * kick, p.vy - sy * kick);
    q.shown = r * 1.2; q.cooldown = 1.2; q.squish = 1;
    p.x += sx * r * 0.6; p.y += sy * r * 0.6;
    p.vx += sx * kick; p.vy += sy * kick;
    this.keepInside(q);
    this.splits++;
  }

  /**
   * A puff pinned between the duck and a side can't be pushed back into the side, so it squeezes
   * out along the side instead of letting the duck run through it.
   */
  private squeezePast(p: Puff, duck: { x: number; y: number }) {
    const minD = FOAM.duckR + p.r * 0.2;
    const dx = p.x - duck.x, dy = p.y - duck.y;
    if (dx * dx + dy * dy >= minD * minD - 1e-9) return;
    const b = this.bounds, pad = FOAM.wallPad + p.r * 0.7;
    const atX = p.x <= b.minX + pad + 1e-9 || p.x >= b.maxX - pad - 1e-9;
    const atY = p.y <= b.minY + pad + 1e-9 || p.y >= b.maxY - pad - 1e-9;
    const side = (v: number, seed: number) => (Math.abs(v) > 1e-6 ? Math.sign(v) : seed < 0.5 ? -1 : 1);
    // Slide along the side it is pinned against (pinned in a corner: try both ways out)
    const tryY = () => { p.y = duck.y + side(dy, p.seed) * Math.sqrt(Math.max(0, minD * minD - dx * dx)) + side(dy, p.seed) * 1e-6; };
    const tryX = () => { p.x = duck.x + side(dx, p.seed) * Math.sqrt(Math.max(0, minD * minD - dy * dy)) + side(dx, p.seed) * 1e-6; };
    if (atX) tryY(); else if (atY) tryX(); else return;
    this.keepInside(p);
    if (Math.hypot(p.x - duck.x, p.y - duck.y) < minD - 1e-6 && atX && atY) { tryX(); this.keepInside(p); }
  }

  /** Soft bounce off the tub sides. */
  private keepInside(p: Puff) {
    const b = this.bounds;
    const pad = FOAM.wallPad + p.r * 0.7;
    if (p.x < b.minX + pad) { p.x = b.minX + pad; p.vx = Math.abs(p.vx) * 0.3; }
    if (p.x > b.maxX - pad) { p.x = b.maxX - pad; p.vx = -Math.abs(p.vx) * 0.3; }
    if (p.y < b.minY + pad) { p.y = b.minY + pad; p.vy = Math.abs(p.vy) * 0.3; }
    if (p.y > b.maxY - pad) { p.y = b.maxY - pad; p.vy = -Math.abs(p.vy) * 0.3; }
  }

  /** Groups of puffs that touch, counted with a union-find. */
  clumpCount(): number {
    const P = this.puffs, n = P.length;
    const parent = P.map((_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = P[i], b = P[j];
      if (Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.85 + FOAM.stickRange) parent[find(i)] = find(j);
    }
    return P.filter((_, i) => find(i) === i).length;
  }

  state(duck?: { x: number; y: number }): FoamState {
    const b = this.bounds;
    let area = 0, gap = Infinity, biggest = 0, inside = true;
    for (const p of this.puffs) {
      area += Math.PI * p.r * p.r;
      biggest = Math.max(biggest, p.r);
      if (duck) gap = Math.min(gap, Math.hypot(p.x - duck.x, p.y - duck.y) - FOAM.duckR - p.r);
      const e = p.r * 0.7; // its edge, not just its middle
      if (!(p.x - e >= b.minX && p.x + e <= b.maxX && p.y - e >= b.minY && p.y + e <= b.maxY)) inside = false;
    }
    return { count: this.puffs.length, area, clumps: this.clumpCount(), duckGap: gap, merges: this.merges, splits: this.splits, popped: this.popped, bubbly: this.puffs.filter((p) => p.bubbly).length, biggest, inside };
  }
}
