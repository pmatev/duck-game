import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { PIPES, PipesLevel, type Surge } from "../../src/pipes";
import { FLOW, SHEET_COLUMNS, bankAngle, joinBanks, flowPhase, rapids, sheetColumn, surgeFoam, underWater } from "../../src/pipesFlow";

describe("pipes water: flow", () => {
  it("streaks move at the water's own speed: the flow phase builds slower where the water is fast", () => {
    const phase = flowPhase([2, 2, 2, 6, 6, 6], 0.4);
    for (let i = 1; i < phase.length; i++) expect(phase[i]).toBeGreaterThan(phase[i - 1]);
    expect(phase[2] - phase[1]).toBeCloseTo(0.4 / 2);
    expect(phase[5] - phase[4]).toBeCloseTo(0.4 / 6);
  });

  it("the water banks up the outside of a bend, to where a drifting duck settles", () => {
    expect(bankAngle(0, 5)).toBeCloseTo(0);
    // Bending right throws the water up the left wall (negative angles), like the duck
    expect(bankAngle(0.2, 3)).toBeLessThan(-5);
    expect(bankAngle(-0.2, 3)).toBeGreaterThan(5);
    // Where a duck drifting at the water's speed settles: the throw balanced by the wall's pull
    const bend = 0.1, v = 3;
    expect(THREE.MathUtils.degToRad(-bankAngle(bend, v))).toBeCloseTo(Math.atan(v * v * bend / PIPES.wallGravity));
    expect(Math.abs(bankAngle(1, 7))).toBeLessThanOrEqual(FLOW.bankMax);
  });

  it("where two pipes join, both bank to the same angle and ease into it, so the water doesn't step", () => {
    const flat = new Array(20).fill(0), banked = new Array(20).fill(0.4);
    const a = joinBanks(flat, undefined, 0.2), b = joinBanks(banked, 0.2, undefined);
    expect(a[19]).toBeCloseTo(0.2);
    expect(b[0]).toBeCloseTo(0.2);
    // Eased: no row turns much more than its neighbours
    for (const banks of [a, b]) for (let r = 1; r < 20; r++) expect(Math.abs(banks[r] - banks[r - 1])).toBeLessThan(0.06);
    // Away from the joint each keeps its own banking
    expect(a[0]).toBeCloseTo(0);
    expect(b[19]).toBeCloseTo(0.4);
  });

  it("the spiral banks and froths more than the flat waste pipe", () => {
    const l = new PipesLevel();
    const spiral = l.pipes[l.pipeIndex("spiral")], bath = l.pipes[l.pipeIndex("bath")];
    const mid = spiral.at(spiral.length / 2), flat = bath.at(1);
    expect(Math.abs(bankAngle(mid.bend, mid.water))).toBeGreaterThan(15);
    expect(rapids(mid.water)).toBeGreaterThan(0.2);
    expect(rapids(flat.water)).toBe(0);
  });

  it("a surge's front is capped with foam that trails off behind it, and only in its own pipe", () => {
    const g: Surge = { pipe: 1, front: 10, height: 1, speed: 4, length: 3 };
    const cap = surgeFoam([g], 1, 9.85), behind = surgeFoam([g], 1, 8.2), ahead = surgeFoam([g], 1, 11);
    expect(cap).toBeGreaterThan(0.8);
    expect(behind).toBeGreaterThan(0);
    expect(behind).toBeLessThan(cap);
    expect(ahead).toBe(0);
    expect(surgeFoam([g], 0, 9.85)).toBe(0);
    // A small surge froths less than a big one
    expect(surgeFoam([{ ...g, height: 0.3 }], 1, 9.85)).toBeLessThan(cap);
  });
});

describe("pipes water: joined to the pipe", () => {
  const wall = PIPES.radius, calm = PIPES.radius - PIPES.depth + 0.05, half = 2;
  const deg = THREE.MathUtils.radToDeg;
  // The tallest the water gets: a pipe's water never rises above its crown, less the duck's headroom
  const highest = 0.1 + 0.05;

  it("both edges of the water curl out and tuck into the wall, calm or in a surge, so there's never a gap under it", () => {
    for (const rad of [calm, 0.9, highest]) {
      const first = sheetColumn(0, rad, wall, half), last = sheetColumn(SHEET_COLUMNS - 1, rad, wall, half);
      for (const edge of [first, last]) expect(edge.radius, `edge at depth ${rad}`).toBeGreaterThan(wall);
      expect(first.angle).toBeCloseTo(-last.angle);
      // Out from the middle the lip only ever climbs further round and further out: no folds
      for (let c = SHEET_COLUMNS / 2 + 1; c < SHEET_COLUMNS; c++) {
        const a = sheetColumn(c - 1, rad, wall, half), b = sheetColumn(c, rad, wall, half);
        expect(b.angle).toBeGreaterThan(a.angle);
        expect(b.radius).toBeGreaterThanOrEqual(a.radius);
      }
    }
  });

  it("the middle of the water is where the duck floats, and a surge wraps further up the walls than calm water", () => {
    const mid = sheetColumn((SHEET_COLUMNS - 1) / 2, calm, wall, half);
    expect(mid.angle).toBeCloseTo(0);
    expect(mid.radius).toBeCloseTo(calm);
    const reach = (rad: number) => deg(sheetColumn(SHEET_COLUMNS - 1, rad, wall, half).angle);
    expect(reach(calm)).toBeGreaterThan(FLOW.sheet);
    expect(reach(highest)).toBeGreaterThan(reach(calm) + 15);
    expect(reach(highest)).toBeLessThanOrEqual(FLOW.lipMax + 1e-6);
  });

  it("the chase camera, up by the pipe's crown, is always in the air, even with the tallest surge banked round a bend", () => {
    for (const rad of [calm, highest]) for (const bank of [-FLOW.bankMax, 0, FLOW.bankMax]) {
      // The camera rides 0.35 above the centre line (PIPE_CAM.above), 180 degrees round from the pipe's bottom
      const camera = underWater(0.35, Math.PI - THREE.MathUtils.degToRad(bank), rad, wall);
      expect(camera, `depth ${rad}, bank ${bank}`).toBeLessThan(0);
    }
    // Under the water is under it: just below the surface, and in the lip next to the wall
    expect(underWater(calm + 0.1, 0, calm, wall)).toBeCloseTo(0.1);
    expect(underWater(wall - 0.02, THREE.MathUtils.degToRad(FLOW.sheet + 2), calm, wall)).toBeGreaterThan(0);
  });
});
