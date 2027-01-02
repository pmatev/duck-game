import { describe, expect, it } from "vitest";
import { Lesson, type Hand } from "../../src/fingerHint";

const run = (l: Lesson, seconds: number, touching = false, dragging = false) => { const all: Hand[] = []; for (let i = 0; i < seconds * 60; i++) all.push(l.step(1 / 60, touching, dragging)); return all; };
const seen = (all: Hand[]) => all.some((h) => h.shown > 0.9);

describe("the hand that shows how to play", () => {
  it("drags to both sides, and rests now and then", () => {
    const l = new Lesson(), all = run(l, 7);
    expect(seen(all)).toBe(true);
    expect(Math.min(...all.map((h) => h.x))).toBeLessThan(-50);
    expect(Math.max(...all.map((h) => h.x))).toBeGreaterThan(50);
    expect(seen(run(l, 1).slice(-20).concat(run(l, 6)))).toBe(false);
    expect(seen(run(l, 4))).toBe(true);
  });
  it("shows tapping once dragging is learnt, and stops once both are", () => {
    const l = new Lesson();
    expect(l.part).toBe("drag");
    expect(seen(run(l, 1, true, true)), "out of the way of a finger").toBe(false);
    expect(l.part).toBe("tap");
    const all = run(l, 4);
    expect(all.some((h) => h.ring > 0.5)).toBe(true);
    expect(all.every((h) => h.x === 0)).toBe(true);
    l.tapped();
    expect(l.part).toBe("done");
    expect(seen(run(l, 30))).toBe(false);
  });
  it("doesn't need the tap again if that came first, and a brush of a finger isn't a drag", () => {
    const l = new Lesson();
    l.tapped();
    run(l, 0.2, true, true);
    expect(l.part).toBe("drag");
    run(l, 0.4, true, true);
    expect(l.part).toBe("done");
  });
});
