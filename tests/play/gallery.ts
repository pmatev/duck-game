/** After a run, write playtest-output/index.html: every recorded clip on one page. */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VIDEO_DIR } from "./game";

export default function gallery() {
  if (!existsSync(VIDEO_DIR)) return;
  const clips = readdirSync(VIDEO_DIR).filter((f) => f.endsWith(".mp4")).sort((a, b) =>
    Number(b.startsWith("showcase")) - Number(a.startsWith("showcase")) || a.localeCompare(b));
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const cards = clips.map((f) => {
    const metaPath = join(VIDEO_DIR, f.replace(/\.mp4$/, ".json"));
    const meta = existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, "utf8")) : { title: f, status: "?" };
    const ok = meta.status === "passed";
    return `<figure><video src="videos/${esc(f)}" controls loop muted preload="metadata"></video>
<figcaption><b class="${ok ? "ok" : "bad"}">${ok ? "passed" : esc(String(meta.status))}</b> ${esc(meta.title)}</figcaption></figure>`;
  });
  writeFileSync(join(VIDEO_DIR, "..", "index.html"), `<!doctype html><meta charset="utf-8"><title>Duck play test videos</title>
<style>body{font:15px system-ui;background:#f3e6d6;margin:24px}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(420px,1fr));gap:20px}
figure{margin:0;background:#fff;border-radius:10px;padding:10px}video{width:100%;border-radius:6px}.ok{color:#2a7a2a}.bad{color:#b00}</style>
<h1>Duck play test videos</h1><p>${clips.length} clips, ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC</p><main>${cards.join("\n")}</main>`);
}
