/** Big waves: a run-up heaps a bow wave that rolls on when the duck stops; the duck floats, tips and drifts on them. */
import { expect, test } from "./game";

test.describe("big waves", () => {
  test("a big wave lifts the duck, tips it and carries it along, and it still counts as frozen", async ({ game }) => {
    await game.teleport(1, 0, 200);
    await game.seconds(0.5, false);
    expect((await game.state()).still).toBe(true);
    // A swell across the whole width, starting at the left end and rolling right
    await game.splash(-7.6, 0, 1.8, 3, 0.6, 90);
    let top = 0, noseUp = 0, push = 0, alwaysStill = true;
    for (let i = 0; i < 40; i++) {
      const s = await game.step(6, undefined, i % 8 === 7);
      top = Math.max(top, s.wave);
      noseUp = Math.min(noseUp, s.wavePitch);
      push = Math.max(push, s.flowX);
      alwaysStill &&= s.still;
    }
    expect(top).toBeGreaterThan(0.2); // rose a cartoon few centimetres
    expect(noseUp).toBeLessThan(-8); // facing the wave, it tipped nose-up as the crest came
    expect(push).toBeGreaterThan(0.2); // and the water pushed it along
    expect(alwaysStill).toBe(true); // drifting without paddling looks like an ordinary toy
  });

  /** Paddle flat out towards +x from `from` until the duck is within `stopAt` of the right end, or for `seconds`. */
  const dash = async (game: import("./game").Game, from: number, { seconds = 8, stopAt = 1, y = 0 } = {}) => {
    const b = await game.bounds();
    const right = await game.keysToward(1, 0);
    await game.teleport(from, y, 0);
    for (const k of right) await game.page.keyboard.down(k);
    let s = await game.state();
    for (let i = 0; i < seconds * 10 && s.x < b.maxX - stopAt; i++) s = await game.step(6, undefined, false);
    for (const k of right) await game.page.keyboard.up(k);
    return s;
  };
  const waveAt = (game: import("./game").Game, x: number) => game.page.evaluate((x) => (window as any).__game.waveAt(x, 0), x);

  test("a long run-up into an end lets the bow wave go, and it rolls back down the tub", async ({ game }) => {
    const b = await game.bounds();
    // (north of the centre line, clear of the plug chain: a tugged plug's whirlpool would gulp the duck waiting by the end)
    const s = await dash(game, b.maxX - 11, { stopAt: 0.8, y: 1.2 });
    expect(s.runUp).toBe(1); // a full run-up by the time it reached the end
    let mid = 0;
    for (let i = 0; i < 50; i++) { await game.step(6, undefined, false); mid = Math.max(mid, await waveAt(game, 0)); }
    expect(mid).toBeGreaterThan(0.2);
  });

  test("letting go mid-run sends the bow wave on ahead", async ({ game }) => {
    const s = await dash(game, -6, { seconds: 3.5 });
    expect(s.runUp).toBe(1);
    let ahead = 0;
    for (let i = 0; i < 20; i++) { await game.step(6, undefined, false); ahead = Math.max(ahead, await waveAt(game, s.x + 3)); }
    expect(ahead).toBeGreaterThan(0.25);
  });

  test("turn and paddle as the wave comes back to catch it and surf, faster than paddling", async ({ game }) => {
    const left = await game.keysToward(-1, 0);
    await dash(game, -6, { seconds: 3.5 }); // let go mid-run: the bow wave rolls on to the right end
    await game.seconds(4, false); // wait while it bounces back
    for (const k of left) await game.page.keyboard.down(k);
    let surfed = 0, fastest = 0;
    for (let i = 0; i < 40; i++) {
      const s = await game.step(6, undefined, false);
      if (s.surfing) { surfed += 0.1; fastest = Math.max(fastest, -s.vx); }
    }
    expect(surfed).toBeGreaterThan(1);
    expect(fastest).toBeGreaterThan(2.4); // the duck paddles at 2 at most
  });

  test("a short dash into a side makes no big wave", async ({ game }) => {
    const b = await game.bounds(), pad = await game.edgePad();
    await dash(game, b.maxX - pad - 1.2, { seconds: 1.2, stopAt: 0 });
    await game.seconds(1, false);
    expect(await game.wavePeak()).toBeLessThan(0.02);
  });

  test("the frame timer shows how fast the game runs", async ({ page }) => {
    await page.goto("/?fps&water=flat");
    await expect(page.locator("#fps")).toContainText("fps", { timeout: 15_000 });
  });
});
