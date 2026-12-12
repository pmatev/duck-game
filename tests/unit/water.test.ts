import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { MAX_DROPS, WATER, waterDrops, type WaterInput } from "../../src/water";

const input = (o: Partial<WaterInput> = {}): WaterInput => ({
  pos: new THREE.Vector2(0, 4.6), vel: new THREE.Vector2(0, 0), heading: 0, heaveVel: 0, bump: 0, squeak: false, ...o,
});

describe("waterDrops", () => {
  it("leaves the water alone when the duck is still", () => {
    expect(waterDrops(input())).toEqual([]);
  });

  it("pushes a bow wave just ahead of the beak, harder when faster", () => {
    const slow = waterDrops(input({ vel: new THREE.Vector2(0, 0.5), heading: Math.PI / 2 }));
    const fast = waterDrops(input({ vel: new THREE.Vector2(0, 2), heading: Math.PI / 2 }));
    expect(fast).toHaveLength(1);
    expect(fast[0].y).toBeGreaterThan(4.6);
    expect(fast[0].x).toBeCloseTo(0);
    expect(fast[0].amount).toBeGreaterThan(slow[0].amount);
  });

  it("pushes the water down on a bump (harder bumps more) and on a squeak", () => {
    const soft = waterDrops(input({ bump: 0.3 }))[0];
    const hard = waterDrops(input({ bump: 1 }))[0];
    expect(hard.amount).toBeLessThan(soft.amount);
    expect(soft.amount).toBeLessThan(0);
    expect(waterDrops(input({ squeak: true }))[0].amount).toBeCloseTo(-WATER.squeakPush);
  });

  it("follows the bob: the water sinks with the duck and rises with it", () => {
    expect(waterDrops(input({ heaveVel: -0.5 }))[0].amount).toBeLessThan(0);
    expect(waterDrops(input({ heaveVel: 0.5 }))[0].amount).toBeGreaterThan(0);
  });

  it("never asks for more pushes than the shader takes", () => {
    const all = waterDrops(input({ vel: new THREE.Vector2(2, 0), heaveVel: 0.3, bump: 1, squeak: true }));
    expect(all.length).toBeLessThanOrEqual(MAX_DROPS);
  });
});
