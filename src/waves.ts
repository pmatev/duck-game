/**
 * Big waves: the coarse water the gameplay runs on. A swell made by a hard bump rolls across the tub,
 * bounces off the sides and fades over a few crossings; the duck rises, tilts and drifts with it.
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
  /** Seconds for a swell to fade to about a third: it crosses the tub 3 to 4 times first. */
  fade: 7,
  /** Fixed steps per second, whatever the screen's frame rate. */
  stepsPerSecond: 60,
  maxStepsPerFrame: 4,
  /** Hump heaped against the side by a full-speed bump (units; about 0.35 is left by mid-tub), and the softest bump that raises any. */
  bumpHeight: 1.8,
  /** The run-up scales the wave: this much with none, this much with a full one (2.5 s flat out). */
  runUpLow: 0.6,
  runUpHigh: 1.4,
  bumpMin: 0.25,
  /** Hump shape: spread along the side it hit, and out from it (units). */
  bumpAlong: 3,
  bumpAcross: 0.6,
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

/** Hump raised by a bump of strength 0..1 (units): none for gentle bumps, growing with the square of the speed. */
export function bumpWaveHeight(bump: number): number {
  const k = Math.max(0, (bump - WAVES.bumpMin) / (1 - WAVES.bumpMin));
  return WAVES.bumpHeight * k * k;
}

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
  /** Counts finished steps, so the renderer knows when to re-upload. */
  version = 0;

  constructor(readonly bounds: Bounds) {
    const w = bounds.maxX - bounds.minX, d = bounds.maxY - bounds.minY;
    this.nx = Math.max(2, Math.round(w / WAVES.cell));
    this.ny = Math.max(2, Math.round(d / WAVES.cell));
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
  splash(x: number, y: number, height: number, along = WAVES.bumpAlong, across = WAVES.bumpAcross, angle = 0) {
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
   * The duck hit a side at (x, y) with strength 0..1: a hard bump heaps water against that side,
   * which rolls back out across the tub as a big wave. `axis` is the side's facing ("x" = an end), and
   * `runUp` (0..1) how long the duck paddled flat out first: a long run-up makes a much bigger wave.
   */
  bump(x: number, y: number, strength: number, axis: "x" | "y", runUp = 0) {
    // Heap it right against the side, so the half that runs into the side bounces straight back on top of the rest
    const b = this.bounds;
    if (axis === "x") x = x > (b.minX + b.maxX) / 2 ? b.maxX : b.minX;
    else y = y > (b.minY + b.maxY) / 2 ? b.maxY : b.minY;
    const scale = WAVES.runUpLow + (WAVES.runUpHigh - WAVES.runUpLow) * Math.min(Math.max(runUp, 0), 1);
    this.splash(x, y, bumpWaveHeight(strength) * scale, WAVES.bumpAlong, WAVES.bumpAcross, axis === "x" ? Math.PI / 2 : 0);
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
