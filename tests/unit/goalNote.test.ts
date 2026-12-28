import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GardenLevel } from "../../src/garden";
import { GoalTurns, type NoteGoal } from "../../src/goalNote";
import { SlideLevel } from "../../src/slide";

const goal = (name: string, more: Partial<NoteGoal> = {}): NoteGoal => ({ name, label: name, done: false, ...more });
const said = (s: ReturnType<GoalTurns["step"]>) => s && (s.done ? "✓" : "") + s.name;

describe("the goal note", () => {
  it("asks for one goal at a time, and ticks it before moving on", () => {
    const t = new GoalTurns(), a = goal("a"), b = goal("b");
    expect(said(t.step(0.1, [a, b]))).toBe("a");
    a.done = true;
    expect(said(t.step(0.1, [a, b]))).toBe("✓a");
    expect(said(t.step(3, [a, b]))).toBe("✓a");
    expect(said(t.step(1, [a, b]))).toBe("b");
    b.done = true;
    expect(said(t.step(0.1, [a, b]))).toBe("✓b");
    expect(t.step(4, [a, b])).toBeUndefined();
  });
  it("shows goals done together one after the other, also ones it wasn't asking for", () => {
    const t = new GoalTurns(), a = goal("a"), b = goal("b", { away: true }), c = goal("c");
    t.step(0.1, [a, b, c]);
    b.done = c.done = true;
    expect(said(t.step(0.1, [a, b, c]))).toBe("✓b");
    expect(said(t.step(4, [a, b, c]))).toBe("✓c");
    expect(said(t.step(4, [a, b, c]))).toBe("a");
  });
  it("doesn't ask for what can't be done from here", () => {
    const t = new GoalTurns(), a = goal("a"), b = goal("b");
    t.step(0.1, [a, b]);
    a.away = true;
    expect(said(t.step(0.1, [a, b]))).toBe("b");
  });
  it("goes on to another goal when it's pressed, and round to the first again", () => {
    const t = new GoalTurns(), all = [goal("a"), goal("b", { done: true }), goal("c")];
    t.step(0, all); t.step(4, all);
    t.next(all);
    expect(said(t.step(0.1, all))).toBe("c");
    t.next(all);
    expect(said(t.step(0.1, all))).toBe("a");
  });
  it("pressed while a tick is up, shows the goal behind it rather than skipping it unseen", () => {
    const t = new GoalTurns(), all = [goal("a", { done: true }), goal("b"), goal("c")];
    expect(said(t.step(0.1, all))).toBe("✓a");
    t.next(all);
    expect(said(t.step(0.1, all))).toBe("b");
  });
  it("shows a step towards a goal that counts them, but only where that's wanted", () => {
    const t = new GoalTurns(), a = goal("a"), lost = goal("lost", { count: "0/3", steps: true }), bubbles = goal("bubbles", { count: "0/9" });
    t.step(0.1, [a, lost, bubbles]);
    bubbles.count = "1/9";
    expect(said(t.step(0.1, [a, lost, bubbles]))).toBe("a");
    lost.count = "1/3";
    expect(t.step(0.1, [a, lost, bubbles])).toMatchObject({ name: "lost", count: "1/3", done: false });
    expect(said(t.step(4, [a, lost, bubbles]))).toBe("a");
  });
  it("ticks a goal again on a new go", () => {
    const t = new GoalTurns(), a = goal("a", { done: true });
    t.step(0, [a]); t.step(4, [a]);
    a.done = false;
    expect(said(t.step(0.1, [a]))).toBe("a");
    a.done = true;
    expect(said(t.step(0.1, [a]))).toBe("✓a");
  });
});

describe("goals that have gone by", () => {
  const away = (g: { goals(): NoteGoal[] }) => g.goals().filter((o) => o.away).map((o) => o.name);
  it("garden: past the last log, jet and ramp they aren't asked for", () => {
    const g = new GardenLevel(new THREE.Vector2(1, 0));
    expect(away(g)).toEqual([]);
    g.place(300, 0);
    expect(away(g)).toEqual(["jet"]);
    g.placeOnPond(10, 0);
    expect(away(g)).toEqual(["log", "ramp", "jet"]);
  });
  it("slide: a missed ring or too many missed bubbles can't be made up on this ride", () => {
    const g = new SlideLevel();
    expect(away(g)).toEqual([]);
    g.place(g.things.rings[0].s + 5);
    expect(away(g)).toEqual(["rings"]);
    g.place(g.things.rings.at(-1)!.s + 5);
    expect(away(g)).toEqual(expect.arrayContaining(["bubbles", "rings"]));
  });
});
