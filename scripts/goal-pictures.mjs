#!/usr/bin/env node
/**
 * Takes the goals' pictures: node scripts/goal-pictures.mjs [goal ...]   (default: all of them)
 * Saves public/goals/pool/<goal>.jpg, each a moment from the game. Run it after the pool's look changes, or for a new
 * goal (add its moment below).
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";

/** Sets each moment up in the page: `L` is the level, `run(seconds, until?)` plays on. The picture is `wide` pixels
 * of a 1280 x 800 window, round the duck and a little `right` and `down` of it. */
const MOMENTS = {
  feed: { wide: 420, right: -60,  set: (L, run) => { L.place(L.red.x + 2, L.red.y); run(1.5); L.place(L.red.x + 5.5, L.red.y - 2, 160); L.toys.slice(0, 3).forEach((k, i) => Object.assign(k, { x: L.red.x + [2.6, -1.5, 0.5][i], y: L.red.y + [-0.5, 2, -3][i] })); run(0.15); } },
  pop: { wide: 380, down: 50, set: (L, run) => { L.place(L.red.x, L.red.y); run(8, () => L.gulped >= 0); run(2, () => L.gulped < 0); run(0.28); } },
  burp: { wide: 520, right: -40, down: 60, set: (L, run) => { L.stuff(8); L.place(L.red.x + 1, L.red.y - 1); run(3, () => L.hiccup < 0); run(0.42); } },
  fling: { wide: 640, right: 190,  set: (L, run) => { L.place(L.yellow.x, L.yellow.y - 1); run(15, () => L.wind >= 1 && Math.abs(L.aim.off) < 0.1); run(0); } },
  three: { wide: 330, right: -60, set: (L, run) => { L.round.settle(); L.place(L.green.x + 7, L.green.y + 6); L.round.begin(); for (const k of L.round.list.slice(0, 3)) { k.state = "line"; L.round.line.push(k); } L.keyDown("ArrowRight"); run(1.5); L.keyUp("ArrowRight");  } },
  baby: { wide: 400,  set: (L, run) => { Object.assign(L, { trip: { phase: "pick", t: 0.8, at: 1, bounces: 0 }, gulped: 1 }); L.press(); run(4, () => L.perched); run(1.2); } },
  lilo: { wide: 340, right: 40,  set: (L, run) => { Object.assign(L, { trip: { phase: "pick", t: 1.7, at: 2, bounces: 0 }, gulped: 1 }); L.press(); run(4, () => L.perched); run(0.5); } },
  dive: { wide: 560, down: 90, set: (L, run) => { Object.assign(L, { trip: { phase: "pick", t: 0, at: 0, bounces: 0 }, gulped: 1 }); L.press(); run(4, () => L.perched); for (let i = 0; i < 2; i++) { L.press(); run(0.1); run(3, () => !L.air); } L.press(); run(0.85); } },
  ring: { wide: 250,  set: (L, run) => { const r = L.toys.find((k) => k.kind === "ring"); L.place(r.x, r.y, -60); Object.assign(L, { air: true, h: 1.2, vh: 0 }); run(1.2); } },
  feast: { wide: 560, right: -110,  set: (L, run) => { L.place(L.red.x, L.red.y + 1); run(1.6); L.place(L.red.x + 6, L.red.y - 3, 150); L.toys.slice(0, 8).forEach((k, i) => Object.assign(k, { x: L.red.x + (2.4 + (i % 3)) * Math.cos(i * 0.8), y: L.red.y + (2.4 + (i % 3)) * Math.sin(i * 0.8) })); run(0.12); } },
  strike: { wide: 520, right: 60,  set: (L, run) => { L.place(L.yellow.x, L.yellow.y - 1); run(15, () => L.wind >= 1 && Math.abs(L.aim.off) < 0.04); L.press(); run(3, () => L.down >= 7); run(0.12); } },
  bowl: { wide: 520, right: 60,  set: (L, run) => { L.lilo.x = 12.5; L.lilo.y = 5; L.trip = { phase: "there", t: 0, at: 2, bounces: 0 }; L.keyDown("ArrowRight"); run(4, () => L.down >= 4); run(0.1); } },
  line: { wide: 480, right: -40, down: -60,  set: (L, run) => { L.round.settle(); L.place(L.green.x + 6, L.green.y + 6); L.round.begin(); for (const k of L.round.list) { k.state = "line"; L.round.line.push(k); } L.keyDown("ArrowRight"); run(1.3); L.keyDown("ArrowDown"); run(1); L.keyUp("ArrowRight"); run(1); } },
  far: { wide: 420, right: 60,  set: (L, run) => { L.place(-6, 13, 180); Object.assign(L, { vx: -20, vy: 0 }); run(0.7); } },
  whirls: { wide: 1280,  set: (L, run) => { for (const p of [L.red, L.yellow, L.green, L.blue]) p.out = 30; L.round.settle(); L.round.begin(); L.place(0, -3, 90); run(1.5); L.place(0, -4, 90); run(0.1); } },
  giant: { wide: 420, right: -70, down: -20, set: (L, run) => { L.unchain(); L.place(L.giant.x + 3.4, L.giant.y - 1.6, 155); run(0.1); } },
  bank: { wide: 560, down: 130, set: (L, run) => { L.place(22, 13, 60); Object.assign(L, { vx: 9, vy: 15 }); run(1, () => L.vy < 0); run(0.12); } },
  quick: { wide: 420, right: 30, down: 20, set: (L, run) => { L.round.settle(); L.green.out = 30; L.round.begin(); L.place(L.green.x + 6, L.green.y + 1); for (const k of L.round.list.slice(0, 4)) { k.state = "line"; L.round.line.push(k); } L.keyDown("ArrowUp"); run(0.5); L.keyDown("ArrowLeft"); run(1); L.keyUp("ArrowUp"); run(0.6); } },
  banquet: { wide: 620, right: -130,  set: (L, run) => { L.toys.slice(0, 10).forEach((k, i) => Object.assign(k, { x: L.red.x + (3.2 + 1.8 * (i % 2)) * Math.cos(i * 0.63), y: L.red.y + (3.2 + 1.8 * (i % 2)) * Math.sin(i * 0.63) })); L.place(L.red.x + 6.4, L.red.y - 3.6, 150); run(0.05); } },
  bullseye: { wide: 420, right: -40, down: 60, set: (L, run) => { const r = L.toys.find((k) => k.kind === "ring"); Object.assign(r, { x: 13, y: -2, homeX: 13, homeY: -2 }); L.place(15.5, -2, 180); Object.assign(L, { air: true, diving: true, h: 5, vx: -5, vh: -6 }); run(0.18); } },
};

