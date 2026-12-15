import { describe, expect, it } from "vitest";
import { drift, easeLevel, onlyFlow, seededRandom } from "../../src/floaters";

describe("floaters", () => {
  it("eases a level toward its target at a steady rate, without overshooting", () => {
    expect(easeLevel(0, 1, 0.5, 2)).toBeCloseTo(0.25);
    expect(easeLevel(1, 0, 0.5, 2)).toBeCloseTo(0.75);
    expect(easeLevel(0.9, 1, 1, 2)).toBe(1);
    expect(easeLevel(0.4, 0.4, 1, 2)).toBe(0.4);
  });

  it("carries floaters on the flow, keeps them inside by their radius, and ages them", () => {
    const b = { minX: -1, maxX: 1, minY: -1, maxY: 1 };
    const things = [{ x: 0, y: 0, r: 0.1, age: 0 }, { x: 0.8, y: -0.8, r: 0.1, age: 1 }];
    drift(things, b, () => ({ flowX: 1, flowY: -1 }), 0.5);
    expect(things[0]).toEqual({ x: 0.5, y: -0.5, r: 0.1, age: 0.5 });
    expect(things[1]).toEqual({ x: 0.9, y: -0.9, r: 0.1, age: 1.5 });
  });

  it("wraps a feature's own flow as the whole water's flow", () => {
    expect(onlyFlow((x, y) => ({ x: x * 2, y: y + 1 }))(3, 4)).toEqual({ flowX: 6, flowY: 5 });
  });

  it("gives the same numbers in [0, 1) for the same seed", () => {
    const a = seededRandom(1), b = seededRandom(1), c = seededRandom(3);
    const as = Array.from({ length: 100 }, a), bs = Array.from({ length: 100 }, b);
    expect(as).toEqual(bs);
    expect(as.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(c()).not.toBe(bs[0]);
    expect(as[0]).toBeCloseTo((16807 - 1) / 2147483646, 12);
  });
});
