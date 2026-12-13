import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { DuckSim, EDGE_PAD, MAX_DT, TUNING } from "../../src/sim";

const bounds = { minX: -2, maxX: 2, minY: 2, maxY: 7 };
const make = () => new DuckSim(bounds, new THREE.Vector2(0, 1), new THREE.Vector2(0, 4.5), 90);
const run = (sim: DuckSim, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) sim.step(1 / 60);
};

describe("DuckSim", () => {
  it("drifts to a stop with no input", () => {
    const sim = make();
    sim.vel.set(1, 0);
    run(sim, 10);
    expect(sim.state().speed).toBeLessThan(0.01);
  });

  it("paddles forward when up is held", () => {
    const sim = make();
    sim.keyDown("ArrowUp");
    run(sim, 1);
    const s = sim.state();
    expect(s.y).toBeGreaterThan(4.5);
    expect(Math.abs(s.x)).toBeLessThan(1e-6);
    expect(s.paddle).toBe(1);
  });

  it("treats WASD like the arrow keys", () => {
    const a = make(), b = make();
    a.keyDown("ArrowRight");
    b.keyDown("KeyD");
    run(a, 1);
    run(b, 1);
    expect(b.state().x).toBeCloseTo(a.state().x, 10);
  });

  it("turns to face where it paddles", () => {
    const sim = make();
    sim.keyDown("ArrowLeft");
    run(sim, 2);
    expect(Math.abs(Math.abs(sim.state().heading) - 180)).toBeLessThan(2);
  });

  it("never leaves the tub, however long a key is held", () => {
    const sim = make();
    sim.keyDown("ArrowRight");
    sim.keyDown("ArrowUp");
    run(sim, 30);
    const s = sim.state();
    expect(s.x).toBeLessThanOrEqual(bounds.maxX - EDGE_PAD + 1e-9);
    expect(s.y).toBeLessThanOrEqual(bounds.maxY - EDGE_PAD + 1e-9);
  });

  it("clamps long frame gaps so the duck can't tunnel", () => {
    const sim = make();
    sim.step(5);
    expect(sim.state().t).toBeCloseTo(MAX_DT);
  });

  it("squeaks on space and the squeak fades", () => {
    const sim = make();
    sim.keyDown("Space");
    expect(sim.state().squeak).toBe(1);
    run(sim, 1);
    expect(sim.state().squeak).toBe(0);
  });

  it("forgets held keys when the window loses focus", () => {
    const sim = make();
    sim.keyDown("ArrowUp");
    sim.releaseAll();
    expect(sim.state().keys).toEqual([]);
  });

  it("teleports inside the tub and stops", () => {
    const sim = make();
    sim.vel.set(3, 3);
    sim.teleport(100, -100);
    const s = sim.state();
    expect(s.x).toBe(bounds.maxX - EDGE_PAD);
    expect(s.y).toBe(bounds.minY + EDGE_PAD);
    expect(s.speed).toBe(0);
  });
});

