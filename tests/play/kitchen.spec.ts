/** The kitchen, rough version (?level=kitchen): burst into the sink, flood the counter, ride it down to the floor and surf out of the dog flap. */
import type { KitchenState } from "../../src/kitchen";
import { expect, test, type Game } from "./game";

const state = (game: Game) => game.state() as unknown as Promise<KitchenState>;
const kitchen = (game: Game, call: string, ...args: unknown[]) => game.page.evaluate(([c, a]) => (window as any).__game.kitchen[c as string](...(a as unknown[])), [call, args] as const);
const todo = (game: Game) => game.page.locator("#todo").textContent();
/** What the note asks for once it has shown the goals just done, ticked, a few seconds each. */
async function asks(game: Game) {
  for (let i = 0; i < 15 && (await todo(game))?.startsWith("✓"); i++) await game.seconds(1);
  return todo(game);
}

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
  expect(await todo(game)).toBe("Push the sponge over the plughole");
});

/** Fill the counter and get the falls running, with the duck kept near (x, y) meanwhile. (Putting it back draws a frame, which is slow, so that is only twice a second.) */
const flood = (game: Game, x: number, y: number, seconds: number) => game.page.evaluate(([x, y, n]) => {
  const g = (window as any).__game;
  g.kitchen.placeToy("sponge", -3, -0.5);
  g.kitchen.setLevel(0.25);
  g.kitchen.turnTap();
  for (let i = 0; i < n; i += 30) { g.kitchen.place(x, y, 0); g.step(30, undefined, false); }
  g.kitchen.place(x, y, 0);
}, [x, y, Math.round(seconds * 60)] as const);

/** Paddle towards a point, choosing keys again every so often, until `done` (or time runs out). */
async function paddleTo(game: Game, x: number, y: number, seconds: number, done: (s: KitchenState) => boolean, draw = false) {
  for (let i = 0; i < seconds * 4; i++) {
    const s = await state(game);
    if (done(s)) return s;
    await game.play([{ hold: await kitchenKeys(game, x - s.x, y - s.y), seconds: 0.25 }], { draw });
  }
  return state(game);
}

test("kitchen: plug it, turn the tap on, and the flood carries the duck down the waterfall to the floor", async ({ game }) => {
  await game.seconds(3, false);
  await kitchen(game, "placeToy", "sponge", -3, -0.5);
  await kitchen(game, "place", 1.4, 1.5, 90);
  await game.play([{ hold: ["ArrowUp"], seconds: 1.5 }], { draw: false });
  expect((await state(game)).tapOn).toBe(true);
  await game.play([{ hold: ["ArrowRight"], seconds: 12 }], { draw: false });
  expect((await state(game)).goalsDone).toContain("overflow");
  for (let i = 0; i < 60 && !((await state(game)).onFloor && (await state(game)).mode === "water"); i++) await game.seconds(1, false);
  const s = await state(game);
  expect(s.onFloor).toBe(true);
  expect(s.lake).toBeGreaterThan(0.1);
  expect(s.goalsDone).toContain("edge");
  await game.step(1);
  // The note now asks for what there is to do down here
  expect(await asks(game)).toBe("Set off the washing machine");
});

test("kitchen: paddling into the dog flap leads out into the garden level", async ({ game }) => {
  await flood(game, 38, -3, 14);
  expect((await paddleTo(game, 60, -3, 40, (s) => s.mode === "out")).mode).toBe("out");
  await game.seconds(1);
  expect(await todo(game)).toContain("✓Go out through the dog flap");
  const garden = game.page.waitForURL(/level=garden/);
  await game.seconds(2.5).catch(() => {}); // (the page may leave before the last step answers)
  await garden;
  expect(game.page.url()).toContain("test"); // keeps the rest of the address
});

