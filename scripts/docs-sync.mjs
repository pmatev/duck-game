// Keeps the generated parts of docs/ and art/ in step with the code: tuning tables, the asset
// inventory and the screenshots. Hand-written prose around them is left alone.
//
//   node scripts/docs-sync.mjs           rewrite whatever is out of date
//   node scripts/docs-sync.mjs --check   change nothing; exit 1 and list what is out of date
//
// Generated blocks sit between <!-- sync:NAME --> and <!-- /sync:NAME --> markers. Screenshots are
// only replaced when more than SHOT_THRESHOLD of their pixels really changed, so software-rendering
// noise doesn't produce a new image every night. The nightly docs sync (docs/docs-sync.md) runs this.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "vite";

const { chromium } = createRequire(import.meta.url)("playwright");
const CHECK = process.argv.includes("--check");
const SHOT_THRESHOLD = 0.005;
const SHOTS = [
  { file: "docs/screenshots/bathroom.png", query: "", width: 1600, height: 900 },
  { file: "docs/screenshots/pose-sheet.png", query: "view=poses", width: 1600, height: 900 },
];
const stale = [];

const server = await createServer({ server: { port: 5198, strictPort: false }, logLevel: "error" });
await server.listen();
try {
  const load = (path) => server.ssrLoadModule(path);
  const [sim, float, ripples, camera, input, bathroom] = await Promise.all(
    ["/src/sim.ts", "/src/float.ts", "/src/ripples.ts", "/src/camera.ts", "/src/input.ts", "/src/bathroom.ts"].map(load),
  );
  syncBlocks("docs/gameplay.md", { tuning: tuningTables({ sim, float, ripples, camera, input, bathroom }) });
  syncBlocks("art/README.md", { inventory: inventory() });
  await syncShots(server.resolvedUrls.local[0]);
} finally {
  await server.close();
}

if (stale.length === 0) console.log("docs-sync: everything is up to date");
else console.log(`docs-sync: ${CHECK ? "out of date" : "updated"}:\n  ${stale.join("\n  ")}`);
process.exit(CHECK && stale.length ? 1 : 0);

// ---------------------------------------------------------------------------------------------

function syncBlocks(file, blocks) {
  const before = readFileSync(file, "utf8");
  let text = before;
  for (const [name, body] of Object.entries(blocks)) {
    const re = new RegExp(`(<!-- sync:${name} -->\\n)[\\s\\S]*?(<!-- /sync:${name} -->)`);
    if (!re.test(text)) throw new Error(`${file} has no <!-- sync:${name} --> block`);
    text = text.replace(re, (_, open, close) => `${open}${body.trimEnd()}\n${close}`);
  }
  if (text !== before) {
    stale.push(file);
    if (!CHECK) writeFileSync(file, text);
  }
}

function table(head, rows) {
  const esc = (c) => String(c).replace(/\|/g, "\\|");
  return [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.map(esc).join(" | ")} |`)].join("\n");
}

function num(v) { return typeof v === "number" ? +v.toFixed(4) : v; }

/** One table per tuning object, read straight from src/. */
function tuningTables({ sim, float, ripples, camera, input, bathroom }) {
  const groups = [
    ["Paddling (`TUNING`, src/sim.ts)", sim.TUNING],
    ["Paddling limits (src/sim.ts)", { MAX_DT: sim.MAX_DT, STICK_DEAD_ZONE: sim.STICK_DEAD_ZONE, STOP_SPEED: sim.STOP_SPEED, EDGE_PAD: sim.EDGE_PAD }],
    ["Bob and pitch (`FLOAT`, src/float.ts)", float.FLOAT],
    ["Water, wake and foam (`WATER`, src/ripples.ts)", ripples.WATER],
    ["Follow camera (`FOLLOW`, src/camera.ts)", { ...camera.FOLLOW, CAMERA_DISTANCE: camera.CAMERA_DISTANCE }],
    ["Touch (`TOUCH`, src/input.ts)", input.TOUCH],
    ["Scale (src/bathroom.ts, 1 unit = 1/M metres)", { M: bathroom.M, ...bathroom.TUB }],
  ];
  return groups.map(([title, obj]) => `**${title}**\n\n${table(["Name", "Value"], Object.entries(obj).map(([k, v]) => [`\`${k}\``, num(v)]))}`).join("\n\n");
}

/** Every art script, render and game model, with what can be read from the file itself. */
function inventory() {
  const lastChanged = (f) => {
    try { return execFileSync("git", ["log", "-1", "--format=%ad", "--date=short", "--", f], { encoding: "utf8" }).trim() || "uncommitted"; }
    catch { return "?"; }
  };
  const kb = (f) => `${Math.round(statSync(f).size / 1024)} KB`;
  const files = (dir, ext) => (existsSync(dir) ? readdirSync(dir).filter((f) => ext.some((e) => f.endsWith(e))).sort().map((f) => join(dir, f)) : []);

  const pointers = files("art/renders", [".png", ".blend"]).filter((f) => readFileSync(f).subarray(0, 24).toString() === "version https://git-lfs");
  if (pointers.length) throw new Error(`Git LFS files aren't downloaded (${pointers.join(", ")}). Run git lfs pull first.`);
  const scripts = files("art/scenes", [".py"]).map((f) => [`\`${f}\``, pyDoc(f), lastChanged(f)]);
  const renders = files("art/renders", [".png", ".blend"]).map((f) => [`\`${f}\``, f.endsWith(".png") ? pngSize(f) : "Blender scene", kb(f), lastChanged(f)]);
  const models = files("public/models", [".glb"]).map((f) => [`\`${f}\``, glbSummary(f), kb(f), lastChanged(f)]);
  return [
    "**Blender scripts** (`art/scenes/`)", "", table(["File", "What it does", "Last changed"], scripts), "",
    "**Reference renders and scenes** (`art/renders/`, Git LFS)", "", table(["File", "Size", "File size", "Last changed"], renders), "",
    "**Game models** (`public/models/`)", "", table(["File", "Contents", "File size", "Last changed"], models),
  ].join("\n");
}

