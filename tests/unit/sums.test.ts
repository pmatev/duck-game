import { describe, expect, it } from "vitest";
import { angleTo, sceneRandom, seededRandom } from "../../src/sums";

describe("angleTo", () => {
  it("turns by the shortest way round, whichever side of the back the headings are", () => {
    expect(angleTo(0.5, 0.2)).toBeCloseTo(0.3, 12);
    expect(angleTo(-3, 3)).toBeCloseTo(2 * Math.PI - 6, 12);
    expect(angleTo(3, -3)).toBeCloseTo(6 - 2 * Math.PI, 12);
  });

  it("copes with headings that have gone round many times", () => {
    expect(angleTo(0.1 + 10 * Math.PI, 0.3 - 6 * Math.PI)).toBeCloseTo(-0.2, 9);
  });
});

describe("sceneRandom", () => {
  it("gives the same numbers in the same order for a seed, between 0 and 1", () => {
    const a = sceneRandom(11), b = sceneRandom(11), c = sceneRandom(3);
    const first = Array.from({ length: 100 }, a);
    expect(Array.from({ length: 100 }, b)).toEqual(first);
    expect(Array.from({ length: 100 }, c)).not.toEqual(first);
    expect(first.every((x) => x > 0 && x < 1)).toBe(true);
    // The first number is fixed too, so the levels' plants and drops stay where they are
    expect(first[0]).toBe((11 * 16807) / 2147483647);
  });
});

describe("seededRandom", () => {
  it("gives the same numbers in [0, 1) for the same seed", () => {
    const a = seededRandom(1), b = seededRandom(1), c = seededRandom(3);
    const as = Array.from({ length: 100 }, a), bs = Array.from({ length: 100 }, b);
    expect(as).toEqual(bs);
    expect(as.every((v) => v >= 0 && v < 1)).toBe(true);
    expect(c()).not.toBe(bs[0]);
    expect(as[0]).toBeCloseTo((16807 - 1) / 2147483646, 12);
  });
});
