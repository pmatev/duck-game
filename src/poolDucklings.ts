/**
 * The green plug's game in the swimming pool: ten ducklings doze round the plug, and once it's pulled the whirlpool
 * carries them round and round. The duck swims round with them and each one it touches falls in behind it. One that
 * reaches the hole goes down, and is squirted back out for another go. Plain code, stepped by src/pool.ts.
 */
import { seededRandom } from "./floaters";

export const ROUND = {
  /** Seconds the plug stays out, how close counts as a touch, and how far apart they follow. */
  time: 75, touch: 1.35, gap: 1.15,
  /** Whirling: speed round (units/s), how fast they're drawn in, and where they start and stop doing so. */
  speed: 3.9, inwards: 0.14, inner: 0.9, near: 3.2, far: 7.4,
  /** Coming in from the slide: seconds until the first one, and between them. */
  first: 0.7, every: 0.28,
  /** Seconds one stays down the hole, and seconds they stay in line once the game is over. */
  under: 0.8, cheer: 4,
  /** In line when the time is up for the green chain to come off. */
  need: 6,
} as const;

export interface Duckling {
  x: number; y: number; z: number; turn: number;
  /** Still to come out of the slide, dozing by the plug, whirling, down the hole, flying back out, in line, or paddling home. */
  state: "arriving" | "dozing" | "whirling" | "under" | "flying" | "line" | "home";
  /** Whirling: how far out and where round. Otherwise the seconds spent in this state. */
  r: number; a: number; for: number; vz: number; homeX: number; homeY: number;
}
interface Leader { x: number; y: number; z: number; heading: number; canTouch: boolean }

const GRAVITY = 22;

export class DucklingGame {
  list: Duckling[] = [];
  /** Those following, in order. */
  line: Duckling[] = [];
  /** Seconds this go has taken so far. */
  took = 0;
  /** Seconds since the go ended (-1: not over). */
  over = -1;
  /** Set for one step: how many joined, and where ducklings went down or came out. */
  joined = 0;
  popped: { x: number; y: number }[] = [];
  private trail: { x: number; y: number; z: number; heading: number }[] = [];
  private random = seededRandom(17);

  /** `spout`: the end of the slide, where they come in. */
  constructor(readonly x: number, readonly y: number, private readonly spout: { x: number; y: number; z: number }) { this.restart(); }

