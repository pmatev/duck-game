/**
 * The garden (?level=garden), level 4: out of the dog flap and down a stream to the pond. The water carries the
 * duck; the player steers, hops (squeaking is a hop out here), rides ramps and jets of water, and gathers lost
 * ducklings, which swim along behind in a line. Any that are missed wash down to the pond, so none is ever lost
 * for good. Mum waits there on her nest: bring all of them home, and a big wave takes everyone on to the water slide.
 *
 * Plain logic on a fixed timestep, so tests can inspect it; src/gardenView.ts draws it. The plan is in
 * src/gardenCourse.ts. Positions are Blender xy.
 */
import * as THREE from "three";
import { Course, LOST, LOST_POND, POND, STREAM } from "./gardenCourse";
import { PARK, Surge } from "./gardenWave";
import { DuckSim, EDGE_PAD, MAX_DT, type Bounds } from "./sim";
import { FLUME, SlideCourse } from "./slideCourse";
import { angleTo } from "./sums";
import { CALM, Waves } from "./waves";

const { clamp } = THREE.MathUtils;

export const GARDEN = {
  /** Out of the dog flap: speed along and up, and how far above the stream. */
  startAlong: 7, startUp: 3.5, startHigh: 1.6,
  gravity: 12,
  /** A hop's speed up. It keeps the duck's speed along, and adds this much the way the stick points, up to a top speed. */
  hopUp: 5,
  hopAlong: 0.8,
  hopTop: 6,
  /** A hop still counts this long (s) after leaving the water, and when asked for this long before landing. */
  coyote: 0.18,
  hopEarly: 0.18,
  /** Steering in the air: push (units/s²), up to this speed the way the stick points. */
  airAccel: 7,
  airTop: 3.5,
  /** The water has to drop away this fast (units/s) for the duck to fly, and leaving a ramp flings it up at most this fast. */
  leave: 5,
  flingMost: 5,
  /** In the air, water this much higher than the duck is a wall, not somewhere to land. */
  ledge: 0.3,
  duckR: 0.5,
  /** Room kept from the banks. */
  bankPad: 0.55,
  /** Stopped by a log this long (s), the water heaps up behind the duck and throws it over. */
  heaveAfter: 1.1,
  heaveUp: 4.6,
  heaveAlong: 3.2,
  logHalf: 0.38,
  /** Landing on top of a stone, a log or a stump: it hops off again. */
  topBounce: 3.8,
  /** The island pushes the duck off its side at most this fast, and a hop off its top heads for the water at least this fast. */
  isleShove: 15,
  isleOff: 1.8,
  /** The hose's jets: how often each comes (s), the share of that it runs, how near counts, and how hard it throws. */
  jetEvery: 2.8,
  jetOn: 0.6,
  jetR: 1.35,
  jetUp: 8.4,
  /** The sprinkler: its spin (radians/s), and how hard its water shoves. */
  sprinkle: 1.5,
  sprinklePush: 3.4,
  /** Lily pads: paddled into, and the most a run of bounces builds up to. */
  padUp: 6,
  padMost: 8.6,
  padAlong: 2,
  /** The falls send a wave across the pond, towards the nest, this often (s). */
  waveEvery: 6,
  waveSize: 1,
  pondCell: 0.3,
  /** A duckling is caught this near, across and up or down. */
  catchR: 1.5,
  /** ...or this near, across, for one up in the air or on the stump: getting up there is the hard part. */
  catchHigh: 2.1,
  catchUp: 1.2,
  /** Following: the gap between ducklings, and how long (s) a new one takes to fall in line. */
  gap: 0.85,
  /** They swim in two files, this far either side of the duck's path, so the duck can be seen ahead of them. */
  files: 0.42,
  /** How fast the ones still in the air come down once the duck has landed in the pond. */
  plop: 7,
  joinTime: 0.5,
  /** One left this far behind is washed on down to the pond. */
  missedBy: 12,
  /** Ducklings in the pond: pottering speed, how near a shy one lets the duck come and how fast it swims off, and how a squeak calls them. */
  potter: 0.5,
  shyR: 3.2,
  shySpeed: 1.25,
  callR: 9,
  callTime: 2.2,
  callSpeed: 1.6,
  /** This near the nest, the line of ducklings swims home. */
  homeR: 4.6,
  /** Seconds after the last one is home until Mum quacks for the wave. */
  quackAfter: 2.6,
  /** Riding that wave: how far behind its crest the duck sits, how fast it steers across, a hop off it, and how long (s) the wave takes to gather anyone up. */
  rideBack: 0.6, rideSteer: 6, rideHop: 6, gather: 0.35,
  /** The ducklings on the wave: how far behind the duck the first two are, the gap to the next two, and how far to either side. */
  aboard: { back: 1.5, gap: 0.95, side: 1.05 },
};

/** "carried": on the wave to the slide. */
export type GardenMode = "water" | "air" | "carried";
export type DucklingState = "waiting" | "following" | "washed" | "pond" | "home" | "aboard";
export interface Duckling {
  id: number; state: DucklingState; shy: boolean;
  /** Up out of the water, to be jumped for. */
  high: boolean;
  pos: THREE.Vector3; heading: number;
  /** Seconds in this state. */
  since: number;
  /** Where it was when it joined the line, so it can swim over rather than jump. */
  from: THREE.Vector3;
  /** Seconds it will still come when called. */
  called: number;
  /** On the stream: how far along. */
  s: number;
}
export interface Apple { pos: THREE.Vector2; vel: THREE.Vector2; s: number; z: number; vz: number }

