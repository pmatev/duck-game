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
  bump: number;
  turnRate: number;
  still: boolean;
  /** 0..1 run-up charge (see TUNING.runUpTime). */
  runUp: number;
  hitRunUp: number;
  /** The water's flow under the duck (units/s): big waves and currents carry it along. */
  flowX: number;
  flowY: number;
  t: number;
  keys: string[];
  stickX: number;
  stickY: number;
}

/** The longest step the sim takes at once. Longer gaps (a tab waking up) are clamped. */
export const MAX_DT = 0.05;
/** Feel of the paddling. Speeds in Blender units per second, turns in degrees per second. */
export const TUNING = {
  topSpeed: 2.0,
  /** Push while paddling; with topSpeed this reaches ~70% of top speed in half a second. */
  accel: 4.8,
  /** Turn speed when nearly still, and at top speed. */
  turnStill: 540,
  turnFast: 220,
  /** Paddle strokes: kicks per second, and how much each kick surges (0 = smooth glide). */
  strokesPerSecond: 3,
  strokeSurge: 0.35,
  /** How fast sideways sliding dies away. */
  keel: 6,
  /** Drag after letting go: speed drops to ~2% in 0.4 s. */
  settle: 10,
  /** Seconds stopped before the duck counts as frozen (goes stiff like a toy). */
  stillAfter: 0.25,
  /**
   * Run-up for making big waves: paddling at this fraction of top speed or more, turning slower than
   * runUpTurn degrees/s, charges it fully in runUpTime seconds; slowing or turning loses it in runUpFade seconds.
   */
  runUpSpeed: 0.85,
  runUpTurn: 60,
  runUpTime: 2.5,
  runUpFade: 0.5,
  /** Softest hit (0..1 of top speed into the side) that spends the run-up; grazes keep it. Matches the softest bump that makes a wave. */
  runUpHit: 0.25,
};
/** Stick tilts shorter than this (0..1) are ignored. */
export const STICK_DEAD_ZONE = 0.15;
/** Below this the duck is considered stopped. */
export const STOP_SPEED = 0.03;

/**
 * Distance kept between the duck's centre and the tub sides: about half a duck length, so the beak
 * and tail don't poke into the rim at the ends of the tub.
 */
export const EDGE_PAD = 0.75;

const LEFT = ["ArrowLeft", "KeyA"], RIGHT = ["ArrowRight", "KeyD"];
const UP = ["ArrowUp", "KeyW"], DOWN = ["ArrowDown", "KeyS"];

export class DuckSim {
  readonly pos: THREE.Vector2;
  readonly vel = new THREE.Vector2();
  heading: number;
  squeak = 0;
  paddle = 0;
  t = 0;
  /** 0..1, how hard the duck last hit a side; fades out. */
  bump = 0;
  /** Which way the side it last hit faces: "x" for the tub's ends, "y" for its long sides. */
  hitAxis: "x" | "y" = "x";
  /** 0..1, how long the duck has been paddling flat out in a straight line: a bigger run-up makes a bigger wave. */
  runUp = 0;
  /** The run-up it had when it last hit a side hard enough to make a wave (0..1). */
  hitRunUp = 0;
  /** Hardest hit on a side during the current step (0..1), and the run-up going into it, so a corner's two sides don't undo each other. */
  private hardestHit = 0;
  private runUpBeforeHit = 0;
  /** Turning speed in radians per second (positive = anticlockwise), for leaning into turns. */
  turnRate = 0;
  /** The water's flow under the duck (units/s), from big waves and currents; set each step. */
  readonly flow = new THREE.Vector2();
  /** True once the duck has stopped paddling and come to rest on the water: from then on it drifts with the water like any toy. */
  private resting = false;
  /** Seconds since the duck stopped paddling and came to rest on the water (drifting with it still counts). */
  stillFor = 0;
  private strokePhase = 0;
  readonly keys = new Set<string>();
  /** Current analog stick, after the dead zone (see setStick). */
  readonly stick = new THREE.Vector2();
  readonly forward: THREE.Vector2;
  private readonly right: THREE.Vector2;

