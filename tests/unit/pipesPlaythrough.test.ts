/**
 * Play-testing the whole pipe ride: a keys-only player can do every goal, and random play never breaks the level or
 * stops the duck getting to the kitchen.
 */
import { describe, expect, it } from "vitest";
import { GOALS, LOST, PipesLevel } from "../../src/pipes";
import { seededRand } from "../../src/pipesWind";

const DT = 1 / 60;
const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

/** Hold just these arrow keys (and centre the stick). */
function hold(l: PipesLevel, ...keys: string[]) {
  for (const k of ARROWS) if (!keys.includes(k)) l.keyUp(k);
  for (const k of keys) l.keyDown(k);
  l.setStick(0, 0);
}

describe("pipes play-through", () => {
  it("every goal is reachable with the controls alone: the U-bend, five buttons, the spiral and the lost things", () => {
    const l = new PipesLevel();
    for (let i = 0; i < 60 * 300 && !l.rideOver; i++) {
      // Paddle all the way, steering up the wall for the next button or lost thing ahead
      const ahead = [...l.wind.buttons.filter((b) => !b.taken && b.pipe === l.pipe), ...LOST.filter((t) => !l.found.has(t.name) && t.pipe === l.current.spec.name)];
      const next = ahead.filter((b) => b.s > l.s - 0.3 && b.s - l.s < 14).sort((a, b) => a.s - b.s)[0];
      const want = l.mode === "pipe" && next ? next.angle : 0;
      hold(l, "ArrowUp", ...(want > l.angle + 4 ? ["ArrowRight"] : want < l.angle - 4 ? ["ArrowLeft"] : []));
      l.step(DT);
    }
    expect(l.rideOver).toBe(true);
    expect(l.goals().filter((g) => !g.done).map((g) => g.label)).toEqual([]);
    expect(l.goals().length).toBe(GOALS.length);
    expect(l.t, "a minute or two of riding").toBeLessThan(150);
  });

  it.each([1, 2, 3])("seed %i: random play never breaks the ride, and the duck always gets to the kitchen", (seed) => {
    const l = new PipesLevel({ seed, need: 2 }), r = seededRand(seed);
    let left = 0, rides = 0;
    for (let i = 0; i < 60 * 240; i++) {
      if ((left -= DT) <= 0) {
        left = 0.2 + r() * 3;
        const k = r();
        hold(l);
        if (k < 0.5) hold(l, ...ARROWS.filter(() => r() < 0.4));
        else if (k < 0.8) { const a = r() * 2 * Math.PI, m = r(); l.setStick(Math.cos(a) * m, Math.sin(a) * m); }
        else if (k < 0.85) { l.keyDown("Space"); l.keyUp("Space"); }
      }
      l.step(DT);
      for (const [k, v] of Object.entries(l.state())) if (typeof v === "number") expect(Number.isFinite(v), k).toBe(true);
      expect(l.s, "(a surge carrying it over a joint seats it just behind the front)").toBeGreaterThan(-1);
      expect(l.s).toBeLessThanOrEqual(l.current.length);
      if (l.rideOver) { rides++; l.restart(); }
    }
    expect(rides).toBeGreaterThan(0);
  });
});
