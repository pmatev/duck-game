/** Each of the swimming pool's twenty goals can be done with the controls a player has, and isn't given away for less. */
import { describe, expect, it } from "vitest";
import { PoolLevel, type Toy } from "../../src/pool";
import { GOAL, POOL_GOALS, type PoolGoal } from "../../src/poolGoals";
import { PLACES, type PlaceName } from "../../src/poolTrips";
import { feedKeys, keysTo, letGoNow, roundUpKeys } from "../play/poolBot";

const DT = 1 / 60;
const run = (g: PoolLevel, seconds: number, each: () => boolean | void = () => {}) => { for (let i = 0; i < seconds * 60; i++) { if (each()) return true; g.step(DT); } return false; };
const hold = (g: PoolLevel, keys: string[]) => { g.releaseAll(); for (const k of keys) g.keyDown(k); };
const calm = () => { const g = new PoolLevel(); g.round.settle(); g.place(0, 2); return g; };
const swimTo = (g: PoolLevel, x: number, y: number, until: () => boolean, seconds = 20) => { const ok = run(g, seconds, () => { hold(g, keysTo(x - g.x, y - g.y)); return until(); }); g.releaseAll(); return ok; };
/** Wind up on the slingshot and let go when `ready`. */
const fling = (g: PoolLevel, ready: () => boolean) => { g.place(g.yellow.x, g.yellow.y - 1); expect(run(g, 15, ready)).toBe(true); g.press(); };
const wayOf = (g: PoolLevel) => Math.atan2(g.vy, g.vx);
const near = (a: number, b: number, by: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < by;
/** Down the blue plughole and out at a place. */
const goTo = (g: PoolLevel, name: PlaceName) => {
  g.place(g.blue.x, g.blue.y);
  expect(run(g, 12, () => g.trip?.phase === "pick" && PLACES[g.trip.at].name === name)).toBe(true);
  g.press();
  expect(run(g, 5, () => g.perched)).toBe(true);
};
/** Off the diving board, steering in the air for `at`. */
const dive = (g: PoolLevel, at?: () => { x: number; y: number }) => {
  goTo(g, "board");
  for (let i = 0; i < 3; i++) { g.press(); g.step(DT); run(g, 4, () => { if (at && g.diving) hold(g, keysTo(at().x - g.x, at().y - g.y)); return !g.air; }); }
  g.releaseAll();
};
/** Gather toys round the red plug for a while without pulling it, then pull it and feed it. */
const gather = (g: PoolLevel, seconds: number) => {
  g.place(-10, 0);
  run(g, seconds, () => { hold(g, Math.hypot(g.x - g.red.x, g.y - g.red.y) < 3.2 ? keysTo(g.x - g.red.x, g.y - g.red.y) : feedKeys({ ...g.state(), red: 1 }, g.red)); });
  expect(g.red.out).toBe(0);
  run(g, 70, () => { hold(g, feedKeys(g.state(), g.red)); return g.hiccup >= 0; });
};
const rings = (g: PoolLevel) => g.toys.filter((k) => k.kind === "ring");

/** What a player does for each goal. */
const DO: Record<PoolGoal, (g: PoolLevel) => void> = {
  feed: (g) => { run(g, 60, () => { hold(g, feedKeys(g.state(), g.red)); return g.done.has("feed"); }); },
  pop: (g) => { swimTo(g, g.red.x, g.red.y, () => g.gulped >= 0); run(g, 2); },
  burp: (g) => { run(g, 60, () => { hold(g, feedKeys(g.state(), g.red)); return g.hiccup >= 0; }); swimTo(g, g.red.x, g.red.y, () => g.done.has("burp"), 4); },
  fling: (g) => { swimTo(g, g.yellow.x, g.yellow.y, () => g.wind > 0.3); g.press(); run(g, 1); },
  three: (g) => { run(g, 60, () => { hold(g, roundUpKeys(g.state(), g.green)); return g.done.has("three"); }); },
  baby: (g) => goTo(g, "baby"),
  lilo: (g) => goTo(g, "lilo"),
  dive: (g) => dive(g),
  ring: (g) => {
    const [r] = rings(g);
    swimTo(g, r.x, r.y, () => Math.hypot(r.x - g.x, r.y - g.y) < 2.4);
    g.press();
    swimTo(g, r.x, r.y, () => g.done.has("ring"), 1.5);
  },
  feast: (g) => gather(g, 20),
  strike: (g) => { for (let i = 0; i < 40 && !g.done.has("strike"); i++) { fling(g, () => g.wind >= 1 && near(g.aim.off, -0.6 + 0.03 * i, 0.02)); g.step(DT); run(g, 12, () => g.since < 0 && !g.skimming && g.yellow.level <= 0); } },
  bowl: (g) => { goTo(g, "lilo"); run(g, 12, () => { hold(g, keysTo(20 - g.lilo.x, 5 - g.lilo.y)); return g.done.has("bowl"); }); },
  line: (g) => { run(g, 90, () => { hold(g, roundUpKeys(g.state(), g.green)); return g.done.has("line"); }); },
  far: (g) => { fling(g, () => g.wind >= 1 && near(wayOf(g), Math.PI, 0.05)); run(g, 8); },
  whirls: (g) => { for (const p of [g.green, g.red, g.yellow, g.blue]) swimTo(g, p.x, p.y, () => { if (g.wind >= 0) g.press(); return p.out > 0; }); },
  giant: (g) => { g.unchain(); swimTo(g, g.giant.x, g.giant.y, () => g.finale !== null); },
  bank: (g) => { for (let i = 0; i < 40 && !g.done.has("bank"); i++) { fling(g, () => g.wind >= 1 && near(wayOf(g), 0.1 + 0.04 * i, 0.02)); run(g, 7); } },
  quick: (g) => DO.line(g),
  banquet: (g) => gather(g, 40),
  bullseye: (g) => { const [r] = rings(g); Object.assign(r, { x: 13, y: -2, homeX: 13, homeY: -2 }); dive(g, () => r); },
};

describe("the pool's goals", () => {
  it("there are twenty, each in its own few words", () => {
    expect(POOL_GOALS).toHaveLength(20);
    expect(new Set(POOL_GOALS.map((g) => g.label)).size).toBe(20);
    for (const { label } of POOL_GOALS) expect(label.length, label).toBeLessThanOrEqual(46);
  });

  for (const { id } of POOL_GOALS) it(`${id} can be done`, () => {
    const g = calm();
    expect([...g.done]).toEqual([]);
    DO[id](g);
    expect([...g.done]).toContain(id);
  });

  it("paddling about for a minute, away from the plugs, does none of them", () => {
    const g = calm();
    let i = 0;
    run(g, 60, () => { hold(g, i++ % 240 < 120 ? ["ArrowRight"] : ["ArrowLeft"]); });
    expect([...g.done]).toEqual([]);
  });

  it("a fling that was paddled along doesn't count for the far end", () => {
    const g = calm();
    fling(g, () => g.wind >= 1 && near(wayOf(g), Math.PI, 0.05));
    hold(g, ["ArrowLeft"]);
    run(g, 8);
    expect(g.x).toBeLessThan(0);
    expect(g.done.has("far")).toBe(false);
  });

  it("a bottle knocked straight on doesn't count as off the side, even if the duck comes back for more", () => {
    const g = calm();
    fling(g, () => letGoNow(g.state()));
    run(g, 5);
    expect(g.last.down + g.down).toBeGreaterThan(0);
    expect(g.done.has("bank")).toBe(false);
  });
});

it("a bounce off the side is forgotten once the duck goes down a plughole", () => {
  const g = calm();
  goTo(g, "lilo");
  g.place(g.red.x + 3, g.red.y);
  g.red.out = 30; g.red.level = 1;
  Object.assign(g, { flight: { banked: true, paddled: false }, x: g.red.x, y: g.red.y, vx: 7 });
  expect(run(g, 3, () => { Object.assign(g, { x: g.red.x, y: g.red.y }); return g.gulped >= 0; })).toBe(true);
  expect((g as unknown as { flight: unknown }).flight).toBe(null);
});

describe("sitting in a rubber ring", () => {
  const seated = () => { const g = calm(), [r] = rings(g) as [Toy]; g.place(r.x, r.y - 0.2); Object.assign(g, { air: true, h: 1, vh: 0 }); run(g, 0.5); expect(g.worn).toBe(r); return { g, r }; };

  it("goes along with the duck, and comes off when it hops", () => {
    const { g, r } = seated(), from = r.x;
    hold(g, ["ArrowRight"]);
    run(g, 1.5);
    expect(r.x).toBeGreaterThan(from + 3);
    expect(Math.hypot(r.x - g.x, r.y - g.y)).toBeLessThan(0.2);
    g.press();
    run(g, 0.2);
    expect(g.worn).toBe(null);
  });

  for (const [how, keys] of [["standing still", []], ["paddling on", ["ArrowRight"]]] as const) it(`stays off once it has hopped out, ${how}, and can be put on again`, () => {
    const { g, r } = seated();
    hold(g, [...keys]);
    run(g, 0.5);
    g.press();
    run(g, 1.5);
    expect(g.air).toBe(false);
    expect(g.worn).toBe(null);
    g.releaseAll();
    swimTo(g, g.x + 4, g.y, () => Math.hypot(r.x - g.x, r.y - g.y) > r.r + 1, 5);
    Object.assign(g, { x: r.x, y: r.y, vx: 0, vy: 0, air: true, h: 1, vh: 0 });
    run(g, 0.5);
    expect(g.worn).toBe(r);
  });

  it("doesn't stop the duck or the ring going down plugholes", () => {
    const { g } = seated();
    expect(swimTo(g, g.red.x, g.red.y, () => g.gulped >= 0)).toBe(true);
    g.step(DT);
    expect(g.worn).toBe(null);
  });
});

it("a lilo the duck hops off among the bottles is eased clear of them", () => {
  const g = calm();
  goTo(g, "lilo");
  Object.assign(g.lilo, { x: 20, y: 5 });
  g.step(DT);
  g.press();
  let last = g.lilo.x, most = 0;
  run(g, 3, () => { most = Math.max(most, Math.abs(g.lilo.x - last)); last = g.lilo.x; });
  expect(most).toBeLessThan((2 * GOAL.easeOut) / 60 + 0.1);
});
