/**
 * The kitchen (?level=kitchen), rough version: the sink, the counter and the floor. The pipe bursts the duck up through
 * the plughole into a sink full of washing-up. Push the sponge over the plughole, turn the tap on, and the
 * sink fills until it spills: a flood runs along the counter as a river, with waves to surf, to the
 * counter's far edge, over which it falls to the floor (src/kitchenFloor.ts) and floods that too. The way out is
 * the dog flap. When the water goes the counter is left wet (the duck skids) and then dry (it hops: out of the
 * sink, squeaking is a hop).
 *
 * Plain logic on a fixed timestep, so tests can inspect it; src/kitchenView.ts draws it.
 * Positions are Blender xy; heights are measured from the counter top (z = 0 there, the sink is below it).
 */
import * as THREE from "three";
import { easeLevel } from "./floaters";
import { FLOOR, FLOOR_BOUNDS, KitchenFloor, FLOOR_POSTS, LAKE } from "./kitchenFloor";
import { Bubbles, BUBBLES, onPan, onShelf, onTray, Scales, SCALES, SHELF, TRAY } from "./kitchenToys";
import { DuckSim, EDGE_PAD, MAX_DT, type Bounds } from "./sim";
import { Waves } from "./waves";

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

/** `bubble`: riding one up. `tray`: on the baking tray, off the shelf and across the floor. `out`: through the dog flap, flying and then floating off down the garden. */
export type Mode = "burst" | "air" | "water" | "land" | "bubble" | "tray" | "out";
export type ToyKind = "sponge" | "bowl" | "cup" | "lemon" | "orange" | "ball" | "dogBowl" | "tray";
/** Something floating: the duck shoves it, the river carries it. `z` is its height, for when it falls. `held`: part of a toy for now (the scales' oranges, the tray), so it goes where that puts it; `away`: not out yet. */
export interface Toy { kind: ToyKind; r: number; pos: THREE.Vector2; vel: THREE.Vector2; z: number; vz: number; held?: boolean; away?: boolean }

const TOYS: [ToyKind, number, number, number][] = [
  ["sponge", 0.7, 3.6, -1.7], ["bowl", 0.9, -0.4, -2.2], ["cup", 0.55, 4.4, 1.5], ["lemon", 0.4, -4.6, 1.9], ["orange", 0.5, -1.2, 2.3],
  ["ball", 0.65, 47.5, -3], ["dogBowl", 0.95, 41, -9.5],
];

/** The to-do list. The note shows the goals of the part of the kitchen the duck is in. */
export const GOALS = [
  { name: "plug", part: "sink", label: "Push the sponge over the plughole" },
  { name: "tap", part: "sink", label: "Bump the tap on" },
  { name: "overflow", part: "sink", label: "Make the sink overflow" },
  { name: "surf", part: "counter", label: "Surf along the counter" },
  { name: "magnet", part: "counter", label: "Hop up for the fridge magnet" },
  { name: "scales", part: "counter", label: "Get flung by the kitchen scales" },
  { name: "bubble", part: "counter", label: "Ride a bubble up to the top shelf" },
  { name: "edge", part: "counter", label: "Get down to the floor" },
  { name: "shelf", part: "shelf", label: "Find the magnet on the top shelf" },
  { name: "tray", part: "shelf", label: "Sledge off the shelf on the baking tray" },
  { name: "washer", part: "floor", label: "Set off the washing machine" },
  { name: "bounce", part: "floor", label: "Bounce up for the magnet over Biscuit's bed" },
  { name: "flap", part: "floor", label: "Surf out through the dog flap" },
] as const;
export type GoalName = (typeof GOALS)[number]["name"];

/** What stands on the counter: round things, then square ones. */
export const COUNTER_POSTS = [ROOM.kettle, ROOM.basil], COUNTER_BOXES = [ROOM.toaster, ROOM.coffee];
/** What the river parts round, as posts. */
const PARTS = [...COUNTER_POSTS, ...COUNTER_BOXES.map((o) => ({ x: (o.minX + o.maxX) / 2, y: (o.minY + o.maxY) / 2, r: (o.maxX - o.minX + o.maxY - o.minY) / 4 }))];
const inside = (o: Bounds, x: number, y: number) => x > o.minX && x < o.maxX && y > o.minY && y < o.maxY;

const WHOLE: Bounds = { minX: ROOM.sinkMinX, maxX: ROOM.edgeX, minY: ROOM.minY, maxY: ROOM.maxY };
const SINK: Bounds = { ...WHOLE, maxX: ROOM.sinkMaxX };
const clamp = THREE.MathUtils.clamp;

export class KitchenLevel {
  mode: Mode = "burst";
  /** Seconds in the current mode. */
  modeFor = 0;
  /** The duck's height (its waterline or belly), and vertical speed while in the air. */
  z = -ROOM.sinkDepth;
  vz = 0;
  /** The water's height (0 = level with the counter top), and how far along the counter the flood has run. */
  level = KITCHEN.lowLevel;
  front = ROOM.sinkMaxX;
  /** Seconds the counter will stay wet. */
  wetFor = 0;
  /** How far along it got wet. */
  wetTo = ROOM.sinkMaxX;
  plugged = false;
  tapOn = false;
  tapLevel = 0;
  finished = false;
  /** Set for the one step in which the duck splashed down: how hard (0..1). */
  splashed = 0;
  hopped = false;
  hops = 0;
  t = 0;
  readonly done = new Set<GoalName>();
  toys: Toy[] = [];
  readonly sim: DuckSim;
  /** What the sim keeps the duck inside: the sink, or once it has spilled the whole counter. */
  private readonly bounds: Bounds = { ...SINK };
  /** Waves bounce inside the sink until it spills over, then roll the whole length of the counter. */
  readonly sinkWaves = new Waves(SINK);
  readonly allWaves = new Waves(WHOLE);
  readonly floor = new KitchenFloor();
  readonly scales = new Scales();
  readonly bubbles = new Bubbles();
  /** The scales' oranges, used in turn. */
  private oranges: Toy[] = [];
  /** Did a bubble bring the duck up to where it is now? */
  private bubbled = false;
  /** Seconds since the burst began to rumble (for drawing its jet of water). */
  sinceBurst = 0;
  private tapWait = 0;
  private leaning = 0;
  private nextGlug = 0;
  private spinning = 0;
  /** Seconds since the duck last stood on something it slipped or bounced off (Infinity after a hop), and whether that was Biscuit's bed. */
  private sinceStood = Infinity;
  private stoodOnBed = false;
  /** Seconds left of a hop asked for in the air. */
  private hopWanted = 0;
  private fresh = false;
  /** Seconds since the duck was last surfing on the floor. */
  private sinceSurf = Infinity;

