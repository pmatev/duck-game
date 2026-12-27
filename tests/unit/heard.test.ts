import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { Ears, gardenScene, kitchenScene, pipesScene, poolScene, slideScene, type Scene, type Sound } from "../../src/heard";
import { GardenLevel } from "../../src/garden";
import { KitchenLevel } from "../../src/kitchen";
import { LOST, PipesLevel } from "../../src/pipes";
import { PoolLevel } from "../../src/pool";
import { saveFrom } from "../../src/save";
import { DuckSim } from "../../src/sim";
import { SlideLevel } from "../../src/slide";

const DT = 1 / 60, water = { loud: 0, bright: 0 };
const names = (sounds: Sound[]) => sounds.map((s) => s.what);

describe("ears", () => {
  it("hears a squeak once, not for as long as it fades", () => {
    const ears = new Ears();
    ears.listen({ squeak: 0, water }, DT);
    expect(names(ears.listen({ squeak: 1, water }, DT))).toEqual(["squeak"]);
    expect(ears.listen({ squeak: 0.9, water }, DT)).toEqual([]);
    for (let i = 0; i < 10; i++) ears.listen({ squeak: 0.5, water }, DT);
    expect(names(ears.listen({ squeak: 1, water }, DT)), "squeaking again before it has faded").toEqual(["squeak"]);
  });

  it("starts silent, whatever was already done", () => {
    expect(new Ears().listen({ squeak: 1, goals: 5, found: 3, water }, DT)).toEqual([]);
  });

  it("doesn't pile up squeaks from a child tapping as fast as they can", () => {
    const ears = new Ears();
    let squeaks = 0;
    for (let i = 0; i < 60; i++) squeaks += ears.listen({ squeak: i % 2, water }, DT).length;
    expect(squeaks).toBeGreaterThan(5);
    expect(squeaks).toBeLessThanOrEqual(12);
  });

  it("plays a goal's tune instead of the ding of the last thing it took, and nothing when a restart clears them", () => {
    const ears = new Ears(), at = (found: number, goals: number): Scene => ({ squeak: 0, found, goals, water });
    ears.listen(at(4, 0), DT);
    expect(names(ears.listen(at(5, 1), DT))).toEqual(["cheer"]);
    expect(ears.listen(at(0, 0), DT)).toEqual([]);
    expect(ears.listen(at(1, 0), DT)).toEqual([{ what: "ding", hard: 1, count: 1 }]);
  });

  it("leaves out bumps too soft to notice, and a splash covers the bump that comes with it", () => {
    const ears = new Ears();
    ears.listen({ squeak: 0, bump: 0, water }, DT);
    expect(ears.listen({ squeak: 0, bump: 0.1, water }, DT)).toEqual([]);
    expect(names(ears.listen({ squeak: 0, bump: 0.7, splash: 0.7, water }, DT))).toEqual(["splash"]);
  });
});

describe("the levels", () => {
  /** Play a level for a while, pressing now and then; everything heard. */
  function play(step: () => void, scene: () => Scene, seconds: number, each?: (frame: number) => void) {
    const ears = new Ears(), heard = new Set<string>();
    let loudest = 0;
    for (let i = 0; i < seconds * 60; i++) {
      each?.(i);
      step();
      const now = scene();
      for (const s of ears.listen(now, DT)) { heard.add(s.what); expect(s.hard).toBeGreaterThanOrEqual(0); expect(s.hard).toBeLessThanOrEqual(1); }
      for (const v of [now.water.loud, now.water.bright]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      loudest = Math.max(loudest, now.water.loud);
    }
    return { heard, loudest };
  }

  it("the water slide splashes, squeaks, pops and rushes with nobody steering", () => {
    const g = new SlideLevel(), { heard, loudest } = play(() => g.step(DT), () => slideScene(g), 60, (i) => { if (i % 90 === 0) { g.keyDown("Space"); g.keyUp("Space"); } });
    for (const what of ["splash", "squeak", "pop", "cheer"]) expect(heard).toContain(what);
    expect(loudest).toBeGreaterThan(0.4);
  });

  it("the pipes splash at the bottom of the plughole and rush along", () => {
    const g = new PipesLevel(), { heard, loudest } = play(() => g.step(DT), () => pipesScene(g), 30);
    expect(heard).toContain("splash");
    expect(loudest).toBeGreaterThan(0.3);
  });

  it("the last lost thing in the pipes plays a goal's tune, not a ding", () => {
    const g = new PipesLevel(), ears = new Ears();
    LOST.slice(1).forEach((l) => g.found.add(l.name));
    ears.listen(pipesScene(g), DT);
    g.found.add(LOST[0].name);
    expect(names(ears.listen(pipesScene(g), DT))).toEqual(["cheer"]);
  });

  it("holding Space down is one squeak in the bath and the pipes", () => {
    for (const g of [new PipesLevel(), new DuckSim({ minX: -8, maxX: 8, minY: -3, maxY: 3 }, new THREE.Vector2(0, 1))]) {
      g.keyDown("Space");
      g.squeak = 0.5;
      g.keyDown("Space"); // the key repeating
      expect(g.squeak).toBe(0.5);
      g.keyUp("Space");
      g.keyDown("Space");
      expect(g.squeak).toBe(1);
    }
  });

  it("the kitchen bursts up and lands with a splash, and the tap can be heard", () => {
    const g = new KitchenLevel(new THREE.Vector2(0, 1)), { heard } = play(() => g.step(DT), () => kitchenScene(g), 6);
    expect(heard).toContain("splash");
    const quiet = kitchenScene(g).water.loud;
    g.turnTap();
    for (let i = 0; i < 180; i++) g.step(DT);
    expect(kitchenScene(g).water.loud).toBeGreaterThan(quiet + 0.2);
  });

  it("the garden stream splashes and squeaks", () => {
    const g = new GardenLevel(new THREE.Vector2(1, 0)), { heard } = play(() => g.step(DT), () => gardenScene(g), 20, (i) => { if (i % 100 === 50) g.squeak(); });
    for (const what of ["splash", "squeak"]) expect(heard).toContain(what);
  });

  it("the pool's red plug glugs and burps, and its whirlpool is louder close by", () => {
    const g = new PoolLevel();
    for (let i = 0; i < 180; i++) g.step(DT);
    g.place(g.red.x + 1, g.red.y);
    const { heard } = play(() => g.step(DT), () => poolScene(g), 25, (i) => { if (i === 60) g.stuff(3); });
    for (const what of ["glug", "burp"]) expect(heard).toContain(what);
    g.red.level = 1;
    g.place(g.red.x + 2, g.red.y);
    const near = poolScene(g).water.loud;
    g.place(20, -5);
    expect(poolScene(g).water.loud).toBeLessThan(near - 0.1);
  });
});

it("remembers that the sound is off, and only that", () => {
  expect(saveFrom('{"muted":true}').muted).toBe(true);
  expect(saveFrom('{"muted":"yes"}').muted).toBeUndefined();
  expect(saveFrom(null).muted).toBeUndefined();
});
