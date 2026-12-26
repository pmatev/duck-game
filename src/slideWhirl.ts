/**
 * The way on from the water slide: once everyone has gathered, the paddling pool's plug pops out and a whirlpool swirls
 * the ducklings and then the duck down the plughole, to the swimming pool next door. Plain logic, on the slide's fixed
 * step; src/slideView.ts draws it.
 *
 * Positions are on the paddling pool: `s` along it, and `y` across it to the right of the slide's middle line (units).
 */
import * as THREE from "three";

const { clamp, smoothstep } = THREE.MathUtils;

export const WHIRL = {
  /** Seconds after the duck comes to rest until the plug starts to glug, and seconds of glugging before it pops. */
  after: 6, glug: 0.9,
  /** How far in front of the duck the plughole is, and the closest it comes to the pool's sides. */
  ahead: 6, clear: 12,
  /** How far the whirlpool reaches, how wide and deep its funnel is, and how long it takes to spin up (s). */
  reach: 12, wide: 2.4, deep: 2.9, spinUp: 1.3,
  /** How fast it carries everyone round (units/s), and the most turning near the middle (radians/s). */
  spin: 9, most: 6.5,
  /** Seconds after the pop until the first duckling goes down, between one and the next, and from the last to the duck. */
  first: 2, gap: 0.2, duck: 1,
  /** Seconds each takes to shrink away down the hole, and for the picture to fade to light after the duck. */
  gulp: 0.35, fade: 0.55,
} as const;

export interface Rider {
  s: number; y: number; h: number;
  /** The way it faces, from straight along the slide (radians, + = left). */
  turn: number;
  /** 0..1, how far down the plughole it is. */
  down: number;
}
interface Path { r0: number; r: number; angle: number; /** Seconds after the pop that it reaches the hole. */ at: number }

export class Whirl {
  /** Seconds since the plug began to glug (-1: it hasn't). */
  t = -1;
  s = 0; y = 0;
  /** Set for one step, for the view. */
  cheer = "";
  /** Who went down in this step (places in the list of riders). */
  gone: number[] = [];
  popped = false;
  private paths: Path[] = [];

  reset() { this.t = -1; this.gone = []; this.cheer = ""; this.popped = false; }

  get on() { return this.t >= 0; }
  /** Seconds since the plug popped out (negative until it does). */
  get since() { return this.on ? this.t - WHIRL.glug : -1; }
  /** 0..1, how hard it is swirling. */
  get level() { return smoothstep(this.since, 0, WHIRL.spinUp); }
  /** When the last one (the duck) is down, in seconds after the pop. */
  private get end() { return this.paths.length ? this.paths[this.paths.length - 1].at + WHIRL.gulp : Infinity; }
  /** 0..1, how far the picture has faded to light. */
  get light() { return this.on ? clamp((this.since - this.end) / WHIRL.fade, 0, 1) : 0; }
  /** Everyone is down and the picture is all light. */
  get finished() { return this.light >= 1; }

  /** Pull the plug in front of the last of `riders`, the duck. `far`: the pool's far end; `half`: half its width. */
  start(riders: { s: number; y: number }[], far: number, half: number) {
    const W = WHIRL, duck = riders[riders.length - 1], wide = half - W.clear;
    this.t = 0;
    this.cheer = "Glug… glug…";
    this.s = Math.min(duck.s + W.ahead, far - W.clear);
    this.y = clamp(duck.y, -wide, wide);
    this.paths = riders.map((k) => { const x = k.s - this.s, y = k.y - this.y, r = Math.hypot(x, y); return { r0: r, r, angle: Math.atan2(y, x), at: 0 }; });
    // The nearest goes down first, and the duck last of all
    const order = this.paths.slice(0, -1).sort((p, q) => p.r0 - q.r0);
    order.forEach((p, i) => { p.at = W.first + W.gap * i; });
    this.paths[this.paths.length - 1].at = W.first + W.gap * Math.max(0, order.length - 1) + W.duck;
  }

  step(dt: number, riders: Rider[]) {
    const W = WHIRL, was = this.since;
    this.t += dt;
    if (was < 0 && this.since >= 0) { this.popped = true; this.cheer = "Pop!"; }
    if (was < 1.2 && this.since >= 1.2) this.cheer = "Round we go!";
    this.paths.forEach((p, i) => {
      const k = riders[i], u = clamp(this.since / p.at, 0, 1);
      // Slowly inwards at first, then faster and faster, going round anticlockwise from above
      p.r = p.r0 * (1 - u * u);
      p.angle -= Math.min(W.most, W.spin / Math.max(p.r, 0.1)) * this.level * dt;
      const s = this.s + p.r * Math.cos(p.angle), y = this.y + p.r * Math.sin(p.angle), ds = s - k.s, dy = y - k.y;
      if (Math.hypot(ds, dy) > 0.3 * dt) { const d = Math.atan2(-dy, ds) - k.turn; k.turn += Math.atan2(Math.sin(d), Math.cos(d)) * (1 - Math.exp(-7 * dt)); }
      k.s = s;
      k.y = y;
      k.h = this.heightAt(p.r);
      if (was < p.at && this.since >= p.at) { this.gone.push(i); if (i === this.paths.length - 1) this.cheer = "Wheee!"; }
      k.down = clamp((this.since - p.at) / W.gulp, 0, 1);
    });
  }

  clear() { this.gone = []; this.cheer = ""; this.popped = false; }

  /** How far the water dips, `r` from the plughole (src/slideScene.ts has the same shape). */
  heightAt(r: number) {
    const W = WHIRL;
    return r >= W.reach ? 0 : (-W.deep * this.level * (1 - smoothstep(r / W.reach, 0.45, 1))) / (1 + (r / W.wide) ** 2);
  }
}
