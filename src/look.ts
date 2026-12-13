/**
 * Where an NPC's head should point to watch something, as plain maths so it can be unit-tested.
 *
 * Angles are in the character's own frame: yaw turns the face towards its left (+) or right (-),
 * pitch tips it down (+) or up (-). Characters face +Z in their local three.js space (Blender -Y).
 */
export interface LookLimits {
  /** Furthest the head (neck and head together) turns sideways, radians. */
  maxYaw: number;
  /** Furthest it tips down / up, radians. */
  maxDown: number;
  maxUp: number;
}

export const LOOK_LIMITS: LookLimits = { maxYaw: 1.2, maxDown: 0.55, maxUp: 0.4 };

/** Yaw and pitch from the head to a target, both given in the character's local frame. Clamped to the limits. */
export function lookAngles(
  head: { x: number; y: number; z: number },
  target: { x: number; y: number; z: number },
  limits: LookLimits = LOOK_LIMITS,
): { yaw: number; pitch: number } {
  const dx = target.x - head.x, dy = target.y - head.y, dz = target.z - head.z;
  const flat = Math.hypot(dx, dz);
  if (flat + Math.abs(dy) < 1e-6) return { yaw: 0, pitch: 0 };
  let yaw = Math.atan2(dx, dz);
  let pitch = Math.atan2(-dy, flat);
  // Behind the character: turn as far as the neck allows on that side, rather than snapping across
  yaw = Math.max(-limits.maxYaw, Math.min(limits.maxYaw, yaw));
  pitch = Math.max(-limits.maxUp, Math.min(limits.maxDown, pitch));
  return { yaw, pitch };
}

/** Move `current` towards `target` like a soft spring: covers about 63% of the gap every `time` seconds. */
export function approach(current: number, target: number, time: number, dt: number): number {
  if (time <= 0) return target;
  return target + (current - target) * Math.exp(-dt / time);
}

/**
 * Animation time for a clip shown "on twos" (held drawings, like stop-motion): the clock only moves
 * in whole steps of `step` seconds. With step 0 it runs smoothly.
 */
export function steppedTime(t: number, step: number): number {
  if (step <= 0) return t;
  return Math.floor(t / step + 1e-9) * step;
}
