/** The note that says what to do: one goal at a time, as a picture. */
import { expect, test, type Game } from "./game";

const note = (game: Game) => game.page.locator("#todo");
const seen = (game: Game) => expect.poll(() => note(game).locator("img").evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
/** Say one is done (the levels' own tests do them for real). */
const did = (game: Game, name: string) => game.page.evaluate((n) => (window as any).__game.level.done.add(n), name);

for (const [level, first] of [["pipes", "Get past the U-bend"], ["kitchen", "Push the sponge over the plughole"], ["garden", "Hop over a log"], ["slide", "Loop the loop"]]) {
  test.describe(level, () => {
    test.use({ query: `level=${level}` });
    test("goal note: one goal, with its picture", async ({ game }) => {
      await game.step(1);
      await expect(note(game)).toHaveText(first);
      await seen(game);
    });
    test("goal note: every goal has its picture", async ({ game }) => {
      const missing = await game.page.evaluate(async (level) => {
        const names = (window as any).__game.level.goals().map((g: { name: string }) => g.name) as string[];
        const types = await Promise.all(names.map((n) => fetch(`goals/${level}/${n}.jpg`).then((r) => r.headers.get("content-type"))));
        return names.filter((_, i) => types[i] !== "image/jpeg");
      }, level);
      expect(missing).toEqual([]);
    });
  });
}

test.describe("on a phone", () => {
  test.use({ query: "level=garden", hasTouch: true, viewport: { width: 390, height: 664 } });
  test("goal note: ticked when it's done, a tap asks for another, and that's no hop", async ({ game }) => {
    await game.seconds(3);
    await did(game, "log");
    await game.step(1);
    await expect(note(game)).toHaveText("✓Hop over a log");
    await game.seconds(4, false);
    await game.step(1);
    await expect(note(game)).toHaveText("Fly off a ramp");
    const before = await game.page.evaluate(() => (window as any).__game.level.hops ?? 0);
    await note(game).tap();
    await game.step(1);
    await expect(note(game)).toHaveText("Ride a jet from the leaky hose");
    await seen(game);
    expect((await game.state() as any).squeak ?? 0).toBe(0);
    expect(await game.page.evaluate(() => (window as any).__game.level.hops ?? 0)).toBe(before);
  });
  test("goal note: the duckling count stays clear of it", async ({ game }) => {
    await game.seconds(1);
    const a = (await note(game).boundingBox())!, b = (await game.page.locator("#ducklings").boundingBox())!;
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
  });
});
