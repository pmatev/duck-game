/** Short clips of normal play, always recorded, for a human to watch after each change. */
import { test } from "./game";

test.use({ showcase: true, viewport: { width: 1280, height: 720 } });

test.describe("showcase", () => {
  test("a lap of the tub", async ({ game }) => {
    await game.play([
      { seconds: 0.5 },
      { hold: ["ArrowLeft"], seconds: 2.2 },
      { hold: ["ArrowUp"], seconds: 0.8 },
      { hold: ["ArrowRight"], seconds: 2.8 },
      { hold: ["ArrowDown"], seconds: 0.9 },
      { hold: ["ArrowLeft"], seconds: 1.2 },
      { tap: "Space", seconds: 1.5 },
    ]);
  });

  test("squeaks and bumping the sides", async ({ game }) => {
    await game.play([
      { tap: "Space", seconds: 0.8 },
      { hold: ["ArrowUp", "ArrowRight"], seconds: 2.5 },
      { tap: "Space", seconds: 0.6 },
      { hold: ["ArrowDown", "ArrowLeft"], seconds: 2.5 },
      { click: true, seconds: 0.4 },
      { click: true, seconds: 0.4 },
      { tap: "Space", seconds: 1.2 },
    ]);
  });
});
