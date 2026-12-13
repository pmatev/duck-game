import { describe, expect, it } from "vitest";
import { pipesLayout } from "../../src/pipesLayout";
import saved from "../../art/layouts/pipes.json?raw";

describe("pipes art layout", () => {
  it("art/layouts/pipes.json matches the gameplay numbers (refresh: UPDATE_LAYOUT=1, then npm run export:pipes)", async () => {
    const now = JSON.stringify(pipesLayout(), null, 2) + "\n";
    if ((import.meta.env as Record<string, string | undefined>).UPDATE_LAYOUT === "1") {
      const fs = await import(/* @vite-ignore */ ["node", "fs"].join(":"));
      fs.writeFileSync(new URL("../../art/layouts/pipes.json", import.meta.url), now);
      return;
    }
    expect(saved).toBe(now);
  });

  it("every pipe that meets the chamber has a mouth on a wall", () => {
    const names = pipesLayout().mouths.map((m) => m.name).sort();
    expect(names).toEqual(["gutter", "kitchen", "outfall", "spout", "washer"]);
  });
});
