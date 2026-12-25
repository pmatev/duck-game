import { describe, expect, it } from "vitest";
import { LEVELS, levelFrom, levelSearch, onwardSearch, stepPick } from "../../src/levels";

describe("levels", () => {
  it("every level has a picture for the menu", () => {
    const pictures = Object.keys(import.meta.glob("../../public/levels/*.jpg"));
    for (const { id } of LEVELS) expect(pictures).toContain(`../../public/levels/${id}.jpg`);
  });
  it("reads the level from the address, the bath if there is none or it doesn't exist", () => {
    expect(levelFrom(new URLSearchParams("level=garden&test"))).toBe("garden");
    expect(levelFrom(new URLSearchParams(""))).toBe("bath");
    expect(levelFrom(new URLSearchParams("level=hub"))).toBe("bath");
  });
  it("starts a level afresh and keeps the other settings", () => {
    expect(levelSearch("?level=kitchen&from=pipes&fps=1", "garden")).toBe("level=garden&fps=1");
    expect(levelSearch("?level=kitchen&from=pipes", "bath")).toBe("");
    expect(levelSearch("?view=pipes", "kitchen"), "view would win over level").toBe("level=kitchen");
    expect(levelSearch("", "pipes")).toBe("level=pipes");
  });
  it("carries on from one level to the next, keeping the other settings", () => {
    expect(onwardSearch("?level=garden&from=kitchen&fps=1", "slide", "garden")).toBe("level=slide&from=garden&fps=1");
    expect(onwardSearch("?view=garden", "slide", "garden"), "view would win over level").toBe("level=slide&from=garden");
  });
});

describe("stepPick", () => {
  it("moves round a two-wide grid and stops at its edges", () => {
    expect(stepPick(0, 1, 0, 2, 4)).toBe(1);
    expect(stepPick(1, 1, 0, 2, 4)).toBe(1);
    expect(stepPick(2, -1, 0, 2, 4)).toBe(2);
    expect(stepPick(1, 0, 1, 2, 4)).toBe(3);
    expect(stepPick(3, 0, 1, 2, 4)).toBe(3);
    expect(stepPick(1, 0, -1, 2, 4)).toBe(1);
  });
  it("stops at the end of a last row that isn't full", () => {
    expect(stepPick(4, 1, 0, 2, 5)).toBe(4);
    expect(stepPick(3, 0, 1, 2, 5)).toBe(3);
  });
});