  constructor(forward: THREE.Vector2) {
    this.sim = new DuckSim(this.bounds, forward);
    this.sim.settle = KITCHEN.settle;
    this.restart();
  }

  restart() {
    Object.assign(this.bounds, SINK);
    this.sim.teleport(ROOM.hole.x, ROOM.hole.y, 0);
    this.setMode("burst");
    this.z = -ROOM.sinkDepth;
    this.vz = this.sinceBurst = this.tapLevel = this.tapWait = this.leaning = this.wetFor = this.splashed = this.hops = this.hopWanted = 0;
    this.sinceStood = Infinity;
    this.level = KITCHEN.lowLevel;
    this.front = this.wetTo = ROOM.sinkMaxX;
    this.plugged = this.tapOn = this.finished = this.hopped = this.fresh = false;
    this.sinceSurf = Infinity;
    this.done.clear();
    this.sinkWaves.reset();
    this.allWaves.reset();
    this.floor.reset();
    this.scales.reset();
    this.bubbles.reset();
    this.bubbled = false;
    this.toys = TOYS.map(([kind, r, x, y]) => ({ kind, r, pos: new THREE.Vector2(x, y), vel: new THREE.Vector2(), z: this.waterAt(x, y) ?? this.groundAt(x, y), vz: 0 }));
    // The scales' oranges, and the tray up on the shelf
    const held = (kind: ToyKind, r: number, x: number, y: number, away: boolean): Toy => ({ kind, r, pos: new THREE.Vector2(x, y), vel: new THREE.Vector2(), z: SHELF.top, vz: 0, held: true, away });
    this.oranges = Array.from({ length: SCALES.oranges }, (_, i) => held("orange", SCALES.orangeR, SCALES.farX, SHELF.minY, i > 0));
    this.toys.push(...this.oranges, held("tray", 1.15, TRAY.x, TRAY.y, false));
  }

  private setMode(mode: Mode) { this.mode = mode; this.modeFor = 0; }

  get flooding() { return this.level > 0; }
  /** Is the duck down on the floor (or falling to it)? */
  get onFloor() { return this.sim.pos.x >= ROOM.edgeX; }
  /** The waves where the duck is. */
  get waves() { return this.wavesAt(this.sim.pos.x); }
  wavesAt(x: number) { return x >= ROOM.edgeX ? this.floor.waves : this.flooding ? this.allWaves : this.sinkWaves; }

  /** Squeak; out of the sink, that's a hop (just after slipping off an edge too, and just before landing it's saved up). */
  squeak() {
    if (this.mode === "burst" || this.mode === "out") return;
    this.sim.squeakNow();
    if (this.mode === "bubble") { this.popBubble(); return; }
    if (this.mode === "tray" || this.sim.pos.x <= ROOM.sinkMaxX) return;
    if (this.mode !== "air" || this.sinceStood <= KITCHEN.coyote) this.hop();
    else this.hopWanted = KITCHEN.hopEarly;
  }

  keyDown(code: string) {
    const again = this.sim.keys.has(code); // a held key repeats: that's one squeak, not many
    this.sim.keys.add(code);
    if (code === "Space" && !again) this.squeak();
  }

  private hop() {
    const s = this.sim, { wish, strength } = s.wishedDirection();
    // The duck takes its speed with it: off the way the player is steering, or else straight on
    if (wish.lengthSq() > 0) {
      const carried = this.mode === "water" ? s.flow.clone() : new THREE.Vector2();
      const along = Math.max(KITCHEN.hopAlong * strength, s.vel.clone().sub(carried).dot(wish));
      s.heading = Math.atan2(wish.y, wish.x);
      s.vel.copy(wish).multiplyScalar(along).add(carried);
    }
    s.surfing = false;
    const springy = this.mode === "air" ? this.stoodOnBed : this.onBed();
    this.vz = springy ? KITCHEN.bedHop : KITCHEN.hopUp;
    this.hopped = true;
    this.hops++;
    this.takeOff();
  }

  /** Into the air. `slippedOff`: what it slid off, rather than hopping, so for a moment it still can. */
  private takeOff(slippedOff?: "bed" | "step") {
    this.setMode("air");
    this.spinning = 0;
    this.hopWanted = 0;
    this.sinceStood = slippedOff ? 0 : Infinity;
    this.stoodOnBed = slippedOff === "bed";
  }

  private onBed() { return this.onFloor && this.floor.onBed(this.sim.pos.x, this.sim.pos.y); }

  /** The solid ground's height at (x, y): for something at height `z`, the shelf, the top of an appliance or the scales' pan if it's above them. */
  groundAt(x: number, y: number, z = -Infinity) {
    if (x >= ROOM.edgeX) return this.floor.groundAt(x, y, z);
    if (z >= SHELF.top - 0.1 && onShelf(x, y)) return SHELF.top;
    for (const o of COUNTER_POSTS) if (z >= o.top - 0.1 && Math.hypot(x - o.x, y - o.y) < o.r) return o.top;
    for (const o of COUNTER_BOXES) if (z >= o.top - 0.1 && inside(o, x, y)) return o.top;
    if (z >= this.scales.panTop - 0.1 && onPan(x, y)) return this.scales.panTop;
    if (x < ROOM.sinkMaxX) return -ROOM.sinkDepth;
    const b = ROOM.board;
    return x > b.minX && x < b.maxX && y > b.minY && y < b.maxY ? b.top : 0;
  }

  /** The still water's height at (x, y), or null where there is none (or too little to float on). */
  waterAt(x: number, y: number, z = -Infinity): number | null {
    if (x >= ROOM.edgeX) return this.floor.waterAt(x, y);
    if (x >= ROOM.sinkMaxX && x > this.front) return null;
    return this.level - this.groundAt(x, y, z) >= KITCHEN.floatDepth ? this.level : null;
  }

  /** Is the ground at (x, y) wet (slippery)? The chopping board only round the edges the river laps at. */
  wetAt(x: number, y: number) {
    if (this.wetFor <= 0 || x > this.wetTo || x >= ROOM.edgeX) return false;
    const b = ROOM.board;
    if (this.groundAt(x, y) < b.top) return true;
    return Math.min(x - b.minX, b.maxX - x, b.maxY - y) < KITCHEN.boardWet;
  }

