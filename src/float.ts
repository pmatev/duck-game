/**
 * How the duck sits in the water: a springy bob and nose pitch that react to paddling, stopping,
 * bumps and squeaks. Plain logic, so tests can inspect it; main.ts draws it, and the bob's spring
 * pushes the water in water.ts.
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
  bumpKick: 1.6,
  squeakKick: 0.35,
  /** Most the duck tips (degrees) to lie along a big wave's slope. */
  maxWaveTilt: 18,
  /**
   * The duck rides big waves through a spring (natural frequency rad/s, damping ratio) and turns to
   * their slope over swellTiltFollow seconds, so it rides up and over them rather than snapping.
   */
  swellFreq: 12,
  swellDamping: 0.8,
  swellTiltFollow: 0.15,
  /**
   * Ripples under the hull (its own bow wave, wake and reflections) move only millimetres, so their
   * effect is exaggerated to read on screen: lift and tilt multipliers, and how quickly (s) the duck follows them.
   */
  rippleLift: 4,
  rippleTilt: 1.5,
  rippleFollow: 0.08,
};

export class Float {
  /** Nose-down pitch in degrees (negative = nose up). */
  pitch = 0;
  private pitchVel = 0;
  /** Spring height offset (units), on top of the resting bob. */
  heave = 0;
  /** Vertical speed of the spring (units/s). */
  heaveVel = 0;
  t = 0;
  private readonly lastVel = new THREE.Vector2();
  private lastBump = 0;
  private lastSqueak = 0;

  /** Big wave under the duck: its height (units), and its slope along the beak and towards the left side. */
  private swell = { height: 0, along: 0, side: 0 };
  private swellTarget = { height: 0, along: 0, side: 0 };
  private swellVel = 0;
  /** Ripples under the hull, as the duck currently follows them (units, smoothed). */
  readonly ripple = { height: 0, along: 0, side: 0 };
  private rippleTarget = { height: 0, along: 0, side: 0 };

  /** How far the water under the duck lifts it (units): big waves plus its exaggerated ripples. */
  get waveHeight() { return this.swell.height + FLOAT.rippleLift * this.ripple.height; }
  /** Tilt to lie along the water (degrees): nose-down positive (water rising ahead tips the nose up), and left side up. */
  get wavePitch() { return -tilt(this.swell.along + FLOAT.rippleTilt * this.ripple.along); }
  get waveRoll() { return tilt(this.swell.side + FLOAT.rippleTilt * this.ripple.side); }

  /** Height above the resting waterline: resting bob, springy heave and the water it is sitting on. */
  get height() { return Math.sin(this.t * FLOAT.bobSpeed) * FLOAT.bobHeight * this.calm + this.heave + this.waveHeight; }

  /**
   * Sit on the water: rise with big waves and tip to lie along their slope (`heading` in radians), and
   * ride the ripples under the hull (`ripple`: their rise and slope along the beak and to the left).
   */
  ride(wave: { height: number; slopeX: number; slopeY: number }, heading: number, ripple?: { height: number; along: number; side: number }) {
    const fx = Math.cos(heading), fy = Math.sin(heading);
    this.swellTarget.height = wave.height;
    this.swellTarget.along = wave.slopeX * fx + wave.slopeY * fy;
    this.swellTarget.side = wave.slopeX * -fy + wave.slopeY * fx;
    if (ripple) Object.assign(this.rippleTarget, ripple);
  }
  /** 0..1, how settled the water is: 1 when frozen still, so the bob halves. */
  calm = 1;

  update(dt: number, vel: THREE.Vector2, heading: number, bump: number, squeak: number, still: boolean) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.05); // long gaps (a hidden tab) would fling the springs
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
    [this.swell.height, this.swellVel] = spring(this.swell.height, this.swellVel, this.swellTarget.height, f.swellFreq, f.swellDamping, dt);
    const ks = 1 - Math.exp(-dt / f.swellTiltFollow);
    this.swell.along += (this.swellTarget.along - this.swell.along) * ks;
    this.swell.side += (this.swellTarget.side - this.swell.side) * ks;
    const k = 1 - Math.exp(-dt / FLOAT.rippleFollow);
    for (const key of ["height", "along", "side"] as const) this.ripple[key] += (this.rippleTarget[key] - this.ripple[key]) * k;
  }

  reset() {
    this.pitch = this.pitchVel = this.heave = this.heaveVel = 0;
    for (const o of [this.swell, this.swellTarget, this.ripple, this.rippleTarget]) o.height = o.along = o.side = 0;
    this.swellVel = 0;
    this.lastVel.set(0, 0);
    this.lastBump = this.lastSqueak = 0;
  }
}

/** Degrees of tilt for a slope, capped. */
function tilt(slope: number) {
  return THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.atan(slope)), -FLOAT.maxWaveTilt, FLOAT.maxWaveTilt);
}

/** One step of a damped spring toward `target` (semi-implicit Euler, stable at game frame rates). */
export function spring(x: number, v: number, target: number, freq: number, damping: number, dt: number): [number, number] {
  const a = -freq * freq * (x - target) - 2 * damping * freq * v;
  v += a * dt;
  x += v * dt;
  return [x, v];
}
