/** The swimming pool, rough version (?level=pool): pull the plugs, feed the plughole and get flung at the bottles. */
import type { PoolState } from "../../src/pool";
import { expect, test, type Game } from "./game";
import { feedKeys, letGoNow, roundUpKeys } from "./poolBot";

const RED = { x: -17, y: 5.5 }, YELLOW = { x: 8, y: 9 }, GREEN = { x: -18, y: -10 }, BLUE = { x: 18, y: -10 };
const state = (game: Game) => game.state() as unknown as Promise<PoolState>;
const place = (game: Game, x: number, y: number, heading = 0) => game.page.evaluate((a) => (window as any).__game.pool.place(...a), [x, y, heading]);

/** Shove toys over to the red plughole with real key presses, until `done`. */
async function feed(game: Game, seconds: number, done: (s: PoolState) => boolean, draw = false) {
  let s = await state(game);
  for (let i = 0; i < seconds * 6 && !done(s); i++) { await game.play([{ hold: feedKeys(s, RED), seconds: 1 / 6 }], { draw }); s = await state(game); }
  return s;
}
/** Wind up on the slingshot and let go when it points at the bottles. */
async function fling(game: Game, draw = false) {
  let s = await state(game);
  for (let i = 0; i < 600 && !letGoNow(s); i++) { await game.step(2, undefined, draw); s = await state(game); }
  expect(s.wind).toBeGreaterThan(0.9);
  await game.page.keyboard.press("Space");
}

/** Round up the ducklings with real key presses, until `done`. */
async function roundUp(game: Game, seconds: number, done: (s: PoolState) => boolean, draw = false) {
  let s = await state(game);
  for (let i = 0; i < seconds * 6 && !done(s); i++) { await game.play([{ hold: roundUpKeys(s, GREEN), seconds: 1 / 6 }], { draw }); s = await state(game); }
  return s;
}
/** Down the blue plughole, and out at a place. */
async function goTo(game: Game, name: string, draw = false) {
  let s = await state(game);
  for (let i = 0; i < 400 && !(s.trip?.phase === "pick" && s.trip.place === name); i++) { await game.step(4, undefined, draw); s = await state(game); }
  expect(s.trip?.place).toBe(name);
  await game.page.keyboard.press("Space");
  for (let i = 0; i < 100 && s.trip?.phase !== "there"; i++) { await game.step(4, undefined, draw); s = await state(game); }
  expect(s.trip).toEqual({ phase: "there", place: name });
}

/** Hop into the nearest rubber ring: up to it, over it and down in the middle. */
async function hopIntoRing(game: Game, draw = false) {
  const look = () => game.page.evaluate(() => {
    const L = (window as any).__game.pool.level;
    const [r] = L.toys.filter((k: any) => k.kind === "ring" && k.state === "afloat").sort((a: any, b: any) => Math.hypot(a.x - L.x, a.y - L.y) - Math.hypot(b.x - L.x, b.y - L.y));
    return { dx: r.x - L.x, dy: r.y - L.y, air: L.air as boolean, worn: !!L.worn };
  });
  const towards = (dx: number, dy: number) => [dx > 0.25 ? "ArrowRight" : dx < -0.25 ? "ArrowLeft" : "", dy > 0.25 ? "ArrowUp" : dy < -0.25 ? "ArrowDown" : ""].filter(Boolean);
  for (let i = 0; i < 150; i++) {
    const { dx, dy, air, worn } = await look();
    if (worn) return;
    if (!air && Math.hypot(dx, dy) < 2.6) await game.page.keyboard.press("Space");
    await game.play([{ hold: towards(dx, dy), seconds: 1 / 15 }], { draw });
  }
  throw new Error("never got into the ring");
}
/** Paddle the lilo at the bottles, until `down` of them are over or the time is up. */
async function bowl(game: Game, seconds: number, draw = false) {
  for (let i = 0; i < seconds * 6 && (await state(game)).down < 4; i++) {
    const s = await state(game), [head] = await game.page.evaluate(() => (window as any).__game.pool.level.bottles.map((k: any) => ({ x: k.x, y: k.y })));
    const dx = head.x - s.x, dy = head.y - s.y;
    await game.play([{ hold: [dx > 0.4 ? "ArrowRight" : dx < -0.4 ? "ArrowLeft" : "", dy > 0.4 ? "ArrowUp" : dy < -0.4 ? "ArrowDown" : ""].filter(Boolean), seconds: 1 / 6 }], { draw });
  }
}

