// The approved pictures are in __screenshots__. After an intended visual change, refresh them with
// npx playwright test views --update-snapshots and check the new images in the PR.
import { test, expect } from "./game";

test.describe("looks", () => {
  test.use({ ripples: true });

  test("the bathroom matches the approved picture", async ({ game, page }) => {
    await game.step(1);
    await expect(page.locator("canvas")).toHaveScreenshot("bathroom.png", { mask: [page.locator("#hint")] });
  });

  test.describe("model sheet", () => {
    test.use({ query: "view=poses" });
    test("the pose sheet matches the approved picture", async ({ game, page }) => {
      await game.step(1);
      await expect(page.locator("canvas")).toHaveScreenshot("pose-sheet.png", { mask: [page.locator("#hint")] });
    });
  });
});

test.describe("window sizes", () => {
  for (const [name, width, height] of [["phone portrait", 390, 844], ["tablet", 1024, 768], ["ultrawide", 2560, 1080]] as const) {
    test.describe(name, () => {
      test.use({ viewport: { width, height } });
      test(`fills a ${name} window and plays`, async ({ game, page }) => {
        const box = await page.locator("canvas").boundingBox();
        expect(box!.width).toBe(width);
        expect(box!.height).toBe(height);
        await game.play([{ hold: ["ArrowUp"], seconds: 0.5 }]);
      });
    });
  }

  test("resizing mid-game keeps everything working", async ({ game, page }) => {
    await game.play([{ hold: ["ArrowRight"], seconds: 0.3 }]);
    await page.setViewportSize({ width: 500, height: 900 });
    await game.step(1);
    const box = await page.locator("canvas").boundingBox();
    expect(box!.width).toBe(500);
    await game.play([{ hold: ["ArrowLeft"], seconds: 0.3 }]);
  });
});
