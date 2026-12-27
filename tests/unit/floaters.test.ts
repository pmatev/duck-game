import { describe, expect, it } from "vitest";
import { drift, easeLevel, onlyFlow } from "../../src/floaters";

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
});
