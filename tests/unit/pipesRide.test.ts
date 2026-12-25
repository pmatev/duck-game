/** The pipe ride as one line: pipes meeting in line, distances running on through joints, and foam floating across them. */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PipesLevel } from "../../src/pipes";
import { RideLine } from "../../src/pipesRide";
import { PipeSoap, SOAP } from "../../src/pipesSoap";

/** Ride to the kitchen with up held, calling `each` every step; the last button counts as caught after `wander` seconds. */
function ride(level: PipesLevel, wander: number, each: () => void) {
  level.keyDown("ArrowUp");
  for (let i = 0; i < 90 * 60 && !level.rideOver; i++) {
    level.step(1 / 60);
    if (i === wander * 60) { level.wind.caught = level.wind.need; level.wind.turnForHome(level.pipe); }
    each();
  }
  expect(level.rideOver, "rode all the way").toBe(true);
}

describe("pipes: joints", () => {
  it("every pipe meets the next exactly in line, so neither the walls nor the water kink there", () => {
    for (const seed of [1, 2, 3, 4]) {
      const level = new PipesLevel({ seed }), seen = new Set<string>();
      ride(level, 25, () => {
        level.pipes.forEach((a, i) => {
          const n = level.retired.has(i) ? -1 : level.pipeIndex(a.spec.next);
          const name = `${a.spec.name} into ${a.spec.next}`;
          if (n < 0 || seen.has(name)) return;
          seen.add(name);
          const end = a.at(a.length), start = level.pipes[n].at(0);
          expect(end.pos.distanceTo(start.pos), name).toBeLessThan(1e-6);
          expect(THREE.MathUtils.radToDeg(end.tangent.angleTo(start.tangent)), name).toBeLessThan(0.1);
          expect(THREE.MathUtils.radToDeg(end.up.angleTo(start.up)), name).toBeLessThan(0.1);
        });
      });
      expect(seen.size).toBeGreaterThan(5);
    }
  });
});

describe("pipes: the ride as one line", () => {
  it("the duck's distance along it only ever grows, never jumping where it passes from pipe to pipe", () => {
    const level = new PipesLevel({ seed: 2 }), line = new RideLine(level);
    // (as the view does: each piece as it's made, then the chute and the spiral once the way home reaches them)
    const placed = new Set<number>();
    const place = () => {
      line.link();
      for (const i of [0, ...level.wind.pieces]) if (!placed.has(i) && !level.retired.has(i)) { line.place(i); placed.add(i); }
      if (line.before(1) >= 0 && !placed.has(1)) { line.place(1); line.place(2); placed.add(1); }
    };
    place();
    let last = NaN;
    ride(level, 20, () => {
      place();
      const y = line.start(level.pipe) + level.s;
      if (level.mode !== "pipe") return;
      if (!Number.isNaN(last)) {
        expect(y).toBeGreaterThanOrEqual(last - 0.05);
        expect(y).toBeLessThan(last + 0.6);
      }
      last = y;
    });
    expect(last).toBeGreaterThan(100);
  });

  it("walking past a pipe's end carries on into the next, and back again", () => {
    const level = new PipesLevel({ need: 0 }), line = new RideLine(level), next = level.pipeIndex(level.pipes[0].spec.next), len = level.pipes[0].length;
    expect(line.walk(0, len + 2)).toEqual({ pipe: next, s: expect.closeTo(2) });
    expect(line.walk(next, -2)).toEqual({ pipe: 0, s: expect.closeTo(len - 2) });
    expect(line.walk(0, -5)).toEqual({ pipe: 0, s: 0 });
  });

  it("anything smoothed along it is the same at a joint from either side, and never steps", () => {
    const level = new PipesLevel({ need: 0 }), line = new RideLine(level), len = level.pipes[0].length, next = level.pipeIndex(level.pipes[0].spec.next);
    const step = (pipe: number) => (pipe === 0 ? 0 : 1);
    expect(line.smooth(0, len, step)).toBeCloseTo(line.smooth(next, 0, step), 9);
    let last = line.smooth(0, len - 3, step);
    expect(last).toBeCloseTo(0);
    for (let s = -3; s <= 3; s += 0.1) {
      const at = line.walk(0, len + s), v = line.smooth(at.pipe, at.s, step);
      expect(Math.abs(v - last)).toBeLessThan(0.15);
      last = v;
    }
    expect(last).toBeCloseTo(1);
  });
});

