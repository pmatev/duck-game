import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { DuckSim, TUNING } from "../../src/sim";
import { WAVES, Waves } from "../../src/waves";

// The real tub's water, and a duck whose "up" paddles towards +x
const TUB = { minX: -7.9, maxX: 7.9, minY: -3.15, maxY: 3.15 };
const DT = 1 / 60;

/** A full-size wave rolling towards +x from the left end, with a duck at x facing `heading` degrees. */
function setup(x: number, heading: number) {
  const w = new Waves(TUB);
  const s = new DuckSim(TUB, new THREE.Vector2(1, 0), new THREE.Vector2(x, 0), heading);
  w.launch(-6.5, 0, 0, 1);
  return { w, s };
}
/** Step duck and water together as the game does; `each` can change keys and records. */
function play(w: Waves, s: DuckSim, seconds: number, each?: (t: number) => void) {
  for (let i = 1; i <= Math.round(seconds * 60); i++) {
    s.step(DT, w.sample(s.pos.x, s.pos.y));
    w.update(DT);
    each?.(i * DT);
  }
}

describe("Surfing", () => {
  it("the surf speed is the wave's speed", () => {
    expect(TUNING.surfSpeed).toBe(WAVES.speed);
  });

  it("paddling ahead of a wave catches it, and it carries the duck faster than it can paddle", () => {
    const { w, s } = setup(-3, 0);
    s.keyDown("ArrowUp");
    let caughtAt = -1, fastest = 0, squeaked = false;
    play(w, s, 3, (t) => {
      if (s.caught && caughtAt < 0) { caughtAt = t; squeaked = s.squeak > 0.9; }
      if (s.surfing) fastest = Math.max(fastest, s.vel.x);
    });
    expect(caughtAt).toBeGreaterThan(0);
    expect(squeaked).toBe(true);
    expect(fastest).toBeGreaterThan(TUNING.topSpeed * 1.3);
  });

  it("letting go keeps the duck riding", () => {
    const { w, s } = setup(-3, 0);
    s.keyDown("ArrowUp");
    let rode = 0;
    play(w, s, 4, () => {
      if (s.caught) s.keyUp("ArrowUp");
      if (s.surfing && s.keys.size === 0) rode += DT;
    });
    expect(rode).toBeGreaterThan(1);
  });

  it("a duck facing into the wave or sitting still doesn't catch it", () => {
    const into = setup(-3, 180);
    into.s.keyDown("ArrowDown");
    let caught = false;
    play(into.w, into.s, 3, () => { caught ||= into.s.caught; });
    const still = setup(-3, 0);
    play(still.w, still.s, 3, () => { caught ||= still.s.caught; });
    expect(caught).toBe(false);
  });

  it("turning round drops the duck off the back", () => {
    const { w, s } = setup(-3, 0);
    s.keyDown("ArrowUp");
    let turnedAt = -1;
    play(w, s, 3.5, (t) => {
      if (s.caught && turnedAt < 0) { turnedAt = t; s.keyUp("ArrowUp"); s.keyDown("ArrowDown"); }
    });
    expect(turnedAt).toBeGreaterThan(0);
    expect(s.surfing).toBe(false);
  });

  it("steering into a side ends the ride once, without re-catching against the side", () => {
    const { w, s } = setup(-3, 1);
    s.keyDown("ArrowUp"); // paddle with the wave until it catches, then angle across the face into the long side
    let catches = 0;
    play(w, s, 4, () => { if (s.caught) { catches++; s.keyDown("ArrowLeft"); } });
    expect(catches).toBe(1);
  });
});
