import { test, expect, expectInsideTub } from "./game";

const dot = (a: { x: number; y: number }, b: { x: number; y: number }) => a.x * b.x + a.y * b.y;

test.describe("paddling", () => {
  test("the duck floats still when nothing is pressed", async ({ game }) => {
    const start = await game.state();
    const end = await game.seconds(3);
    expect(Math.hypot(end.x - start.x, end.y - start.y)).toBeLessThan(1e-9);
    expect(end.paddle).toBe(0);
  });

  for (const [key, dir] of [["ArrowUp", "away"], ["ArrowDown", "towards the camera"], ["ArrowLeft", "left"], ["ArrowRight", "right"]] as const) {
    test(`${key} paddles ${dir}`, async ({ game }) => {
      const f = await game.forward();
      const r = { x: f!.y, y: -f!.x }; // screen right
      const start = await game.teleport(0, 4.6, 0);
      const end = await game.play([{ hold: [key], seconds: 0.5 }]);
      const move = { x: end.x - start.x, y: end.y - start.y };
      const along = { ArrowUp: dot(move, f!), ArrowDown: -dot(move, f!), ArrowRight: dot(move, r), ArrowLeft: -dot(move, r) }[key];
      expect(along, "moved in the pressed direction").toBeGreaterThan(0.1);
      expect(end.paddle, "paddling animation is on").toBeGreaterThan(0.9);
    });
  }

  test("WASD does exactly what the arrow keys do", async ({ game }) => {
    const pairs = [["ArrowUp", "KeyW"], ["ArrowLeft", "KeyA"], ["ArrowDown", "KeyS"], ["ArrowRight", "KeyD"]];
    await game.teleport(0, 4.6, 0);
    const a = await game.play(pairs.map(([k]) => ({ hold: [k], seconds: 0.4 })));
    await game.teleport(0, 4.6, 0);
    const b = await game.play(pairs.map(([, k]) => ({ hold: [k], seconds: 0.4 })));
    expect(b.x).toBeCloseTo(a.x, 9);
    expect(b.y).toBeCloseTo(a.y, 9);
    expect(b.heading).toBeCloseTo(a.heading, 6);
  });

  test("paddling diagonally is no faster than straight", async ({ game }) => {
    await game.teleport(0, 4.6, 0);
    const straight = await game.play([{ hold: ["ArrowUp"], seconds: 0.4 }]);
    await game.teleport(0, 4.6, 0);
    const diagonal = await game.play([{ hold: ["ArrowUp", "ArrowRight"], seconds: 0.4 }]);
    expect(diagonal.speed).toBeCloseTo(straight.speed, 6);
  });

  test("the duck turns to face where it paddles", async ({ game }) => {
    const f = await game.forward();
    await game.teleport(0, 4.6, 0);
    const s = await game.play([{ hold: ["ArrowUp"], seconds: 1.5 }]);
    const want = (Math.atan2(f!.y, f!.x) * 180) / Math.PI;
    const diff = Math.abs(((s.heading - want + 540) % 360) - 180);
    expect(diff).toBeLessThan(2);
  });

  test("the duck glides to a stop after letting go", async ({ game }) => {
    await game.teleport(0, 4.6, 0);
    const moving = await game.play([{ hold: ["ArrowLeft"], seconds: 0.4 }]);
    expect(moving.speed).toBeGreaterThan(0.5);
    const later = await game.seconds(4);
    expect(later.speed).toBeLessThan(0.02);
    expect(later.paddle).toBe(0);
    expectInsideTub(later, await game.bounds(), await game.edgePad());
  });
});

test.describe("squeaking", () => {
  test("Space squeaks and the squeak fades", async ({ game }) => {
    const s = await game.play([{ tap: "Space", seconds: 1 / 60 }]);
    expect(s.squeak).toBeGreaterThan(0.9);
    const later = await game.seconds(1);
    expect(later.squeak).toBe(0);
  });

  test("a click squeaks", async ({ game }) => {
    const s = await game.play([{ click: true, seconds: 1 / 60 }]);
    expect(s.squeak).toBeGreaterThan(0.9);
  });

  test("spamming squeak stays in range", async ({ game }) => {
    for (let i = 0; i < 30; i++) {
      const s = await game.play([{ tap: "Space", seconds: 2 / 60 }]);
      expect(s.squeak).toBeGreaterThan(0);
      expect(s.squeak).toBeLessThanOrEqual(1);
    }
  });
});

test.describe("touch", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("a tap squeaks on a phone", async ({ game, page }) => {
    await page.touchscreen.tap(195, 422);
    const s = await game.step(1);
    expect(s.squeak).toBeGreaterThan(0.9);
  });
});
