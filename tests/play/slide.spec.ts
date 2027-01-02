/** The water slide, rough version (?level=slide): one fast ride, with loops, jumps, flips and a pool to skim across. */
import type { PoolState } from "../../src/pool";
import type { SlideState } from "../../src/slide";
import { expect, test, type Game } from "./game";

const state = (game: Game) => game.state() as unknown as Promise<SlideState>;
const slide = (game: Game, call: string, ...args: unknown[]) => game.page.evaluate(([c, a]) => (window as any).__game.slide[c as string](...(a as unknown[])), [call, args] as const);
const where = (game: Game, name: string) => slide(game, "where", name) as Promise<{ from: number; to: number }>;

/** Play like someone going for every bubble and ring, with real key presses, until `done`. */
async function ride(game: Game, seconds: number, done: (s: SlideState) => boolean = () => false, draw = false) {
  let s = await state(game);
  for (let i = 0; i < seconds * 10 && !done(s); i++) {
    const { hold, press } = await slide(game, "play") as { hold: string[]; press: boolean };
    await game.play([{ hold, tap: press ? "Space" : undefined, seconds: 0.1 }], { draw });
    s = await state(game);
  }
  return s;
}

const atRest = (s: SlideState) => s.speed < 1.6 && s.kind === "pool";
/** On down the plughole until the pool level has loaded (it takes over in the middle of a step, so that call may never answer). */
async function toPool(game: Game) {
  await Promise.all([
    game.page.waitForURL(/level=pool/),
    game.page.evaluate(() => { const g = (window as any).__game; setTimeout(() => { for (let i = 0; i < 900 && !g.state().finished; i++) g.step(1, 1 / 60, false); }, 0); }),
  ]);
  await game.page.waitForFunction(() => (window as any).__ready === true && (window as any).__game?.view === "pool");
}

test.use({ query: "level=slide" });

test("slide: off it goes, down the first drop, popping bubbles", async ({ game }) => {
  const s = await ride(game, 6);
  expect(s.speed).toBeGreaterThan(18);
  expect(s.bubbles).toBeGreaterThan(4);
  await game.step(1);
  await expect(game.page.locator("#todo")).toContainText("Loop the loop");
  await expect(game.page.locator("#score")).toHaveText(`${(await state(game)).score} points`);
});

test("slide: right round the loop", async ({ game }) => {
  await slide(game, "place", (await where(game, "runIn")).from);
  const end = (await where(game, "loop")).to, s = await ride(game, 8, (s) => s.s > end);
  expect(s.goalsDone).toContain("loop");
});

test("slide: a flip on the big jump", async ({ game }) => {
  await slide(game, "place", (await where(game, "ramp2")).from);
  const end = (await where(game, "land2")).from, s = await ride(game, 8, (s) => s.s > end + 2);
  expect(s.flips).toBeGreaterThan(0);
  expect(s.rings).toBeGreaterThan(0);
  expect(s.kind).toBe("flume");
});

test("slide: skims over the pool to the score card, slides again, and R works in the whirlpool too", async ({ game }) => {
  await slide(game, "place", (await where(game, "ramp3")).from);
  await expect(game.page.locator("#finale")).toBeHidden();
  const s = await ride(game, 30, atRest);
  await game.seconds(2);
  expect(s.skips).toBeGreaterThan(3);
  await game.step(1);
  await expect(game.page.locator("#finale")).toContainText("points!");
  await game.page.locator("#play-again").click();
  await game.step(1);
  expect((await state(game)).s).toBeLessThan(10);
  await expect(game.page.locator("#finale")).toBeHidden();
  await slide(game, "place", (await where(game, "ramp3")).from);
  await ride(game, 40, (s) => s.whirl.t > 3);
  await expect(game.page.locator("#finale")).toBeHidden(); // (out of the way of the whirlpool)
  await game.page.keyboard.press("KeyR");
  await game.step(2);
  const again = await state(game);
  expect(again.s).toBeLessThan(10);
  expect(again.whirl.t).toBe(-1);
});

test("slide: the plug pops, and everyone goes down the plughole into the swimming pool", async ({ game }) => {
  await slide(game, "place", (await where(game, "ramp3")).from);
  await ride(game, 40, (s) => s.whirl.t > 0);
  await toPool(game);
  expect(game.page.url()).toContain("from=slide");
  // Out of the tube, over the water
  expect((await game.state() as unknown as PoolState).air).toBe(true);
  await game.seconds(2);
  expect((await game.state() as unknown as PoolState).air).toBe(false);
});