const wanted = process.argv.slice(2);
const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
mkdirSync("public/goals/pool", { recursive: true });
for (const [goal, { wide, right = 0, down = 0, set }] of Object.entries(MOMENTS)) {
  if (wanted.length && !wanted.includes(goal)) continue;
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 400 / wide });
  await page.goto(`${server.resolvedUrls.local[0]}?test&level=pool&water=flat`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.addStyleTag({ content: "body > :not(canvas) { display: none !important; }" });
  const duck = await page.evaluate(`(() => {
    const G = window.__game, run = (seconds, until) => { for (let i = 0; i < Math.round(seconds * 60); i++) { if (until && until()) return; G.step(1, undefined, false); } };
    run(3); // (the slide's splash is over, and the camera has come down)
    (${set})(G.pool.level, run);
    G.step(2, 0); // (a step of no time at all brings the camera straight to where it was going)
    const { level: L, onScreen } = G.pool;
    return onScreen(L.x, L.y, L.h);
  })()`);
  const tall = wide * 0.625, into = (at, size, most) => Math.min(Math.max(0, at - size / 2), most - size);
  const clip = { x: into(duck.x + right, wide, 1280), y: into(duck.y + down, tall, 800), width: wide, height: tall };
  await page.screenshot({ clip, path: `public/goals/pool/${goal}.jpg`, type: "jpeg", quality: 80 });
  console.log(`saved public/goals/pool/${goal}.jpg`);
  await page.close();
}
await browser.close();
await server.close();
