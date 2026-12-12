import { test, expect } from "./game";

test.describe("floating", () => {
  test("ripples trail the moving duck and fade once it stops", async ({ game }) => {
    await game.teleport(1.6, 4.6, 180);
    const moving = await game.play([{ hold: ["ArrowLeft"], seconds: 1.2 }]);
    expect(moving.ripples).toBeGreaterThanOrEqual(2);
    const later = await game.seconds(2.5);
    expect(later.ripples).toBe(0);
  });

  test("the nose dips when paddling starts and settles at cruising speed", async ({ game }) => {
    await game.teleport(1.6, 4.6, 180);
    const start = await game.play([{ hold: ["ArrowLeft"], seconds: 0.15 }]);
    expect(start.pitch).toBeGreaterThan(1);
    await game.teleport(0, 4.6, 0);
    const idle = await game.seconds(3);
    expect(Math.abs(idle.pitch)).toBeLessThan(0.01);
  });

  test("bumping a side pushes the duck down and it bobs back up", async ({ game }) => {
    await game.teleport(0.5, 4.6, 0);
    let lowest = 0;
    await game.page.keyboard.down("ArrowRight");
    for (let i = 0; i < 40; i++) lowest = Math.min(lowest, (await game.step(3)).height);
    await game.page.keyboard.up("ArrowRight");
    expect(lowest, "dipped below the resting bob").toBeLessThan(-0.03);
    const after = await game.seconds(3);
    expect(Math.abs(after.height)).toBeLessThan(0.03);
  });
});
