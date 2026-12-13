// The rigged, animated NPCs (art/scenes/npc_rig.py, src/cast.ts).
import { test, expect } from "./game";

test.describe("NPC clips", () => {
  test.use({ query: "view=cast" });
  test("every character loads with its rig and clips, and the walkers know their walking speed", async ({ game }) => {
    await game.step(1);
    const npcs = await game.npcs();
    const clips = Object.fromEntries(npcs.map((n) => [n.name, [...n.clips].sort()]));
    expect(clips).toEqual({
      bubbles: ["swim"], duchess: ["idle", "notice"], biscuit: ["idle", "notice", "walk"],
      pip: ["idle", "notice", "walk"], grandma: ["idle", "notice", "walk"], dad: ["idle", "notice", "walk"],
    });
    for (const n of npcs) {
      expect(n.clip, n.name).toBe(n.name === "bubbles" ? "swim" : "idle");
      // Game units (10 per metre) per second: walking pace, from a shuffle (Grandma) to a trot (Biscuit)
      if (n.clips.includes("walk")) expect(n.walkSpeed, n.name).toBeGreaterThan(2);
      if (n.clips.includes("walk")) expect(n.walkSpeed, n.name).toBeLessThan(20);
    }
  });

  test("the idle clips actually move the characters", async ({ game, page }) => {
    await game.step(1);
    const a = await page.locator("canvas").screenshot();
    await game.seconds(1);
    const b = await page.locator("canvas").screenshot();
    expect(a.equals(b)).toBe(false);
  });
});

test.describe("held drawings", () => {
  test.use({ query: "view=cast&anim=twos" });
  test("on twos, the pose only changes 12 times a second", async ({ game, page }) => {
    // 15 frames at 60 Hz is a quarter of a second: three new drawings, not fifteen
    let last = await page.locator("canvas").screenshot();
    let changes = 0;
    for (let i = 0; i < 15; i++) {
      await game.step(1);
      const shot = await page.locator("canvas").screenshot();
      if (!shot.equals(last)) changes++;
      last = shot;
    }
    expect(changes).toBeGreaterThanOrEqual(2);
    expect(changes).toBeLessThanOrEqual(4);
});
});

test.describe("NPCs watching the duck", () => {
  test.use({ query: "cast&zoom=3" });
  test("heads follow the duck round the tub", async ({ game }) => {
    const b = await game.bounds();
    await game.teleport(b.minX + 1, 0);
    await game.seconds(1);
    const left = await game.npc("biscuit");
    await game.teleport(b.maxX - 1, 0);
    await game.seconds(1);
    const right = await game.npc("biscuit");
    // Biscuit stands at the right-hand end facing the tub, so the duck swings from one side of his view to the other
    expect(Math.abs(left.yaw - right.yaw)).toBeGreaterThan(15);
    for (const n of await game.npcs()) expect(Math.abs(n.yaw), n.name).toBeLessThanOrEqual(70);
  });

  test("a squeak makes everyone look up with a start, then they settle back to idle", async ({ game }) => {
    await game.seconds(0.3);
    for (const n of await game.npcs()) expect(n.clip).toBe("idle");
    await game.play([{ tap: "Space", seconds: 0.3 }]);
    for (const n of await game.npcs()) expect(n.clip, n.name).toBe("notice");
    await game.seconds(2.5);
    for (const n of await game.npcs()) expect(n.clip, n.name).toBe("idle");
  });
});

test.describe("NPCs reacting to a squeak", () => {
  test.use({ query: "cast&zoom=3" });
  test("heads stay on: no spinning while they watch the duck through the notice clip", async ({ game }) => {
    // A held pose in a clip used to let the head-turn build up frame after frame until heads spun round
    await game.seconds(1);
    await game.play([{ tap: "Space", seconds: 0.1 }]);
    let worst = 0;
    for (let i = 0; i < 40; i++) {
      const all = await game.step(6, undefined).then(() => game.npcs());
      for (const n of all) worst = Math.max(worst, n.headTurn);
    }
    expect(worst).toBeLessThan(75);
  });
});

test.describe("walk cycles", () => {
  test.use({ query: "view=walks" });
  test("the walkers go round their circles, facing the way they walk", async ({ game }) => {
    await game.step(1);
    const a = await game.npcs();
    await game.seconds(0.1);
    const b = await game.npcs();
    for (let i = 0; i < a.length; i++) {
      expect(b[i].clip).toBe("walk");
      const dx = b[i].x - a[i].x, dy = b[i].y - a[i].y;
      const moved = Math.hypot(dx, dy);
      expect(moved, a[i].name).toBeGreaterThan(0.9 * 0.1 * a[i].walkSpeed);
      // Facing (Blender xy) from the turn: 0 faces -y; compare with the direction of travel
      const t = (b[i].turn * Math.PI) / 180;
      const facing = { x: Math.sin(t), y: -Math.cos(t) };
      expect((facing.x * dx + facing.y * dy) / moved, a[i].name).toBeGreaterThan(0.9);
    }
  });
});

test.describe("loading the family", () => {
  test.use({ query: "cast&zoom=3" });
  test("the models download compressed and the loading message gives way to the controls", async ({ game, page }) => {
    // Phones on mobile data showed a blank screen while 10 MB of models loaded; compressed they are about 1.3 MB
    await game.step(1);
    const files = await page.evaluate(() => performance.getEntriesByType("resource")
      .filter((e) => e.name.includes("/models/npcs/"))
      .map((e) => (e as PerformanceResourceTiming).decodedBodySize));
    expect(files).toHaveLength(6);
    const bytes = files.reduce((a, b) => a + b, 0);
    expect(bytes).toBeGreaterThan(500_000);
    expect(bytes).toBeLessThan(2_500_000);
    await expect(page.locator("#hint")).not.toHaveText("Loading…");
  });
});
