/** The swimming pool, rough version (?level=pool): pull the plugs, feed the plughole and get flung at the bottles. */
import type { PoolState } from "../../src/pool";
import { expect, test, type Game } from "./game";
import { feedKeys, letGoNow } from "./poolBot";

const RED = { x: -17, y: 5.5 }, YELLOW = { x: 8, y: 9 };
const state = (game: Game) => game.state() as unknown as Promise<PoolState>;
const place = (game: Game, x: number, y: number, heading = 0) => game.page.evaluate((a) => (window as any).__game.pool.place(...a), [x, y, heading]);

/** Shove toys over to the red plughole with real key presses, until `done`. */
async function feed(game: Game, seconds: number, done: (s: PoolState) => boolean, draw = false) {
  let s = await state(game);
  for (let i = 0; i < seconds * 6 && !done(s); i++) { await game.play([{ hold: feedKeys(s, RED), seconds: 1 / 6 }], { draw }); s = await state(game); }
  return s;
}
/** Wind up on the slingshot and let go when it points at the bottles. */
async function fling(game: Game, draw = false) {
  let s = await state(game);
  for (let i = 0; i < 600 && !letGoNow(s); i++) { await game.step(2, undefined, draw); s = await state(game); }
  expect(s.wind).toBeGreaterThan(0.9);
  await game.page.keyboard.press("Space");
}

test.use({ query: "level=pool" });

test("pool: out of the slide with a splash, then paddle to the red plug and feed it", async ({ game }) => {
  await game.seconds(2);
  expect((await state(game)).air).toBe(false);
  await expect(game.page.locator("#score")).toHaveText("Swim to the red or yellow plug");
  const s = await feed(game, 45, (s) => s.fed > 0);
  expect(s.fed).toBeGreaterThan(0);
  await game.step(1);
  await expect(game.page.locator("#score")).toContainText(`Fed ${s.fed}`);
  await expect(game.page.locator("#todo")).toContainText("☑ Pull the red plug and feed it a toy");
});

test("pool: the burp throws the toys and the duck up, and a chain comes off", async ({ game }) => {
  await place(game, RED.x + 2, RED.y - 1);
  await game.page.evaluate(() => (window as any).__game.pool.feed(8));
  await game.seconds(2.2);
  expect((await state(game)).h).toBeGreaterThan(2);
  await game.seconds(4);
  const s = await state(game);
  expect(s.toys.every((k) => k.state === "afloat")).toBe(true);
  expect(s.loose).toEqual(["red"]);
  await expect(game.page.locator("#score")).toHaveText("Best: 8 toys fed");
  await expect(game.page.locator("#todo")).toContainText("Free the giant plug (1/4)");
});

test("pool: wind up, let go and knock the bottles down", async ({ game }) => {
  await place(game, YELLOW.x, YELLOW.y - 1);
  await game.seconds(2);
  await expect(game.page.locator("#let-go")).toBeVisible();
  await fling(game);
  await game.seconds(2);
  const { down } = await state(game);
  expect(down).toBeGreaterThan(5);
  await expect(game.page.locator("#let-go")).toBeHidden();
  await expect(game.page.locator("#score")).toContainText(`${down} of 10 down`);
  await game.seconds(5);
  expect((await state(game)).goes.down).toBe(1);
});

test("pool: R starts it again", async ({ game }) => {
  await place(game, YELLOW.x, YELLOW.y);
  await game.seconds(3);
  await game.page.keyboard.press("r");
  await game.step(1);
  const s = await state(game);
  expect(s.yellow).toBe(0);
  expect(s.h).toBeGreaterThan(3);
});

test.describe("pool on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 } });
  test("the notes don't sit on top of each other", async ({ game }) => {
    await game.step(1);
    const note = (await game.page.locator("#todo").boundingBox())!, pill = (await game.page.locator("#score").boundingBox())!;
    expect(pill.y).toBeGreaterThanOrEqual(note.y + note.height);
    expect(pill.x + pill.width).toBeLessThanOrEqual(390);
  });
});

test.describe("pool showcase", () => {
  test.use({ ripples: true, viewport: { width: 1280, height: 720 } });

  test("splash in and feed the plughole", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await game.seconds(1.4);
    await place(game, RED.x + 3, RED.y - 1, 160);
    await feed(game, 18.6, () => false, true);
  });

  test("hiccups and the big burp", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await place(game, RED.x + 2.5, RED.y - 1.5, 120);
    await game.page.evaluate(() => (window as any).__game.pool.feed(9));
    await game.seconds(7);
  });

  test("slingshot skittles", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await place(game, YELLOW.x - 7, YELLOW.y - 4, 30);
    await game.play([{ hold: ["ArrowRight", "ArrowUp"], seconds: 1 }, { hold: ["ArrowRight"], seconds: 0.6 }]);
    await fling(game, true);
    await game.seconds(8);
  });
});
