/**
 * Water look options (?water=painted|waves|sim), side by side on the same route so Peter can
 * compare them. Each must render without console errors; with PLAYTEST_VIDEO=1 each records a clip.
 */
import { expect, test } from "./game";

test.use({ viewport: { width: 1280, height: 720 } });

for (const mode of ["flat", "painted", "waves", "sim"]) {
  test.describe(`water ${mode}`, () => {
    test.use({ query: `water=${mode}` });

    test("a lap, a bump and a squeak", async ({ game }) => {
      const s = await game.play([
        { seconds: 0.6 },
        { hold: ["ArrowLeft"], seconds: 2.0 },
        { hold: ["ArrowUp"], seconds: 0.6 },
        { hold: ["ArrowRight"], seconds: 2.6 },
        { seconds: 1.0 },
        { hold: ["ArrowDown", "ArrowRight"], seconds: 1.4 },
        { tap: "Space", seconds: 1.2 },
        { tap: "Space", seconds: 2.0 },
      ]);
      expect(Number.isFinite(s.x)).toBe(true);
    });
  });
}
