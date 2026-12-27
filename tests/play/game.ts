/**
 * Helpers for the play tests: open the game in test mode, drive it with real key presses on a
 * fixed timestep, and (with PLAYTEST_VIDEO=1) record what happened as an MP4.
 */
import { test as base, expect, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export interface State {
  x: number; y: number; vx: number; vy: number; speed: number;
  heading: number; squeak: number; paddle: number; bump: number; turnRate: number; still: boolean; surfing: boolean; pitch: number; height: number; t: number;
  /** Big wave under the duck (units), the duck's tilt along it (degrees), and the water's flow there (units/s). */
  wave: number; wavePitch: number; waveRoll: number; flowX: number; flowY: number;
  /** Ripples under the hull the duck is following (units): rise, and slope along the beak and to the left. */
  ripple: { height: number; along: number; side: number }; keys: string[]; frame: number;
}
export interface CameraView { focusX: number; focusY: number; leadX: number; leadY: number; duckScreenX: number; duckScreenY: number }
export interface Bounds { minX: number; maxX: number; minY: number; maxY: number; z: number }

export const VIDEO_DIR = "playtest-output/videos";
const FPS = 30;
const FRAMES_PER_SHOT = 60 / FPS;
/** Longest clip kept, in seconds of game time. Longer runs (the soak test) are trimmed. */
const MAX_CLIP_SECONDS = 20;

/** One step of a script: hold these keys for this many seconds of game time. */
export interface Move { hold?: string[]; seconds: number; tap?: string; click?: boolean }

/** One NPC as the game reports it (see __game.npcs in src/main.ts). Angles in degrees, positions in Blender units. */
export interface NpcState { name: string; clip?: string; clips: string[]; walkSpeed: number; yaw: number; pitch: number; headTurn: number; x: number; y: number; turn: number }

export class Game {
  private frames = 0;
  private shotDir?: string;
  /** What each filmed frame sounded like, for the clip's soundtrack. */
  private readonly tape: unknown[] = [];

  constructor(readonly page: Page, private readonly info: TestInfo, readonly recording: boolean) {
    if (recording) this.shotDir = mkdtempSync(join(tmpdir(), "duck-clip-"));
  }

  state(): Promise<State> { return this.page.evaluate(() => (window as any).__game.state()); }
  bounds(): Promise<Bounds> { return this.page.evaluate(() => (window as any).__game.bounds); }
  edgePad(): Promise<number> { return this.page.evaluate(() => (window as any).__game.edgePad); }
  modelHeading(): Promise<number> { return this.page.evaluate(() => (window as any).__game.modelHeading()); }
  camera(): Promise<CameraView> { return this.page.evaluate(() => (window as any).__game.camera()); }
  /** Largest wave height anywhere in the tub (simulation units; 0 = flat calm). */
  waterPeak(): Promise<number> { return this.page.evaluate(() => (window as any).__game.waterPeak()); }
  npcs(): Promise<NpcState[]> { return this.page.evaluate(() => (window as any).__game.npcs()); }
  npc(name: string): Promise<NpcState> { return this.npcs().then((all) => all.find((n) => n.name === name)!); }
  /** Tallest big wave anywhere in the tub (units; 0 = calm). */
  wavePeak(): Promise<number> { return this.page.evaluate(() => (window as any).__game.wavePeak()); }
  /** Raise a hump of water at (x, y): `along` units long at `angle` degrees, `across` wide. */
  splash(x: number, y: number, height: number, along?: number, across?: number, angle?: number): Promise<State> {
    return this.page.evaluate(([x, y, h, a, c, d]) => (window as any).__game.splash(x, y, h, a, c, d), [x, y, height, along, across, angle] as const);
  }
  /** The arrow keys (one or two) that paddle closest to a direction in the tub (Blender xy). */
  async keysToward(dx: number, dy: number): Promise<string[]> {
    const f = await this.forward(); // screen-up, in the tub
    const sx = dx * f.y - dy * f.x, sy = dx * f.x + dy * f.y; // the direction on screen
    const l = Math.hypot(sx, sy);
    const keys: string[] = [];
    if (sx / l > 0.38) keys.push("ArrowRight");
    if (sx / l < -0.38) keys.push("ArrowLeft");
    if (sy / l > 0.38) keys.push("ArrowUp");
    if (sy / l < -0.38) keys.push("ArrowDown");
    return keys;
  }
  forward(): Promise<{ x: number; y: number }> { return this.page.evaluate(() => (window as any).__game.forward); }
  teleport(x: number, y: number, heading?: number): Promise<State> {
    return this.page.evaluate(([x, y, h]) => (window as any).__game.teleport(x, y, h), [x, y, heading] as const);
  }

  /**
   * A quick finger tap: down and up in one go. Sent together because the game times taps with the
   * events' real timestamps, and two separate round trips can take over the tap limit on a busy machine.
   */
  tapFinger(id: number, x: number, y: number) {
    return this.page.evaluate(([id, x, y]) => {
      const target = document.elementFromPoint(x, y) ?? document.body;
      for (const type of ["pointerdown", "pointerup"]) {
        target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: y, bubbles: true, isPrimary: id === 1 }));
      }
    }, [id, x, y] as const);
  }

  /** Send a touch pointer event to the page, as a finger would (Playwright's touchscreen can only tap). */
  finger(type: "pointerdown" | "pointermove" | "pointerup", id: number, x: number, y: number) {
    return this.page.evaluate(([type, id, x, y]) => {
      const target = document.elementFromPoint(x as number, y as number) ?? document.body;
      target.dispatchEvent(new PointerEvent(type as string, {
        pointerId: id as number, pointerType: "touch", clientX: x as number, clientY: y as number, bubbles: true, isPrimary: id === 1,
      }));
    }, [type, id, x, y] as const);
  }

  /**
   * A quick touch tap: down and up in one page call, so the gap between them is milliseconds of
   * real time. (Two separate calls can take longer than the tap window on a slow CI machine.)
   */
  tapFinger(id: number, x: number, y: number) {
    return this.page.evaluate(([id, x, y]) => {
      const target = document.elementFromPoint(x, y) ?? document.body;
      for (const type of ["pointerdown", "pointerup"]) {
        target.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: "touch", clientX: x, clientY: y, bubbles: true, isPrimary: id === 1 }));
      }
    }, [id, x, y] as const);
  }

  /**
   * Advance the game. When recording, keeps a video frame every 1/30 s of game time.
   * `draw: false` skips drawing the last frame, for long runs that only check the duck's state.
   */
  async step(frames: number, dt?: number, draw = true): Promise<State> {
    let s: State | undefined;
    // Film in batches inside the page: one round trip per second of game time, not per frame
    while (dt === undefined && this.capturing && frames > 0) {
      const n = Math.min(frames, 60, (MAX_CLIP_SECONDS * FPS - this.frames) * FRAMES_PER_SHOT);
      const res = await this.page.evaluate(([n, every]) => (window as any).__game.film(n, every), [n, FRAMES_PER_SHOT] as const);
      for (const url of res.shots as string[]) {
        writeFileSync(join(this.shotDir!, `${String(this.frames++).padStart(5, "0")}.jpg`), Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
      }
      this.tape.push(...res.tape);
      s = res.state;
      frames -= n;
    }
    if (frames > 0 || !s) s = await this.page.evaluate(([n, d, w]) => (window as any).__game.step(n, d, w), [frames, dt, draw] as const);
    return s!;
  }

  seconds(s: number, draw = true) { return this.step(Math.round(s * 60), undefined, draw); }

  /** Run a little script of held keys and taps. */
  async play(moves: Move[], { draw = true } = {}): Promise<State> {
    let s = await this.state();
    for (const m of moves) {
      for (const k of m.hold ?? []) await this.page.keyboard.down(k);
      if (m.tap) await this.page.keyboard.press(m.tap);
      if (m.click) await this.page.mouse.click(480, 270);
      s = await this.seconds(m.seconds, draw);
      for (const k of m.hold ?? []) await this.page.keyboard.up(k);
    }
    return s;
  }

  private get capturing() { return !!this.shotDir && this.frames < MAX_CLIP_SECONDS * FPS; }

  /** Stitch captured frames into an MP4 named after the test. */
  async finish() {
    if (!this.shotDir) return;
    try {
      if (this.frames < 2) return;
      mkdirSync(VIDEO_DIR, { recursive: true });
      const name = this.info.titlePath.slice(1).join(" - ").replace(/[^\w -]+/g, "").replace(/\s+/g, "-").toLowerCase();
      const out = join(VIDEO_DIR, `${name}.mp4`);
      await this.page.waitForFunction(() => !!(window as any).__game, null, { timeout: 60_000 }); // (the clip may end as the next level loads)
      const wav = join(this.shotDir, "sound.wav"), sound = await this.page.evaluate((tape) => (window as any).__game.soundtrack(tape), this.tape) as string;
      writeFileSync(wav, Buffer.from(sound.slice(sound.indexOf(",") + 1), "base64"));
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(FPS), "-i", join(this.shotDir, "%05d.jpg"), "-i", wav, "-c:a", "aac", "-b:a", "128k", "-shortest",
        "-vf", "pad=ceil(iw/2)*2:ceil(ih/2)*2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-movflags", "+faststart", out]);
      writeFileSync(out.replace(/\.mp4$/, ".json"), JSON.stringify({
        title: this.info.titlePath.slice(1).join(" › "), status: this.info.status, seconds: this.frames / FPS,
      }));
    } finally {
      rmSync(this.shotDir, { recursive: true, force: true });
    }
  }
}

