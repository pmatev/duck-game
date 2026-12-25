/** The garden, rough version (?level=garden): ride the stream down to the pond, gathering ducklings, and bring them home to Mum. */
import type { GardenState } from "../../src/garden";
import type { SlideState } from "../../src/slide";
import { expect, test, type Game } from "./game";

const state = (game: Game) => game.state() as unknown as Promise<GardenState>;
const garden = (game: Game, call: string, ...args: unknown[]) => game.page.evaluate(([c, a]) => (window as any).__game.garden[c as string](...(a as unknown[])), [call, args] as const);
const text = (game: Game, id: string) => game.page.locator(id).textContent();

/** Steer down the stream, `d(s)` units left of its middle, hopping where `hop(s)` says so, until `done`. Real key presses, chosen again every `every` seconds. */
async function ride(game: Game, seconds: number, d: (s: GardenState) => number, done: (s: GardenState) => boolean, { draw = false, hopAt = [] as number[], every = 0.2 } = {}) {
  const hops = [...hopAt];
  let s = await state(game);
  for (let i = 0; i < seconds / every && !done(s); i++) {
    const hold = await garden(game, "keysToLane", d(s)) as string[];
    const tap = hops.length && s.s >= hops[0] ? (hops.shift(), "Space") : undefined;
    await game.play([{ hold, tap, seconds: every }], { draw });
    s = await state(game);
  }
  return s;
}

/** Paddle towards something on the pond. */
async function paddleTo(game: Game, at: () => Promise<{ x: number; y: number }>, seconds: number, done: (s: GardenState) => boolean, draw = false) {
  for (let i = 0; i < seconds * 4; i++) {
    const s = await state(game);
    if (done(s)) return s;
    const to = await at(), f = await garden(game, "forward") as { x: number; y: number }, dx = to.x - s.x, dy = to.y - s.y, l = Math.hypot(dx, dy) || 1;
    const x = (dx * f.y - dy * f.x) / l, y = (dx * f.x + dy * f.y) / l;
    await game.play([{ hold: [...(x > 0.38 ? ["ArrowRight"] : x < -0.38 ? ["ArrowLeft"] : []), ...(y > 0.38 ? ["ArrowUp"] : y < -0.38 ? ["ArrowDown"] : [])], seconds: 0.25 }], { draw });
  }
  return state(game);
}

test.use({ query: "level=garden" });

test("garden: the duck shoots out of the door into the stream, which carries it along", async ({ game }) => {
  expect((await state(game)).mode).toBe("air");
  await game.seconds(2);
  const s = await state(game);
  expect(s.mode).toBe("water");
  await game.seconds(3);
  expect((await state(game)).s).toBeGreaterThan(s.s + 6);
  expect(await text(game, "#ducklings")).toBe("Ducklings 0 / 10");
  expect(await text(game, "#todo")).toContain("☐ Hop over a log");
});

test("garden: touching a duckling adds it to the line, and Space hops the log", async ({ game }) => {
  await garden(game, "place", 27, -0.8);
  const s = await ride(game, 20, (s) => (s.s < 40 ? -0.8 : 0.8), (s) => s.s > 78, { hopAt: [65.6], every: 0.1 });
  expect(s.ducklings.slice(0, 2)).toEqual(["following", "following"]);
  expect(s.goalsDone).toContain("log");
  await game.step(1);
  expect(await text(game, "#ducklings")).toBe("Ducklings 2 / 10");
});

test("garden: over the lip into the pond, where missed ducklings are waiting", async ({ game }) => {
  await garden(game, "place", 425, 0);
  const s = await ride(game, 12, () => 0, (s) => s.goalsDone.includes("splash"));
  expect(s.onPond).toBe(true);
  expect(s.goalsDone).toContain("ramp");
  expect(s.ducklings.filter((k) => k === "pond").length).toBeGreaterThan(7);
});

