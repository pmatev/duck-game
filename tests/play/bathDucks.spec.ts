/** The rubber ducks in the bath, one for each goal won in the swimming pool. */
import { POOL_GOALS } from "../../src/poolGoals";
import { expect, test, type Game } from "./game";

const ALL = POOL_GOALS.map((g) => g.id);
const won = async (game: Game) => ((await game.state()) as unknown as { won?: { id: string; x: number; y: number; state: string }[] }).won ?? [];
/** Come to the bath with these goals done, `seen` of them on an earlier visit. */
async function visit(game: Game, ids: string[], seen: string[]) {
  await game.page.evaluate(([ids, seen]) => localStorage.setItem("duck-save", JSON.stringify({ goals: { pool: Object.fromEntries(ids.map((id) => [id, 1])) }, bath: seen })), [ids, seen]);
  await game.page.reload();
  await game.page.waitForFunction(() => (window as any).__ready);
}

test("bath ducks: none until a goal is won, and a new one drops in only once", async ({ game }) => {
  expect(await won(game)).toEqual([]);
  await visit(game, ["feed", "ring"], ["feed"]);
  expect((await won(game)).map((k) => [k.id, k.state])).toEqual([["feed", "afloat"], ["ring", "waiting"]]);
  await game.page.reload(); // (left before it dropped in: it still will)
  await game.page.waitForFunction(() => (window as any).__ready);
  expect((await won(game)).map((k) => k.state)).toEqual(["afloat", "waiting"]);
  await game.seconds(3);
  expect((await won(game)).map((k) => k.state)).toEqual(["afloat", "afloat"]);
  await game.page.reload();
  await game.page.waitForFunction(() => (window as any).__ready);
  expect((await won(game)).map((k) => k.state)).toEqual(["afloat", "afloat"]);
});

test("bath ducks: the duck can paddle through the row", async ({ game }) => {
  await visit(game, ALL, ALL);
  const before = await won(game);
  await game.play([{ hold: ["ArrowUp"], seconds: 1.5 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 2.5 }]);
  const after = await won(game);
  expect(Math.max(...after.map((k, i) => Math.hypot(k.x - before[i].x, k.y - before[i].y)))).toBeGreaterThan(0.3);
});

test.describe("bath ducks, all of them", () => {
  test.use({ query: "ducks=all" });
  test("bath ducks: ?ducks=all shows every one, and wins nothing", async ({ game }) => {
    await game.seconds(12);
    expect((await won(game)).map((k) => k.state)).toEqual(ALL.map(() => "afloat"));
    expect(await game.page.evaluate(() => JSON.parse(localStorage.getItem("duck-save") ?? "{}").bath ?? [])).toEqual([]);
  });
});

test.describe("bath ducks showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });
  test("new ducks drop in, and make way for the duck", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await visit(game, ALL, ALL.slice(0, 14));
    await game.seconds(5);
    await game.play([{ hold: ["ArrowUp"], seconds: 1.6 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 2.4 }, { hold: ["ArrowRight", "ArrowDown"], seconds: 1.6 }]);
    await game.seconds(4);
  });
});