test.use({ query: "level=pool" });

test("pool: out of the slide with a splash, then paddle to the red plug and feed it", async ({ game }) => {
  await game.seconds(2);
  expect((await state(game)).air).toBe(false);
  await expect(game.page.locator("#score"), "nothing to say until a plug is out").toBeHidden();
  const s = await feed(game, 45, (s) => s.fed > 0);
  expect(s.fed).toBeGreaterThan(0);
  await game.step(1);
  await expect(game.page.locator("#score")).toContainText(`Fed ${s.fed}`);
});

test("pool: the burp throws the toys and the duck up, and a chain comes off", async ({ game }) => {
  await place(game, RED.x + 2, RED.y - 1);
  await game.page.evaluate(() => (window as any).__game.pool.feed(8));
  await game.seconds(2.2);
  expect((await state(game)).h).toBeGreaterThan(2);
  await game.seconds(4);
  const s = await state(game);
  expect(s.toys.every((k) => k.state === "afloat")).toBe(true);
  expect(s.loose).toEqual(["red"]);
  await expect(game.page.locator("#score")).toBeHidden();
});

test("pool: wind up, let go and knock the bottles down", async ({ game }) => {
  await place(game, YELLOW.x, YELLOW.y - 1);
  await game.seconds(2);
  await expect(game.page.locator("#let-go")).toBeVisible();
  await fling(game);
  await game.seconds(2);
  const { down } = await state(game);
  expect(down).toBeGreaterThan(5);
  await expect(game.page.locator("#let-go")).toBeHidden();
  await expect(game.page.locator("#score")).toContainText(`${down} of 10 down`);
  await game.seconds(5);
  expect((await state(game)).goes.down).toBe(1);
});

test("pool: round up all ten ducklings from the green whirlpool", async ({ game }) => {
  await game.page.evaluate(() => (window as any).__game.pool.settle());
  await place(game, GREEN.x + 6, GREEN.y + 6, 200);
  const s = await roundUp(game, 80, (s) => s.goes.time > 0);
  expect(s.line).toBe(10);
  expect(s.loose).toEqual(["green"]);
  await game.step(1);
  await expect(game.page.locator("#score"), "the game's over").toBeHidden();
  await expect(game.page.locator("#todo")).toContainText("✓Get");
});

test("pool: down the blue plughole, out over the diving board, and dive", async ({ game }) => {
  await place(game, BLUE.x, BLUE.y);
  await goTo(game, "board");
  await game.step(1);
  await expect(game.page.locator("#score")).toHaveText("Places found: 1 of 3");
  await expect(game.page.locator("#let-go")).toHaveText("Space to bounce!");
  for (const seconds of [1.2, 1.4, 2.2]) { await game.page.keyboard.press("Space"); await game.seconds(seconds); }
  const s = await state(game);
  expect(s.trip).toBe(null);
  expect(s.x).toBeLessThan(20);
  await expect(game.page.locator("#let-go")).toBeHidden();
});

test("pool: the light on the water never floods the whole pool", async ({ game }) => {
  await place(game, 0, 5);
  /** How bright a patch of open water is on average (0..255). */
  const bright = async () => {
    const png = (await game.page.screenshot({ clip: { x: 500, y: 60, width: 250, height: 100 } })).toString("base64");
    return game.page.evaluate(async (png) => {
      const img = new Image(), c = document.createElement("canvas"), g = c.getContext("2d")!;
      img.src = `data:image/png;base64,${png}`;
      await img.decode();
      c.width = img.width; c.height = img.height;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      return d.reduce((sum, v, i) => sum + (i % 4 === 3 ? 0 : v), 0) / (d.length * 0.75);
    }, png);
  };
  await game.seconds(12, undefined);
  const usual = await bright();
  // (the two layers of light used to line up at 13.85 s)
  await game.step(111);
  expect(Math.abs((await bright()) - usual)).toBeLessThan(12);
});

