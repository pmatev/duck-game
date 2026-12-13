/** The tub's water: the duck stirs it, it settles, and squeaks and bumps send out rings. */
import { expect, test } from "./game";

test.describe("water", () => {
  test.use({ ripples: true });

  test("returns to flat calm a while after the duck stops", async ({ game }) => {
    await game.teleport(4, 0, 180);
    await game.play([{ hold: ["ArrowLeft"], seconds: 1.0 }]);
    expect(await game.waterPeak()).toBeGreaterThan(0.2);
    await game.seconds(12);
    expect(await game.waterPeak()).toBeLessThan(0.03);
  });

  test("paddling stirs the water, and it settles once the duck stops", async ({ game }) => {
    await game.teleport(4, 0, 180);
    await game.play([{ hold: ["ArrowLeft"], seconds: 1.2 }]);
    const stirred = await game.waterPeak();
    expect(stirred).toBeGreaterThan(0.2);
    await game.seconds(8);
    expect(await game.waterPeak()).toBeLessThan(stirred * 0.2);
  });

  test("a squeak sends out ripples from a still duck", async ({ game }) => {
    await game.teleport(0, 0, 0);
    await game.seconds(1);
    const before = await game.waterPeak();
    await game.play([{ tap: "Space", seconds: 0.3 }]);
    expect(await game.waterPeak()).toBeGreaterThan(before + 0.1);
  });

  test("bumping a side makes a bigger splash than a squeak", async ({ game }) => {
    await game.teleport(0, 0, 0);
    await game.play([{ tap: "Space", seconds: 0.3 }]);
    const squeak = await game.waterPeak();
    const b = await game.bounds();
    await game.teleport(b.maxX - 2.2, 0, 0); // about a duck length from the right end
    let splash = 0;
    await game.page.keyboard.down("ArrowRight");
    for (let i = 0; i < 30; i++) { await game.step(4); splash = Math.max(splash, await game.waterPeak()); }
    await game.page.keyboard.up("ArrowRight");
    expect(splash).toBeGreaterThan(squeak);
  });
});
