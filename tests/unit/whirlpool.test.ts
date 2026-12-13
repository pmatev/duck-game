import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { WHIRL, Whirlpool } from "../../src/whirlpool";
import { DuckSim, TUNING } from "../../src/sim";

const TUB = { minX: -7.9, maxX: 7.9, minY: -3.15, maxY: 3.15 };
const DT = 1 / 60;
const run = (w: Whirlpool, seconds: number) => { for (let i = 0; i < Math.round(seconds * 60); i++) w.step(DT); };

/** A duck (screen-up = +x) and a whirlpool already spinning, stepped together as the game does. */
function setup(x: number, y: number, heading: number) {
  const w = new Whirlpool(TUB);
  w.tug();
  run(w, WHIRL.ramp);
  const s = new DuckSim(TUB, new THREE.Vector2(1, 0), new THREE.Vector2(x, y), heading);
  const play = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      const f = w.flowAt(s.pos.x, s.pos.y);
      s.step(DT, { flowX: f.x, flowY: f.y, swirlX: f.x, swirlY: f.y, spin: w.spinAt(s.pos.x, s.pos.y) });
      w.step(DT);
      each?.();
    }
  };
  return { w, s, play };
}

describe("Whirlpool", () => {
  it("is calm with the plug in", () => {
    const w = new Whirlpool(TUB);
    run(w, 2);
    expect(w.plugOut).toBe(false);
    expect(w.flowAt(w.x + 1, 0)).toEqual({ x: 0, y: 0 });
  });

  it("pulling the plug swirls the water round it anticlockwise, a little inwards, then the plug pops back", () => {
    const w = new Whirlpool(TUB);
    expect(w.tug()).toBe(true);
    expect(w.tug()).toBe(false); // already out
    run(w, WHIRL.ramp);
    expect(w.level).toBeCloseTo(1, 6);
    const east = w.flowAt(w.x + WHIRL.core, 0); // east of the plug: anticlockwise means +y
    expect(east.y).toBeCloseTo(WHIRL.spin, 1);
    expect(east.x).toBeLessThan(0); // drawn inwards
    expect(-east.x / east.y).toBeCloseTo(WHIRL.pull, 2);
    expect(Math.hypot(w.flowAt(w.x + 2, 0).x, w.flowAt(w.x + 2, 0).y)).toBeLessThan(WHIRL.spin); // slower further out
    expect(w.flowAt(w.x - WHIRL.reach - 0.1, 0)).toEqual({ x: 0, y: 0 });
    run(w, WHIRL.duration);
    expect(w.plugOut).toBe(false);
    expect(w.level).toBe(0);
  });

  it("a firm bump on the far end by the chain tugs it; elsewhere or soft bumps don't", () => {
    const w = new Whirlpool(TUB);
    expect(w.bumped("x", 1, WHIRL.chainY, 1)).toBe(false); // the tap end
    expect(w.bumped("x", -1, -WHIRL.chainY, 1)).toBe(false); // the far end, other side
    expect(w.bumped("x", -1, WHIRL.chainY, WHIRL.tugHit / 2)).toBe(false); // too soft
    expect(w.bumped("x", -1, WHIRL.chainY + 0.4, 0.5)).toBe(true);
    expect(w.plugOut).toBe(true);
  });

  it("foam motes swirl round and are swallowed by the plug hole", () => {
    const w = new Whirlpool(TUB);
    w.tug();
    run(w, 6);
    expect(w.motes.length).toBeGreaterThan(15);
    for (const m of w.motes) expect(Math.hypot(m.x - w.x, m.y - w.y)).toBeGreaterThan(0.2);
    expect(w.motes.length).toBeLessThanOrEqual(WHIRL.maxMotes);
  });

  it("carries a frozen duck round and in, turning it as it goes, and it stays frozen", () => {
    const { w, s, play } = setup(0, 0, 0);
    s.teleport(w.x + 2, 0, 90);
    let angle = 0, last = Math.atan2(s.pos.y - w.y, s.pos.x - w.x), stillAll = true;
    const heading0 = s.heading;
    play(6, () => {
      const a = Math.atan2(s.pos.y - w.y, s.pos.x - w.x);
      angle += Math.atan2(Math.sin(a - last), Math.cos(a - last));
      last = a;
      if (s.t > 0.5) stillAll &&= s.isStill;
    });
    expect(angle).toBeGreaterThan(Math.PI); // at least half way round, anticlockwise
    expect(Math.hypot(s.pos.x - w.x, s.pos.y - w.y)).toBeLessThan(1.5); // drawn in
    expect(stillAll).toBe(true);
    expect(Math.abs(s.heading - heading0)).toBeGreaterThan(0.3); // turned round a bit
  });

  it("paddling straight out escapes", () => {
    const { w, s, play } = setup(0, 0, 0);
    s.teleport(w.x - 0.5, 0, 180);
    s.keyDown("ArrowDown"); // towards -x, away from the plug
    play(3);
    expect(Math.hypot(s.pos.x - w.x, s.pos.y - w.y)).toBeGreaterThan(WHIRL.reach);
  });

  it("slingshot: paddle round with the swirl and head off along it, and the duck shoots out faster than it paddles", () => {
    const fling = (swirl: boolean) => {
      const { w, s, play } = setup(0, 0, 0);
      if (!swirl) w.reset();
      s.teleport(w.x, 1.0, 180); // north of the plug, where the swirl runs towards -x
      s.keyDown("ArrowDown"); // paddle -x, with it, and straight on out
      let fastest = 0;
      play(2.5, () => { if (Math.hypot(s.pos.x - w.x, s.pos.y - w.y) > WHIRL.reach) fastest = Math.max(fastest, s.vel.length()); });
      return { fastest, x: s.pos.x };
    };
    const flung = fling(true), plain = fling(false);
    expect(flung.fastest).toBeGreaterThan(TUNING.topSpeed * 1.2);
    expect(flung.x).toBeLessThan(plain.x - 1); // and it got a good deal further
  });

  it("turning round inside the swirl gives no boost", () => {
    const { s, play } = setup(0, 0, 0);
    const w0 = new Whirlpool(TUB);
    s.teleport(w0.x, 1.0, 180);
    s.keyDown("ArrowDown");
    play(0.3);
    s.keyUp("ArrowDown");
    s.keyDown("ArrowUp"); // turn round against the swirl
    let most = 0;
    play(0.6, () => { most = Math.max(most, s.coast.length()); });
    expect(most).toBeLessThan(0.3);
  });
});

