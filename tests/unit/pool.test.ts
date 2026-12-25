import { describe, expect, it } from "vitest";
import { BASIN, FEED, FLING, PoolLevel, RACK, SWIM } from "../../src/pool";
import { feedKeys, keysTo, letGoNow } from "../play/poolBot";

const DT = 1 / 60;
const run = (g: PoolLevel, seconds: number, each: () => boolean | void = () => {}) => { for (let i = 0; i < seconds * 60; i++) { if (each()) return true; g.step(DT); } return false; };
const hold = (g: PoolLevel, keys: string[]) => { g.releaseAll(); for (const k of keys) g.keyDown(k); };
/** A pool with the duck in the water, away from everything. */
const calm = () => { const g = new PoolLevel(); g.place(0, 2); return g; };
const inside = (o: { x: number; y: number }) => Math.abs(o.x) <= BASIN.x && Math.abs(o.y) <= BASIN.y && Number.isFinite(o.x + o.y);
/** Pull the yellow plug, wind up and let go when `ready` says so. */
function fling(g: PoolLevel, ready: () => boolean) {
  g.place(g.yellow.x, g.yellow.y - 1);
  expect(run(g, 15, ready)).toBe(true);
  g.press();
}

describe("the swimming pool", () => {
  it("drops the duck in from the slide with a splash", () => {
    const g = new PoolLevel();
    let splashed = false;
    run(g, 2, () => { splashed ||= g.happened.some((h) => h.what === "splash"); });
    expect(splashed).toBe(true);
    expect(g.afloat).toBe(true);
    expect(inside(g)).toBe(true);
  });

  it("paddles where it's told and glides to a stop", () => {
    const g = calm();
    hold(g, ["ArrowRight"]);
    run(g, 1.5);
    expect(g.x).toBeGreaterThan(3);
    expect(g.speed).toBeGreaterThan(0.8 * SWIM.paddle);
    g.releaseAll();
    run(g, 4);
    expect(g.speed).toBeLessThan(0.1);
  });

  it("keeps the duck, toys and bottles in the pool through ten minutes of mad play", () => {
    const g = new PoolLevel();
    let seed = 5, i = 0;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    run(g, 600, () => {
      if (i++ % 1800 === 900) { const p = i % 3600 < 1800 ? g.red : g.yellow; g.place(p.x, p.y); } // (now and then over a plug, to have both games going)
      if (rnd() < 0.03) hold(g, keysTo(rnd() - 0.5, rnd() - 0.5));
      if (rnd() < 0.02) g.press();
      if (![g, ...g.toys, ...g.bottles].every(inside)) throw new Error(`out of the pool at ${g.t} s`);
    });
    expect(g.goes.fed).toBeGreaterThan(0);
    expect(g.goes.down).toBeGreaterThan(0);
  });

  it("plays the same on a slow screen", () => {
    const [fast, slow] = [30, 60].map((fps) => { const g = calm(); hold(g, ["ArrowLeft"]); for (let i = 0; i < 2 * fps; i++) g.step(1 / fps); return g; });
    expect(slow.x).toBeCloseTo(fast.x, 1);
  });

  it("the unfinished plugs bounce the duck off", () => {
    const g = calm(), blue = g.plugs[3];
    g.place(blue.x - 4, blue.y);
    hold(g, ["ArrowRight"]);
    run(g, 3);
    expect(blue.out).toBe(0);
    expect(g.x).toBeLessThan(blue.x);
  });
});