export const GOALS = [
  { name: "log", label: "Hop over a log" },
  { name: "ramp", label: "Fly off a ramp" },
  { name: "jet", label: "Ride a jet from the leaky hose" },
  { name: "splash", label: "Splash into the pond" },
  { name: "pad", label: "Bounce on a lily pad" },
  { name: "surf", label: "Surf a wave on the pond" },
  { name: "home", label: "Bring all the ducklings home" },
] as const;
export type GardenGoal = (typeof GOALS)[number]["name"];

const OPEN: Bounds = { minX: -1e6, maxX: 1e6, minY: -1e6, maxY: 1e6 };

export class GardenLevel {
  readonly course = new Course();
  mode: GardenMode = "air";
  modeFor = 0;
  z = 0;
  vz = 0;
  t = 0;
  /** Where the duck is along the stream (past its length: on the pond). */
  s = 0;
  d = 0;
  /** Set for the one step in which the duck splashed down: how hard (0..1). */
  splashed = 0;
  /** Set for the one step in which a duckling joined the line. */
  joined = false;
  hops = 0;
  finished = false;
  readonly done = new Set<GardenGoal>();
  ducklings: Duckling[] = [];
  apples: Apple[] = [];
  /** The wave that carries everyone off to the slide. */
  readonly surge = new Surge(PARK.scale * (new SlideCourse().frame(0).pos.z - FLUME.radius + FLUME.depth) + 0.5);
  /** Set for the one step in which Mum quacks for it, and the one in which it picks the duck up. */
  quacked = false;
  pickedUp = false;
  /** How high the duck has hopped off that wave. */
  hopZ = 0;
  readonly waves: Waves;
  readonly sim: DuckSim;
  private readonly bounds: Bounds = { ...OPEN };
  /** The way the duck has come, newest first, for the ducklings to follow. */
  private trail: { p: THREE.Vector3; h: number }[] = [];
  /** How fast the water has been lifting the duck (up a ramp). */
  private lift = 0;
  private hopped = false;
  private hopWanted = 0;
  private overLog = false;
  private stuckFor = 0;
  private nextWave = 0;
  homeFor = 0;
  private hopV = 0;
  /** How far behind the wave's crest the duck is. */
  private back = 0;

  constructor(forward: THREE.Vector2) {
    this.sim = new DuckSim(this.bounds, forward);
    this.waves = new Waves(this.course.pond, GARDEN.pondCell);
    this.restart();
  }

  restart() {
    Object.assign(this.bounds, OPEN);
    this.sim.teleport(0.5, 0, 0);
    this.s = 0.5;
    this.d = this.t = this.splashed = this.hops = this.lift = this.hopWanted = this.stuckFor = this.nextWave = this.homeFor = this.hopZ = this.hopV = 0;
    this.joined = this.finished = this.overLog = this.quacked = this.pickedUp = false;
    this.surge.reset();
    this.done.clear();
    this.waves.reset();
    this.sim.vel.set(GARDEN.startAlong, 0);
    this.z = GARDEN.startHigh;
    this.fling(GARDEN.startUp);
    this.hopped = true; // (no hopping again out of the door)
    this.trail = [];
    const duckling = (id: number, s: number, x: number, y: number, z: number, state: DucklingState, shy: boolean, high: boolean): Duckling =>
      ({ id, state, shy, high, s, pos: new THREE.Vector3(x, y, z), from: new THREE.Vector3(), heading: 1.7 * id, since: 0, called: 0 });
    const c = this.course;
    this.ducklings = [
      ...LOST.map((l, i) => { const p = c.toWorld(l.s, l.d); return duckling(i, l.s, p.x, p.y, c.zAt(l.s) + l.up, "waiting", false, l.up > 0); }),
      ...LOST_POND.map((l, i) => duckling(LOST.length + i, Infinity, c.mouth.x + l.x, c.mouth.y + l.y, c.pondZ + l.up, l.up > 0 ? "waiting" : "pond", l.shy, l.up > 0)),
    ];
    this.apples = STREAM.apples.map((a) => { const p = c.toWorld(a.s, a.d); return { pos: new THREE.Vector2(p.x, p.y), vel: new THREE.Vector2(), s: a.s, z: c.zAt(a.s), vz: 0 }; });
  }

  get onPond() { return this.bounds.minX > OPEN.minX; }
  /** Ducklings found so far: in the line, home or off to the slide. */
  get found() { return this.ducklings.filter((k) => k.state === "following" || k.state === "home" || k.state === "aboard").length; }
  /** Where Mum's nest is. */
  get nest() { return { x: this.course.mouth.x + POND.nest.x, y: this.course.mouth.y + POND.nest.y }; }

  /** Where Mum is: on her nest, then flying ahead of the wave to show the way. */
  get mum() {
    const { x, y } = this.nest, base = this.course.pondZ + POND.nest.top + 0.5, at = this.surge.at + 10 - POND.nest.x;
    if (!this.surge.on || at <= 0) return { x, y, z: base, flying: 0 };
    const k = THREE.MathUtils.smoothstep(at, 0, 12), ahead = this.surge.crestAt(this.surge.at + 3);
    return { x: x + at, y: y - 4 * k, z: base + k * (3.5 + ahead), flying: k };
  }

