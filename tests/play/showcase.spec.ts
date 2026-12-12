/** Short clips of normal play for a human to watch after each change (recorded with PLAYTEST_VIDEO=1). */
import { test } from "./game";

test.use({ viewport: { width: 1280, height: 720 } });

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

  test("the camera glides after the duck and settles", async ({ game }) => {
    await game.play([
      { seconds: 0.6 },
      { hold: ["ArrowLeft"], seconds: 2.0 },
      { seconds: 1.5 },
      { hold: ["ArrowRight", "ArrowUp"], seconds: 2.4 },
      { seconds: 1.5 },
      { hold: ["ArrowDown"], seconds: 0.15 },
      { tap: "Space", seconds: 1.8 },
    ]);
  });

  test("paddle, stop dead, freeze, then turn round", async ({ game }) => {
    await game.play([
      { seconds: 0.5 },
      { hold: ["ArrowLeft"], seconds: 1.2 },
      { seconds: 1.5 },
      { hold: ["ArrowRight"], seconds: 1.6 },
      { seconds: 1.5 },
      { hold: ["ArrowUp"], seconds: 0.5 },
      { hold: ["ArrowDown"], seconds: 0.9 },
      { seconds: 1.5 },
    ]);
  });
});
