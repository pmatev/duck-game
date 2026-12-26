#!/usr/bin/env node
/**
 * Shows that a refactor changed nothing a player could notice.
 *
 *   node scripts/same-behaviour.mjs [base-ref] [--notes]      (default: origin/main)
 *
 * Builds the base ref (in a temporary git worktree) and the working tree, plays the same scripted
 * sessions in both in test mode (fixed 60 Hz timestep, so runs are repeatable), and compares:
 *   - the game state after every frame (position, speed, heading, squeak, bob, ripples, camera, ...)
 *   - the words of the to-do lists and notes on screen, and the picture at every checkpoint, pixel for pixel
 *   - where those notes sit and how they're drawn (place, size, colours, font)
 *   - console errors
 * Exits 0 and prints "SAME" when everything matches; otherwise prints the first differences, saves the
 * differing pictures to playtest-output/same-behaviour/, and exits 1.
 *
 * With --notes, the last of these may differ (the levels' notes being matched to each other): it prints
 * "SAME except the notes", lists what moved, and saves the whole page before and after. Everything else must
 * still match.
 *
 * Used by the nightly maintainability check (docs/maintainability.md): a refactor may only auto-merge when
 * this says SAME.
 */
import { chromium } from "playwright";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";

const args = process.argv.slice(2);
const unknown = args.find((a) => a.startsWith("--") && a !== "--notes");
if (unknown) { console.error(`Unknown option ${unknown}`); process.exit(2); }
/** Whether the notes may be drawn differently. */
const notesMayDiffer = args.includes("--notes");
const base = args.find((a) => !a.startsWith("--")) ?? "origin/main";
const root = resolve(import.meta.dirname, "..");
const outDir = join(root, "playtest-output/same-behaviour");
/** Numbers may differ by this much (float noise from reordered arithmetic); anything more is a change. */
const TOLERANCE = 1e-9;
/** Record the state every this many frames. */
const SAMPLE_EVERY = 4;

// Seeded random numbers (same generator as tests/play/game.ts), so the wander is the same every run.
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wander(seed, steps) {
  const r = rng(seed);
  const keys = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
  const moves = [];
  for (let i = 0; i < steps; i++) {
    const hold = keys.filter(() => r() < 0.35);
    moves.push({ hold, seconds: 0.2 + r() * 1.2, tap: r() < 0.2 ? "Space" : undefined, click: r() < 0.1 });
  }
  return moves;
}

const PHONE = { width: 390, height: 844 };

/**
 * The sessions played on both builds. Keep these broad: they are the proof that nothing changed.
 * Each move: hold these keys for some seconds, after an optional resize, key tap, click or test hook
 * (`call`: a path in window.__game, then its arguments).
 */