  /** The river (without its waves): out of the sink, round the appliances and past the chopping board, faster at the edge. */
  riverAt(x: number, y: number) {
    const k = KITCHEN, out = new THREE.Vector2();
    if (this.level <= 0 || x > this.front) return out;
    const full = Math.min(1, this.level / (0.8 * k.floodLevel));
    const speed = full * (k.river * clamp((x - 2) / 4, 0, 1) + k.edgePull * clamp((x - k.edgePullFrom) / (ROOM.edgeX - k.edgePullFrom), 0, 1));
    out.x = speed;
    // Round each thing in it, as water flows round a post
    for (const j of PARTS) {
      const dx = x - j.x, dy = y - j.y, r2 = Math.max(dx * dx + dy * dy, j.r * j.r), a = (speed * j.r * j.r) / (r2 * r2);
      out.x -= a * (dx * dx - dy * dy);
      out.y -= a * 2 * dx * dy;
    }
    // The board turns the river aside into the channel behind it
    const b = ROOM.board, ahead = b.minX - x;
    if (y < b.maxY + 0.6 && ahead > 0 && ahead < 3.5) {
      const near = 1 - ahead / 3.5;
      out.x *= 1 - 0.8 * near;
      out.y += 1.3 * speed * near;
    }
    return out;
  }

  /** All the currents at (x, y): the river and the tap's stream, or the floor's. */
  private currentAt(x: number, y: number) {
    return x >= ROOM.edgeX ? this.floor.currentAt(x, y) : this.riverAt(x, y).add(this.tapFlowAt(x, y));
  }

  /** The tap's stream pushing outwards from where it lands. */
  private tapFlowAt(x: number, y: number) {
    const d = new THREE.Vector2(x - ROOM.tap.x, y - ROOM.tap.y), r = d.length();
    return r < 1e-6 ? d.set(0, 0) : d.multiplyScalar((this.tapLevel * KITCHEN.tapPush * Math.exp(-((r / 1.6) ** 2)) * Math.min(1, r / 0.4)) / r);
  }

  step(dt: number) {
    dt = Math.min(Math.max(dt, 0), MAX_DT);
    if (!(dt > 0)) return;
    this.t += dt;
    this.modeFor += dt;
    this.sinceBurst += dt;
    this.splashed = 0;
    this.hopped = false;
    this.runWater(dt);
    this.floor.step(dt, this.flooding && this.front >= ROOM.edgeX);
    this.moveBounds(dt);
    if (this.mode === "burst") this.rumble();
    else if (this.mode === "water") this.float(dt);
    else if (this.mode === "land") this.slide(dt);
    else if (this.mode === "bubble") this.riseInBubble(dt);
    else if (this.mode === "tray") this.rideTray(dt);
    else if (this.mode === "out") this.leave(dt);
    else this.fly(dt);
    this.playToys(dt);
    this.moveToys(dt);
    (this.flooding ? this.allWaves : this.sinkWaves).update(dt);
    /** Is the duck at a magnet over something `top` high (and not flying past far above it)? */
    const near = (m: { x: number; y: number }, top: number) => Math.hypot(this.sim.pos.x - m.x, this.sim.pos.y - m.y) < 0.9 && this.z >= top - 0.01 && this.z < top + 1.5;
    if (near(ROOM.magnet, ROOM.board.top)) this.done.add("magnet");
    if (near(SHELF.magnet, SHELF.top)) this.done.add("shelf");
    if (near(FLOOR.magnet, FLOOR.z + FLOOR.bed.top + FLOOR.magnet.above - 0.9)) this.done.add("bounce");
  }

  /** The tap fills the sink if the plughole is blocked; over the top, the flood runs off along the counter. */
  private runWater(dt: number) {
    const k = KITCHEN, was = this.level;
    this.tapWait = Math.max(0, this.tapWait - dt);
    this.tapLevel = easeLevel(this.tapLevel, this.tapOn ? 1 : 0, dt, k.tapRamp);
    if (this.plugged && this.tapOn) this.level = Math.min(k.floodLevel, was + (was < 0 ? k.fillRate : k.floodRate) * dt);
    // Tap off: the counter drains but a plugged sink stays brim-full
    else this.level = Math.max(this.plugged ? Math.min(was, 0) : k.lowLevel, was - k.drainRate * dt);
    if (was <= 0 && this.level > 0) {
      // Over it goes: the waves in the sink carry on, now free to roll along the counter
      this.allWaves.reset();
      const s = this.sinkWaves, a = this.allWaves;
      for (let j = 0; j < s.ny; j++) a.h.set(s.h.subarray(j * s.nx, (j + 1) * s.nx), j * a.nx);
      this.front = ROOM.sinkMaxX;
      this.fresh = true;
    } else if (was > 0 && this.level <= 0) {
      this.sinkWaves.reset();
      this.front = ROOM.sinkMaxX;
    }
    if (!this.flooding) {
      this.wetFor = Math.max(0, this.wetFor - dt);
      if (this.wetFor === 0) this.wetTo = ROOM.sinkMaxX;
      return;
    }
    if (this.level < k.floatDepth && this.fresh) return; // still brimming
    if (this.fresh) {
      // The spill: a big wave leads the flood down the counter
      this.fresh = false;
      this.done.add("overflow");
      this.surge(1);
      this.nextGlug = k.glugEvery;
    }
    this.front = Math.min(ROOM.edgeX, this.front + k.frontSpeed * dt);
    this.wetTo = Math.max(this.wetTo, this.front);
    this.wetFor = k.wetTime;
    this.nextGlug -= dt;
    if (this.nextGlug <= 0 && this.tapOn) { this.nextGlug = k.glugEvery; this.surge(k.glugSize); }
  }

  /** A wave as wide as the counter, rolling out of the sink. */
  surge(size: number) {
    for (const y of [-2.2, 0, 2.2]) this.allWaves.launch(ROOM.sinkMaxX - 3, y, 0, 0.45 * size);
  }

  /** Keep the duck in the sink until there's water over its rim; the counter's far edge is open. */
  private moveBounds(dt: number) {
    if (this.onFloor) { Object.assign(this.bounds, FLOOR_BOUNDS); return; }
    this.bounds.minX = SINK.minX; this.bounds.minY = SINK.minY; this.bounds.maxY = SINK.maxY;
    const inSink = this.sim.pos.x <= ROOM.sinkMaxX;
    // (easing in, so a duck caught over the rim slips into the sink rather than jumping there; one brought by a bubble is well above it)
    if (inSink && this.level < KITCHEN.floatDepth && !(this.mode === "bubble" || (this.bubbled && this.z > 0.3))) this.bounds.maxX = Math.max(ROOM.sinkMaxX, Math.min(this.bounds.maxX, this.sim.pos.x + EDGE_PAD) - 3 * dt);
    else this.bounds.maxX = ROOM.edgeX + 5;
  }

