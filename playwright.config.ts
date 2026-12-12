import { defineConfig } from "@playwright/test";

const PORT = 5174;

export default defineConfig({
  testDir: "tests/play",
  outputDir: "playtest-output/test-results",
  snapshotPathTemplate: "tests/play/__screenshots__/{arg}{ext}",
  timeout: 120_000,
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  reporter: [["list"], ["html", { outputFolder: "playtest-output/report", open: "never" }]],
  globalTeardown: "./tests/play/gallery.ts",
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01 } },
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 1,
    trace: "off",
    // Software WebGL, so it runs on machines without a GPU (CI, the cloud)
    launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
