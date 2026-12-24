/** Level 2's long pipe (?level=pipes): it winds on, made up as the duck rides, until five lost buttons are caught. */
import { expect, test, type Game } from "./game";

interface PipesState { mode: string; pipe: string; s: number; angle: number; buttons: number; buttonsNeeded: number; homeward: boolean; goalsDone: string[]; rideOver: boolean }
interface Wind { drawn: string[]; buttons: { pipe: string; s: number; angle: number; taken: boolean; shown: boolean }[] }

const state = (game: Game) => game.page.evaluate(() => (window as any).__game.state()) as Promise<PipesState>;
const wind = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.wind()) as Promise<Wind>;
const place = (game: Game, pipe: string, s: number, angle = 0) =>
  game.page.evaluate(([p, s, a]) => (window as any).__game.pipes.place(p, s, a), [pipe, s, angle] as const);

/**
 * A player who holds paddle and steers up the wall for the next button ahead in the pipe, `seconds` long
 * or until it shoots out of the spout (the end of the ride level) (deciding every `every` frames, even so filming keeps every frame it should; drawing now and then unless filming). `each` sees every state.
 */
async function chaseButtons(game: Game, seconds: number, each?: (s: PipesState, w: Wind) => void, every = 4) {
  await game.page.keyboard.down("ArrowUp");
  let held: string | null = null;
  let s = await state(game);
  try {
    for (let i = 0; i < (seconds * 60) / every && !s.rideOver; i++) {
      const w = await wind(game);
      each?.(s, w);
      const next = w.buttons.find((b) => !b.taken && b.pipe === s.pipe && b.s > s.s - 0.3 && b.s - s.s < 8);
      const want = s.mode === "pipe" && next ? next.angle : 0;
      const key = want > s.angle + 4 ? "ArrowRight" : want < s.angle - 4 ? "ArrowLeft" : null;
      if (key !== held) {
        if (held) await game.page.keyboard.up(held);
        if (key) await game.page.keyboard.down(key);
        held = key;
      }
      await game.step(every, undefined, game.recording || i % 10 === 9);
      s = await state(game);
    }
  } catch (e) {
    // (out of the spout the page leaves for the hub level, part way through a step)
    if (!/context was destroyed|navigation|Target closed/i.test(String(e))) throw e;
  }
  if (held) await game.page.keyboard.up(held);
  await game.page.keyboard.up("ArrowUp");
  return s;
}

test.use({ query: "level=pipes" });

test.describe("pipes: the long pipe", () => {
  test("it winds on until five buttons are caught, then turns for home down the chute into the big drop", async ({ game }) => {
    await place(game, "wind", 1);
    const pieces = new Set<string>(), counts: string[] = [];
    let mostDrawn = 0, homeAt = -1;
    const hub = game.page.waitForURL(/level=hub/, { timeout: 120_000 });
    const counter = game.page.locator("#buttons");
    await expect(counter).toHaveText("Buttons 0 / 5");
    let i = 0;
    const s = await chaseButtons(game, 110, (s, w) => {
      if (s.pipe.startsWith("wind")) pieces.add(s.pipe);
      mostDrawn = Math.max(mostDrawn, w.drawn.length);
      if (homeAt < 0 && s.homeward) homeAt = i;
      if (s.pipe === "drop") pieces.add("drop");
      i++;
      if (counts.at(-1) !== String(s.buttons)) counts.push(String(s.buttons));
    }, 6);
    expect(counts.slice(0, 6)).toEqual(["0", "1", "2", "3", "4", "5"]); // one at a time, never skipped
    expect(pieces.size, "rode through many pieces of pipe").toBeGreaterThan(6);
    expect(mostDrawn, "only the pieces near the duck are drawn").toBeLessThanOrEqual(4);
    expect(homeAt).toBeGreaterThan(0);
    expect(s.goalsDone).toContain("buttons");
    expect(pieces.has("drop"), "went home down the big drop").toBe(true);
    await hub; // and out of the spout into the hub level
  });

  test("the counter ticks up as a button is caught, and buttons show ahead in the pipe", async ({ game }) => {
    await place(game, "wind", 1);
    let w = await wind(game);
    for (let k = 1; !w.buttons.length; k++) { await place(game, `wind1.${k}`, 1); w = await wind(game); }
    const btn = w.buttons[0];
    expect(btn).toBeTruthy();
    await place(game, btn.pipe, Math.max(0.5, btn.s - 4), btn.angle);
    await game.step(1);
    expect((await wind(game)).buttons[0].shown).toBe(true);
    for (let i = 0; i < 20; i++) {
      await place(game, btn.pipe, btn.s - 0.3 + i * 0.05, btn.angle);
      if ((await state(game)).buttons > 0) break;
    }
    expect((await state(game)).buttons).toBe(1);
    await expect(game.page.locator("#buttons")).toHaveText("Buttons 1 / 5");
    expect((await wind(game)).buttons[0].shown).toBe(false);
  });

  test("with ?buttons=0 the long pipe heads straight home", async ({ game }) => {
    await game.page.goto("/?test&level=pipes&water=flat&buttons=0");
    await game.page.waitForFunction(() => (window as any).__game);
    const w = await wind(game);
    expect(w.buttons).toEqual([]);
    const pieces = await game.page.evaluate(() => (window as any).__game.pipes.wind().drawn);
    expect(pieces.length).toBeLessThanOrEqual(2);
  });
});

