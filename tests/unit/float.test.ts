import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { FLOAT, Float, spring } from "../../src/float";

const v = (x: number, y: number) => new THREE.Vector2(x, y);
const DT = 1 / 60;

describe("spring", () => {
  it("settles on its target", () => {
    let x = 1, vel = 0;
    for (let i = 0; i < 600; i++) [x, vel] = spring(x, vel, 0, 7, 0.35, DT);
    expect(Math.abs(x)).toBeLessThan(1e-3);
  });
  it("overshoots a little when lightly damped (a wobble)", () => {
    let x = 1, vel = 0, min = 1;
    for (let i = 0; i < 120; i++) { [x, vel] = spring(x, vel, 0, 7, 0.35, DT); min = Math.min(min, x); }
    expect(min).toBeLessThan(-0.1);
  });
});

describe("Float", () => {
  it("rests level when nothing happens", () => {
    const f = new Float();
    for (let i = 0; i < 300; i++) f.update(DT, v(0, 0), v(0, 0), 0, 0, 0, true);
    expect(Math.abs(f.pitch)).toBeLessThan(1e-6);
    expect(Math.abs(f.heave)).toBeLessThan(1e-6);
    expect(Math.abs(f.height)).toBeLessThanOrEqual(FLOAT.bobHeight);
    expect(f.ripples).toHaveLength(0);
  });

  it("dips its nose when it starts paddling and rocks back when it stops", () => {
    const f = new Float();
    let maxDip = 0, minDip = 0;
    for (let i = 1; i <= 30; i++) { f.update(DT, v(0, 0), v(Math.min(2, i * 0.08), 0), 0, 0, 0, false); maxDip = Math.max(maxDip, f.pitch); }
    for (let i = 0; i < 60; i++) f.update(DT, v(0, 0), v(2, 0), 0, 0, 0, false);
    for (let i = 1; i <= 25; i++) { f.update(DT, v(0, 0), v(Math.max(0, 2 - i * 0.1), 0), 0, 0, 0, false); minDip = Math.min(minDip, f.pitch); }
    expect(maxDip).toBeGreaterThan(2);
    expect(minDip).toBeLessThan(-2);
    expect(Math.max(maxDip, -minDip)).toBeLessThanOrEqual(FLOAT.maxPitch * 1.5);
  });

  it("is pushed down by a bump, harder bumps more, and bobs back", () => {
    const dip = (bump: number) => {
      const f = new Float();
      let low = 0;
      f.update(DT, v(0, 0), v(0, 0), 0, bump, 0, false);
      for (let i = 0; i < 30; i++) { f.update(DT, v(0, 0), v(0, 0), 0, bump * Math.max(0, 1 - i / 20), 0, false); low = Math.min(low, f.heave); }
      for (let i = 0; i < 300; i++) f.update(DT, v(0, 0), v(0, 0), 0, 0, 0, false);
      return { low, after: f.heave, ripples: f.ripples.length };
    };
    const soft = dip(0.2), hard = dip(1);
    expect(hard.low).toBeLessThan(soft.low);
    expect(soft.low).toBeLessThan(0);
    expect(Math.abs(hard.after)).toBeLessThan(1e-3);
  });

  it("bobs a little on a squeak", () => {
    const f = new Float();
    f.update(DT, v(0, 0), v(0, 0), 0, 0, 1, false);
    f.update(DT, v(0, 0), v(0, 0), 0, 0, 0.95, false);
    expect(f.heave).toBeLessThan(0);
  });

  it("leaves ripples behind while moving, and they fade away", () => {
    const f = new Float();
    const pos = v(0, 0);
    for (let i = 0; i < 120; i++) { pos.x += 2 * DT; f.update(DT, pos, v(2, 0), 0, 0, 0, false); }
    expect(f.ripples.length).toBeGreaterThanOrEqual(4);
    expect(f.ripples.length).toBeLessThanOrEqual(FLOAT.maxRipples);
    const xs = f.ripples.map((r) => r.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b)); // oldest first, left behind
    for (let i = 0; i < 120; i++) f.update(DT, pos, v(0, 0), 0, 0, 0, true);
    expect(f.ripples).toHaveLength(0);
  });

  it("makes a ripple when it bumps a side", () => {
    const f = new Float();
    f.update(DT, v(0, 0), v(0, 0), 0, 0.8, 0, false);
    expect(f.ripples).toHaveLength(1);
    expect(f.ripples[0].strength).toBeCloseTo(0.8);
  });

  it("bobs less once frozen", () => {
    const f = new Float();
    for (let i = 0; i < 300; i++) f.update(DT, v(0, 0), v(0, 0), 0, 0, 0, true);
    expect(f.calm).toBeLessThan(0.55);
  });
});
