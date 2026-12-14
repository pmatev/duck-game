/** Level 2 grey-box (?level=pipes): ride the pipes from the plughole into the chamber. */
import { expect, test, type Game } from "./game";

interface PipesState {
  mode: "fall" | "pipe" | "air" | "chamber" | "ledge" | "daylight"; pipe: string; s: number; speed: number; water: number; angle: number;
  surfing: boolean; waiting: boolean; level: number; x: number; y: number; z: number; chamberPeak: number;
  dams: { name: string; popped: boolean }[]; landings: number; exits: number; t: number; spinRate: number; fallHeight: number;
  flood: number; sock: { x: number; y: number; plugged: boolean }; washerReached: boolean; facing: number;
  setCatches: number; setLive: boolean; setSurfed: boolean;
  kitchenReached: boolean; gutterReached: boolean; afloat: boolean; finished: boolean; lifting: boolean; peeking: boolean; echo: string[]; monsterWave: boolean;
  found: string[]; goalsDone: string[];
}

const state = (game: Game) => game.page.evaluate(() => (window as any).__game.state()) as Promise<PipesState>;
const place = (game: Game, pipe: string, s: number, angle = 0) =>
  game.page.evaluate(([p, s, a]) => (window as any).__game.pipes.place(p, s, a), [pipe, s, angle] as const) as Promise<PipesState>;
const camera = (game: Game) => game.page.evaluate(() => (window as any).__game.pipes.camera()) as Promise<{ kind: string; blend: number }>;
/** Hold keys for a while, checking the state every tenth of a second. */
async function hold(game: Game, keys: string[], seconds: number, each?: (s: PipesState) => void) {
  for (const k of keys) await game.page.keyboard.down(k);
  for (let i = 0; i < Math.round(seconds * 10); i++) { await game.step(6, undefined, i % 10 === 9); each?.(await state(game)); }
  for (const k of keys) await game.page.keyboard.up(k);
  return state(game);
}

// The pipes are two levels (Peter's split): ?level=pipes is the ride from the plughole to the spout, ?level=hub the
// chamber. Most of these are the hub's; the ride's are below. (Any pipe can be placed into in either level.)
// (no lost buttons to catch on the long pipe: the ride's tests go straight through it; tests/play/pipesWind.spec.ts covers it)
test.use({ query: "level=hub" });

