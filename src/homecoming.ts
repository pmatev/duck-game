/**
 * Back in the bath after the swimming pool (?from=pool): the plughole throws up the duck, then the ten ducklings one
 * after another, and they stay to bob about. Plain code; src/homecomingView.ts draws it.
 */
import { seededRandom, type FlowAt } from "./floaters";
import type { Bounds } from "./sim";

export const HOME = {
  /** Seconds of rumbling first, between the duck and the first duckling, and between ducklings. */
  wait: 0.9, after: 1.5, every: 0.22,
  gravity: 14,
  /** How high above the water they fly. */
  duck: 2.6, duckling: 2,
  /** Size of the duck and a duckling, for bumping into each other. */
  big: 0.62, small: 0.32,
  /** How quickly a duckling takes up the water's flow (per second), and how fast it paddles about by itself. */
  ease: 1.6, paddle: 0.25,
} as const;

export interface Flyer { x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number; starts: number; state: "waiting" | "flying" | "afloat" }

export class Homecoming {
  t = 0;
  readonly duck: Flyer;
  readonly ducklings: Flyer[];
  /** What happened this step: something came out of the plughole, or landed. */
  happened: { what: "out" | "splash"; x: number; y: number; big: boolean }[] = [];

  /** `hole`: the bath's plughole. `to`: where the duck comes down. */
  constructor(private readonly bounds: Bounds, readonly hole: { x: number; y: number }, to: { x: number; y: number }) {
    const random = seededRandom(23), fly = (x: number, y: number, high: number, starts: number): Flyer => {
      const vz = Math.sqrt(2 * HOME.gravity * high), time = (2 * vz) / HOME.gravity, vx = (x - hole.x) / time, vy = (y - hole.y) / time;
      return { x: hole.x, y: hole.y, z: 0, vx, vy, vz, turn: Math.atan2(vy, vx), starts, state: "waiting" };
    };
    this.duck = fly(to.x, to.y, HOME.duck, HOME.wait);
    const w = bounds.maxX - bounds.minX, d = bounds.maxY - bounds.minY;
    this.ducklings = Array.from({ length: 10 }, (_, i) => fly(
      bounds.minX + w * (0.18 + 0.13 * (i % 5) + 0.05 * random()), bounds.minY + d * (i % 2 ? 0.74 + 0.1 * random() : 0.14 + 0.1 * random()), HOME.duckling * (0.8 + 0.4 * random()), HOME.wait + HOME.after + HOME.every * i));
  }

  /** Seconds the duck is in the air. */
  get flight() { return 2 * Math.sqrt((2 * HOME.duck) / HOME.gravity); }

  /** The duck hasn't landed yet. */
  get arriving() { return this.duck.state !== "afloat"; }

  /** `duck`: where the player's duck is, once it has landed. */
  step(dt: number, duck: { x: number; y: number }, flowAt: FlowAt) {
    this.happened = [];
    // In small steps, and never far at once: a page that was hidden for a while picks up where it was
    for (let left = Math.min(Math.max(dt, 0), 0.1); left > 1e-6; left -= 1 / 60) this.move(Math.min(left, 1 / 60), duck, flowAt);
  }

  private move(dt: number, duck: { x: number; y: number }, flowAt: FlowAt) {
    this.t += dt;
    for (const k of [this.duck, ...this.ducklings]) {
      const big = k === this.duck;
      if (k.state === "waiting" && this.t >= k.starts) { k.state = "flying"; this.happened.push({ what: "out", x: k.x, y: k.y, big }); }
      if (k.state === "flying") {
        k.x += k.vx * dt; k.y += k.vy * dt; k.z += k.vz * dt - 0.5 * HOME.gravity * dt * dt;
        k.vz -= HOME.gravity * dt;
        if (k.z <= 0 && k.vz < 0) { k.z = 0; k.state = "afloat"; k.vx *= 0.3; k.vy *= 0.3; this.happened.push({ what: "splash", x: k.x, y: k.y, big }); }
      } else if (k.state === "afloat" && !big) this.bob(k, dt, duck, flowAt);
    }
  }

  private bob(k: Flyer, dt: number, duck: { x: number; y: number }, flowAt: FlowAt) {
    const flow = flowAt(k.x, k.y), i = this.ducklings.indexOf(k), way = Math.sin(0.23 * this.t + 2.4 * i) * 3 + i, ease = 1 - Math.exp(-HOME.ease * dt);
    k.vx += (flow.flowX + HOME.paddle * Math.cos(way) - k.vx) * ease; k.vy += (flow.flowY + HOME.paddle * Math.sin(way) - k.vy) * ease;
    k.turn += Math.atan2(Math.sin(way - k.turn), Math.cos(way - k.turn)) * (1 - Math.exp(-1.5 * dt));
    const apart = (o: { x: number; y: number }, size: number) => {
      const dx = k.x - o.x, dy = k.y - o.y, r = Math.hypot(dx, dy) || 0.01, over = size - r;
      if (over <= 0) return;
      const out = Math.min(over, 4 * dt);
      k.x += (dx / r) * out; k.y += (dy / r) * out;
      k.vx += (dx / r) * over * 6 * dt; k.vy += (dy / r) * over * 6 * dt;
    };
    if (!this.arriving) apart(duck, HOME.big + HOME.small);
    for (const o of this.ducklings) if (o !== k && o.state === "afloat") apart(o, 2 * HOME.small);
    const b = this.bounds, m = HOME.small;
    k.x = Math.min(b.maxX - m, Math.max(b.minX + m, k.x + k.vx * dt));
    k.y = Math.min(b.maxY - m, Math.max(b.minY + m, k.y + k.vy * dt));
  }
}
