/**
 * What gets in the way in the kitchen, up on the counter and down on the floor: posts, islands to hop up on, and the
 * sides that keep things in. Pushes the duck and the floating things (src/kitchen.ts) off them.
 */
import * as THREE from "three";
import { FLOOR, FLOOR_BOUNDS, FLOOR_POSTS } from "./kitchenFloor";
import { COUNTER_POSTS, ROOM } from "./kitchenMap";
import { BUBBLES, SCALES, SHELF } from "./kitchenToys";
import type { Bounds } from "./sim";

const clamp = THREE.MathUtils.clamp;

/** Most the board's side pushes something out in a step (units), so a duck slipping off its edge slides clear instead of jumping. */
const BOARD_EASE = 0.06;
/** ...and the same for the posts, for a duck that comes down on one. */
const POST_EASE = 0.15;

/** Round things in the way, up to their tops: the counter's, then the floor's. */
const POSTS = [
  ...COUNTER_POSTS, BUBBLES.bottle, { x: SCALES.standX, y: SCALES.y, r: SCALES.standR, top: 2.4 },
  ...FLOOR_POSTS.map((o) => ({ ...o, top: FLOOR.z + o.top })),
];
type Side = readonly [side: "minX" | "maxX" | "minY" | "maxY", x: number, y: number];
const WEST: Side = ["minX", -1, 0], EAST: Side = ["maxX", 1, 0], BACK: Side = ["maxY", 0, 1], FRONT: Side = ["minY", 0, -1];
/** Things to get up on, and the sides something caught inside them comes out by. The shelf only stops what is just under it. */
const ISLANDS: { minX: number; maxX: number; minY: number; maxY: number; top: number; under?: number; sides: readonly Side[] }[] = [
  { ...ROOM.board, sides: [WEST, EAST, BACK] }, // (its front is against the counter's lip)
  { ...ROOM.toaster, sides: [WEST, EAST, BACK, FRONT] },
  { ...ROOM.coffee, sides: [WEST, EAST, FRONT] },
  { ...FLOOR.bed, top: FLOOR.z + FLOOR.bed.top, sides: [WEST, EAST, BACK] },
  ...FLOOR.steps.map((o) => ({ ...o, top: FLOOR.z + o.top, sides: [WEST, EAST, BACK, FRONT] })),
  { ...SHELF, under: SHELF.top - SHELF.body, sides: [WEST, EAST, FRONT] },
];

/** Where toys float on the floor: clear of the counter's end, since anything short of ROOM.edgeX counts as up on it. */
export const FLOOR_TOYS: Bounds = { ...FLOOR_BOUNDS, minX: ROOM.edgeX };

/** Bounce something of radius `r` off the sides of a box. */
export function keepIn(pos: THREE.Vector2, vel: THREE.Vector2, r: number, b: Bounds) {
  for (const [axis, lo, hi] of [["x", b.minX + r, b.maxX - r], ["y", b.minY + r, b.maxY - r]] as const) {
    if (pos[axis] < lo) { pos[axis] = lo; vel[axis] = Math.abs(vel[axis]) * 0.3; }
    if (pos[axis] > hi) { pos[axis] = hi; vel[axis] = -Math.abs(vel[axis]) * 0.3; }
  }
}

/** Move something out along (nx, ny) by `depth`, stopping it going further in. Returns how fast it hit. */
function pushOff(pos: THREE.Vector2, vel: THREE.Vector2, nx: number, ny: number, depth: number) {
  pos.x += nx * depth;
  pos.y += ny * depth;
  const into = Math.max(0, -(vel.x * nx + vel.y * ny));
  vel.x += nx * into * 1.2;
  vel.y += ny * into * 1.2;
  return into;
}

/** Push something of radius `r` at height `z` off the posts. Returns how fast it hit. */
export function pushOffPosts(pos: THREE.Vector2, vel: THREE.Vector2, r: number, z: number) {
  let hit = 0;
  for (const j of POSTS) {
    if (z >= j.top) continue;
    const dx = pos.x - j.x, dy = pos.y - j.y, d = Math.hypot(dx, dy) || 1e-6;
    if (d < j.r + r) hit = Math.max(hit, pushOff(pos, vel, dx / d, dy / d, Math.min(j.r + r - d, POST_EASE)));
  }
  return hit;
}

/** Push something of radius `r` at height `z` off the sides of the islands it isn't above, and of the scales' low pan unless that is `panUp`. Returns how fast it hit. */
export function pushOffIslands(pos: THREE.Vector2, vel: THREE.Vector2, r: number, z: number, panUp: boolean) {
  let hit = 0;
  for (const b of ISLANDS) {
    if (z >= b.top - 0.02 || z < (b.under ?? -Infinity)) continue;
    const nx = pos.x - clamp(pos.x, b.minX, b.maxX), ny = pos.y - clamp(pos.y, b.minY, b.maxY), d = Math.hypot(nx, ny);
    if (d > 0 && d < r) hit = Math.max(hit, pushOff(pos, vel, nx / d, ny / d, Math.min(r - d, BOARD_EASE)));
    else if (d === 0) {
      // Right inside it: out by the nearest open side
      const deep = ([side]: Side) => (side === "minX" || side === "minY" ? pos[side === "minX" ? "x" : "y"] - b[side] : b[side] - pos[side === "maxX" ? "x" : "y"]);
      const side = b.sides.reduce((p, c) => (deep(c) < deep(p) ? c : p));
      hit = Math.max(hit, pushOff(pos, vel, side[1], side[2], Math.min(deep(side) + r, BOARD_EASE)));
    }
  }
  if (!panUp && z > -1 && z < SCALES.low - 0.02) {
    const dx = pos.x - SCALES.panX, dy = pos.y - SCALES.y, d = Math.hypot(dx, dy) || 1e-6, gap = SCALES.panR + r - d;
    if (gap > 0) hit = Math.max(hit, pushOff(pos, vel, dx / d, dy / d, Math.min(gap, BOARD_EASE)));
  }
  return hit;
}
