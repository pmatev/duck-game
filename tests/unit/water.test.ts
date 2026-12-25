import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { gridOver, hullFit, joinUp, MAX_DROPS, WATER, waterDrops, type WaterInput } from "../../src/ripples";

const DT = 1 / 60;

const input = (o: Partial<WaterInput> = {}): WaterInput => ({
  pos: new THREE.Vector2(0, 0), vel: new THREE.Vector2(0, 0), heading: 0, heaveVel: 0, bump: 0, squeak: false, ...o,
});

describe("waterDrops", () => {
  it("leaves the water alone when the duck is still", () => {
    expect(waterDrops(input(), DT)).toEqual([]);
  });

  it("pushes a bow wave just ahead of the beak, harder when faster", () => {
    const slow = waterDrops(input({ vel: new THREE.Vector2(0, 0.5), heading: Math.PI / 2 }), DT);
    const fast = waterDrops(input({ vel: new THREE.Vector2(0, 2), heading: Math.PI / 2 }), DT);
    const bow = (d: ReturnType<typeof waterDrops>) => d.find((x) => x.kind === "bow")!;
    expect(bow(fast).y).toBeGreaterThan(0);
    expect(bow(fast).x).toBeCloseTo(0);
    expect(bow(fast).amount).toBeGreaterThan(bow(slow).amount);
  });

  it("pushes the water down on a bump (harder bumps more) and on a squeak", () => {
    const soft = waterDrops(input({ bump: 0.3 }), DT)[0];
    const hard = waterDrops(input({ bump: 1 }), DT)[0];
    expect(hard.amount).toBeLessThan(soft.amount);
    expect(soft.amount).toBeLessThan(0);
    expect(waterDrops(input({ squeak: true }), DT)[0].amount).toBeCloseTo(-WATER.squeakPush);
  });

  it("follows the bob: the water sinks with the duck and rises with it", () => {
    expect(waterDrops(input({ heaveVel: -0.5 }), DT)[0].amount).toBeLessThan(0);
    expect(waterDrops(input({ heaveVel: 0.5 }), DT)[0].amount).toBeGreaterThan(0);
  });

  it("never asks for more pushes than the shader takes", () => {
    const all = waterDrops(input({ vel: new THREE.Vector2(2, 0), heaveVel: 0.3, bump: 1, squeak: true }), DT);
    expect(all.length).toBeLessThanOrEqual(MAX_DROPS);
  });

  it("adds the same push at any frame rate: two short frames match one long one", () => {
    const moving = input({ vel: new THREE.Vector2(1.5, 0), heaveVel: -0.4 });
    const once = waterDrops(moving, 1 / 60);
    const twice = waterDrops(moving, 1 / 120);
    for (const kind of ["bow", "bob"]) {
      const a = once.find((d) => d.kind === kind)!, b = twice.find((d) => d.kind === kind)!;
      expect(2 * b.amount).toBeCloseTo(a.amount);
    }
  });

  it("dips the water behind the tail and lays foam off both flanks while paddling", () => {
    const drops = waterDrops(input({ vel: new THREE.Vector2(2, 0), heading: 0 }), DT);
    const stern = drops.find((d) => d.kind === "stern")!;
    expect(stern.x).toBeLessThan(0);
    expect(stern.amount).toBeLessThan(0);
    const foam = drops.filter((d) => d.foam);
    expect(foam).toHaveLength(2);
    expect(foam[0].y * foam[1].y).toBeLessThan(0); // one each side
    for (const f of foam) expect(f.amount).toBeGreaterThan(0);
  });

  it("makes no bow wave or trail when the duck drifts backwards (bouncing off a side)", () => {
    const drops = waterDrops(input({ vel: new THREE.Vector2(-1, 0), heading: 0 }), DT);
    expect(drops.filter((d) => d.kind === "bow" || d.kind === "stern" || d.foam)).toEqual([]);
  });
});

describe("hullFit", () => {
  // A 41 x 41 patch, 0.05 apart, centred on the origin
  const patch = (f: (x: number, y: number) => number) => {
    const a = new Float32Array(41 * 41);
    for (let j = 0; j < 41; j++) for (let i = 0; i < 41; i++) a[j * 41 + i] = f(-1 + i * 0.05, -1 + j * 0.05);
    return a;
  };
  const fit = (f: (x: number, y: number) => number, heading: number) => hullFit(patch(f), 41, 41, -1, -1, 0.05, 0.05, 0, 0, heading);

  it("finds the rise and the slope along the beak and to the left", () => {
    const r = fit((x, y) => 0.02 + 0.1 * x - 0.05 * y, 0); // beak along +x, left is +y
    expect(r.height).toBeCloseTo(0.02, 6);
    expect(r.along).toBeCloseTo(0.1, 6);
    expect(r.side).toBeCloseTo(-0.05, 6);
  });

  it("turns with the duck", () => {
    const r = fit((x) => 0.1 * x, Math.PI / 2); // beak along +y: the slope is now across, rising to the right
    expect(r.along).toBeCloseTo(0, 6);
    expect(r.side).toBeCloseTo(-0.1, 6);
  });

  it("is flat on calm water", () => {
    expect(fit(() => 0, 1)).toEqual({ height: 0, along: 0, side: 0 });
  });
});

describe("run-up bow wave", () => {
  const input = (runUp: number): WaterInput => ({
    pos: new THREE.Vector2(0, 0), vel: new THREE.Vector2(2, 0), heading: 0, heaveVel: 0, bump: 0, squeak: false, runUp,
  });
  it("heaps up bigger and froths at the beak on a run-up", () => {
    const calm = waterDrops(input(0), DT), charged = waterDrops(input(1), DT);
    const bow = (d: ReturnType<typeof waterDrops>) => d.find((x) => x.kind === "bow")!;
    expect(bow(charged).amount).toBeGreaterThan(bow(calm).amount * 1.1);
    expect(calm.some((d) => d.kind === "foamBow")).toBe(false);
    expect(charged.find((d) => d.kind === "foamBow")?.foam).toBe(true);
  });
});

describe("joinUp", () => {
  const push = (x: number) => [{ kind: "bow" as const, x, y: 0, radius: 0.2, amount: 1 }];

  it("draws a fast duck's push out all the way from where it was, so its wake has no gaps", () => {
    const [d] = [push(0.6)], last = joinUp(push(0), new Map());
    joinUp(d, last);
    expect(d[0]).toMatchObject({ x: 0.6, from: { x: 0, y: 0 } });
  });

  it("leaves a slow duck's push round, and never drags one across the water when the duck is put somewhere else", () => {
    for (const x of [0.03, 20]) {
      const d = push(x);
      joinUp(d, joinUp(push(0), new Map()));
      expect(d[0]).not.toHaveProperty("from");
    }
  });
});

describe("gridOver", () => {
  it("covers the water with cells no bigger than asked, and keeps the outermost ones still", () => {
    const { res, opening } = gridOver({ minX: -5, maxX: 5, minY: 0, maxY: 4 }, 0.3);
    expect(10 / res.x).toBeLessThanOrEqual(0.3);
    expect(4 / res.y).toBeLessThanOrEqual(0.3);
    expect(opening.x).toBeCloseTo(5 - 10 / res.x);
    expect(opening.y).toBeCloseTo(2 - 4 / res.y);
  });
});
