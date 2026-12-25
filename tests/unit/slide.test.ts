import { describe, expect, it } from "vitest";
import { SLIDE, SlideLevel } from "../../src/slide";
import { BROOD } from "../../src/slideDucklings";
import { WHIRL } from "../../src/slideWhirl";
import { FLUME, POOL, SlideCourse, slideThings } from "../../src/slideCourse";

const DT = 1 / 60;
const until = (g: SlideLevel, done: () => boolean, each?: () => void, most = 120) => { for (let i = 0; i < most * 60 && !done(); i++) { each?.(); g.step(DT); } };
/** Steer to an angle round the wall. */
const hold = (g: SlideLevel, a: number) => g.setStick(Math.max(-1, Math.min(1, 4 * (a - g.a) - 1.4 * g.av)), 0);

describe("water slide: the course", () => {
  const c = new SlideCourse();
  it("never runs through itself or into the ground", () => {
    for (let s = 0; s < c.length; s += 2) {
      const p = c.frame(s).pos.clone();
      expect(p.z).toBeGreaterThan(FLUME.radius + 1);
      for (let t = s + 24; t < c.length; t += 2) expect(p.distanceTo(c.frame(t).pos), `${s} and ${t}`).toBeGreaterThan(2 * FLUME.radius + 1);
    }
  });
  it("runs smoothly, with no kinks to jolt the duck", () => {
    for (let s = 1; s < c.length - 1; s += 0.5) expect(c.frame(s).along.clone().angleTo(c.frame(s + 0.5).along), `at ${s}`).toBeLessThan(0.1);
  });
  it("goes upside down three times, and ends level with the pool", () => {
    let loops = 0, over = false;
    for (let s = 0; s < c.length; s++) { const now = c.frame(s).up.z < -0.9; if (now && !over) loops++; over = now; }
    expect(loops).toBe(3);
    expect(c.place({ s: c.length + 5, a: 0, h: 0 }).z).toBeCloseTo(POOL.z);
  });
  it("lays everything on the slide, out of the pool", () => {
    for (const list of Object.values(slideThings(c))) for (const o of list) {
      expect(o.s).toBeLessThan(c.length);
      expect(Math.abs(o.a)).toBeLessThan(SLIDE.highest);
    }
  });
});