const SESSIONS = [
  { name: "lap of the tub", moves: [
    { seconds: 0.5 }, { hold: ["ArrowLeft"], seconds: 4.5 }, { hold: ["ArrowUp"], seconds: 1.4 },
    { hold: ["ArrowRight"], seconds: 7.0 }, { hold: ["ArrowDown"], seconds: 1.8 }, { hold: ["ArrowLeft"], seconds: 2.5 },
    { tap: "Space", seconds: 1.5 },
  ] },
  { name: "squeaks and bumping the sides", moves: [
    { tap: "Space", seconds: 0.8 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 3.0 }, { tap: "Space", seconds: 0.6 },
    { hold: ["ArrowDown", "ArrowLeft"], seconds: 3.5 }, { click: true, seconds: 0.4 }, { click: true, seconds: 0.4 },
    { tap: "Space", seconds: 1.2 },
  ] },
  { name: "paddle, stop dead, turn round", moves: [
    { seconds: 0.5 }, { hold: ["ArrowLeft"], seconds: 1.2 }, { seconds: 1.5 }, { hold: ["ArrowRight"], seconds: 1.6 },
    { seconds: 1.5 }, { hold: ["ArrowUp"], seconds: 0.5 }, { hold: ["ArrowDown"], seconds: 0.9 }, { hold: ["ArrowDown"], seconds: 0.15 },
    { seconds: 1.5 },
  ] },
  { name: "push into a corner", moves: [
    { hold: ["ArrowUp", "ArrowRight"], seconds: 8 }, { hold: ["ArrowDown", "ArrowLeft"], seconds: 9 }, { seconds: 1 },
  ] },
  { name: "random wander", moves: wander(7, 40) },
  { name: "phone portrait", viewport: PHONE, moves: [{ hold: ["ArrowUp"], seconds: 1 }, { hold: ["ArrowLeft"], seconds: 1 }] },
  { name: "ultrawide", viewport: { width: 2560, height: 1080 }, moves: [{ hold: ["ArrowRight", "ArrowUp"], seconds: 1.5 }] },
  { name: "resize mid-game", moves: [
    { hold: ["ArrowRight"], seconds: 0.5 }, { resize: { width: 500, height: 900 }, seconds: 0.5 }, { hold: ["ArrowLeft"], seconds: 0.5 },
  ] },
  { name: "tap, waves and the plug", moves: [
    { call: ["tap", true], seconds: 2 }, { hold: ["ArrowRight"], seconds: 1.5 }, { call: ["splash", 0, 3, 0.4], seconds: 1.5 },
    { call: ["tap", true], seconds: 0.5 }, { call: ["whirl", true, true], hold: ["ArrowLeft"], seconds: 1.5 },
  ] },
  { name: "pipes: down the plughole", query: "level=pipes", moves: [
    { seconds: 1 }, { seconds: 1.5 }, { hold: ["ArrowUp"], seconds: 3 }, { call: ["pipes.surge", "bath", 1], hold: ["ArrowUp"], seconds: 2 },
    { tap: "Space", seconds: 1 }, { hold: ["ArrowDown", "ArrowLeft"], seconds: 1.5 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 2 },
  ] },
  { name: "pipes: the long pipe and its buttons", query: "level=pipes", moves: [
    { call: ["pipes.place", "wind", 1], seconds: 0.5 }, { hold: ["ArrowUp"], seconds: 4 }, { hold: ["ArrowUp", "ArrowLeft"], seconds: 2 },
    { hold: ["ArrowUp", "ArrowRight"], seconds: 2 }, { hold: ["ArrowUp"], seconds: 4 }, { call: ["pipes.caught", 4], hold: ["ArrowUp"], seconds: 6 },
  ] },
  { name: "pipes: the chute and the spiral", query: "level=pipes&buttons=0", moves: [
    { call: ["pipes.place", "chute", 1], seconds: 1 }, { hold: ["ArrowLeft"], seconds: 1.5 }, { hold: ["ArrowRight"], seconds: 1.5 },
    // (stop short of the top: the page moves on to the kitchen there)
    { call: ["pipes.place", "spiral", 44], seconds: 0.5 },
  ] },
  { name: "kitchen: burst in and paddle the sink", query: "level=kitchen&from=pipes", moves: [
    { seconds: 1.2 }, { seconds: 1.8 }, { hold: ["ArrowLeft"], seconds: 1.5 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 1.5 }, { tap: "Space", seconds: 1 },
  ] },
  { name: "kitchen: flood the counter and ride it", query: "level=kitchen", moves: [
    { call: ["kitchen.placeToy", "sponge", -3, -0.5], seconds: 0.1 }, { call: ["kitchen.setLevel", -0.15], seconds: 0.1 },
    { call: ["kitchen.place", 3, 1, 0], seconds: 0.1 }, { call: ["kitchen.turnTap"], seconds: 1 },
    { hold: ["ArrowRight"], seconds: 6 }, { hold: ["ArrowRight", "ArrowUp"], tap: "Space", seconds: 2 }, { hold: ["ArrowRight"], seconds: 3 },
  ] },
  { name: "garden: out of the door and down the stream", query: "level=garden&from=kitchen", moves: [
    { seconds: 1 }, { seconds: 2 }, { hold: ["ArrowUp"], seconds: 4 }, { hold: ["ArrowUp", "ArrowLeft"], tap: "Space", seconds: 2 }, { hold: ["ArrowRight"], seconds: 1.5 },
  ] },
  { name: "garden: past the hose, over the falls and round the pond", query: "level=garden", moves: [
    { call: ["garden.place", 236, -1], seconds: 1 }, { hold: ["ArrowUp"], seconds: 4 }, { call: ["garden.find", 4], seconds: 0.1 },
    { call: ["garden.place", 440, 0], seconds: 3 }, { hold: ["ArrowUp", "ArrowRight"], seconds: 3 }, { tap: "Space", seconds: 1.5 },
  ] },
  { name: "slide: down the first drop and through the bends", query: "level=slide", moves: [
    { seconds: 3 }, { hold: ["ArrowRight"], seconds: 2 }, { hold: ["ArrowLeft"], tap: "Space", seconds: 2 },
  ] },
  { name: "slide: the last ramp and over the pool", query: "level=slide", moves: [
    { call: ["slide.place", 1240, 0], seconds: 1.5 }, { tap: "Space", seconds: 1 }, { hold: ["ArrowRight"], seconds: 3 },
  ] },
  { name: "pool: splash in, pull the red plug and paddle about", query: "level=pool", moves: [
    { seconds: 2 }, { call: ["pool.place", -17, 3, 90], seconds: 2 }, { hold: ["ArrowRight"], seconds: 2 }, { hold: ["ArrowUp"], tap: "Space", seconds: 2 },
  ] },
  { name: "pool: wind up on the slingshot and let go", query: "level=pool", moves: [
    { call: ["pool.place", 8, 8, 0], seconds: 5 }, { tap: "Space", seconds: 3 },
  ] },
  { name: "pool: whirl the ducklings", query: "level=pool", moves: [
    { call: ["pool.place", -18, -9, 0], seconds: 1 }, { hold: ["ArrowRight"], seconds: 2 }, { hold: ["ArrowUp"], seconds: 2 },
  ] },
  { name: "pool: down the blue plughole and out", query: "level=pool", moves: [
    { call: ["pool.place", 18, -10, 0], seconds: 8 }, { tap: "Space", seconds: 4 }, { tap: "Space", seconds: 2 },
  ] },
  { name: "pool: pull the giant plug", query: "level=pool", moves: [
    { call: ["pool.unchain"], seconds: 0.1 }, { call: ["pool.place", 1.5, -5.5, 0], seconds: 6 }, { hold: ["ArrowLeft"], seconds: 2 },
  ] },
  { name: "bath: home from the pool", query: "level=bath&from=pool", moves: [{ seconds: 6 }, { hold: ["ArrowLeft"], seconds: 2 }] },
  // The menu and the notes: where they sit and how they're drawn, on a wide and on a phone-sized window
  // (the card is up from about 7 to 12 seconds after the last ramp, until the whirlpool takes over)
  { name: "slide: the card at the end", query: "level=slide", moves: [
    { call: ["slide.place", 1240, 0], seconds: 1.5 }, { tap: "Space", seconds: 1 }, { seconds: 8 }, { resize: PHONE, seconds: 0.5 },
  ] },
  { name: "level menu", query: "level=kitchen", moves: [
    { seconds: 0.5 }, { tap: "KeyM", seconds: 0.1 }, { hold: ["ArrowRight"], seconds: 0.1 }, { resize: PHONE, seconds: 0.1 }, { tap: "KeyM", seconds: 0.5 },
  ] },
  ...["pipes", "kitchen", "garden", "slide", "pool"].map((level) => ({ name: `${level}: notes on a phone`, query: `level=${level}`, viewport: PHONE, moves: [{ seconds: 1 }] })),
  { name: "pose sheet", query: "view=poses", moves: [{ seconds: 0.1 }] },
];

