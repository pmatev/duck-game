import { test, expect, expectInsideTub, rng } from "./game";

test.describe("tub edges", () => {
  const holds: [string, string[]][] = [
    ["far side", ["ArrowUp"]], ["near side", ["ArrowDown"]], ["left end", ["ArrowLeft"]], ["right end", ["ArrowRight"]],
    ["far-left corner", ["ArrowUp", "ArrowLeft"]], ["far-right corner", ["ArrowUp", "ArrowRight"]],
    ["near-left corner", ["ArrowDown", "ArrowLeft"]], ["near-right corner", ["ArrowDown", "ArrowRight"]],
  ];
  for (const [name, keys] of holds) {
    test(`pushing into the ${name} keeps the duck in the water`, async ({ game }) => {
      const b = await game.bounds();
      const pad = await game.edgePad();
      await game.teleport(0, 0, 0);
      for (let i = 0; i < 12; i++) {
        const s = await game.play([{ hold: keys, seconds: 0.5 }]);
        expectInsideTub(s, b, pad);
      }
    });
  }

  test("bouncing off a side sends the duck back gently", async ({ game }) => {
    const b = await game.bounds();
    await game.teleport(b.minX + 4, 0, 0); // close enough to the left end to hit it at full speed
    await game.play([{ hold: ["ArrowLeft"], seconds: 3 }]);
    expect((await game.state()).x, "reached the left end").toBeLessThan(b.minX + (await game.edgePad()) + 0.3);
    const after = await game.seconds(0.2);
    expect(after.speed, "no wild rebound").toBeLessThan(2);
    expectInsideTub(after, b, await game.edgePad());
  });
});

test.describe("awkward input", () => {
  test("holding opposite keys cancels out", async ({ game }) => {
    const start = await game.teleport(0, 0, 0);
    const s = await game.play([{ hold: ["ArrowLeft", "ArrowRight"], seconds: 1 }, { hold: ["ArrowUp", "ArrowDown"], seconds: 1 }]);
    expect(Math.hypot(s.x - start.x, s.y - start.y)).toBeLessThan(1e-9);
  });

  test("keys are released when the window loses focus", async ({ game, page }) => {
    await game.teleport(0, 0, 0);
    await page.keyboard.down("ArrowUp");
    await game.seconds(0.3);
    // Alt-tab away: the keyup never arrives, so the game must not keep paddling
    await page.evaluate(() => dispatchEvent(new Event("blur")));
    const s = await game.seconds(4);
    expect(s.keys).toEqual([]);
    expect(s.speed).toBeLessThan(0.02);
    await page.keyboard.up("ArrowUp");
  });

  test("a long freeze (tab asleep) does not fling the duck out", async ({ game }) => {
    const b = await game.bounds();
    const pad = await game.edgePad();
    await game.teleport(0, 0, 0);
    const before = await game.play([{ hold: ["ArrowRight"], seconds: 0.5 }]);
    for (const gap of [0.5, 10, 3600]) {
      const s = await game.step(1, gap);
      expectInsideTub(s, b, pad);
      expect(Math.hypot(s.x - before.x, s.y - before.y), `jump after a ${gap}s gap`).toBeLessThan(1);
    }
  });

  test.describe(() => {
    // Five minutes of ripple simulation in software WebGL takes minutes of CI time, and this test only checks the duck
    test.use({ query: "water=flat" });
    test("five minutes of random button mashing stays sane", async ({ game }) => {
      test.slow();
      const b = await game.bounds();
      const pad = await game.edgePad();
      const r = rng(42);
      const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "KeyW", "KeyA", "KeyS", "KeyD"];
      for (let elapsed = 0; elapsed < 300; ) {
        const hold = keys.filter(() => r() < 0.25);
        const seconds = 0.1 + r() * 1.5;
        const s = await game.play([{ hold, seconds, tap: r() < 0.3 ? "Space" : undefined }]);
        elapsed += seconds;
        expectInsideTub(s, b, pad);
        expect(Number.isFinite(s.speed) && Number.isFinite(s.heading)).toBe(true);
        expect(s.speed).toBeLessThan(5);
      }
    });
  });
});
