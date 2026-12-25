/**
 * Big waves: the coarse water the gameplay runs on. A duck paddling flat out heaps a bow wave at its
 * beak; when it stops (or hits a side) that moving water carries on as a swell, bouncing off the sides
 * and fading over a few crossings. The duck rises, tilts and drifts with it.
 *
 * The fine ripples and foam in water.ts are for looks (they live on the GPU and are off in most play
 * tests). This layer is plain code on a fixed 60 Hz step, so it behaves the same in every run and unit
 * tests can check it. It is a linear shallow-water model on a staggered grid: heights at cell centres,
 * flow across cell faces, and no flow through the tub sides, so waves reflect.
 *
 * Positions are Blender xy, heights and speeds in units (1 unit = 10 cm).
 */
import type { Bounds } from "./sim";

export const WAVES = {
  /** Grid cell size (units): 2 cm. */
  cell: 0.2,
  /** How fast a swell travels (units/s): half as fast again as the duck paddles (2). */
  speed: 3,
  /**
   * How deep the water behaves (units). With the speed this sets how hard a swell pushes floating
   * things: flow ≈ speed × height / depth, so a 0.4 crest drifts the duck at about 0.5 units/s.
   */
  depth: 2.4,
  /** Seconds for a swell to fade to about a third: it rolls the length of the tub and back first. */
  fade: 10,
  /** Fixed steps per second, whatever the screen's frame rate. */
  stepsPerSecond: 60,
  maxStepsPerFrame: 4,
  /**
   * A released bow wave: crest height (units) from a full run-up, its length along the crest and its
   * thickness (units), how far ahead of the duck it starts, and how long (s) it takes to surge up.
   */
  launchHeight: 0.9,
  launchWidth: 2.5,
  launchThickness: 0.6,
  launchAhead: 1.0,
  launchRise: 0.25,
};

/** What the water is doing at one spot. */
export interface WaveSample {
  /** Height above the resting surface (units). */
  height: number;
  /** Rise per unit along x and y (positive = uphill that way). */
  slopeX: number;
  slopeY: number;
  /** Flow (units/s). */
  flowX: number;
  flowY: number;
}

export const CALM: Readonly<WaveSample> = { height: 0, slopeX: 0, slopeY: 0, flowX: 0, flowY: 0 };

export class Waves {
  readonly nx: number;
  readonly ny: number;
  readonly dx: number;
  readonly dy: number;
  /** Heights at cell centres, row by row (y), nx per row. */
  readonly h: Float32Array;
  /** Flow along x on the faces between cells: (nx + 1) per row. The two end faces stay 0 (the sides). */
  private readonly u: Float32Array;
  /** Flow along y: nx per row, ny + 1 rows. */
  private readonly v: Float32Array;
  private time = 0;
  /** Released bow waves still surging up, a little each step. */
  private launches: { x: number; y: number; heading: number; height: number; left: number }[] = [];
  /** Counts finished steps, so the renderer knows when to re-upload. */
  version = 0;

  /** `cell`: the grid's cell size (units); bigger is cheaper, for big stretches of water. */
  constructor(readonly bounds: Bounds, cell = WAVES.cell) {
    const w = bounds.maxX - bounds.minX, d = bounds.maxY - bounds.minY;
    this.nx = Math.max(2, Math.round(w / cell));
    this.ny = Math.max(2, Math.round(d / cell));
    this.dx = w / this.nx;
    this.dy = d / this.ny;
    this.h = new Float32Array(this.nx * this.ny);
    this.u = new Float32Array((this.nx + 1) * this.ny);
    this.v = new Float32Array(this.nx * (this.ny + 1));
  }

  /** Advance by `dt` seconds of game time, in fixed steps. */
  update(dt: number) {
    if (!(dt > 0)) return;
    // Count steps from the clock, with a little slack so float rounding never drops one
    const before = Math.floor(this.time * WAVES.stepsPerSecond + 1e-6);
    this.time += dt;
    const steps = Math.min(WAVES.maxStepsPerFrame, Math.floor(this.time * WAVES.stepsPerSecond + 1e-6) - before);
    for (let i = 0; i < steps; i++) this.step(1 / WAVES.stepsPerSecond);
  }

