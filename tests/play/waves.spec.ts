/** Big waves: the duck makes them by ramming the sides, and floats, tips and drifts on them. */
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

  test("ramming an end at full speed sends a big wave back along the tub", async ({ game }) => {
    const b = await game.bounds();
    const right = await game.keysToward(1, 0);
    await game.teleport(b.maxX - 6, 0, 0);
    await game.play([{ hold: right, seconds: 3.5 }], { draw: false });
    const s = await game.state();
    expect(s.x).toBeGreaterThan(b.maxX - 1); // it reached the right end
    expect(await game.wavePeak()).toBeGreaterThan(0.4);
    // The wave rolls back to the middle of the tub, still big
    let mid = 0;
    await game.play([{ hold: await game.keysToward(-1, 0), seconds: 0.2 }], { draw: false }); // back off the side
    for (let i = 0; i < 20; i++) {
      await game.step(9, undefined, false);
      mid = Math.max(mid, await game.page.evaluate(() => (window as any).__game.waveAt(0, 0)));
    }
    expect(mid).toBeGreaterThan(0.2);
  });

  test("a long run-up makes a much bigger wave than a short dash", async ({ game }) => {
    const b = await game.bounds(), pad = await game.edgePad();
    const right = await game.keysToward(1, 0);
    /** Paddle flat out at the right end from `from` units away; the biggest wave just after the bump. */
    const ram = async (from: number) => {
      await game.teleport(b.maxX - pad - from, 0, 0);
      for (const k of right) await game.page.keyboard.down(k);
      let s = await game.state(), runUp = 0;
      for (let i = 0; i < 600 && s.bump === 0; i++) { runUp = s.runUp; s = await game.step(1, undefined, false); }
      for (const k of right) await game.page.keyboard.up(k);
      await game.step(6, undefined, false);
      return { runUp, wave: await game.wavePeak() };
    };
    const short = await ram(1.5), long = await ram(9);
    expect(short.runUp).toBeLessThan(0.4);
    expect(long.runUp).toBe(1);
    expect(long.wave).toBeGreaterThan(short.wave * 1.6);
  });

  test("a gentle bump makes no big wave", async ({ game }) => {
    const b = await game.bounds();
    await game.teleport(b.maxX - (await game.edgePad()) - 0.02, 0, 0); // right by the side
    const right = await game.keysToward(1, 0);
    let bump = 0;
    for (const k of right) await game.page.keyboard.down(k);
    for (let i = 0; i < 20; i++) bump = Math.max(bump, (await game.step(1, undefined, false)).bump);
    for (const k of right) await game.page.keyboard.up(k);
    expect(bump).toBeGreaterThan(0); // it did nudge the side
    expect(bump).toBeLessThan(0.25); // gently
    expect(await game.wavePeak()).toBe(0);
  });

  test("the frame timer shows how fast the game runs", async ({ page }) => {
    await page.goto("/?fps&water=flat");
    await expect(page.locator("#fps")).toContainText("fps", { timeout: 15_000 });
  });
});
