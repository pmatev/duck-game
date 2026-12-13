/** Pipes art pass (public/models/pipes.glb from art/scenes/pipes_art.py): the modelled chamber, seen like a doll's house. */
import { expect, test, type Game } from "./game";

const place = (game: Game, pipe: string, s: number, angle = 0) =>
  game.page.evaluate(([p, s, a]) => (window as any).__game.pipes.place(p, s, a), [pipe, s, angle] as const);
const cutWalls = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.cutWalls()) as Promise<string[]>;

test.use({ query: "level=pipes" });

test("pipes art: walls between the camera and the water are cut down, so the duck and the high ledge stay in view", async ({ game }) => {
  // Over the chamber, the fixed camera looks in from the south (and the east, once the duck is over that side):
  // those walls drop to a parapet, and the far ones stay whole
  await place(game, "chamber", 31, 1);
  await game.step(90);
  expect(await cutWalls(game)).toEqual(["S"]);
  await place(game, "chamber", 37, 1);
  await game.step(90);
  expect((await cutWalls(game)).sort()).toEqual(["E", "S"]);
  // Riding the spout in from the west, only the west wall is behind the camera
  await place(game, "spout", 4);
  await game.step(40);
  expect(await cutWalls(game)).toEqual(["W"]);
  // Down the outfall, east of the chamber, the east wall is behind the camera
  await place(game, "outfall", 12);
  await game.step(40);
  expect(await cutWalls(game)).toEqual(["E"]);
});

test.describe("pipes art showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("paddle round the brick chamber and out of the outfall to the garden", async ({ game }) => {
    await place(game, "chamber", 30, -2);
    await game.play([
      { seconds: 0.5 },
      { hold: ["ArrowRight"], seconds: 2.5 },
      { hold: ["ArrowUp", "ArrowRight"], seconds: 2.5 },
      { hold: ["ArrowRight"], seconds: 3 },
      { hold: ["ArrowUp"], seconds: 6 },
      { seconds: 2 },
    ]);
  });
});
