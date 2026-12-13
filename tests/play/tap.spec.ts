/** The tap: bump a handle to turn it on; its current carries the duck down the tub and bubbles show where it flows. */
import { expect, test } from "./game";

const tap = (game: import("./game").Game, toggle = false) =>
  game.page.evaluate((t) => (window as any).__game.tap(t), toggle) as Promise<{ on: boolean; level: number; spoutX: number; bubbles: number; bubbleMaxX: number }>;

test.describe("the tap", () => {
  test("paddling into a handle turns the tap on, and again turns it off", async ({ game }) => {
    const b = await game.bounds();
    const left = await game.keysToward(-1, 0), right = await game.keysToward(1, 0);
    await game.teleport(b.minX + 3, 1.5, 180);
    await game.play([{ hold: left, seconds: 2 }], { draw: false });
    expect((await tap(game)).on).toBe(true);
    // Back off and bump it again
    await game.play([{ hold: right, seconds: 0.8 }, { hold: left, seconds: 1.6 }], { draw: false });
    expect((await tap(game)).on).toBe(false);
  });

  test("bumping the end under the spout doesn't turn it", async ({ game }) => {
    const b = await game.bounds();
    await game.teleport(b.minX + 3, 0, 180);
    await game.play([{ hold: await game.keysToward(-1, 0), seconds: 2 }], { draw: false });
    expect((await tap(game)).on).toBe(false);
  });

  test("the current carries a frozen duck down the tub, and bubbles drift along it", async ({ game }) => {
    const b = await game.bounds();
    await game.teleport(b.minX + 1.6, 0, 90);
    await tap(game, true);
    const start = await game.state();
    let s = start, alwaysStill = true;
    for (let i = 0; i < 30; i++) { s = await game.step(6, undefined, i % 10 === 9); if (i > 5) alwaysStill &&= s.still; }
    expect(s.x - start.x).toBeGreaterThan(2); // about 3 s at 1 to 1.5 units/s
    expect(alwaysStill).toBe(true); // drifting with the water still counts as frozen
    const t = await tap(game);
    expect(t.bubbles).toBeGreaterThan(20);
    expect(t.bubbleMaxX).toBeGreaterThan(t.spoutX + 2);
  });

  test("paddling up the current is slow but gets there", async ({ game }) => {
    const b = await game.bounds();
    const left = await game.keysToward(-1, 0);
    // Without the tap
    await game.teleport(b.minX + 5, 0, 180);
    let s = await game.play([{ hold: left, seconds: 1.5 }], { draw: false });
    const calm = b.minX + 5 - s.x;
    // Against it
    await game.teleport(b.minX + 5, 0, 180);
    await tap(game, true);
    await game.seconds(1, false);
    const from = (await game.state()).x;
    s = await game.play([{ hold: left, seconds: 1.5 }], { draw: false });
    const against = from - s.x;
    expect(against).toBeGreaterThan(0.3);
    expect(against).toBeLessThan(calm * 0.7);
  });
});