describe("pipes: soap foam along the ride", () => {
  const reach = { from: 0, to: 400 };

  it("floats on from pipe to pipe: riding along, only foam well behind the duck goes, and new foam only comes far ahead", () => {
    const soap = new PipeSoap(20, reach), known = new Set(soap.foam.puffs.map((p) => p.id)), foam = soap.foam;
    for (let y = 20; y < 200; y += 3 / 60) {
      const before = new Map(soap.foam.puffs.filter((p) => !p.bubbly).map((p) => [p.id, p.y]));
      soap.step(1 / 60, y, reach, undefined, () => 1.5);
      for (const p of soap.foam.puffs) if (!known.has(p.id)) { known.add(p.id); if (!p.bubbly && p.shown < 0.1) expect(p.y - y, "new foam").toBeGreaterThan(SOAP.ahead / 2); }
      const now = new Set(soap.foam.puffs.map((p) => p.id));
      // (puffs next to each other merge now and then, so one may go where it touched another)
      for (const [id, at] of before) if (!now.has(id) && at > y - SOAP.behind + 0.5) expect(soap.foam.puffs.some((p) => Math.abs(p.y - at) < 1.2), "gone near the duck without merging").toBe(true);
      expect(soap.foam.puffs.length).toBeGreaterThan(20);
    }
    expect(soap.foam, "the same foam all along").toBe(foam);
  });

  it("while the duck waits, foam keeps coming from upstream and never piles up at the end", () => {
    const soap = new PipeSoap(9, { from: 0, to: 25 }), start = soap.foam.puffs.length;
    for (let i = 0; i < 40 * 60; i++) soap.step(1 / 60, 9, { from: 0, to: 25 }, undefined, () => 1.2);
    expect(soap.foam.puffs.length).toBeGreaterThan(start * 0.6);
    expect(soap.atEnd()).toBeLessThan(0.4);
  });

  it("stays as thick in fast water as in slow, and a long pause doesn't bring a pile of it", () => {
    const soap = new PipeSoap(20, reach), near = (y: number) => soap.foam.puffs.filter((p) => p.y > y && p.y < y + 20).length;
    const slow = near(20);
    let y = 20, thick = 0, n = 0;
    for (; y < 350; y += 7 / 60) { soap.step(1 / 60, y, reach, undefined, () => 4.2); if (y > 120) { thick += near(y); n++; } }
    expect(thick / n).toBeGreaterThan(slow * 0.75);
    const before = soap.foam.puffs.length;
    soap.step(30, y, reach, undefined, () => 1.5);
    expect(soap.foam.puffs.length - before).toBeLessThan(3);
  });

  it("starts afresh only when the duck is put somewhere new", () => {
    const soap = new PipeSoap(20, reach), foam = soap.foam;
    soap.step(1 / 60, 120, reach, undefined, () => 1.5);
    expect(soap.foam).not.toBe(foam);
    for (const p of soap.foam.puffs) expect(Math.abs(p.y - 120)).toBeLessThan(SOAP.ahead + 1);
  });
});

describe("pipes: surfing across joints", () => {
  it("a duck riding a surge from pipe to pipe glides through each joint, never snapping ahead", () => {
    const level = new PipesLevel({ need: 0 });
    level.place("bath", 9);
    level.surge("bath", 1, 8.8);
    level.keyDown("ArrowUp");
    let last = level.pose().pos, pipe = level.pipe, crossed = 0;
    while (!level.rideOver && level.t < 40) {
      level.step(1 / 60);
      const { pos } = level.pose();
      // (the fastest surge runs at 9.5 units/s: 0.16 a step, and the duck eases onto its seat a little quicker)
      expect(pos.distanceTo(last), `at ${level.current.spec.name} ${level.s.toFixed(2)}`).toBeLessThan(0.4);
      expect(level.s).toBeGreaterThanOrEqual(0);
      if (level.pipe !== pipe && level.surfing) crossed++;
      last = pos;
      pipe = level.pipe;
    }
    expect(crossed, "joints crossed on the surge").toBeGreaterThanOrEqual(3);
  });
});