  restart() {
    this.random = seededRandom(17);
    this.list = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * 2 * Math.PI, x = this.x + ROUND.near * Math.cos(a), y = this.y + ROUND.near * Math.sin(a);
      // (`for` counts up to 0, and then out it comes)
      return { ...this.spout, turn: -Math.PI / 2, state: "arriving", r: ROUND.near, a, for: -ROUND.first - ROUND.every * i, vz: 2, homeX: x, homeY: y };
    });
    this.line = [];
    this.trail = [];
    this.took = 0;
    this.over = -1;
  }

  /** Whether they're all about and free to be whirled round. */
  get ready() { return this.list.every((k) => k.state === "dozing" || k.state === "home"); }

  /** Everyone at their spot by the plug already (for tests). */
  settle() { for (const k of this.list) Object.assign(k, { x: k.homeX, y: k.homeY, z: 0, turn: k.a + 2, state: "dozing", for: 0 }); }

  /** The plug is out: off they go, spread over the whirlpool. */
  begin() {
    this.took = 0;
    this.over = -1;
    this.line = [];
    this.list.forEach((k, i) => {
      k.a = Math.atan2(k.y - this.y, k.x - this.x);
      k.r = Math.max(ROUND.inner, Math.hypot(k.x - this.x, k.y - this.y));
      k.for = 0;
      k.state = "whirling";
      k.vz = ROUND.near + ((i * 7) % 10) * 0.1 * (ROUND.far - ROUND.near); // (how far out this one is flung at first)
    });
  }

  /** Time's up, or all are in line: they stay a moment, then paddle home. */
  end() { if (this.over < 0) this.over = 0; }

  /** The duck has gone where they can't follow: whoever is about paddles home now. */
  away() { if (this.over >= 0) this.over = ROUND.cheer; }

  get all() { return this.line.length === this.list.length; }

  /** `level`: how hard it swirls (0..1). `waterAt` gives the water's height. */
  step(dt: number, level: number, duck: Leader, waterAt: (x: number, y: number) => number) {
    this.joined = 0;
    this.popped = [];
    this.lay(duck);
    if (this.over < 0) { if (this.line.length < this.list.length) this.took += dt; } else {
      this.over += dt;
      if (this.over > ROUND.cheer) { for (const k of this.list) if (k.state === "line" || k.state === "whirling" || k.state === "under") { this.go(k, "home"); k.vz = 0; } this.line = []; }
    }
    for (const k of this.list) {
      k.for += dt;
      if (k.state === "arriving") {
        if (k.for < 0) continue;
        // Out of the slide in an arc, fanned out a little
        k.vz -= GRAVITY * dt;
        k.x += 3 * Math.sin(k.homeX * 7) * dt; k.y -= 8 * dt; k.z += k.vz * dt;
        if (k.z <= 0) { k.z = 0; this.go(k, "home"); this.popped.push({ x: k.x, y: k.y }); }
      } else if (k.state === "whirling") {
        // Flung out to begin with (vz holds how far), then slowly drawn in
        if (k.r > ROUND.far) k.r -= 6 * level * dt; else if (k.vz > 0 && k.r < k.vz) k.r += 1.8 * dt; else { k.vz = 0; k.r -= ROUND.inwards * level * dt * (1 + 2 / Math.max(k.r, 1)); }
        const v = (ROUND.speed * level) / Math.max(k.r, 1.4);
        k.a += v * dt;
        k.x = this.x + k.r * Math.cos(k.a); k.y = this.y + k.r * Math.sin(k.a); k.z = waterAt(k.x, k.y);
        k.turn = k.a + Math.PI / 2;
        if (this.over < 0 && k.r < ROUND.inner) { this.go(k, "under"); this.popped.push({ x: k.x, y: k.y }); }
        else if (this.over < 0 && duck.canTouch && k.for > 0.6 && Math.hypot(k.x - duck.x, k.y - duck.y) < ROUND.touch) { this.go(k, "line"); this.line.push(k); this.joined++; }
      } else if (k.state === "under") {
        if (k.for > ROUND.under) { this.go(k, "flying"); k.vz = 11; k.z = 0; k.a = this.random() * 2 * Math.PI; k.r = 0; this.popped.push({ x: this.x, y: this.y }); }
      } else if (k.state === "flying") {
        k.vz -= GRAVITY * dt;
        k.z += k.vz * dt;
        k.r += 6.4 * dt;
        k.x = this.x + k.r * Math.cos(k.a); k.y = this.y + k.r * Math.sin(k.a);
        k.turn += 9 * dt;
        if (k.vz < 0 && k.z <= waterAt(k.x, k.y)) { this.go(k, "whirling"); k.vz = 0; this.popped.push({ x: k.x, y: k.y }); }
      } else if (k.state === "line") {
        const p = this.along((this.line.indexOf(k) + 1) * ROUND.gap), ease = 1 - Math.exp(-9 * dt);
        k.x += (p.x - k.x) * ease; k.y += (p.y - k.y) * ease; k.z += (p.z - k.z) * ease;
        k.turn += Math.atan2(Math.sin(p.heading - k.turn), Math.cos(p.heading - k.turn)) * ease;
      } else if (k.state === "home") {
        const dx = k.homeX - k.x, dy = k.homeY - k.y, r = Math.hypot(dx, dy), go = Math.min(r, 6 * dt), water = waterAt(k.x, k.y);
        // (one that was up in the air drops down first, and one from down the hole bobs up)
        if (k.z > water + 0.05) { k.vz -= GRAVITY * dt; k.z = Math.max(water, k.z + k.vz * dt); } else { k.vz = 0; k.z += (water - k.z) * (1 - Math.exp(-9 * dt)); }
        if (r < 0.05) { this.go(k, "dozing"); continue; }
        k.x += (dx / r) * go; k.y += (dy / r) * go;
        if (r > 0.3) k.turn += Math.atan2(Math.sin(Math.atan2(dy, dx) - k.turn), Math.cos(Math.atan2(dy, dx) - k.turn)) * (1 - Math.exp(-6 * dt));
      } else {
        // Dozing: the duck nudges them aside, and they bob back
        const dx = k.x - duck.x, dy = k.y - duck.y, r = Math.hypot(dx, dy) || 0.01, near = duck.z < 1 ? Math.max(0, 1.1 - r) : 0, back = 1 - Math.exp(-1.2 * dt);
        k.x += (dx / r) * near * Math.min(1, 12 * dt) + (near ? 0 : (k.homeX - k.x) * back);
        k.y += (dy / r) * near * Math.min(1, 12 * dt) + (near ? 0 : (k.homeY - k.y) * back);
        k.z = waterAt(k.x, k.y);
      }
    }
  }

  private go(k: Duckling, state: Duckling["state"]) { k.state = state; k.for = 0; }

  /** Remember the way the duck went. */
  private lay(duck: Leader) {
    const last = this.trail[0];
    if (last && Math.hypot(duck.x - last.x, duck.y - last.y, duck.z - last.z) < 0.12) return;
    this.trail.unshift({ x: duck.x, y: duck.y, z: duck.z, heading: duck.heading });
    if (this.trail.length > 400) this.trail.length = 400;
  }

  /** The spot `far` back along the duck's way. */
  private along(far: number) {
    const t = this.trail;
    for (let i = 1; i < t.length; i++) {
      const d = Math.hypot(t[i].x - t[i - 1].x, t[i].y - t[i - 1].y);
      if (d >= far) return t[i];
      far -= d;
    }
    return t[t.length - 1];
  }
}