  /** `forward` is the direction "up" on screen means, in Blender xy. */
  constructor(readonly bounds: Bounds, forward: THREE.Vector2, start = new THREE.Vector2(0, 0), headingDeg = -40) {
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
  /**
   * Analog steering from a touch or gamepad stick, in screen terms (x right, y up), length 0..1.
   * Small tilts are ignored; a gentle tilt paddles slowly, a full one at top speed.
   */
  setStick(x: number, y: number) {
    const len = Math.hypot(x, y);
    if (!(len > STICK_DEAD_ZONE)) { this.stick.set(0, 0); return; }
    const k = Math.min(1, (len - STICK_DEAD_ZONE) / (1 - STICK_DEAD_ZONE)) / len;
    this.stick.set(x * k, y * k);
  }
  /** Forget held keys, e.g. when the window loses focus and keyup events never arrive. */
  releaseAll() { this.keys.clear(); this.stick.set(0, 0); }
  squeakNow() { this.squeak = 1; }

  private held(codes: string[]) { return codes.some((c) => this.keys.has(c)) ? 1 : 0; }

  /**
   * Advance `dt` seconds. `flow` is the water's movement under the duck (units/s): drag and the keel act
   * on the duck's speed through the water, so when it stops paddling it drifts along with the water.
   */
  step(dt: number, flow?: { flowX: number; flowY: number }) {
    dt = Math.min(Math.max(dt, 0), MAX_DT);
    const prevFlow = this.flow.clone();
    this.flow.set(flow?.flowX ?? 0, flow?.flowY ?? 0);
    // Drag can only follow changing water so closely: allow for that lag when deciding the duck has come to rest
    const flowLag = dt > 0 ? (1.5 * this.flow.distanceTo(prevFlow)) / dt / TUNING.settle : 0;
    this.t += dt;
    const ix = this.held(RIGHT) - this.held(LEFT);
    const iy = this.held(UP) - this.held(DOWN);
    const wish = this.right.clone().multiplyScalar(ix).addScaledVector(this.forward, iy);
    // Keys push at full strength; otherwise a touch or gamepad stick pushes as hard as it is tilted
    let strength = 1;
    if (wish.lengthSq() > 0) wish.normalize();
    else if (this.stick.lengthSq() > 0) {
      wish.copy(this.right).multiplyScalar(this.stick.x).addScaledVector(this.forward, this.stick.y);
      strength = Math.min(1, this.stick.length());
      wish.normalize();
    }
    const speed = this.vel.length();
    const prevHeading = this.heading;
    const fwd = new THREE.Vector2(Math.cos(this.heading), Math.sin(this.heading));

    if (wish.lengthSq() > 0) {
      // Turn toward the pressed direction: quick on the spot, wider arcs at speed
      const target = Math.atan2(wish.y, wish.x);
      const d = Math.atan2(Math.sin(target - this.heading), Math.cos(target - this.heading));
      const maxTurn = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(TUNING.turnStill, TUNING.turnFast, Math.min(1, speed / TUNING.topSpeed))) * dt;
      this.heading += THREE.MathUtils.clamp(d * Math.min(1, 10 * dt), -maxTurn, maxTurn);
      fwd.set(Math.cos(this.heading), Math.sin(this.heading));
      // Paddle the way the beak points; little thrust until roughly facing the right way
      const facing = Math.max(0, Math.cos(d));
      this.strokePhase += dt * TUNING.strokesPerSecond;
      const surge = 1 + TUNING.strokeSurge * Math.sin(this.strokePhase * Math.PI * 2);
      this.vel.addScaledVector(fwd, TUNING.accel * strength * facing * facing * surge * dt);
      this.dragTowardsFlow(Math.exp(-(TUNING.accel / TUNING.topSpeed) * dt)); // water drag sets the top speed
      this.paddle = Math.min(1, this.paddle + 4 * dt);
      this.stillFor = 0;
      this.resting = false;
    } else {
      // Let go: settle quickly so the duck can freeze on cue
      this.dragTowardsFlow(Math.exp(-TUNING.settle * dt));
      if (this.vel.distanceTo(this.flow) < STOP_SPEED + flowLag) this.resting = true;
      // At rest it moves only as the water does, however the water changes or nudges it against a side
      if (this.resting) this.vel.copy(this.flow);
      this.paddle = Math.max(0, this.paddle - 5 * dt);
      // Resting on the water counts as frozen, even while a wave or current carries the duck: a drifting toy looks innocent
      this.stillFor = this.resting ? this.stillFor + dt : 0;
    }
    // A keel: sideways sliding dies away fast, so the duck goes where its beak points
    const through = this.vel.clone().sub(this.flow);
    const side = through.addScaledVector(fwd, -through.dot(fwd));
    this.vel.addScaledVector(side, -(1 - Math.exp(-TUNING.keel * dt)));

    this.heading = Math.atan2(Math.sin(this.heading), Math.cos(this.heading));
    const turned = Math.atan2(Math.sin(this.heading - prevHeading), Math.cos(this.heading - prevHeading));
    this.turnRate = dt > 0 ? turned / dt : 0;
    // Run-up: builds while paddling flat out in a straight line, drains when slowing or turning
    const flatOut = wish.lengthSq() > 0 && this.vel.clone().sub(this.flow).length() >= TUNING.runUpSpeed * TUNING.topSpeed
      && Math.abs(THREE.MathUtils.radToDeg(this.turnRate)) < TUNING.runUpTurn;
    this.runUp = THREE.MathUtils.clamp(this.runUp + (flatOut ? dt / TUNING.runUpTime : -dt / TUNING.runUpFade), 0, 1);
    this.pos.addScaledVector(this.vel, dt);
    this.bump = Math.max(0, this.bump - dt * 3);
    this.keepInside();
    this.squeak = Math.max(0, this.squeak - dt * 2.5);
  }

