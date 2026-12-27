/**
 * The duck's floating, paddling and squeaking, kept apart from rendering so that
 * it can run on a fixed timestep and be inspected by the play tests (see test mode in main.ts).
 * Positions are in Blender's ground plane (x right, y into the room).
 */
import * as THREE from "three";
import { angleTo } from "./sums";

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
  /** 0..1 bow wave heaped up by a run-up (see TUNING.runUpTime). */
  runUp: number;
  /** The water's flow under the duck (units/s): big waves and currents carry it along. */
  flowX: number;
  flowY: number;
  /** True while the duck is riding a big wave's front face (see TUNING.surf*). */
  surfing: boolean;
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
   * Soft sides: within `cushion` units of a side the water squeezed between duck and side slows it
   * (up to `cushionDrag` per second at the side), and what speed is left bounces back by `bounce`.
   */
  cushion: 0.4,
  cushionDrag: 6,
  bounce: 0.25,
  /**
   * Run-up: paddling at runUpSpeed of top speed or more, turning slower than runUpTurn degrees/s,
   * heaps a bow wave that is full after runUpTime seconds. Stopping, slowing or turning hard lets it go:
   * the water keeps moving, so the bow wave rolls on ahead (see Waves.launch). Run-ups under runUpMin
   * fizzle out instead.
   */
  runUpSpeed: 0.75,
  runUpTurn: 60,
  runUpTime: 2.5,
  runUpMin: 0.15,
  /** Seconds the run-up survives a dip (a slow paddle stroke, a wobble) before the bow wave is let go. */
  runUpGrace: 0.2,
  /** Softest hit on a side (0..1 of top speed into it) that lets the bow wave go; grazes keep it. */
  runUpHit: 0.25,
  /**
   * Surfing. Catch: paddling on a wave's front face at least surfCatch units high, facing within surfAngle
   * degrees of the way it rolls, moving that way at surfSpeedMin of top speed or more (forgiving, so a
   * child who turns and paddles with the wave gets it). Then the wave carries the
   * duck at surfSpeed (the wave's own speed, WAVES.speed), nudged faster when it rides up near the crest
   * and slower when it slips down the face so it stays seated about surfSeat high. Steering across the face
   * turns at surfTurn of the usual rate. It drops off when the wave is under surfDrop high, when it turns
   * more than 90 degrees from the wave, after surfGrace seconds on the back, or when it hits a side.
   */
  surfCatch: 0.12,
  surfAngle: 45,
  surfSpeedMin: 0,
  surfSpeed: 3,
  surfSeat: 0.25,
  surfHold: 4,
  surfDrop: 0.06,
  surfTurn: 0.5,
  surfGrace: 0.2,
  /** Slowest flow (units/s) that still tells which way a wave is rolling. */
  surfFlow: 0.1,
  /**
   * Slingshot: when a paddling duck leaves a swirl, the swirl's push along its beak that it loses
   * stays with it as a glide that dies away at coastDrag per second, so it shoots off rather than slowing
   * as the water does.
   */
  coastDrag: 0.6,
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

/**
 * The water under the duck for one step. flowX/Y is its movement (units/s), currents included; the optional
 * rest carries the big waves' own height, slope and flow (surfing rides the waves, not the currents), the part
 * of flowX/Y that is a swirl (see TUNING.coastDrag), and how fast the water turns floating things (radians/s, anticlockwise).
 */