test("kitchen: up on the stick stays up on screen once the camera has swung round for the floor", async ({ game }) => {
  const before = await kitchen(game, "forward") as { x: number; y: number };
  await kitchen(game, "place", 46, -3, 0);
  await game.seconds(4);
  const after = await kitchen(game, "forward") as { x: number; y: number };
  expect(after.x).toBeGreaterThan(before.x + 0.2);
  expect(Math.hypot(after.x, after.y)).toBeCloseTo(1);
  const from = await state(game);
  await game.play([{ hold: ["ArrowUp"], seconds: 2 }]);
  const to = await state(game);
  const dx = to.x - from.x, dy = to.y - from.y;
  expect((dx * after.x + dy * after.y) / Math.hypot(dx, dy)).toBeGreaterThan(0.95);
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

test("kitchen: a duck on the move hops onto Biscuit's bed and keeps going after the keys are let go", async ({ game }) => {
  await kitchen(game, "place", 44.7, -5, -90);
  await game.seconds(2, false); // (the camera swings round to the floor)
  await paddleTo(game, 44.7, -20, 3, (s) => s.y < -6);
  const from = await state(game);
  expect(from.mode).toBe("land");
  await game.play([{ hold: await kitchenKeys(game, 0, -1), tap: "Space", seconds: 0.3 }], { draw: false });
  const up = await state(game);
  expect(up.mode).toBe("air");
  await game.step(6);
  expect((await state(game)).vy).toBeCloseTo(up.vy); // flies straight on, no keys held
  await game.seconds(3);
  const on = await state(game);
  expect(on.mode).toBe("land");
  expect(on.z).toBeCloseTo(-8.1);
});

test("kitchen: the scales fling the duck up to the top shelf, and the tray sledges it down to the floor", async ({ game }) => {
  await kitchen(game, "setLevel", -1);
  await kitchen(game, "place", 16, 0.5, 0, 1);
  await game.seconds(4);
  let s = await state(game);
  expect(s.goalsDone).toContain("scales");
  expect(s.z).toBe(6);
  expect(await asks(game)).toBe("Find the magnet on the top shelf");
  await paddleTo(game, 23.7, 2.1, 30, (s) => s.mode === "tray");
  await game.seconds(4);
  s = await state(game);
  expect(s.goalsDone).toContain("tray");
  expect(s.onFloor).toBe(true);
  expect(await asks(game)).toContain("Set off the washing machine");
});

test("kitchen: leaning on the bottle blows a bubble that carries the duck up, and Space pops it over the shelf", async ({ game }) => {
  await kitchen(game, "setLevel", -1);
  await kitchen(game, "place", 7.7, 1.7, 90);
  await paddleTo(game, 7.7, 3, 6, (s) => s.bubbles > 0);
  await paddleTo(game, 9, 0.9, 10, (s) => s.mode === "bubble");
  await paddleTo(game, 14, 2.4, 6, (s) => s.z > 7 && s.x > 11);
  await game.play([{ tap: "Space", seconds: 1.5 }]);
  const s = await state(game);
  expect(s.z).toBe(6);
  expect(s.goalsDone).toContain("bubble");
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

  test("ride the flood over the edge and down the waterfall", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await flood(game, 21, 1.2, 4.2);
    await paddleTo(game, 34, 0, 9, (s) => s.onFloor && s.mode === "water", true);
    await paddleTo(game, 41, -3, 4, () => false, true);
  });

  test("set off the washing machine, then bounce on Biscuit's bed", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await flood(game, 37.5, 0.5, 13);
    await paddleTo(game, 37.5, 9, 3, (s) => s.goalsDone.includes("washer"), true);
    await paddleTo(game, 40.5, -2, 4.5, (s) => s.y < -1.5, true);
    await paddleTo(game, 44.7, -7, 8, (s) => s.y < -6.6, true);
    for (let i = 0; i < 6 && !(await state(game)).goalsDone.includes("bounce"); i++) {
      const s = await state(game);
      await game.play([{ hold: await kitchenKeys(game, 44.75 - s.x, -9.7 - s.y), tap: "Space", seconds: 1 }]);
    }
    expect((await state(game)).goalsDone).toContain("bounce");
    await game.seconds(1.5);
  });

  test("hop about the dry floor and up onto Biscuit's bed for the magnet", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await kitchen(game, "place", 54, -11, 180);
    await game.seconds(4, false); // (the camera swings round to the floor)
    // Waddle, hop on the move, then hop with the keys let go: it flies and glides on
    const left = await kitchenKeys(game, -1, 0);
    await game.play([{ hold: left, seconds: 0.8 }, { hold: left, tap: "Space", seconds: 1 }, { tap: "Space", seconds: 1.5 }]);
    for (let i = 0; i < 8 && !(await state(game)).goalsDone.includes("bounce"); i++) {
      const s = await state(game);
      await game.play([{ hold: await kitchenKeys(game, 44.75 - s.x, -9.7 - s.y), tap: "Space", seconds: 0.45 }, { seconds: 0.7 }]);
    }
    expect((await state(game)).goalsDone).toContain("bounce");
    await game.seconds(1.5);
  });

  test("surf across the floor and out through the dog flap", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await flood(game, 35.5, -3, 13.5);
    expect((await paddleTo(game, 60, -3, 16, (s) => s.mode === "out", true)).mode).toBe("out");
    await game.seconds(2.9);
  });

  test("paddle across the floor and straight out through the dog flap", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await flood(game, 47, -4, 13);
    await kitchen(game, "turnTap");
    expect((await paddleTo(game, 60, -3, 16, (s) => s.mode === "out", true)).mode).toBe("out");
    await game.seconds(1.5);
  });

  test("get flung by the scales, then sledge off the shelf on the tray", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await flood(game, 14, 2, 14);
    for (let i = 0; i < 8 && !((await state(game)).z > 0.5); i++) {
      const s = await state(game);
      await game.play([{ hold: await kitchenKeys(game, 16 - s.x, 0.5 - s.y), tap: "Space", seconds: 0.8 }]);
    }
    await game.seconds(3.5);
    await paddleTo(game, 23.7, 2.1, 15, (s) => s.mode === "tray", true);
    await game.seconds(2);
    await paddleTo(game, 46, 2.1, 5, (s) => s.x > 46, true);
    await paddleTo(game, 60, -5, 6, (s) => s.mode === "out", true);
    await game.seconds(1.5);
  });

  test("blow a giant bubble and ride it up to the top shelf", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await kitchen(game, "place", 8, 0.8, 90);
    await paddleTo(game, 7.7, 3, 6, (s) => s.bubbles > 0, true);
    await paddleTo(game, 9, 0.9, 10, (s) => s.mode === "bubble", true);
    await paddleTo(game, 12, 2.4, 6, (s) => s.z > 7.2 && s.x > 11, true);
    await game.play([{ tap: "Space", seconds: 1.6 }]);
    await paddleTo(game, 11.5, 2.2, 4, (s) => s.goalsDone.includes("shelf"), true);
    await game.seconds(1);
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
