/** The pipes' flowing water (src/pipesWater.ts): streaks ride the flow, falls pour into the chamber, two looks to compare. */
import { expect, test, type Game } from "./game";

const place = (game: Game, pipe: string, s: number, angle = 0) =>
  game.page.evaluate(([p, s, a]) => (window as any).__game.pipes.place(p, s, a), [pipe, s, angle] as const);
const water = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.water()) as Promise<{ look: string; time: number; falls: { x: number; y: number; on: boolean }[] }>;

/** A small greyscale copy of part of the frame (fractions of the screen). */
const patch = (game: Game, x0: number, y0: number, x1: number, y1: number) => game.page.evaluate(([x0, y0, x1, y1]) => {
  const src = document.querySelector("canvas")!;
  const cv = document.createElement("canvas");
  cv.width = 64; cv.height = 36;
  const g = cv.getContext("2d")!;
  g.drawImage(src, x0 * src.width, y0 * src.height, (x1 - x0) * src.width, (y1 - y0) * src.height, 0, 0, 64, 36);
  return Array.from(g.getImageData(0, 0, 64, 36).data.filter((_, i) => i % 4 === 1));
}, [x0, y0, x1, y1] as const);
const difference = (a: number[], b: number[]) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

test.use({ query: "level=pipes&shot" }); // shot: keeps the frame readable

test("pipes water: the chamber's pool keeps drifting while the duck sits still, and the spout pours into it", async ({ game }) => {
  await place(game, "chamber", 35, 2);
  await game.step(90);
  const w = await water(game);
  expect(w.look).toBe("painted");
  // The spout's fall lands just out from the west wall, and is pouring
  const spout = w.falls.find((f) => f.x < 30)!;
  expect(spout.on).toBe(true);
  expect(spout.x).toBeGreaterThan(27.3);
  // Open water away from the duck: its pattern moves on, though the camera and duck are still
  const before = await patch(game, 0.55, 0.55, 0.95, 0.8);
  await game.step(60);
  const after = await patch(game, 0.55, 0.55, 0.95, 0.8);
  expect(difference(before, after), "the pool's surface moved").toBeGreaterThan(2);
  expect((await water(game)).time).toBeGreaterThan(w.time + 0.9);
});

test.describe("glassy look", () => {
  test.use({ query: "level=pipes&flow=glassy" });
  test("pipes water: ?flow=glassy draws the clear look", async ({ game }) => {
    await place(game, "drop", 14);
    await game.step(30);
    expect((await water(game)).look).toBe("glassy");
  });
});

test.describe("pipes water showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  for (const look of ["painted", "glassy"]) {
    test.describe(look, () => {
      test.use({ query: `level=pipes&flow=${look}` });
      test(`flowing water (${look}): down the big drop on a surge and out of the spout into the chamber`, async ({ game }) => {
        await place(game, "drop", 4);
        await game.page.evaluate(() => (window as any).__game.pipes.surge("drop", 1, 2));
        await game.play([{ hold: ["ArrowUp"], seconds: 9 }, { seconds: 3 }]);
      });
    });
  }
});
