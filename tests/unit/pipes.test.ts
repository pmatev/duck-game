import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { LOST, PIPES, PIPE_SPECS, PipesLevel, SPIRAL, surgeShape } from "../../src/pipes";

const DT = 1 / 60;

function run(level: PipesLevel, seconds: number, each?: (l: PipesLevel) => void) {
  for (let i = 0; i < Math.round(seconds * 60); i++) { level.step(DT); each?.(level); }
  return level.state();
}

describe("pipes: water", () => {
  it("races down the chute's dive, and is pushed harder and harder up the spiral", () => {
    const l = new PipesLevel(), chute = l.pipes[l.pipeIndex("chute")], spiral = l.pipes[l.pipeIndex("spiral")];
    expect(chute.at(chute.length / 2).water).toBeGreaterThan(l.pipes[0].at(1).water + 1.5);
    for (let s = 5; s < spiral.length; s += 5) expect(spiral.at(s).water).toBeGreaterThan(spiral.at(s - 5).water);
  });

  it("every bend is wider than the pipe, so no tube folds through itself", () => {
    const l = new PipesLevel();
    for (const p of l.pipes) for (const s of p.samples) expect(Math.abs(s.bend), p.spec.name).toBeLessThan(1 / (PIPES.radius * 1.05));
  });

  it("carries a duck that isn't paddling", () => {
    const l = new PipesLevel();
    l.place("spiral", 5);
    const s = run(l, 1);
    expect(s.pipe).toBe("spiral");
    expect(s.s).toBeGreaterThan(8);
  });

  it("a surge has a steep front and a long tail", () => {
    expect(surgeShape(-0.1, 3)).toBe(0);
    expect(surgeShape(0.3, 3)).toBeCloseTo(0.5);
    expect(surgeShape(0.6, 3)).toBeCloseTo(1);
    expect(surgeShape(1.8, 3)).toBeCloseTo(0.5);
    expect(surgeShape(3.1, 3)).toBe(0);
  });
});

describe("pipes: the flush", () => {
  it("drops the duck straight down the plughole, still spinning, into the waste pipe's flow", () => {
    const l = new PipesLevel();
    const start = l.state();
    expect(start.mode).toBe("fall");
    const headings: number[] = [];
    let landed: ReturnType<PipesLevel["state"]> | null = null;
    run(l, 1.5, (x) => {
      const s = x.state();
      if (s.mode === "fall") {
        headings.push(s.heading);
        expect(Math.hypot(s.x - start.x, s.y - start.y)).toBeLessThan(1e-6); // straight down
      } else landed ??= s;
    });
    expect(new Set(headings.map((h) => Math.round(h / 30))).size).toBeGreaterThan(3); // turning as it falls
    expect(landed!.mode).toBe("pipe");
    expect(landed!.pipe).toBe("bath");
    expect(landed!.s).toBeCloseTo(l.landAt, 0);
    expect(landed!.speed).toBeGreaterThan(1); // straight into the flowing water
    expect(start.z - landed!.z).toBeGreaterThan(PIPES.fallFrom - 0.5);
  });

  it("the spin dies away in the water and the duck ends up facing downstream", () => {
    const l = new PipesLevel();
    const s = run(l, 2.8);
    expect(s.mode).toBe("pipe");
    expect(s.spinRate).toBe(0);
    const p = l.current.at(s.s).tangent;
    const want = THREE.MathUtils.radToDeg(Math.atan2(p.y, p.x));
    expect(Math.abs(((s.heading - want + 540) % 360) - 180)).toBeLessThan(10);
  });
});

describe("pipes: the U-bend", () => {
  it("holds the duck until the bath's next glug, which sweeps it through", () => {
    const l = new PipesLevel();
    const trap = PIPE_SPECS[0].trapAt!;
    let waited = 0;
    const s = run(l, PIPES.glugFirst + 0.6, (x) => { if (x.waiting) waited += DT; });
    expect(s.waiting).toBe(true);
    expect(s.s).toBeLessThan(trap);
    expect(waited).toBeGreaterThan(0.5);
    const after = run(l, 2);
    expect(after.s).toBeGreaterThan(trap + 2);
  });

  it("stays shut between glugs however hard the duck paddles", () => {
    const l = new PipesLevel();
    l.keyDown("ArrowUp");
    const s = run(l, PIPES.glugFirst + 0.6);
    expect(s.waiting).toBe(true);
    expect(s.s).toBeLessThan(PIPE_SPECS[0].trapAt!);
  });
});

