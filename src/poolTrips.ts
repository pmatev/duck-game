/**
 * The blue plug's game in the swimming pool: the duck lets itself be gulped down, three fountains light up in turn, and
 * Space picks which one shoots it out: over the diving board, in the baby pool or onto a sleeping hen's lilo.
 * The places and their numbers; src/pool.ts moves the duck.
 */
export type PlaceName = "board" | "baby" | "lilo";
export interface Place {
  name: PlaceName; label: string;
  /** Where the fountain is, and where the duck comes down (z: how high that is). */
  fountain: { x: number; y: number }; x: number; y: number; z: number;
}

export const PLACES: readonly Place[] = [
  { name: "board", label: "The diving board", fountain: { x: 21.5, y: -2 }, x: 25, y: -2, z: 5 },
  { name: "baby", label: "The baby pool", fountain: { x: 35.4, y: -9 }, x: 34.4, y: -9.6, z: 1.1 },
  { name: "lilo", label: "The sleepy lilo", fountain: { x: 9, y: -11 }, x: 9, y: -14.5, z: 0.45 },
];

export const TRIP = {
  /** Seconds the plug stays out if nobody goes down. */
  time: 25,
  /** Down the pipe: seconds before the fountains light up, for each one's turn, and before it goes by itself. */
  under: 0.6, turn: 0.8, most: 7.2,
  /** Seconds of rumbling once picked, and how much higher than the place it flies. */
  rumble: 0.7, over: 5,
  /** The diving board: how hard each bounce is (the last is the dive), and the dive's speed out over the water. */
  bounces: [8, 11, 15], dive: 7.5,
  /** The baby pool's size, and the duck's speed in it; the lilo (two circles this big, this far either side
   * of its middle), where on it the duck sits, its speed, and how fast the duck hops off it. */
  baby: 3.2, dabble: 3, lilo: 1.55, half: 1.15, seat: -0.8, cruise: 7.5, off: 4,
} as const;

export interface Trip {
  phase: "under" | "pick" | "rumble" | "fly" | "there" | "back";
  /** Seconds in this phase, the place (picked, or lit just now), and bounces on the board so far. */
  t: number; at: number; bounces: number;
}