test.describe("pipes showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("the long pipe winds on: steer up the walls for lost buttons", async ({ game }) => {
    await place(game, "wind", 1);
    await chaseButtons(game, 20);
  });

  test("steering across the pipe for a button up the other wall catches it, only paddling misses it", async ({ game }) => {
    // (the second button on a ride is always one to steer for)
    const btn = (await wind(game)).buttons[1] ?? await (async () => {
      for (let k = 1; ; k++) { await place(game, `wind1.${k}`, 1); const b = (await wind(game)).buttons[1]; if (b) return b; }
    })();
    const ride = async (steer: boolean) => {
      await place(game, btn.pipe, Math.max(0.5, btn.s - 9));
      const before = (await state(game)).buttons, key = btn.angle > 0 ? "ArrowRight" : "ArrowLeft";
      await game.page.keyboard.down("ArrowUp");
      let s = await state(game);
      while (s.s < btn.s + 1.5 && s.pipe === btn.pipe) {
        if (steer && s.s > btn.s - 5 && s.buttons === before) await game.page.keyboard.down(key);
        if (s.buttons > before) await game.page.keyboard.up(key);
        await game.step(4);
        s = await state(game);
      }
      await game.page.keyboard.up(key);
      await game.page.keyboard.up("ArrowUp");
      return s.buttons - before;
    };
    expect(await ride(false), "only paddling").toBe(0);
    expect(await ride(true), "steering").toBe(1);
  });

  test("brushing a button with the duck's side catches it", async ({ game }) => {
    // (on through the pipe until a button shows ahead)
    let btn: Wind["buttons"][number] | undefined;
    for (let k = 0; !btn; k++) { await place(game, `wind1.${k}`, 1); btn = (await wind(game)).buttons.find((b) => b.shown && b.s > 7); }
    // A player who steers short of it: 40 degrees nearer the bottom, so only the duck's side touches it
    const aim = btn.angle - Math.sign(btn.angle) * 40;
    await place(game, btn.pipe, btn.s - 7, aim);
    let s = await state(game), held: string | null = null, apart = 0;
    for (let i = 0; i < 120 && !s.buttons && s.pipe === btn.pipe; i++) {
      const key = aim > s.angle + 2 ? "ArrowRight" : aim < s.angle - 2 ? "ArrowLeft" : null;
      if (key !== held) {
        if (held) await game.page.keyboard.up(held);
        if (key) await game.page.keyboard.down(key);
        held = key;
      }
      await game.step(4);
      s = await state(game);
      apart = Math.abs(s.angle - btn.angle);
    }
    if (held) await game.page.keyboard.up(held);
    expect(s.buttons).toBe(1);
    expect(apart, "well off to its side").toBeGreaterThan(25);
    await game.step(60);
  });

  test("the last button: the pipe turns for home and rushes down the chute into the big drop", async ({ game }) => {
    // (further along than the clip above, so it shows a different stretch)
    for (const k of [1, 2, 3]) await place(game, `wind1.${k}`, 1);
    await game.page.evaluate(() => (window as any).__game.pipes.caught(4));
    await chaseButtons(game, 45); // (until it shoots out of the spout, the end of the level)
  });
});
