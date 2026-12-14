import { defineConfig } from "@playwright/test";

const PORT = 5174;

export default defineConfig({
  testDir: "tests/play",
  outputDir: "playtest-output/test-results",
  snapshotPathTemplate: "tests/play/__screenshots__/{arg}{ext}",
  // Recording video is slow on machines without a GPU (GitHub runners), so allow more time for it
  timeout: process.env.PLAYTEST_VIDEO === "1" ? 600_000 : 120_000,
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  reporter: [["list"], ["html", { outputFolder: "playtest-output/report", open: "never" }]],
  globalTeardown: "./tests/play/gallery.ts",
  // Software WebGL on CI is slow with the NPC meshes; give screenshots time to settle.
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, timeout: 20_000 } },
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 1,
    trace: "off",
    // Software WebGL, so it runs on machines without a GPU (CI, the cloud)
    launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    // PLAYTEST_SERVE_BUILD=1 (the CI play job, right after `npm run build`) serves the built bundle,
    // which loads faster per test than the dev server's unbundled modules. Otherwise the dev server.
    command: process.env.PLAYTEST_SERVE_BUILD === "1" ? `npx vite preview --port ${PORT} --strictPort` : `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
  },
});
