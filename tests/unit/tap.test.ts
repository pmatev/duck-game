import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { TAP, Tap } from "../../src/tap";
import { DuckSim, EDGE_PAD } from "../../src/sim";

const TUB = { minX: -7.9, maxX: 7.9, minY: -3.15, maxY: 3.15 };
const run = (tap: Tap, seconds: number) => { for (let i = 0; i < seconds * 60; i++) tap.step(1 / 60); };

describe("Tap", () => {
  it("is off and still to begin with", () => {
    const tap = new Tap(TUB);
    run(tap, 1);
    expect(tap.level).toBe(0);
    expect(tap.flowAt(0, 0)).toEqual({ x: 0, y: 0 });
    expect(tap.bubbles.length).toBe(0);
  });

  it("turned on, the stream builds up and pushes a current down the tub, strongest under the tap", () => {
    const tap = new Tap(TUB);
    tap.toggle();
    run(tap, TAP.ramp / 2);
    expect(tap.level).toBeGreaterThan(0.3);
    expect(tap.level).toBeLessThan(0.7);
    run(tap, TAP.ramp);
    expect(tap.level).toBe(1);
    const near = tap.flowAt(tap.spoutX + 0.2, 0).x, mid = tap.flowAt(0, 0).x, far = tap.flowAt(TUB.maxX - 0.2, 0).x;
    expect(near).toBeCloseTo(TAP.flowNear, 1);
    expect(mid).toBeLessThan(near);
    expect(far).toBeGreaterThan(TAP.flowFar * 0.9);
    expect(far).toBeLessThan(mid);
    // Narrow near the tap, so the duck can slip out of it sideways; wider further down
    expect(tap.flowAt(tap.spoutX + 0.5, 2).x).toBeLessThan(0.05);
    expect(tap.flowAt(5, 2).x).toBeGreaterThan(0.1);
    // Nothing flows back behind the tap
    expect(tap.flowAt(TUB.minX + 0.1, 0).x).toBeLessThan(0.3);
  });

  it("the duck paddles at 2, so it can always paddle back up the current", () => {
    expect(TAP.flowNear).toBeLessThan(2 * 0.85);
  });

  it("bubbles froth up under the tap and drift down the current", () => {
    const tap = new Tap(TUB);
    tap.toggle();
    run(tap, 3);
    expect(tap.bubbles.length).toBeGreaterThan(20);
    const furthest = Math.max(...tap.bubbles.map((p) => p.x));
    expect(furthest).toBeGreaterThan(tap.spoutX + 2.5);
    expect(tap.bubbles.length).toBeLessThanOrEqual(TAP.maxBubbles);
  });

  it("turned off, the current dies away and the last bubbles go", () => {
    const tap = new Tap(TUB);
    tap.toggle();
    run(tap, 2);
    tap.toggle();
    run(tap, TAP.ramp + 0.05);
    expect(tap.level).toBe(0);
    expect(tap.flowAt(0, 0)).toEqual({ x: 0, y: 0 });
    run(tap, TAP.bubbleLife);
    expect(tap.bubbles.length).toBe(0);
  });

  it("a firm bump on the tap end next to a handle turns it; the middle, soft bumps and other sides don't", () => {
    const tap = new Tap(TUB);
    expect(tap.bumped("x", 1, 0, 1)).toBe(false); // under the spout, between the handles
    expect(tap.bumped("x", 1, TAP.handleY, TAP.bumpHit / 2)).toBe(false); // too soft
    expect(tap.bumped("x", -1, TAP.handleY, 1)).toBe(false); // the far end
    expect(tap.bumped("y", 1, -6, 1)).toBe(false); // a long side
    expect(tap.bumped("x", 1, -TAP.handleY + 0.3, 0.5)).toBe(true);
    expect(tap.on).toBe(true);
    expect(tap.bumped("x", 1, TAP.handleY, 0.5)).toBe(false); // bounced straight back into it: too soon
    run(tap, TAP.cooldown + 0.05);
    expect(tap.bumped("x", 1, TAP.handleY, 0.5)).toBe(true);
    expect(tap.on).toBe(false);
  });

  it("the handles stand where the duck can reach them, clear of the middle of the end", () => {
    expect(TAP.handleY).toBeLessThan(TUB.maxY - EDGE_PAD); // the duck's centre can get level with a handle
    expect(TAP.handleY - TAP.handleReach).toBeGreaterThan(0.3); // bumping the end under the spout doesn't turn it
  });
});

describe("DuckSim side hits", () => {
  it("reports which side it hit, where along it and how hard, for one step", () => {
    const s = new DuckSim(TUB, new THREE.Vector2(1, 0), new THREE.Vector2(-5, 1.5), 180);
    s.keyDown("ArrowDown"); // paddle towards -x
    let hit: DuckSim["hit"] = null, steps = 0;
    for (let i = 0; i < 240 && !hit; i++) { s.step(1 / 60); hit = s.hit; steps++; }
    expect(hit).not.toBeNull();
    expect(hit!.axis).toBe("x");
    expect(hit!.away).toBe(1);
    expect(hit!.along).toBeCloseTo(1.5, 1);
    expect(hit!.strength).toBeGreaterThan(0.2);
    s.keyUp("ArrowDown");
    s.step(1 / 60);
    expect(s.hit).toBeNull();
  });
});