  private setMode(mode: GardenMode) { this.mode = mode; this.modeFor = 0; }

  // --- Squeaking and hopping ---

  /** Squeak, which is also a hop, and calls ducklings nearby. */
  squeak() {
    const s = this.sim;
    s.squeakNow();
    for (const k of this.ducklings) if (k.state === "pond" && Math.hypot(k.pos.x - s.pos.x, k.pos.y - s.pos.y) < GARDEN.callR) k.called = GARDEN.callTime;
    if (this.mode === "carried") { if (this.hopZ <= 0) this.hopV = GARDEN.rideHop; return; }
    if (this.mode === "water" || (!this.hopped && this.modeFor <= GARDEN.coyote)) this.hop();
    else this.hopWanted = GARDEN.hopEarly;
  }

  keyDown(code: string) {
    const again = this.sim.keys.has(code); // a held key repeats: that's one squeak, not many
    this.sim.keys.add(code);
    if (code === "Space" && !again) this.squeak();
  }

  private hop() {
    const { wish, strength } = this.sim.wishedDirection();
    const { vel } = this.sim, most = Math.max(vel.length(), GARDEN.hopTop); // (or a run of quick hops would go faster and faster)
    vel.addScaledVector(wish, GARDEN.hopAlong * strength).clampLength(0, most);
    this.fling(Math.max(GARDEN.hopUp, this.mode === "air" ? this.vz : 0));
    this.hopped = true;
    this.hops++;
  }

  /** Up into the air at this speed. */
  private fling(up: number) {
    this.sim.leaveWater();
    this.vz = up;
    this.hopped = false;
    this.hopWanted = 0;
    this.lift = 0;
    this.setMode("air");
  }

  // --- The water ---

  /** The still water's height at the duck's kind of spot: along the stream, ramps included, or on the pond. */
  private surfaceAt(s: number, d: number) { return this.onPond ? this.course.pondZ : this.course.zAt(s) + this.course.rampAt(s, d); }

  /** The still water's height under the duck (or the big wave's). */
  get water() { if (this.mode === "carried") return this.surgeAt(this.sim.pos.x, this.sim.pos.y); return this.surfaceAt(this.s, this.d); }

  /** The height of the water with the big wave in it, on the pond and beyond. */
  surgeAt(x: number, y: number) { const c = this.course; return c.pondZ + this.surge.heightAt(x - c.mouth.x, y - c.mouth.y); }

  /** Is this jet running, and how hard (0..1)? */
  jetAt(i: number) {
    const k = ((this.t / GARDEN.jetEvery + STREAM.jets[i].phase) % 1) / GARDEN.jetOn;
    return k >= 1 ? 0 : Math.min(1, k * 8, (1 - k) * 8);
  }
  /** The way the sprinkler's first arm points (radians); the other is opposite. */
  get sprinklerTurn() { return this.t * GARDEN.sprinkle; }

  /** Everything that carries the duck at (x, y): the stream, or the falls running into the pond, and the sprinkler's shove. */
  private currentAt(x: number, y: number, s: number, d: number) {
    const c = this.course;
    if (this.onPond) {
      const dx = x - c.mouth.x, dy = y - c.mouth.y;
      return { x: 3 * Math.exp(-((dx / 5) ** 2) - (dy / 3) ** 2), y: 0 };
    }
    const flow = c.currentAt(s, d), sp = STREAM.sprinkler;
    if (Math.abs(s - sp.s) < sp.reach + 2) {
      const at = c.toWorld(sp.s, sp.d), dx = x - at.x, dy = y - at.y, r = Math.hypot(dx, dy);
      const off = Math.abs(Math.sin(Math.atan2(dy, dx) - this.sprinklerTurn));
      if (r > 1e-3 && r < sp.reach && off * r < 0.7) { flow.x += (GARDEN.sprinklePush * dx) / r; flow.y += (GARDEN.sprinklePush * dy) / r; }
    }
    return flow;
  }

  // --- One step ---

  step(dt: number) {
    dt = Math.min(Math.max(dt, 0), MAX_DT);
    if (!(dt > 0)) return;
    this.t += dt;
    this.modeFor += dt;
    this.splashed = 0;
    this.joined = this.quacked = this.pickedUp = false;
    if (this.done.has("home")) this.leave(dt);
    this.hopWanted = Math.max(0, this.hopWanted - dt);
    if (this.mode === "carried") this.ride(dt);
    else if (this.mode === "water") this.float(dt);
    else this.fly(dt);
    this.runPond(dt);
    this.moveApples(dt);
    this.leaveTrail();
    this.moveDucklings(dt);
  }

  /** Everyone's home: Mum quacks, and the wave comes for them. */
  private leave(dt: number) {
    this.homeFor += dt;
    if (!this.surge.on && this.homeFor >= GARDEN.quackAfter) { this.surge.start(); this.quacked = true; }
    this.surge.step(dt);
    const at = this.sim.pos.x - this.course.mouth.x;
    if (this.surge.on && this.mode !== "carried" && this.surge.foot >= at) {
      this.back = this.surge.at - at;
      this.hopZ = Math.max(0, this.z - this.surgeAt(this.sim.pos.x, this.sim.pos.y));
      this.hopV = 0;
      this.sim.leaveWater();
      this.sim.squeakNow();
      this.setMode("carried");
      this.pickedUp = true;
    }
    if (this.surge.over) this.finished = true;
  }

