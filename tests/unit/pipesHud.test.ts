import { describe, expect, it } from "vitest";
import { buttonCountText, goalLines } from "../../src/pipesHud";

describe("pipes HUD text", () => {
  it("ticks done goals and shows counts", () => {
    expect(goalLines([
      { label: "Get past the U-bend", done: true },
      { label: "Find the lost things", done: false, count: "1/3" },
    ])).toBe("☑ Get past the U-bend\n☐ Find the lost things (1/3)");
  });
  it("counts buttons, then cheers once they're all caught", () => {
    expect(buttonCountText(1, 5)).toBe("Buttons 1 / 5");
    expect(buttonCountText(5, 5)).toBe("All 5 buttons! Up to the kitchen");
  });
});
