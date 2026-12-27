/** The swimming pool's goals: the one on the screen, the page with all of them, and what's kept between visits. */
import { POOL_GOALS } from "../../src/poolGoals";
import { expect, test, type Game } from "./game";

const note = (game: Game) => game.page.locator("#todo");
const page = (game: Game) => game.page.locator("#levels-menu .goals-page");
const card = (game: Game, id: string) => game.page.locator(`[data-goal=${id}]`);
const again = async (game: Game) => { await game.page.reload(); await game.page.waitForFunction(() => (window as any).__ready); await game.step(1); };
/** Say one is done (tests/unit/poolGoals.test.ts does each of them for real). */
const did = (game: Game, id: string) => game.page.evaluate((id) => (window as any).__game.pool.level.done.add(id), id);

test.use({ query: "level=pool", viewport: { width: 1280, height: 720 } });

test("goals: one at a time on the screen, and it's ticked when it's done", async ({ game }) => {
  await game.step(1);
  await expect(note(game)).toHaveText(POOL_GOALS[0].label);
  await did(game, "feed");
  await game.step(1);
  await expect(note(game)).toHaveText(`✓${POOL_GOALS[0].label}`);
  await game.seconds(4);
  await expect(note(game)).toHaveText(POOL_GOALS[1].label);
});

test("goals: every goal has its picture", async ({ game }) => {
  await game.page.keyboard.press("g");
  await expect(page(game).locator(".card")).toHaveCount(POOL_GOALS.length);
  await expect.poll(() => page(game).locator("img").evaluateAll((all) => all.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length)).toBe(POOL_GOALS.length);
});

test("goals: press the note, choose another goal, and it's still chosen next time", async ({ game }) => {
  await game.step(1);
  await note(game).click();
  await expect(page(game)).toBeVisible();
  await card(game, "bowl").click();
  await expect(page(game)).toBeHidden();
  await game.step(1);
  await expect(note(game)).toHaveText("Go bowling with the lilo");
  await again(game);
  await expect(note(game)).toHaveText("Go bowling with the lilo");
});

test("goals: just playing keeps the screen clear, and things done still count", async ({ game }) => {
  await game.page.keyboard.press("g");
  await game.page.getByText("No goal, just play").click();
  await game.step(1);
  await expect(note(game)).toBeHidden();
  await expect(game.page.locator("#score")).toBeHidden();
  await did(game, "pop");
  await game.seconds(4);
  await expect(note(game)).toBeHidden();
  await again(game);
  await expect(note(game)).toBeHidden();
  await game.page.keyboard.press("g");
  await expect(card(game, "pop")).toHaveClass(/done/);
  await expect(game.page.getByText("Goals 1/20")).toBeVisible();
});

test("goals: the keyboard turns the pages, and a done goal can't be chosen", async ({ game }) => {
  await did(game, "feed");
  await game.step(1);
  await game.page.keyboard.press("m");
  await expect(page(game)).toBeHidden();
  await game.page.keyboard.press("g");
  await expect(page(game)).toBeVisible();
  await game.page.keyboard.press("ArrowLeft"); // (from the second goal, the one picked, back to the first)
  await game.page.keyboard.press("Enter");
  await expect(page(game)).toBeVisible();
  await game.page.keyboard.press("ArrowDown");
  await game.page.keyboard.press("Enter");
  await expect(page(game)).toBeHidden();
  await game.step(1);
  await game.seconds(4);
  await expect(note(game)).toHaveText(POOL_GOALS[5].label);
});

test("goals: down from the last row is just playing, for a gamepad or the arrows", async ({ game }) => {
  await game.page.keyboard.press("g");
  for (let i = 0; i < 4; i++) await game.page.keyboard.press("ArrowDown");
  await expect(game.page.locator(".just-play")).toHaveClass(/picked/);
  await game.page.keyboard.press("Enter");
  await expect(page(game)).toBeHidden();
  await game.step(1);
  await expect(note(game)).toBeHidden();
});

test.describe("goals on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("a tap on the note opens the goals, and a tap picks one", async ({ game }) => {
    await game.step(1);
    await note(game).tap();
    await expect(page(game)).toBeVisible();
    const just = game.page.locator(".just-play");
    expect(await just.evaluate((el) => el.scrollHeight <= el.clientHeight && el.getBoundingClientRect().height < 50), "its words fit").toBe(true);
    await card(game, "bullseye").tap();
    await game.step(1);
    await expect(note(game)).toHaveText("Dive off the board into a rubber ring");
    expect((await note(game).boundingBox())!.width).toBeLessThan(330);
  });
  test("with no goal, how the game is going stays clear of the Levels button", async ({ game }) => {
    await game.page.evaluate(() => { localStorage.setItem("duck-pool-best", JSON.stringify({ fed: 0, down: 0, time: 38.2 })); localStorage.setItem("duck-save", JSON.stringify({ picked: { pool: "" } })); });
    await again(game);
    await game.page.evaluate(() => { const g = (window as any).__game.pool; g.settle(); g.place(g.level.green.x, g.level.green.y + 1); });
    await game.seconds(1);
    await expect(game.page.locator("#score")).toContainText("best 38.2 s");
    const pill = (await game.page.locator("#score").boundingBox())!, corner = (await game.page.locator("#levels-button").boundingBox())!;
    expect(pill.y).toBeGreaterThanOrEqual(corner.y + corner.height);
    expect(pill.x).toBeGreaterThanOrEqual(0);
    expect(pill.x + pill.width).toBeLessThanOrEqual(390);
  });
});