  /** On the wave: it does the carrying, and the player can slide across it and hop. */
  private ride(dt: number) {
    const m = this.sim, g = GARDEN, c = this.course, { wish, strength } = m.wishedDirection();
    this.stirDuck(dt);
    this.back += (g.rideBack - this.back) * (1 - Math.exp(-dt / g.gather));
    const x = c.mouth.x + this.surge.at - this.back, vx = (x - m.pos.x) / dt;
    const vy = m.vel.y + (g.rideSteer * wish.y * strength - m.vel.y) * (1 - Math.exp(-5 * dt));
    // (the wave narrows: it gathers the duck in from its sides)
    const room = 0.8 * this.surge.halfAt(this.surge.at) - g.duckR, off = m.pos.y + vy * dt - c.mouth.y, over = Math.abs(off) - room;
    const y = c.mouth.y + (over > 0 ? Math.sign(off) * (room + over * Math.exp(-6 * dt)) : off);
    m.vel.set(vx, over > 0 ? 0 : vy);
    m.flow.copy(m.vel); // (it goes along with the water)
    m.pos.set(x, y);
    m.heading += angleTo(0.05 * m.vel.y, m.heading) * (1 - Math.exp(-5 * dt));
    if (this.hopZ > 0 || this.hopV > 0) {
      this.hopV -= g.gravity * dt;
      this.hopZ += this.hopV * dt;
      if (this.hopZ <= 0) { this.splashed = clamp(-this.hopV / 9, 0.15, 1); this.hopZ = this.hopV = 0; }
    }
    this.z = this.water + this.hopZ;
    this.find();
  }

  /** What the sim does for the duck on the water, for when it's in the air or on the big wave. */
  private stirDuck(dt: number) {
    const m = this.sim;
    m.t += dt;
    m.hit = null;
    m.caught = m.surfing = false;
    m.runUp = m.release = m.stillFor = m.turnRate = 0;
    m.squeak = Math.max(0, m.squeak - 2.5 * dt);
    m.bump = Math.max(0, m.bump - 3 * dt);
    m.paddle = Math.max(0, m.paddle - 5 * dt);
  }

  private float(dt: number) {
    const m = this.sim, g = GARDEN, before = { x: m.pos.x, y: m.pos.y };
    const wave = this.onPond ? this.waves.sample(m.pos.x, m.pos.y) : CALM, cur = this.currentAt(m.pos.x, m.pos.y, this.s, this.d);
    // Left to itself the duck turns to face downstream
    const spin = this.onPond ? 0 : 1.6 * Math.sin(this.course.headingAt(this.s) - m.heading);
    m.step(dt, { ...wave, flowX: wave.flowX + cur.x, flowY: wave.flowY + cur.y, waveFlowX: wave.flowX, waveFlowY: wave.flowY, spin });
    if (m.caught) this.done.add("surf");
    if (this.onPond && m.release > 0) this.waves.launch(m.pos.x, m.pos.y, m.releaseHeading, m.release);
    this.find();
    this.keepOffThings(dt);
    if (this.mode !== "water" || this.overEdge()) return;
    const z = this.surfaceAt(this.s, this.d);
    if (z > this.z + 0.5) { m.pos.set(before.x, before.y); m.vel.multiplyScalar(0.2); this.find(); return; } // no paddling up a waterfall
    if (this.z - z > g.leave * dt) {
      // The water has dropped away: over a waterfall, or off the top of a ramp
      const offRamp = this.lift > 0.8;
      if (offRamp) this.done.add("ramp");
      this.fling(clamp(this.lift, 0, g.flingMost));
      if (offRamp) m.squeakNow();
      return;
    }
    this.lift = Math.max((z - this.z) / dt, this.lift * Math.exp(-10 * dt));
    this.z = z;
    if (this.onPond) return;
    STREAM.jets.forEach((j, i) => {
      const at = this.course.toWorld(j.s, j.d);
      if (this.mode !== "water" || this.jetAt(i) < 0.5 || Math.hypot(at.x - m.pos.x, at.y - m.pos.y) > g.jetR) return;
      this.done.add("jet");
      m.vel.multiplyScalar(0.35);
      m.squeakNow();
      this.fling(g.jetUp);
      this.hopped = true;
    });
  }

