import { describe, expect, it } from "vitest";
import { approach, lookAngles, LOOK_LIMITS, steppedTime } from "../../src/look";

describe("lookAngles", () => {
  const head = { x: 0, y: 1.6, z: 0 };
  it("looks straight ahead at something level in front", () => {
    const a = lookAngles(head, { x: 0, y: 1.6, z: 2 });
    expect(a.yaw).toBeCloseTo(0);
    expect(a.pitch).toBeCloseTo(0);
  });
  it("turns to its left (+yaw) for something on its left and tips down for something low", () => {
    const a = lookAngles(head, { x: 1, y: 0.6, z: 1 });
    expect(a.yaw).toBeCloseTo(Math.PI / 4);
    expect(a.pitch).toBeGreaterThan(0.5);
  });
  it("never turns further than the neck allows, even for something behind", () => {
    const a = lookAngles(head, { x: -0.1, y: 1.6, z: -2 });
    expect(a.yaw).toBeCloseTo(-LOOK_LIMITS.maxYaw);
    const up = lookAngles(head, { x: 0, y: 9, z: 0.1 });
    expect(up.pitch).toBeCloseTo(-LOOK_LIMITS.maxUp);
  });
  it("stays put when the target is inside the head", () => {
    expect(lookAngles(head, head)).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe("approach", () => {
  it("closes about 63% of the gap in one time constant and never overshoots", () => {
    expect(approach(0, 1, 0.5, 0.5)).toBeCloseTo(1 - Math.exp(-1));
    let v = 0;
    for (let i = 0; i < 600; i++) v = approach(v, 1, 0.2, 1 / 60);
    expect(v).toBeLessThanOrEqual(1);
    expect(v).toBeCloseTo(1, 5);
  });
});

describe("steppedTime", () => {
  it("holds each drawing for a whole step", () => {
    expect(steppedTime(0.1, 1 / 12)).toBeCloseTo(1 / 12);
    expect(steppedTime(0.16, 1 / 12)).toBeCloseTo(1 / 12);
    expect(steppedTime(1 / 6, 1 / 12)).toBeCloseTo(2 / 12);
    expect(steppedTime(0.123, 0)).toBe(0.123);
  });
});
