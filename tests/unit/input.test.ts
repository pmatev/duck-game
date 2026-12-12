import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { dragToStick, readPad, TOUCH } from "../../src/input";
import { DuckSim, STICK_DEAD_ZONE, TUNING } from "../../src/sim";

const pad = (axes: number[], pressed: number[] = []) => ({
  axes, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })),
});

describe("dragToStick", () => {
  it("turns a drag into a stick with y up", () => {
    expect(dragToStick(TOUCH.radius / 2, 0)).toEqual({ x: 0.5, y: -0 });
    expect(dragToStick(0, -TOUCH.radius)).toEqual({ x: 0, y: 1 });
  });
  it("caps long drags at full strength", () => {
    const s = dragToStick(300, 400);
    expect(Math.hypot(s.x, s.y)).toBeCloseTo(1);
    expect(s.x / s.y).toBeCloseTo(-0.75);
  });
});

describe("readPad", () => {
  it("reads the left stick with y up", () => {
    expect(readPad(pad([0.5, -0.8])).stick).toEqual({ x: 0.5, y: 0.8 });
  });
  it("lets the d-pad win, at full strength", () => {
    const r = readPad(pad([0.2, 0.2], [12, 15]));
    expect(r.stick.x).toBeCloseTo(Math.SQRT1_2);
    expect(r.stick.y).toBeCloseTo(Math.SQRT1_2);
  });
  it("squeaks on A", () => {
    expect(readPad(pad([0, 0], [0])).squeak).toBe(true);
    expect(readPad(pad([0, 0], [1])).squeak).toBe(false);
  });
  it("survives a pad with missing or broken axes", () => {
    expect(readPad({ axes: [], buttons: [] }).stick).toEqual({ x: 0, y: -0 });
    expect(readPad(pad([NaN, 1])).stick).toEqual({ x: 0, y: 0 });
  });
});

describe("DuckSim stick", () => {
  const make = () => new DuckSim({ minX: -100, maxX: 100, minY: -100, maxY: 100 }, new THREE.Vector2(0, 1), new THREE.Vector2(0, 0), 90);
  const run = (sim: DuckSim, s: number) => { for (let i = 0; i < s * 60; i++) sim.step(1 / 60); };

  it("ignores tiny tilts", () => {
    const sim = make();
    sim.setStick(STICK_DEAD_ZONE * 0.9, 0);
    run(sim, 1);
    expect(sim.state().speed).toBe(0);
  });
  it("a gentle tilt sneaks, a full tilt goes at top speed", () => {
    const slow = make(), fast = make();
    slow.setStick(0, 0.4);
    fast.setStick(0, 1);
    run(slow, 4);
    run(fast, 4);
    expect(fast.state().speed).toBeGreaterThan(0.85 * TUNING.topSpeed);
    expect(slow.state().speed).toBeLessThan(0.45 * fast.state().speed);
    expect(slow.state().speed).toBeGreaterThan(0.1);
  });
  it("steers like the keys, in screen directions", () => {
    const a = make(), b = make();
    a.setStick(1, 0);
    b.keyDown("ArrowRight");
    run(a, 1);
    run(b, 1);
    expect(a.state().x).toBeCloseTo(b.state().x, 6);
    expect(a.state().y).toBeCloseTo(b.state().y, 6);
  });
  it("keys win over the stick", () => {
    const sim = make();
    sim.setStick(-1, 0);
    sim.keyDown("ArrowRight");
    run(sim, 1);
    expect(sim.state().x).toBeGreaterThan(0.5);
  });
  it("lets go of the stick when the window loses focus", () => {
    const sim = make();
    sim.setStick(0, 1);
    sim.releaseAll();
    expect(sim.state().stickY).toBe(0);
  });
});
