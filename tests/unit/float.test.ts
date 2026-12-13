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
    for (let i = 0; i < 300; i++) f.update(DT, v(0, 0), 0, 0, 0, true);
    expect(Math.abs(f.pitch)).toBeLessThan(1e-6);
    expect(Math.abs(f.heave)).toBeLessThan(1e-6);
    expect(Math.abs(f.height)).toBeLessThanOrEqual(FLOAT.bobHeight);
  });

  it("dips its nose when it starts paddling and rocks back when it stops", () => {
    const f = new Float();
    let maxDip = 0, minDip = 0;
    for (let i = 1; i <= 30; i++) { f.update(DT, v(Math.min(2, i * 0.08), 0), 0, 0, 0, false); maxDip = Math.max(maxDip, f.pitch); }
    for (let i = 0; i < 60; i++) f.update(DT, v(2, 0), 0, 0, 0, false);
    for (let i = 1; i <= 25; i++) { f.update(DT, v(Math.max(0, 2 - i * 0.1), 0), 0, 0, 0, false); minDip = Math.min(minDip, f.pitch); }
    expect(maxDip).toBeGreaterThan(2);
    expect(minDip).toBeLessThan(-2);
    expect(Math.max(maxDip, -minDip)).toBeLessThanOrEqual(FLOAT.maxPitch * 1.5);
  });

  it("is pushed down by a bump, harder bumps more, and bobs back", () => {
    const dip = (bump: number) => {
      const f = new Float();
      let low = 0;
      f.update(DT, v(0, 0), 0, bump, 0, false);
      for (let i = 0; i < 30; i++) { f.update(DT, v(0, 0), 0, bump * Math.max(0, 1 - i / 20), 0, false); low = Math.min(low, f.heave); }
      for (let i = 0; i < 300; i++) f.update(DT, v(0, 0), 0, 0, 0, false);
      return { low, after: f.heave };
    };
    const soft = dip(0.2), hard = dip(1);
    expect(hard.low).toBeLessThan(soft.low);
    expect(soft.low).toBeLessThan(0);
    expect(Math.abs(hard.after)).toBeLessThan(1e-3);
  });

  it("bobs a little on a squeak", () => {
    const f = new Float();
    f.update(DT, v(0, 0), 0, 0, 1, false);
    f.update(DT, v(0, 0), 0, 0, 0.95, false);
    expect(f.heave).toBeLessThan(0);
  });

  it("bobs less once frozen", () => {
    const f = new Float();
    for (let i = 0; i < 300; i++) f.update(DT, v(0, 0), 0, 0, 0, true);
    expect(f.calm).toBeLessThan(0.55);
  });

  it("rises with a big wave and tips to lie along its slope", () => {
    const f = new Float();
    const settle = () => { for (let i = 0; i < 90; i++) f.update(DT, v(0, 0), 0, 0, 0, true); };
    f.ride({ height: 0.3, slopeX: 0.2, slopeY: 0 }, 0); // facing +x, water rising ahead
    f.update(DT, v(0, 0), 0, 0, 0, true);
    expect(f.height).toBeLessThan(0.1); // it rides up onto the wave rather than jumping
    settle();
    expect(f.height).toBeGreaterThan(0.3 - FLOAT.bobHeight - 0.01);
    expect(f.wavePitch).toBeLessThan(-5); // nose up
    expect(Math.abs(f.waveRoll)).toBeLessThan(1e-9);
    f.ride({ height: 0, slopeX: 0, slopeY: 0.2 }, 0); // water rising on the duck's left
    settle();
    expect(f.waveRoll).toBeGreaterThan(5);
    f.ride({ height: 0, slopeX: -5, slopeY: 0 }, 0);
    settle();
    expect(f.wavePitch).toBe(FLOAT.maxWaveTilt);
  });

  it("follows the ripples under its hull, exaggerated, and smoothly", () => {
    const f = new Float();
    const calm = { height: 0, slopeX: 0, slopeY: 0 };
    f.ride(calm, 0, { height: 0.01, along: 0.05, side: -0.02 }); // its bow wave heaped ahead, a ripple on the right
    f.update(DT, v(0, 0), 0, 0, 0, false);
    expect(f.ripple.height).toBeGreaterThan(0);
    expect(f.ripple.height).toBeLessThan(0.01); // eases in
    for (let i = 0; i < 60; i++) f.update(DT, v(0, 0), 0, 0, 0, false);
    expect(f.ripple.height).toBeCloseTo(0.01, 4);
    expect(f.waveHeight).toBeCloseTo(0.01 * FLOAT.rippleLift, 4);
    expect(f.wavePitch).toBeLessThan(0); // nose up onto its bow wave
    expect(f.waveRoll).toBeLessThan(0); // right side lifted
  });
});
