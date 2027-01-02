import * as THREE from "three";
import { expect, test } from "vitest";
import { Drops } from "../../src/drops";
import { sceneRandom } from "../../src/sums";

const make = (count = 20) => new Drops(new THREE.Scene(), (x, y, z) => new THREE.Vector3(x, z, -y), count, 10, sceneRandom(1));
const alive = (drops: Drops) => drops.list.filter((k) => k.age < k.life);

test("a burst throws that many drops up and outwards, no faster than it's told", () => {
  const drops = make();
  drops.burst(5, 2, 1, 12, 3, 8);
  expect(alive(drops)).toHaveLength(12);
  for (const { p, v, life } of alive(drops)) {
    expect(Math.hypot(p.x - 5, p.y - 2)).toBeCloseTo(0.3);
    expect(Math.hypot(v.x, v.y)).toBeLessThanOrEqual(3);
    expect((p.x - 5) * v.x + (p.y - 2) * v.y).toBeGreaterThan(0);
    expect(v.z).toBeGreaterThan(0);
    expect(v.z).toBeLessThanOrEqual(8);
    expect(life).toBeCloseTo(0.5 + 0.06 * 8);
  }
});

test("drops fall, and are gone after their time", () => {
  const drops = make();
  drops.burst(0, 0, 0, 5, 1, 4, 0.1, { ring: 0, life: 0.6 });
  const before = alive(drops).map((k) => k.v.z);
  drops.update(0.1);
  alive(drops).forEach((k, i) => expect(k.v.z).toBeCloseTo(before[i] - 1));
  drops.update(0.6);
  expect(alive(drops)).toHaveLength(0);
});

test("with more drops than there's room for, the oldest are used again", () => {
  const drops = make(4);
  drops.burst(0, 0, 0, 3, 1, 1);
  drops.burst(9, 0, 0, 3, 1, 1);
  expect(alive(drops).filter((k) => k.p.x > 5)).toHaveLength(3);
  expect(alive(drops)).toHaveLength(4);
});
