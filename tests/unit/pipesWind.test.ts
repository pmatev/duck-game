import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PIPES, PIPE_SPECS, Pipe, PipesLevel, radiusOf, type Button } from "../../src/pipes";
import { GATE, LongPipe, WIND, WindRoute, seededRand, touchesButton, trace } from "../../src/pipesWind";

const FORWARD = new THREE.Vector2(-7.2, 8.7);
const DT = 1 / 60;

/** Hop the duck into each of the long pipe's pieces in turn (as if it rode through them), `pieces` of them. */
function hop(l: PipesLevel, pieces: number) {
  for (let k = 0; k < pieces && k < l.wind.pieces.length; k++) {
    l.place(l.pipes[l.wind.pieces[k]].spec.name, 1);
    l.step(DT);
  }
}

/** `points` cut into short runs, each with the box around it. */
function runs(points: THREE.Vector3[], size = 10) {
  const out: { from: number; points: THREE.Vector3[]; box: THREE.Box3 }[] = [];
  for (let from = 0; from < points.length; from += size) {
    const run = points.slice(from, from + size);
    out.push({ from, points: run, box: new THREE.Box3().setFromPoints(run) });
  }
  return out;
}

/** Squared distance between two boxes (0 if they touch). */
function boxGapSq(a: THREE.Box3, b: THREE.Box3) {
  const x = Math.max(0, a.min.x - b.max.x, b.min.x - a.max.x);
  const y = Math.max(0, a.min.y - b.max.y, b.min.y - a.max.y);
  const z = Math.max(0, a.min.z - b.max.z, b.min.z - a.max.z);
  return x * x + y * y + z * z;
}

/**
 * The exact smallest distance from any of `as` to any of `bs`, only counting pairs where b's index is at least
 * `apart` past a's. Runs whose boxes are further apart than the best pair so far can't beat it, so they are skipped.
 */
