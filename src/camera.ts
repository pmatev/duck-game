/**
 * The follow camera: keeps one fixed three-quarter angle (the player never rotates it) and glides
 * after the duck. Plain logic in Blender's ground plane so tests can inspect it; main.ts turns the
 * focus point into a three.js camera position.
 *
 * - Dead zone: small moves inside a circle around the focus point don't move the camera at all.
 * - Look-ahead: the frame leans a little in the direction the duck is moving.
 * - Smoothing: the focus eases toward its goal, so starts and stops never snap.
 */
import * as THREE from "three";

export interface FollowTuning {
  /** Radius (Blender units) the duck can move around the focus before the camera follows. */
  deadZone: number;
  /** How far ahead to look, in seconds of the duck's current velocity. */
  leadTime: number;
  /** Most the look-ahead may shift the frame, in Blender units. */
  maxLead: number;
  /** Time constant (s) for the look-ahead to build up and fade. */
  leadEase: number;
  /** Time constant (s) for the focus to catch up with its goal. */
  followEase: number;
}

export const FOLLOW: FollowTuning = { deadZone: 0.35, leadTime: 0.45, maxLead: 0.8, leadEase: 0.6, followEase: 0.35 };

/**
 * How far the camera sits from the duck, as a share of the original wide shot of the old, smaller tub
 * (about 1.4 m from the water at the real-world scale, so a good stretch of the bath is in view).
 */
export const CAMERA_DISTANCE = 1.0;

export interface CameraState { focusX: number; focusY: number; leadX: number; leadY: number }

export class FollowCam {
  /** The point on the water the camera looks at, Blender xy. */
  readonly focus: THREE.Vector2;
  /** Current look-ahead offset, Blender xy. */
  readonly lead = new THREE.Vector2();
  private readonly goal = new THREE.Vector2();
  private readonly tmp = new THREE.Vector2();

  constructor(start: THREE.Vector2, readonly tuning: FollowTuning = FOLLOW) {
    this.focus = start.clone();
  }

  /** `reach` scales the look-ahead cap: above 1 to see further ahead (when surfing). */
  update(dt: number, pos: THREE.Vector2, vel: THREE.Vector2, reach = 1) {
    if (!(dt > 0)) return;
    const t = this.tuning;

    // Look-ahead eases toward where the duck is heading, capped so the duck never leaves the frame
    this.tmp.copy(vel).multiplyScalar(t.leadTime);
    if (this.tmp.length() > t.maxLead * reach) this.tmp.setLength(t.maxLead * reach);
    this.lead.lerp(this.tmp, 1 - Math.exp(-dt / t.leadEase));

    // Dead zone: only chase the part of the goal that lies outside the circle around the focus
    this.goal.copy(pos).add(this.lead);
    this.tmp.copy(this.goal).sub(this.focus);
    const dist = this.tmp.length();
    if (dist <= t.deadZone) return;
    this.tmp.setLength(dist - t.deadZone);
    this.focus.addScaledVector(this.tmp, 1 - Math.exp(-dt / t.followEase));
  }

  /** Jump straight to the duck (after a teleport or a respawn). */
  snap(pos: THREE.Vector2) {
    this.focus.copy(pos);
    this.lead.set(0, 0);
  }

  state(): CameraState {
    return { focusX: this.focus.x, focusY: this.focus.y, leadX: this.lead.x, leadY: this.lead.y };
  }
}
