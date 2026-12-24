import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GOALS, KITCHEN, KitchenLevel, ROOM } from "../../src/kitchen";

const DT = 1 / 60;
const make = () => new KitchenLevel(new THREE.Vector2(0.32, 0.95));
const run = (k: KitchenLevel, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { k.step(DT); each?.(); } };
/** Tilt the stick towards a point, as a player steering there would. */
const steer = (k: KitchenLevel, x: number, y: number) => {
  const f = k.sim.forward, dx = x - k.sim.pos.x, dy = y - k.sim.pos.y, l = Math.hypot(dx, dy) || 1;
  k.sim.setStick((dx * f.y - dy * f.x) / l, (dx * f.x + dy * f.y) / l);
};
const sponge = (k: KitchenLevel) => k.toys.find((t) => t.kind === "sponge")!;
/** Past the burst, afloat in the sink. */
const afloat = () => { const k = make(); run(k, 4); return k; };
/** Plugged, tap on, and the flood run all the way along. */
const flooded = () => {
  const k = afloat();
  sponge(k).pos.set(ROOM.hole.x, ROOM.hole.y);
  k.turnTap();
  k.place(-4.5, 1);
  for (let i = 0; i < 60 * 40 && k.front < ROOM.edgeX; i++) k.step(DT);
  return k;
};

describe("kitchen: the burst", () => {
  it("throws the duck up through the plughole and drops it in the sink, afloat", () => {
    const k = make();
    let top = -Infinity, splash = 0;
    run(k, 4, () => { top = Math.max(top, k.z); splash = Math.max(splash, k.splashed); });
    expect(top).toBeGreaterThan(1.5);
    expect(splash).toBeGreaterThan(0.4);
    expect(k.mode).toBe("water");
    expect(k.sim.pos.x).toBeLessThan(ROOM.sinkMaxX);
  });
});

describe("kitchen: filling the sink", () => {
  it("doesn't fill with the plughole open, however long the tap runs", () => {
    const k = afloat();
    sponge(k).gone = true;
    k.turnTap();
    run(k, 30);
    expect(k.level).toBe(KITCHEN.lowLevel);
    expect(k.done.has("overflow")).toBe(false);
  });

  it("turns the tap by bumping the back of the sink by it, but not elsewhere", () => {
    const k = afloat();
    k.place(-4, 1, 90);
    run(k, 2, () => steer(k, -4, 9));
    expect(k.tapOn).toBe(false);
    k.place(ROOM.tap.x, 1, 90);
    for (let i = 0; i < 120 && !k.tapOn; i++) { steer(k, ROOM.tap.x, 9); k.step(DT); }
    expect(k.tapOn).toBe(true);
  });

  it("a second bump while still at the tap doesn't turn it back off", () => {
    const k = afloat();
    k.place(ROOM.tap.x, 1, 90);
    for (let i = 0; i < 120 && !k.tapOn; i++) { steer(k, ROOM.tap.x, 9); k.step(DT); }
    run(k, 1);
    k.sim.vel.set(0, 2);
    run(k, 1, () => steer(k, ROOM.tap.x, 9));
    expect(k.tapOn).toBe(true);
    // Paddling off and coming back does
    run(k, 1, () => steer(k, ROOM.tap.x, -9));
    for (let i = 0; i < 180 && k.tapOn; i++) { steer(k, ROOM.tap.x, 9); k.step(DT); }
    expect(k.tapOn).toBe(false);
  });

  it("draws the sponge onto the plughole in the end, wherever it was left", () => {
    for (const [x, y] of [[5.3, 2.8], [5.3, -2.8], [-5.3, 2.8], [0, -2.8]]) {
      const k = afloat();
      k.toys = [sponge(k)];
      k.toys[0].pos.set(x, y);
      k.place(5, 0);
      if (x > 0) k.place(-5, 0);
      run(k, 60);
      expect(k.plugged, `sponge from ${x}, ${y}`).toBe(true);
    }
  });

  it("keeps the duck in the sink until it spills, then a wave runs the length of the counter", () => {
    const k = afloat();
    run(k, 5, () => steer(k, 20, 0));
    expect(k.sim.pos.x).toBeLessThan(ROOM.sinkMaxX);
    const f = flooded();
    expect(f.done.has("overflow")).toBe(true);
    let peak = 0;
    for (let y = -3; y <= 3; y += 0.5) for (let x = 20; x < 30; x += 0.25) peak = Math.max(peak, f.allWaves.heightAt(x, y));
    expect(peak).toBeGreaterThan(0.1);
  });
});