function closestPair(as: THREE.Vector3[], bs: THREE.Vector3[], apart = -Infinity) {
  const others = runs(bs);
  let best = Infinity;
  for (const a of runs(as)) for (const b of others) {
    if (b.from + b.points.length - 1 < a.from + apart || boxGapSq(a.box, b.box) >= best) continue;
    for (let i = 0; i < a.points.length; i++) for (let j = Math.max(0, a.from + i + apart - b.from); j < b.points.length; j++) {
      best = Math.min(best, a.points[i].distanceToSquared(b.points[j]));
    }
  }
  return Math.sqrt(best);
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
        // Everything drawn: the pieces showing, and the fixed pipes
        const live = l.wind.pieces.filter((_, n) => l.wind.showing(n));
        let sharpest = 0;
        for (const i of live) for (const s of l.pipes[i].samples) sharpest = Math.max(sharpest, Math.abs(s.bend) * PIPES.radius);
        expect(sharpest).toBeLessThan(1 / 1.05);
        // Points a whole cell or more apart along the pipe must be a pipe's width apart
        const pts = live.flatMap((i) => l.pipes[i].samples.filter((_, j) => j % 5 === 0).map((s) => s.pos));
        const step = 0.5;
        const closest = closestPair(pts, pts, Math.ceil((WIND.cell * 1.6) / step));
        expect(closest, `seed ${seed}`).toBeGreaterThan(2 * PIPES.radius + 0.2);
        const livePoints = live.flatMap((i) => l.pipes[i].samples.map((s) => s.pos));
        const nearFixed = Math.min(...["drop", "spout", "kitchen", "washer"].map((name) => {
          const fixed = l.pipes[l.pipeIndex(name)];
          return closestPair(livePoints, fixed.samples.map((q) => q.pos)) - radiusOf(fixed.spec);
        }));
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

  it("buttons turn up here and there, never more than three pieces running without one, up the wall within reach of a steer", () => {
    const l = new PipesLevel(FORWARD, { seed: 6 });
    hop(l, 30);
    const withButton = l.wind.pieces.map((i) => l.wind.buttons.some((b) => b.pipe === i));
    expect(withButton.filter(Boolean).length).toBeGreaterThan(withButton.length * 0.25);
    expect(withButton.filter(Boolean).length).toBeLessThan(withButton.length * 0.7);
    for (let k = WIND.buttonDry; k < withButton.length; k++) expect(withButton.slice(k - WIND.buttonDry, k + 1)).toContain(true);
    for (const b of l.wind.buttons) expect(Math.abs(b.angle)).toBeLessThanOrEqual(WIND.steerTo);
  });

  /** Ride for `seconds`, steering for buttons or only paddling: the share caught of the easy buttons, and of the ones to steer for. */
  function shareCaught(steer: boolean, seconds = 90) {
    const got = [0, 0], all = [0, 0];
    for (let seed = 1; seed <= 4; seed++) {
      const l = new PipesLevel(FORWARD, { seed, need: 999 });
      l.place(l.pipes[l.wind.pieces[0]].spec.name, 1);
      const seen = new Set<Button>(); // (in the order they're made: easy, steer, easy, ...)
      for (let i = 0; i < 60 * seconds; i++) {
        for (const b of l.wind.buttons) seen.add(b);
        if (steer) chase(l); else l.keyDown("ArrowUp");
        l.step(DT);
      }
      [...seen].forEach((b, k) => { if (b.pipe < l.pipe) { all[k % 2]++; if (b.taken) got[k % 2]++; } });
    }
    return { easy: got[0] / all[0], steer: got[1] / all[1] };
  }

  it("every other button has to be steered for; the rest come to a duck that only paddles", () => {
    const paddling = shareCaught(false);
    expect(paddling.easy).toBeGreaterThan(0.9);
    expect(paddling.steer).toBeLessThan(0.4);
    const steering = shareCaught(true);
    expect(steering.easy).toBeGreaterThan(0.95);
    expect(steering.steer).toBeGreaterThan(0.95);
  });

  it("a duck that never steers still fills up in the end", () => {
    const l = new PipesLevel(FORWARD, { seed: 2 });
    l.place(l.pipes[l.wind.pieces[0]].spec.name, 1);
    l.keyDown("ArrowUp");
    for (let i = 0; i < 60 * 150 && l.wind.caught < l.wind.need; i++) l.step(DT);
    expect(l.wind.caught).toBe(l.wind.need);
  });

  /** Ride past the first button `off` degrees nearer the bottom than it (and on over, up the other wall): is it caught? */
  function rideBy(off: number) {
    const l = new PipesLevel(FORWARD, { seed: 3 });
    hop(l, 4); // (far enough for a button to have turned up)
    const b = l.wind.buttons[0], angle = b.angle - Math.sign(b.angle) * off;
    l.place(l.pipes[b.pipe].spec.name, b.s - 1.5, angle);
    for (let i = 0; i < 120 && l.pipe === b.pipe && l.s < b.s + 1; i++) { l.angle = angle; l.step(DT); }
    expect(l.s, "rode past it").toBeGreaterThan(b.s);
    return l.state().buttons === 1;
  }

  it("riding into a button catches it, and so does brushing it with the duck's side", () => {
    expect(rideBy(0)).toBe(true);
    // The duck and the button are drawn overlapping until about 55 degrees apart (it used to count only within 20)
    for (const off of [25, 40, 50]) expect(rideBy(off), `${off} degrees apart`).toBe(true);
  });

  it("riding past a button with clear water between them misses it", () => {
    for (const off of [65, 80]) expect(rideBy(off), `${off} degrees apart`).toBe(false);
  });

  it("a duck lifted off the wall by a surge touches a button over a wider angle, but not one straight below it", () => {
    const water = PIPES.radius - PIPES.depth;
    expect(touchesButton(0, 65, water, 0)).toBe(false);
    expect(touchesButton(0, 65, water, 0.4)).toBe(true);
    expect(touchesButton(0, 0, water, 1.2)).toBe(false);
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
    expect(l.goals().find((g) => g.name === "buttons")!.done).toBe(true);
  });

  it("it's a short ride from the last button to the end of the level, whichever way the pipe has wound", () => {
    const rides: number[] = [];
    for (let seed = 1; seed <= 12; seed++) {
      const l = new PipesLevel(FORWARD, { seed, part: "ride" });
      let caughtAt = -1;
      for (let i = 0; i < 60 * 120 && !l.rideOver; i++) {
        if (l.mode === "pipe") chase(l);
        l.step(DT);
        if (caughtAt < 0 && l.wind.caught >= 5) caughtAt = l.t;
      }
      expect(l.rideOver, `seed ${seed}`).toBe(true);
      rides.push(l.t - caughtAt);
    }
    // (about 11 s of it is the chute, the big drop and the spout)
    expect(Math.max(...rides)).toBeLessThan(25);
    expect(rides.reduce((a, b) => a + b) / rides.length).toBeLessThan(20);
  }, 30_000);

  it("the current rushes as soon as the last button is caught, in the piece the duck is in too", () => {
    const l = new PipesLevel(FORWARD, { seed: 3 });
    const piece = l.wind.pieces[0];
    const before = l.waterAt(piece, 5);
    l.wind.caught = l.wind.need;
    expect(l.waterAt(piece, 5) - before).toBeCloseTo(WIND.homeFlow - WIND.flow, 5);
    // A surge still outruns it, so catching one never slows the duck down
    l.surge("wind");
    l.step(DT);
    expect(l.surges.at(-1)!.speed).toBeCloseTo(l.currentAt(piece, 0.1) + PIPES.surgeBoost, 1);
    expect(l.wind.rush(0), "not in the bath pipe").toBe(0);
  });

  it("the way home never runs through a piece still drawn, wherever the last button is caught", () => {
    for (let seed = 1; seed <= 24; seed++) for (const turnAt of [2, 5, 9]) {
      const l = new PipesLevel(FORWARD, { seed });
      hop(l, turnAt);
      l.wind.caught = l.wind.need;
      l.wind.turnForHome(l.pipe);
      for (let k = turnAt - 1; k < l.wind.pieces.length; k++) {
        l.place(l.pipes[l.wind.pieces[k]].spec.name, 1);
        l.step(DT);
        const shown = l.wind.pieces.filter((_, n) => l.wind.showing(n));
        const pts = [...shown, l.pipeIndex("chute")].map((i) => l.pipes[i].samples.filter((_, j) => j % 5 === 0).map((s) => s.pos));
        // (pieces next to each other join, and the last one joins the chute)
        for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) {
          const joined = b === a + 1 && (b < shown.length || l.pipes[shown[a]].spec.next === "chute");
          if (!joined) expect(closestPair(pts[a], pts[b]), `seed ${seed}, turned at ${turnAt}, piece ${k}`).toBeGreaterThan(2 * PIPES.radius + 0.2);
        }
      }
      expect(l.pipes[l.wind.pieces.at(-1)!].spec.next).toBe("chute");
    }
  }, 30_000);

  it("the open end of the next piece is never in sight (the piece after it isn't drawn yet)", () => {
    let views = 0, seen = 0;
    for (let seed = 1; seed <= 12; seed++) for (const turnAt of [6, 99]) {
      const l = new PipesLevel(FORWARD, { seed });
      for (let k = 0; k < 14 && k + 1 < l.wind.pieces.length; k++) {
        if (k === turnAt) { l.wind.caught = l.wind.need; l.wind.turnForHome(l.pipe); }
        l.place(l.pipes[l.wind.pieces[k]].spec.name, 0.5);
        l.step(DT);
        const [here, next] = [l.pipes[l.wind.pieces[k]], l.pipes[l.wind.pieces[k + 1]]];
        if (next.spec.next === "chute" || k === 0) continue; // (the chute is always drawn)
        const behind = l.pipes[l.wind.pieces[k - 1]], end = next.samples.at(-1)!;
        const line = [behind, here, next].flatMap((p) => p.samples.filter((_, j) => j % 3 === 0).map((q) => q.pos));
        // From where the chase camera hangs, a little behind the duck, to the middle of the opening and near its rim
        for (let s = 0; s < here.length; s += 1.5) {
          const back = s - 3.5, c = back < 0 ? behind.at(behind.length + back) : here.at(back);
          const eye = c.pos.clone().addScaledVector(c.up, 0.35);
          views++;
          if ([0, 1.2, -1.2].some((x) => {
            const to = end.pos.clone().addScaledVector(end.right, x), steps = Math.ceil(eye.distanceTo(to) / 0.4);
            for (let u = 0; u < steps; u++) {
              const p = eye.clone().lerp(to, u / steps);
              if (!line.some((q) => q.distanceToSquared(p) < PIPES.radius ** 2)) return false;
            }
            return true;
          })) seen++;
        }
      }
    }
    expect(views).toBeGreaterThan(500);
    expect(seen).toBe(0);
  }, 30_000);

  it("the open end check uses the pipe's own radius", () => expect(WIND.sightRadius).toBe(PIPES.radius));

  it("can turn for home from anywhere, even with the pipe's end already just above the gate", () => {
    let above = 0;
    for (let seed = 1; seed <= 60; seed++) for (let turnAt = 1; turnAt < 8; turnAt++) {
      const route = new WindRoute(seededRand(seed));
      for (let k = 0; k < turnAt; k++) route.piece(false);
      const head = route.cells.at(-1)!;
      if (head.i === GATE.i && head.j === GATE.j + 1) above++;
      expect(() => route.piece(true)).not.toThrow();
    }
    expect(above, "the case that used to throw came up").toBeGreaterThan(0);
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
      for (let k = 0; k < 60; k++) {
        const p = route.piece(false);
        route.forget(Math.max(0, p.first - 14));
      }
    }
  }, 30_000);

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
    const wind = new LongPipe(pipes, retired, (spec) => new Pipe(spec), () => ({ at: () => 0, end: { angle: 0, vel: 0 } }), 5, 3);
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