export const test = base.extend<{ game: Game; query: string; ripples: boolean }>({
  query: ["", { option: true }],
  /**
   * Run the water's ripple simulation? Off by default: in software WebGL it costs seconds per test,
   * and most tests only check the duck. Tests that look at the water (water, showcase clips,
   * approved pictures) turn it on.
   */
  ripples: [false, { option: true }],
  game: async ({ page, query, ripples }, use, info) => {
    if (!ripples) query = [query, "water=flat"].filter(Boolean).join("&");
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`/?test${query ? "&" + query : ""}`);
    await page.waitForFunction(() => (window as any).__ready === true, null, { timeout: 60_000 });
    const game = new Game(page, info, process.env.PLAYTEST_VIDEO === "1");
    await use(game);
    await game.finish();
    expect(errors, "console errors while playing").toEqual([]);
  },
});

export { expect };

/** Is the duck inside the water, keeping the usual gap from the sides? */
export function expectInsideTub(s: State, b: Bounds, pad: number) {
  const eps = 1e-6;
  expect(Number.isFinite(s.x) && Number.isFinite(s.y), `finite position ${s.x}, ${s.y}`).toBe(true);
  expect(s.x).toBeGreaterThanOrEqual(b.minX + pad - eps);
  expect(s.x).toBeLessThanOrEqual(b.maxX - pad + eps);
  expect(s.y).toBeGreaterThanOrEqual(b.minY + pad - eps);
  expect(s.y).toBeLessThanOrEqual(b.maxY - pad + eps);
}

/** Seeded random numbers, so a "random" play session is the same every run. */
export function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
