#!/usr/bin/env node
/**
 * Takes the goals' pictures: node scripts/goal-pictures.mjs [level | level/goal ...]   (default: all of them)
 * Saves public/goals/<level>/<goal>.jpg, each a moment from the game. Run it after a level's look changes, or for a new
 * goal (add its moment below).
 */
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { createServer } from "vite";

/** Sets each moment up in the page: `L` is the level, `run(seconds, until?)` plays on, and `G` is the game's test hooks. The
 * picture is `wide` pixels of a 1280 x 800 window, round the duck and a little `right` and `down` of it. */
const MOMENTS = {
  pipes: {
    uBend: { wide: 1000, down: -90, set: (L, run, G) => { G.pipes.place("bath", L.pipes[0].spec.trapAt - 6); run(1.2); } },
    buttons: { wide: 760, right: -60, down: -90, set: (L, run, G) => { const ahead = () => L.wind.buttons.find((o) => o.pipe === L.pipe && !o.taken && o.s > L.s + 1 && o.s < L.s + 2.3); G.pipes.place("wind", 2); for (let i = 0; i < 2400 && !ahead(); i++) run(1 / 60); const o = ahead(); L.angle = o.angle - 40; G.step(1); } },
    spiral: { wide: 1100, down: -60, set: (L, run, G) => { G.pipes.place("spiral", 24, 30); run(0.6); } },
    lost: { wide: 860, right: -170, down: -140, set: (L, run, G) => { G.pipes.place("spiral", 14, 60); run(0.5); } },
  },
  kitchen: {
    plug: { wide: 600, set: (L, run, G) => { run(3); G.kitchen.placeToy("sponge", -1.6, -0.6); L.place(0.2, -0.6, 180); run(0.3); } },
    tap: { wide: 600, set: (L, run, G) => { run(3); L.turnTap(); L.place(1.4, -0.8, 90); run(1); } },
    overflow: { wide: 800, set: (L, run, G) => { run(3); G.kitchen.placeToy("sponge", -3, -0.5); L.level = 0.25; L.turnTap(); run(3); L.place(3.5, 0, 0); run(0.5); } },
    surf: { wide: 640, set: (L, run, G) => { G.kitchen.placeToy("sponge", -3, -0.5); L.level = 0.28; L.turnTap(); run(14); L.place(16.5, -2, 0); L.allWaves.splash(15, -2, 1.1, 1.2, 5, 0); run(0.4); } },
    magnet: { wide: 600, set: (L, run, G) => { L.level = -1; L.place(22, -2, 0, 1); run(3); L.squeak(); run(0.25); } },
    scales: { wide: 700, down: 0, set: (L, run, G) => { L.level = -1; L.place(16, 0.5, 0, 1); run(1.2); } },
    bubble: { wide: 700, set: (L, run, G) => { L.level = -1; L.place(7.7, 1.9, 90, 0); G.game; L.keyDown("ArrowUp"); run(3, () => L.mode === "bubble"); L.keyUp?.("ArrowUp"); L.sim.keyUp("ArrowUp"); run(1.6); } },
    edge: { wide: 900, set: (L, run, G) => { G.kitchen.placeToy("sponge", -3, -0.5); L.level = 0.28; L.turnTap(); run(16); L.place(27, 0, 0); L.sim.keyDown("ArrowRight"); run(4, () => L.sim.pos.x > 31); run(0.1); } },
    shelf: { wide: 640, right: -110, set: (L, run, G) => { L.level = -1; L.place(14.5, 2.4, 180, 6); run(2.5); } },
    tray: { wide: 700, set: (L, run, G) => { L.level = -1; L.place(21, 2.1, 0, 6); run(2.5); L.place(23.7, 2.1, 0, 6.2); run(3, () => L.sim.pos.x > 27); } },
    washer: { wide: 760, right: -40, down: -60, set: (L, run, G) => { L.place(37, 0, 90, -9); run(3); L.sim.keyDown("ArrowUp"); run(5, () => L.done.has("washer")); L.sim.keyUp("ArrowUp"); run(3); } },
    bounce: { wide: 620, down: 20, set: (L, run, G) => { L.place(44.7, -7, -90, -9); run(2.5); L.place(44.7, -9.6, 0, -8); for (let i = 0; i < 40 && !L.done.has("bounce"); i++) { L.squeak(); run(0.1, () => L.done.has("bounce")); } } },
    flap: { wide: 560, right: 40, down: -20, set: (L, run, G) => { L.place(52, -3, 0, -9); run(3); L.place(55, -3, 0, -9); run(0.1); } },
  },
  garden: {
    log: { wide: 600, set: (L, run) => { L.place(58, 0.8); run(3, () => L.s > 65.4); L.squeak(); run(0.35); } },
    ramp: { wide: 760, down: -70, set: (L, run) => { L.place(80, 0); run(4, () => L.s > 97.5); } },
    jet: { wide: 700, set: (L, run) => { run(1); L.place(232, 0.6); run(8, () => L.done.has("jet")); run(0.4); } },
    splash: { wide: 800, set: (L, run) => { L.place(436, 0); run(6, () => L.done.has("splash")); run(0.12); } },
    pad: { wide: 640, down: -10, set: (L, run) => { L.placeOnPond(11.5, -3, 0); run(2.5); L.keyDown("ArrowUp"); L.keyDown("Space"); run(3, () => L.done.has("pad")); L.sim.releaseAll(); run(0.3); } },
    surf: { wide: 800, set: (L, run) => { L.placeOnPond(8, 0, 0); run(20, () => L.done.has("surf")); run(0.05); } },
    home: { wide: 900, down: -110, set: (L, run) => { L.placeOnPond(21, 0, 0); L.ducklings.forEach((k) => { k.state = "following"; }); L.keyDown("ArrowUp"); run(1.5); L.sim.releaseAll(); } },
  },
  slide: {
    loop: { wide: 1200, down: -100, set: (L, run) => { L.place(L.course.at.runIn.from - 6); run(0.4); } },
    bubbles: { wide: 620, down: -60, set: (L, run) => { const o = L.things.bubbles[8]; L.place(o.s - 14, o.a); run(3, () => L.s > o.s - 3.5); } },
    rings: { wide: 800, right: 90, down: -120, set: (L, run) => { const o = L.things.rings[0]; L.place(o.s - 20, o.a); run(3, () => L.s > o.s - 6); } },
    flips: { wide: 800, set: (L, run) => { L.place(L.course.at.ramp2.from); run(5, () => L.kind === "gap"); run(0.35); L.press?.(); run(0.3); } },
    skips: { wide: 800, set: (L, run) => { L.place(L.course.at.ramp3.from); run(12, () => L.skips >= 2); run(0.1); } },
  },
  pool: {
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
  },
};
/** Where the duck is in each level, in the scene. */
const DUCK = {
  pipes: (L) => { const { pos } = L.pose(); return [pos.x, pos.y, pos.z]; },
  kitchen: (L) => [L.sim.pos.x, L.sim.pos.y, L.z + 9],
  garden: (L) => [L.sim.pos.x, L.sim.pos.y, L.z],
  slide: (L) => { const p = L.state(); return [p.x, p.y, p.z]; },
  pool: (L) => [L.x, L.y, L.h],
};

