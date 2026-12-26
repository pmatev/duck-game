import { describe, expect, it } from "vitest";
import { BASIN, FEED, FLING, PoolLevel, RACK, SWIM } from "../../src/pool";
import { FINALE } from "../../src/poolFinale";
import { chainsFrom } from "../../src/poolSave";
import { ROUND } from "../../src/poolDucklings";
import { promptText } from "../../src/poolHud";
import { PLACES, TRIP, type PlaceName } from "../../src/poolTrips";
import { feedKeys, keysTo, letGoNow, roundUpKeys } from "../play/poolBot";

const DT = 1 / 60;
const run = (g: PoolLevel, seconds: number, each: () => boolean | void = () => {}) => { for (let i = 0; i < seconds * 60; i++) { if (each()) return true; g.step(DT); } return false; };
const hold = (g: PoolLevel, keys: string[]) => { g.releaseAll(); for (const k of keys) g.keyDown(k); };
/** A pool with the duck in the water, away from everything. */
const calm = () => { const g = new PoolLevel(); g.round.settle(); g.place(0, 2); return g; };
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
      if (i++ % 900 === 450) { const p = g.plugs[Math.floor(i / 900) % 4]; g.place(p.x, p.y); } // (now and then over a plug, to have all the games going)
      if (rnd() < 0.03) hold(g, keysTo(rnd() - 0.5, rnd() - 0.5));
      if (rnd() < 0.02) g.press();
      if (![...(g.trip ? [] : [g]), ...[-1, 1].map((k) => ({ x: g.lilo.x + 2.7 * k, y: g.lilo.y })), ...g.toys, ...g.bottles].every(inside)) throw new Error(`out of the pool at ${g.t} s`);
    });
    expect(g.goes.fed).toBeGreaterThan(0);
    expect(g.goes.down).toBeGreaterThan(0);
    expect(g.found.size).toBeGreaterThan(0);
  });

  it("plays the same on a slow screen", () => {
    const [fast, slow] = [30, 60].map((fps) => { const g = calm(); hold(g, ["ArrowLeft"]); for (let i = 0; i < 2 * fps; i++) g.step(1 / fps); return g; });
    expect(slow.x).toBeCloseTo(fast.x, 1);
  });

  it("the giant plug bounces the duck off", () => {
    const g = calm(), giant = g.plugs[4];
    g.place(giant.x - 4, giant.y);
    hold(g, ["ArrowRight"]);
    run(g, 3);
    expect(giant.out).toBe(0);
    expect(g.x).toBeLessThan(giant.x);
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

describe("the duckling merry-go-round", () => {
  it("the ducklings plop out of the slide after the duck and swim to the green plug", () => {
    const g = new PoolLevel();
    let splashes = 0;
    run(g, 6, () => { splashes += g.happened.filter((h) => h.what === "splash").length; });
    expect(splashes).toBe(11); // (the duck, then the ten)
    expect(g.round.ready).toBe(true);
    run(g, 6);
    for (const k of g.round.list) { expect(k.state).toBe("dozing"); expect(Math.hypot(k.x - g.green.x, k.y - g.green.y)).toBeCloseTo(ROUND.near, 0); }
  });

  it("a player who swims round with them lines up all ten and gets the green chain off", () => {
    const g = calm();
    run(g, ROUND.time + 15, () => { hold(g, roundUpKeys(g.state(), g.green)); return g.goes.time > 0; });
    expect(g.last.time).toBeGreaterThan(5);
    expect(g.last.time).toBeLessThan(ROUND.time);
    expect([...g.loose]).toEqual(["green"]);
    // Then they paddle home, for another go
    g.releaseAll();
    g.place(0, 10);
    run(g, ROUND.cheer + 12);
    expect(g.round.list.every((k) => k.state === "dozing")).toBe(true);
  });

  it("they follow in a line, not in a heap", () => {
    const g = calm();
    run(g, ROUND.time, () => { hold(g, roundUpKeys(g.state(), g.green)); return g.round.line.length >= 5; });
    hold(g, ["ArrowUp"]);
    run(g, 3);
    const [a, b, c] = g.round.line;
    for (const [p, q] of [[g, a], [a, b], [b, c]]) expect(Math.abs(Math.hypot(p.x - q.x, p.y - q.y) - ROUND.gap)).toBeLessThan(0.7);
  });

  it("nobody catching them, some go down and are squirted back out, and all are home in the end", () => {
    const g = calm();
    g.place(g.green.x, g.green.y);
    g.step(DT);
    g.place(5, 14);
    const seen = new Set<string>();
    run(g, ROUND.time + 1, () => { for (const k of g.round.list) { seen.add(k.state); if (!inside(k)) throw new Error("out of the pool"); } });
    expect([...seen]).toEqual(expect.arrayContaining(["under", "flying"]));
    run(g, ROUND.cheer + 6);
    expect(g.loose.size).toBe(0);
    expect(g.round.list.every((k) => k.state === "dozing")).toBe(true);
  });
});

describe("down the blue plughole", () => {
  /** Go down the blue plughole and come out at a place. */
  const goTo = (g: PoolLevel, name: PlaceName) => {
    run(g, 3, () => g.blue.level <= 0);
    g.place(g.blue.x, g.blue.y);
    expect(run(g, 12, () => g.trip?.phase === "pick" && PLACES[g.trip.at].name === name)).toBe(true);
    g.press();
    expect(run(g, 5, () => g.perched)).toBe(true);
    expect(PLACES[g.trip!.at].name).toBe(name);
  };

  it("draws in a duck that just floats there, from anywhere in the whirlpool", () => {
    for (const r of [2, 3, 4]) for (const way of [0, 2, 4]) {
      const g = calm();
      g.place(g.blue.x, g.blue.y);
      g.step(DT);
      g.place(g.blue.x + r * Math.cos(way), g.blue.y + r * Math.sin(way));
      expect(run(g, 9, () => g.trip !== null), `from ${r}, ${way}`).toBe(true);
    }
  });

  it("comes out where it's told, and finding all three places takes the chain off", () => {
    const g = calm();
    for (const p of PLACES) { goTo(g, p.name); expect(Math.hypot(g.x - p.x, g.y - p.y)).toBeLessThan(0.3); }
    expect([...g.loose]).toEqual(["blue"]);
    expect(g.goals().find((k) => k.name === "places")!.done).toBe(true);
  });

  it("comes out by itself if nothing is picked", () => {
    const g = calm();
    g.place(g.blue.x, g.blue.y);
    expect(run(g, 25, () => g.perched)).toBe(true);
  });

  it("the diving board: higher each bounce, then a dive into the pool", () => {
    const g = calm(), tops: number[] = [];
    let dived = false;
    goTo(g, "board");
    for (const _ of TRIP.bounces) { g.press(); let top = 0; run(g, 4, () => { top = Math.max(top, g.h); dived ||= g.happened.some((h) => h.what === "dive"); return top > 0 && g.t > 1 && !g.air && top > PLACES[0].z + 0.5; }); tops.push(top); }
    run(g, 0.1, () => { dived ||= g.happened.some((h) => h.what === "dive"); });
    expect(tops[1]).toBeGreaterThan(tops[0]);
    expect(tops[2]).toBeGreaterThan(tops[1]);
    expect(dived).toBe(true);
    expect(g.trip).toBe(null);
    expect(inside(g)).toBe(true);
  });

  it("the baby pool: it stays in until it hops out, back into the big pool", () => {
    const g = calm(), { fountain } = PLACES[1];
    goTo(g, "baby");
    hold(g, ["ArrowRight"]);
    run(g, 4);
    expect(Math.hypot(g.x - fountain.x, g.y - fountain.y)).toBeLessThan(TRIP.baby);
    g.releaseAll();
    g.press();
    expect(run(g, 3, () => g.afloat)).toBe(true);
    expect(inside(g)).toBe(true);
  });

  it("the lilo: sails where it's steered, and the duck hops off without jumping across the pool", () => {
    const g = calm();
    goTo(g, "lilo");
    const from = g.lilo.x;
    hold(g, ["ArrowLeft"]);
    run(g, 1.5);
    expect(g.lilo.x).toBeLessThan(from - 4);
    expect(g.x).toBeCloseTo(g.lilo.x + TRIP.seat);
    g.press();
    let last = { x: g.x, y: g.y };
    run(g, 3, () => { expect(Math.hypot(g.x - last.x, g.y - last.y)).toBeLessThan(0.4); last = { x: g.x, y: g.y }; });
    expect(g.afloat).toBe(true);
    expect(Math.hypot(g.x - g.lilo.x, g.y - g.lilo.y)).toBeGreaterThan(TRIP.lilo);
  });
});

describe("the lilo and the rest of the pool", () => {
  /** The duck on the lilo at (x, y). */
  const riding = (x: number, y: number) => {
    const g = calm();
    Object.assign(g.lilo, { x, y });
    Object.assign(g, { trip: { phase: "there", t: 0, at: 2, bounces: 0 } });
    g.step(DT);
    expect(g.perched).toBe(true);
    return g;
  };
  /** The furthest the duck goes in one step. */
  const biggestStep = (g: PoolLevel, seconds: number) => { let most = 0, x = g.x, y = g.y; run(g, seconds, () => { most = Math.max(most, Math.hypot(g.x - x, g.y - y)); x = g.x; y = g.y; }); return most; };

  it("the burp throws the duck off the lilo, and it lands in the water", () => {
    const g = riding(-12, 5);
    g.stuff(8);
    expect(biggestStep(g, 6)).toBeLessThan(0.4);
    expect(g.trip).toBe(null);
    expect(g.afloat).toBe(true);
  });

  it("the duck comes down on the lilo even when it had drifted off", () => {
    const g = calm();
    Object.assign(g, { trip: { phase: "pick", t: 1.7, at: 2, bounces: 0 }, gulped: 1 });
    Object.assign(g.lilo, { x: -5, y: 5, vx: 1 });
    g.step(DT);
    g.press();
    run(g, 2, () => g.trip?.phase === "fly");
    g.step(DT);
    expect(biggestStep(g, 3)).toBeLessThan(0.4);
    expect(g.perched).toBe(true);
  });

  it("pushes the toys out of its way", () => {
    const g = riding(6, -14.5);
    hold(g, ["ArrowLeft"]);
    let nearest = 9;
    run(g, 4, () => { for (const k of g.toys) nearest = Math.min(nearest, Math.hypot(k.x - g.lilo.x, k.y - g.lilo.y) - k.r); });
    expect(nearest).toBeGreaterThan(0.6);
  });

  it("ducklings in line paddle home when the blue plughole takes the duck, without following it into the air", () => {
    const g = calm();
    run(g, ROUND.time, () => { hold(g, roundUpKeys(g.state(), g.green)); return g.round.line.length >= 4; });
    g.releaseAll();
    g.blue.out = 20;
    run(g, 2);
    g.place(g.blue.x, g.blue.y);
    const four = [...g.round.line];
    let top = 0;
    expect(run(g, 3, () => g.trip !== null)).toBe(true);
    run(g, 0.6);
    g.press();
    run(g, 4, () => { top = Math.max(top, ...four.map((k) => k.z)); });
    expect(top).toBeLessThan(0.5);
    expect(four.every((k) => k.state === "home" || k.state === "dozing")).toBe(true);
  });

  it("splashes on the board and in the baby pool are up where the duck is", () => {
    for (const at of [0, 1]) {
      const g = calm();
      Object.assign(g, { trip: { phase: "pick", t: 0.8 * at, at, bounces: 0 }, gulped: 1 });
      g.press();
      expect(run(g, 4, () => g.happened.some((h) => h.what === "splash"))).toBe(true);
      expect(g.happened.find((h) => h.what === "splash")!.z).toBe(PLACES[at].z);
    }
  });
});

describe("what the pool says", () => {
  it("names the lit place, and what Space does there", () => {
    const at = (phase: "pick" | "there", place: number, bounces = 0) => promptText({ wind: -1, perched: phase === "there", trip: { phase, t: 0, at: place, bounces } }, "Space");
    expect(at("pick", 1)).toBe("Space: The baby pool!");
    expect(at("there", 0)).toBe("Space to bounce!");
    expect(at("there", 0, 2)).toBe("Space to dive!");
    expect(promptText({ wind: -1, perched: false, trip: null }, "Space")).toBe("");
  });
});

describe("the giant plug", () => {
  /** All four chains off, and the duck at the giant plug's buoy. */
  const pulled = () => { const g = calm(); g.unchain(); g.place(g.giant.x + 1.5, g.giant.y); g.step(DT); expect(g.finale).not.toBe(null); return g; };

  it("stays in while a chain still holds it", () => {
    const g = calm();
    for (const name of ["red", "yellow", "green"] as const) g.loose.add(name);
    g.place(g.giant.x + 1.5, g.giant.y);
    run(g, 2);
    expect(g.finale).toBe(null);
    expect(g.goals().some((k) => k.name === "giant")).toBe(false);
  });

  it("spins everything down, the duck last of all", () => {
    const g = pulled(), things = [...g.toys, ...g.bottles, ...g.round.list, ...g.buoys, g.lilo];
    expect(g.finale!.left).toBe(things.length);
    let last = things.length;
    run(g, FINALE.last - 0.2, () => {
      expect(g.finale!.left).toBeLessThanOrEqual(last);
      last = g.finale!.left;
      for (const o of [...things, g]) if (!inside(o)) throw new Error("out of the pool");
      expect(g.gulped).toBe(-1);
    });
    run(g, 0.9);
    expect(things.every((o) => g.finale!.size(o) === 0)).toBe(true);
    expect(run(g, 10, () => g.leaving)).toBe(true);
  });

  it("nobody can paddle or hop out of it in the end", () => {
    for (const how of ["away", "hop", "round"]) {
      const g = pulled();
      expect(run(g, 25, () => { const dx = g.x - g.giant.x, dy = g.y - g.giant.y; hold(g, how === "round" ? keysTo(-dy, dx) : keysTo(dx, dy)); if (how === "hop" && g.afloat) g.press(); return g.leaving; }), how).toBe(true);
    }
  });

  it("can be pulled in the middle of the other games", () => {
    const g = calm();
    g.unchain();
    for (const p of [g.red, g.yellow, g.green]) { g.place(p.x, p.y); g.step(DT); }
    g.stuff(5);
    g.toys[8].state = "swallowed";
    g.round.line = g.round.list.slice(0, 3);
    g.place(g.giant.x + 1.5, g.giant.y);
    g.step(DT);
    expect(g.toys.every((k) => k.state === "afloat" || k.state === "inside")).toBe(true);
    expect(g.round.line).toEqual([]);
    expect(run(g, 25, () => g.leaving)).toBe(true);
    g.restart();
    expect(g.finale).toBe(null);
    expect(g.giant.level).toBe(0);
  });
});

describe("remembering the chains", () => {
  it("reads back what was kept, and shrugs off anything else", () => {
    expect(chainsFrom('["blue","red"]')).toEqual(["red", "blue"]);
    for (const odd of [null, "", "{}", "null", "3", '["giant","cat"]', "not json"]) expect(chainsFrom(odd), String(odd)).toEqual([]);
  });
});
