import { describe, expect, it } from "vitest";
import { bumpWaveHeight, WAVES, Waves } from "../../src/waves";

// The real tub's water: 15.8 x 6.3 units
const TUB = { minX: -7.9, maxX: 7.9, minY: -3.15, maxY: 3.15 };
const DT = 1 / 60;
const run = (w: Waves, seconds: number, each?: (t: number) => void) => {
  for (let i = 1; i <= Math.round(seconds * 60); i++) { w.update(DT); each?.(i * DT); }
};
/** A straight swell across the tub's width, starting at x (a long hump, so it travels as a line). */
const lineSwell = (w: Waves, x: number, height = 0.4) => w.splash(x, 0, height, 20, 0.6, Math.PI / 2);
/** Where along the tub's middle the water is highest. */
const crestX = (w: Waves) => {
  let best = -Infinity, at = 0;
  for (let x = TUB.minX; x <= TUB.maxX; x += 0.05) { const h = w.heightAt(x, 0); if (h > best) { best = h; at = x; } }
  return at;
};

describe("Waves", () => {
  it("is flat and still with nothing happening", () => {
    const w = new Waves(TUB);
    run(w, 2);
    expect(w.peak()).toBe(0);
    expect(w.sample(1, 1)).toEqual({ height: 0, slopeX: 0, slopeY: 0, flowX: 0, flowY: 0 });
  });

  it("a swell travels across the tub at about the set speed", () => {
    const w = new Waves(TUB);
    lineSwell(w, -4);
    let best = 0, when = 0;
    run(w, 3.5, (t) => { const h = w.heightAt(2, 0); if (h > best) { best = h; when = t; } });
    const speed = 6 / when; // the crest passes 6 units away
    expect(speed).toBeGreaterThan(WAVES.speed * 0.9);
    expect(speed).toBeLessThan(WAVES.speed * 1.1);
  });

  it("bounces off the far end and comes back", () => {
    const w = new Waves(TUB);
    lineSwell(w, 4);
    let farthest = -Infinity, cameBack = false;
    run(w, 4, () => {
      const x = crestX(w);
      farthest = Math.max(farthest, x);
      if (farthest > 7 && x < 3) cameBack = true;
    });
    expect(farthest).toBeGreaterThan(7);
    expect(cameBack).toBe(true);
  });

  it("pushes floating things the way it travels, uphill side ahead", () => {
    const w = new Waves(TUB);
    lineSwell(w, -6);
    run(w, 1);
    const at = w.sample(crestX(w), 0);
    expect(at.height).toBeGreaterThan(0.1);
    expect(at.flowX).toBeGreaterThan(0.1);
    expect(Math.abs(at.flowY)).toBeLessThan(0.02);
    const ahead = w.sample(crestX(w) + 0.6, 0), behind = w.sample(crestX(w) - 0.6, 0);
    expect(ahead.slopeX).toBeLessThan(0); // downhill in front of the crest
    expect(behind.slopeX).toBeGreaterThan(0);
  });

  it("keeps the water level the same", () => {
    const w = new Waves(TUB);
    w.splash(-5, 1, 0.8);
    run(w, 3);
    const mean = w.h.reduce((a, b) => a + b, 0) / w.h.length;
    expect(Math.abs(mean)).toBeLessThan(1e-4);
  });

  it("fades over a few crossings, then settles flat", () => {
    const w = new Waves(TUB);
    lineSwell(w, -6);
    run(w, 1);
    const early = w.peak();
    run(w, 5);
    expect(w.peak()).toBeGreaterThan(early * 0.3); // still rideable after crossing the tub
    run(w, 30);
    expect(w.peak()).toBeLessThan(0.02);
  });

  it("steps at a fixed rate whatever the frame rate", () => {
    const a = new Waves(TUB), b = new Waves(TUB);
    a.splash(0, 0, 0.5);
    b.splash(0, 0, 0.5);
    for (let i = 0; i < 60; i++) a.update(1 / 60);
    for (let i = 0; i < 30; i++) b.update(1 / 30);
    expect(b.heightAt(2, 0)).toBeCloseTo(a.heightAt(2, 0), 6);
  });

  it("only hard bumps raise a big wave, harder ones much more", () => {
    expect(bumpWaveHeight(0.2)).toBe(0);
    expect(bumpWaveHeight(0.5)).toBeGreaterThan(0);
    expect(bumpWaveHeight(1)).toBeCloseTo(WAVES.bumpHeight);
    expect(bumpWaveHeight(1)).toBeGreaterThan(bumpWaveHeight(0.6) * 3);
  });

  it("a hard bump against an end sends a big wave back along the tub", () => {
    const w = new Waves(TUB);
    w.bump(7.15, 0, 1, "x", 1); // the duck at the right end, after a full run-up
    let best = 0;
    run(w, 2.5, () => { best = Math.max(best, w.heightAt(0, 0)); });
    expect(best).toBeGreaterThan(0.2); // still a big swell by the middle of the tub
    const soft = new Waves(TUB);
    soft.bump(7.15, 0, 0.2, "x");
    expect(soft.peak()).toBe(0);
  });

  it("a longer run-up makes a much bigger wave from the same bump", () => {
    const short = new Waves(TUB), long = new Waves(TUB);
    short.bump(7.15, 0, 1, "x", 0);
    long.bump(7.15, 0, 1, "x", 1);
    expect(long.peak()).toBeCloseTo(short.peak() * (WAVES.runUpHigh / WAVES.runUpLow), 3);
  });
});