function pyDoc(f) {
  const m = readFileSync(f, "utf8").match(/^(?:\s*#.*\n|\s*\n)*\s*"""([^\n]*)/);
  return m ? m[1].trim().replace(/\.$/, "") : "";
}

function pngSize(f) {
  const b = readFileSync(f);
  if (b.toString("ascii", 1, 4) !== "PNG") return "not a PNG";
  return `${b.readUInt32BE(16)} x ${b.readUInt32BE(20)} px`;
}

function glbSummary(f) {
  const b = readFileSync(f);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error(`${f} is not a glb (a Git LFS pointer? run git lfs pull)`);
  const json = JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
  const prims = (json.meshes ?? []).flatMap((m) => m.primitives);
  const verts = prims.reduce((s, p) => s + (json.accessors[p.attributes.POSITION]?.count ?? 0), 0);
  const tris = prims.reduce((s, p) => s + (p.indices !== undefined ? json.accessors[p.indices].count / 3 : 0), 0);
  const joints = (json.skins ?? []).flatMap((s) => s.joints.map((j) => json.nodes[j].name));
  const mats = (json.materials ?? []).map((m) => m.name);
  return [
    `${json.meshes?.length ?? 0} meshes, ${verts} vertices, ${tris} triangles`,
    joints.length ? `${joints.length} bones (${joints.join(", ")})` : "no skeleton",
    mats.length ? `materials: ${mats.join(", ")}` : "no materials",
    `${json.animations?.length ?? 0} animations`,
  ].join("; ");
}

/** Shoot each view in test mode (time frozen, one fixed step) and keep the old file unless it really changed. */
async function syncShots(url) {
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  try {
    for (const shot of SHOTS) {
      const page = await browser.newPage({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: 1 });
      await page.goto(`${url}?test${shot.query ? "&" + shot.query : ""}`);
      await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 });
      await page.evaluate(() => window.__game.step(1));
      await page.addStyleTag({ content: "#hint { display: none !important; }" });
      const png = await page.locator("canvas").screenshot();
      const changed = existsSync(shot.file) ? await diffRatio(page, readFileSync(shot.file), png) : 1;
      if (changed > SHOT_THRESHOLD) {
        stale.push(`${shot.file} (${(changed * 100).toFixed(1)}% of pixels changed)`);
        if (!CHECK) writeFileSync(shot.file, png);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}

/** Share of pixels that differ noticeably between two PNGs, decoded in the browser so no image library is needed. */
async function diffRatio(page, a, b) {
  return page.evaluate(async ([a64, b64]) => {
    const decode = async (s) => {
      const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob());
      const c = new OffscreenCanvas(img.width, img.height);
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, img.width, img.height);
    };
    const [x, y] = await Promise.all([decode(a64), decode(b64)]);
    if (x.width !== y.width || x.height !== y.height) return 1;
    let diff = 0;
    for (let i = 0; i < x.data.length; i += 4) {
      const d = Math.abs(x.data[i] - y.data[i]) + Math.abs(x.data[i + 1] - y.data[i + 1]) + Math.abs(x.data[i + 2] - y.data[i + 2]);
      if (d > 24) diff++;
    }
    return diff / (x.width * x.height);
  }, [a.toString("base64"), b.toString("base64")]);
}
