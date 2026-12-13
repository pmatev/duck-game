/** The plug: bump the far end by its chain to pull it; the water swirls round the plug hole, carries the duck round and can fling it out. */
import { expect, test } from "./game";

type Whirl = { plugOut: boolean; out: number; level: number; x: number; y: number; motes: number; eyeFor: number; gulped: number };
const whirl = (game: import("./game").Game, tug = false, full = false) =>
  game.page.evaluate(([t, f]) => (window as any).__game.whirl(t, f), [tug, full] as const) as Promise<Whirl>;

test.describe("the plug whirlpool", () => {
  test("paddling into the far end by the chain pulls the plug", async ({ game }) => {
    const b = await game.bounds();
    await game.teleport(b.maxX - 3, -1.5, 0);
    await game.play([{ hold: await game.keysToward(1, 0), seconds: 2 }], { draw: false });
    const w = await whirl(game);
    expect(w.plugOut).toBe(true);
  });

  test("bumping the far end away from the chain doesn't", async ({ game }) => {
    const b = await game.bounds();
    await game.teleport(b.maxX - 3, 1.5, 0);
    await game.play([{ hold: await game.keysToward(1, 0), seconds: 2 }], { draw: false });
    expect((await whirl(game)).plugOut).toBe(false);
  });

  test("the swirl carries a frozen duck round the plug and draws it in", async ({ game }) => {
    const w0 = await whirl(game);
    await game.teleport(w0.x - 2, 0, 90);
    await whirl(game, true);
    let s = await game.state(), turned = 0, last = Math.atan2(s.y - w0.y, s.x - w0.x), alwaysStill = true;
    for (let i = 0; i < 40; i++) {
      s = await game.step(6, undefined, i % 10 === 9);
      const a = Math.atan2(s.y - w0.y, s.x - w0.x);
      turned += Math.atan2(Math.sin(a - last), Math.cos(a - last));
      last = a;
      if (i > 15) alwaysStill &&= s.still;
    }
    expect(turned).toBeGreaterThan(Math.PI); // half way round or more, anticlockwise
    expect(Math.hypot(s.x - w0.x, s.y - w0.y)).toBeLessThan(1.5);
    expect(alwaysStill).toBe(true);
    expect((await whirl(game)).motes).toBeGreaterThan(10);
    // (the plug popping back in after a while is covered by the unit tests: here the duck would be gulped first)
  });

  test("sitting in the swirl's eye gets the duck gulped down the plughole, into the pipes", async ({ game }) => {
    const w0 = await whirl(game);
    await game.teleport(w0.x, w0.y, 90);
    await whirl(game, true, true);
    await game.seconds(1.5, false);
    expect((await whirl(game)).gulped).toBe(-1); // not yet
    const nav = game.page.waitForURL(/level=pipes/);
    await game.seconds(1.6, false).catch(() => undefined); // the page leaves for the pipes part way through
    await nav;
    expect(new URL(game.page.url()).searchParams.get("level")).toBe("pipes");
  });

  test("paddle with the swirl and out along it: the duck shoots out faster than it can paddle", async ({ game }) => {
    const w0 = await whirl(game);
    await game.teleport(w0.x, 1.0, 180); // north of the plug, where the swirl runs the way the duck faces
    await whirl(game, true, true);
    const left = await game.keysToward(-1, 0);
    for (const k of left) await game.page.keyboard.down(k);
    let fastest = 0;
    for (let i = 0; i < 25; i++) {
      const s = await game.step(6, undefined, false);
      if (Math.hypot(s.x - w0.x, s.y - w0.y) > 3) fastest = Math.max(fastest, s.speed);
    }
    for (const k of left) await game.page.keyboard.up(k);
    expect(fastest).toBeGreaterThan(2.4); // the duck paddles at 2 at most
  });
});

test.describe("whirlpool showcase", () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test("gulped down the plughole", async ({ game }) => {
    const w0 = await whirl(game);
    await game.teleport(w0.x - 1.2, 0, 90);
    await whirl(game, true, true);
    // Stops just before the page leaves for the pipes
    await game.play([{ seconds: 1 + 2 + 0.85 }]);
  });
});
