/**
 * The kitchen's floor: the dip by the back door that the counter's flood falls into. It fills to a wide, shallow
 * lake with furniture to weave through, a washing machine that gushes waves, Biscuit's springy bed, and the dog
 * flap: ride a wave into it and it bangs open.
 *
 * Plain logic, stepped by the level (src/kitchen.ts), which owns the duck. Positions are Blender xy; heights are
 * measured from the counter top, as there, so the floor is at FLOOR.z.
 */
import * as THREE from "three";
import type { Bounds } from "./sim";
import { Waves } from "./waves";

/** The floor's plan (units). */
export const FLOOR = {
  /** The dip's sides: the counter's end, the back door's wall, the step at the front and the back wall. */
  minX: 29.3, maxX: 57, minY: -12, maxY: 3.5,
  z: -9,
  /** Where the counter's river comes down. */
  fall: { x: 31.2, y: 0, halfWidth: 3.5 },
  /** Bar stool: its seat's middle, and its four legs this far from it each way. */
  stools: [{ x: 38.5, y: -5.5 }],
  stoolLeg: 1.25,
  legR: 0.17,
  seatR: 1.75,
  seatZ: 5.2,
  /** A pedal bin, against the wall so it can't hide the duck, and the mop's bucket. */
  bin: { x: 53.4, y: 2.3, r: 1.1, top: 3.4 },
  bucket: { x: 53.6, y: -9.6, r: 1, top: 1.9 },
  /** A child's step stool: a low tread and a high one. */
  steps: [{ minX: 48.4, maxX: 49.8, minY: -7.8, maxY: -5.2, top: 0.7 }, { minX: 49.8, maxX: 51.2, minY: -7.8, maxY: -5.2, top: 1.4 }],
  /** Built in along the back wall, flush with the washing machine. */
  cooker: { minX: 40.1, maxX: 45.1 },
  fridge: { minX: 46.2, maxX: 51.2 },
  /** Biscuit's bed: an island, `top` above the floor. */
  bed: { minX: 42.5, maxX: 47, minY: -11.4, maxY: -8, top: 0.9 },
  /** The second magnet hangs over the bed, too high for a plain hop. */
  magnet: { x: 44.75, y: -9.7, above: 1.9 },
  /** The washing machine stands against the back wall; its door is at x. */
  washer: { x: 37, halfWidth: 3 },
  /** The dog flap, in the back door. */
  flap: { y: -3, halfWidth: 1.5, height: 2.7 },
  /** Outside, the water runs off down the garden this far below the floor. */
  gardenZ: -9.9,
};

export const LAKE = {
  /** The big waves' grid (units), coarser than the bath's: it's four times as big. */
  waveCell: 0.3,
  /** How deep the water has to be to count, how deep the falls and the washing machine fill it, and how fast (units/s). */
  shallow: 0.12,
  deep: 0.5,
  washerDeep: 0.35,
  fillRate: 0.08,
  /** The water runs out over the floor this fast. */
  spread: 4.5,
  /** While the falls run, a big slosh tips over them and rolls across the floor this often (s). */
  sloshEvery: 7,
  slosh: 0.55,
  /** The falls push things away from the counter: speed at their foot, and how far out it reaches. */
  fallPush: 2.6,
  fallReach: 3,
  /** The washing machine: bumped or leant on, it shakes, then gushes a set of waves, then has a rest (s). */
  washerReach: 2.6,
  washerLean: 0.35,
  washerShake: 1,
  washerWaves: 3,
  washerGap: 1.5,
  washerRest: 3,
  washerSize: 0.6,
  /** Each gush also sends a wave this big rolling towards the back door. */
  washerSlosh: 0.5,
  washerPush: 1.6,
  /** The dog flap opens to a surfing duck; a wave that slipped by just before it still counts, this long (s). */
  flapGrace: 1.5,
};

export const FLOOR_BOUNDS: Bounds = { minX: FLOOR.minX, maxX: FLOOR.maxX, minY: FLOOR.minY, maxY: FLOOR.maxY };

/** Every round thing standing on the floor: the stool's legs, the bin and the bucket. */
export const FLOOR_POSTS = [...FLOOR.stools.flatMap((s) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => ({ x: s.x + i * FLOOR.stoolLeg, y: s.y + j * FLOOR.stoolLeg, r: FLOOR.legR, top: FLOOR.seatZ }))), FLOOR.bin, FLOOR.bucket];
/** The square ones, which water breaks against: the bed and the whole step stool. */
export const FLOOR_BOXES = [FLOOR.bed, { ...FLOOR.steps[0], maxX: FLOOR.steps[1].maxX }];
const boxAt = (x: number, y: number) => [FLOOR.bed, ...FLOOR.steps].find((o) => x > o.minX && x < o.maxX && y > o.minY && y < o.maxY);

export class KitchenFloor {
  readonly waves = new Waves(FLOOR_BOUNDS, LAKE.waveCell);
  /** How deep the water is (0 = dry), where it came from and how far it has run from there. */
  depth = 0;
  readonly from = new THREE.Vector2();
  reach = 0;
  /** Are the falls running? */
  pouring = false;
  /** Seconds until the next slosh over the falls. */
  nextSlosh = 0;
  /** Seconds since the washing machine was set off (Infinity: never, or it has finished). */
  washing = Infinity;
  washerRuns = 0;
  /** The dog flap's swing (radians, outwards) and its speed. */
  flap = 0;
  private flapVel = 0;
  private want = 0;
  private leaning = 0;
  private wavesSent = 0;

  reset() {
    this.waves.reset();
    this.depth = this.reach = this.nextSlosh = this.washerRuns = this.flap = this.flapVel = this.want = this.leaning = this.wavesSent = 0;
    this.pouring = false;
    this.washing = Infinity;
  }