describe("kitchen: the counter", () => {
  it("carries a resting duck along the river and over the edge, past the jars and the board", () => {
    for (const y of [-2.5, 0, 2.5]) {
      const k = flooded();
      k.place(7, y);
      for (let i = 0; i < 60 * 90 && !k.finished; i++) {
        k.step(DT);
        for (const j of ROOM.jars) if (k.mode === "water") expect(Math.hypot(k.sim.pos.x - j.x, k.sim.pos.y - j.y)).toBeGreaterThan(j.r + 0.3);
      }
      expect(k.finished, `from y ${y}`).toBe(true);
      expect(k.done.has("edge")).toBe(true);
    }
  });

  it("carries the floating things over the edge too, never leaving one inside a jar", () => {
    const k = flooded();
    run(k, 120);
    for (const t of k.toys) for (const j of ROOM.jars) expect(Math.hypot(t.pos.x - j.x, t.pos.y - j.y)).toBeGreaterThan(j.r + t.r - 0.2);
    expect(k.toys.filter((t) => t.gone).length).toBeGreaterThan(0);
  });

  it("has waves to surf", () => {
    const k = flooded();
    k.place(7, 0, 0);
    k.surge(1);
    run(k, 5, () => k.sim.setStick(0.95, -0.32));
    expect(k.done.has("surf")).toBe(true);
  });

  it("squeaking hops on the counter, up onto the chopping board, but not in the sink", () => {
    const k = flooded();
    k.place(24, 0.6, -90);
    steer(k, 24, -9);
    k.squeak();
    expect(k.mode).toBe("air");
    run(k, 1.2, () => k.sim.setStick(0, 0));
    expect(k.mode).toBe("land");
    expect(k.z).toBe(ROOM.board.top);
    k.place(-4, 1);
    k.squeak();
    expect(k.mode).toBe("water");
    expect(k.sim.squeak).toBe(1);
  });

  it("a duck pushing at the board without hopping stays off it", () => {
    const k = flooded();
    k.place(23, 1, -90);
    run(k, 1.5, () => { steer(k, k.sim.pos.x, -9); expect(k.z).toBeLessThan(ROOM.board.top); });
  });

  it("skids on the wet and barely moves on the dry, once the water has gone", () => {
    const k = flooded();
    k.turnTap();
    k.place(8, 0, 0);
    for (let i = 0; i < 60 * 10 && k.flooding; i++) { steer(k, 8, 0); k.step(DT); }
    const slide = () => {
      k.place(8, 0, 0);
      run(k, 0.8, () => steer(k, 20, 0));
      const from = k.sim.pos.x;
      k.sim.setStick(0, 0);
      run(k, 1);
      return k.sim.pos.x - from;
    };
    expect(k.wetAt(8, 0)).toBe(true);
    const wet = slide();
    run(k, KITCHEN.wetTime);
    expect(k.wetAt(8, 0)).toBe(false);
    const dry = slide();
    expect(wet).toBeGreaterThan(0.6);
    expect(dry).toBeLessThan(0.15);
  });

  it("stays wet where the last flood reached while a new one sets off", () => {
    const k = flooded();
    k.turnTap();
    while (k.flooding) k.step(DT);
    k.turnTap();
    while (!k.flooding || k.front < ROOM.sinkMaxX + 1) k.step(DT);
    expect(k.wetAt(20, 1)).toBe(true);
  });

  it("slides off the chopping board without a jump", () => {
    const k = afloat();
    k.place(26.2, -2, 0);
    let x = k.sim.pos.x, biggest = 0;
    run(k, 3, () => { steer(k, 40, -2); biggest = Math.max(biggest, Math.abs(k.sim.pos.x - x)); x = k.sim.pos.x; });
    expect(x).toBeGreaterThan(ROOM.board.maxX + 0.5);
    expect(biggest).toBeLessThan(0.12);
  });

  it("a duck left on the dry counter can hop back into the sink", () => {
    const k = flooded();
    k.turnTap();
    run(k, 25);
    k.place(9, 0, 180);
    for (let i = 0; i < 60 * 15 && !(k.mode === "water"); i++) {
      steer(k, -2, 0);
      if (k.mode === "land" && i % 20 === 0) k.squeak();
      k.step(DT);
    }
    expect(k.mode).toBe("water");
    run(k, 1);
    expect(k.sim.pos.x).toBeLessThan(ROOM.sinkMaxX - 0.7);
  });
});

