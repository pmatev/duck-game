import { describe, expect, it } from "vitest";
import { M, ROOM, TUB, TUB_WATER } from "../../src/bathroom";
import { EDGE_PAD } from "../../src/sim";

/** The drawn duck (scale 0.5 in main.ts) is about 1.45 units from tail to beak: ~14 cm. */
const DUCK_LENGTH = 1.45;

describe("real-world proportions", () => {
  it("has a standard-size bath in a room with a normal ceiling", () => {
    expect(TUB.length / M).toBeCloseTo(1.7, 2);
    expect(TUB.width / M).toBeCloseTo(0.75, 2);
    expect(TUB.top / M).toBeGreaterThan(0.45);
    expect(TUB.top / M).toBeLessThan(0.65);
    expect(ROOM.height / M).toBeCloseTo(2.4, 2);
  });

  it("gives the duck lots of room: about ten duck lengths along the tub and four across", () => {
    const along = TUB_WATER.maxX - TUB_WATER.minX - 2 * EDGE_PAD;
    const across = TUB_WATER.maxY - TUB_WATER.minY - 2 * EDGE_PAD;
    expect(along / DUCK_LENGTH).toBeGreaterThan(9);
    expect(across / DUCK_LENGTH).toBeGreaterThan(3);
  });

  it("keeps the water below the rim and the tub inside the walls", () => {
    expect(TUB.water).toBeLessThan(TUB.top);
    expect(TUB.water).toBeGreaterThan(TUB.base);
    expect(TUB.width / 2).toBeLessThanOrEqual(ROOM.back);
    expect(-TUB.length / 2).toBeGreaterThan(ROOM.left);
  });
});