test.describe("pipes: the ride level", () => {
  test.use({ query: "level=pipes&buttons=0" });

  test("the ride: through the U-bend, down the big drop and out of the spout into the hub level", async ({ game }) => {
    const seen = new Set<string>();
    let waited = false, surfed = false, note = "", found: string[] = [];
    const hub = game.page.waitForURL(/level=hub/);
    await game.page.keyboard.down("ArrowUp");
    try {
      for (let i = 0; i < 250; i++) {
        await game.step(6, undefined, i % 10 === 9);
        const s = await state(game);
        seen.add(s.pipe);
        waited ||= s.waiting;
        surfed ||= s.surfing;
        found = s.found;
        if (s.pipe === "drop" && !note) note = (await game.page.locator("#todo").textContent()) ?? "";
      }
    } catch {
      // (the page leaves for the hub part way through a step)
    }
    await hub;
    await game.page.keyboard.up("ArrowUp");
    expect(waited, "waited at the U-bend for a glug").toBe(true);
    expect(surfed, "caught a surge").toBe(true);
    expect([...seen]).toEqual(expect.arrayContaining(["bath", "wind1.0", "chute", "drop", "spout"]));
    // The ride's to-do note ticks what the ride did (only the ride's goals), and the razor cap in the U-bend was picked up
    expect(note).toContain("☑ Get past the U-bend");
    expect(note).not.toContain("Stack a monster wave");
    expect(found).toContain("razor");
    expect(note).toContain(`Find the lost things (1/2)`);
    // The hub starts with the duck flying in from the spout and splashing down in the chamber
    await game.page.waitForFunction(() => (window as any).__game);
    expect((await state(game)).mode).toBe("air");
    expect(await camera(game)).toEqual({ kind: "fixed", blend: 1 });
    await game.seconds(2);
    expect((await state(game)).mode).toBe("chamber");
    const hubNote = await game.page.locator("#todo").textContent();
    expect(hubNote).toContain("☐ Stack a monster wave");
    expect(hubNote).not.toContain("U-bend");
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
});

test.describe("pipes", () => {
  test("the camera chases in the pipes and blends to the fixed view over the chamber", async ({ game }) => {
    await place(game, "spout", 3);
    expect((await camera(game)).kind).toBe("chase");
    let mid = false;
    for (let i = 0; i < 60; i++) {
      await game.step(4, undefined, false);
      const c = await camera(game);
      if (c.kind === "fixed" && c.blend > 0 && c.blend < 1) mid = true;
    }
    expect(mid, "blended rather than cut").toBe(true);
    expect(await camera(game)).toEqual({ kind: "fixed", blend: 1 });
  });

  test("carving: the big drop throws the duck up its outside wall, and steering climbs either wall", async ({ game }) => {
    await place(game, "drop", 3);
    let right = 0, left = 0;
    await hold(game, ["ArrowUp", "ArrowRight"], 1.5, (s) => { right = Math.max(right, s.angle); });
    await hold(game, ["ArrowUp", "ArrowLeft"], 2, (s) => { left = Math.min(left, s.angle); });
    expect(right).toBeGreaterThan(45);
    expect(left).toBeLessThan(-25);
  });

  test("socks: bump one out and its wave rolls across the chamber", async ({ game }) => {
    await place(game, "chamber", 33, 2);
    // Up + right paddles north on the chamber's water, into the kitchen sock
    const s = await hold(game, ["ArrowUp", "ArrowRight"], 2);
    expect(s.dams.find((d) => d.name === "kitchen")!.popped).toBe(true);
    expect(s.chamberPeak).toBeGreaterThan(0.3);
  });
});

test.describe("pipes: rising water", () => {
  test("push the sock into the outfall, the chamber fills, and the duck floats up into the washing machine pipe", async ({ game }) => {
    // Right paddles north-east, straight through the sock at the outfall's mouth
    await place(game, "chamber", 33.3, -2.75);
    let s = await hold(game, ["ArrowRight"], 4);
    expect(s.sock.plugged, "the sock plugs the outfall").toBe(true);
    s = await hold(game, [], 6);
    expect(s.flood).toBeGreaterThan(2.3);
    expect(s.z).toBeGreaterThan(2.2);
    await place(game, "chamber", 29.5, 3);
    let entered = false;
    s = await hold(game, ["ArrowUp", "ArrowRight"], 1.5, (x) => { entered ||= x.pipe === "washer" && x.mode === "pipe"; });
    expect(entered, "floated into the washing machine pipe").toBe(true);
    expect((await camera(game)).kind).toBe("chase");
    s = await hold(game, ["ArrowUp"], 8);
    expect(s.washerReached).toBe(true);
  });
});

/** Surf the washing machine set: ride the first surge out of its pipe, then wait for each wave in the chamber and paddle south with it. */
async function surfTheSet(game: Game, seconds: number) {
  await game.page.evaluate(() => (window as any).__game.pipes.startSet());
  await game.page.keyboard.down("ArrowUp");
  let held: string[] = ["ArrowUp"];
  const set = async (keys: string[]) => {
    for (const k of held) if (!keys.includes(k)) await game.page.keyboard.up(k);
    for (const k of keys) if (!held.includes(k)) await game.page.keyboard.down(k);
    held = keys;
  };
  let s = await state(game);
  for (let i = 0; i < seconds * 20; i++) {
    await game.step(3);
    s = await state(game);
    if (s.mode !== "chamber") continue;
    const wave = (await game.page.evaluate(() => (window as any).__game.pipes.waveAt())) as { here: number; behind: number };
    if (s.y < -3.5 && !s.surfing) await set(["ArrowUp", "ArrowRight"]); // back north between waves
    else if (s.surfing || wave.behind > 0.15 || wave.here > 0.12) await set(["ArrowDown", "ArrowLeft"]); // south, with the wave
    else await set([]);
  }
  await set([]);
  return s;
}

test.describe("pipes: the washing machine set", () => {
  test("ride the first surge out of the washing machine pipe and catch the next two in the chamber", async ({ game }) => {
    await place(game, "washer", 1);
    const s = await surfTheSet(game, 10);
    expect(s.setCatches).toBeGreaterThanOrEqual(3);
    expect(s.setSurfed).toBe(true);
  });
});

test.describe("pipes: the kitchen pipe", () => {
  test("squeak to find it, knock out its sock, paddle in, and ride an air burp up to the kitchen sink", async ({ game }) => {
    await place(game, "chamber", 33, 2.5);
    await game.page.keyboard.press("Space");
    let s = await hold(game, [], 0.3);
    expect(s.echo).toContain("kitchen");
    await game.page.evaluate(() => (window as any).__game.pipes.popDam("kitchen"));
    await hold(game, [], 0.6);
    let lifted = false, peeked = false;
    s = await hold(game, ["ArrowUp", "ArrowRight"], 2.2);
    expect(s.pipe, JSON.stringify({ mode: s.mode, x: s.x, y: s.y })).toBe("kitchen");
    s = await hold(game, ["ArrowUp"], 6, (x) => { lifted ||= x.lifting; peeked ||= x.peeking; });
    expect(lifted, "bounced up by a burp").toBe(true);
    expect(peeked, "peeked out of the kitchen sink").toBe(true);
    expect(s.kitchenReached).toBe(true);
  });
});

test.describe("pipes: the gutter pipe", () => {
  test("knock out its sock, paddle up to the drain grate, peek out at the rainy garden, and surf a shower back down", async ({ game }) => {
    await place(game, "chamber", 33, -2.5);
    await game.page.evaluate(() => (window as any).__game.pipes.popDam("gutter"));
    await hold(game, [], 0.6);
    let s = await hold(game, ["ArrowDown", "ArrowLeft"], 2.2);
    expect(s.pipe, JSON.stringify({ mode: s.mode, x: s.x, y: s.y })).toBe("gutter");
    let surfedDown = false;
    s = await hold(game, ["ArrowUp"], 9);
    for (let i = 0; i < 40 && !s.peeking; i++) s = await hold(game, ["ArrowUp"], 0.1);
    expect(s.gutterReached, "reached the grate").toBe(true);
    // Out through the grate: the camera goes up with the duck into the garden
    s = await hold(game, [], 1);
    expect(s.peeking).toBe(true);
    expect((await camera(game)).kind).toBe("peek");
    s = await hold(game, [], 6, (x) => { surfedDown ||= x.surfing && x.pipe === "gutter"; });
    expect(surfedDown, "surfed the shower down").toBe(true);
    expect(s.mode).toBe("chamber");
    expect(s.goalsDone).toContain("gutter");
  });
});

test.describe("pipes: the garden stream finale", () => {
  test("ride the outfall out into the garden stream, see the to-do list, and ride again", async ({ game }) => {
    await place(game, "outfall", 8);
    let s = await hold(game, ["ArrowUp"], 8);
    expect(s.mode).toBe("daylight");
    expect((await camera(game)).kind).toBe("garden");
    s = await hold(game, [], 4);
    expect(s.afloat).toBe(true);
    expect(s.finished).toBe(true);
    await expect(game.page.locator("#finale")).toBeVisible();
    await expect(game.page.locator("#finale")).toContainText("☑ Ride out to the garden stream");
    // "Ride again" goes back up to the plughole: the ride level
    const ride = game.page.waitForURL(/level=pipes/);
    await game.page.locator("#ride-again").dispatchEvent("pointerdown");
    await ride;
    await game.page.waitForFunction(() => (window as any).__game);
    s = await state(game);
    expect(s.mode).toBe("fall");
    await expect(game.page.locator("#finale")).toBeHidden();
  });
});

/** Steer by state: every 3 frames, hold whatever keys `decide` picks for the current state. */
async function drive(game: Game, seconds: number, decide: (s: PipesState) => string[]) {
  let held: string[] = [];
  let s = await state(game);
  for (let i = 0; i < seconds * 20; i++) {
    const keys = decide(s);
    for (const k of held) if (!keys.includes(k)) await game.page.keyboard.up(k);
    for (const k of keys) if (!held.includes(k)) await game.page.keyboard.down(k);
    held = keys;
    await game.step(3);
    s = await state(game);
  }
  for (const k of held) await game.page.keyboard.up(k);
  return s;
}

/** Bump out the kitchen sock, surf its wave south into the gutter sock: the stacked burst throws the duck onto the ledge. */
const monsterRun = (game: Game) => {
  let popped = false;
  return drive(game, 6, (s) => {
    popped ||= s.dams.find((d) => d.name === "kitchen")!.popped;
    if (s.mode !== "chamber") return [];
    return popped ? ["ArrowDown", "ArrowLeft"] : ["ArrowUp", "ArrowRight"];
  });
};

test.describe("pipes: the loose sock", () => {
  test("a sock shoved into a corner drifts back out, so it can still be pushed into the outfall", async ({ game }) => {
    await place(game, "chamber", 31, -1);
    // (the chamber's south-west corner, where a sock pushed into it used to stay for good)
    await game.page.evaluate(() => (window as any).__game.pipes.placeSock(27.55, -4.45));
    await game.play([{ seconds: 4 }], { draw: false });
    const s = await state(game);
    expect(s.sock.x - 27).toBeGreaterThan(1.1);
    expect(s.sock.y + 5).toBeGreaterThan(1.1);
  });
});

test.describe("pipes: monster wave", () => {
  test("surf the kitchen's wave into the gutter sock and the stacked burst throws the duck onto the high ledge", async ({ game }) => {
    await place(game, "chamber", 33, 3);
    const s = await monsterRun(game);
    expect(s.monsterWave).toBe(true);
    expect(s.mode).toBe("ledge");
  });
});

test.describe("pipes showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 }, query: "level=pipes&buttons=0" });

  test("flushed down the plughole, spinning", async ({ game }) => {
    await game.play([{ seconds: 3.5 }]);
  });

  test("ride from the plughole down the big drop", async ({ game }) => {
    // (the U-bend, the long pipe's straight run home with no buttons to catch, and the big drop, to just before the spout)
    await game.play([{ hold: ["ArrowUp"], seconds: 17 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 1.5 }]);
  });

  test("carve up the big drop's wall for the lost teaspoon", async ({ game }) => {
    await place(game, "drop", 3);
    await game.play([{ hold: ["ArrowUp", "ArrowRight"], seconds: 5 }, { hold: ["ArrowUp"], seconds: 1.5 }]);
    expect((await state(game)).found).toContain("teaspoon");
  });

  test("carving the walls of the big drop", async ({ game }) => {
    await place(game, "drop", 2);
    await game.play([
      { hold: ["ArrowUp"], seconds: 1.5 },
      { hold: ["ArrowUp", "ArrowRight"], seconds: 2 },
      { hold: ["ArrowUp", "ArrowLeft"], seconds: 2.5 },
      { hold: ["ArrowUp"], seconds: 2.5 },
    ]);
  });
});

test.describe("pipes showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("push the sock into the outfall and the chamber fills", async ({ game }) => {
    await place(game, "chamber", 33.3, -2.75);
    await game.play([{ seconds: 0.5 }, { hold: ["ArrowRight"], seconds: 4 }, { seconds: 5.5 }]);
  });

  test("a sock stuck in the corner drifts back out and gets pushed into the outfall", async ({ game }) => {
    await place(game, "chamber", 31.5, -1.5);
    await game.page.evaluate(() => (window as any).__game.pipes.placeSock(38.45, -4.45));
    // (wait while it drifts out, then paddle south, east round behind it, and shove it north into the mouth)
    await game.play([{ seconds: 3.5 }, { hold: ["ArrowDown", "ArrowLeft"], seconds: 1.6 }, { hold: ["ArrowRight", "ArrowDown"], seconds: 3.2 },
      { hold: ["ArrowUp", "ArrowRight"], seconds: 5 }, { seconds: 3 }]);
  });

  test("float up into the washing machine pipe and ride back down", async ({ game }) => {
    // Plugged: the duck rides the rising water up the north wall to the pipe's mouth, then paddles in
    await place(game, "chamber", 29.5, 2.5);
    await game.page.evaluate(() => (window as any).__game.pipes.plugOutfall());
    await game.play([{ seconds: 5.6 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 1.2 }, { hold: ["ArrowUp"], seconds: 7.5 }, { seconds: 4 }]);
  });

  test("surf the washing machine set", async ({ game }) => {
    await place(game, "washer", 1);
    await surfTheSet(game, 10);
  });

  test("echo squeak, then ride an air burp up to the kitchen sink", async ({ game }) => {
    await place(game, "chamber", 33, 2.5);
    await game.play([{ seconds: 0.5 }, { tap: "Space", seconds: 2 }]);
    await game.page.evaluate(() => (window as any).__game.pipes.popDam("kitchen"));
    await game.play([{ seconds: 0.8 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 2.2 }, { hold: ["ArrowUp"], seconds: 6 }, { seconds: 3 }]);
  });

  test("peek out of the gutter's drain grate into the rainy garden, then surf the shower down", async ({ game }) => {
    await place(game, "chamber", 33, -2.5);
    await game.play([{ seconds: 0.5 }, { tap: "Space", seconds: 1.5 }]);
    await game.page.evaluate(() => (window as any).__game.pipes.popDam("gutter"));
    await game.play([{ seconds: 0.8 }, { hold: ["ArrowDown", "ArrowLeft"], seconds: 2.2 }, { hold: ["ArrowUp"], seconds: 11.5 }, { seconds: 7 }]);
  });

  test("ride out of the outfall into the sunny garden stream: the finale", async ({ game }) => {
    await place(game, "outfall", 6);
    await game.play([{ hold: ["ArrowUp"], seconds: 7 }, { seconds: 3 }, { hold: ["ArrowRight"], seconds: 2 }, { seconds: 5 }]);
  });

  test("stack a monster wave and land on the high ledge", async ({ game }) => {
    await place(game, "chamber", 33, 3);
    await monsterRun(game);
    await game.play([{ seconds: 1 }, { hold: ["ArrowUp"], seconds: 1.5 }, { seconds: 1 }]);
  });

  test("the hub level starts: flying in from the spout and splashing down in the chamber", async ({ game }) => {
    await game.play([{ seconds: 3 }, { hold: ["ArrowUp"], seconds: 2 }]);
  });

  test("bump out a sock and surf its wave across the chamber", async ({ game }) => {
    await place(game, "chamber", 33, 3);
    await game.play([
      { seconds: 0.5 },
      { hold: ["ArrowUp", "ArrowRight"], seconds: 1.4 },
      { hold: ["ArrowDown", "ArrowLeft"], seconds: 3.2 },
      { seconds: 1 },
      { hold: ["ArrowUp", "ArrowRight"], seconds: 3 },
      { seconds: 2 },
    ]);
  });
});
