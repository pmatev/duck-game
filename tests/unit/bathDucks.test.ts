import { describe, expect, it } from "vitest";
import { BathDucks, DUCKS, ROW, wonDucks } from "../../src/bathDucks";
import { POOL_GOALS } from "../../src/poolGoals";
import { saveFrom } from "../../src/save";

const TUB = { minX: -7.9, maxX: 7.9, minY: -3.15, maxY: 3.15 }, ALL = POOL_GOALS.map((g) => g.id), STILL = () => ({ flowX: 0, flowY: 0 });
const run = (g: BathDucks, seconds: number, movers: { x: number; y: number; size: number }[] = [], flow = STILL) => { for (let i = 0; i < seconds * 60; i++) g.step(1 / 60, movers, flow); };
const away = (g: BathDucks) => Math.max(...g.ducks.map((k) => Math.hypot(k.x - k.homeX, k.y - k.homeY)));

describe("the ducks won for goals", () => {
  it("every goal has one, and no two look the same", () => {
    expect(new Set(ALL.map((id) => JSON.stringify(DUCKS[id]))).size).toBe(POOL_GOALS.length);
  });

  it("are the goals done, easiest first, and nothing unknown", () => {
    expect(wonDucks(saveFrom(JSON.stringify({ goals: { pool: { giant: 9, feed: 2, nonsense: 1 } } })))).toEqual(["feed", "giant"]);
    expect(wonDucks(saveFrom(null))).toEqual([]);
  });

  it("all twenty fit along the far side without touching, and stay put in still water", () => {
    const g = new BathDucks(TUB, ALL, new Set(ALL));
    for (const k of g.ducks) { expect(Math.abs(k.homeX)).toBeLessThan(TUB.maxX - ROW.size); expect(k.homeY).toBeGreaterThan(TUB.maxY - 0.6); }
    run(g, 5);
    expect(away(g)).toBeLessThan(0.05);
  });

  it("only new ones drop in, one after another", () => {
    const g = new BathDucks(TUB, ["feed", "pop", "burp"], new Set(["pop"]));
    expect(g.ducks.map((k) => k.state)).toEqual(["waiting", "afloat", "waiting"]);
    let landed: string[] = [];
    for (let i = 0; i < 240; i++) { g.step(1 / 60, [], STILL); landed = landed.concat(g.landed.map((k) => k.id)); }
    expect(landed).toEqual(["feed", "burp"]);
    expect(g.ducks.every((k) => k.state === "afloat" && k.z === 0)).toBe(true);
  });

  it("make way for the player's duck, and drift back after it", () => {
    const g = new BathDucks(TUB, ALL, new Set(ALL)), duck = { x: 0, y: 2.5, size: ROW.duck };
    run(g, 1.5, [duck]);
    for (const k of g.ducks) expect(Math.hypot(k.x - duck.x, k.y - duck.y)).toBeGreaterThan(ROW.duck);
    run(g, 20);
    expect(away(g)).toBeLessThan(0.15);
  });

  it("go with the water but stay in the tub", () => {
    const g = new BathDucks(TUB, ALL, new Set(ALL));
    run(g, 6, [], () => ({ flowX: 1.5, flowY: -1 }));
    expect(away(g)).toBeGreaterThan(1);
    for (const k of g.ducks) { expect(k.x).toBeLessThanOrEqual(TUB.maxX - ROW.size); expect(k.y).toBeGreaterThanOrEqual(TUB.minY + ROW.size); }
  });
});
