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

  test("the duck rides its own bow wave, and its wake rocks it when it stops", async ({ game }) => {
    await game.teleport(-3, 0, 0);
    const right = await game.keysToward(1, 0);
    for (const k of right) await game.page.keyboard.down(k);
    const paddling = await game.step(90, undefined, false);
    for (const k of right) await game.page.keyboard.up(k);
    expect(paddling.ripple.along).toBeGreaterThan(0.02); // water heaped at the beak
    expect(paddling.wavePitch).toBeLessThan(-2); // nose lifted onto it
    let rockForward = -Infinity;
    for (let i = 0; i < 30; i++) rockForward = Math.max(rockForward, (await game.step(2, undefined, false)).wavePitch);
    expect(rockForward).toBeGreaterThan(2); // the wake catches up under the tail and tips the nose down
  });

  test("a squeak's rings bob the duck up and down", async ({ game }) => {
    await game.teleport(0, 0, 0);
    await game.seconds(1, false);
    await game.page.keyboard.press("Space");
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < 40; i++) {
      const s = await game.step(2, undefined, false);
      low = Math.min(low, s.ripple.height);
      high = Math.max(high, s.ripple.height);
    }
    expect(low).toBeLessThan(-0.005);
    expect(high).toBeGreaterThan(0.005);
  });
});
