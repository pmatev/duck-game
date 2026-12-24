/** The pipes' flowing water (src/pipesWater.ts): streaks ride the flow, and like the bath: live ripples and soap foam. */
import { expect, test, type Game } from "./game";

const place = (game: Game, pipe: string, s: number, angle = 0) =>
  game.page.evaluate(([p, s, a]) => (window as any).__game.pipes.place(p, s, a), [pipe, s, angle] as const);
interface WaterState { time: number; edgeGap: number; ripples: boolean; foam: { pipe: number; popped: number; pipeAtEnd: number } }
const water = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.water()) as Promise<WaterState>;
const peak = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.ripplePeak()) as Promise<number>;

test.use({ query: "level=pipes" });

test("pipes water: foam keeps flowing round a pipe instead of piling up at its end", async ({ game }) => {
  await place(game, "bath", 2);
  expect((await water(game)).ripples, "ripples are off in ordinary play tests, as in the bath").toBe(false);
  const start = (await water(game)).foam.pipe;
  await game.step(600, undefined, false); // ten seconds: long enough for the water to carry foam the whole way down
  const w = await water(game);
  expect(start).toBeGreaterThan(5);
  // Bubbles pop at random (as in the bath), so a few go; most of the foam must still be about
  expect(w.foam.pipe).toBeGreaterThanOrEqual(Math.floor(start * 0.7));
  expect(w.foam.pipeAtEnd, "share of the foam bunched in the pipe's last fifth").toBeLessThan(0.4);
});

test("pipes water: a surge rolling down a pipe stays joined to the walls, and the camera never ends up under the water", async ({ game }) => {
  await place(game, "bath", 6);
  await game.page.evaluate(() => (window as any).__game.pipes.surge("bath", 1, 0));
  let deepest = -Infinity, widestGap = -Infinity;
  for (let i = 0; i < 16; i++) {
    await game.step(8);
    deepest = Math.max(deepest, await game.page.evaluate(() => (window as any).__game.pipes.cameraUnderWater()) as number);
    widestGap = Math.max(widestGap, (await water(game)).edgeGap);
  }
  expect(widestGap, "the water's edges reach into the wall: no gap to see under").toBeLessThan(0);
  expect(deepest, "the camera stays in the air").toBeLessThan(0);
  // Climbing a wall in the surge's wake changes nothing
  await game.page.keyboard.down("ArrowLeft");
  await game.step(40);
  await game.page.keyboard.up("ArrowLeft");
  expect((await water(game)).edgeGap).toBeLessThan(0);
});

test("pipes water: the duck always floats on the water, not above it: calm, up the walls, round bends and on a surge", async ({ game }) => {
  const depths: number[] = [];
  let drawnError = 0;
  await place(game, "bath", 3);
  await game.page.evaluate(() => (window as any).__game.pipes.surge("bath", 1, 0));
  await game.page.keyboard.down("ArrowUp");
  for (let i = 0; i < 24; i++) {
    // climbing one wall, then the other, through the bend into the long pipe, with the surge rolling past
    if (i === 6) await game.page.keyboard.down("ArrowLeft");
    if (i === 10) { await game.page.keyboard.up("ArrowLeft"); await game.page.keyboard.down("ArrowRight"); }
    if (i === 14) await game.page.keyboard.up("ArrowRight");
    await game.step(10);
    const d = await game.page.evaluate(() => (window as any).__game.pipes.duckUnderWater()) as { depth: number; drawnError: number };
    depths.push(d.depth);
    drawnError = Math.max(drawnError, d.drawnError);
  }
  await game.page.keyboard.up("ArrowUp");
  expect(drawnError, "the water the duck sits in is the water drawn").toBeLessThan(0.02);
  // Sat in it (0.22 deep: DUCK_SINK in src/pipesView.ts), give or take the water's bob
  for (const d of depths) {
    expect(d, `duck depth in the water at each moment: ${depths.map((x) => x.toFixed(2))}`).toBeGreaterThan(0.1);
    expect(d, `duck depth in the water at each moment: ${depths.map((x) => x.toFixed(2))}`).toBeLessThan(0.4);
  }
});

test.describe("live ripples", () => {
  test.use({ ripples: true });

  test("pipes water: paddling makes ripples on the pipe's water, as in the bath", async ({ game }) => {
    await place(game, "bath", 3);
    await game.page.keyboard.down("ArrowUp");
    await game.step(90);
    await game.page.keyboard.up("ArrowUp");
    expect((await water(game)).ripples).toBe(true);
    expect(await peak(game), "the duck's wake").toBeGreaterThan(0.3);
  });
});

test.describe("pipes water showcase", () => {
  // Live ripples only when recording clips: they are slow on CI's software GPU, and the gate checks them above
  test.use({ viewport: { width: 1280, height: 720 }, ripples: process.env.PLAYTEST_VIDEO === "1" });
  test("flowing water: surf a surge up the spiral", async ({ game }) => {
    await place(game, "spiral", 4);
    await game.page.evaluate(() => (window as any).__game.pipes.surge("spiral", 1, 2));
    await game.play([{ hold: ["ArrowUp"], seconds: 5 }]);
  });
  test("flowing water: surf a surge down the pipe and across its joints", async ({ game }) => {
    await place(game, "bath", 4);
    await game.page.evaluate(() => (window as any).__game.pipes.surge("bath", 1, 0));
    await game.play([{ seconds: 1.2 }, { hold: ["ArrowUp"], seconds: 2.5 }, { hold: ["ArrowUp", "ArrowLeft"], seconds: 1.2 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 1.5 }, { hold: ["ArrowUp"], seconds: 2 }]);
  });
  test("flowing water: paddle along the waste pipe, wake and foam on the flowing water", async ({ game }) => {
    await place(game, "bath", 1);
    await game.play([{ hold: ["ArrowUp"], seconds: 2 }, { seconds: 1.5 }, { hold: ["ArrowUp", "ArrowLeft"], seconds: 1.5 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 2 }, { seconds: 2 }]);
  });
});
