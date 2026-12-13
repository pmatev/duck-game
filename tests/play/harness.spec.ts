/**
 * The test harness itself. Software WebGL (CI) draws far slower than a test can ask for frames, so
 * each test step must wait for its frame to be drawn. Otherwise the queued frames outlive the test
 * and the next test in that browser hangs while it starts.
 */
import { test, expect } from "@playwright/test";

test("a test step waits for the GPU to draw its frame, and skips it when told not to draw", async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any;
    w.__finishes = 0;
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      const finish = proto.finish;
      proto.finish = function (this: WebGLRenderingContext) { w.__finishes++; return finish.call(this); };
    }
  });
  await page.goto("/?test&water=flat");
  await page.waitForFunction(() => (window as any).__ready === true, null, { timeout: 60_000 });
  const finishesAfter = (code: string) => page.evaluate((code) => {
    const w = window as any;
    w.__finishes = 0;
    new Function(code)();
    return w.__finishes;
  }, code);
  expect(await finishesAfter("__game.step(5)"), "drawn step").toBe(1);
  expect(await finishesAfter("__game.step(5, undefined, false)"), "step without drawing").toBe(0);
  expect(await finishesAfter("__game.teleport(0, 0, 0)"), "teleport").toBe(1);
});