  private rumble() {
    if (this.modeFor < KITCHEN.rumble) return;
    this.setMode("air");
    this.z = this.level;
    this.vz = KITCHEN.burstUp;
    this.sim.vel.set(KITCHEN.burstAcross, 0.3);
    this.spinning = KITCHEN.burstSpin;
    this.sim.squeakNow();
  }

  private float(dt: number) {
    const s = this.sim;
    const wave = this.waves.sample(s.pos.x, s.pos.y);
    const cur = this.currentAt(s.pos.x, s.pos.y);
    s.step(dt, { ...wave, flowX: wave.flowX + cur.x, flowY: wave.flowY + cur.y, waveFlowX: wave.flowX, waveFlowY: wave.flowY });
    if (s.caught && !this.onFloor && s.pos.x > ROOM.sinkMaxX - 1) this.done.add("surf");
    if (s.release > 0) this.waves.launch(s.pos.x, s.pos.y, s.releaseHeading, s.release);
    if (this.overEdge()) return;
    if (this.onFloor) {
      this.feelForWasher(dt);
      this.sinceSurf = s.surfing || s.caught ? 0 : this.sinceSurf + dt;
      if (this.pushFlap(this.sinceSurf < LAKE.flapGrace)) return;
      this.z = this.floor.level;
    } else {
      this.feelForTap(dt);
      this.z = this.level;
    }
    this.block();
    if (this.overEdge()) return; // (shoved over it)
    const w = this.waterAt(s.pos.x, s.pos.y);
    if (w === null) { this.z = Math.max(this.z, this.groundAt(s.pos.x, s.pos.y)); this.vz = 0; if (s.pos.x < ROOM.sinkMaxX) this.takeOff(); else this.setMode("land"); }
  }

  /** Bumping the back of the sink by the tap turns it, and so does leaning there; then not again until the duck has let go. */
  private feelForTap(dt: number) {
    const s = this.sim, k = KITCHEN, h = s.hit;
    if (Math.abs(s.pos.x - ROOM.tap.x) > k.tapReach || s.pos.y < ROOM.maxY - EDGE_PAD - 0.3) { this.leaning = 0; return; }
    const bumped = this.leaning !== Infinity && !!h && h.axis === "y" && h.away === -1 && h.strength >= k.tapHit && this.tapWait <= 0;
    const { wish } = s.wishedDirection();
    const was = this.leaning;
    if (wish.y > 0.5) this.leaning += dt;
    if (bumped || (was < k.tapLean && this.leaning >= k.tapLean)) { this.turnTap(); this.leaning = Infinity; }
  }

  /** Pushing at the front of the washing machine, afloat or not. */
  private feelForWasher(dt: number) {
    const s = this.sim, h = s.hit;
    const touching = Math.abs(s.pos.x - FLOOR.washer.x) < LAKE.washerReach && s.pos.y > FLOOR.maxY - EDGE_PAD - 0.6;
    const { wish } = s.wishedDirection();
    if (this.floor.feelForWasher(dt, touching, wish.y > 0.5, !!h && h.axis === "y" && h.away === -1 && h.strength >= KITCHEN.tapHit)) this.done.add("washer");
  }

  /** Against the dog flap: surfing a wave bangs it open, and out the duck goes. Anything less just rattles it. */
  private pushFlap(surfing: boolean) {
    const s = this.sim, f = this.floor;
    if (!f.atFlap(s.pos.y) || s.pos.x < FLOOR.maxX - EDGE_PAD - (surfing ? 0.3 : 0.01)) return false;
    if (!surfing || Math.cos(s.heading) < 0.3) { // (waves roll back off the door too: riding one of those is no way out)
      if (s.hit && s.hit.axis === "x") f.knockFlap(s.hit.strength);
      return false;
    }
    f.knockFlap(4);
    this.done.add("flap");
    s.surfing = false;
    s.heading = 0;
    s.vel.set(KITCHEN.outAlong, 0);
    this.vz = KITCHEN.outUp;
    s.squeakNow();
    this.setMode("out");
    return true;
  }

  /** Out in the garden: flying, then floating off on the water that burst out too. */
  private leave(dt: number) {
    const s = this.sim, k = KITCHEN, flying = this.z > FLOOR.gardenZ;
    if (flying) {
      this.vz -= k.gravity * dt;
      this.z = Math.max(FLOOR.gardenZ, this.z + this.vz * dt);
      if (this.z === FLOOR.gardenZ) { this.splashed = 0.9; s.bump = Math.max(s.bump, 0.7); }
    } else s.vel.x += (k.gardenFlow - s.vel.x) * (1 - Math.exp(-2.5 * dt));
    // (squeezing in from the flap's edges)
    s.pos.y += (clamp(s.pos.y, FLOOR.flap.y - 0.5, FLOOR.flap.y + 0.5) - s.pos.y) * (1 - Math.exp(-12 * dt));
    this.coast(dt);
    if (this.modeFor >= k.finaleAfter) this.finished = true;
  }

  turnTap() {
    this.tapOn = !this.tapOn;
    this.tapWait = KITCHEN.tapWait;
    if (this.tapOn) this.done.add("tap");
  }

  /** On the ground with no water to float on: skids on the wet, waddles on the dry. */
  private slide(dt: number) {
    const s = this.sim, k = KITCHEN, wasOnBed = this.onBed();
    const wet = this.z === SHELF.top || (this.z <= ROOM.board.top + 0.01 && this.wetAt(s.pos.x, s.pos.y)); // (the shelf is polished)
    const { wish, strength } = s.wishedDirection();
    const before = s.heading;
    if (wish.lengthSq() > 0) {
      this.turnTo(wish, dt);
      s.vel.addScaledVector(wish, (wet ? k.skidAccel : k.dryAccel) * strength * dt);
      s.stillFor = 0;
    } else s.stillFor = s.vel.length() < 0.05 ? s.stillFor + dt : 0;
    s.vel.multiplyScalar(Math.exp(-(wet ? k.skidDrag : k.dryDrag) * dt));
    this.coast(dt);
    s.turnRate = (s.heading - before) / dt;
    if (this.onFloor) this.feelForWasher(dt);
    if (this.overEdge()) return;
    const ground = this.groundAt(s.pos.x, s.pos.y, this.z), w = this.waterAt(s.pos.x, s.pos.y, this.z);
    if (w !== null && this.z <= w + 0.02) this.splashDown(0.2);
    else if (ground < this.z - 0.02) { this.vz = 0; this.takeOff(wasOnBed ? "bed" : "step"); } // slid off a step
  }

