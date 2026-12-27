/**
 * The swimming pool's twenty goals: tricks with the toys that are there anyway. src/pool.ts notices when one is done,
 * src/goals.ts remembers it. Each has a picture (public/goals/pool/<id>.jpg, from scripts/goal-pictures.mjs).
 */
import type { Goal } from "./goals";

export const GOAL = {
  /** Toys down the red plughole in one go: for the first goal, the feast and the banquet. (The trick is to gather them round the plug before pulling it.) */
  feed: 3, feast: 8, banquet: 10,
  /** Ducklings in line for the first goal, and seconds to line up all ten for the quick one. */
  line: 3, quick: 40,
  /** How near the middle of a rubber ring counts as in it, and how far along the pool its far end begins. */
  ring: 0.95, farEnd: -25,
  /** How fast a drifting lilo is pushed clear of things (units/s). */
  easeOut: 9,
} as const;

/** From easy to hard: the first eight need no skill, the last four a lot. */
export const POOL_GOALS = [
  { id: "feed", label: "Feed the red plughole 3 toys" },
  { id: "pop", label: "Go down a plughole and pop back out" },
  { id: "burp", label: "Ride the plughole's burp up into the air" },
  { id: "fling", label: "Get flung by the yellow whirlpool" },
  { id: "three", label: "Get 3 ducklings in line behind you" },
  { id: "baby", label: "Paddle in the baby pool" },
  { id: "lilo", label: "Wake the hen on her lilo" },
  { id: "dive", label: "Dive off the diving board" },
  { id: "ring", label: "Hop into a rubber ring" },
  { id: "feast", label: "Feed the red plughole 8 toys in one go" },
  { id: "strike", label: "Knock down all ten bottles in one go" },
  { id: "bowl", label: "Go bowling with the lilo" },
  { id: "line", label: "Get all ten ducklings in line" },
  { id: "far", label: "Get flung to the far end without paddling" },
  { id: "whirls", label: "Have four whirlpools going at once" },
  { id: "giant", label: "Pull the giant plug" },
  { id: "bank", label: "Bounce off the side, then hit a bottle" },
  { id: "quick", label: "Line up all ten ducklings in 40 seconds" },
  { id: "banquet", label: "Feed the red plughole 10 toys in one go" },
  { id: "bullseye", label: "Dive off the board into a rubber ring" },
] as const satisfies readonly Goal[];

export type PoolGoal = (typeof POOL_GOALS)[number]["id"];
