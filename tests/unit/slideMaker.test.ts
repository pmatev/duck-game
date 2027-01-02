import { describe, expect, it } from "vitest";
import { SLIDE, SlideLevel } from "../../src/slide";
import { FIRST, FLUME, POOL, type SlideCourse } from "../../src/slideCourse";
import { chooseSlide, makeSlide } from "../../src/slideMaker";

const SEEDS = [...Array.from({ length: 40 }, (_, i) => String(i + 1)), ...Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`)];
const slides = SEEDS.map((seed) => ({ seed, c: makeSlide(seed) }));
/** What it's made of: two slides with the same signature would feel the same. */
const signature = (c: SlideCourse) => c.stretches.map((s) => `${s.name}${Math.round(s.to - s.from)}`).join(" ");
/** Ride it like someone going for everything. */
const ride = (c: SlideCourse) => {
  const g = new SlideLevel(false, c), all = [...g.things.bubbles, ...g.things.rings].sort((p, q) => p.s - q.s);
  for (let i = 0; i < 120 * 60 && g.rest < 0; i++) {
    g.setStick(Math.max(-1, Math.min(1, 4 * ((all.find((o) => o.s > g.s + 1)?.a ?? 0) - g.a) - 1.4 * g.av)), 0);
    if (g.afloat && g.things.noodles.some((o) => o.s > g.s && o.s < g.s + 0.25 * g.v)) g.press();
    if (g.kind === "gap" && g.flipping < 0) g.press();
    if (g.kind === "pool" && g.vh < 0 && g.h < 0.6) g.press();
    g.step(1 / 60);
  }
  return g;
};

describe("new slides", () => {
  it("are the same for the same seed, and all different otherwise", () => {
    expect(signature(makeSlide("7"))).toBe(signature(makeSlide("7")));
    expect(new Set(slides.map(({ c }) => signature(c))).size).toBe(slides.length);
    for (const { seed, c } of slides) expect(c.plan, `gave up on ${seed}`).not.toBe(FIRST);
  });

  it("never run through themselves, the ground, the tower or the pool", () => {
    for (const { seed, c } of slides) {
      const spots = Array.from({ length: Math.floor(c.length / 3) }, (_, i) => ({ s: 3 * i, p: c.frame(3 * i).pos.clone() })), pool = c.frame(c.length + POOL.long / 2 - POOL.in).pos;
      let near = Infinity;
      for (const [i, { s, p }] of spots.entries()) {
        expect(p.z, seed).toBeGreaterThan(FLUME.radius + 1);
        if (s > 60) expect(Math.hypot(p.x, p.y), `${seed} at the tower`).toBeGreaterThan(14);
        if (s < c.length - 80 && Math.hypot(p.x - pool.x, p.y - pool.y) < POOL.half) expect(p.z, `${seed} over the pool`).toBeGreaterThan(POOL.z + 15);
        expect(Math.hypot(p.x - c.mid.x, p.y - c.mid.y), `${seed} in the hills`).toBeLessThan(330);
        for (let j = i + 9; j < spots.length; j++) near = Math.min(near, p.distanceTo(spots[j].p));
      }
      expect(near, seed).toBeGreaterThan(2 * FLUME.radius);
    }
  });

  it("run smoothly, always with a loop and a jump, and end level with the pool", () => {
    for (const { seed, c } of slides) {
      for (let s = 1; s < c.length - 1; s += 0.5) expect(c.frame(s).along.angleTo(c.frame(s + 0.5).along), `${seed} at ${s}`).toBeLessThan(0.1);
      expect(c.marks.some((m) => m.goal === "loop"), seed).toBe(true);
      expect(c.kinds.filter((k) => k.kind === "gap").length, seed).toBeGreaterThan(1);
      expect(c.place({ s: c.length + 5, a: 0, h: 0 }).z).toBeCloseTo(POOL.z);
    }
  });

  it("can have every ring caught and nearly every bubble, in about the time the first slide takes", () => {
    for (const { seed, c } of slides) {
      const g = ride(c);
      expect(g.rest, seed).toBeGreaterThanOrEqual(0);
      expect(g.time, seed).toBeGreaterThan(38);
      expect(g.time, seed).toBeLessThan(75);
      expect(g.threaded.size, `rings on ${seed}`).toBe(g.things.rings.length);
      expect(g.popped.size / g.things.bubbles.length, `bubbles on ${seed}`).toBeGreaterThan(0.75);
      for (const list of Object.values(g.things)) for (const o of list) { expect(o.s).toBeLessThan(c.length); expect(Math.abs(o.a)).toBeLessThan(SLIDE.highest); }
    }
  });
});

describe("which slide it is", () => {
  const today = "2026-12-30";
  it("is the first until that has been ridden, and then a new one each time", () => {
    expect(chooseSlide(null, today, false).which).toBe("first");
    const seeds = Array.from({ length: 5 }, () => chooseSlide(null, today, true));
    expect(seeds.every((c) => c.which === "new")).toBe(true);
    expect(new Set(seeds.map((c) => c.seed)).size).toBeGreaterThan(1);
  });
  it("is the one the address asks for", () => {
    expect(chooseSlide("first", today, true).which).toBe("first");
    expect(chooseSlide(today, today, false)).toEqual({ which: "day", seed: today });
    expect(chooseSlide("4711", today, true)).toEqual({ which: "new", seed: "4711" });
  });
});
