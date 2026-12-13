import { describe, expect, it } from "vitest";
import { FOAM, Foam } from "../../src/foam";

const B = { minX: -7.9, maxX: 7.9, minY: -3.15, maxY: 3.15 };
const DT = 1 / 60;
const run = (f: Foam, seconds: number, duck?: { x: number; y: number; vx: number; vy: number }) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    if (duck) { duck.x += duck.vx * DT; duck.y += duck.vy * DT; }
    f.step(DT, duck);
  }
};
/** A foam with only the given puffs in it. */
const only = (puffs: [number, number, number][]) => {
  const f = new Foam(B, 1, undefined, puffs.length);
  puffs.forEach(([x, y, r], i) => Object.assign(f.puffs[i], { x, y, r, shown: r, vx: 0, vy: 0 }));
  return f;
};

describe("Foam", () => {
  it("starts in clumps, clear of the duck, all on the water", () => {
    const f = new Foam(B, 7, { x: 1, y: -0.3 });
    const s = f.state({ x: 1, y: -0.3 });
    expect(s.count).toBe(FOAM.count);
    expect(s.clumps).toBeLessThanOrEqual(FOAM.clumps);
    expect(s.duckGap).toBeGreaterThan(0);
    expect(s.inside).toBe(true);
  });

  it("is the same every run with the same seed", () => {
    const a = new Foam(B, 7), b = new Foam(B, 7);
    run(a, 10); run(b, 10);
    expect(a.puffs).toEqual(b.puffs);
  });

  it("a lone puff drifts about on the current and stays in the tub", () => {
    const f = only([[0, 0, 0.3]]);
    let far = 0;
    for (let s = 0; s < 40; s++) {
      run(f, 1);
      far = Math.max(far, Math.hypot(f.puffs[0].x, f.puffs[0].y));
      expect(f.state().inside).toBe(true);
    }
    expect(far).toBeGreaterThan(1);
  });

  it("nearby puffs pull together into one clump and then drift as one", () => {
    const f = only([[0, 0, 0.3], [0.8, 0, 0.3]]); // a little gap between them
    run(f, 3);
    const [a, b] = f.puffs;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(a.r + b.r);
    expect(f.clumpCount()).toBe(1);
  });

  it("resting puffs merge into bigger ones, keeping the total amount of foam", () => {
    const f = new Foam(B, 7);
    const area = f.state().area;
    run(f, 60);
    const s = f.state();
    expect(s.merges).toBeGreaterThan(5);
    expect(s.count).toBeLessThan(FOAM.count);
    expect(s.biggest).toBeLessThanOrEqual(FOAM.maxR + 1e-9);
    expect(s.area).toBeCloseTo(area, 6);
  });

  it("the duck shoves a puff out of its way softly, never running through it", () => {
    const f = only([[0, 0, 0.35]]);
    const duck = { x: -3, y: 0.05, vx: 2, vy: 0 };
    let closest = Infinity, squish = 0;
    for (let i = 0; i < 150; i++) {
      run(f, DT, duck);
      const p = f.puffs[0];
      closest = Math.min(closest, Math.hypot(p.x - duck.x, p.y - duck.y));
      squish = Math.max(squish, p.squish);
    }
    expect(f.puffs[0].x).toBeGreaterThan(1.5); // carried along ahead of the duck
    expect(closest).toBeGreaterThanOrEqual(FOAM.duckR + 0.35 * 0.2 - 1e-6); // squashed a little, never overlapped
    expect(squish).toBeGreaterThan(0.3); // and it squashes and wobbles from the hit
  });

  it("a hard bump breaks a big puff in two; a gentle nudge does not", () => {
    const hard = only([[0, 0, 0.45]]);
    run(hard, 1.5, { x: -1.5, y: 0.1, vx: 2, vy: 0 });
    expect(hard.splits).toBe(1);
    expect(hard.state().area).toBeCloseTo(Math.PI * 0.45 ** 2, 6);
    const gentle = only([[0, 0, 0.45]]);
    run(gentle, 4, { x: -1.5, y: 0.1, vx: 0.4, vy: 0 });
    expect(gentle.splits).toBe(0);
  });

  it("a puff pinned against a side squeezes out along it instead of the duck running through it", () => {
    const f = only([[7.4, 0, 0.28]]); // dead ahead (so the push alone never moves it sideways), too small to break
    const duck = { x: 5, y: 0, vx: 2, vy: 0 };
    let closest = Infinity;
    for (let i = 0; i < 120; i++) {
      run(f, DT, duck);
      duck.x = Math.min(duck.x, B.maxX - 0.75); // the duck stops at its own edge gap
      const p = f.puffs[0];
      closest = Math.min(closest, Math.hypot(p.x - duck.x, p.y - duck.y) - FOAM.duckR - p.r * 0.2);
    }
    expect(closest).toBeGreaterThanOrEqual(-1e-6);
    expect(f.state().inside).toBe(true);
  });

  it("two puffs dropped on exactly the same spot drift apart", () => {
    const f = only([[0, 0, 0.4], [0, 0, 0.4]]); // too big to merge
    run(f, 1);
    const [a, b] = f.puffs;
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.2);
  });

  it("never lets a puff leave the water, even when pinned against a side", () => {
    const f = only([[7.4, 0, 0.4], [7.0, 0.3, 0.3]]);
    run(f, 4, { x: 4, y: 0, vx: 2, vy: 0 });
    expect(f.state().inside).toBe(true);
    for (const p of f.puffs) expect(p.x + p.r * 0.7).toBeLessThanOrEqual(B.maxX - FOAM.wallPad + 1e-9);
  });

  it("keeps a lively mix over a long bath: merging and fizzing balance out", () => {
    const f = new Foam(B, 7);
    run(f, 600);
    const s = f.state();
    expect(s.count).toBeGreaterThan(15);
    expect(s.count).toBeLessThanOrEqual(FOAM.maxCount);
    expect(s.splits).toBeGreaterThan(0);
  });
});

