/** The level menu: open it from any level, at any time, and go to any other. */
import { expect, test, type Game } from "./game";

test.use({ viewport: { width: 1280, height: 720 } });

const button = (game: Game) => game.page.locator("#levels-button");
const menu = (game: Game) => game.page.locator("#levels-menu");
const picked = (game: Game) => game.page.locator("#levels-menu .card.picked").getAttribute("data-level");

/** Do something that leaves for a level, and check it's the one that loads, from its start. */
async function arrivesAt(game: Game, level: string, go: () => Promise<unknown>) {
  await Promise.all([game.page.waitForEvent("load"), go()]);
  await game.page.waitForFunction(() => (window as any).__ready === true, null, { timeout: 60_000 });
  expect(await game.page.evaluate(() => (window as any).__game.view)).toBe(level);
  await expect(menu(game)).toBeHidden();
}

test("levels: the button opens the menu, and every level can be reached from another", async ({ game }) => {
  for (const level of ["garden", "pipes", "kitchen", "bath"]) {
    await button(game).click();
    await arrivesAt(game, level, () => game.page.locator(`.card[data-level=${level}]`).click());
  }
});

test("levels: the game stands still while the menu is open, and carries on after", async ({ game }) => {
  await game.page.keyboard.down("ArrowUp");
  const before = await game.seconds(0.5);
  await game.page.keyboard.press("m");
  await expect(menu(game)).toBeVisible();
  await game.page.keyboard.press("ArrowRight");
  const during = await game.seconds(1);
  expect({ x: during.x, y: during.y, t: during.t }).toEqual({ x: before.x, y: before.y, t: before.t });
  await game.page.keyboard.up("ArrowUp");
  await game.page.keyboard.press("Escape");
  await expect(menu(game)).toBeHidden();
  const after = await game.seconds(1);
  expect(after.t).toBeGreaterThan(before.t);
  expect(after.keys, "the key held when it opened was let go").toEqual([]);
  expect(after.still).toBe(true);
});

test("levels: opening and closing with the mouse doesn't squeak, and Space is still the squeak after", async ({ game }) => {
  await button(game).click();
  await game.page.getByText("Keep playing").click();
  expect((await game.step(1)).squeak).toBe(0);
  await game.page.keyboard.press("Space");
  expect((await game.step(1)).squeak).toBeGreaterThan(0.9);
  await expect(menu(game)).toBeHidden();
});

test("levels: arrows and Enter pick a level, and a number goes straight to one", async ({ game }) => {
  await game.page.keyboard.press("Escape");
  expect(await picked(game), "starts on the level being played").toBe("bath");
  await game.page.keyboard.press("ArrowDown");
  expect(await picked(game)).toBe("kitchen");
  await game.page.keyboard.press("ArrowRight");
  await arrivesAt(game, "garden", () => game.page.keyboard.press("Enter"));
  await game.page.keyboard.press("m");
  expect(await picked(game)).toBe("garden");
  await arrivesAt(game, "pipes", () => game.page.keyboard.press("2"));
});

test("levels: picking the level being played starts it again", async ({ game }) => {
  await game.play([{ hold: ["ArrowUp"], seconds: 1 }]);
  await game.page.keyboard.press("m");
  await arrivesAt(game, "bath", () => game.page.keyboard.press("Enter"));
  expect((await game.state()).t).toBeLessThan(0.1);
});

test("levels: a gamepad opens it with Start and picks with the d-pad and A", async ({ game, page }) => {
  await page.evaluate(() => {
    const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), connected: true, mapping: "standard", index: 0, id: "test pad" };
    (window as any).__pad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
  const hold = (...pressed: number[]) => page.evaluate((pressed) => {
    (window as any).__pad.buttons.forEach((b: { pressed: boolean }, i: number) => { b.pressed = pressed.includes(i); });
  }, pressed);
  const press = async (n: number) => { await hold(n); await game.step(3); await hold(); await game.step(1); };
  await press(9);
  await expect(menu(game)).toBeVisible();
  await press(1);
  await expect(menu(game), "B closes it").toBeHidden();
  await press(9);
  await press(13);
  expect(await picked(game)).toBe("kitchen");
  await hold(0);
  await arrivesAt(game, "kitchen", () => game.step(1).catch(() => {})); // (the page may leave part way through the step)
});

test.describe("levels on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, query: "level=garden" });
  test("a tap opens it, everything fits, and a tap picks a level", async ({ game }) => {
    await button(game).tap();
    const cards = game.page.locator("#levels-menu .card");
    for (let i = 0; i < await cards.count(); i++) await expect(cards.nth(i)).toBeInViewport({ ratio: 1 });
    await arrivesAt(game, "kitchen", () => game.page.locator(".card[data-level=kitchen]").tap());
  });
});