test("pool: the giant plug spins everything down, and the duck and ducklings pop up in the bath", async ({ game }) => {
  await game.page.evaluate(() => (window as any).__game.pool.unchain());
  await place(game, 1.5, -5.5);
  await game.step(2);
  await expect(game.page.locator("#score")).toHaveText("37 still swirling");
  await expect(game.page.locator("#todo")).toHaveText("✓Pull the giant plug");
  let s = await state(game);
  // (nothing here looks at the picture, and drawing the whole pool 50 times took a minute on GitHub)
  for (let i = 0; i < 60 && !(s.gulped > 1); i++) { await game.step(20, undefined, false); s = await state(game); }
  expect(s.finale?.left).toBe(0);
  const home = game.page.waitForURL(/level=bath.*from=pool/);
  await game.step(40, undefined, false).catch(() => {}); // (the page may leave before it answers)
  await home;
  await game.page.waitForFunction(() => (window as any).__ready && (window as any).__game.view === "bath");
  expect(await game.page.evaluate(() => localStorage.getItem("duck-pool-chains"))).toBe("[]"); // (the next visit is a new game)
  await game.seconds(8, false);
  const bath = (await game.state()) as unknown as { arriving: boolean; x: number; ducklings: { state: string }[] };
  expect(bath.arriving).toBe(false);
  expect(bath.ducklings.map((k) => k.state)).toEqual(Array(10).fill("afloat"));
  await expect(game.page.locator("#cheer")).toHaveText("Home again!");
  // And it's the player's duck again
  await game.play([{ hold: ["ArrowLeft"], seconds: 1.5 }]);
  expect(Math.abs((await game.state()).x - bath.x)).toBeGreaterThan(0.4);
});

test("pool: a chain that came off is still off on the next visit, until R", async ({ game }) => {
  const again = async () => { await game.page.reload(); await game.page.waitForFunction(() => (window as any).__ready); await game.step(1); };
  await place(game, RED.x + 5, RED.y);
  await game.page.evaluate(() => (window as any).__game.pool.feed(8));
  await game.seconds(3);
  expect((await state(game)).loose).toEqual(["red"]);
  await again();
  expect((await state(game)).loose).toEqual(["red"]);
  await game.page.keyboard.press("r");
  await game.step(1);
  await again();
  expect((await state(game)).loose).toEqual([]);
});

test("pool: R starts it again", async ({ game }) => {
  await place(game, YELLOW.x, YELLOW.y);
  await game.seconds(3);
  await game.page.keyboard.press("r");
  await game.step(1);
  const s = await state(game);
  expect(s.yellow).toBe(0);
  expect(s.h).toBeGreaterThan(3);
});

test.describe("pool on a phone", () => {
  test.use({ viewport: { width: 390, height: 780 } });
  test("the notes don't sit on top of each other", async ({ game }) => {
    await place(game, RED.x + 1, RED.y);
    await game.seconds(1.5);
    await expect(game.page.locator("#score")).toContainText("Fed 0");
    const note = (await game.page.locator("#todo").boundingBox())!, pill = (await game.page.locator("#score").boundingBox())!;
    expect(pill.y).toBeGreaterThanOrEqual(note.y + note.height);
    expect(pill.x + pill.width).toBeLessThanOrEqual(390);
  });
  test("a long cheer fits across the screen, under the other notes", async ({ game }) => {
    const cheer = game.page.locator("#cheer");
    await place(game, RED.x + 1, RED.y);
    for (let i = 0; i < 40 && await cheer.textContent() !== "Feed the plughole!"; i++) await game.step(3);
    await expect(cheer).toHaveText("Feed the plughole!");
    await expect(cheer).toHaveCSS("opacity", "1");
    const box = (await cheer.boundingBox())!, pill = (await game.page.locator("#score").boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y).toBeGreaterThanOrEqual(pill.y + pill.height);
  });
});