describe("whirlpool: the flush", () => {
  it("a duck sitting in the strong swirl's eye for gulpAfter seconds is gulped, once", () => {
    const w = new Whirlpool(TUB);
    w.tug();
    run(w, WHIRL.ramp);
    let gulps = 0;
    for (let i = 0; i < Math.round((WHIRL.gulpAfter + 1) * 60); i++) {
      w.step(DT);
      if (w.watchDuck(DT, w.x + 0.3, w.y)) gulps++;
    }
    expect(gulps).toBe(1);
    expect(w.gulped).toBeGreaterThan(0.9);
  });

  it("stepping out of the eye starts the count again, and no swirl means no gulp", () => {
    const w = new Whirlpool(TUB);
    w.tug();
    run(w, WHIRL.ramp);
    for (let i = 0; i < 60 * 3; i++) {
      w.step(DT);
      // In the eye for 1.5 s, out for a moment, in again
      const out = i % 90 > 85;
      w.watchDuck(DT, out ? w.x + 2 : w.x, w.y);
    }
    expect(w.gulped).toBe(-1);
    const calm = new Whirlpool(TUB);
    for (let i = 0; i < 60 * 3; i++) { calm.step(DT); calm.watchDuck(DT, calm.x, calm.y); }
    expect(calm.gulped).toBe(-1);
  });
});