  /** Turn the beak towards `wish`, out of the water. */
  private turnTo(wish: THREE.Vector2, dt: number) {
    const s = this.sim, target = Math.atan2(wish.y, wish.x), d = Math.atan2(Math.sin(target - s.heading), Math.cos(target - s.heading));
    const most = THREE.MathUtils.degToRad(KITCHEN.skidTurn) * dt;
    s.heading += clamp(d, -most, most);
  }

  /** Steering in the air (not while the burst spins it): bends the duck's flight without slowing it; let go and it flies straight on. */
  private steerInAir(dt: number) {
    const s = this.sim, k = KITCHEN, { wish, strength } = s.wishedDirection();
    if (this.spinning || wish.lengthSq() === 0) return;
    this.turnTo(wish, dt);
    const change = wish.clone().multiplyScalar(Math.max(k.hopAlong * strength, s.vel.dot(wish))).sub(s.vel);
    s.vel.add(change.clampLength(0, k.airAccel * strength * dt));
  }

  private fly(dt: number) {
    const s = this.sim;
    this.sinceStood += dt;
    this.steerInAir(dt);
    this.vz -= KITCHEN.gravity * dt;
    this.z += this.vz * dt;
    s.heading += this.spinning * dt;
    s.turnRate = 0;
    s.stillFor = 0;
    // (land before moving on: a step's side only stops a duck that is below its top)
    if (this.vz <= 0 && this.touchDown()) {
      if (this.hopWanted > 0 && s.pos.x > ROOM.sinkMaxX) this.hop();
      return;
    }
    this.hopWanted = Math.max(0, this.hopWanted - dt);
    this.coast(dt);
    this.overEdge();
  }

  /** Falling, has the duck reached the water or the ground? */
  private touchDown() {
    // (from as high as it was a moment ago, so a fast fall doesn't pass through the shelf, and up a step it only just missed)
    const s = this.sim, from = this.z + Math.max(KITCHEN.ledge, -this.vz / 30), w = this.waterAt(s.pos.x, s.pos.y, from), ground = this.groundAt(s.pos.x, s.pos.y, from);
    if (w !== null) {
      if (this.z > w) return false;
      this.splashDown(Math.min(1, -this.vz / 8));
      return true;
    }
    if (this.z > ground) return false;
    this.z = ground;
    if (ground === SHELF.top && this.bubbled) this.done.add("bubble");
    this.bubbled = false;
    if (this.onBed() && -this.vz > KITCHEN.bedStill) {
      this.vz *= -KITCHEN.bedBounce;
      s.vel.multiplyScalar(KITCHEN.bounceKeep);
      this.sinceStood = 0; // (hopping just after the bounce counts as off the bed)
      this.stoodOnBed = true;
      s.bump = Math.max(s.bump, 0.6);
      return true;
    }
    s.vel.multiplyScalar(KITCHEN.landKeep); // a belly flop takes some of the speed out of it
    s.bump = Math.max(s.bump, Math.min(0.6, -this.vz / 10));
    this.setMode("land");
    return true;
  }

  private splashDown(strength: number) {
    const s = this.sim;
    this.z = this.waterAt(s.pos.x, s.pos.y) ?? this.z;
    this.splashed = strength;
    s.bump = Math.max(s.bump, strength);
    this.setMode("water");
    this.bubbled = false;
    if (strength > 0.4) this.waves.splash(s.pos.x, s.pos.y, 0.35 * strength, 0.9, 0.9);
  }

  /** Move the duck along by its speed outside the water (the sim does this in it), and fade its squeak and bump. */
  private coast(dt: number) {
    const s = this.sim, b = this.bounds;
    s.t += dt;
    s.hit = null;
    s.caught = false;
    s.surfing = false;
    s.runUp = s.release = 0;
    s.flow.set(0, 0);
    s.squeak = Math.max(0, s.squeak - 2.5 * dt);
    s.bump = Math.max(0, s.bump - 3 * dt);
    s.paddle = Math.max(0, s.paddle - 5 * dt);
    s.pos.addScaledVector(s.vel, dt);
    if (this.mode === "out") return;
    for (const [axis, lo, hi] of [["x", b.minX + EDGE_PAD, b.maxX - EDGE_PAD], ["y", b.minY + EDGE_PAD, b.maxY - EDGE_PAD]] as const) {
      if (s.pos[axis] < lo) { s.pos[axis] = lo; s.vel[axis] = Math.abs(s.vel[axis]) * 0.3; }
      if (s.pos[axis] > hi) { s.pos[axis] = hi; s.vel[axis] = -Math.abs(s.vel[axis]) * 0.3; }
    }
    this.block();
  }

  /** Keep the duck out of whatever stands on the counter and the floor unless it's above them. */
  private block() {
    const s = this.sim;
    // Hopping up beside an island, it is held at the side only until it's high enough, then carries on over
    const flying = this.mode === "air", rising = flying && this.vz > 0;
    const towards = s.vel.clone(), bottle = BUBBLES.bottle;
    const posts = pushOffPosts(s.pos, s.vel, KITCHEN.duckR, this.z);
    const hit = Math.max(posts, pushOffIslands(s.pos, rising ? s.vel.clone() : s.vel, KITCHEN.duckR, this.z + (flying ? KITCHEN.ledge : 0), this.scales.tilt > 0.3));
    const dx = bottle.x - s.pos.x, dy = bottle.y - s.pos.y, d = Math.hypot(dx, dy);
    this.atBottle = this.z < bottle.top && d < bottle.r + KITCHEN.duckR + 0.05 ? { x: dx / d, y: dy / d, hit: Math.max(0, (towards.x * dx + towards.y * dy) / d) } : null;
    if (hit > 0.4) s.bump = Math.max(s.bump, Math.min(1, hit / 2));
  }

  /** The bottle, while the duck is against it: which way it is, and how fast the duck was going at it. */
  private atBottle: { x: number; y: number; hit: number } | null = null;

