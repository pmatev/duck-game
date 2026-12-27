import { beforeEach, describe, expect, it, vi } from "vitest";
import { GoalBook } from "../../src/goals";
import { CLOCK, dayOf, PlayClock } from "../../src/playClock";
import { changeSave, loadSave, playedIn, saveFrom } from "../../src/save";

const GOALS = [{ id: "a", label: "A" }, { id: "b", label: "B" }, { id: "c", label: "C" }];

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
});

describe("what's kept between visits", () => {
  it("leaves out anything that isn't what it should be", () => {
    const nothing = { goals: {}, picked: {}, played: {}, bath: [] };
    for (const spoilt of [null, "", "{", "null", "[1]", '{"goals":3,"picked":[1],"played":"x","bath":{}}']) expect(saveFrom(spoilt), String(spoilt)).toEqual(nothing);
    expect(saveFrom('{"goals":{"pool":{"a":3,"b":"x"},"bath":4},"picked":{"pool":"a","bath":2},"played":{"pool":{"2026-12-27":-1,"2026-12-28":9}},"bath":["a",5]}'))
      .toEqual({ goals: { pool: { a: 3 }, bath: {} }, picked: { pool: "a" }, played: { pool: { "2026-12-28": 9 } }, bath: ["a"] });
  });

  it("a browser that refuses to keep anything still plays", () => {
    vi.stubGlobal("localStorage", { getItem() { throw new Error("no"); }, setItem() { throw new Error("no"); } });
    const book = new GoalBook("pool", GOALS);
    expect(book.add(["a"]).map((g) => g.id)).toEqual(["a"]);
    expect(book.count).toBe(1);
  });
});

describe("a level's goals", () => {
  it("start at the first, move on to the next one left, and are remembered", () => {
    const book = new GoalBook("pool", GOALS);
    expect(book.picked?.id).toBe("a");
    expect(book.add(["b", "nonsense"]).map((g) => g.id)).toEqual(["b"]); // (one that wasn't picked counts too)
    expect(book.picked?.id).toBe("a");
    expect(book.add(["b", "a"]).map((g) => g.id)).toEqual(["a"]);
    expect(book.picked?.id).toBe("c");
    const later = new GoalBook("pool", GOALS);
    expect(later.count).toBe(2);
    expect(later.picked?.id).toBe("c");
    expect(new GoalBook("bath", GOALS).count).toBe(0);
  });

  it("just playing stays just playing, even when a goal gets done", () => {
    const book = new GoalBook("pool", GOALS);
    book.pick("");
    book.add(["a"]);
    expect(book.picked).toBeUndefined();
    expect(new GoalBook("pool", GOALS).picked).toBeUndefined();
  });

  it("a goal that's done can't be gone for again, and there's none left at the end", () => {
    const book = new GoalBook("pool", GOALS);
    book.add(["a"]);
    book.pick("a");
    expect(book.picked?.id).toBe("b");
    book.add(["b", "c"]);
    expect(book.picked).toBeUndefined();
  });
});

describe("the play clock", () => {
  const run = (clock: PlayClock, seconds: number) => { for (let i = 0; i < seconds * 60; i++) clock.step(1 / 60); };

  it("counts while someone plays, by day, and stops once they've wandered off", () => {
    let day = "2026-12-27";
    const clock = new PlayClock("pool", () => day);
    run(clock, 30);
    expect(playedIn(loadSave(), "pool")).toBe(0); // (nobody has touched it yet)
    for (let i = 0; i < 4; i++) { clock.touched(); run(clock, 10); }
    run(clock, 100);
    expect(playedIn(loadSave(), "pool")).toBeCloseTo(40 - 10 + CLOCK.idle, 0);
    day = "2026-12-28";
    clock.touched();
    run(clock, 10);
    clock.save();
    expect(Object.keys(loadSave().played.pool)).toEqual(["2026-12-27", "2026-12-28"]);
    expect(loadSave().played.pool["2026-12-28"]).toBeCloseTo(10, 0);
  });

  it("a goal is kept with how long had been played by then", () => {
    changeSave((s) => { s.played.pool = { "2026-12-26": 100, "2026-12-27": 25.4 }; });
    new GoalBook("pool", GOALS).add(["a"]);
    expect(loadSave().goals.pool).toEqual({ a: 125 });
  });

  it("days are the player's own", () => { expect(dayOf(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05"); });
});