describe("DuckSim feel", () => {
  const speedAfter = (sim: DuckSim, s: number) => { run(sim, s); return sim.state().speed; };

  it("gets going quickly: most of top speed in half a second", () => {
    const sim = make();
    sim.keyDown("ArrowUp");
    expect(speedAfter(sim, 0.5)).toBeGreaterThan(0.6 * TUNING.topSpeed);
    expect(speedAfter(sim, 3)).toBeLessThan(TUNING.topSpeed * 1.15);
  });

  it("settles fast after letting go, then counts as still", () => {
    const sim = make();
    sim.keyDown("ArrowUp");
    run(sim, 1);
    sim.keyUp("ArrowUp");
    expect(speedAfter(sim, 0.4)).toBeLessThan(0.05);
    expect(sim.isStill).toBe(false);
    run(sim, 0.5);
    expect(sim.state().speed).toBe(0);
    expect(sim.isStill).toBe(true);
    expect(sim.state().still).toBe(true);
  });

  it("is never still while paddling", () => {
    const sim = make();
    sim.keyDown("ArrowLeft");
    for (let i = 0; i < 120; i++) { sim.step(1 / 60); expect(sim.isStill).toBe(false); }
  });

  it("goes where the beak points: no sliding sideways when turning", () => {
    const sim = make();
    sim.keyDown("ArrowUp");
    run(sim, 1);
    sim.keyUp("ArrowUp");
    sim.keyDown("ArrowRight");
    for (let i = 0; i < 40; i++) {
      sim.step(1 / 60);
      const h = new THREE.Vector2(Math.cos(sim.heading), Math.sin(sim.heading));
      const side = Math.abs(sim.vel.x * h.y - sim.vel.y * h.x);
      expect(side, `sideways speed at frame ${i}`).toBeLessThan(0.6);
    }
  });

  it("turns round on the spot before paddling backwards", () => {
    const sim = make();
    sim.keyDown("ArrowDown");
    run(sim, 0.15);
    expect(sim.state().y).toBeGreaterThan(4.5 - 0.03);
    run(sim, 0.6);
    expect(sim.state().y).toBeLessThan(4.3);
  });

  it("turns slower at speed than when still", () => {
    const still = make();
    still.keyDown("ArrowRight");
    still.step(1 / 60);
    const fast = make();
    fast.keyDown("ArrowUp");
    run(fast, 2);
    fast.keyUp("ArrowUp");
    fast.keyDown("ArrowRight");
    fast.step(1 / 60);
    expect(Math.abs(fast.turnRate)).toBeLessThan(Math.abs(still.turnRate));
  });

  it("paddles in strokes: speed surges about three times a second", () => {
    const open = new DuckSim({ minX: -100, maxX: 100, minY: -100, maxY: 100 }, new THREE.Vector2(0, 1), new THREE.Vector2(0, 0), 90);
    open.keyDown("ArrowUp");
    run(open, 2);
    let peaks = 0, rising = false;
    for (let i = 0; i < 60; i++) {
      const before = open.vel.length();
      open.step(1 / 60);
      const d = open.vel.length() - before;
      if (rising && d < 0) peaks++;
      rising = d > 0;
    }
    expect(peaks).toBeGreaterThanOrEqual(2);
    expect(peaks).toBeLessThanOrEqual(4);
  });

  it("remembers bumping a side, harder bumps more", () => {
    const soft = make(), hard = make();
    soft.teleport(bounds.maxX - EDGE_PAD - 0.001, 4.5, 0);
    soft.vel.set(0.4, 0);
    hard.teleport(bounds.maxX - EDGE_PAD - 0.001, 4.5, 0);
    hard.vel.set(2, 0);
    // One frame: both reach the side straight away (the bump fades within a third of a second)
    soft.step(1 / 60);
    hard.step(1 / 60);
    expect(hard.bump).toBeGreaterThan(soft.bump);
    expect(soft.bump).toBeGreaterThan(0);
    run(hard, 1);
    expect(hard.bump).toBe(0);
  });

  it("drifts along with moving water when it isn't paddling, and still counts as frozen", () => {
    const sim = make();
    const flow = { flowX: 0.5, flowY: 0 };
    for (let i = 0; i < 60; i++) sim.step(1 / 60, flow);
    const s = sim.state();
    expect(s.vx).toBeCloseTo(0.5, 6);
    expect(s.x).toBeGreaterThan(0.4);
    expect(s.flowX).toBe(0.5);
    expect(s.still).toBe(true);
  });

  it("paddles more slowly against moving water than with it", () => {
    const up = make(), down = make();
    up.keyDown("ArrowLeft");
    down.keyDown("ArrowRight");
    for (let i = 0; i < 36; i++) { up.step(1 / 60, { flowX: 0.5, flowY: 0 }); down.step(1 / 60, { flowX: 0.5, flowY: 0 }); }
    expect(-up.state().x).toBeLessThan(down.state().x - 0.3);
  });

  it("is not frozen while it paddles, even if the water holds it in place", () => {
    const sim = make();
    sim.keyDown("ArrowLeft");
    for (let i = 0; i < 120; i++) sim.step(1 / 60, { flowX: 2, flowY: 0 });
    expect(sim.state().still).toBe(false);
  });

  it("stays frozen while changing water carries it about, even against a side", () => {
    const sim = make();
    let alwaysStill = true;
    for (let i = 0; i < 300; i++) {
      // A swell sloshing back and forth, strong enough to push the duck into the sides
      sim.step(1 / 60, { flowX: 1.5 * Math.sin(i / 15), flowY: 0.8 * Math.cos(i / 9) });
      if (i > 30) alwaysStill &&= sim.isStill;
    }
    expect(alwaysStill).toBe(true);
    sim.keyDown("ArrowUp");
    sim.step(1 / 60);
    expect(sim.isStill).toBe(false);
  });

  it("remembers which kind of side it bumped", () => {
    const sim = make();
    sim.teleport(0, bounds.maxY - EDGE_PAD - 0.001, 90);
    sim.vel.set(0, 2);
    sim.step(1 / 60);
    expect(sim.hitAxis).toBe("y");
    sim.teleport(bounds.maxX - EDGE_PAD - 0.001, 4.5, 0);
    sim.vel.set(2, 0);
    sim.step(1 / 60);
    expect(sim.hitAxis).toBe("x");
  });

  it("builds a run-up while paddling flat out in a straight line, and loses it when it stops", () => {
    const sim = new DuckSim({ minX: -50, maxX: 50, minY: -5, maxY: 5 }, new THREE.Vector2(0, 1), new THREE.Vector2(-40, 0), 0);
    sim.keyDown("ArrowRight");
    run(sim, 1);
    const early = sim.runUp;
    run(sim, 3);
    expect(early).toBeGreaterThan(0);
    expect(early).toBeLessThan(0.5);
    expect(sim.runUp).toBe(1);
    sim.keyUp("ArrowRight");
    run(sim, TUNING.runUpFade + 0.1);
    expect(sim.runUp).toBe(0);
  });

  it("loses its run-up when it turns hard", () => {
    const sim = new DuckSim({ minX: -50, maxX: 50, minY: -50, maxY: 50 }, new THREE.Vector2(0, 1), new THREE.Vector2(-40, 0), 0);
    sim.keyDown("ArrowRight");
    run(sim, 3);
    const charged = sim.runUp;
    sim.keyUp("ArrowRight");
    sim.keyDown("ArrowUp");
    run(sim, 0.3);
    expect(sim.runUp).toBeLessThan(charged - 0.3);
  });

  it("remembers the run-up it hit a side with, and starts again from nothing", () => {
    const sim = new DuckSim({ minX: -2, maxX: 12, minY: -2, maxY: 2 }, new THREE.Vector2(0, 1), new THREE.Vector2(-1, 0), 0);
    sim.keyDown("ArrowRight");
    let hit = 0;
    for (let i = 0; i < 600 && !hit; i++) { sim.step(1 / 60); if (sim.bump > 0) hit = sim.hitRunUp; }
    expect(hit).toBeGreaterThan(0.9);
    expect(sim.runUp).toBe(0);
  });

  it("keeps its run-up when it only grazes a side", () => {
    const sim = new DuckSim({ minX: -50, maxX: 50, minY: -2, maxY: 2 }, new THREE.Vector2(0, 1), new THREE.Vector2(-40, 2 - EDGE_PAD), 0);
    sim.keyDown("ArrowRight");
    for (let i = 0; i < 240; i++) { sim.step(1 / 60); sim.vel.y += 0.02; } // drifting into the long side as it goes
    expect(sim.runUp).toBe(1);
  });

  it("spends a full run-up on a hard hit into a corner", () => {
    const sim = new DuckSim({ minX: -2, maxX: 12, minY: -2, maxY: 2 }, new THREE.Vector2(0, 1), new THREE.Vector2(-1, 0), 0);
    sim.keyDown("ArrowRight");
    for (let i = 0; i < 300; i++) sim.step(1 / 60);
    // Teleporting would reset the run-up, so place it by hand: just short of the corner, heading into both sides
    sim.pos.set(12 - EDGE_PAD - 0.01, 2 - EDGE_PAD - 0.01);
    sim.vel.set(1.9, 1.0);
    sim.runUp = 1;
    sim.step(1 / 60);
    expect(sim.hitRunUp).toBe(1);
    expect(sim.hitAxis).toBe("x"); // the harder hit
  });
});
