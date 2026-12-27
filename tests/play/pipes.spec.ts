/** Level 2 (?level=pipes): ride the pipes from the bath's plughole, down the chute and up the spiral into the kitchen sink. */
import { expect, test, type Game } from "./game";

interface PipesState {
  mode: "fall" | "pipe"; pipe: string; s: number; speed: number; water: number; angle: number; surfing: boolean; waiting: boolean;
  x: number; y: number; z: number; t: number; spinRate: number; rideOver: boolean; found: string[]; goalsDone: string[];
}

const state = (game: Game) => game.page.evaluate(() => (window as any).__game.state()) as Promise<PipesState>;
const place = (game: Game, pipe: string, s: number, angle = 0) =>
  game.page.evaluate(([p, s, a]) => (window as any).__game.pipes.place(p, s, a), [pipe, s, angle] as const) as Promise<PipesState>;
const camera = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.camera()) as Promise<{ kind: string; blend: number }>;
const whiteout = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.whiteout()) as Promise<number>;
/** Hold keys for a while, checking the state every tenth of a second. */
async function hold(game: Game, keys: string[], seconds: number, each?: (s: PipesState) => void) {
  for (const k of keys) await game.page.keyboard.down(k);
  for (let i = 0; i < Math.round(seconds * 10); i++) { await game.step(6, undefined, i % 10 === 9); each?.(await state(game)); }
  for (const k of keys) await game.page.keyboard.up(k);
  return state(game);
}

/** Paddle on until the ride is over and the page has moved on into the kitchen. */
async function rideToKitchen(game: Game, each?: (s: PipesState, light: number) => Promise<void> | void) {
  const kitchen = game.page.waitForURL(/level=kitchen/);
  await game.page.keyboard.down("ArrowUp");
  try {
    for (let i = 0; i < 300; i++) {
      await game.step(6, undefined, game.recording || i % 10 === 9);
      const s = await state(game);
      await each?.(s, await whiteout(game));
      if (s.rideOver) break;
    }
  } catch (e) {
    // (the page leaves for the kitchen part way through a step)
    if (!/context was destroyed|navigation|Target closed/i.test(String(e))) throw e;
  }
  await kitchen;
  await game.page.keyboard.up("ArrowUp");
  await game.page.waitForFunction(() => (window as any).__game);
}

// (no lost buttons to catch on the long pipe: these go straight through it; tests/play/pipesWind.spec.ts covers it)
test.use({ query: "level=pipes&buttons=0" });

test.describe("pipes: the ride", () => {
  test("through the U-bend, down the chute, up the spiral and out into the kitchen sink", async ({ game }) => {
    const seen = new Set<string>(), notes = new Set<string>();
    let waited = false, surfed = false, found: string[] = [], lowest = Infinity, highest = -Infinity;
    await rideToKitchen(game, async (s) => {
      seen.add(s.pipe);
      waited ||= s.waiting;
      surfed ||= s.surfing;
      found = s.found;
      notes.add((await game.page.locator("#todo").textContent()) ?? "");
      if (s.pipe === "spiral") {
        lowest = Math.min(lowest, s.z);
        highest = Math.max(highest, s.z);
      }
    });
    expect(waited, "waited at the U-bend for a glug").toBe(true);
    expect(surfed, "caught a surge").toBe(true);
    expect([...seen]).toEqual(expect.arrayContaining(["bath", "wind1.0", "chute", "spiral"]));
    expect(highest - lowest, "climbed the spiral").toBeGreaterThan(15);
    // The note asked for one thing at a time, ticked what was done, and showed the razor cap picked up in the U-bend
    expect([...notes].slice(0, 1)).toEqual(["Get past the U-bend"]);
    expect([...notes]).toEqual(expect.arrayContaining(["✓Get past the U-bend", "Ride the spiral up to the kitchen", "Find the lost things (1/3)"]));
    expect(found).toContain("razor");
    // The kitchen starts with the pipe bursting the duck up into the sink
    expect((await state(game)).mode).toBe("burst");
  });

  test("bright light fills the screen just before the plughole, and not before", async ({ game }) => {
    await place(game, "spiral", 30);
    await game.step(1);
    expect(await whiteout(game)).toBe(0);
    let most = 0, was = 0, faded = false;
    await rideToKitchen(game, (_, light) => { faded ||= light < was - 0.01; was = light; most = Math.max(most, light); });
    expect(most).toBeGreaterThan(0.6);
    expect(faded, "it only ever brightens").toBe(false);
  });

  test("coming back from the kitchen starts a fresh ride, which gets to the kitchen again", async ({ game }) => {
    // (the kitchen's page answers "no content", so this page stays, as the browser's Back would bring it back)
    let asked = 0;
    await game.page.route(/level=kitchen/, (route) => { asked++; return route.fulfill({ status: 204 }); });
    const finish = async () => {
      await place(game, "spiral", 48);
      await hold(game, ["ArrowUp"], 1.5);
      expect((await state(game)).rideOver).toBe(true);
      expect(await whiteout(game)).toBe(1);
    };
    await finish();
    await expect.poll(() => asked).toBe(1);
    await game.page.evaluate(() => dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await game.step(1);
    expect(await state(game)).toMatchObject({ mode: "fall", rideOver: false });
    expect(await whiteout(game)).toBe(0);
    await finish();
    await expect.poll(() => asked).toBe(2);
  });

  test("the flush: the duck drops spinning down the plughole and the camera follows it into the pipe", async ({ game }) => {
    const start = await state(game);
    expect(start.mode).toBe("fall");
    expect(start.spinRate).toBeGreaterThan(5);
    expect(await camera(game)).toEqual({ kind: "drop", blend: 1 });
    let blended = false;
    for (let i = 0; i < 40; i++) {
      await game.step(3, undefined, false);
      const c = await camera(game);
      if (c.kind === "chase" && c.blend > 0 && c.blend < 1) blended = true;
    }
    const s = await state(game);
    expect(s.mode).toBe("pipe");
    expect(s.pipe).toBe("bath");
    expect(Math.abs(s.x - start.x)).toBeLessThan(3.5); // landed under the plughole, carried a little way since
    expect(blended, "the camera blended from the drop into the chase").toBe(true);
    expect(await camera(game)).toEqual({ kind: "chase", blend: 1 });
  });

  test("carving: the spiral throws the duck up its outside wall, and steering climbs either wall", async ({ game }) => {
    await place(game, "spiral", 6);
    let right = 0, left = 0;
    await hold(game, ["ArrowUp", "ArrowRight"], 1.5, (s) => { right = Math.max(right, s.angle); });
    await hold(game, ["ArrowUp", "ArrowLeft"], 2, (s) => { left = Math.min(left, s.angle); });
    expect(right).toBeGreaterThan(45);
    expect(left).toBeLessThan(-25);
  });
});

test.describe("pipes showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("flushed down the plughole, spinning", async ({ game }) => {
    await game.play([{ seconds: 3.5 }]);
  });

  test("dive down the chute and spiral up into the kitchen sink", async ({ game }) => {
    await place(game, "chute", 1);
    await rideToKitchen(game);
    await game.play([{ seconds: 4 }]);
  });

  test("carve up the spiral's wall for the lost teaspoon, then across it for the hair clip", async ({ game }) => {
    await place(game, "spiral", 6);
    await game.play([{ hold: ["ArrowUp", "ArrowRight"], seconds: 2.6 }, { hold: ["ArrowUp", "ArrowLeft"], seconds: 2.8 }]);
    expect((await state(game)).found).toEqual(expect.arrayContaining(["teaspoon", "clip"]));
  });
});