const sh = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: ["ignore", "pipe", "inherit"] }).toString();

/** Build `src` (a checkout) into `dist`. */
function build(src, dist) {
  sh("npx", ["vite", "build", "--logLevel", "error", "--outDir", dist, "--emptyOutDir"], src);
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".glb": "model/gltf-binary", ".png": "image/png", ".json": "application/json", ".svg": "image/svg+xml", ".wasm": "application/wasm" };
function serve(dir) {
  const server = createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const file = join(dir, p);
    if (!file.startsWith(dir) || !existsSync(file)) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

/** Run jobs at most `limit` at a time (software WebGL is CPU-bound). */
async function pool(jobs, limit) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: limit }, async () => {
    while (next < jobs.length) { const i = next++; results[i] = await jobs[i](); }
  }));
  return results;
}

/** Play one session against one build, recording the state through it and a picture per checkpoint. */
async function play(browser, url, s) {
  const page = await browser.newPage({ viewport: s.viewport ?? { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${url}/?test${s.query ? "&" + s.query : ""}`);
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 60_000 });
  // The notes' own animations run on the real clock, not the game's: without them, every run draws the same
  await page.addStyleTag({ content: "* { transition: none !important; animation: none !important; }" });
  const extra = () => page.evaluate(() => {
    const g = window.__game;
    const pick = (f) => { try { return f(); } catch { return undefined; } };
    return {
      camera: pick(() => g.camera?.()), model: pick(() => g.modelHeading?.()),
      pipes: pick(() => g.pipes.camera() && { camera: g.pipes.camera(), water: g.pipes.water(), wind: g.pipes.wind(), light: g.pipes.whiteout() }),
      text: document.body.innerText, // the to-do lists and notes drawn over the picture
    };
  });
  /** How each note, button and card in sight is drawn over the picture: its words, its place and its style. */
  const layout = () => page.evaluate(async () => {
    // (the level menu loads its pictures when it opens)
    await Promise.all([...document.images].filter((img) => img.checkVisibility()).map((img) => img.decode()));
    const STYLE = ["color", "backgroundColor", "borderRadius", "padding", "font", "textAlign", "textShadow", "textDecorationLine", "boxShadow", "borderTopWidth", "transform"];
    const out = [];
    for (const el of document.body.querySelectorAll("*")) {
      if (/^(CANVAS|SCRIPT|STYLE)$/.test(el.tagName) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const css = getComputedStyle(el), words = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join("").trim();
      // (a plain wrapper draws nothing of its own)
      if (!words && css.backgroundColor === "rgba(0, 0, 0, 0)" && css.borderTopWidth === "0px" && el.tagName !== "IMG") continue;
      const box = el.getBoundingClientRect();
      let opacity = 1;
      for (let e = el; e; e = e.parentElement) opacity *= Number(getComputedStyle(e).opacity);
      out.push({ words, place: [box.x, box.y, box.width, box.height].map((n) => Math.round(n * 10) / 10), opacity: Math.round(opacity * 1000) / 1000, ...Object.fromEntries(STYLE.map((k) => [k, css[k]])) });
    }
    return out;
  });
  const frames = [await page.evaluate(() => window.__game.step(0))];
  const shots = [], notes = [], pages = [];
  for (const m of s.moves) {
    if (m.resize) {
      await page.setViewportSize(m.resize);
      // The page hears about its new size a little later: step only once the picture has it
      await page.waitForFunction(({ width, height }) => {
        const c = document.querySelector("canvas");
        return c.width === width && c.height === height;
      }, m.resize);
    }
    if (m.call) await page.evaluate(([path, ...args]) => {
      const keys = path.split("."), name = keys.pop();
      keys.reduce((o, k) => o[k], window.__game)[name](...args);
    }, m.call);
    for (const k of m.hold ?? []) await page.keyboard.down(k);
    if (m.tap) await page.keyboard.press(m.tap);
    if (m.click) await page.mouse.click(480, 270);
    const n = Math.round(m.seconds * 60);
    // Step and grab the picture in one go: the canvas is only readable right after it is drawn
    const res = await page.evaluate(([n, every]) => {
      const out = [];
      for (let left = n; left > 0; left -= every) {
        // Unseeded random numbers (where the pipes' foam comes back) go by the game's clock, not by how many were
        // drawn before: three.js draws some for every object it makes, so a refactor may change how many.
        const luck = (window.__game.frame * 0.6180339887) % 1;
        Math.random = () => luck;
        // (only the last frame needs drawing: drawing is the slow part, and only its picture is compared)
        out.push(window.__game.step(Math.min(every, left), undefined, left <= every));
      }
      if (!n) out.push(window.__game.step(0));
      return { out, shot: document.querySelector("canvas").toDataURL("image/png") };
    }, [n, SAMPLE_EVERY]);
    frames.push(...res.out, await extra());
    shots.push(Buffer.from(res.shot.slice(res.shot.indexOf(",") + 1), "base64"));
    notes.push(await layout());
    if (notesMayDiffer) pages.push(await page.screenshot());
    for (const k of m.hold ?? []) await page.keyboard.up(k);
  }
  await page.close();
  return { name: s.name, frames, shots, notes, pages, errors };
}

/** First difference between two JSON-like values, as a path and both values, or null when equal. */
function diff(a, b, path = "") {
  if (typeof a === "number" && typeof b === "number") {
    if (a === b || (Number.isNaN(a) && Number.isNaN(b))) return null;
    return Math.abs(a - b) <= TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b)) ? null : { path, a, b };
  }
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      const d = diff(a[k], b[k], `${path}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return a === b ? null : { path, a, b };
}

const tmp = mkdtempSync(join(tmpdir(), "same-behaviour-"));
const worktree = join(tmp, "base");
let servers = [];
let browser;
try {
  console.log(`Building ${base} and the working tree...`);
  sh("git", ["worktree", "add", "--detach", "--quiet", worktree, base], root);
  const sameDeps = readFileSync(join(worktree, "package-lock.json"), "utf8") === readFileSync(join(root, "package-lock.json"), "utf8");
  if (sameDeps) symlinkSync(join(root, "node_modules"), join(worktree, "node_modules"), "dir");
  else sh("npm", ["ci", "--silent"], worktree);
  build(worktree, join(tmp, "dist-base"));
  build(root, join(tmp, "dist-head"));
  servers = [await serve(join(tmp, "dist-base")), await serve(join(tmp, "dist-head"))];
  const [baseUrl, headUrl] = servers.map((s) => `http://127.0.0.1:${s.address().port}`);

  browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  console.log(`Playing ${SESSIONS.length} sessions on each build...`);
  const runs = await pool([baseUrl, headUrl].flatMap((url) => SESSIONS.map((s) => () => play(browser, url, s))), Math.max(2, cpus().length));
  const before = runs.slice(0, SESSIONS.length), after = runs.slice(SESSIONS.length);

  const problems = [], moved = [];
  let frameCount = 0, shotCount = 0;
  for (let i = 0; i < SESSIONS.length; i++) {
    const a = before[i], b = after[i];
    frameCount += a.frames.length; shotCount += a.shots.length;
    if (a.frames.length !== b.frames.length) problems.push(`${a.name}: ${a.frames.length} vs ${b.frames.length} recorded frames`);
    else for (let f = 0; f < a.frames.length; f++) {
      const d = diff(a.frames[f], b.frames[f]);
      if (d) { problems.push(`${a.name}: state differs at sample ${f}: ${d.path} was ${JSON.stringify(d.a)}, now ${JSON.stringify(d.b)}`); break; }
    }
    for (let c = 0; c < a.shots.length; c++) {
      if (!a.shots[c].equals(b.shots[c])) {
        mkdirSync(outDir, { recursive: true });
        const stem = join(outDir, `${a.name.replace(/\W+/g, "-")}-${c}`);
        writeFileSync(`${stem}-before.png`, a.shots[c]);
        writeFileSync(`${stem}-after.png`, b.shots[c]);
        problems.push(`${a.name}: picture differs at checkpoint ${c} (saved ${stem}-{before,after}.png)`);
        break;
      }
    }
    for (let c = 0; c < a.notes.length; c++) {
      const d = diff(a.notes[c], b.notes[c]);
      if (!d) continue;
      let saved = "";
      if (notesMayDiffer) {
        mkdirSync(outDir, { recursive: true });
        const stem = join(outDir, `${a.name.replace(/\W+/g, "-")}-${c}-notes`);
        writeFileSync(`${stem}-before.png`, a.pages[c]);
        writeFileSync(`${stem}-after.png`, b.pages[c]);
        saved = ` (saved ${stem}-{before,after}.png)`;
      }
      (notesMayDiffer ? moved : problems).push(`${a.name}: notes drawn differently at checkpoint ${c}: ${d.path} was ${JSON.stringify(d.a)}, now ${JSON.stringify(d.b)}${saved}`);
      if (!notesMayDiffer) break; // (otherwise each one is saved, to look at)
    }
    const fresh = b.errors.filter((e) => !a.errors.includes(e));
    if (fresh.length || b.errors.length !== a.errors.length) problems.push(`${a.name}: console errors changed: ${(fresh.length ? fresh : b.errors).join(" | ")}`);
  }

  if (problems.length) {
    console.log(`DIFFERENT from ${base}:`);
    for (const p of problems) console.log(`  - ${p}`);
    process.exitCode = 1;
  } else {
    for (const m of moved) console.log(`  - ${m}`);
    console.log(`SAME ${moved.length ? "except the notes, " : ""}as ${base}: ${SESSIONS.length} sessions, ${frameCount} state samples and ${shotCount} pictures match.`);
  }
} finally {
  await browser?.close();
  for (const s of servers) s.close();
  try { sh("git", ["worktree", "remove", "--force", worktree], root); } catch {}
  rmSync(tmp, { recursive: true, force: true });
}
