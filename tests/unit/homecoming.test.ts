import { describe, expect, it } from "vitest";
import { onlyFlow } from "../../src/floaters";
import { HOME, Homecoming } from "../../src/homecoming";

const BATH = { minX: -7.6, maxX: 7.6, minY: -3, maxY: 3 }, DT = 1 / 60, still = onlyFlow(() => ({ x: 0, y: 0 }));
const run = (g: Homecoming, seconds: number, duck = { x: 1, y: -0.3 }, flow = still) => { for (let i = 0; i < seconds * 60; i++) g.step(DT, duck, flow); };

describe("home from the swimming pool", () => {
  it("the plughole throws up the duck, which lands where it starts to play", () => {
    const g = new Homecoming(BATH, { x: 5.6, y: 0 }, { x: 1, y: -0.3 });
    run(g, HOME.wait - 0.1);
    expect(g.duck.state).toBe("waiting");
    run(g, g.flight + 0.2);
    expect(g.arriving).toBe(false);
    expect(g.duck.x).toBeCloseTo(1, 0);
    expect(g.duck.y).toBeCloseTo(-0.3, 1);
  });

  it("the ten ducklings follow, one after another, and stay in the bath", () => {
    const g = new Homecoming(BATH, { x: 5.6, y: 0 }, { x: 1, y: -0.3 });
    run(g, 8);
    expect(g.ducklings.every((k) => k.state === "afloat")).toBe(true);
    // Even swept about by a strong current
    run(g, 60, { x: 1, y: -0.3 }, onlyFlow((x, y) => ({ x: 3 - y, y: x })));
    for (const k of g.ducklings) { expect(Math.abs(k.x)).toBeLessThanOrEqual(BATH.maxX); expect(Math.abs(k.y)).toBeLessThanOrEqual(BATH.maxY); }
  });

  it("a page hidden for ten seconds in the middle of it doesn't throw them out of the bath", () => {
    const g = new Homecoming(BATH, { x: 5.6, y: 0 }, { x: 1, y: -0.3 });
    run(g, 3);
    for (let i = 0; i < 3; i++) g.step(10, { x: 1, y: -0.3 }, still);
    for (const k of g.ducklings) expect(Math.abs(k.x)).toBeLessThanOrEqual(BATH.maxX);
    expect(g.t).toBeLessThan(3.5);
  });

  it("the duck pushes them aside", () => {
    const g = new Homecoming(BATH, { x: 5.6, y: 0 }, { x: 1, y: -0.3 });
    run(g, 8);
    const k = g.ducklings[3], duck = { x: k.x + 0.1, y: k.y };
    run(g, 1.5, duck);
    expect(Math.hypot(k.x - duck.x, k.y - duck.y)).toBeGreaterThan(0.6);
  });
});