interface WaterUnderDuck {
  flowX: number; flowY: number; height?: number; slopeX?: number; slopeY?: number; waveFlowX?: number; waveFlowY?: number;
  swirlX?: number; swirlY?: number; spin?: number;
}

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
  /** Turning speed in radians per second (positive = anticlockwise), for leaning into turns. */
  turnRate = 0;
  /** The water's flow under the duck (units/s), from big waves and currents; set each step. */
  readonly flow = new THREE.Vector2();
  /** True once the duck has stopped paddling and come to rest on the water: from then on it drifts with the water like any toy. */
  private resting = false;
  /** 0..1, how big a bow wave the duck has heaped up by paddling flat out in a straight line. */
  runUp = 0;
  /** Set for one step when the duck lets its bow wave go: how big (0..1) and which way it rolls (radians). 0 otherwise. */
  release = 0;
  releaseHeading = 0;
  /** Seconds since the duck was last paddling flat out. */
  private offPace = 0;
  /** True while riding a big wave (see TUNING.surf*). */
  surfing = false;
  /** Set for the one step in which the duck hit a side hard enough to bump: which side, where along it, how hard (0..1). */
  hit: { axis: "x" | "y"; away: 1 | -1; along: number; strength: number } | null = null;
  /** True for the one step in which the duck caught a wave. */
  caught = false;
  /** Seconds the surfing duck has spent behind the crest. */
  private onBack = 0;
  /** The swirl's flow under the duck last step, and the glide it handed over (see TUNING.coastDrag). */
  private readonly swirl = new THREE.Vector2();
  readonly coast = new THREE.Vector2();
  /** Seconds before the duck can catch a wave again after a side ended its ride. */
  private surfBlocked = 0;
  /** Seconds since the duck stopped paddling and came to rest on the water (drifting with it still counts). */
  stillFor = 0;
  private strokePhase = 0;
  /** Drag after letting go (per second): TUNING.settle, unless a level where nothing watches the duck lets it glide on. */
  settle = TUNING.settle;
  readonly keys = new Set<string>();
  /** Current analog stick, after the dead zone (see setStick). */
  readonly stick = new THREE.Vector2();
  readonly forward: THREE.Vector2;
  private readonly right: THREE.Vector2;

  /** `forward` is the direction "up" on screen means, in Blender xy. */
  constructor(readonly bounds: Bounds, forward: THREE.Vector2, start = new THREE.Vector2(0, 0), headingDeg = -40) {
    this.pos = start.clone();
    this.heading = THREE.MathUtils.degToRad(headingDeg);
    this.forward = new THREE.Vector2();
    this.right = new THREE.Vector2();
    this.face(forward);
  }

  /** The camera has turned: "up" on screen now means `forward`. */
  face(forward: THREE.Vector2) {
    this.forward.copy(forward).normalize();
    this.right.set(this.forward.y, -this.forward.x);
  }

  keyDown(code: string) {
    const again = this.keys.has(code); // a held key repeats: that's one squeak, not many
    this.keys.add(code);
    if (code === "Space" && !again) this.squeakNow();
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
  step(dt: number, flow?: WaterUnderDuck) {
    dt = Math.min(Math.max(dt, 0), MAX_DT);
    const flowLag = this.followWater(dt, flow);
    this.t += dt;
    this.hit = null;
    const { wish, strength } = this.wishedDirection();
    const paddling = wish.lengthSq() > 0;
    const prevHeading = this.heading;
    const fwd = new THREE.Vector2(Math.cos(this.heading), Math.sin(this.heading));
    if (paddling) this.paddleToward(dt, wish, strength, fwd);
    else this.letGo(dt, flowLag, flow?.spin ?? 0);
    this.keel(dt, fwd);
    const waveFlow = new THREE.Vector2(flow?.waveFlowX ?? this.flow.x, flow?.waveFlowY ?? this.flow.y);
    this.surf(dt, fwd, waveFlow, paddling, flow?.height ?? 0, flow?.slopeX ?? 0, flow?.slopeY ?? 0);

    this.heading = angleTo(this.heading, 0);
    const turned = angleTo(this.heading, prevHeading);
    this.turnRate = dt > 0 ? turned / dt : 0;
    this.buildRunUp(dt, paddling);
    this.cushionSides(dt);
    this.pos.addScaledVector(this.vel, dt);
    this.bump = Math.max(0, this.bump - dt * 3);
    this.keepInside();
    this.squeak = Math.max(0, this.squeak - dt * 2.5);
  }

  /**
   * Take in this step's water flow, keeping any swirl speed lost while paddling as a glide (the slingshot).
   * Returns how far drag may lag behind the changing water, for deciding the duck has come to rest.
   */
  private followWater(dt: number, flow?: WaterUnderDuck) {
    const prevFlow = this.flow.clone();
    // Slingshot: swirl speed lost while paddling stays with the duck as a glide
    const swirl = new THREE.Vector2(flow?.swirlX ?? 0, flow?.swirlY ?? 0);
    if (!this.resting) {
      // The swirl's push along the beak that the duck loses as it leaves stays with it (the keel stops any sideways slide)
      const ahead = new THREE.Vector2(Math.cos(this.heading), Math.sin(this.heading));
      // (only as the swirl weakens under it, so turning round inside the swirl gives no boost)
      const lost = Math.min(this.swirl.dot(ahead) - Math.max(0, swirl.dot(ahead)), this.swirl.length() - swirl.length());
      if (lost > 0 && this.swirl.dot(ahead) > 0) this.coast.addScaledVector(ahead, lost);
    }
    this.coast.multiplyScalar(Math.exp(-TUNING.coastDrag * dt));
    this.swirl.copy(swirl);
    this.flow.set(flow?.flowX ?? 0, flow?.flowY ?? 0).add(this.coast);
    // Drag can only follow changing water so closely: allow for that lag when deciding the duck has come to rest
    return dt > 0 ? (1.5 * this.flow.distanceTo(prevFlow)) / dt / this.settle : 0;
  }

  /** The direction the player is asking for (unit length, or zero) and how hard (0..1). */
  wishedDirection() {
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
    return { wish, strength };
  }

  /** Turn toward `wish` and paddle the way the beak points. Updates `fwd` to the new heading. */
  private paddleToward(dt: number, wish: THREE.Vector2, strength: number, fwd: THREE.Vector2) {
    const speed = this.vel.length();
    // Turn toward the pressed direction: quick on the spot, wider arcs at speed
    const target = Math.atan2(wish.y, wish.x);
    const d = angleTo(target, this.heading);
    const maxTurn = THREE.MathUtils.degToRad(THREE.MathUtils.lerp(TUNING.turnStill, TUNING.turnFast, Math.min(1, speed / TUNING.topSpeed)))
      * (this.surfing ? TUNING.surfTurn : 1) * dt;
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
  }

  /** No input: settle quickly so the duck can freeze on cue, then float with the water like any toy. */
  private letGo(dt: number, flowLag: number, spin: number) {
    this.dragTowardsFlow(Math.exp(-this.settle * dt));
    if (this.vel.distanceTo(this.flow) < STOP_SPEED + flowLag) this.resting = true;
    // At rest it moves only as the water does, however the water changes or nudges it against a side
    if (this.resting) {
      this.vel.copy(this.flow);
      this.heading += spin * dt; // a swirl turns a floating toy round as it carries it
    }
    this.paddle = Math.max(0, this.paddle - 5 * dt);
    // Resting on the water counts as frozen, even while a wave or current carries the duck: a drifting toy looks innocent
    this.stillFor = this.resting ? this.stillFor + dt : 0;
  }

  /** A keel: sideways sliding dies away fast, so the duck goes where its beak points. */
  private keel(dt: number, fwd: THREE.Vector2) {
    const through = this.vel.clone().sub(this.flow);
    const side = through.addScaledVector(fwd, -through.dot(fwd));
    this.vel.addScaledVector(side, -(1 - Math.exp(-TUNING.keel * dt)));
  }

  /** Run-up: the bow wave builds while paddling flat out in a straight line, and rolls on ahead when that stops. */
  private buildRunUp(dt: number, paddling: boolean) {
    const flatOut = !this.surfing && paddling && this.vel.distanceTo(this.flow) >= TUNING.runUpSpeed * TUNING.topSpeed
      && Math.abs(THREE.MathUtils.radToDeg(this.turnRate)) < TUNING.runUpTurn;
    this.release = 0;
    this.offPace = flatOut ? 0 : this.offPace + dt;
    if (flatOut) this.runUp = Math.min(1, this.runUp + dt / TUNING.runUpTime);
    else if (this.offPace > TUNING.runUpGrace || !paddling
      || Math.abs(THREE.MathUtils.radToDeg(this.turnRate)) > 2 * TUNING.runUpTurn) this.letGoOfBowWave();
  }

  /**
   * Catch, ride and drop off a big wave. The wave rolls the way its water flows; its front face is where
   * the water gets lower ahead. Riding, the duck goes along the wave at the wave's speed and across it the
   * way its beak points.
   */
  private surf(dt: number, fwd: THREE.Vector2, waveFlow: THREE.Vector2, paddling: boolean, height: number, slopeX: number, slopeY: number) {
    this.caught = false;
    const t = TUNING, flowSpeed = waveFlow.length();
    this.surfBlocked = Math.max(0, this.surfBlocked - dt);
    if (!(flowSpeed >= t.surfFlow)) { this.surfing = false; return; }
    const dir = waveFlow.clone().divideScalar(flowSpeed);
    const facing = fwd.dot(dir);
    const front = slopeX * dir.x + slopeY * dir.y < 0;
    if (!this.surfing) {
      if (!(this.surfBlocked === 0 && paddling && front && height >= t.surfCatch && facing >= Math.cos(THREE.MathUtils.degToRad(t.surfAngle))
        && this.vel.dot(dir) >= t.surfSpeedMin * t.topSpeed)) return;
      this.surfing = this.caught = true;
      this.onBack = 0;
      this.runUp = 0; // the water heaped at the beak joins the wave
      this.squeakNow(); // a happy squeak
    }
    this.onBack = front ? 0 : this.onBack + dt;
    if (height < t.surfDrop || facing < 0 || this.onBack > t.surfGrace) { this.surfing = false; return; }
    const along = THREE.MathUtils.clamp(t.surfSpeed + t.surfHold * (height - t.surfSeat), 0.7 * t.surfSpeed, 1.15 * t.surfSpeed);
    const across = fwd.x * -dir.y + fwd.y * dir.x; // sin of the angle from the wave
    const cross = THREE.MathUtils.clamp((along * across) / Math.max(facing, 1e-3), -0.75 * t.topSpeed, 0.75 * t.topSpeed);
    this.vel.set(dir.x * along - dir.y * cross, dir.y * along + dir.x * cross);
    this.resting = false;
    this.stillFor = 0;
  }

  /** Thrown clear of the water: it's no longer resting on it, so it keeps its own speed when it comes down. */
  leaveWater() { this.resting = this.surfing = false; }

  /** Slow the duck's speed through the water by `keep` (0..1); with no flow this simply slows it. */
  private dragTowardsFlow(keep: number) {
    this.vel.sub(this.flow).multiplyScalar(keep).add(this.flow);
  }

  /** True once the duck has stopped and been left alone for a moment: what NPCs check for "frozen". */
  get isStill() { return this.stillFor >= TUNING.stillAfter; }

  /** Stay inside the tub, bouncing softly off the sides. */
  private keepInside() {
    const b = this.bounds;
    for (const [axis, lo, hi] of [["x", b.minX + EDGE_PAD, b.maxX - EDGE_PAD], ["y", b.minY + EDGE_PAD, b.maxY - EDGE_PAD]] as const) {
      if (!(this.pos[axis] >= lo)) { this.pos[axis] = lo; this.hitSide(axis, 1); }
      if (this.pos[axis] > hi) { this.pos[axis] = hi; this.hitSide(axis, -1); }
    }
  }

  /** The water heaped at the beak keeps moving when the duck stops pushing it (or fizzles out if small). */
  private letGoOfBowWave() {
    // It rolls on the way the duck was heading (a run-up is a straight line, so the beak points along it)
    if (this.runUp >= TUNING.runUpMin) { this.release = this.runUp; this.releaseHeading = this.heading; }
    this.runUp = 0;
  }

  /** Slow the duck as it closes in on a side, so it eases into it rather than stopping dead. */
  private cushionSides(dt: number) {
    const b = this.bounds, c = TUNING.cushion;
    for (const [axis, lo, hi] of [["x", b.minX + EDGE_PAD, b.maxX - EDGE_PAD], ["y", b.minY + EDGE_PAD, b.maxY - EDGE_PAD]] as const) {
      const p = this.pos[axis], v = this.vel[axis];
      const gap = v > 0 ? hi - p : v < 0 ? p - lo : Infinity;
      if (!(gap < c)) continue;
      const squeeze = 1 - Math.max(0, gap) / c; // 0 at the edge of the cushion, 1 at the side
      this.vel[axis] = v * Math.exp(-TUNING.cushionDrag * squeeze * dt);
    }
  }

  /** Bounce softly off a side, remembering how hard it was for the squash animation. */
  private hitSide(axis: "x" | "y", away: 1 | -1) {
    const into = -away * this.vel[axis];
    // Hitting a side stops the duck and lets its bow wave go. Drifting into it with the water is no bump.
    if (this.surfing) { this.surfing = false; this.surfBlocked = TUNING.surfGrace * 3; } // a side ends the ride
    if (into > 0 && !this.resting) {
      const hit = Math.min(1, into / TUNING.topSpeed);
      this.bump = Math.max(this.bump, hit);
      if (!this.hit || hit > this.hit.strength) this.hit = { axis, away, along: axis === "x" ? this.pos.y : this.pos.x, strength: hit };
      if (hit >= TUNING.runUpHit && this.release === 0) this.letGoOfBowWave();
    }
    this.vel[axis] = away * Math.abs(this.vel[axis]) * TUNING.bounce;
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
    this.swirl.set(0, 0);
    this.coast.set(0, 0);
    this.runUp = this.release = this.offPace = this.onBack = 0;
    this.surfing = this.caught = false;
    this.surfBlocked = 0;
    this.hit = null;
    this.strokePhase = 0;
    if (headingDeg !== undefined) this.heading = THREE.MathUtils.degToRad(headingDeg);
    this.keepInside();
  }

  state(): DuckState {
    return {
      x: this.pos.x, y: this.pos.y, vx: this.vel.x, vy: this.vel.y, speed: this.vel.length(),
      heading: THREE.MathUtils.radToDeg(this.heading), squeak: this.squeak, paddle: this.paddle,
      bump: this.bump, turnRate: this.turnRate, still: this.isStill, runUp: this.runUp, surfing: this.surfing, flowX: this.flow.x, flowY: this.flow.y, t: this.t, keys: [...this.keys], stickX: this.stick.x, stickY: this.stick.y,
    };
  }
}
