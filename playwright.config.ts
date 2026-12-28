import { defineConfig } from "@playwright/test";

const PORT = 5174;

/**
 * CI splits the play tests into 5 groups of spec files that run on separate runners
 * (PLAYTEST_GROUP=1..5), balanced by how long each file takes. Group 5 takes every file not listed,
 * so a new spec file always runs somewhere; it is kept a little lighter to leave room for them. The showcase clips render heavily, so they are kept away
 * from waves.spec.ts, whose frame timer test measures real time.
 */
const GROUPS: Record<string, string[]> = {
  "1": ["showcase", "float", "pipesLight", "harness"],
  "2": ["pool", "pipes", "pipesWater", "pipesWind"],
  "3": ["edges", "water", "npcs", "camera", "bathDucks"],
  "4": ["foam", "movement", "kitchen", "views", "tap", "whirl", "controls"],
};
const group = process.env.PLAYTEST_GROUP;
const specs = (names: string[]) => names.map((n) => `**/${n}.spec.ts`);
const grouping = !group ? {} : GROUPS[group] ? { testMatch: specs(GROUPS[group]) } : { testIgnore: specs(Object.values(GROUPS).flat()) };

export default defineConfig({
  testDir: "tests/play",
  ...grouping,
  outputDir: "playtest-output/test-results",
  snapshotPathTemplate: "tests/play/__screenshots__/{arg}{ext}",
  // Recording video is slow on machines without a GPU (GitHub runners), so allow more time for it
  timeout: process.env.PLAYTEST_VIDEO === "1" ? 600_000 : 120_000,
  fullyParallel: true,
  workers: process.env.CI ? 4 : undefined,
  reporter: [["list"], ["html", { outputFolder: "playtest-output/report", open: "never" }]],
  globalTeardown: "./tests/play/gallery.ts",
  // Software WebGL on CI is slow with the NPC meshes; give screenshots time to settle.
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, timeout: 20_000, stylePath: "./tests/play/hide-menu.css" } },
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