  get level() { return FLOOR.z + this.depth; }

  onBed(x: number, y: number) {
    const b = FLOOR.bed;
    return x > b.minX && x < b.maxX && y > b.minY && y < b.maxY;
  }

  /** The ground at (x, y): for something at height `z`, the lid of the bin or the bucket if it's above it. */
  groundAt(x: number, y: number, z = -Infinity) {
    for (const o of [FLOOR.bin, FLOOR.bucket]) if (z >= FLOOR.z + o.top - 0.1 && Math.hypot(x - o.x, y - o.y) < o.r) return FLOOR.z + o.top;
    return FLOOR.z + (boxAt(x, y)?.top ?? 0);
  }

  /** The still water's height at (x, y), or null where it hasn't got to. */
  waterAt(x: number, y: number): number | null {
    return this.depth > 0 && !boxAt(x, y) && Math.hypot(x - this.from.x, y - this.from.y) < this.reach ? this.level : null;
  }

  step(dt: number, pouring: boolean) {
    this.runFalls(dt, pouring);
    this.runWasher(dt);
    if (this.depth > 0) {
      this.depth = Math.max(this.depth, Math.min(this.want, this.depth + LAKE.fillRate * dt));
      this.reach = Math.min(40, this.reach + LAKE.spread * dt);
      this.waves.update(dt);
    }
    // The flap hangs on a stiff, squeaky spring, and rattles as waves reach it
    if (this.depth > 0) this.flapVel += 14 * Math.max(0, this.waves.heightAt(FLOOR.maxX - 0.2, FLOOR.flap.y)) * dt;
    this.flapVel += (-60 * this.flap - 3 * this.flapVel) * dt;
    this.flap = THREE.MathUtils.clamp(this.flap + this.flapVel * dt, -0.5, 1.5);
  }

  private wet(x: number, y: number, deep: number) {
    this.want = Math.max(this.want, deep);
    if (this.depth > 0) return;
    this.depth = LAKE.shallow;
    this.from.set(x, y);
    this.reach = 0;
  }

  private runFalls(dt: number, pouring: boolean) {
    const began = pouring && !this.pouring;
    this.pouring = pouring;
    if (!pouring) return;
    if (began) { this.wet(FLOOR.fall.x, FLOOR.fall.y, LAKE.deep); this.nextSlosh = 0; }
    this.nextSlosh -= dt;
    if (this.nextSlosh <= 0) { this.nextSlosh = LAKE.sloshEvery; this.slosh(); }
  }

  /** A wave as wide as the floor (or from `fromY` back), rolling towards the back door from the falls (or from `x`). */
  slosh(size = LAKE.slosh, x = FLOOR.minX + 2, fromY = FLOOR.minY + 1.5) {
    for (let y = fromY; y < FLOOR.maxY; y += 2.5) this.waves.launch(x, y, 0, size);
  }

  private runWasher(dt: number) {
    const k = LAKE;
    if (this.washing === Infinity) return;
    this.washing += dt;
    const gushing = this.washing - k.washerShake;
    if (gushing < 0) return;
    if (this.wavesSent === 0) this.wet(FLOOR.washer.x, FLOOR.maxY, k.washerDeep);
    if (this.wavesSent < k.washerWaves && gushing >= this.wavesSent * k.washerGap) {
      this.wavesSent++;
      this.waves.launch(FLOOR.washer.x, FLOOR.maxY - 1, -Math.PI / 2, k.washerSize);
      this.slosh(k.washerSlosh, FLOOR.washer.x + 1, -7);
    }
    if (gushing >= k.washerWaves * k.washerGap + k.washerRest) this.washing = Infinity;
  }

  /** How hard the washing machine is gushing (0..1). */
  get gush() {
    const g = this.washing - LAKE.washerShake;
    return g < 0 || g === Infinity ? 0 : 1 - THREE.MathUtils.smoothstep(g, LAKE.washerWaves * LAKE.washerGap - 0.5, LAKE.washerWaves * LAKE.washerGap + 0.8);
  }

  /** The duck against the washing machine: bumping it, or pushing at it for a moment, sets it off. Returns true when it does. */
  feelForWasher(dt: number, touching: boolean, pushing: boolean, bumped: boolean) {
    this.leaning = touching && pushing ? this.leaning + dt : 0;
    if (this.washing !== Infinity || !touching || !(bumped || this.leaning >= LAKE.washerLean)) return false;
    this.washing = 0;
    this.wavesSent = 0;
    this.washerRuns++;
    return true;
  }

  /** The currents: out from under the falls, and out of the washing machine while it gushes. */
  currentAt(x: number, y: number) {
    const k = LAKE, f = FLOOR.fall, out = new THREE.Vector2();
    if (this.waterAt(x, y) === null) return out;
    if (this.pouring) {
      const off = Math.max(0, Math.abs(y - f.y) - f.halfWidth), s = k.fallPush * Math.exp(-(((x - f.x) / k.fallReach) ** 2) - (off / 1.5) ** 2);
      out.set(s, 0.15 * s * Math.sign(y - f.y));
    }
    const dx = x - FLOOR.washer.x, dy = FLOOR.maxY - y;
    out.y -= this.gush * k.washerPush * Math.exp(-((dx / 1.8) ** 2) - (dy / 4) ** 2);
    return out;
  }

  /** Something thumped the flap (`speed` units/s): it swings out. */
  knockFlap(speed: number) { this.flapVel += 4 * speed; }

  atFlap(y: number) { return Math.abs(y - FLOOR.flap.y) < FLOOR.flap.halfWidth + 0.4; }
}