it("a player can do everything on the list in a couple of minutes, and start again", () => {
  const k = afloat();
  let onBoard = false;
  for (let i = 0; i < 60 * 150 && !k.finished; i++) {
    const p = k.sim.pos, s = sponge(k).pos, h = ROOM.hole;
    if (!k.plugged) {
      // Get behind the sponge, then shove it at the plughole
      const d = new THREE.Vector2(s.x - h.x, s.y - h.y).normalize(), bx = s.x + d.x * 1.5, by = s.y + d.y * 1.5;
      if (Math.hypot(p.x - bx, p.y - by) < 0.7) steer(k, h.x, h.y);
      // (round it, not through it, when it's in the way)
      else if ((p.x - s.x) * d.x + (p.y - s.y) * d.y < 0.6) steer(k, s.x - d.y * 2 + d.x, s.y + d.x * 2 + d.y);
      else steer(k, Math.min(5, bx), Math.max(-2.7, Math.min(2.7, by)));
    } else if (!k.tapOn) steer(k, ROOM.tap.x, 9);
    else if (!k.done.has("surf") && p.x < 20) steer(k, p.x + 5, 0);
    else if (!k.done.has("magnet")) {
      if (k.mode === "land") { steer(k, ROOM.magnet.x, ROOM.magnet.y); onBoard = true; if (i % 30 === 0) k.squeak(); }
      else if (p.x < 21.5) steer(k, 23, 0.6);
      else { steer(k, 24, -2); if (p.y < 1 && i % 30 === 0) k.squeak(); }
    } else { steer(k, 32, 0); if (k.mode === "land" && i % 30 === 0) k.squeak(); }
    k.step(DT);
  }
  expect([...k.done].sort()).toEqual(GOALS.map((g) => g.name).sort());
  expect(onBoard).toBe(true);
  expect(k.finished).toBe(true);
  k.restart();
  expect(k.done.size).toBe(0);
  run(k, 4);
  expect(k.mode).toBe("water");
  expect(k.level).toBe(KITCHEN.lowLevel);
});

it("random play never breaks out of the room or leaves the duck with a broken position", () => {
  let seed = 5;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const k = make();
  for (let i = 0; i < 60 * 600; i++) {
    if (i % 25 === 0) { const a = rand() * 6.283, m = rand() < 0.2 ? 0 : 1; k.sim.setStick(m * Math.cos(a), m * Math.sin(a)); }
    if (rand() < 0.02) k.squeak();
    if (rand() < 0.0005) k.turnTap();
    k.step(DT);
    const p = k.sim.pos;
    expect(Number.isFinite(p.x + p.y + k.z)).toBe(true);
    expect(p.x).toBeGreaterThan(ROOM.sinkMinX);
    expect(Math.abs(p.y)).toBeLessThan(ROOM.maxY);
    if (k.finished) k.restart();
  }
}, 30_000);
