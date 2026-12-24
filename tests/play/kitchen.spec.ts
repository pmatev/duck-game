/** The kitchen, rough version (?level=kitchen): burst into the sink, flood the counter, ride it to the edge. */
import type { KitchenState } from "../../src/kitchen";
import { expect, test, type Game } from "./game";

const state = (game: Game) => game.state() as unknown as Promise<KitchenState>;
const kitchen = (game: Game, call: string, ...args: unknown[]) => game.page.evaluate(([c, a]) => (window as any).__game.kitchen[c as string](...(a as unknown[])), [call, args] as const);
const todo = (game: Game) => game.page.locator("#todo").textContent();

/** The arrow keys that steer closest to a direction (Blender xy) from the kitchen's camera angle. */
async function kitchenKeys(game: Game, dx: number, dy: number) {
  const f = await game.page.evaluate(() => (window as any).__game.kitchen.forward());
  const l = Math.hypot(dx, dy), x = (dx * f.y - dy * f.x) / l, y = (dx * f.x + dy * f.y) / l;
  return [...(x > 0.38 ? ["ArrowRight"] : x < -0.38 ? ["ArrowLeft"] : []), ...(y > 0.38 ? ["ArrowUp"] : y < -0.38 ? ["ArrowDown"] : [])];
}

test.use({ query: "level=kitchen" });

test("kitchen: the pipe bursts the duck up into the sink", async ({ game }) => {
  expect((await state(game)).mode).toBe("burst");
  await game.seconds(1.2);
  const up = await state(game);
  expect(up.mode).toBe("air");
  expect(up.z).toBeGreaterThan(1);
  await game.seconds(2);
  expect((await state(game)).mode).toBe("water");
  expect(await todo(game)).toContain("☐ Make the sink overflow");
});

test("kitchen: plug it, turn the tap on, and the flood carries the duck over the edge to Play again", async ({ game }) => {
  await game.seconds(3, false);
  await kitchen(game, "placeToy", "sponge", -3, -0.5);
  await kitchen(game, "place", 1.4, 1.5, 90);
  await game.play([{ hold: ["ArrowUp"], seconds: 1.5 }], { draw: false });
  expect((await state(game)).tapOn).toBe(true);
  await game.play([{ hold: ["ArrowRight"], seconds: 12 }], { draw: false });
  expect(await todo(game)).toContain("☑ Make the sink overflow");
  for (let i = 0; i < 60 && !(await state(game)).finished; i++) await game.seconds(1, false);
  expect((await state(game)).finished).toBe(true);
  await game.step(1);
  await expect(game.page.locator("#finale")).toBeVisible();
  await game.page.locator("#play-again").click();
  await game.step(1);
  expect((await state(game)).mode).toBe("burst");
  await expect(game.page.locator("#finale")).toBeHidden();
});

test("kitchen: Space hops on the counter, and holding it down is one hop", async ({ game }) => {
  await kitchen(game, "setLevel", -1);
  await kitchen(game, "place", 9, 0, 0);
  await game.page.keyboard.down("Space");
  await game.page.keyboard.down("Space"); // the browser's key repeat
  await game.step(10);
  expect((await state(game)).mode).toBe("air");
  await game.seconds(1.5);
  const s = await state(game);
  expect(s.mode).toBe("land");
  expect(s.hops).toBe(1);
  await game.page.keyboard.up("Space");
});

test.describe("kitchen showcase", () => {
  test.use({ ripples: true, viewport: { width: 1280, height: 720 } });

  test("burst into the sink and shove the sponge over the plughole", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await kitchen(game, "placeToy", "sponge", 0.6, -0.7);
    await game.seconds(3);
    await kitchen(game, "place", 2.9, -0.8, 180);
    await game.play([{ seconds: 0.5 }, { hold: ["ArrowLeft"], seconds: 2.2 }, { seconds: 1 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 1.3 }, { hold: ["ArrowUp"], seconds: 1.4 }, { seconds: 2 }]);
    expect((await state(game)).goalsDone.sort()).toEqual(["plug", "tap"]);
  });

  test("the sink spills and the duck surfs the flood down the counter", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await kitchen(game, "placeToy", "sponge", -3, -0.5);
    await kitchen(game, "setLevel", -0.15);
    await kitchen(game, "place", 3, 1, 0);
    await kitchen(game, "turnTap");
    await game.play([{ seconds: 1 }, { hold: ["ArrowRight"], seconds: 7 }, { hold: ["ArrowRight", "ArrowUp"], seconds: 2.5 }, { hold: ["ArrowRight"], seconds: 6 }]);
  });

  test("hop onto the chopping board for the magnet, then over the edge", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await kitchen(game, "placeToy", "sponge", -3, -0.5);
    await kitchen(game, "setLevel", 0.25);
    await kitchen(game, "turnTap");
    await kitchen(game, "place", 8, 1, 0);
    // (let the flood run along first, without filming it)
    await game.page.evaluate(() => { for (let i = 0; i < 540; i++) { (window as any).__game.step(1, undefined, false); (window as any).__game.kitchen.place(19, 1, 0); } });
    await game.play([{ hold: ["ArrowRight"], seconds: 1.3 }, { hold: ["ArrowDown"], seconds: 0.5 }]);
    await game.page.keyboard.down("ArrowDown");
    await game.play([{ tap: "Space", seconds: 1.3 }]);
    await game.page.keyboard.up("ArrowDown");
    for (let i = 0; i < 8 && !(await state(game)).goalsDone.includes("magnet"); i++) {
      const s = await state(game);
      await game.play([{ hold: await kitchenKeys(game, 24 - s.x, -2 - s.y), tap: "Space", seconds: 1 }]);
    }
    expect((await state(game)).goalsDone).toContain("magnet");
    await game.play([{ hold: ["ArrowRight"], tap: "Space", seconds: 1.1 }, { hold: ["ArrowRight"], tap: "Space", seconds: 1.1 }, { hold: ["ArrowRight"], seconds: 3 }]);
  });
});
