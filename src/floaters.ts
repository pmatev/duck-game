/**
 * What the bath's water features share: a level that eases up and down as they turn on and off, little
 * floating bits (the tap's bubbles, the whirlpool's motes) carried on the water and kept inside the tub,
 * and a small fixed-seed generator so play tests see the same bits every run.
 * Plain logic in Blender's ground plane, used by src/tap.ts and src/whirlpool.ts.
 */
import type { Bounds } from "./sim";

/** The whole water's flow at (x, y) (units/s). */
export type FlowAt = (x: number, y: number) => { flowX: number; flowY: number };

/** A small thing floating on the water. */
export interface Floater { x: number; y: number; r: number; age: number }

/** `level` moved toward `target` at a steady rate that takes `ramp` seconds to cover 0..1. */
export function easeLevel(level: number, target: number, dt: number, ramp: number) {
  return level + Math.sign(target - level) * Math.min(Math.abs(target - level), dt / ramp);
}

/** Wraps one feature's own flow ({ x, y }) as a whole-water flow, for when it is the only thing stirring. */
export function onlyFlow(flowAt: (x: number, y: number) => { x: number; y: number }): FlowAt {
  return (x, y) => {
    const f = flowAt(x, y);
    return { flowX: f.x, flowY: f.y };
  };
}

/** Carry each floater `dt` seconds on `flowAt`, keeping it inside `b` by its radius, and age it. */
export function drift(floaters: Floater[], b: Bounds, flowAt: FlowAt, dt: number) {
  for (const p of floaters) {
    const f = flowAt(p.x, p.y);
    p.x = Math.min(b.maxX - p.r, Math.max(b.minX + p.r, p.x + f.flowX * dt));
    p.y = Math.min(b.maxY - p.r, Math.max(b.minY + p.r, p.y + f.flowY * dt));
    p.age += dt;
  }
}

/** A small fixed-seed generator (Park-Miller): numbers in [0, 1), the same sequence for the same seed. */
export function seededRandom(seed: number): () => number {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}