  private fly(dt: number) {
    const m = this.sim, g = GARDEN, before = { x: m.pos.x, y: m.pos.y, z: this.z, s: this.s };
    this.vz -= g.gravity * dt;
    this.z += this.vz * dt;
    const { wish, strength } = m.wishedDirection();
    if (wish.lengthSq() > 0) {
      const room = g.airTop * strength - m.vel.dot(wish);
      if (room > 0) m.vel.addScaledVector(wish, Math.min(room, g.airAccel * strength * dt));
      m.heading += angleTo(Math.atan2(wish.y, wish.x), m.heading) * (1 - Math.exp(-5 * dt));
    }
    this.stirDuck(dt);
    m.flow.set(0, 0);
    m.pos.addScaledVector(m.vel, dt);
    const b = this.bounds;
    m.pos.set(clamp(m.pos.x, b.minX + EDGE_PAD, b.maxX - EDGE_PAD), clamp(m.pos.y, b.minY + EDGE_PAD, b.maxY - EDGE_PAD));
    this.find();
    this.keepOffThings(dt);
    this.overEdge();
    let z = this.surfaceAt(this.s, this.d);
    const upFalls = !this.onPond && STREAM.falls.some((f) => { const face = f.s + STREAM.fallLong / 2; return before.s >= face && this.s < face; });
    if (upFalls || z > Math.max(this.z, before.z) + g.ledge) {
      // Into the face of a waterfall, or the side of a ramp: no way up
      m.pos.set(before.x, before.y);
      m.vel.multiplyScalar(0.2);
      this.find();
      z = this.surfaceAt(this.s, this.d);
    }
    if (this.z > z) return;
    if (this.vz > 0) { this.z = z; return; } // (hopping while going up a ramp)
    this.splashed = clamp(-this.vz / 9, 0.15, 1);
    m.bump = Math.max(m.bump, this.splashed);
    this.z = z;
    if (this.onPond) {
      this.done.add("splash");
      if (this.splashed > 0.4) this.waves.splash(m.pos.x, m.pos.y, 0.4 * this.splashed, 1, 1);
    }
    const again = this.hopWanted > 0, cur = this.currentAt(m.pos.x, m.pos.y, this.s, this.d);
    m.flow.set(cur.x, cur.y); // (so the water isn't new to it, and it glides on from the speed it flew at)
    this.lift = 0;
    this.setMode("water");
    if (again) this.hop();
  }

  /** Work out where along the stream the duck is. */
  private find() {
    if (this.onPond) { this.s = this.course.length + this.sim.pos.x - this.course.mouth.x; this.d = this.sim.pos.y - this.course.mouth.y; return; }
    Object.assign(this, this.course.locate(this.sim.pos.x, this.sim.pos.y, this.s));
  }

  /** Off the end of the stream: down into the pond. */
  private overEdge() {
    if (this.onPond || this.s < this.course.length) return false;
    Object.assign(this.bounds, this.course.pond);
    this.nextWave = 2.5;
    if (this.mode === "water") {
      if (this.lift > 0.8) this.done.add("ramp");
      this.fling(clamp(this.lift, 1, GARDEN.flingMost));
      this.sim.squeakNow();
    }
    this.find();
    return true;
  }

  // --- Things in the way ---

  private keepOffThings(dt: number) {
    if (this.onPond) this.keepOffPondThings();
    else { this.keepOffStreamThings(dt); this.keepOffBanks(); }
  }

  private shove(nx: number, ny: number, by: number) {
    const m = this.sim, into = -(m.vel.x * nx + m.vel.y * ny);
    m.pos.x += nx * by;
    m.pos.y += ny * by;
    // (hopping up beside something, it's only held at the side until it's high enough, then carries on over)
    if (into <= 0 || (this.mode === "air" && this.vz > 0)) return;
    m.vel.x += nx * into * 1.35;
    m.vel.y += ny * into * 1.35;
    if (into > 0.8) m.bump = Math.max(m.bump, Math.min(1, into / 4));
  }

  /** A round thing standing in the water. Over its top, the duck passes or comes down on it and hops off again. Returns true when it did. */
  private post(x: number, y: number, r: number, topZ: number) {
    const m = this.sim, dx = m.pos.x - x, dy = m.pos.y - y, l = Math.hypot(dx, dy);
    if (l >= r + GARDEN.duckR) return false;
    if (this.z >= topZ) return false;
    if (this.mode === "air" && this.vz <= 0 && this.z > topZ - 0.45) { this.z = topZ; this.hopOffTop(); return true; }
    if (l > 1e-6) this.shove(dx / l, dy / l, r + GARDEN.duckR - l);
    else this.shove(1, 0, r + GARDEN.duckR);
    return false;
  }

  private hopOffTop() {
    const m = this.sim, th = this.onPond ? m.heading : this.course.headingAt(this.s), ahead = m.vel.x * Math.cos(th) + m.vel.y * Math.sin(th);
    if (ahead < 2) { m.vel.x += (2 - ahead) * Math.cos(th); m.vel.y += (2 - ahead) * Math.sin(th); }
    m.bump = Math.max(m.bump, 0.4);
    this.fling(GARDEN.topBounce);
  }

