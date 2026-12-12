import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { DuckSim, EDGE_PAD, MAX_DT } from "../../src/sim";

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
