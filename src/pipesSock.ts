/**
 * The loose sock in the pipes chamber (rising water): it floats on the chamber's water, the duck shoves it about,
 * the walls' eddies turn it back out of corners, and the outflow draws it into the outfall's mouth, where it plugs
 * the outfall and the chamber fills. The level decides when it's pushed, when it drifts and when it pops back out.
 *
 * Plain code on a fixed step (no drawing). Positions are Blender axes (x, y), in units of 10 cm.
 */
import * as THREE from "three";
import { CHAMBER, OUTFALL, PIPES, SOCK_START } from "./pipes";

export class LooseSock {
  readonly pos = new THREE.Vector2(SOCK_START.x, SOCK_START.y);
  readonly vel = new THREE.Vector2();
  plugged = false;
  /** Seconds it has plugged the outfall. */
  held = 0;
  /** Seconds before the outflow can draw it back in after it pops out. */
  cool = 0;

  /** The duck (at `duckPos`, moving at `duckVel`) shoves it along; then it drifts. Returns true if it plugs the outfall. */
  push(duckPos: THREE.Vector2, duckVel: THREE.Vector2, dt: number): boolean {
    if (this.plugged) return false;
    const gap = this.pos.clone().sub(duckPos);
    const d = gap.length();
    if (d < PIPES.sockReach && d > 1e-6) {
      const n = gap.divideScalar(d);
      this.pos.copy(duckPos).addScaledVector(n, PIPES.sockReach);
      const shove = duckVel.dot(n) * PIPES.sockPush;
      const now = this.vel.dot(n);
      if (shove > now) this.vel.addScaledVector(n, shove - now);
    }
    return this.drift(dt);
  }

  /** Drift on the chamber's water for `dt` seconds. Returns true if it plugs the outfall's mouth. */
  drift(dt: number): boolean {
    const c = CHAMBER, pad = 0.55;
    // The water running out of the chamber draws a nearby sock into the outfall's mouth
    const toMouth = new THREE.Vector2(c.maxX - 0.3, OUTFALL.y).sub(this.pos);
    const d = toMouth.length();
    this.cool = Math.max(0, this.cool - dt);
    if (this.cool === 0 && d < PIPES.sockPullReach && d > 1e-6) this.vel.addScaledVector(toMouth, (PIPES.sockPull * dt) / d);
    else {
      // Off the walls, except the east wall either side of the outfall's mouth, where a sock is slid along into it
      const e = PIPES.sockEddy, push = PIPES.sockEddyPush * dt;
      const off = (gap: number) => Math.max(0, 1 - gap / e) * push;
      const byMouth = Math.abs(this.pos.y - OUTFALL.y) < OUTFALL.halfWidth + PIPES.sockPullReach;
      this.vel.x += off(this.pos.x - c.minX) - (byMouth ? 0 : off(c.maxX - this.pos.x));
      this.vel.y += off(this.pos.y - c.minY) - off(c.maxY - this.pos.y);
    }
    this.vel.multiplyScalar(Math.exp(-PIPES.sockDrag * dt));
    this.pos.addScaledVector(this.vel, dt);
    if (this.cool === 0 && this.pos.x >= c.maxX - pad && Math.abs(this.pos.y - OUTFALL.y) <= OUTFALL.halfWidth) {
      this.plugged = true;
      this.held = 0;
      this.pos.set(c.maxX - 0.3, OUTFALL.y);
      this.vel.set(0, 0);
      return true;
    }
    for (const [axis, lo, hi] of [["x", c.minX + pad, c.maxX - pad], ["y", c.minY + pad, c.maxY - pad]] as const) {
      if (this.pos[axis] < lo) { this.pos[axis] = lo; this.vel[axis] *= -0.3; }
      if (this.pos[axis] > hi) { this.pos[axis] = hi; this.vel[axis] *= -0.3; }
    }
    return false;
  }

  /** Set it just inside the outfall's mouth and let it drift in (for tests). Returns true if it plugs the outfall. */
  plugOutfall(): boolean {
    this.pos.set(CHAMBER.maxX - 0.4, OUTFALL.y);
    this.vel.set(0, 0);
    this.cool = 0;
    return this.drift(0);
  }

  /** It pops back out of the outfall's mouth, and the outflow leaves it alone for a few seconds. */
  unplug() {
    if (!this.plugged) return;
    this.plugged = false;
    this.pos.set(CHAMBER.maxX - 1.2, OUTFALL.y);
    this.vel.set(-2.5, 0);
    this.cool = 4;
  }

  /** Back where it lay at the start, unplugged. */
  reset() {
    this.plugged = false;
    this.cool = 0;
    this.pos.set(SOCK_START.x, SOCK_START.y);
    this.vel.set(0, 0);
  }
}