describe("pipes: surfing a surge", () => {
  it("a paddling duck catches a surge and rides it faster than the water", () => {
    const l = new PipesLevel();
    l.place("spiral", 10);
    l.surge("spiral", 1, 8);
    l.keyDown("ArrowUp");
    let caught = false, fastest = 0, water = 0;
    run(l, 3, (x) => {
      const s = x.state();
      if (s.surfing) { caught = true; fastest = Math.max(fastest, s.speed); water = s.water - 0; }
    });
    expect(caught).toBe(true);
    expect(fastest).toBeGreaterThan(l.pipes[l.pipeIndex("spiral")].at(20).water + 1);
    expect(water).toBeGreaterThan(0);
  });

  it("a surfed surge carries the duck on into the next pipe without dropping it", () => {
    const l = new PipesLevel();
    const bath = l.pipes[l.pipeIndex("bath")];
    l.place("bath", bath.length - 6);
    l.surge("bath", 1, bath.length - 5.5);
    l.keyDown("ArrowUp");
    let surfedOn = false, dropped = false, caught = false;
    run(l, 2.5, (x) => {
      caught ||= !!x.surfing;
      if (caught && !x.surfing && x.current.spec.name === "bath") dropped = true;
      if (x.surfing && x.windPiece() === 0) surfedOn = true; // into the long pipe
    });
    expect(caught).toBe(true);
    expect(dropped).toBe(false);
    expect(surfedOn).toBe(true);
  });

  it("a surge's water rises and falls smoothly across the joint into the next pipe, and out of a pipe's end", () => {
    const l = new PipesLevel();
    const bathI = l.pipeIndex("bath"), bath = l.pipes[bathI];
    l.place("bath", 2);
    l.surge("bath", 1, bath.length - 1);
    // Water just either side of the joint stays level with itself, while the surge's front and then its tail cross
    let worst = 0, crossed = false;
    run(l, 2, (x) => {
      const into = x.pipeIndex(bath.spec.next);
      const up = x.levelAt(bathI, bath.length), down = x.levelAt(into, 0);
      worst = Math.max(worst, Math.abs(up - down));
      crossed ||= x.surges.some((g) => g.pipe === into);
    });
    expect(crossed).toBe(true);
    expect(worst, "step in the water at the joint").toBeLessThan(0.01);
    // Pouring out into the sink: the tail drains out after the front rather than vanishing with it
    const spiral = l.pipes[l.pipeIndex("spiral")];
    l.surge("spiral", 1, spiral.length - 0.5);
    let tail = 0;
    run(l, 0.3, (x) => { tail = Math.max(tail, x.levelAt(x.pipeIndex("spiral"), spiral.length - 0.2)); });
    expect(tail).toBeGreaterThan(0.2);
  });

  it("a duck that isn't paddling lets it pass underneath", () => {
    const l = new PipesLevel();
    l.place("spiral", 10);
    l.surge("spiral", 1, 6);
    let caught = false;
    run(l, 2, (x) => { caught ||= !!x.surfing; });
    expect(caught).toBe(false);
  });
});

describe("pipes: carving", () => {
  it("the spiral's bends throw a fast duck up the outside wall", () => {
    const l = new PipesLevel();
    l.place("spiral", 2);
    l.keyDown("ArrowUp");
    let most = 0;
    run(l, 3, (x) => { most = Math.max(most, Math.abs(x.angle)); });
    expect(most).toBeGreaterThan(25);
  });

  it("steering beats bends: in the spiral the duck can climb the inside wall too", () => {
    const l = new PipesLevel();
    l.place("spiral", 3);
    l.keyDown("ArrowUp");
    l.keyDown("ArrowLeft");
    let least = 0;
    run(l, 2, (x) => { least = Math.min(least, x.angle); });
    expect(least).toBeLessThan(-25);
  });

  it("steering climbs the wall that way, and letting go slides back down", () => {
    const l = new PipesLevel();
    l.place("bath", 0.5, 0, 2);
    l.keyDown("ArrowRight");
    const up = run(l, 0.8);
    expect(up.angle).toBeGreaterThan(20);
    l.keyUp("ArrowRight");
    l.keyDown("ArrowLeft");
    const other = run(l, 1.2);
    expect(other.angle).toBeLessThan(-20);
    l.keyUp("ArrowLeft");
    l.place("bath", 0.5, 40, 0.5);
    const back = run(l, 2.5);
    expect(Math.abs(back.angle)).toBeLessThan(10);
  });
});

