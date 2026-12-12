/**
 * The duck's floating, paddling and squeaking, kept apart from rendering so that
 * it can run on a fixed timestep and be inspected by the play tests (see test mode in main.ts).
 * Positions are in Blender's ground plane (x right, y into the room).
 */
import * as THREE from "three";

export interface Bounds { minX: number; maxX: number; minY: number; maxY: number }

export interface DuckState {
  x: number; y: number;
  vx: number; vy: number;
  speed: number;
  /** Facing angle in degrees, Blender xy. */
  heading: number;
  squeak: number;
  paddle: number;
  t: number;
  keys: string[];
}

/** The longest step the sim takes at once. Longer gaps (a tab waking up) are clamped. */
export const MAX_DT = 0.05;
/** Distance kept between the duck's centre and the tub sides. */
export const EDGE_PAD = 0.45;

const LEFT = ["ArrowLeft", "KeyA"], RIGHT = ["ArrowRight", "KeyD"];
const UP = ["ArrowUp", "KeyW"], DOWN = ["ArrowDown", "KeyS"];

export class DuckSim {
  readonly pos: THREE.Vector2;
  readonly vel = new THREE.Vector2();
  heading: number;
  squeak = 0;
  paddle = 0;
  t = 0;
  readonly keys = new Set<string>();
  readonly forward: THREE.Vector2;
  private readonly right: THREE.Vector2;

  /** `forward` is the direction "up" on screen means, in Blender xy. */
  constructor(readonly bounds: Bounds, forward: THREE.Vector2, start = new THREE.Vector2(0.6, 4.4), headingDeg = -40) {
    this.pos = start.clone();
    this.heading = THREE.MathUtils.degToRad(headingDeg);
    this.forward = forward.clone().normalize();
    this.right = new THREE.Vector2(this.forward.y, -this.forward.x);
  }

  keyDown(code: string) {
    this.keys.add(code);
    if (code === "Space") this.squeakNow();
  }
  keyUp(code: string) { this.keys.delete(code); }
  /** Forget held keys, e.g. when the window loses focus and keyup events never arrive. */
  releaseAll() { this.keys.clear(); }
  squeakNow() { this.squeak = 1; }

  private held(codes: string[]) { return codes.some((c) => this.keys.has(c)) ? 1 : 0; }

  step(dt: number) {
    dt = Math.min(Math.max(dt, 0), MAX_DT);
    this.t += dt;
    const ix = this.held(RIGHT) - this.held(LEFT);
    const iy = this.held(UP) - this.held(DOWN);
    const wish = this.right.clone().multiplyScalar(ix).addScaledVector(this.forward, iy);
    if (wish.lengthSq() > 0) {
      wish.normalize();
      this.vel.addScaledVector(wish, 3.2 * dt);
      const target = Math.atan2(wish.y, wish.x);
      let d = target - this.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.heading += d * Math.min(1, 6 * dt);
      this.paddle = Math.min(1, this.paddle + 4 * dt);
    } else {
      this.paddle = Math.max(0, this.paddle - 3 * dt);
    }
    this.heading = Math.atan2(Math.sin(this.heading), Math.cos(this.heading));
    this.vel.multiplyScalar(Math.exp(-1.6 * dt)); // water drag
    this.pos.addScaledVector(this.vel, dt);
    this.keepInside();
    this.squeak = Math.max(0, this.squeak - dt * 2.5);
  }

  /** Stay inside the tub, bouncing softly off the sides. */
  private keepInside() {
    const b = this.bounds;
    for (const [axis, lo, hi] of [["x", b.minX + EDGE_PAD, b.maxX - EDGE_PAD], ["y", b.minY + EDGE_PAD, b.maxY - EDGE_PAD]] as const) {
      if (!(this.pos[axis] >= lo)) { this.pos[axis] = lo; this.vel[axis] = Math.abs(this.vel[axis]) * 0.4; }
      if (this.pos[axis] > hi) { this.pos[axis] = hi; this.vel[axis] = -Math.abs(this.vel[axis]) * 0.4; }
    }
  }

  /** Put the duck somewhere (clamped into the tub) and stop it. */
  teleport(x: number, y: number, headingDeg?: number) {
    this.pos.set(x, y);
    this.vel.set(0, 0);
    if (headingDeg !== undefined) this.heading = THREE.MathUtils.degToRad(headingDeg);
    this.keepInside();
  }

  state(): DuckState {
    return {
      x: this.pos.x, y: this.pos.y, vx: this.vel.x, vy: this.vel.y, speed: this.vel.length(),
      heading: THREE.MathUtils.radToDeg(this.heading), squeak: this.squeak, paddle: this.paddle,
      t: this.t, keys: [...this.keys],
    };
  }
}
