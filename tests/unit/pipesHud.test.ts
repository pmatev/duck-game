import { describe, expect, it } from "vitest";
import { buttonCountText } from "../../src/pipesHud";

describe("pipes HUD text", () => {
  it("counts buttons, then cheers once they're all caught", () => {
    expect(buttonCountText(1, 5)).toBe("Buttons 1 / 5");
    expect(buttonCountText(5, 5)).toBe("All 5 buttons! Up to the kitchen");
  });
});
