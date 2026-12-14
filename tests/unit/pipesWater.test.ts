import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHAMBER, OUTFALL, PIPES, PipesLevel, type Surge } from "../../src/pipes";
import { FLOW, bankAngle, fallPath, flowPhase, poolFlow, rapids, surgeFoam } from "../../src/pipesWater";

const FORWARD = new THREE.Vector2(-7.2, 8.7);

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

  it("the big drop banks and froths more than the flat waste pipe", () => {
    const l = new PipesLevel(FORWARD);
    const drop = l.pipes[l.pipeIndex("drop")], bath = l.pipes[l.pipeIndex("bath")];
    const mid = drop.at(drop.length / 2), flat = bath.at(1);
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

describe("pipes water: falls and the pool", () => {
  it("the spout pours out of its mouth in an arc down into the chamber's water", () => {
    const l = new PipesLevel(FORWARD);
    const spout = l.pipes[l.pipeIndex("spout")];
    const path = fallPath(spout, CHAMBER.z);
    const end = spout.samples[spout.samples.length - 1];
    expect(path[0].distanceTo(end.pos.clone().addScaledVector(end.up, -(PIPES.radius - PIPES.depth)))).toBeLessThan(1e-6); // from the water at the mouth
    expect(path.at(-1)!.z).toBeCloseTo(CHAMBER.z);
    for (let i = 1; i < path.length; i++) expect(path[i].z).toBeLessThan(path[i - 1].z);
    // Thrown forward into the chamber, not straight down the wall
    expect(path.at(-1)!.x).toBeGreaterThan(CHAMBER.minX + 0.3);
    expect(path.at(-1)!.x).toBeLessThan(CHAMBER.minX + 3);
  });

  it("the pool drifts out from a fall and towards the outfall, and stops draining while the sock plugs it", () => {
    const fall = { x: 28, y: 0, width: 2, on: true };
    const near = poolFlow(29, 0, [fall], false);
    expect(near.x).toBeGreaterThan(0.2); // pushed away from the fall
    const mid = poolFlow(35, -2, [], true);
    expect(mid.x).toBeGreaterThan(0); // towards the outfall's mouth on the east wall...
    expect(mid.y).toBeGreaterThan(0); // ...which is north of here
    const mouth = poolFlow(CHAMBER.maxX - 0.5, OUTFALL.y, [], true);
    expect(mouth.length()).toBeGreaterThan(mid.length()); // quicker as it nears the mouth
    expect(poolFlow(35, -2, [], false).length()).toBe(0);
    expect(poolFlow(29, 0, [{ ...fall, on: false }], false).length()).toBe(0); // a drowned fall stirs nothing
  });
});