describe("water slide: riding it", () => {
  it("carries a duck that does nothing all the way to a stop on the pool", () => {
    const g = new SlideLevel();
    until(g, () => g.finished);
    expect(g.finished).toBe(true);
    expect(g.time).toBeGreaterThan(45); // a good long ride
    expect([...g.done]).toEqual(expect.arrayContaining(["loop", "twin2", "jump", "splash"]));
    expect(g.done.has("rings")).toBe(false); // (but there's plenty left to do)
    expect(g.done.has("bubbles")).toBe(false);
  });

  it("never gets stuck or lost, whatever is pressed", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const g = new SlideLevel();
      let r = seed;
      const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
      let i = 0;
      until(g, () => g.finished, () => {
        if (i++ % 25 === 0) g.setStick(rnd() * 2 - 1, rnd() * 2 - 1);
        if (rnd() < 0.05) g.press();
        const p = g.state();
        expect(Number.isFinite(p.x + p.y + p.z + p.speed)).toBe(true);
        expect(Math.abs(g.a)).toBeLessThanOrEqual(g.kind === "pool" ? 7 : SLIDE.highest);
        expect(g.v).toBeLessThan(50);
      });
      expect(g.finished, `seed ${seed}`).toBe(true);
    }
  });

  it("lets a player who goes for everything tick every goal in one ride", () => {
    const g = new SlideLevel(), all = [...g.things.bubbles, ...g.things.rings].sort((p, q) => p.s - q.s);
    until(g, () => g.finished, () => {
      hold(g, all.find((o) => o.s > g.s + 1)?.a ?? 0);
      if (g.afloat && g.things.noodles.some((o) => o.s > g.s && o.s < g.s + 0.25 * g.v)) g.press();
      if (g.kind === "gap" && g.flipping < 0) g.press();
      if (g.kind === "pool" && g.vh < 0 && g.h < 0.6) g.press();
    });
    expect(g.goals().filter((o) => !o.done)).toEqual([]);
    expect(g.score).toBeGreaterThan(2000);
  });

  it("plays the same on a slow screen as on a fast one", () => {
    const ends = [1 / 20, 1 / 60, 1 / 144].map((dt) => { const g = new SlideLevel(); while (g.s < 700) g.step(dt); return g.time; });
    for (const t of ends) expect(Math.abs(t - ends[1])).toBeLessThan(1);
  });

  it("can be steered up either wall, even against a bend", () => {
    for (const side of [-1, 1]) {
      const g = new SlideLevel();
      g.place(g.course.at.bend2.from);
      until(g, () => g.s > g.course.at.bend2.to, () => g.setStick(side, 0));
      expect(g.a * side).toBeGreaterThan(0.4);
    }
  });

  it("hops over a foam noodle, which slows a duck that doesn't", () => {
    const speeds = [true, false].map((hop) => {
      const g = new SlideLevel(), o = g.things.noodles[1];
      g.place(o.s - 8);
      until(g, () => g.s > o.s + 0.5, () => { if (hop && g.afloat && g.s > o.s - 5) g.press(); });
      return g.v;
    });
    expect(speeds[1]).toBeLessThan(0.75 * speeds[0]);
  });

  it("goes faster over the whoosh arrows", () => {
    const g = new SlideLevel();
    g.place(g.course.at.runIn.from);
    until(g, () => g.s > g.course.at.loop.from + 10);
    expect(g.v).toBeGreaterThan(SLIDE.flow + 3);
  });

  it("turns flips in the air, not on the water", () => {
    const g = new SlideLevel();
    g.place(g.course.at.jump2.from + 1);
    g.press();
    until(g, () => g.flips > 0, undefined, 2);
    expect(g.flips).toBe(1);
    g.place(g.course.at.alley.from);
    g.press();
    expect(g.flipping).toBe(-1);
  });

  it("skims further across the pool with well-timed presses", () => {
    const far = [true, false].map((good) => {
      const g = new SlideLevel();
      g.place(g.course.length - 20);
      until(g, () => g.finished, () => { if (good && g.kind === "pool" && g.vh < 0 && g.h < 0.6) g.press(); });
      return { s: g.s, skips: g.skips };
    });
    expect(far[0].s).toBeGreaterThan(far[1].s + 10);
    expect(far[0].skips).toBeGreaterThan(far[1].skips + 2);
  });

  it("comes down onto the water before it stops at the pool's far side", () => {
    const g = new SlideLevel();
    g.place(g.course.end - 8);
    g.v = 25; g.h = 1; g.vh = 6;
    until(g, () => g.rest >= 0);
    expect(g.h).toBe(0);
  });

  it("starts afresh", () => {
    const g = new SlideLevel();
    until(g, () => g.finished);
    g.restart();
    expect(g.state()).toMatchObject({ s: 2, bubbles: 0, rings: 0, score: 0, time: 0, finished: false });
  });
});

describe("water slide: the ducklings", () => {
  const off = (g: SlideLevel, i: number) => { const k = g.brood.list[i], c = g.course; return c.place(k).distanceTo(c.place(g)); };

  it("come down behind the duck all the way, whatever it does", () => {
    const g = new SlideLevel();
    let i = 0;
    until(g, () => g.rest >= 0, () => {
      if (i++ % 40 === 0) { g.setStick(Math.sin(i), 0); g.press(); }
      g.brood.list.forEach((k, n) => {
        expect(k.s).toBeLessThan(g.s);
        expect(g.s - k.s).toBeLessThan(BROOD.back + BROOD.gap * 5);
        expect(k.h).toBeGreaterThanOrEqual(0);
        expect(off(g, n)).toBeLessThan(14);
        if (g.kind !== "pool") expect(Math.abs(k.a)).toBeLessThan((FLUME.sides * Math.PI) / 180);
      });
    });
    expect(g.rest).toBeGreaterThanOrEqual(0);
  });

  it("hop where the duck hopped, flip where it flipped, and splash into the pool", () => {
    const g = new SlideLevel(), last = g.brood.list[BROOD.count - 1];
    g.place(g.course.at.jump3.from - 10);
    let flipped = false;
    const wet = new Set<number>();
    until(g, () => g.rest >= 0, () => {
      if (g.kind === "gap" && g.flips === 0 && g.flipping < 0) g.press();
      flipped ||= last.flipping > 0.3;
      g.brood.list.forEach((k, i) => { if (k.splashed && k.s > g.course.length) wet.add(i); });
    });
    expect(flipped).toBe(true);
    expect(wet.size).toBe(BROOD.count);
  });

  it("never jump sideways, however hard the duck steers", () => {
    for (const side of [-1, 1]) {
      const g = new SlideLevel();
      g.place(g.course.at.jump3.from - 10);
      until(g, () => g.whirl.on, () => {
        g.setStick(side, 0);
        const was = g.brood.list.map((k) => k.a);
        g.step(DT);
        // (on to the pool the two that were held down on the slide's wall swim out again)
        g.brood.list.forEach((k, i) => { if (k.s > g.course.length + 1) expect(Math.abs(k.a - was[i]), `duckling ${i} at ${k.s.toFixed(1)}`).toBeLessThan(0.4); });
      });
    }
  });

  it("gather round the duck when it stops", () => {
    const g = new SlideLevel();
    g.place(g.course.at.jump3.from - 10);
    until(g, () => g.whirl.on);
    g.brood.list.forEach((k, i) => {
      expect(off(g, i)).toBeCloseTo(BROOD.ring, 0);
      for (const o of g.brood.list) if (o !== k) expect(g.course.place(o).distanceTo(g.course.place(k))).toBeGreaterThan(0.8);
    });
  });

  it("drop in with the duck off the garden's wave, but not when sliding again", () => {
    const g = new SlideLevel(true);
    expect(g.h).toBe(SLIDE.dropped.h);
    g.step(DT);
    expect(g.cheer).toBe("Wheee!");
    until(g, () => g.afloat, undefined, 3);
    expect(g.afloat).toBe(true);
    g.restart();
    expect(g.h).toBe(0);
  });
});

