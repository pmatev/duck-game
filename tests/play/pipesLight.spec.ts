/** Pipes lighting (?level=pipes&light=...): every mood stays cosy, never dark, all along the ride. */
import { expect, test, type Game } from "./game";

const place = (game: Game, pipe: string, s: number, angle = 0) =>
  game.page.evaluate(([p, s, a]) => (window as any).__game.pipes.place(p, s, a), [pipe, s, angle] as const);

/** Average brightness of the frame, and of its darkest tenth (0..1). */
const brightness = (game: Game) => game.page.evaluate(() => {
  const src = document.querySelector("canvas")!;
  const cv = document.createElement("canvas");
  cv.width = 160; cv.height = 90;
  const g = cv.getContext("2d")!;
  g.drawImage(src, 0, 0, cv.width, cv.height);
  const px = g.getImageData(0, 0, cv.width, cv.height).data;
  const lum: number[] = [];
  for (let i = 0; i < px.length; i += 4) lum.push((0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255);
  lum.sort((a, b) => a - b);
  return { mean: lum.reduce((a, b) => a + b, 0) / lum.length, darkest: lum.slice(0, lum.length / 10).reduce((a, b) => a + b, 0) / (lum.length / 10) };
});

const SPOTS: [string, string, number, number][] = [["the plughole", "bath", 0.6, 0], ["the big drop", "drop", 14, 0], ["the spout", "spout", 4, 0], ["the chamber", "chamber", 31, 1], ["the outfall", "outfall", 9, 0]];

for (const mood of ["lantern", "sunbeam", "glow"]) {
  test.describe(`pipes lighting: ${mood}`, () => {
    test.use({ query: `level=pipes&light=${mood}&shot` });
    test("never dark anywhere along the ride", async ({ game }) => {
      for (const [where, pipe, s, a] of SPOTS) {
        await place(game, pipe, s, a);
        await game.step(40);
        const { mean, darkest } = await brightness(game);
        expect(mean, `${where}: overall brightness`).toBeGreaterThan(0.35);
        expect(darkest, `${where}: darkest tenth of the screen`).toBeGreaterThan(0.12);
      }
    });
  });
}
