import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { CHAMBER, OUTFALL, PIPES, SOCK_START } from "../../src/pipes";
import { LooseSock } from "../../src/pipesSock";

const DT = 1 / 60;

describe("loose sock", () => {
  it("starts where it lay, unplugged and still", () => {
    const s = new LooseSock();
    expect(s.pos.x).toBe(SOCK_START.x);
    expect(s.pos.y).toBe(SOCK_START.y);
    expect(s.vel.length()).toBe(0);
    expect(s.plugged).toBe(false);
  });

  it("is shoved ahead of a duck paddling into it, then drifts to a stop", () => {
    const s = new LooseSock();
    const duck = new THREE.Vector2(SOCK_START.x - PIPES.sockReach + 0.1, SOCK_START.y);
    s.push(duck, new THREE.Vector2(2, 0), DT);
    expect(s.vel.x).toBeGreaterThan(1);
    expect(s.pos.distanceTo(duck)).toBeGreaterThanOrEqual(PIPES.sockReach);
    for (let i = 0; i < 60 * 10; i++) s.drift(DT);
    expect(s.vel.length()).toBeLessThan(0.05);
  });

  it("plugs the outfall when drawn into its mouth, and pops back out", () => {
    const s = new LooseSock();
    expect(s.plugOutfall()).toBe(true);
    expect(s.plugged).toBe(true);
    expect(s.pos.y).toBe(OUTFALL.y);
    expect(s.push(new THREE.Vector2(CHAMBER.maxX - 1, OUTFALL.y), new THREE.Vector2(3, 0), DT)).toBe(false);
    s.unplug();
    expect(s.plugged).toBe(false);
    expect(s.vel.x).toBeLessThan(0);
    // The outflow leaves it alone for a few seconds, so it doesn't plug straight back in
    for (let i = 0; i < 30; i++) expect(s.drift(DT)).toBe(false);
  });

  it("is turned back out of a corner by the eddies along the walls", () => {
    const s = new LooseSock();
    s.pos.set(CHAMBER.minX + 0.55, CHAMBER.minY + 0.55);
    for (let i = 0; i < 60 * 3; i++) s.drift(DT);
    expect(s.pos.x).toBeGreaterThan(CHAMBER.minX + 1);
    expect(s.pos.y).toBeGreaterThan(CHAMBER.minY + 1);
  });

  it("reset puts it back where it lay", () => {
    const s = new LooseSock();
    s.plugOutfall();
    s.reset();
    expect(s.plugged).toBe(false);
    expect(s.pos.x).toBe(SOCK_START.x);
    expect(s.vel.length()).toBe(0);
  });
});
