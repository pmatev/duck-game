import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PIPES, PIPE_SPECS, Pipe, PipesLevel, radiusOf } from "../../src/pipes";
import { LongPipe, WIND, WindRoute, seededRand, trace } from "../../src/pipesWind";

const FORWARD = new THREE.Vector2(-7.2, 8.7);
const DT = 1 / 60;

/** Hop the duck into each of the long pipe's pieces in turn (as if it rode through them), `pieces` of them. */
function hop(l: PipesLevel, pieces: number) {
  for (let k = 0; k < pieces && k < l.wind.pieces.length; k++) {
    l.place(l.pipes[l.wind.pieces[k]].spec.name, 1);
    l.step(DT);
  }
}

/** A player who holds paddle and steers up the wall towards the next button ahead in the pipe. */
function chase(l: PipesLevel) {
  l.keyDown("ArrowUp");
  const next = l.wind.buttons.find((b) => !b.taken && b.pipe === l.pipe && b.s > l.s - 0.3);
  const want = next && next.s - l.s < 8 ? next.angle : 0;
  l.keyUp("ArrowLeft"); l.keyUp("ArrowRight");
  if (want > l.angle + 4) l.keyDown("ArrowRight");
  else if (want < l.angle - 4) l.keyDown("ArrowLeft");
}

