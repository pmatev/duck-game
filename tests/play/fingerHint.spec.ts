/** On a phone, a hand shows how to play until the player has done it. */
import { expect, test, type Game } from "./game";

const hand = (game: Game) => game.page.locator("#finger");
const shown = (game: Game) => hand(game).evaluate((el) => Number(getComputedStyle(el).opacity));

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 664 } });
  for (const level of ["bath", "pipes", "kitchen", "garden", "slide", "pool"]) {
    test.describe(level, () => {
      test.use({ query: `level=${level}` });
      test("finger: shows dragging, then tapping, then goes with the words", async ({ game }) => {
        await game.seconds(2.5);
        expect(await shown(game)).toBe(1);
        await game.finger("pointerdown", 1, 200, 400);
        await game.finger("pointermove", 1, 240, 400);
        await game.seconds(0.7);
        expect(await shown(game), "out of the way of a finger").toBe(0);
        await game.finger("pointerup", 1, 240, 400);
        await game.seconds(2);
        expect(await shown(game)).toBe(1);
        await expect(game.page.locator("#hint")).toBeVisible();
        await game.tapFinger(1, 200, 400);
        await game.seconds(2);
        expect(await shown(game)).toBe(0);
        await expect(game.page.locator("#hint")).toBeHidden();
      });
    });
  }
  test("finger: gone for good for someone with a gamepad or a keyboard", async ({ game }) => {
    await game.seconds(2);
    await expect(hand(game).locator("svg")).toBeVisible();
    await game.page.evaluate(() => { const pad = { axes: [1, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), connected: true, mapping: "standard" }; navigator.getGamepads = () => [pad as unknown as Gamepad]; });
    await game.seconds(3);
    await expect(hand(game).locator("svg")).toBeHidden();
    await expect(game.page.locator("#hint")).toBeVisible();
    await game.page.reload();
    await game.page.waitForFunction(() => (window as any).__ready);
    await game.seconds(2);
    await expect(hand(game).locator("svg")).toBeVisible();
    await game.page.keyboard.press("ArrowUp");
    await expect(hand(game).locator("svg")).toBeHidden();
  });
  test("finger: pressing the sound button isn't playing", async ({ game }) => {
    await game.seconds(1);
    await game.page.locator("#sound-button").tap();
    await game.seconds(1.5);
    expect(await shown(game)).toBe(1);
  });
});

test("finger: with a keyboard there's no hand, and the words stay", async ({ game }) => {
  await game.seconds(2);
  await expect(hand(game)).toHaveCount(0);
  await expect(game.page.locator("#hint")).toBeVisible();
});