  private keepOffStreamThings(dt: number) {
    const c = this.course, m = this.sim, g = GARDEN;
    for (const o of [...STREAM.stones, STREAM.sprinkler]) {
      if (Math.abs(o.s - this.s) > 5) continue;
      const p = c.toWorld(o.s, o.d);
      if (this.post(p.x, p.y, o.r, c.zAt(o.s) + o.top)) return;
    }
    // The island: pushed off to whichever side it's on
    const isle = STREAM.island, half = c.islandHalf(this.s), off = this.d - isle.d;
    if (half > 0 && Math.abs(off) < half + g.duckR && this.z < c.zAt(this.s) + isle.top) {
      const side = off >= 0 ? 1 : -1, th = c.headingAt(this.s), top = c.zAt(this.s) + isle.top;
      if (this.mode === "air" && this.vz <= 0 && this.z > top - 0.45) {
        // Down on top of it: hop off again, towards the nearer side
        const nx = -Math.sin(th) * side, ny = Math.cos(th) * side, away = m.vel.x * nx + m.vel.y * ny;
        if (away < g.isleOff) { m.vel.x += nx * (g.isleOff - away); m.vel.y += ny * (g.isleOff - away); }
        this.z = top;
        this.hopOffTop();
        return;
      }
      this.shove(-Math.sin(th) * side, Math.cos(th) * side, Math.min(half + g.duckR - Math.abs(off), g.isleShove * dt));
      this.find();
    }
    let held = false;
    for (const l of STREAM.logs) {
      const gap = this.s - l.s, top = c.zAt(l.s) + l.top;
      if (Math.abs(gap) >= g.logHalf + g.duckR || this.d < l.from || this.d > l.to) { if (this.overLog && gap > 0 && gap < 3) { this.done.add("log"); this.overLog = false; } continue; }
      if (this.z >= top) { this.overLog ||= this.hopped; continue; }
      if (this.mode === "air" && this.vz <= 0 && this.z > top - 0.45) { this.overLog ||= this.hopped; this.z = top; this.hopOffTop(); return; }
      const side = gap < 0 ? -1 : 1, th = c.headingAt(this.s);
      this.shove(Math.cos(th) * side, Math.sin(th) * side, g.logHalf + g.duckR - Math.abs(gap));
      held ||= side < 0 && this.mode === "water";
      this.find();
    }
    // Held up by a log for a while, the stream heaps up and heaves the duck over: nobody gets stuck
    this.stuckFor = held ? this.stuckFor + dt : Math.max(0, this.stuckFor - dt);
    if (this.stuckFor < g.heaveAfter) return;
    this.stuckFor = 0;
    const th = c.headingAt(this.s);
    m.vel.set(Math.cos(th) * g.heaveAlong, Math.sin(th) * g.heaveAlong);
    this.fling(g.heaveUp);
  }

  private keepOffBanks() {
    const room = this.course.half(this.s) - GARDEN.bankPad, over = Math.abs(this.d) - room;
    if (over > 0) {
      const side = this.d > 0 ? -1 : 1, th = this.course.headingAt(this.s);
      this.shove(-Math.sin(th) * side, Math.cos(th) * side, over);
      this.find();
    }
    if (this.s < 0.3) { this.sim.pos.x += 0.3 - this.s; this.sim.vel.x = Math.max(0, this.sim.vel.x); this.find(); } // (not back in through the flap)
  }

  private keepOffPondThings() {
    const { mouth, pondZ, pond } = this.course, m = this.sim, g = GARDEN;
    if (this.post(mouth.x + POND.stump.x, mouth.y + POND.stump.y, POND.stump.r, pondZ + POND.stump.top)) return;
    if (this.post(this.nest.x, this.nest.y, POND.nest.r, pondZ + 3)) return;
    // Its corners are round
    const k = POND.corner, cx = clamp(m.pos.x, pond.minX + k, pond.maxX - k), cy = clamp(m.pos.y, pond.minY + k, pond.maxY - k);
    const dx = m.pos.x - cx, dy = m.pos.y - cy, l = Math.hypot(dx, dy), over = l - (k - EDGE_PAD);
    if (over > 0 && dx !== 0 && dy !== 0) this.shove(-dx / l, -dy / l, over);
    for (const p of POND.pads) {
      const x = mouth.x + p.x, y = mouth.y + p.y;
      if (Math.hypot(m.pos.x - x, m.pos.y - y) > p.r || this.z > pondZ + 0.15 || (this.mode === "air" && this.vz > 0)) continue;
      // Boing: paddled onto, or higher each time it's landed on
      const up = this.mode === "air" ? Math.min(g.padMost, Math.max(g.padUp, 0.8 * -this.vz + 3)) : g.padUp;
      if (this.mode === "water" && m.vel.length() < g.padAlong) m.vel.set(Math.cos(m.heading), Math.sin(m.heading)).multiplyScalar(g.padAlong);
      this.done.add("pad");
      this.z = pondZ + 0.15;
      m.bump = Math.max(m.bump, 0.5);
      m.squeakNow();
      this.fling(up);
      this.hopped = true;
      return;
    }
  }

  // --- The pond's waves, the apples and the ducklings ---

  private runPond(dt: number) {
    if (!this.onPond) return;
    this.nextWave -= dt;
    if (this.nextWave <= 0) {
      this.nextWave = GARDEN.waveEvery;
      for (const y of [-7, -3.5, 0, 3.5, 7]) this.waves.launch(this.course.mouth.x + 2, this.course.mouth.y + y, 0, GARDEN.waveSize);
    }
    this.waves.update(dt);
  }

