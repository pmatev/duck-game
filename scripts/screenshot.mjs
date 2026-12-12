// Screenshot the game with headless Chromium: node scripts/screenshot.mjs [url-query] [out.png] [width] [height]
// Starts its own Vite dev server, so nothing else needs to be running.
import { createRequire } from "node:module";
// Loaded via require so a globally installed Playwright works too (npm i -g playwright).
const { chromium } = createRequire(import.meta.url)("playwright");
import { createServer } from "vite";

const query = process.argv[2] ?? "";
const out = process.argv[3] ?? "screenshot.png";
const width = Number(process.argv[4] ?? 1600);
const height = Number(process.argv[5] ?? 900);

const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: "error" });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const errors = [];
page.on("console", (m) => (m.type() === "error" || m.type() === "warning") && errors.push(`${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
await page.goto(`${url}?shot${query ? "&" + query : ""}`);
await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: out });
console.log(`saved ${out}`);
if (errors.length) console.log(errors.join("\n"));
await browser.close();
await server.close();