  /** The scales, the bottle and the bubbles. */
  private playToys(dt: number) {
    const s = this.sim, k = SCALES, { scales, bubbles } = this;
    const sat = this.mode === "land" && onPan(s.pos.x, s.pos.y) && this.z >= scales.panTop - 0.1 && this.z < 2;
    scales.step(dt, sat);
    const orange = this.oranges.find((o) => o.held && !o.away);
    if (orange) { const at = scales.orange(); orange.pos.set(at.x, at.y); orange.z = at.z; }
    if (scales.landed) {
      if (orange) {
        // It bounces out into the river, and the next one rolls up to the shelf's edge
        orange.held = false;
        orange.vz = 3;
        orange.vel.set(1.4, -1.6);
        const next = this.oranges.find((o) => o.held) ?? this.oranges.filter((o) => o !== orange).sort((p, q) => q.pos.distanceTo(s.pos) - p.pos.distanceTo(s.pos))[0];
        next.held = true;
        next.away = true;
      }
      if (sat) {
        const { wish, strength } = s.wishedDirection();
        s.vel.set(0, k.along);
        if (wish.lengthSq() > 0) { s.vel.copy(wish).multiplyScalar(k.steered * strength); s.heading = Math.atan2(wish.y, wish.x); }
        this.vz = k.up;
        this.z = scales.panTop;
        s.squeakNow();
        this.done.add("scales");
        this.takeOff();
      }
    }
    if (scales.t === Infinity) { const next = this.oranges.find((o) => o.held); if (next) next.away = false; }

    const at = this.atBottle, { wish } = s.wishedDirection();
    bubbles.feel(dt, !!at, !!at && wish.x * at.x + wish.y * at.y > 0.5, at?.hit ?? 0);
    this.atBottle = null;
    bubbles.step(dt, Math.max(0, this.level), this.flooding);
    if (this.mode === "water" || this.mode === "land" || this.mode === "air") {
      if (bubbles.take(s.pos.x, s.pos.y, this.z)) { this.setMode("bubble"); this.vz = 0; this.spinning = 0; s.surfing = false; s.vel.multiplyScalar(0.4); }
    }
    if (this.mode === "land" && this.z === SHELF.top && this.tray.held && onTray(s.pos.x, s.pos.y)) { this.setMode("tray"); s.vel.set(0, 0); this.traySlid = this.trayDown = false; }
  }

  /** Inside a bubble: up it goes, steered gently, until it's popped. */
  private riseInBubble(dt: number) {
    const s = this.sim, k = BUBBLES;
    const { wish, strength } = s.wishedDirection();
    s.vel.lerp(wish.clone().multiplyScalar(k.steer * strength), 1 - Math.exp(-k.ease * dt));
    if (wish.lengthSq() > 0) {
      const target = Math.atan2(wish.y, wish.x);
      s.heading += Math.atan2(Math.sin(target - s.heading), Math.cos(target - s.heading)) * (1 - Math.exp(-3 * dt));
    }
    s.stillFor = 0;
    this.z += Math.min(k.climb * Math.min(1, this.modeFor / 0.6) * dt, (k.ceiling - this.z) * (1 - Math.exp(-2 * dt)));
    this.coast(dt);
    s.pos.x = Math.min(s.pos.x, ROOM.edgeX - 1.2); // (they don't drift out over the floor)
    if (this.modeFor > k.ride) this.popBubble();
  }

  private popBubble() {
    this.bubbled = true;
    this.popped++;
    this.vz = 1;
    this.takeOff();
  }

  /** Bubbles popped so far (for drawing the pop). */
  popped = 0;
  private traySlid = false;
  private trayDown = false;
  /** Skimming over the water on the tray (for drawing its wake). */
  get skimming() { return this.mode === "tray" && this.trayDown && this.floor.waterAt(this.sim.pos.x, this.sim.pos.y) !== null; }
  get tray() { return this.toys.find((o) => o.kind === "tray")!; }

  /** On the tray: along the shelf, off its end, down to the floor and skimming across it. */
  private rideTray(dt: number) {
    const s = this.sim, k = TRAY, tray = this.tray;
    s.stillFor = 0;
    if (!this.traySlid) {
      s.heading += Math.atan2(Math.sin(-s.heading), Math.cos(-s.heading)) * (1 - Math.exp(-8 * dt));
      if (this.modeFor > k.sit) s.vel.x += k.accel * dt;
      s.pos.y += (k.y - s.pos.y) * (1 - Math.exp(-6 * dt));
      this.coast(dt);
      if (s.pos.x > SHELF.maxX) { this.traySlid = true; this.vz = k.up; s.squeakNow(); this.done.add("tray").add("edge"); }
    } else if (!this.trayDown) {
      this.vz -= KITCHEN.gravity * dt;
      this.z += this.vz * dt;
      this.coast(dt);
      const water = this.waterAt(s.pos.x, s.pos.y), rest = water ?? this.groundAt(s.pos.x, s.pos.y);
      if (this.z <= rest) {
        this.z = rest;
        this.trayDown = true;
        s.bump = 1;
        if (water !== null) {
          this.splashed = 1;
          this.floor.waves.splash(s.pos.x, s.pos.y, 0.8, 1.6, 1.6);
          this.floor.slosh(0.5, s.pos.x + 1.5);
        }
      }
    } else {
      const { wish } = s.wishedDirection();
      let speed = s.vel.length() * Math.exp(-k.drag * dt), dir = Math.atan2(s.vel.y, s.vel.x);
      if (wish.lengthSq() > 0) {
        const d = Math.atan2(wish.y, wish.x) - dir, most = THREE.MathUtils.degToRad(k.turn) * dt;
        dir += clamp(Math.atan2(Math.sin(d), Math.cos(d)), -most, most);
      }
      s.vel.set(Math.cos(dir), Math.sin(dir)).multiplyScalar(speed);
      s.heading = dir;
      this.z = this.waterAt(s.pos.x, s.pos.y) ?? this.groundAt(s.pos.x, s.pos.y);
      this.coast(dt);
      if (!this.pushFlap(true)) {
        // It glances off whatever it hits, rather than stopping dead
        const after = s.vel.length();
        if (after < speed * 0.97 && after > 1e-6) { s.vel.setLength(speed * k.bounce); s.bump = Math.max(s.bump, 0.6); }
        speed = s.vel.length();
        if (speed < k.stop) {
          // It stops, and tips the duck off the front
          s.vel.setLength(Math.max(speed, 1.6));
          this.vz = k.tipUp;
          this.takeOff();
        }
      }
    }
    tray.pos.copy(s.pos);
    tray.z = this.z;
    if (this.mode === "tray") return;
    tray.held = false;
    tray.vel.set(0, 0);
    if (s.pos.x > FLOOR.maxX - 1.2) tray.pos.x = FLOOR.maxX - 1.2;
  }