describe("pipes: the spiral up to the kitchen", () => {
  it("dives down the chute, then climbs well above where the long pipe was, all the way to the plughole", () => {
    const l = new PipesLevel(), chute = l.pipes[l.pipeIndex("chute")], spiral = l.pipes[l.pipeIndex("spiral")];
    const from = chute.samples[0].pos.z, to = spiral.samples.at(-1)!.pos.z;
    expect(from - SPIRAL.bottom).toBeGreaterThan(8);
    expect(to).toBeGreaterThan(from + 8);
    for (let i = 5; i < spiral.samples.length; i++) expect(spiral.samples[i].pos.z).toBeGreaterThan(spiral.samples[i - 5].pos.z);
    expect(spiral.samples.at(-1)!.tangent.z, "nearly straight up at the end").toBeGreaterThan(0.95);
  });

  it("the chute runs smoothly round into it", () => {
    const l = new PipesLevel(), a = l.pipes[l.pipeIndex("chute")].samples.at(-1)!, c = l.pipes[l.pipeIndex("spiral")].samples[0];
    expect(a.pos.distanceTo(c.pos)).toBeLessThan(0.01);
    expect(a.tangent.dot(c.tangent)).toBeGreaterThan(0.97);
  });

  it("its coils and the chute keep clear of each other, and of the bath's pipe", () => {
    const l = new PipesLevel(), at = (name: string) => l.pipes[l.pipeIndex(name)].samples.filter((_, i) => i % 5 === 0).map((q) => q.pos);
    const chute = at("chute"), spiral = at("spiral"), bath = at("bath");
    let closest = Infinity;
    for (const [as, bs] of [[chute, bath], [spiral, bath], [chute.slice(0, -14), spiral]]) for (const a of as) for (const b of bs) closest = Math.min(closest, a.distanceTo(b));
    spiral.forEach((a, i) => spiral.slice(i + 16).forEach((b) => { closest = Math.min(closest, a.distanceTo(b)); }));
    expect(closest).toBeGreaterThan(2 * PIPES.radius);
  });

  it("carries even a duck that does nothing up to the kitchen, where the ride is over", () => {
    const l = new PipesLevel();
    l.place("chute", 0.5);
    let over = -1;
    const s = run(l, 20, (x) => { if (over < 0 && x.rideOver) over = x.t; });
    expect(over).toBeGreaterThan(5);
    expect(over).toBeLessThan(15);
    expect(s.pipe).toBe("spiral");
    expect(s.s, "waits at the top while the kitchen loads").toBeCloseTo(l.current.length);
    expect(s.goalsDone).toContain("spiral");
    l.restart();
    expect(l.state()).toMatchObject({ mode: "fall", rideOver: false });
    expect(l.state().goalsDone, "the ticks stay").toContain("spiral");
  });
});

describe("pipes: the whole ride", () => {
  it("holding paddle goes from the plughole to the kitchen in under 25 seconds (with no buttons to catch)", () => {
    const l = new PipesLevel({ need: 0 });
    l.keyDown("ArrowUp");
    let at = -1;
    run(l, 25, (x) => { if (at < 0 && x.rideOver) at = x.t; });
    expect(at).toBeGreaterThan(5);
    expect(at).toBeLessThan(25);
  });
});

describe("pipes: lost things and the to-do list", () => {
  it("the razor cap is picked up waiting at the U-bend, and riding through ticks the U-bend and the spiral", () => {
    const l = new PipesLevel({ need: 0 });
    l.keyDown("ArrowUp");
    const s = run(l, 23);
    expect(s.found).toContain("razor");
    expect(s.goalsDone).toEqual(expect.arrayContaining(["uBend", "spiral"]));
  });

  it("the teaspoon is up the spiral's outside wall: riding the natural line misses it, carving higher picks it up", () => {
    const missed = new PipesLevel();
    missed.place("spiral", 3);
    missed.keyDown("ArrowUp");
    expect(run(missed, 6).found).not.toContain("teaspoon");
    const carved = new PipesLevel();
    carved.place("spiral", 3);
    carved.keyDown("ArrowUp");
    carved.keyDown("ArrowRight");
    expect(run(carved, 6).found).toContain("teaspoon");
  });

  it("the hair clip is across the spiral, just below the plughole: steering up the inside wall picks it up", () => {
    const steer = (key?: string) => {
      const l = new PipesLevel();
      l.place("spiral", 25);
      l.keyDown("ArrowUp");
      if (key) l.keyDown(key);
      return run(l, 3).found;
    };
    expect(steer()).not.toContain("clip");
    expect(steer("ArrowLeft")).toContain("clip");
  });

  it("finding them all ticks the lost things goal, and the list counts them", () => {
    const l = new PipesLevel();
    for (const t of LOST.slice(1)) l.found.add(t.name);
    expect(l.goals().find((g) => g.name === "lost")).toMatchObject({ done: false, count: "2/3" });
    l.found.add(LOST[0].name);
    expect(l.goals().find((g) => g.name === "lost")).toMatchObject({ done: true, count: "3/3" });
  });
});