test("garden: with every duckling home, Mum's wave carries them all off to the water slide", async ({ game }) => {
  await garden(game, "placeOnPond", 14, 1);
  await garden(game, "find", 10);
  await game.step(1);
  expect(await text(game, "#ducklings")).toContain("Take them to Mum");
  const { nest } = await state(game);
  await paddleTo(game, async () => nest, 14, (s) => s.goalsDone.includes("home"));
  expect((await state(game)).goalsDone).toContain("home");
  await game.seconds(3);
  expect(await text(game, "#ducklings")).toBe("Hold on tight!");
  await game.seconds(5);
  const s = await state(game);
  expect(s.mode).toBe("carried");
  expect(s.ducklings.every((k) => k === "aboard")).toBe(true);
  // Up at the top of the wave the slide takes over (in the middle of a step, so that call may never answer)
  await Promise.all([
    game.page.waitForURL(/level=slide/),
    game.page.evaluate(() => { const g = (window as any).__game; setTimeout(() => { for (let i = 0; i < 600 && !g.state().finished; i++) g.step(1, 1 / 60, false); }, 0); }),
  ]);
  await game.page.waitForFunction(() => (window as any).__ready === true && (window as any).__game?.view === "slide");
  expect(game.page.url()).toContain("from=garden");
  const top = await game.state() as unknown as SlideState;
  expect(top.h).toBeGreaterThan(1);
  await game.seconds(2);
  expect((await game.state() as unknown as SlideState).s).toBeGreaterThan(top.s + 10);
});

test("garden: R during the wave starts the garden again, fence and all", async ({ game }) => {
  await garden(game, "placeOnPond", 26, 1);
  await garden(game, "find", 10);
  await game.seconds(9);
  expect((await state(game)).mode).toBe("carried");
  await game.page.keyboard.press("KeyR");
  await game.seconds(2);
  const s = await state(game);
  expect(s.surge).toBeNull();
  expect(s.onPond).toBe(false);
  expect(s.found).toBe(0);
});

test("garden: up on the stick stays downstream as the stream winds", async ({ game }) => {
  for (const at of [40, 146, 268]) {
    await garden(game, "place", at, 0);
    await game.seconds(1.5, false);
    const s = await state(game);
    await game.play([{ hold: ["ArrowUp"], seconds: 1 }], { draw: false });
    expect((await state(game)).s).toBeGreaterThan(s.s + 3);
  }
});

test.describe("garden showcase", () => {
  test.use({ ripples: true, viewport: { width: 1280, height: 720 } });

  test("out of the door, through the flowerbed, over the log and off the ramp", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await ride(game, 20, (s) => (s.s < 18 ? 0 : s.s < 34 ? -0.8 : s.s < 60 ? 0.4 : s.s < 76 ? 0.8 : s.s < 86 ? 1.6 : 0), () => false, { draw: true, hopAt: [65.4], every: 0.1 });
  });

  test("down a fall, past the sprinkler and up on a jet", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await garden(game, "place", 160, 0);
    await garden(game, "find", 3);
    await ride(game, 20, (s) => (s.s < 200 ? 0 : s.s < 226 ? -2.2 : 1.2), () => false, { draw: true, every: 0.1 });
  });

  test("the vegetable patch, the logs and the big splash into the pond", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await garden(game, "place", 372, 0);
    await garden(game, "find", 6);
    await ride(game, 16, () => 0, () => false, { draw: true, hopAt: [394, 411.8], every: 0.1 });
  });

  test("all home, and Mum's wave takes them to the slide", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await garden(game, "placeOnPond", 17, 2.4);
    await garden(game, "find", 10);
    const { nest } = await state(game);
    await paddleTo(game, async () => ({ x: nest.x - 1, y: nest.y - 3.6 }), 8, (s) => s.goalsDone.includes("home"), true);
    for (let i = 0; i < 40 && ((await state(game)).surge ?? 0) < 177; i++) await game.seconds(((await state(game)).surge ?? 0) > 160 ? 0.05 : 0.4);
  });

  test("bounce for the last duckling, then all home to Mum", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await garden(game, "placeOnPond", 19.4, 8, 180);
    await garden(game, "find", 9);
    const mouth = await game.page.evaluate(() => { const s = (window as any).__game.state(); return { x: s.nest.x - 29.5, y: s.nest.y }; });
for (let i = 0; i < 3 && (await state(game)).found < 10; i++) {
      await paddleTo(game, async () => ({ x: mouth.x + 11.9, y: mouth.y + 9.4 }), 4, (s) => s.found === 10 || (s.mode === "water" && Math.hypot(s.x - mouth.x - 11.9, s.y - mouth.y - 9.4) < 1.8), true);
      if ((await state(game)).found < 10) await game.play([{ hold: ["ArrowDown"], tap: "Space", seconds: 0.8 }]);
    }
    const { nest } = await state(game);
    await paddleTo(game, async () => ({ x: nest.x, y: nest.y + 0.5 }), 11, (s) => s.goalsDone.includes("home"), true);
    await game.seconds(2);
  });
});