describe("the long pipe", () => {
  it("never runs through itself or the rest of the level, and every bend is wider than the pipe", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const l = new PipesLevel(FORWARD, { seed });
      for (let k = 0; k < 30; k += 3) {
        hop(l, k + 1);
        // Everything still drawn: the live pieces, and the fixed pipes
        const live = l.wind.pieces.filter((i) => !l.retired.has(i));
        let sharpest = 0;
        for (const i of live) for (const s of l.pipes[i].samples) sharpest = Math.max(sharpest, Math.abs(s.bend) * PIPES.radius);
        expect(sharpest).toBeLessThan(1 / 1.05);
        // Points a whole cell or more apart along the pipe must be a pipe's width apart
        const pts = live.flatMap((i) => l.pipes[i].samples.filter((_, j) => j % 5 === 0).map((s) => s.pos));
        const step = 0.5;
        let closest = Infinity;
        for (let a = 0; a < pts.length; a++) for (let b = a + Math.ceil((WIND.cell * 1.6) / step); b < pts.length; b++) closest = Math.min(closest, pts[a].distanceTo(pts[b]));
        expect(closest, `seed ${seed}`).toBeGreaterThan(2 * PIPES.radius + 0.2);
        let nearFixed = Infinity;
        for (const name of ["drop", "spout", "kitchen", "washer"]) {
          const fixed = l.pipes[l.pipeIndex(name)];
          for (const i of live) for (const s of l.pipes[i].samples) for (const q of fixed.samples) nearFixed = Math.min(nearFixed, s.pos.distanceTo(q.pos) - radiusOf(fixed.spec));
        }
        expect(nearFixed).toBeGreaterThan(PIPES.radius);
      }
    }
  });

  it("keeps going (and keeps turning) until the buttons are caught", () => {
    const l = new PipesLevel(FORWARD, { seed: 4 });
    hop(l, 40);
    expect(l.wind.pieces.length).toBeGreaterThanOrEqual(40);
    expect(l.wind.pieces.every((i) => l.pipes[i].spec.next !== "chute")).toBe(true);
    // Turns: no piece is dead straight
    for (const i of l.wind.pieces) expect(Math.max(...l.pipes[i].samples.map((s) => Math.abs(s.bend)))).toBeGreaterThan(0.2);
  });

  it("pieces join smoothly: each starts the way the last one ended", () => {
    const l = new PipesLevel(FORWARD, { seed: 2 });
    hop(l, 12);
    const chain = [0, ...l.wind.pieces, l.pipeIndex("chute")].map((i) => l.pipes[i]);
    for (let k = 0; k + 1 < chain.length && chain[k + 1]; k++) {
      const a = chain[k].samples.at(-1)!, b = chain[k + 1].samples[0];
      if (chain[k].spec.next !== chain[k + 1].spec.name) continue;
      expect(a.pos.distanceTo(b.pos)).toBeLessThan(0.05);
      expect(a.tangent.dot(b.tangent)).toBeGreaterThan(0.98);
    }
  });

  it("buttons turn up here and there, never three pieces running without one, up the wall within reach of a steer", () => {
    const l = new PipesLevel(FORWARD, { seed: 6 });
    hop(l, 30);
    const withButton = l.wind.pieces.map((i) => l.wind.buttons.some((b) => b.pipe === i));
    expect(withButton.filter(Boolean).length).toBeGreaterThan(withButton.length * 0.3);
    expect(withButton.filter(Boolean).length).toBeLessThan(withButton.length * 0.8);
    for (let k = 2; k < withButton.length; k++) expect(withButton[k - 2] || withButton[k - 1] || withButton[k]).toBe(true);
    for (const b of l.wind.buttons) expect(Math.abs(b.angle)).toBeLessThanOrEqual(WIND.buttonAngle);
  });

  it("riding into a button catches it; riding past one up the other wall misses it", () => {
    const l = new PipesLevel(FORWARD, { seed: 3 });
    const b = l.wind.buttons[0];
    l.place(l.pipes[b.pipe].spec.name, b.s - 1, b.angle);
    for (let i = 0; i < 40; i++) { l.angle = b.angle; l.step(DT); }
    expect(l.state().buttons).toBe(1);
    const m = new PipesLevel(FORWARD, { seed: 3 });
    m.place(m.pipes[b.pipe].spec.name, b.s - 1, -Math.sign(b.angle) * 30);
    for (let i = 0; i < 40; i++) { m.angle = -Math.sign(b.angle) * 30; m.step(DT); }
    expect(m.state().buttons).toBe(0);
  });

  it("once enough buttons are caught it turns for home: the chute, the big drop and the chamber", () => {
    const l = new PipesLevel(FORWARD, { seed: 5, need: 5 });
    let at = -1, caughtAt = -1;
    for (let i = 0; i < 60 * 240 && at < 0; i++) {
      if (l.mode === "pipe") chase(l);
      l.step(DT);
      if (caughtAt < 0 && l.wind.caught >= 5) caughtAt = l.t;
      if (l.mode === "chamber") at = l.t;
    }
    expect(caughtAt).toBeGreaterThan(0);
    expect(at).toBeGreaterThan(caughtAt);
    expect(at - caughtAt).toBeLessThan(60); // not long from the last button to the chamber
    expect(l.goals().find((g) => g.name === "buttons")!.done).toBe(true);
  });

  it("starting again makes a new long pipe, with no buttons caught", () => {
    const l = new PipesLevel(FORWARD, { seed: 8 });
    const first = l.pipes[l.wind.pieces[1]].spec.points.map((p) => p.join()).join();
    l.wind.caught = 3;
    l.restart();
    expect(l.wind.caught).toBe(0);
    expect(l.pipes[l.wind.pieces[1]].spec.points.map((p) => p.join()).join()).not.toBe(first);
    expect(l.pipes[0].spec.next).toBe(l.pipes[l.wind.pieces[0]].spec.name);
  });

  it("the route never boxes itself in", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const route = new WindRoute(seededRand(seed));
      for (let k = 0; k < 200; k++) {
        const p = route.piece(false);
        route.forget(Math.max(0, p.first - 14));
      }
    }
  });

  it("a turn is a quarter circle half a cell across", () => {
    const pts = trace([{ i: 0, j: -1, z: 0 }, { i: 0, j: 0, z: 0 }, { i: 1, j: 0, z: 0 }]);
    const centre = new THREE.Vector2(WIND.originX + WIND.cell / 2, WIND.originY - WIND.cell / 2);
    for (const [x, y] of pts) expect(Math.hypot(x - centre.x, y - centre.y)).toBeCloseTo(WIND.cell / 2, 5);
  });
});

describe("LongPipe on its own", () => {
  it("keeps two pieces made ahead of the duck and retires pieces two behind", () => {
    const pipes = PIPE_SPECS.map((p) => new Pipe({ ...p }));
    const retired = new Set<number>();
    const wind = new LongPipe(pipes, retired, (spec) => new Pipe(spec), 5, 3);
    wind.start(0);
    expect(wind.pieces.length).toBe(2);
    expect(pipes[0].spec.next).toBe(pipes[wind.pieces[0]].spec.name);
    wind.ahead(wind.pieces[1]);
    expect(wind.pieces.length).toBe(4);
    expect(retired.size).toBe(0);
    wind.ahead(wind.pieces[2]);
    expect([...retired]).toEqual([wind.pieces[0]]);
    expect(wind.piece(wind.pieces[2])).toBe(2);
  });
});
