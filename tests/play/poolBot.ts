/** Plays the swimming pool's games by looking at the state, for the unit tests and the play tests alike. */
import type { PoolState } from "../../src/pool";

/** The arrow keys that paddle closest to a direction ("up" on the screen is +y). */
export function keysTo(dx: number, dy: number): string[] {
  const l = Math.hypot(dx, dy) || 1, x = dx / l, y = dy / l;
  return [...(x > 0.38 ? ["ArrowRight"] : x < -0.38 ? ["ArrowLeft"] : []), ...(y > 0.38 ? ["ArrowUp"] : y < -0.38 ? ["ArrowDown"] : [])];
}

/** Feeding the plughole at `hole`: get behind the nearest toy that isn't caught yet, and shove it over. */
export function feedKeys(s: PoolState, hole: { x: number; y: number }): string[] {
  const far = (o: { x: number; y: number }) => Math.hypot(o.x - hole.x, o.y - hole.y);
  if (s.red <= 0) return keysTo(hole.x - s.x, hole.y - s.y);
  const toy = s.toys.filter((k) => k.state === "afloat" && far(k) > 8).sort((p, q) => Math.hypot(p.x - s.x, p.y - s.y) + far(p) - Math.hypot(q.x - s.x, q.y - s.y) - far(q))[0];
  if (!toy) return far(s) < 8 ? keysTo(s.x - hole.x, s.y - hole.y) : [];
  const out = far(toy), nx = (toy.x - hole.x) / out, ny = (toy.y - hole.y) / out, dx = s.x - toy.x, dy = s.y - toy.y;
  const behind = dx * nx + dy * ny, side = dx * -ny + dy * nx;
  if (behind > 0.6 && Math.abs(side) < 0.9) return keysTo(toy.x - nx * 2 - s.x, toy.y - ny * 2 - s.y);
  // Round the toy first, not through it
  const round = behind < 0.6 ? (Math.sign(side) || 1) * (toy.r + 1.6) : 0;
  return keysTo(toy.x + nx * (toy.r + 1.3) - ny * round - s.x, toy.y + ny * (toy.r + 1.3) + nx * round - s.y);
}

/** On the slingshot: is this the moment to let go? */
export const letGoNow = (s: PoolState, wound = 0.95, within = 0.12) => s.wind >= wound && Math.abs(s.aimOff) < within;

/** Rounding up the ducklings: swim to where the nearest one still whirling will be in a moment. With the plug in, go and pull it. */
export function roundUpKeys(s: PoolState, plug: { x: number; y: number }): string[] {
  if (s.green <= 0) return keysTo(plug.x - s.x, plug.y - s.y);
  const spots = s.ducklings.filter((k) => k.state === "whirling").map((k) => {
    const dx = k.x - plug.x, dy = k.y - plug.y, r = Math.hypot(dx, dy), ahead = Math.min(1, Math.hypot(k.x - s.x, k.y - s.y) / 6) * (3.9 / Math.max(r, 1.4)), a = Math.atan2(dy, dx) + ahead;
    return { x: plug.x + r * Math.cos(a), y: plug.y + r * Math.sin(a) };
  }).sort((p, q) => Math.hypot(p.x - s.x, p.y - s.y) - Math.hypot(q.x - s.x, q.y - s.y));
  return spots.length ? keysTo(spots[0].x - s.x, spots[0].y - s.y) : keysTo(s.x - plug.x, s.y - plug.y);
}