  private moveApples(dt: number) {
    const c = this.course, m = this.sim, r = 0.45;
    for (const a of this.apples) {
      if (a.s - this.s > 45) continue; // (waiting for the duck to come along)
      const afloat = a.s >= c.length, spot = afloat ? { s: c.length, d: 0 } : c.locate(a.pos.x, a.pos.y, a.s);
      const flow = afloat ? (this.onPond ? this.waves.flowAt(a.pos.x, a.pos.y) : CALM) : { flowX: 0, flowY: 0 };
      const cur = afloat ? { x: 0, y: 0 } : c.currentAt(spot.s, spot.d);
      a.vel.lerp(new THREE.Vector2(0.7 * cur.x + flow.flowX, 0.7 * cur.y + flow.flowY), 1 - Math.exp(-2 * dt));
      const dx = a.pos.x - m.pos.x, dy = a.pos.y - m.pos.y, l = Math.hypot(dx, dy), gap = l - r - GARDEN.duckR;
      if (gap < 0 && l > 1e-6 && Math.abs(a.z - this.z) < 0.8) {
        const nx = dx / l, ny = dy / l, into = (m.vel.x - a.vel.x) * nx + (m.vel.y - a.vel.y) * ny;
        a.pos.x -= nx * gap; a.pos.y -= ny * gap;
        if (into > 0) { a.vel.x += nx * into * 1.2; a.vel.y += ny * into * 1.2; m.vel.x -= nx * into * 0.15; m.vel.y -= ny * into * 0.15; }
      }
      a.pos.addScaledVector(a.vel, dt);
      let rest = c.pondZ;
      if (!afloat) {
        Object.assign(spot, c.locate(a.pos.x, a.pos.y, a.s));
        // Round the island and the stones, and between the banks (logs it just bobs over)
        const isle = c.islandHalf(spot.s), off = spot.d - STREAM.island.d;
        if (isle > 0 && Math.abs(off) < isle + r) spot.d = STREAM.island.d + (off >= 0 ? 1 : -1) * (isle + r);
        for (const o of STREAM.stones) if (Math.hypot(o.s - spot.s, o.d - spot.d) < o.r + r) spot.d = o.d + (spot.d >= o.d ? 1 : -1) * Math.sqrt(Math.max(0, (o.r + r) ** 2 - (o.s - spot.s) ** 2));
        const w = c.half(spot.s) - r;
        spot.d = clamp(spot.d, -w, w);
        const p = c.toWorld(spot.s, spot.d);
        a.pos.set(p.x, p.y);
        a.s = spot.s;
        rest = c.zAt(spot.s) + c.rampAt(spot.s, spot.d);
      } else {
        const b = c.pond;
        a.pos.set(clamp(a.pos.x, b.minX + 2, b.maxX - 2), clamp(a.pos.y, b.minY + 2, b.maxY - 2));
      }
      a.vz -= GARDEN.gravity * dt;
      a.z += a.vz * dt;
      if (a.z <= rest) { a.z = rest; a.vz = 0; }
    }
  }

  private leaveTrail() {
    const p = new THREE.Vector3(this.sim.pos.x, this.sim.pos.y, this.z), last = this.trail[0];
    if (last && last.p.distanceTo(p) < 0.12) return;
    this.trail.unshift({ p, h: this.sim.heading });
    const longest = GARDEN.gap * (this.ducklings.length + 1);
    if (this.trail.length > longest / 0.12 + 2) this.trail.pop();
  }

  /** The spot `back` units behind the duck, the way it came. */
  private behind(back: number) {
    let from = new THREE.Vector3(this.sim.pos.x, this.sim.pos.y, this.z), left = back, h = this.sim.heading;
    for (const step of this.trail) {
      const l = from.distanceTo(step.p);
      if (l >= left && l > 1e-6) return { p: from.clone().lerp(step.p, left / l), h: step.h };
      left -= l;
      from = step.p;
      h = step.h;
    }
    return { p: from.clone(), h };
  }

  private moveDucklings(dt: number) {
    // Once the duck has splashed down, whoever is still up in the air behind it comes down too
    if (this.onPond && this.mode === "water") for (const { p } of this.trail) if (p.x > this.course.mouth.x) p.z = Math.max(Math.min(p.z, this.course.pondZ), p.z - GARDEN.plop * dt);
    const c = this.course, m = this.sim, g = GARDEN, nest = this.nest;
    const atHome = this.onPond && Math.hypot(m.pos.x - nest.x, m.pos.y - nest.y) < g.homeR;
    let line = 0;
    for (const k of this.ducklings) {
      k.since += dt;
      if (k.state === "waiting" && this.s - k.s > g.missedBy) this.change(k, "washed");
      if (k.state === "washed" && c.length - this.s < 40) {
        // It got to the pond first
        const [x, y] = POND.washed[k.id % POND.washed.length];
        k.pos.set(c.mouth.x + x, c.mouth.y + y, c.pondZ);
        this.change(k, "pond");
      }
      if ((k.state === "waiting" || k.state === "pond") && Math.hypot(k.pos.x - m.pos.x, k.pos.y - m.pos.y) < (k.high && k.state === "waiting" ? g.catchHigh : g.catchR) && Math.abs(k.pos.z - this.z) < g.catchUp) {
        k.from.copy(k.pos);
        this.change(k, "following");
        this.joined = true;
        m.squeakNow();
      }
      if (k.state === "following" && atHome) this.change(k, "home");
      if (k.state === "home" && this.surge.on && c.mouth.x + this.surge.foot >= k.pos.x) { k.from.copy(k.pos); this.change(k, "aboard"); }
      if (k.state === "following") {
        const at = this.behind(g.gap * ++line * 0.75 + 0.55), side = line % 2 ? g.files : -g.files;
        at.p.x -= Math.sin(at.h) * side;
        at.p.y += Math.cos(at.h) * side;
        const e = Math.min(1, k.since / g.joinTime);
        k.pos.lerpVectors(k.from, at.p, e * e * (3 - 2 * e));
        k.heading = at.h;
      } else if (k.state === "aboard") {
        // Up on the wave behind the duck, two by two
        const { back, gap, side } = g.aboard, e = Math.min(1, k.since / 0.9);
        const on = this.surge.at - g.rideBack - back - gap * Math.floor(k.id / 2), room = 0.8 * this.surge.halfAt(on); // (not off its sides)
        const at = new THREE.Vector3(c.mouth.x + on, c.mouth.y + clamp(m.pos.y - c.mouth.y + (k.id % 2 ? side : -side), -room, room), 0);
        k.pos.lerpVectors(k.from, at, e * e * (3 - 2 * e));
        k.pos.z = this.surgeAt(k.pos.x, k.pos.y);
        k.heading *= Math.exp(-4 * dt);
      } else if (k.state === "pond") this.potter(k, dt);
      else if (k.state === "home") {
        // Round the nest, by Mum
        const a = Math.PI + (k.id - (this.ducklings.length - 1) / 2) * 0.42, r = POND.nest.r + 0.7;
        const to = new THREE.Vector3(nest.x + r * Math.cos(a), nest.y + r * Math.sin(a), c.pondZ), left = to.distanceTo(k.pos);
        if (left > 0.05) k.heading = Math.atan2(to.y - k.pos.y, to.x - k.pos.x);
        else k.heading = Math.atan2(nest.y - k.pos.y, nest.x - k.pos.x);
        k.pos.lerp(to, left < 1e-6 ? 1 : Math.min(1, (2.4 * dt) / left));
      }
    }
    if (this.ducklings.every((k) => k.state === "home")) this.done.add("home");
  }