  /** Past the counter's edge: down with the falls. */
  private overEdge() {
    const s = this.sim;
    if (!this.onFloor || this.bounds.minX === FLOOR.minX) return false;
    Object.assign(this.bounds, FLOOR_BOUNDS);
    this.done.add("edge");
    s.surfing = false;
    s.vel.set(Math.max(KITCHEN.edgeSpeed, s.vel.x), s.vel.y * 0.3);
    this.vz = Math.max(this.mode === "air" ? this.vz : 0, KITCHEN.edgeUp);
    s.squeakNow();
    this.takeOff();
    return true;
  }

  private moveToys(dt: number) {
    const s = this.sim, k = KITCHEN, hole = ROOM.hole;
    for (const toy of this.toys) {
      const { pos, vel } = toy;
      if (toy.held) continue;
      if (toy.kind === "sponge" && this.plugged) {
        pos.lerp(new THREE.Vector2(hole.x, hole.y), 1 - Math.exp(-6 * dt)); // held over the plughole
        continue;
      }
      // (over the counter's edge it drops, and splashes down)
      const water = this.waterAt(pos.x, pos.y), rest = water ?? this.groundAt(pos.x, pos.y);
      if (toy.z > rest + 0.5 || toy.vz !== 0) {
        toy.vz -= k.gravity * dt;
        toy.z += toy.vz * dt;
        if (toy.z <= rest) { toy.z = rest; toy.vz = 0; if (water !== null) this.wavesAt(pos.x).splash(pos.x, pos.y, 0.25, 0.7, 0.7); }
      } else toy.z = rest;
      if (toy.vz !== 0) { if (pos.x >= ROOM.edgeX) vel.x = Math.max(vel.x, 1.5); } else if (water !== null) {
        const f = this.wavesAt(pos.x).flowAt(pos.x, pos.y), cur = this.currentAt(pos.x, pos.y);
        const flow = cur.add(new THREE.Vector2(f.flowX, f.flowY));
        const away = new THREE.Vector2(hole.x - pos.x, hole.y - pos.y);
        if (toy.kind === "sponge") {
          flow.add(away.clone().setLength(k.drainPull));
          const eddy = (gap: number) => k.sideEddy * Math.max(0, 1 - gap / k.sideEddyReach);
          flow.x += eddy(pos.x - toy.r - ROOM.sinkMinX) - eddy(ROOM.sinkMaxX - toy.r - pos.x);
          flow.y += eddy(pos.y - toy.r - ROOM.minY) - eddy(ROOM.maxY - toy.r - pos.y);
        }
        vel.lerp(flow, 1 - Math.exp(-1.8 * dt));
        if (toy.kind === "sponge" && away.length() < hole.r) { this.plugged = true; this.done.add("plug"); vel.set(0, 0); }
      } else vel.multiplyScalar(Math.exp(-8 * dt)); // stranded on the counter
      // The duck shoves it along
      const d = pos.clone().sub(s.pos), gap = d.length() - toy.r - k.duckR;
      if (gap < 0 && Math.abs(toy.z - this.z) < 1 && (this.mode === "water" || this.mode === "land") && d.lengthSq() > 1e-9) {
        d.normalize();
        pos.addScaledVector(d, -gap);
        const into = s.vel.dot(d) - vel.dot(d);
        if (into > 0) { vel.addScaledVector(d, into * 1.15); s.vel.addScaledVector(d, -0.25 * into); }
      }
      pos.addScaledVector(vel, dt);
    }
    // Apart from each other, what stands in the water and the sides
    const live = this.toys.filter((o) => !o.held && !(o.kind === "sponge" && this.plugged));
    live.forEach((a, i) => live.slice(i + 1).forEach((c) => {
      const d = c.pos.clone().sub(a.pos), gap = d.length() - a.r - c.r;
      if (gap >= 0 || d.lengthSq() < 1e-9 || Math.abs(a.z - c.z) > 1) return;
      d.normalize();
      a.pos.addScaledVector(d, gap / 2);
      c.pos.addScaledVector(d, -gap / 2);
      const into = a.vel.dot(d) - c.vel.dot(d);
      if (into > 0) { a.vel.addScaledVector(d, -into / 2); c.vel.addScaledVector(d, into / 2); }
    }));
    for (const { pos, vel, r, z } of live) {
      pushOffPosts(pos, vel, r, z);
      pushOffIslands(pos, vel, r, Math.min(z, 0), this.scales.tilt > 0.3);
      if (pos.x >= ROOM.edgeX || z < -ROOM.sinkDepth) { keepIn(pos, vel, r, FLOOR_TOYS); continue; } // (down there, it stays down)
      const far = pos.x <= ROOM.sinkMaxX && this.level < k.floatDepth ? ROOM.sinkMaxX - r : Infinity;
      if (pos.x < ROOM.sinkMinX + r) { pos.x = ROOM.sinkMinX + r; vel.x = Math.abs(vel.x) * 0.3; }
      if (pos.x > far) { pos.x = Math.max(far, pos.x - 3 * dt); vel.x = -Math.abs(vel.x) * 0.3; }
      if (pos.y < ROOM.minY + r) { pos.y = ROOM.minY + r; vel.y = Math.abs(vel.y) * 0.3; }
      if (pos.y > ROOM.maxY - r) { pos.y = ROOM.maxY - r; vel.y = -Math.abs(vel.y) * 0.3; }
    }
  }

  /** Which part of the kitchen the duck is in, for the to-do note. */
  get part() { return this.onFloor ? "floor" : this.mode === "tray" || this.z > SHELF.top - 0.5 && onShelf(this.sim.pos.x, this.sim.pos.y) ? "shelf" : this.sim.pos.x < ROOM.sinkMaxX ? "sink" : "counter"; }

  goals() { return GOALS.filter((g) => g.part === this.part).map((g) => ({ label: g.label, done: this.done.has(g.name) })); }