test.describe("slide showcase", () => {
  test.use({ ripples: true, viewport: { width: 1280, height: 720 } });

  test.describe("from the garden", () => {
    test.use({ query: "level=slide&from=garden" });
    test("off the wave and down the first drop with the ducklings", async ({ game }) => {
      test.skip(!game.recording, "only for the clips");
      await ride(game, 12, undefined, true);
    });
  });

  test("down the plughole and into the swimming pool", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await slide(game, "place", (await where(game, "jump3")).to + 35); // (a clip is 20 s at most)
    await ride(game, 25, (s) => s.whirl.t > 6.4, true);
    await toPool(game);
    await game.seconds(3);
  });

  test("the first drop, the bends and over the hill", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await ride(game, 17, undefined, true);
  });

  test("loop the loop, the first jump and the tunnel", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await slide(game, "place", (await where(game, "crest")).from);
    await ride(game, 19, undefined, true);
  });

  test("the double loop, the big jump and skimming over the pool", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await slide(game, "place", (await where(game, "bend5")).to - 12);
    await ride(game, 20, undefined, true);
    await ride(game, 12, atRest, true);
  });
});

/** To the card at the end, from the last ramp. */
async function finish(game: Game) {
  const end = await game.page.evaluate(() => (window as any).__game.level.course.length as number);
  await slide(game, "place", end - 60);
  await ride(game, 30, atRest);
  await game.seconds(2);
  await expect(game.page.locator("#finale")).toBeVisible();
}
const loaded = (game: Game) => game.page.waitForFunction(() => (window as any).__ready === true);
const seedOf = (game: Game) => new URL(game.page.url()).searchParams.get("slide");
const length = (game: Game) => game.page.evaluate(() => (window as any).__game.level.course.length as number);

test("slide: the card leads to a new slide, that's still the same one when the page loads again", async ({ game }) => {
  const first = await length(game);
  await finish(game);
  await Promise.all([game.page.waitForEvent("load"), game.page.locator("#new-slide").click()]);
  await loaded(game);
  const seed = seedOf(game), now = await length(game);
  expect(Number(seed)).toBeGreaterThan(0);
  expect(now).not.toBe(first);
  await game.page.reload();
  await loaded(game);
  expect(await length(game)).toBe(now);
  // Back is the slide before, not yet another one
  await game.page.goBack();
  await loaded(game);
  expect(await length(game)).toBe(first);
  await game.page.goForward();
  await loaded(game);
  expect(await length(game)).toBe(now);
  // On from here it's the swimming pool as ever, after longer to choose; and the next visit is a new slide
  await finish(game);
  await game.seconds(7);
  await expect(game.page.locator("#finale")).toBeVisible();
  await game.page.keyboard.press("m");
  await Promise.all([game.page.waitForEvent("load"), game.page.locator(".card[data-level=slide]").click()]);
  await loaded(game);
  expect(seedOf(game)).not.toBe(seed);
  expect(Number(seedOf(game))).toBeGreaterThan(0);
});

test("slide: the slide of the day keeps the day's best score", async ({ game }) => {
  await finish(game);
  await Promise.all([game.page.waitForEvent("load"), (async () => { await game.page.locator("#day-slide").focus(); await game.page.keyboard.press("Enter"); })()]);
  await loaded(game);
  expect(seedOf(game)).toMatch(/^\d{4}-\d\d-\d\d$/);
  await finish(game);
  await expect(game.page.locator("#finale")).toContainText("Slide of the day:");
  await expect(game.page.locator("#day-slide")).toHaveCount(0);
  await game.page.locator("#play-again").click();
  await finish(game);
  await expect(game.page.locator("#finale")).toContainText("Your best:");
});

for (const seed of ["22", "11"]) test.describe("slide showcase, new slides", () => {
  test.use({ ripples: true, viewport: { width: 1280, height: 720 }, query: `level=slide&slide=${seed}` });
  test(`a new slide, number ${seed}`, async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await slide(game, "place", (await length(game)) * 0.13);
    await ride(game, 19.5, undefined, true);
  });
});