  private change(k: Duckling, state: DucklingState) { k.state = state; k.since = 0; }

  /** Swimming about the pond: away from the duck if shy, towards it when called. */
  private potter(k: Duckling, dt: number) {
    const g = GARDEN, m = this.sim, b = this.course.pond, dx = m.pos.x - k.pos.x, dy = m.pos.y - k.pos.y, l = Math.hypot(dx, dy);
    k.called = Math.max(0, k.called - dt);
    let turnTo = k.heading + 0.9 * Math.sin(this.t * 0.7 + k.id * 2), speed = g.potter;
    if (this.onPond && k.called > 0) { turnTo = Math.atan2(dy, dx); speed = g.callSpeed; }
    else if (this.onPond && k.shy && l < g.shyR) { turnTo = Math.atan2(-dy, -dx); speed = g.shySpeed; }
    // Off the sides, the nest and the stump
    const mx = (b.minX + b.maxX) / 2, my = (b.minY + b.maxY) / 2;
    if (k.called === 0 && (Math.abs(k.pos.x - mx) > (b.maxX - b.minX) / 2 - 5 || Math.abs(k.pos.y - my) > POND.half - 3.5)) turnTo = Math.atan2(my - k.pos.y, mx - k.pos.x);
    k.heading += angleTo(turnTo, k.heading) * (1 - Math.exp(-3 * dt));
    k.pos.x = clamp(k.pos.x + Math.cos(k.heading) * speed * dt, b.minX + 2, b.maxX - 2);
    k.pos.y = clamp(k.pos.y + Math.sin(k.heading) * speed * dt, b.minY + 2, b.maxY - 2);
    for (const [x, y, r] of [[this.nest.x, this.nest.y, POND.nest.r], [this.course.mouth.x + POND.stump.x, this.course.mouth.y + POND.stump.y, POND.stump.r]]) {
      const ox = k.pos.x - x, oy = k.pos.y - y, o = Math.hypot(ox, oy);
      if (o < r + 0.5 && o > 1e-6) { k.pos.x = x + (ox / o) * (r + 0.5); k.pos.y = y + (oy / o) * (r + 0.5); }
    }
    k.pos.z = this.course.pondZ;
  }

  goals() {
    // The last log, ramp and jet on the stream: past them there are none to ask for
    const last = { log: STREAM.logs, ramp: STREAM.ramps, jet: STREAM.jets } as Partial<Record<GardenGoal, readonly { s: number }[]>>;
    return GOALS.map((g) => ({ name: g.name, label: g.label, away: !!last[g.name] && (this.onPond || this.s > last[g.name]!.at(-1)!.s), done: this.done.has(g.name), ...(g.name === "home" ? { count: `${this.found}/${this.ducklings.length}` } : {}) }));
  }

  // --- For tests and clips ---

  /** Put the duck on the stream, `s` along and `d` to the left, moving with the water. */
  place(s: number, d = 0) {
    Object.assign(this.bounds, OPEN);
    const p = this.course.toWorld(s, d), cur = this.course.currentAt(s, d);
    this.sim.teleport(p.x, p.y, THREE.MathUtils.radToDeg(this.course.headingAt(s)));
    this.sim.vel.set(cur.x, cur.y);
    this.s = s;
    this.d = d;
    this.settle();
  }
  /** Put the duck on the pond, (x, y) from the end of the stream. */
  placeOnPond(x: number, y: number, headingDeg = 0) {
    Object.assign(this.bounds, this.course.pond);
    this.nextWave = 0.5;
    this.sim.teleport(this.course.mouth.x + x, this.course.mouth.y + y, headingDeg);
    this.find();
    this.settle();
  }
  private settle() {
    this.trail = [];
    this.lift = this.stuckFor = 0;
    this.z = this.surfaceAt(this.s, this.d);
    this.setMode("water");
  }

  state() {
    return {
      ...this.sim.state(), mode: this.mode, z: this.z, s: this.s, d: this.d, onPond: this.onPond, found: this.found, hops: this.hops, finished: this.finished,
      goalsDone: [...this.done], ducklings: this.ducklings.map((k) => k.state), nest: this.nest, water: this.water, surge: this.surge.on ? this.surge.at : null,
    };
  }
}
export type GardenState = ReturnType<GardenLevel["state"]>;
