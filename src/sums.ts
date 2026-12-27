/**
 * Small sums every level needs: turning by the shortest way round, and random numbers that come out the same every run.
 * Part of the level kit (docs/level-kit.md): use these instead of writing them again.
 */

/** How far to turn (radians, -π..π) to get from the heading `from` to the heading `to`, by the shortest way round. */
export const angleTo = (to: number, from: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/**
 * Random numbers between 0 and 1, the same ones in the same order for the same seed (a whole number from 1 up), for
 * scenery, splashes and drops: a level looks the same on every visit and in every test.
 */
export function sceneRandom(seed: number): () => number {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}
