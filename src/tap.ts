/**
 * The bath tap: the duck bumps a handle at the tap end to turn it on or off. While it runs, a stream
 * pours in under the spout and pushes a current down the tub, strongest under the tap and fading
 * towards the far end, and little bubbles drift along it so a child can see where it flows.
 * Plain logic in Blender's ground plane, so tests can inspect it; src/tapView.ts draws it.
 */
import type { Bounds } from "./sim";

export const TAP = {
  /** Where the stream lands: this far in from the tap end (-x), on the tub's centre line (units). */
  spoutIn: 0.55,
  /** The two handles stand on the end rim this far either side of the centre line (units). */
  handleY: 1.5,
  /** A hit on the tap end within this distance (along y) of a handle turns it (units). */
  handleReach: 0.9,
  /** Softest hit (0..1 of top speed into the end) that turns a handle; and seconds before it can turn again. */
  bumpHit: 0.2,
  cooldown: 0.6,
  /** Seconds for the stream and its current to build up or die away. */
  ramp: 0.8,
  /** Current along the tub (units/s): under the tap, and at the far end. The duck paddles at 2. */
  flowNear: 1.5,
  flowFar: 0.5,
  /** Half-width of the current where it starts (units), and how much it widens per unit down the tub. */
  width: 0.7,
  spread: 0.3,
  /** How far behind the stream (towards the tap end) the current still reaches (units). */
  back: 0.4,
  /** Bubbles marking the current: how many a second, their radius (units), and how long they last (s). */
  bubbleRate: 14,
  bubbleR: 0.08,
  bubbleLife: 6,
  maxBubbles: 90,
};

export interface Bubble { x: number; y: number; r: number; age: number; seed: number }

export class Tap {
  /** True while the tap is turned on. */
  on = false;
  /** 0..1, how fully the stream is running (eases in and out over TAP.ramp). */
  level = 0;
  readonly bubbles: Bubble[] = [];
  /** The stream's landing point on the water. */
  readonly spoutX: number;
  readonly spoutY = 0;
  private wait = 0;
  private spawn = 0;
  private seed = 1;

  constructor(readonly bounds: Bounds) {
    this.spoutX = bounds.minX + TAP.spoutIn;
  }

  /** Turn the tap on if it is off, or off if it is on. */
  toggle() {
    this.on = !this.on;
    this.wait = TAP.cooldown;
  }

  /**
   * The duck hit a side: `axis` and `away` say which (away = +1 for the low side), `along` is where
   * along that side, `hit` how hard (0..1). Returns true if that turned a handle.
   */
  bumped(axis: "x" | "y", away: 1 | -1, along: number, hit: number) {
    if (axis !== "x" || away !== 1 || hit < TAP.bumpHit || this.wait > 0) return false;
    if (Math.abs(Math.abs(along) - TAP.handleY) > TAP.handleReach) return false;
    this.toggle();
    return true;
  }

  /** The current at (x, y) (units/s). */
  flowAt(x: number, y: number): { x: number; y: number } {
    if (this.level <= 0) return { x: 0, y: 0 };
    const b = this.bounds, d = x - this.spoutX, length = b.maxX - this.spoutX;
    if (d < -TAP.back) return { x: 0, y: 0 };
    const t = Math.min(1, Math.max(0, d / length));
    const along = TAP.flowNear + (TAP.flowFar - TAP.flowNear) * t;
    const w = TAP.width + TAP.spread * Math.max(0, d);
    const off = (y - this.spoutY) / w;
    const across = Math.exp(-off * off);
    const start = d < 0 ? 1 + d / TAP.back : 1; // fades in just behind the stream
    // Straight down the tub: a sideways spread would wash floating things out of it
    return { x: this.level * along * across * start, y: 0 };
  }

  /** Advance `dt` seconds: ease the stream, and move the bubbles along with `flowAt` (the whole water's flow). */
  step(dt: number, flowAt: (x: number, y: number) => { flowX: number; flowY: number } = (x, y) => {
    const f = this.flowAt(x, y);
    return { flowX: f.x, flowY: f.y };
  }) {
    if (!(dt > 0)) return;
    this.wait = Math.max(0, this.wait - dt);
    const target = this.on ? 1 : 0;
    this.level += Math.sign(target - this.level) * Math.min(Math.abs(target - this.level), dt / TAP.ramp);
    const b = this.bounds;
    for (const p of this.bubbles) {
      const f = flowAt(p.x, p.y);
      p.x = Math.min(b.maxX - p.r, Math.max(b.minX + p.r, p.x + f.flowX * dt));
      p.y = Math.min(b.maxY - p.r, Math.max(b.minY + p.r, p.y + f.flowY * dt));
      p.age += dt;
    }
    for (let i = this.bubbles.length - 1; i >= 0; i--) if (this.bubbles[i].age > TAP.bubbleLife) this.bubbles.splice(i, 1);
    this.spawn += dt * TAP.bubbleRate * this.level;
    while (this.spawn >= 1) {
      this.spawn -= 1;
      if (this.bubbles.length >= TAP.maxBubbles) continue;
      const r = this.random(), a = this.random() * Math.PI * 2;
      this.bubbles.push({
        x: this.spoutX + 0.25 * Math.cos(a) * r, y: this.spoutY + 0.35 * Math.sin(a) * r,
        r: TAP.bubbleR * (0.6 + 0.8 * this.random()), age: 0, seed: this.random(),
      });
    }
  }

  reset() {
    this.on = false;
    this.level = this.wait = this.spawn = 0;
    this.bubbles.length = 0;
  }

  private random() {
    // A small fixed-seed generator, so play tests see the same bubbles every run
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed - 1) / 2147483646;
  }
}