describe("feeding the plughole", () => {
  it("swallows a toy that is shoved into the swirl, then burps it back into the pool", () => {
    const g = calm();
    g.place(g.red.x, g.red.y);
    g.step(DT);
    expect(g.red.out).toBeGreaterThan(0);
    g.place(5, -14);
    Object.assign(g.toys[0], { x: g.red.x + 4, y: g.red.y });
    expect(run(g, 12, () => g.fed > 0)).toBe(true);
    expect(run(g, FEED.time + 3, () => g.goes.fed > 0)).toBe(true);
    run(g, 4);
    expect(g.toys.every((k) => k.state === "afloat" && inside(k))).toBe(true);
    expect(g.last.fed).toBeGreaterThan(0);
  });

  it("doesn't feed itself: with nobody shoving, no chain comes off", () => {
    const g = calm();
    g.place(g.red.x, g.red.y);
    g.step(DT);
    g.place(5, -14);
    run(g, FEED.time + 4);
    expect(g.last.fed).toBeLessThan(2);
    expect(g.loose.size).toBe(0);
  });

  it("a player who shoves toys over gets the red chain off", () => {
    const g = calm();
    run(g, FEED.time + 15, () => { hold(g, feedKeys(g.state(), g.red)); return g.goes.fed > 0; });
    expect(g.last.fed).toBeGreaterThanOrEqual(FEED.need);
    expect([...g.loose]).toEqual(["red"]);
  });

  it("a hop in the funnel starts and lands on the water, however low it is", () => {
    const g = calm();
    g.red.out = 30;
    run(g, 2);
    g.place(g.red.x + 2, g.red.y);
    const low = g.waterAt(g.x, g.y);
    expect(low).toBeLessThan(-0.8);
    g.press();
    g.step(DT);
    expect(g.h - low).toBeLessThan(0.3);
    let end = 0;
    run(g, 2, () => { if (!g.air) return true; end = g.h - g.waterAt(g.x, g.y); });
    expect(Math.abs(end)).toBeLessThan(0.3);
  });

  it("the duck can be sucked down, and pops back out", () => {
    const g = calm();
    g.place(g.red.x, g.red.y);
    expect(run(g, 8, () => g.gulped >= 0)).toBe(true);
    expect(run(g, 2, () => g.gulped < 0 && g.h > 1)).toBe(true);
    expect(g.fed).toBe(0);
  });

  it("throws the duck up in the air with the burp", () => {
    const g = calm();
    g.stuff(8);
    g.place(g.red.x + 2, g.red.y);
    let top = 0;
    run(g, 4, () => { top = Math.max(top, g.h); });
    expect(top).toBeGreaterThan(5);
  });
});

describe("slingshot skittles", () => {
  it("carries the duck round, winding up, for as long as it likes", () => {
    const g = calm();
    g.place(g.yellow.x, g.yellow.y - 1);
    run(g, 30);
    expect(g.wind).toBe(1);
    expect(g.yellow.out).toBe(FLING.time);
  });

  it("knocks bottles down when let go towards them, and they stand up again", () => {
    const g = calm();
    fling(g, () => letGoNow(g.state()));
    g.step(DT);
    expect(g.speed).toBeCloseTo(FLING.strong, 0);
    expect(run(g, 10, () => g.goes.down > 0)).toBe(true);
    expect(g.last.down).toBeGreaterThanOrEqual(FLING.need);
    expect(g.loose.has("yellow")).toBe(true);
    expect(g.bottles.every((b) => !b.down && b.x === b.homeX)).toBe(true);
  });

  it("scores differ with the aim, and a strike is possible but not certain", () => {
    const scores = [-0.6, -0.45, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.45, 0.6].map((off) => {
      const g = calm();
      fling(g, () => g.wind >= 1 && Math.abs(g.aim.off - off) < 0.03);
      run(g, 10, () => g.goes.down > 0);
      return g.last.down;
    });
    expect(Math.max(...scores)).toBe(10);
    expect(Math.min(...scores)).toBeLessThan(8);
    expect(scores.slice(2, 9).every((n) => n >= 3), scores.join(" ")).toBe(true); // (a fair aim always gets some)
  });

  it("cheers when it's let go", () => {
    const g = calm();
    fling(g, () => g.wind >= 1);
    g.step(DT);
    expect(g.cheer).toBe("Super fling!");
    expect(g.happened.map((h) => h.what)).toContain("fling");
  });

  it("hopping about can't knock bottles down, or go faster than paddling", () => {
    for (const x of [4, 5, 6, 8]) {
      const g = calm();
      g.place(x, RACK.y - 6);
      hold(g, ["ArrowRight"]);
      let fastest = 0;
      run(g, 6, () => { if (g.x > 10) hold(g, keysTo(RACK.x - g.x, RACK.y - g.y)); if (g.afloat) g.press(); fastest = Math.max(fastest, g.speed); });
      expect(g.down + g.goes.down).toBe(0);
      expect(fastest).toBeLessThan(1.25 * SWIM.paddle);
    }
  });

  it("a duck among the bottles hops out as they stand up, without jumping across the pool", () => {
    const g = calm();
    g.place(RACK.x + 2, RACK.y + 2.5);
    g.since = FLING.stand - 0.05;
    let last = { x: g.x, y: g.y };
    run(g, 2, () => { expect(Math.hypot(g.x - last.x, g.y - last.y)).toBeLessThan(0.5); last = { x: g.x, y: g.y }; });
    expect(g.y).toBeGreaterThan(RACK.y + 3);
  });

  it("let go the wrong way, it misses", () => {
    const g = calm();
    fling(g, () => g.wind >= 1 && Math.abs(Math.abs(g.aim.off) - Math.PI) < 0.1);
    run(g, 1);
    expect(g.down).toBe(0);
  });

  it("paddling into the bottles only nudges them", () => {
    const g = calm();
    g.place(RACK.x - 4, RACK.y);
    hold(g, ["ArrowRight"]);
    run(g, 2);
    expect(g.down).toBe(0);
  });
});
