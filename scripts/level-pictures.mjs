#!/usr/bin/env node
/**
 * Takes the level menu's pictures: node scripts/level-pictures.mjs [level ...]   (default: all of them)
 * Saves public/levels/<level>.jpg. Run it after a level's look changes, or for a new level (add its spot below).
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";

/** What to do in each level (in the page, with the game's test hooks) before the picture is taken. */
const SPOTS = {
  bath: (g) => { g.teleport(0, 0, -40); g.step(60); },
  pipes: (g) => { g.pipes.place("bath", 6); g.step(150); },
  kitchen: (g) => { g.step(300); },
  garden: (g) => { g.garden.place(30); g.garden.find(3); g.step(150); },
  slide: (g) => { g.slide.place(306); g.step(50); },
  pool: (g) => { g.pool.place(-17, 5.5); g.step(1); g.pool.place(-11, 3, 60); g.step(110); },
};

const wanted = process.argv.slice(2);
const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
mkdirSync("public/levels", { recursive: true });
for (const [level, setUp] of Object.entries(SPOTS)) {
  if (wanted.length && !wanted.includes(level)) continue;
  const page = await browser.newPage({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  await page.goto(`${server.resolvedUrls.local[0]}?test&level=${level}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.addStyleTag({ content: "body > :not(canvas) { display: none !important; }" });
  await page.evaluate(`(${setUp})(window.__game)`);
  await page.screenshot({ path: `public/levels/${level}.jpg`, type: "jpeg", quality: 80 });
  console.log(`saved public/levels/${level}.jpg`);
  await page.close();
}
await browser.close();
await server.close();