describe("Foam mixed with loose bubbles", () => {
  /** A mixed foam holding only the given clusters: [x, y, r, bubbly]. */
  const mixed = (puffs: [number, number, number, boolean][]) => {
    const f = new Foam(B, 1, undefined, puffs.length, { bubbles: 0.5 });
    puffs.forEach(([x, y, r, bubbly], i) => Object.assign(f.puffs[i], { x, y, r, shown: r, vx: 0, vy: 0, bubbly }));
    return f;
  };

  it("starts with about the asked-for share of bubble clusters; plain foam has none", () => {
    const f = new Foam(B, 7, undefined, FOAM.count, { bubbles: 0.4 });
    expect(f.state().bubbly / FOAM.count).toBeGreaterThan(0.25);
    expect(f.state().bubbly / FOAM.count).toBeLessThan(0.55);
    expect(new Foam(B, 7).state().bubbly).toBe(0);
  });

  it("the duck pops bubbles it touches, but only pushes foam", () => {
    const f = mixed([[0, 0.5, 0.25, true], [0, -0.5, 0.25, false]]);
    run(f, 0.7, { x: -1.5, y: 0, vx: 2, vy: 0 }); // reaches them after about half a second
    expect(f.popped).toBe(1);
    expect(f.puffs.filter((p) => p.bubbly)).toHaveLength(0);
    expect(f.puffs.filter((p) => !p.bubbly)).toHaveLength(1); // the foam got shoved, not popped
    expect(f.pops).toHaveLength(1); // a burst to show...
    run(f, FOAM.popLife + 0.1);
    expect(f.pops).toHaveLength(0); // ...that fades
  });

  it("bubbles drift right past the duck without popping until it actually touches them", () => {
    const f = mixed([[0, 0, 0.25, true]]);
    run(f, 1, { x: 0, y: FOAM.duckR + 0.25 + 0.3, vx: 0, vy: 0 });
    expect(f.popped).toBe(0);
  });

  it("popped bubbles froth back up off the foam, away from the duck", () => {
    const f = new Foam(B, 7, undefined, FOAM.count, { bubbles: 0.4 });
    const target = f.state().bubbly;
    f.puffs.splice(0, f.puffs.length, ...f.puffs.filter((p) => !p.bubbly)); // pop them all
    const duck = { x: 0, y: 0, vx: 0, vy: 0 };
    let nearDuck = 0;
    for (let i = 0; i < 120 * 60; i++) {
      const before = new Set(f.puffs.map((p) => p.id));
      f.step(DT, duck);
      for (const p of f.puffs) if (!before.has(p.id) && Math.hypot(p.x - duck.x, p.y - duck.y) < FOAM.duckR + 0.5) nearDuck++;
    }
    expect(f.state().bubbly).toBeGreaterThan(target * 0.8);
    expect(f.state().bubbly).toBeLessThanOrEqual(target);
    expect(nearDuck).toBe(0);
  });

  it("bubbles and foam clump together but never merge into each other", () => {
    const f = mixed([[0, 0, 0.2, true], [0.3, 0, 0.2, false]]);
    for (let i = 0; i < 20; i++) run(f, 30);
    expect(f.merges).toBe(0);
  });
});