  /** One step: the flow is pushed downhill, then the heights follow the flow in and out of each cell. */
  step(dt: number) {
    const { nx, ny, dx, dy, h, u, v } = this;
    for (const l of this.launches) {
      const part = Math.min(dt, l.left);
      this.crest(l.x, l.y, l.heading, (l.height * part) / WAVES.launchRise);
      l.left -= part;
    }
    this.launches = this.launches.filter((l) => l.left > 1e-9);
    const g = (WAVES.speed * WAVES.speed) / WAVES.depth;
    const keep = Math.exp((-2 * dt) / WAVES.fade); // damping the flow halves the rate the height fades at
    for (let j = 0; j < ny; j++) {
      const row = j * (nx + 1);
      for (let i = 1; i < nx; i++) u[row + i] = (u[row + i] - (g * dt * (h[j * nx + i] - h[j * nx + i - 1])) / dx) * keep;
    }
    for (let j = 1; j < ny; j++) {
      for (let i = 0; i < nx; i++) v[j * nx + i] = (v[j * nx + i] - (g * dt * (h[j * nx + i] - h[(j - 1) * nx + i])) / dy) * keep;
    }
    const H = WAVES.depth;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const div = (u[j * (nx + 1) + i + 1] - u[j * (nx + 1) + i]) / dx + (v[(j + 1) * nx + i] - v[j * nx + i]) / dy;
        h[j * nx + i] -= H * dt * div;
      }
    }
    this.version++;
  }

  /**
   * Raise a hump of water centred on (x, y), `height` units tall, stretched `along` units one way and
   * `across` the other (`angle` = direction of `along`, radians), with shallow troughs either side
   * holding the same water, so the tub's water level doesn't creep up.
   */
  splash(x: number, y: number, height: number, along = 3, across = 0.6, angle = 0) {
    if (!(height !== 0)) return;
    const { nx, ny, h } = this;
    const c = Math.cos(angle), s = Math.sin(angle);
    let added = 0;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const px = this.bounds.minX + (i + 0.5) * this.dx - x, py = this.bounds.minY + (j + 0.5) * this.dy - y;
        const a = (px * c + py * s) / along, b = (-px * s + py * c) / across;
        // The hump, less a wider, shallower dip holding the same water: a crest with troughs either side
        const add = height * (Math.exp(-0.5 * (a * a + b * b)) - 0.25 * Math.exp(-0.5 * (a * a + b * b / 16)));
        h[j * nx + i] += add;
        added += add;
      }
    }
    const mean = added / h.length;
    for (let k = 0; k < h.length; k++) h[k] -= mean;
    this.version++;
  }

  /**
   * The duck let go of its bow wave at (x, y) heading `heading` (radians), `size` 0..1 from its run-up:
   * the heaped water rolls on ahead as a crest, surging up over a moment rather than appearing at once.
   */
  launch(x: number, y: number, heading: number, size: number) {
    const height = WAVES.launchHeight * Math.min(Math.max(size, 0), 1);
    if (!(height > 0)) return;
    const fx = Math.cos(heading), fy = Math.sin(heading);
    // Starts just ahead of the beak, but never past a side: against a side it heaps there and bounces straight back
    const b = this.bounds, m = WAVES.launchThickness;
    const cx = Math.min(Math.max(x + fx * WAVES.launchAhead, b.minX + m), b.maxX - m);
    const cy = Math.min(Math.max(y + fy * WAVES.launchAhead, b.minY + m), b.maxY - m);
    this.launches.push({ x: cx, y: cy, heading, height, left: WAVES.launchRise });
  }

  /**
   * Add a crest centred on (x, y) travelling towards `heading`: a hump `height` tall with the flow a wave
   * that size carries, so it rolls one way only. Shallow troughs at its ends hold the same water.
   */
  private crest(x: number, y: number, heading: number, height: number) {
    const { nx, ny, dx, dy, h, u, v } = this;
    const { minX, minY } = this.bounds;
    const fx = Math.cos(heading), fy = Math.sin(heading);
    const flowPerHeight = WAVES.speed / WAVES.depth;
    const shape = (px: number, py: number) => {
      const a = ((px - x) * fx + (py - y) * fy) / WAVES.launchThickness, b = (-(px - x) * fy + (py - y) * fx) / WAVES.launchWidth;
      return height * (Math.exp(-0.5 * (a * a + b * b)) - 0.25 * Math.exp(-0.5 * (a * a + b * b / 16)));
    };
    let added = 0;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const d = shape(minX + (i + 0.5) * dx, minY + (j + 0.5) * dy); h[j * nx + i] += d; added += d; }
    const mean = added / h.length;
    for (let k = 0; k < h.length; k++) h[k] -= mean;
    for (let j = 0; j < ny; j++) for (let i = 1; i < nx; i++) u[j * (nx + 1) + i] += fx * flowPerHeight * shape(minX + i * dx, minY + (j + 0.5) * dy);
    for (let j = 1; j < ny; j++) for (let i = 0; i < nx; i++) v[j * nx + i] += fy * flowPerHeight * shape(minX + (i + 0.5) * dx, minY + j * dy);
    this.version++;
  }

  /** What the water is doing at (x, y): height, slope and flow, smoothly interpolated. */
  sample(x: number, y: number): WaveSample {
    const e = this.dx;
    return {
      height: this.heightAt(x, y),
      slopeX: (this.heightAt(x + e, y) - this.heightAt(x - e, y)) / (2 * e),
      slopeY: (this.heightAt(x, y + this.dy) - this.heightAt(x, y - this.dy)) / (2 * this.dy),
      ...this.flowAt(x, y),
    };
  }

  /**
   * The water as a duck's whole hull feels it, at (x, y) facing `heading` (radians): the height averaged
   * from tail to beak, the slope from tail to beak and side to side (as world x/y slopes), and the flow.
   */
  hull(x: number, y: number, heading: number, halfLength = 0.5, halfWidth = 0.3): WaveSample {
    const fx = Math.cos(heading), fy = Math.sin(heading);
    const beak = this.heightAt(x + fx * halfLength, y + fy * halfLength), tail = this.heightAt(x - fx * halfLength, y - fy * halfLength);
    const left = this.heightAt(x - fy * halfWidth, y + fx * halfWidth), right = this.heightAt(x + fy * halfWidth, y - fx * halfWidth);
    const along = (beak - tail) / (2 * halfLength), side = (left - right) / (2 * halfWidth);
    return {
      height: 0.5 * this.heightAt(x, y) + 0.25 * (beak + tail), // centre-weighted, so it sits on a narrow crest
      slopeX: along * fx - side * fy,
      slopeY: along * fy + side * fx,
      ...this.flowAt(x, y),
    };
  }

  /** Just the flow at (x, y) (units/s): cheaper than `sample`, for things that only drift. */
  flowAt(x: number, y: number) {
    return {
      flowX: lerp2(this.u, this.nx + 1, this.ny, (x - this.bounds.minX) / this.dx, (y - this.bounds.minY) / this.dy - 0.5),
      flowY: lerp2(this.v, this.nx, this.ny + 1, (x - this.bounds.minX) / this.dx - 0.5, (y - this.bounds.minY) / this.dy),
    };
  }

  heightAt(x: number, y: number) {
    return lerp2(this.h, this.nx, this.ny, (x - this.bounds.minX) / this.dx - 0.5, (y - this.bounds.minY) / this.dy - 0.5);
  }

  /** Tallest crest or deepest trough anywhere (units). */
  peak() {
    let p = 0;
    for (let k = 0; k < this.h.length; k++) p = Math.max(p, Math.abs(this.h[k]));
    return p;
  }

  reset() {
    this.launches = [];
    this.h.fill(0);
    this.u.fill(0);
    this.v.fill(0);
    this.version++;
  }
}

/** Bilinear lookup in a grid of `w` x `rows` values at fractional index (fi, fj), clamped to the edges. */
function lerp2(a: Float32Array, w: number, rows: number, fi: number, fj: number) {
  fi = Math.min(Math.max(fi, 0), w - 1);
  fj = Math.min(Math.max(fj, 0), rows - 1);
  const i0 = Math.min(Math.floor(fi), w - 2), j0 = Math.min(Math.floor(fj), rows - 2);
  const ti = fi - i0, tj = fj - j0;
  const r0 = j0 * w + i0, r1 = r0 + w;
  return (a[r0] * (1 - ti) + a[r0 + 1] * ti) * (1 - tj) + (a[r1] * (1 - ti) + a[r1 + 1] * ti) * tj;
}