  /** Put the duck somewhere, sat on whatever is there, at or below height `z` (for tests and clips). */
  place(x: number, y: number, headingDeg?: number, z?: number) {
    Object.assign(this.bounds, x >= ROOM.edgeX ? FLOOR_BOUNDS : SINK);
    if (x < ROOM.edgeX && (x > ROOM.sinkMaxX || this.level >= KITCHEN.floatDepth)) this.bounds.maxX = ROOM.edgeX + 5;
    this.sim.teleport(x, y, headingDeg);
    this.sinceBurst = Infinity;
    const w = this.waterAt(x, y, z);
    this.z = w ?? this.groundAt(x, y, z);
    this.setMode(w === null ? "land" : "water");
    this.hopWanted = 0;
  }

  state() {
    return {
      ...this.sim.state(), mode: this.mode, z: this.z, level: this.level, front: this.front, plugged: this.plugged, tapOn: this.tapOn,
      wet: this.wetAt(this.sim.pos.x, this.sim.pos.y), hops: this.hops, bubbles: this.bubbles.all.length, finished: this.finished, goalsDone: [...this.done],
      toys: this.toys.map((o) => ({ kind: o.kind, x: o.pos.x, y: o.pos.y, z: o.z })),
      lake: this.floor.depth, washing: this.floor.washing, onFloor: this.onFloor,
    };
  }
}

export type KitchenState = ReturnType<KitchenLevel["state"]>;

/** Most the board's side pushes something out in a step (units), so a duck slipping off its edge slides clear instead of jumping. */
const BOARD_EASE = 0.06;
/** ...and the same for the posts, for a duck that comes down on one. */
const POST_EASE = 0.15;

/** Round things in the way, up to their tops: the counter's, then the floor's. */
const POSTS = [
  ...COUNTER_POSTS, BUBBLES.bottle, { x: SCALES.standX, y: SCALES.y, r: SCALES.standR, top: 2.4 },
  ...FLOOR_POSTS.map((o) => ({ ...o, top: FLOOR.z + o.top })),
];
type Side = readonly [side: "minX" | "maxX" | "minY" | "maxY", x: number, y: number];
const WEST: Side = ["minX", -1, 0], EAST: Side = ["maxX", 1, 0], BACK: Side = ["maxY", 0, 1], FRONT: Side = ["minY", 0, -1];
/** Things to get up on, and the sides something caught inside them comes out by. The shelf only stops what is just under it. */
const ISLANDS: { minX: number; maxX: number; minY: number; maxY: number; top: number; under?: number; sides: readonly Side[] }[] = [
  { ...ROOM.board, sides: [WEST, EAST, BACK] }, // (its front is against the counter's lip)
  { ...ROOM.toaster, sides: [WEST, EAST, BACK, FRONT] },
  { ...ROOM.coffee, sides: [WEST, EAST, FRONT] },
  { ...FLOOR.bed, top: FLOOR.z + FLOOR.bed.top, sides: [WEST, EAST, BACK] },
  ...FLOOR.steps.map((o) => ({ ...o, top: FLOOR.z + o.top, sides: [WEST, EAST, BACK, FRONT] })),
  { ...SHELF, under: SHELF.top - SHELF.body, sides: [WEST, EAST, FRONT] },
];

/** Where toys float on the floor: clear of the counter's end, since anything short of ROOM.edgeX counts as up on it. */
const FLOOR_TOYS: Bounds = { ...FLOOR_BOUNDS, minX: ROOM.edgeX };

/** Bounce something of radius `r` off the sides of a box. */
function keepIn(pos: THREE.Vector2, vel: THREE.Vector2, r: number, b: Bounds) {
  for (const [axis, lo, hi] of [["x", b.minX + r, b.maxX - r], ["y", b.minY + r, b.maxY - r]] as const) {
    if (pos[axis] < lo) { pos[axis] = lo; vel[axis] = Math.abs(vel[axis]) * 0.3; }
    if (pos[axis] > hi) { pos[axis] = hi; vel[axis] = -Math.abs(vel[axis]) * 0.3; }
  }
}

/** Move something out along (nx, ny) by `depth`, stopping it going further in. Returns how fast it hit. */
function pushOff(pos: THREE.Vector2, vel: THREE.Vector2, nx: number, ny: number, depth: number) {
  pos.x += nx * depth;
  pos.y += ny * depth;
  const into = Math.max(0, -(vel.x * nx + vel.y * ny));
  vel.x += nx * into * 1.2;
  vel.y += ny * into * 1.2;
  return into;
}

/** Push something of radius `r` at height `z` off the posts. Returns how fast it hit. */
function pushOffPosts(pos: THREE.Vector2, vel: THREE.Vector2, r: number, z: number) {
  let hit = 0;
  for (const j of POSTS) {
    if (z >= j.top) continue;
    const dx = pos.x - j.x, dy = pos.y - j.y, d = Math.hypot(dx, dy) || 1e-6;
    if (d < j.r + r) hit = Math.max(hit, pushOff(pos, vel, dx / d, dy / d, Math.min(j.r + r - d, POST_EASE)));
  }
  return hit;
}

/** Push something of radius `r` at height `z` off the sides of the islands it isn't above, and of the scales' low pan unless that is `panUp`. Returns how fast it hit. */
function pushOffIslands(pos: THREE.Vector2, vel: THREE.Vector2, r: number, z: number, panUp: boolean) {
  let hit = 0;
  for (const b of ISLANDS) {
    if (z >= b.top - 0.02 || z < (b.under ?? -Infinity)) continue;
    const nx = pos.x - clamp(pos.x, b.minX, b.maxX), ny = pos.y - clamp(pos.y, b.minY, b.maxY), d = Math.hypot(nx, ny);
    if (d > 0 && d < r) hit = Math.max(hit, pushOff(pos, vel, nx / d, ny / d, Math.min(r - d, BOARD_EASE)));
    else if (d === 0) {
      // Right inside it: out by the nearest open side
      const deep = ([side]: Side) => (side === "minX" || side === "minY" ? pos[side === "minX" ? "x" : "y"] - b[side] : b[side] - pos[side === "maxX" ? "x" : "y"]);
      const side = b.sides.reduce((p, c) => (deep(c) < deep(p) ? c : p));
      hit = Math.max(hit, pushOff(pos, vel, side[1], side[2], Math.min(deep(side) + r, BOARD_EASE)));
    }
  }
  if (!panUp && z > -1 && z < SCALES.low - 0.02) {
    const dx = pos.x - SCALES.panX, dy = pos.y - SCALES.y, d = Math.hypot(dx, dy) || 1e-6, gap = SCALES.panR + r - d;
    if (gap > 0) hit = Math.max(hit, pushOff(pos, vel, dx / d, dy / d, Math.min(gap, BOARD_EASE)));
  }
  return hit;
}
