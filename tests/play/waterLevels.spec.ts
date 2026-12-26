/** The outdoor levels' water has live ripples too, as the bath's does: the duck stirs it up, and it settles again. */
import { expect, test, type Game } from "./game";

const call = (game: Game, level: string, name: string, ...args: unknown[]) => game.page.evaluate(([l, n, a]) => (window as any).__game[l as string][n as string](...(a as unknown[])), [level, name, args] as const);

test.use({ ripples: true });

test.describe("garden", () => {
  test.use({ query: "level=garden" });

  test("ripples: paddling stirs the pond, and it settles once the duck stops", async ({ game }) => {
    await call(game, "garden", "placeOnPond", 8, -5);
    await game.play([{ hold: ["ArrowUp"], seconds: 1.2 }], { draw: false });
    const stirred = await game.waterPeak();
    expect(stirred).toBeGreaterThan(0.2);
    await game.seconds(6, false);
    expect(await game.waterPeak()).toBeLessThan(stirred * 0.3);
  });

  test("ripples: they keep up with the duck down the stream", async ({ game }) => {
    await call(game, "garden", "place", 12, 0);
    await game.seconds(8, false);
    expect((await game.state() as unknown as { s: number }).s).toBeGreaterThan(30); // (further than the rippled stretch is long)
    await game.play([{ hold: ["ArrowUp"], seconds: 0.6 }], { draw: false });
    expect(await game.waterPeak()).toBeGreaterThan(0.2);
  });
});

test.describe("slide", () => {
  test.use({ query: "level=slide" });

  test("ripples: skipping over the pool at the bottom sends out rings", async ({ game }) => {
    await call(game, "slide", "place", (await call(game, "slide", "where", "ramp3") as { from: number }).from);
    expect(await game.waterPeak()).toBe(0);
    for (let i = 0; i < 60 && (await game.state() as unknown as { skips: number }).skips < 2; i++) await game.step(10, undefined, false);
    expect(await game.waterPeak()).toBeGreaterThan(0.5);
  });

  test("ripples: a squeak on the pool sends out rings", async ({ game }) => {
    await call(game, "slide", "place", (await call(game, "slide", "where", "ramp3") as { from: number }).from);
    for (let i = 0; i < 120; i++) {
      const now = await game.state() as unknown as { kind: string; speed: number };
      if (now.kind === "pool" && now.speed < 0.05) break;
      await game.step(20, undefined, false);
    }
    await game.seconds(4, false); // (calmer, but before the plug pops out)
    const calm = await game.waterPeak();
    await game.page.keyboard.press("Space");
    await game.step(12, undefined, false);
    expect(await game.waterPeak()).toBeGreaterThan(calm + 0.1);
  });
});

test.describe("pool", () => {
  test.use({ query: "level=pool" });

  test("ripples: paddling stirs the swimming pool", async ({ game }) => {
    await call(game, "pool", "place", -6, -12, 0);
    await game.play([{ hold: ["ArrowRight"], seconds: 1 }], { draw: false });
    expect(await game.waterPeak()).toBeGreaterThan(0.2);
  });
});
