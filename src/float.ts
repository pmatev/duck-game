/**
 * How the duck sits in the water: a springy bob and nose pitch that react to paddling, stopping,
 * bumps and squeaks, plus the ripple rings it leaves behind. Plain logic, so tests can inspect it;
 * main.ts draws it.
 */
import * as THREE from "three";

export const FLOAT = {
  /** Resting bob: height (units) and speed (radians per second). */
  bobHeight: 0.02,
  bobSpeed: 2.1,
  /** Springs: natural frequency (rad/s) and damping ratio (lower = wobblier). */
  pitchFreq: 7,
  pitchDamping: 0.35,
  heaveFreq: 9,
  heaveDamping: 0.3,
  /** Degrees of nose-down pitch per unit/s² of forward acceleration (negative when slowing = rocks back). */
  pitchPerAccel: 2.2,
  maxPitch: 10,
  /** Downward kick (units/s) from a full-strength bump and from a squeak. */
  bumpKick: 0.9,
  squeakKick: 0.35,
  /** Ripples: one every this many units travelled, how long each lasts, and how big it grows. */
  rippleSpacing: 0.45,
  rippleLife: 1.4,
  rippleSize: 0.9,
  maxRipples: 16,
};

export interface Ripple { x: number; y: number; age: number; strength: number }

export class Float {
  /** Nose-down pitch in degrees (negative = nose up). */
  pitch = 0;
  private pitchVel = 0;
  /** Spring height offset (units), on top of the resting bob. */
  heave = 0;
  /** Vertical speed of the spring (units/s). */
  heaveVel = 0;
  t = 0;
  readonly ripples: Ripple[] = [];
  private travelled = 0;
  private readonly lastVel = new THREE.Vector2();
  private lastBump = 0;
  private lastSqueak = 0;

  /** Height above the resting waterline, resting bob included. */
  get height() { return Math.sin(this.t * FLOAT.bobSpeed) * FLOAT.bobHeight * this.calm + this.heave; }
  /** 0..1, how settled the water is: 1 when frozen still, so the bob halves. */
  calm = 1;

  update(dt: number, pos: THREE.Vector2, vel: THREE.Vector2, heading: number, bump: number, squeak: number, still: boolean) {
    if (!(dt > 0)) return;
    this.t += dt;
    const f = FLOAT;

    // Nose pitch follows forward acceleration through a wobbly spring
    const accel = (vel.x - this.lastVel.x) * Math.cos(heading) / dt + (vel.y - this.lastVel.y) * Math.sin(heading) / dt;
    this.lastVel.copy(vel);
    const target = THREE.MathUtils.clamp(accel * f.pitchPerAccel, -f.maxPitch, f.maxPitch);
    [this.pitch, this.pitchVel] = spring(this.pitch, this.pitchVel, target, f.pitchFreq, f.pitchDamping, dt);

    // A new bump or squeak pushes the duck down; the spring bobs it back up
    const bumped = bump > this.lastBump + 1e-6;
    if (bumped) this.heaveVel -= f.bumpKick * bump;
    if (squeak > this.lastSqueak + 1e-6) this.heaveVel -= f.squeakKick;
    this.lastBump = bump;
    this.lastSqueak = squeak;
    [this.heave, this.heaveVel] = spring(this.heave, this.heaveVel, 0, f.heaveFreq, f.heaveDamping, dt);

    this.calm += ((still ? 0.5 : 1) - this.calm) * (1 - Math.exp(-dt * 3));

    // Ripples: drop one every so often while moving, and one for each bump
    for (const r of this.ripples) r.age += dt;
    while (this.ripples.length && this.ripples[0].age >= f.rippleLife) this.ripples.shift();
    this.travelled += vel.length() * dt;
    if (this.travelled >= f.rippleSpacing) {
      this.travelled = 0;
      this.addRipple(pos, Math.min(1, vel.length() / 2));
    }
    if (bumped) this.addRipple(pos, bump);
  }

  private addRipple(pos: THREE.Vector2, strength: number) {
    this.ripples.push({ x: pos.x, y: pos.y, age: 0, strength });
    if (this.ripples.length > FLOAT.maxRipples) this.ripples.shift();
  }

  reset() {
    this.pitch = this.pitchVel = this.heave = this.heaveVel = 0;
    this.lastVel.set(0, 0);
    this.lastBump = this.lastSqueak = 0;
    this.ripples.length = 0;
    this.travelled = 0;
  }
}

/** One step of a damped spring toward `target` (semi-implicit Euler, stable at game frame rates). */
export function spring(x: number, v: number, target: number, freq: number, damping: number, dt: number): [number, number] {
  const a = -freq * freq * (x - target) - 2 * damping * freq * v;
  v += a * dt;
  x += v * dt;
  return [x, v];
}
