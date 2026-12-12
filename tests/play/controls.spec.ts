import { test, expect, type Game } from "./game";

const finger = (game: Game, type: "pointerdown" | "pointermove" | "pointerup", id: number, x: number, y: number) => game.finger(type, id, x, y);

const dot = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.x + a.y * b.y;

test.describe("touch controls", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("dragging a finger paddles that way, and lifting it stops", async ({ game }) => {
    const f = (await game.forward())!;
    const start = await game.teleport(0, 4.6, 0);
    await finger(game, "pointerdown", 1, 200, 600);
    await finger(game, "pointermove", 1, 200, 560);
    await finger(game, "pointermove", 1, 200, 520); // drag up = away from the camera
    expect(await game.page.locator(".touch-stick").isVisible(), "thumbstick shows").toBe(true);
    const moving = await game.seconds(1);
    expect(dot({ x: moving.x - start.x, y: moving.y - start.y }, f)).toBeGreaterThan(0.3);
    expect(moving.squeak, "dragging is not a tap").toBe(0);
    await finger(game, "pointerup", 1, 200, 520);
    expect(await game.page.locator(".touch-stick").isVisible()).toBe(false);
    const after = await game.seconds(1);
    expect(after.speed).toBe(0);
    expect(after.still).toBe(true);
  });

  test("a small drag sneaks slower than a long one", async ({ game }) => {
    const speedFor = async (dy: number) => {
      await game.teleport(0, 4.6, 90);
      await finger(game, "pointerdown", 1, 200, 600);
      await finger(game, "pointermove", 1, 200, 600 - dy);
      const s = await game.seconds(0.8);
      await finger(game, "pointerup", 1, 200, 600 - dy);
      return s.speed;
    };
    const slow = await speedFor(25), fast = await speedFor(80);
    expect(slow).toBeGreaterThan(0.05);
    expect(slow).toBeLessThan(fast * 0.6);
  });

  test("a second finger taps to squeak while the first paddles", async ({ game }) => {
    await finger(game, "pointerdown", 1, 200, 600);
    await finger(game, "pointermove", 1, 260, 600);
    await game.seconds(0.3);
    await finger(game, "pointerdown", 2, 100, 200);
    await finger(game, "pointerup", 2, 100, 200);
    const s = await game.step(1);
    expect(s.squeak).toBeGreaterThan(0.9);
    expect(s.paddle).toBeGreaterThan(0);
    await finger(game, "pointerup", 1, 260, 600);
  });

  test("the hint explains touch controls on a phone", async ({ game, page }) => {
    await game.step(1);
    await expect(page.locator("#hint")).toHaveText("Drag to paddle · Tap to squeak");
  });
});

test.describe("gamepad", () => {
  test.beforeEach(async ({ page }) => {
    // A fake standard gamepad the test can tilt and press
    await page.addInitScript(() => {
      const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), connected: true, mapping: "standard", index: 0, id: "test pad" };
      (window as any).__pad = pad;
      navigator.getGamepads = () => [pad as unknown as Gamepad];
    });
  });
  const setPad = (game: Game, axes: number[], pressed: number[] = []) => game.page.evaluate(([axes, pressed]) => {
    const pad = (window as any).__pad;
    pad.axes = axes;
    pad.buttons.forEach((b: any, i: number) => { b.pressed = pressed.includes(i); b.value = b.pressed ? 1 : 0; });
  }, [axes, pressed] as const);

  test("the left stick paddles and letting go stops", async ({ game, page }) => {
    await page.reload();
    await page.waitForFunction(() => (window as any).__ready === true);
    const f = (await game.forward())!;
    const r = { x: f.y, y: -f.x };
    const start = await game.teleport(0, 4.6, 0);
    await setPad(game, [1, 0, 0, 0]);
    const moving = await game.seconds(0.8);
    expect(dot({ x: moving.x - start.x, y: moving.y - start.y }, r), "moved right").toBeGreaterThan(0.2);
    await setPad(game, [0, 0, 0, 0]);
    expect((await game.seconds(1)).still).toBe(true);
  });

  test("A squeaks once per press", async ({ game, page }) => {
    await page.reload();
    await page.waitForFunction(() => (window as any).__ready === true);
    await setPad(game, [0, 0, 0, 0], [0]);
    expect((await game.step(1)).squeak).toBeGreaterThan(0.9);
    const held = await game.seconds(1);
    expect(held.squeak, "holding A doesn't keep squeaking").toBe(0);
    await setPad(game, [0, 0, 0, 0]);
    await game.step(1);
    await setPad(game, [0, 0, 0, 0], [0]);
    expect((await game.step(1)).squeak).toBeGreaterThan(0.9);
  });
});
