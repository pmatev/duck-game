import { test, expect, type Game } from "./game";

/** Hold keys for a while, checking the camera every few frames. */
async function watch(game: Game, keys: string[], seconds: number, check: (c: Awaited<ReturnType<Game["camera"]>>) => void) {
  for (const k of keys) await game.page.keyboard.down(k);
  for (let i = 0; i < Math.round(seconds * 6); i++) {
    await game.step(10);
    check(await game.camera());
  }
  for (const k of keys) await game.page.keyboard.up(k);
}

test.describe("follow camera", () => {
  test("starts with the duck in the middle of the screen", async ({ game }) => {
    const c = await game.camera();
    expect(Math.abs(c.duckScreenX)).toBeLessThan(0.02);
    expect(Math.abs(c.duckScreenY)).toBeLessThan(0.02);
  });

  test("keeps the duck near the middle while paddling around the tub", async ({ game }) => {
    const keep = (c: Awaited<ReturnType<Game["camera"]>>) => {
      expect(Math.abs(c.duckScreenX), "duck stays in the middle half across").toBeLessThan(0.5);
      expect(Math.abs(c.duckScreenY), "duck stays in the middle half up and down").toBeLessThan(0.5);
    };
    for (const keys of [["ArrowLeft"], ["ArrowUp"], ["ArrowRight"], ["ArrowDown"], ["ArrowDown", "ArrowLeft"]]) {
      await watch(game, keys, 1.5, keep);
    }
  });

  test("moves to follow the duck", async ({ game }) => {
    const start = await game.camera();
    await game.play([{ hold: ["ArrowRight"], seconds: 2 }, { seconds: 2 }]);
    const end = await game.camera();
    const s = await game.state();
    expect(Math.hypot(end.focusX - start.focusX, end.focusY - start.focusY)).toBeGreaterThan(1);
    expect(Math.hypot(end.focusX - s.x, end.focusY - s.y), "settles close to the duck").toBeLessThan(0.4);
  });

  test("holds still for a tiny nudge", async ({ game }) => {
    const start = await game.camera();
    await game.play([{ hold: ["ArrowUp"], seconds: 0.1 }, { seconds: 3 }]);
    const end = await game.camera();
    expect(end.focusX).toBe(start.focusX);
    expect(end.focusY).toBe(start.focusY);
  });

  test("comes to rest after the duck stops, with no drifting or jitter", async ({ game }) => {
    await game.play([{ hold: ["ArrowLeft", "ArrowUp"], seconds: 2 }, { seconds: 5 }]);
    const a = await game.camera();
    await game.seconds(2);
    const b = await game.camera();
    expect(Math.hypot(b.focusX - a.focusX, b.focusY - a.focusY)).toBeLessThan(1e-3);
  });

  test("jumps with the duck when it is teleported", async ({ game }) => {
    await game.teleport(-1.5, -0.6, 0);
    const c = await game.camera();
    expect(c.focusX).toBeCloseTo(-1.5, 6);
    expect(c.focusY).toBeCloseTo(-0.6, 6);
  });
});
