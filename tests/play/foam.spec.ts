/** Soap foam: it gets shoved softly out of the duck's way, and every look draws. Clips of each look for comparing. */
import { test, expect, type Game } from "./game";

interface FoamInfo { count: number; area: number; clumps: number; duckGap: number; inside: boolean; popped: number; bubbly: number; puffs: { x: number; y: number; r: number; bubbly: boolean }[] }
const foam = (game: Game): Promise<FoamInfo> => game.page.evaluate(() => (window as any).__game.foam());

/** Share of the picture that is foam-white (nothing else in the bathroom is that white). */
const whiteShare = (game: Game) => game.page.evaluate(() => {
  (window as any).__game.step(1);
  const src = document.querySelector("canvas")!;
  const c = document.createElement("canvas");
  c.width = 320; c.height = Math.round(320 * src.height / src.width);
  const g = c.getContext("2d")!;
  g.drawImage(src, 0, 0, c.width, c.height); // same task as the render, so the picture is still there
  const px = g.getImageData(0, 0, c.width, c.height).data;
  let white = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 245 && px[i + 1] > 245 && px[i + 2] > 245) white++;
  return white / (px.length / 4);
});

/** Put the duck a few lengths from the biggest clump (or of bubbles), so that pressing right paddles straight into it. */
async function lineUpOnClump(game: Game, bubbles = false) {
  const f = await foam(game);
  if (bubbles) f.puffs = f.puffs.filter((p) => p.bubbly);
  const fwd = (await game.forward())!;
  const right = { x: fwd.y, y: -fwd.x };
  // The clump: the puff with the most foam around it
  const score = (p: { x: number; y: number }) => f.puffs.filter((q) => Math.hypot(q.x - p.x, q.y - p.y) < 1).length;
  const c = f.puffs.reduce((a, p) => (score(p) > score(a) ? p : a));
  await game.teleport(c.x - right.x * 3, c.y - right.y * 3);
  return c;
}

test.describe("foam", () => {
  test("paddling into a clump shoves the foam aside softly", async ({ game }) => {
    await game.seconds(1);
    const c = await lineUpOnClump(game);
    const before = await foam(game);
    let lowest = Infinity;
    await game.page.keyboard.down("ArrowRight");
    for (let i = 0; i < 25; i++) lowest = Math.min(lowest, (await game.step(6), await foam(game)).duckGap);
    await game.page.keyboard.up("ArrowRight");
    const after = await foam(game);
    const s = await game.state();
    // The duck went through where the clump was...
    expect(Math.hypot(s.x - c.x, s.y - c.y)).toBeLessThan(2.5);
    // ...squashing the foam a little against itself but never running through it
    expect(lowest).toBeGreaterThan(-0.45);
    // ...the foam that was in the way is no longer there
    const near = (f: FoamInfo) => f.puffs.filter((p) => Math.hypot(p.x - c.x, p.y - c.y) < 0.5).length;
    expect(near(before)).toBeGreaterThan(2);
    expect(near(after)).toBeLessThan(near(before) / 2);
    expect(after.inside).toBe(true);
    expect(after.area).toBeCloseTo(before.area, 4);
  });
});

/** How much of the default view is that white with no foam drawn (the tub's shine), measured with ?foam=none. */
const NO_FOAM_WHITE = 0.011;

test.describe("no foam", () => {
  test.use({ query: "foam=none", viewport: { width: 1280, height: 720 } });
  test("without foam, almost nothing is foam-white", async ({ game }) => {
    await game.seconds(0.3);
    expect(await whiteShare(game)).toBeLessThan(NO_FOAM_WHITE);
  });
});

test.describe("foam mixed with bubbles", () => {
  test.use({ query: "foam=mix", viewport: { width: 1280, height: 720 } });
  test("paddling into bubbles pops them, and they froth back later", async ({ game }) => {
    await game.seconds(0.5);
    const start = await foam(game);
    expect(start.bubbly).toBeGreaterThan(10);
    expect(start.count - start.bubbly).toBeGreaterThan(10); // and plenty of foam
    await lineUpOnClump(game, true);
    await game.play([{ seconds: 0.4 }, { hold: ["ArrowRight"], seconds: 2.0 }]);
    const popped = await foam(game);
    expect(popped.popped).toBeGreaterThan(0);
    expect(popped.bubbly).toBeLessThan(start.bubbly);
    await game.seconds(30);
    expect((await foam(game)).bubbly).toBeGreaterThan(popped.bubbly);
  });
});

for (const look of ["mix", "puffs", "suds", "bubbles", "balls"]) {
  test.describe(`foam look ${look}`, () => {
    test.use({ query: `foam=${look}`, viewport: { width: 1280, height: 720 } });
    test("paddling through the foam", async ({ game }) => {
      await game.seconds(0.3);
      expect(await whiteShare(game), "foam is drawn").toBeGreaterThan(NO_FOAM_WHITE + 0.003);
      await lineUpOnClump(game, look === "mix");
      await game.play([
        { seconds: 0.6 },
        { hold: ["ArrowRight"], seconds: 2.2 },
        { seconds: 1.0 },
        { hold: ["ArrowLeft"], seconds: 1.4 },
        { hold: ["ArrowUp"], seconds: 0.8 },
        { tap: "Space", seconds: 2.5 },
      ]);
      expect((await foam(game)).inside).toBe(true);
    });
  });
}
