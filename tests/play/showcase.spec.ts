/** Short clips of normal play for a human to watch after each change (recorded with PLAYTEST_VIDEO=1). */
import { test } from "./game";

test.use({ viewport: { width: 1280, height: 720 }, ripples: true });

test.describe("showcase", () => {
  test("a lap of the tub", async ({ game }) => {
    await game.play([
      { seconds: 0.5 },
      { hold: ["ArrowLeft"], seconds: 4.5 },
      { hold: ["ArrowUp"], seconds: 1.4 },
      { hold: ["ArrowRight"], seconds: 7.0 },
      { hold: ["ArrowDown"], seconds: 1.8 },
      { hold: ["ArrowLeft"], seconds: 2.5 },
      { tap: "Space", seconds: 1.5 },
    ]);
  });

  test("squeaks and bumping the sides", async ({ game }) => {
    await game.play([
      { tap: "Space", seconds: 0.8 },
      { hold: ["ArrowUp", "ArrowRight"], seconds: 3.0 },
      { tap: "Space", seconds: 0.6 },
      { hold: ["ArrowDown", "ArrowLeft"], seconds: 3.5 },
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

  test("a long run-up into the end of the tub, then float back on the big wave", async ({ game }) => {
    const right = await game.keysToward(1, 0), left = await game.keysToward(-1, 0);
    await game.teleport(-3, 0, 0);
    await game.play([
      { seconds: 0.4 },
      { hold: right, seconds: 5.4 }, // a long run-up, flat out into the right end
      { hold: left, seconds: 0.5 }, // turn round
      { seconds: 4.5 }, // let go and float on the wave as it rolls back
    ]);
  });

  test("let go mid-run and the bow wave rolls on ahead", async ({ game }) => {
    const right = await game.keysToward(1, 0);
    await game.teleport(-6, 0, 0);
    await game.play([
      { seconds: 0.4 },
      { hold: right, seconds: 3.4 }, // flat out, heaping a bow wave
      { seconds: 6 }, // let go: the wave rolls on, bounces off the end and comes back under the duck
    ]);
  });

  test("let the bow wave go, turn as it comes back, and surf it home", async ({ game }) => {
    const right = await game.keysToward(1, 0), left = await game.keysToward(-1, 0);
    await game.teleport(-6, 0, 0);
    await game.play([
      { seconds: 0.4 },
      { hold: right, seconds: 3.5 }, // flat out, heaping a bow wave
      { seconds: 4.0 }, // let go: the wave rolls to the end and bounces back
      { hold: left, seconds: 1.2 }, // turn and paddle as it comes: it catches the duck
      { seconds: 2.5 }, // hands off, still riding
    ]);
  });

  test("bump the tap on, float down the current, then paddle back up it", async ({ game }) => {
    const left = await game.keysToward(-1, 0), into = await game.keysToward(0.5, -1), upstream = await game.keysToward(-1, 0);
    const b = await game.bounds();
    await game.teleport(b.minX + 3.5, 1.5, 180);
    await game.play([
      { seconds: 0.4 },
      { hold: left, seconds: 1.8 }, // paddle into the red handle: the tap turns on
      { hold: into, seconds: 1.6 }, // out into the stream
      { seconds: 4.0 }, // let go: the current carries the duck down the tub, bubbles drifting alongside
      { hold: upstream, seconds: 3.5 }, // paddle back up against it, slowly
      { seconds: 0.8 },
    ]);
  });

  test("tug the plug chain, get swirled round, then paddle out", async ({ game }) => {
    const right = await game.keysToward(1, 0), left = await game.keysToward(-1, 0), up = await game.keysToward(0, 1);
    const b = await game.bounds();
    await game.teleport(b.maxX - 3.5, -1.5, 0);
    await game.play([
      { seconds: 0.4 },
      { hold: right, seconds: 1.8 }, // paddle into the far end by the chain: the plug comes out
      { hold: up, seconds: 0.7 }, // out into the middle
      { seconds: 1.8 }, // let go: the swirl carries the duck round and in, turning it (any longer and its eye gulps it)
      { hold: left, seconds: 2.5 }, // paddle out of it
      { seconds: 1.5 },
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

test.describe("showcase on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, ripples: true });
  test("drag to paddle, tap to squeak", async ({ game }) => {
    await game.seconds(0.5);
    // Drag left, then curl round to the right, lift, and tap twice
    const path = [[200, 600], [170, 600], [140, 600], [140, 600], [150, 570], [200, 550], [250, 560], [260, 600]];
    await game.finger("pointerdown", 1, 200, 600);
    for (const [x, y] of path) { await game.finger("pointermove", 1, x, y); await game.seconds(0.4); }
    await game.finger("pointerup", 1, 260, 600);
    await game.seconds(1);
    for (let i = 0; i < 2; i++) {
      await game.tapFinger(2, 200, 300);
      await game.seconds(0.6);
    }
    await game.seconds(0.8);
  });
});

test.describe("showcase with the family", () => {
  test.use({ query: "cast&zoom=3" });
  test("they watch the duck and look up when it squeaks", async ({ game }) => {
    await game.play([
      { seconds: 0.8 },
      { hold: ["ArrowLeft"], seconds: 2.5 },
      { tap: "Space", seconds: 2.4 },
      { hold: ["ArrowRight"], seconds: 3.5 },
      { tap: "Space", seconds: 2.6 },
    ]);
  });
});

test.describe("showcase of the walk cycles", () => {
  test.use({ query: "view=walks" });
  test("Biscuit, Pip, Grandma and Dad walking round", async ({ game }) => {
    await game.seconds(8);
  });
});