  /** Slow the duck's speed through the water by `keep` (0..1); with no flow this simply slows it. */
  private dragTowardsFlow(keep: number) {
    this.vel.sub(this.flow).multiplyScalar(keep).add(this.flow);
  }

  /** True once the duck has stopped and been left alone for a moment: what NPCs check for "frozen". */
  get isStill() { return this.stillFor >= TUNING.stillAfter; }

  /** Stay inside the tub, bouncing softly off the sides. */
  private keepInside() {
    const b = this.bounds;
    this.hardestHit = 0;
    this.runUpBeforeHit = this.runUp;
    for (const [axis, lo, hi] of [["x", b.minX + EDGE_PAD, b.maxX - EDGE_PAD], ["y", b.minY + EDGE_PAD, b.maxY - EDGE_PAD]] as const) {
      if (!(this.pos[axis] >= lo)) { this.pos[axis] = lo; this.hitSide(axis, 1); }
      if (this.pos[axis] > hi) { this.pos[axis] = hi; this.hitSide(axis, -1); }
    }
  }

  /** Bounce softly off a side, remembering how hard it was for the squash animation. */
  private hitSide(axis: "x" | "y", away: 1 | -1) {
    const into = -away * this.vel[axis];
    const hit = Math.min(1, into / TUNING.topSpeed);
    if (hit > 0) this.bump = Math.max(this.bump, hit);
    // The hardest hit this step names the side; a hard one spends the run-up on the wave
    if (hit > this.hardestHit) {
      this.hardestHit = hit;
      this.hitAxis = axis;
      if (hit >= TUNING.runUpHit) {
        this.hitRunUp = this.runUpBeforeHit;
        this.runUp = 0;
      }
    }
    this.vel[axis] = away * Math.abs(this.vel[axis]) * 0.4;
  }

  /** Put the duck somewhere (clamped into the tub) and stop it. */
  teleport(x: number, y: number, headingDeg?: number) {
    this.pos.set(x, y);
    this.vel.set(0, 0);
    this.bump = 0;
    this.turnRate = 0;
    this.stillFor = 0;
    this.resting = false;
    this.flow.set(0, 0);
    this.runUp = this.hitRunUp = 0;
    this.strokePhase = 0;
    if (headingDeg !== undefined) this.heading = THREE.MathUtils.degToRad(headingDeg);
    this.keepInside();
  }

  state(): DuckState {
    return {
      x: this.pos.x, y: this.pos.y, vx: this.vel.x, vy: this.vel.y, speed: this.vel.length(),
      heading: THREE.MathUtils.radToDeg(this.heading), squeak: this.squeak, paddle: this.paddle,
      bump: this.bump, turnRate: this.turnRate, still: this.isStill, runUp: this.runUp, hitRunUp: this.hitRunUp, flowX: this.flow.x, flowY: this.flow.y, t: this.t, keys: [...this.keys], stickX: this.stick.x, stickY: this.stick.y,
    };
  }
}
