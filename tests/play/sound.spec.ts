/** The sounds, and the button that turns them off. */
import { test, expect, type Game } from "./game";

const button = (game: Game) => game.page.locator("#sound-button");
const heard = (game: Game) => game.page.evaluate(() => (window as any).__game.heard as { sounds: { what: string }[]; water: { loud: number } });

test("sound: a squeak is heard as the duck squeaks, and the tap can be heard running", async ({ game }) => {
  await game.step(2);
  expect((await heard(game)).sounds).toEqual([]);
  const before = (await heard(game)).water.loud;
  await game.page.keyboard.press("Space");
  await game.step(1);
  expect((await heard(game)).sounds.map((s) => s.what)).toEqual(["squeak"]);
  await game.page.evaluate(() => (window as any).__game.tap(true));
  await game.seconds(2);
  expect((await heard(game)).water.loud).toBeGreaterThan(before + 0.3);
});

test("sound: it goes quiet while the level menu is open", async ({ game }) => {
  await game.page.evaluate(() => (window as any).__game.tap(true));
  await game.seconds(2);
  await game.page.keyboard.press("m");
  await game.step(1);
  expect(await heard(game)).toEqual({ sounds: [], water: { loud: 0, bright: 0 } });
});

test("sound: the button turns it off without squeaking, and it stays off next time", async ({ game }) => {
  await game.step(1);
  await expect(button(game)).toHaveAccessibleName("Turn the sound off");
  await button(game).click();
  await expect(button(game)).toHaveAccessibleName("Turn the sound on");
  expect((await game.step(1)).squeak).toBe(0);
  await game.page.keyboard.press("Space");
  expect((await game.step(1)).squeak, "Space is still the squeak").toBeGreaterThan(0.9);
  await expect(button(game), "and doesn't press the button again").toHaveAccessibleName("Turn the sound on");
  await game.page.reload();
  await expect(button(game)).toHaveAccessibleName("Turn the sound on");
  await button(game).click();
  await expect(button(game)).toHaveAccessibleName("Turn the sound off");
});

for (const level of ["bath", "pipes", "kitchen", "garden", "slide", "pool"]) {
  test.describe(level, () => {
    test.use({ query: `level=${level}` });
    test("sound: the button is clear of the notes and the menu's button, on any screen", async ({ game }) => {
      // A small phone, a usual one (with wide letters too, as phones have their own fonts) and a computer
      for (const [width, height, spread] of [[320, 568, 0], [390, 664, 0], [390, 664, 1.5], [1280, 720, 0]]) {
        await game.page.setViewportSize({ width, height });
        await game.page.addStyleTag({ content: `body * { letter-spacing: ${spread}px }` });
        await game.seconds(3);
        const covered = await button(game).evaluate((el) => {
          const a = el.getBoundingClientRect();
          return [...document.querySelectorAll("body *")].filter((o) => {
            if (o === el || el.contains(o) || o.contains(el) || o.tagName === "CANVAS" || o.closest("#levels-menu") || !o.textContent) return false;
            const b = o.getBoundingClientRect(), s = getComputedStyle(o);
            return s.display !== "none" && s.visibility !== "hidden" && Number(s.opacity) > 0 && !["SCRIPT", "STYLE"].includes(o.tagName) && b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          }).map((o) => o.id || o.textContent!.slice(0, 40));
        });
        expect(covered, `${width} wide, letters ${spread}px apart`).toEqual([]);
      }
    });
  });
}

test("sound: the real game makes a noise once it's tapped, and none when it's turned off", async ({ page }) => {
  // Listen in on what the game sends to the speakers
  await page.addInitScript(() => {
    const make = AudioContext.prototype.createDynamicsCompressor;
    AudioContext.prototype.createDynamicsCompressor = function (this: AudioContext) {
      const node = make.call(this), ear = this.createAnalyser();
      node.connect(ear);
      Object.assign(window, { __audio: this, __loudest: () => { const d = new Float32Array(ear.fftSize); ear.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); } });
      return node;
    };
  });
  await page.goto("/?water=flat");
  await page.waitForFunction(() => (window as any).__ready === true, null, { timeout: 60_000 });
  expect(await page.evaluate(() => "__audio" in window), "nothing before the first tap").toBe(false);
  await expect(async () => {
    await page.keyboard.press("Space");
    await page.waitForFunction(() => (window as any).__loudest?.() > 0.02, null, { timeout: 2000, polling: 10 });
  }).toPass({ timeout: 60_000 });
  await page.locator("#sound-button").click();
  await expect.poll(() => page.evaluate(() => (window as any).__audio.state)).toBe("suspended");
});
