/**
 * The kitchen level's map and tuning: where the sink, the counter and what stands on it are, and the numbers that set
 * how it all feels. The floor's are in src/kitchenFloor.ts and the toys' in src/kitchenToys.ts; the rules that use
 * them are in src/kitchen.ts. Positions are Blender xy; heights are measured from the counter top.
 */
import { FLOOR } from "./kitchenFloor";

/** The room, in units (1 unit = 10 cm; the sink is storybook-sized). */
export const ROOM = {
  /** The sink's ends, the counter's far edge, and the front and back of both. */
  sinkMinX: -6, sinkMaxX: 6, edgeX: 30, minY: -3.5, maxY: 3.5,
  /** Counter top above the floor. */
  counterZ: -FLOOR.z,
  sinkDepth: 3,
  hole: { x: -3, y: -0.5, r: 0.55 },
  /** The tap on the back rim: where it stands, and where its stream lands. */
  tap: { x: 1.5, y: 1.6 },
  /** A chopping board lying on the counter: an island above the flood, with a dry middle. */
  board: { minX: 21.5, maxX: 26.5, minY: -3.5, maxY: -0.3, top: 0.5 },
  /** Jars on the counter: against the back, or with room for the duck on both sides, so nothing wedges beside them. */
  kettle: { x: 10.5, y: 3, r: 0.9, top: 2.1 },
  toaster: { minX: 10.9, maxX: 13, minY: -1.25, maxY: 0.15, top: 1.9 },
  coffee: { minX: 19.1, maxX: 21.1, minY: 2.2, maxY: 3.5, top: 3.6 },
  basil: { x: 28, y: 2.8, r: 0.6, top: 1.2 },
  magnet: { x: 24, y: -2 },
};

export const KITCHEN = {
  /** Water height with the plughole open, when it runs over the counter, and how deep the flood gets. */
  lowLevel: -1,
  floodLevel: 0.3,
  /** How fast (units/s) the sink fills, the counter's flood deepens, and it all drains again. */
  fillRate: 0.11,
  floodRate: 0.06,
  drainRate: 0.08,
  /** The flood's front edge runs along the counter as fast as a big wave rolls. */
  frontSpeed: 3,
  /** The water has to be this deep to float the duck. */
  floatDepth: 0.1,
  /** The river: its speed along the counter, the extra pull near the far edge and where that starts. */
  river: 1.1,
  edgePull: 1.4,
  edgePullFrom: 25,
  /** While it runs over, a glug from the tap sends a wave down the river this often (s). */
  glugEvery: 9,
  glugSize: 0.4,
  /** The tap: hitting the back of the sink within `tapReach` of it turns it; its stream pushes things outwards. */
  tapReach: 1.4,
  tapHit: 0.2,
  tapWait: 0.6,
  /** Or lean on it this long (s), having slid along to it. It turns once per visit. */
  tapLean: 0.35,
  tapRamp: 0.8,
  tapPush: 0.9,
  /** The open plughole draws floating things in, so the sponge finds it in the end wherever it's left. */
  drainPull: 0.35,
  /** Eddies along the sink's sides push the sponge back out, within this far of them, so the duck can get behind it. */
  sideEddy: 0.5,
  sideEddyReach: 2,
  /** The burst: seconds of rumbling, then the speed the duck is thrown up and sideways, and its spin (radians/s). */
  rumble: 0.7,
  burstUp: 9,
  burstAcross: 1.5,
  burstSpin: 9,
  /** Hopping: speed up and along (a duck already going faster keeps its speed), and gravity. High enough for Biscuit's bed from a dry floor. */
  hopUp: 5.4,
  hopAlong: 2.8,
  gravity: 12,
  /** Steering in the air: how fast the duck's speed can change (units/s per s). Without steering it flies on as it was going. */
  airAccel: 10,
  /** Forgiving hops: this long (s) after slipping off an edge the duck can still hop, and a hop asked for this long before landing happens as it lands. */
  coyote: 0.15,
  hopEarly: 0.15,
  /** A hop that comes down this little (units) short of the top of a step still makes it. */
  ledge: 0.2,
  /** Share of its speed the duck keeps on landing, and on each bounce of Biscuit's bed. */
  landKeep: 0.8,
  bounceKeep: 0.6,
  /** Drag afloat after letting go (the bath's is TUNING.settle): a longer glide, so there's still way on for a hop. It still stops within about a second. */
  settle: 4,
  /** Skidding on the wet counter: push, drag and turning (degrees/s). On the dry it waddles, slower and stopping sooner. */
  skidAccel: 4,
  skidDrag: 1.3,
  skidTurn: 260,
  dryAccel: 5,
  dryDrag: 3.5,
  /** Seconds the counter stays wet once the water has gone, and how far waves wet the chopping board's edge. */
  wetTime: 15,
  boardWet: 0.9,
  /** The duck's radius against posts, boxes and floating things. */
  duckR: 0.55,
  /** Riding over the counter's edge: at least this fast along, and this hop up, so the duck clears the foot of the falls. */
  edgeSpeed: 2.6,
  edgeUp: 1.5,
  /** Biscuit's bed is springy: landing on it throws the duck back up at this share of its speed (above `bedStill`), and hops from it go this high. */
  bedBounce: 0.6,
  bedStill: 2.5,
  bedHop: 7,
  /** Bursting out of the dog flap: speed out and up, the stream outside's speed, and seconds until the finale. */
  outAlong: 7,
  outUp: 3.5,
  gardenFlow: 1.6,
  finaleAfter: 3.2,
};

/** What stands on the counter: round things, then square ones. */
export const COUNTER_POSTS = [ROOM.kettle, ROOM.basil], COUNTER_BOXES = [ROOM.toaster, ROOM.coffee];