describe("water slide: down the plughole", () => {
  /** The duck at rest at (s, a), with the plug about to go. */
  const settled = (s?: number, a = 0) => {
    const g = new SlideLevel();
    if (s === undefined) g.place(g.course.at.jump3.from - 10);
    else { g.place(s, a); g.v = 1; }
    until(g, () => g.whirl.on);
    return g;
  };

  it("shows the card first, then takes the ducklings down one by one and the duck last", () => {
    const g = new SlideLevel(), order: number[] = [];
    g.place(g.course.at.jump3.from - 10);
    let carded = 0;
    until(g, () => g.finished, () => { if (g.carded) carded += DT; order.push(...g.whirl.gone); });
    expect(carded).toBeGreaterThan(3);
    expect(g.carded).toBe(false);
    expect(g.finished).toBe(true);
    expect(order[order.length - 1]).toBe(BROOD.count);
    expect(new Set(order).size).toBe(BROOD.count + 1);
    for (const k of [...g.brood.list, g]) expect(k.down).toBe(1);
  });

  it.each([["the middle", 60, 0], ["the left side", 60, -7], ["the far end", 145, 0], ["the far corner", 145, 7]])("carries everyone round smoothly from %s, inside the pool", (_, along, a) => {
    const g = settled(new SlideLevel().course.length + along, a), c = g.course, all = [...g.brood.list, g];
    expect(g.whirl.s).toBeLessThanOrEqual(c.end - WHIRL.clear);
    expect(Math.abs(g.whirl.y)).toBeLessThanOrEqual(POOL.half - WHIRL.clear);
    until(g, () => g.finished, () => {
      const was = all.map((k) => c.place(k));
      g.step(DT);
      all.forEach((k, i) => { expect(c.place(k).distanceTo(was[i]) / DT, `rider ${i}`).toBeLessThan(16); });
    });
    expect(g.finished).toBe(true);
  });

  it("takes the same time on any screen, whatever is pressed", () => {
    const times = [20, 60, 144].map((hz) => { const g = settled(); let t = 0; while (!g.finished && t < 20) { g.press(); g.setStick(1, 1); g.step(1 / hz); t += 1 / hz; } return t; });
    for (const t of times) expect(t).toBeCloseTo(times[1], 0);
    expect(times[1]).toBeLessThan(8);
  });

  it("starts afresh from the middle of the whirlpool", () => {
    const g = settled();
    until(g, () => g.brood.list.some((k) => k.down === 1));
    g.restart();
    expect(g.whirl.on).toBe(false);
    expect(g.down).toBe(0);
    for (const k of g.brood.list) expect(k).toMatchObject({ down: 0, turn: 0 });
    for (let i = 0; i < 60; i++) g.step(DT);
    expect(g.s).toBeGreaterThan(8);
  });
});