const wanted = process.argv.slice(2);
const server = await createServer({ server: { port: 5199, strictPort: false }, logLevel: "error" });
await server.listen();
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const jobs = Object.entries(MOMENTS).flatMap(([level, moments]) => Object.entries(moments).map(([goal, moment]) => ({ level, goal, ...moment })))
  .filter(({ level, goal }) => !wanted.length || wanted.includes(level) || wanted.includes(`${level}/${goal}`));
async function take({ level, goal, wide, right = 0, down = 0, set }) {
  const path = `public/goals/${level}/${goal}.jpg`;
  mkdirSync(`public/goals/${level}`, { recursive: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 400 / wide });
  await page.goto(`${server.resolvedUrls.local[0]}?test&level=${level}&water=flat`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  await page.addStyleTag({ content: "body > :not(canvas) { display: none !important; }" });
  const duck = await page.evaluate(`(() => {
    const G = window.__game, L = G.level, run = (seconds, until) => { for (let i = 0; i < Math.round(seconds * 60); i++) { if (until && until()) return; G.step(1, undefined, false); } };
    if (${level === "pool"}) run(3); // (the slide's splash is over, and the camera has come down)
    (${set})(L, run, G);
    ${level === "pool" ? "G.step(2, 0); // (a step of no time at all brings the camera straight to where it was going)" : "G.step(0);"}
    return G.onScreen(...(${DUCK[level]})(L));
  })()`);
  const tall = wide * 0.625, into = (at, size, most) => Math.min(Math.max(0, at - size / 2), most - size);
  const clip = { x: into(duck.x + right, wide, 1280), y: into(duck.y + down, tall, 800), width: wide, height: tall };
  await page.screenshot({ clip, path, type: "jpeg", quality: 80 });
  console.log(`saved ${path}`);
  await page.close();
}
let failed = false;
// (a few at a time)
await Promise.all([0, 1, 2].map(async () => {
  for (let job; (job = jobs.shift());) await take(job).catch((e) => { failed = true; console.error(`${job.level}/${job.goal}: ${e.message.split("\n")[0]}`); });
}));
await browser.close();
await server.close();
if (failed) process.exitCode = 1;