test.describe("pool showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("goals: hop into a ring, ride in it, and hop out", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await game.page.evaluate(() => {
      const L = (window as any).__game.pool.level, r = L.toys.find((k: { kind: string }) => k.kind === "ring");
      L.place(r.x - 4, r.y - 1, 15);
    });
    await game.seconds(1.6);
    await hopIntoRing(game, true);
    await game.seconds(1.5);
    await game.play([{ hold: ["ArrowRight"], seconds: 2.5 }, { hold: ["ArrowDown"], seconds: 1.5 }]);
    await game.page.keyboard.press("Space");
    await game.play([{ hold: ["ArrowDown", "ArrowLeft"], seconds: 2.5 }]);
  });

  test("goals: bowling with the lilo", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await place(game, BLUE.x - 3, BLUE.y + 1);
    await game.play([{ hold: ["ArrowRight"], seconds: 0.6 }]);
    await goTo(game, "lilo", true);
    await game.seconds(0.6);
    await bowl(game, 9, true);
    await game.seconds(2.5);
  });

  test("splash in and feed the plughole", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await game.seconds(1.4);
    await place(game, RED.x + 3, RED.y - 1, 160);
    await feed(game, 18.6, () => false, true);
  });

  test("hiccups and the big burp", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await place(game, RED.x + 2.5, RED.y - 1.5, 120);
    await game.page.evaluate(() => (window as any).__game.pool.feed(9));
    await game.seconds(7);
  });

  test("slingshot skittles", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await place(game, YELLOW.x - 7, YELLOW.y - 4, 30);
    await game.play([{ hold: ["ArrowRight", "ArrowUp"], seconds: 1 }, { hold: ["ArrowRight"], seconds: 0.6 }]);
    await fling(game, true);
    await game.seconds(8);
  });

  test("round up the ducklings", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await game.seconds(5); // (they come out of the slide behind the duck)
    await place(game, GREEN.x + 7, GREEN.y + 6, 200);
    await roundUp(game, 45, (s) => s.goes.time > 0, true);
    await game.play([{ hold: ["ArrowUp", "ArrowRight"], seconds: 3.5 }]);
  });

  test("down the blue plughole and off the diving board", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await place(game, BLUE.x - 5, BLUE.y + 3, -30);
    await game.play([{ hold: ["ArrowRight", "ArrowDown"], seconds: 1.2 }]);
    await goTo(game, "board", true);
    await game.seconds(0.8);
    for (const seconds of [1.1, 1.3, 2.6]) { await game.page.keyboard.press("Space"); await game.seconds(seconds); }
  });

  test("the baby pool and the sleepy lilo", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await place(game, BLUE.x - 3, BLUE.y + 1);
    await game.play([{ hold: ["ArrowRight"], seconds: 0.6 }]);
    await goTo(game, "baby", true);
    await game.play([{ hold: ["ArrowRight"], seconds: 1 }, { hold: ["ArrowLeft", "ArrowUp"], seconds: 1 }]);
    await game.page.keyboard.press("Space");
    await game.seconds(1.8);
    await place(game, BLUE.x - 3, BLUE.y + 1);
    await game.play([{ hold: ["ArrowRight"], seconds: 0.6 }]);
    await goTo(game, "lilo", true);
    await game.seconds(0.8);
    await game.play([{ hold: ["ArrowLeft"], seconds: 2 }, { hold: ["ArrowLeft", "ArrowUp"], seconds: 1.4 }]);
    await game.page.keyboard.press("Space");
    await game.seconds(1.8);
  });

  test("the giant plug spins everything down", async ({ game }) => {
    test.skip(!game.recording, "only for the clips");
    await game.page.evaluate(() => (window as any).__game.pool.unchain());
    await place(game, 0, 0.5, -90);
    await game.play([{ hold: ["ArrowDown"], seconds: 1.4 }]);
    await game.seconds(6);
    await game.play([{ hold: ["ArrowLeft"], seconds: 1 }]);
    await game.seconds(8.6);
  });

  test.describe("home", () => {
    test.use({ query: "level=bath&from=pool" });
    test("home again in the bath", async ({ game }) => {
      test.skip(!game.recording, "only for the clips");
      await game.seconds(6);
      await game.play([{ hold: ["ArrowLeft"], seconds: 2 }, { hold: ["ArrowUp"], seconds: 2 }]);
    });
  });
});
