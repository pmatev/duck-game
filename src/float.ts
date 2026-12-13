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
  bumpKick: 0.9,
  squeakKick: 0.35,
  /** Most the duck tips (degrees) to lie along a big wave's slope. */
  maxWaveTilt: 22,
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

  /** Big wave under the duck: its height (units), and the duck's tilt to lie along it (degrees; nose-down, left side up). */
  waveHeight = 0;
  wavePitch = 0;
  waveRoll = 0;

  /** Height above the resting waterline: resting bob, springy heave and any big wave it is riding. */
  get height() { return Math.sin(this.t * FLOAT.bobSpeed) * FLOAT.bobHeight * this.calm + this.heave + this.waveHeight; }

  /** Sit on a big wave: rise with it and tip to lie along its slope (`heading` in radians). */
  ride(wave: { height: number; slopeX: number; slopeY: number }, heading: number) {
    const fx = Math.cos(heading), fy = Math.sin(heading);
    const tilt = (slope: number) => THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.atan(slope)), -FLOAT.maxWaveTilt, FLOAT.maxWaveTilt);
    this.waveHeight = wave.height;
    this.wavePitch = -tilt(wave.slopeX * fx + wave.slopeY * fy); // water rising ahead tips the nose up
    this.waveRoll = tilt(wave.slopeX * -fy + wave.slopeY * fx); // water rising on the left lifts the left side
  }
  /** 0..1, how settled the water is: 1 when frozen still, so the bob halves. */
  calm = 1;

  update(dt: number, vel: THREE.Vector2, heading: number, bump: number, squeak: number, still: boolean) {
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
  }

  reset() {
    this.pitch = this.pitchVel = this.heave = this.heaveVel = 0;
    this.waveHeight = this.wavePitch = this.waveRoll = 0;
    this.lastVel.set(0, 0);
    this.lastBump = this.lastSqueak = 0;
  }
}

/** One step of a damped spring toward `target` (semi-implicit Euler, stable at game frame rates). */
export function spring(x: number, v: number, target: number, freq: number, damping: number, dt: number): [number, number] {
  const a = -freq * freq * (x - target) - 2 * damping * freq * v;
  v += a * dt;
  x += v * dt;
  return [x, v];
}
