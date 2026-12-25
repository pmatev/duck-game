import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FLOOR, FLOOR_POSTS, LAKE } from "../../src/kitchenFloor";
import { BUBBLES, Scales, SCALES, SHELF, TRAY } from "../../src/kitchenToys";
import { COUNTER_BOXES, COUNTER_POSTS, GOALS, KITCHEN, KitchenLevel, ROOM } from "../../src/kitchen";

const DT = 1 / 60;
const make = () => new KitchenLevel(new THREE.Vector2(0.32, 0.95));
const run = (k: KitchenLevel, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { k.step(DT); each?.(); } };
/** Tilt the stick towards a point, as a player steering there would. */
const steer = (k: KitchenLevel, x: number, y: number) => {
  const f = k.sim.forward, dx = x - k.sim.pos.x, dy = y - k.sim.pos.y, l = Math.hypot(dx, dy) || 1;
  k.sim.setStick((dx * f.y - dy * f.x) / l, (dx * f.x + dy * f.y) / l);
};
const sponge = (k: KitchenLevel) => k.toys.find((t) => t.kind === "sponge")!;
/** Past the burst, afloat in the sink. */
const afloat = () => { const k = make(); run(k, 4); return k; };
/** Plugged, tap on, and the flood run all the way along. */
const flooded = () => {
  const k = afloat();
  sponge(k).pos.set(ROOM.hole.x, ROOM.hole.y);
  k.turnTap();
  k.place(-4.5, 1);
  for (let i = 0; i < 60 * 40 && k.front < ROOM.edgeX; i++) k.step(DT);
  return k;
};

/** Down on the flooded floor, the falls still running. */
const lake = () => { const k = flooded(); k.place(35, -5, 0); run(k, 12, () => k.sim.setStick(0, 0)); return k; };

describe("kitchen: the burst", () => {
  it("throws the duck up through the plughole and drops it in the sink, afloat", () => {
    const k = make();
    let top = -Infinity, splash = 0;
    run(k, 4, () => { top = Math.max(top, k.z); splash = Math.max(splash, k.splashed); });
    expect(top).toBeGreaterThan(1.5);
    expect(splash).toBeGreaterThan(0.4);
    expect(k.mode).toBe("water");
    expect(k.sim.pos.x).toBeLessThan(ROOM.sinkMaxX);
  });
});

describe("kitchen: filling the sink", () => {
  it("doesn't fill with the plughole open, however long the tap runs", () => {
    const k = afloat();
    k.toys = k.toys.filter((t) => t.kind !== "sponge");
    k.turnTap();
    run(k, 30);
    expect(k.level).toBe(KITCHEN.lowLevel);
    expect(k.done.has("overflow")).toBe(false);
  });

  it("turns the tap by bumping the back of the sink by it, but not elsewhere", () => {
    const k = afloat();
    k.place(-4, 1, 90);
    run(k, 2, () => steer(k, -4, 9));
    expect(k.tapOn).toBe(false);
    k.place(ROOM.tap.x, 1, 90);
    for (let i = 0; i < 120 && !k.tapOn; i++) { steer(k, ROOM.tap.x, 9); k.step(DT); }
    expect(k.tapOn).toBe(true);
  });

  it("a second bump while still at the tap doesn't turn it back off", () => {
    const k = afloat();
    k.place(ROOM.tap.x, 1, 90);
    for (let i = 0; i < 120 && !k.tapOn; i++) { steer(k, ROOM.tap.x, 9); k.step(DT); }
    run(k, 1);
    k.sim.vel.set(0, 2);
    run(k, 1, () => steer(k, ROOM.tap.x, 9));
    expect(k.tapOn).toBe(true);
    // Paddling off and coming back does
    run(k, 1, () => steer(k, ROOM.tap.x, -9));
    for (let i = 0; i < 180 && k.tapOn; i++) { steer(k, ROOM.tap.x, 9); k.step(DT); }
    expect(k.tapOn).toBe(false);
  });

  it("draws the sponge onto the plughole in the end, wherever it was left", () => {
    for (const [x, y] of [[5.3, 2.8], [5.3, -2.8], [-5.3, 2.8], [0, -2.8]]) {
      const k = afloat();
      k.toys = [sponge(k)];
      k.toys[0].pos.set(x, y);
      k.place(5, 0);
      if (x > 0) k.place(-5, 0);
      run(k, 60);
      expect(k.plugged, `sponge from ${x}, ${y}`).toBe(true);
    }
  });

  it("keeps the duck in the sink until it spills, then a wave runs the length of the counter", () => {
    const k = afloat();
    run(k, 5, () => steer(k, 20, 0));
    expect(k.sim.pos.x).toBeLessThan(ROOM.sinkMaxX);
    const f = flooded();
    expect(f.done.has("overflow")).toBe(true);
    let peak = 0;
    for (let y = -3; y <= 3; y += 0.5) for (let x = 20; x < 30; x += 0.25) peak = Math.max(peak, f.allWaves.heightAt(x, y));
    expect(peak).toBeGreaterThan(0.1);
  });
});

describe("kitchen: the counter", () => {
  it("carries a resting duck along the river and over the edge, past the appliances and the board", () => {
    for (const y of [-2.5, 0, 2.5]) {
      const k = flooded();
      k.place(7, y);
      for (let i = 0; i < 60 * 90 && !(k.onFloor && k.mode === "water"); i++) {
        k.step(DT);
        for (const j of COUNTER_POSTS) if (k.mode === "water") expect(Math.hypot(k.sim.pos.x - j.x, k.sim.pos.y - j.y)).toBeGreaterThan(j.r + 0.3);
      }
      expect(k.onFloor, `from y ${y}`).toBe(true);
      expect(k.done.has("edge")).toBe(true);
    }
  });

  it("carries the floating things over the edge too, never leaving one inside a jar", () => {
    const k = flooded();
    run(k, 120);
    for (const t of k.toys) for (const j of COUNTER_POSTS) expect(Math.hypot(t.pos.x - j.x, t.pos.y - j.y)).toBeGreaterThan(j.r + t.r - 0.2);
    const down = k.toys.filter((t) => t.pos.x > ROOM.edgeX && !["ball", "dogBowl"].includes(t.kind));
    expect(down.length).toBeGreaterThan(0);
    for (const t of down) expect(t.z).toBeCloseTo(k.floor.level);
  });

  it("has waves to surf", () => {
    const k = flooded();
    k.place(7, 0, 0);
    k.surge(1);
    run(k, 5, () => k.sim.setStick(0.95, -0.32));
    expect(k.done.has("surf")).toBe(true);
  });

  it("squeaking hops on the counter, up onto the chopping board, but not in the sink", () => {
    const k = flooded();
    k.place(24, 0.6, -90);
    steer(k, 24, -9);
    k.squeak();
    expect(k.mode).toBe("air");
    run(k, 1.2, () => k.sim.setStick(0, 0));
    expect(k.mode).toBe("land");
    expect(k.z).toBe(ROOM.board.top);
    k.place(-4, 1);
    k.squeak();
    expect(k.mode).toBe("water");
    expect(k.sim.squeak).toBe(1);
  });

  it("a duck pushing at the board without hopping stays off it", () => {
    const k = flooded();
    k.place(23, 1, -90);
    run(k, 1.5, () => { steer(k, k.sim.pos.x, -9); expect(k.z).toBeLessThan(ROOM.board.top); });
  });

  it("skids on the wet and glides less far on the dry, once the water has gone", () => {
    const k = flooded();
    k.turnTap();
    k.place(8, 0, 0);
    for (let i = 0; i < 60 * 10 && k.flooding; i++) { steer(k, 8, 0); k.step(DT); }
    const slide = () => {
      k.place(8, 0, 0);
      run(k, 0.8, () => steer(k, 20, 0));
      const from = k.sim.pos.x;
      k.sim.setStick(0, 0);
      run(k, 1);
      return k.sim.pos.x - from;
    };
    expect(k.wetAt(8, 0)).toBe(true);
    const wet = slide();
    run(k, KITCHEN.wetTime);
    expect(k.wetAt(8, 0)).toBe(false);
    const dry = slide();
    expect(wet).toBeGreaterThan(0.6);
    expect(dry).toBeGreaterThan(0.2);
    expect(dry).toBeLessThan(0.6 * wet);
  });

  it("stays wet where the last flood reached while a new one sets off", () => {
    const k = flooded();
    k.turnTap();
    while (k.flooding) k.step(DT);
    k.turnTap();
    while (!k.flooding || k.front < ROOM.sinkMaxX + 1) k.step(DT);
    expect(k.wetAt(20, 1)).toBe(true);
  });

  it("slides off the chopping board without a jump", () => {
    const k = afloat();
    k.place(26.2, -2, 0);
    let x = k.sim.pos.x, biggest = 0;
    run(k, 3, () => { steer(k, 40, -2); biggest = Math.max(biggest, Math.abs(k.sim.pos.x - x)); x = k.sim.pos.x; });
    expect(x).toBeGreaterThan(ROOM.board.maxX + 0.5);
    expect(biggest).toBeLessThan(0.12);
  });

  it("a duck left on the dry counter can hop back into the sink", () => {
    const k = flooded();
    k.turnTap();
    run(k, 25);
    k.place(9, 0, 180);
    for (let i = 0; i < 60 * 15 && !(k.mode === "water"); i++) {
      steer(k, -2, 0);
      if (k.mode === "land" && i % 20 === 0) k.squeak();
      k.step(DT);
    }
    expect(k.mode).toBe("water");
    run(k, 1);
    expect(k.sim.pos.x).toBeLessThan(ROOM.sinkMaxX - 0.7);
  });
});

describe("kitchen: what's in the way on the counter", () => {
  it("lets the washing-up bowl float past, wherever it starts", () => {
    for (const x of [6.6, 9, 14.3]) for (const y of [-2.6, -1.2, 0.5, 1.4, 2.6]) {
      const k = flooded();
      k.place(-4, -1);
      const bowl = k.toys.find((t) => t.kind === "bowl")!;
      k.toys = [bowl];
      bowl.pos.set(x, y);
      bowl.vel.set(0, 0);
      for (let i = 0; i < 60 * 90 && bowl.pos.x < ROOM.edgeX; i++) k.step(DT);
      expect(bowl.pos.x, `from ${x}, ${y}`).toBeGreaterThan(ROOM.edgeX);
    }
  }, 30000);

  it("never moves a duck coming down on an appliance or the scales by a jump", () => {
    for (const at of [...COUNTER_POSTS, ...COUNTER_BOXES.map((o) => ({ x: (o.minX + o.maxX) / 2, y: (o.minY + o.maxY) / 2 })), BUBBLES.bottle, { x: SCALES.standX, y: SCALES.y }]) for (const off of [0, 0.8]) {
      const k = afloat();
      k.place(at.x + off, at.y);
      k.z = 4; k.vz = 0; k.mode = "air";
      let last = k.sim.pos.clone(), biggest = 0;
      run(k, 3, () => { k.sim.setStick(0, 0); biggest = Math.max(biggest, last.distanceTo(k.sim.pos)); last = k.sim.pos.clone(); });
      expect(biggest).toBeLessThan(0.2);
    }
  });
});

it("kitchen: the step stool can be hopped up, one tread at a time", () => {
  const k = afloat(), [low, high] = FLOOR.steps;
  k.place(low.minX - 1, -6.5, 0);
  let top = -Infinity;
  for (let i = 0; i < 60 * 12 && top < FLOOR.z + high.top; i++) {
    steer(k, high.maxX - 0.6, -6.5);
    if (k.mode === "land" && i % 30 === 0) k.squeak();
    k.step(DT);
    if (k.mode === "land") top = Math.max(top, k.z);
  }
  expect(top).toBeCloseTo(FLOOR.z + high.top);
});

describe("kitchen: the floor", () => {

  it("drops the duck off the counter into the lake below, afloat and clear of the falls", () => {
    const k = flooded();
    k.place(28, 0, 0);
    let biggest = 0, z = k.z;
    for (let i = 0; i < 600 && !(k.onFloor && k.mode === "water"); i++) { k.step(DT); biggest = Math.max(biggest, Math.abs(k.z - z)); z = k.z; }
    expect(k.done.has("edge")).toBe(true);
    expect(k.splashed).toBeGreaterThan(0.8);
    expect(biggest).toBeLessThan(0.3); // falls, never jumps
    run(k, 4);
    expect(k.z).toBeCloseTo(k.floor.level);
    expect(k.sim.pos.x).toBeGreaterThan(33);
  });

  it("sends waves from the falls that can be surfed to the dog flap and out", () => {
    const k = lake();
    k.place(36, -3, 0);
    let surfed = 0;
    for (let i = 0; i < 60 * 40 && k.mode !== "out"; i++) { steer(k, k.sim.pos.x + 6, FLOOR.flap.y + (k.sim.pos.x < 40 ? 0.4 : 0)); k.step(DT); if (k.sim.surfing) surfed++; }
    expect(k.mode).toBe("out");
    expect(surfed).toBeGreaterThan(60);
    run(k, KITCHEN.finaleAfter + 0.1);
    expect(k.finished).toBe(true);
    expect(k.sim.pos.x).toBeGreaterThan(FLOOR.maxX + 4);
  });

  it("keeps what's floating on the floor down there, even shoved at the counter", () => {
    const k = lake();
    k.turnTap();
    run(k, 20);
    for (const t of k.toys.filter((t) => t.kind !== "sponge" && !t.held)) { t.pos.set(30.9, -9); t.z = k.floor.level; }
    run(k, 5, () => { for (const t of k.toys) if (t.kind !== "sponge" && !t.held) { t.vel.x = -1.5; expect(t.z).toBeLessThan(-8); } });
  });

  it("doesn't throw the duck out backwards on a wave rolling away from the flap", () => {
    const k = lake();
    k.place(56.1, FLOOR.flap.y, 180);
    run(k, 25, () => { if (k.sim.pos.x < 55.5) k.place(56.1, FLOOR.flap.y, 180); steer(k, 30, FLOOR.flap.y); });
    expect(k.done.has("flap")).toBe(false);
  });

  it("opens the flap to a duck that just paddles into it, with no waves about, or walks up on a dry floor", () => {
    const still = lake();
    still.turnTap();
    run(still, 40);
    for (const k of [still, afloat()]) for (const dy of [-1.8, 0, 1.8]) {
      k.place(54, FLOOR.flap.y + dy, 0);
      for (let i = 0; i < 60 * 15 && k.mode !== "out"; i++) { steer(k, k.sim.pos.x + 5, k.sim.pos.y); k.step(DT); }
      expect(k.mode, `from ${dy}`).toBe("out");
    }
  });

  it("doesn't open the flap to a duck only drifting against it", () => {
    const k = lake();
    k.turnTap();
    run(k, 40);
    k.place(56.4, FLOOR.flap.y, 90);
    run(k, 5, () => k.sim.setStick(0, 0));
    expect(k.mode).toBe("water");
  });

  it("the washing machine floods a dry floor and sends waves, so no one is stranded there", () => {
    const k = afloat();
    k.place(37, 0, 90);
    expect(k.mode).toBe("land");
    for (let i = 0; i < 60 * 30 && !k.done.has("washer"); i++) { steer(k, 37, 9); if (i % 30 === 0) k.squeak(); k.step(DT); }
    expect(k.done.has("washer")).toBe(true);
    run(k, LAKE.washerShake + 3, () => k.sim.setStick(0, 0));
    expect(k.mode).toBe("water");
    expect(k.floor.waves.peak()).toBeGreaterThan(0.2);
    // ...and with no falls, its waves are enough to surf out on
    for (let i = 0; i < 60 * 90 && k.mode !== "out"; i++) {
      if (k.floor.washing === Infinity) steer(k, 37, 9); else steer(k, k.sim.pos.x + 4, FLOOR.flap.y);
      k.step(DT);
    }
    expect(k.mode).toBe("out");
  });

  it("Biscuit's bed bounces the duck up to a magnet a plain hop can't reach", () => {
    const k = lake();
    const b = FLOOR.bed;
    k.place(44.7, b.maxY + 0.7, -90);
    steer(k, 44.7, -20);
    k.squeak();
    expect(k.done.has("bounce")).toBe(false);
    for (let i = 0; i < 60 * 10 && !k.done.has("bounce"); i++) { steer(k, FLOOR.magnet.x, FLOOR.magnet.y); if (k.mode === "land" && i % 20 === 0) k.squeak(); k.step(DT); }
    expect(k.done.has("bounce")).toBe(true);
  });

  it("a duck left alone never ends up inside the furniture", () => {
    const k = lake();
    for (const x of [36, 42, 48]) {
      k.place(x, -3);
      run(k, 20, () => { for (const l of FLOOR_POSTS) expect(Math.hypot(k.sim.pos.x - l.x, k.sim.pos.y - l.y)).toBeGreaterThan(l.r + 0.3); });
    }
  });
});

describe("kitchen: hopping about", () => {
  const b = FLOOR.bed;
  /** On the dry floor, the water never having come. */
  const dry = (x: number, y: number, heading = -90) => { const k = afloat(); k.place(x, y, heading); return k; };
  const letGo = (k: KitchenLevel) => k.sim.setStick(0, 0);

  it("a hop keeps the duck's speed, even with the stick let go", () => {
    const k = dry(46, 0);
    run(k, 1, () => steer(k, 46, -20));
    const before = k.sim.vel.y;
    letGo(k);
    k.squeak();
    run(k, 0.3);
    expect(before).toBeLessThan(-1);
    expect(k.sim.vel.y).toBeCloseTo(before);
  });

  it("landing doesn't stop it dead: it glides on a little, then comes to rest and counts as frozen", () => {
    const k = dry(46, 0);
    steer(k, 46, -20);
    k.squeak();
    letGo(k);
    while (k.mode === "air") k.step(DT);
    const y = k.sim.pos.y;
    expect(k.sim.vel.y).toBeLessThan(-2);
    run(k, 2);
    expect(y - k.sim.pos.y).toBeGreaterThan(0.4);
    expect(y - k.sim.pos.y).toBeLessThan(1);
    expect(k.sim.isStill).toBe(true);
  });

  it("glides further than in the bath after letting go afloat, but still freezes soon", () => {
    const k = afloat();
    k.toys = [];
    k.place(-4, 1.5, 0);
    run(k, 1.5, () => steer(k, 20, 1.5));
    const x = k.sim.pos.x;
    letGo(k);
    run(k, 1.6);
    expect(k.sim.pos.x - x).toBeGreaterThan(0.3);
    expect(k.sim.isStill).toBe(true);
  });

  it("can be steered in the air: turned round, or got going from a hop on the spot", () => {
    const k = dry(46, 0);
    k.squeak();
    run(k, 0.5, () => steer(k, 60, 0));
    expect(k.mode).toBe("air");
    expect(k.sim.vel.x).toBeGreaterThan(2);
    run(k, 0.3, () => steer(k, 0, 0));
    expect(k.sim.vel.x).toBeLessThan(0);
  });

  /** Waddle off the bed's side, then squeak `late` seconds after slipping off it. */
  const slipOff = (late: number) => {
    const k = dry(44.7, b.maxY - 0.5, 90);
    for (let i = 0; i < 300 && k.mode === "land"; i++) { steer(k, 44.7, 20); k.step(DT); }
    expect(k.mode).toBe("air");
    run(k, late);
    k.squeak();
    return k;
  };
  it("can still hop just after slipping off an edge, but only once and not much later", () => {
    const k = slipOff(0.1);
    expect(k.hops).toBe(1);
    expect(k.vz).toBe(KITCHEN.bedHop); // as high as from the bed itself
    k.step(DT);
    k.squeak();
    expect(k.hops).toBe(1);
    expect(slipOff(0.25).hops).toBe(0);
  });

  it("a hop asked for just before landing happens on landing, but not one asked for long before", () => {
    let airtime = 0;
    const first = dry(46, 0);
    first.squeak();
    while (first.mode === "air") { first.step(DT); airtime++; }
    const hopsAfter = (early: number) => {
      const k = dry(46, 0);
      k.squeak();
      run(k, airtime * DT - early);
      k.squeak();
      run(k, 0.3);
      return k.hops;
    };
    expect(hopsAfter(0.08)).toBe(2);
    expect(hopsAfter(0.25)).toBe(1);
  });

  it("gets onto Biscuit's bed from a dry floor in one moving hop, from anywhere in a wide stretch, and stays on", () => {
    for (const gap of [0.6, 0.9, 1.2, 1.5, 1.8]) {
      const k = dry(44.7, b.maxY + gap);
      steer(k, 44.7, -20);
      k.squeak();
      run(k, 1, () => { if (k.sim.pos.y < b.maxY - 0.6) letGo(k); });
      run(k, 2);
      expect(k.z, `from ${gap} away`).toBeCloseTo(FLOOR.z + b.top);
    }
  });

  it("the top shelf still needs the scales or a bubble: a hop from the highest thing on the counter falls well short", () => {
    const k = afloat(), c = ROOM.coffee;
    k.place((c.minX + c.maxX) / 2, c.minY + 0.4, 90, c.top);
    expect(k.z).toBe(c.top);
    let top = -Infinity;
    k.squeak();
    run(k, 0.6, () => { top = Math.max(top, k.z); });
    expect(top).toBeGreaterThan(c.top + 1);
    expect(top + KITCHEN.ledge).toBeLessThan(5.5);
  });

  it("lands on the mop bucket and the pedal bin whether the floor is dry or flooded, and floats beside them", () => {
    for (const wet of [false, true]) for (const o of [FLOOR.bucket, FLOOR.bin]) {
      const k = wet ? lake() : afloat();
      k.place(o.x, o.y, 0, 0);
      expect(k.z).toBe(FLOOR.z + o.top);
      k.squeak();
      run(k, 2);
      expect(k.mode).toBe("land");
      expect(k.z).toBe(FLOOR.z + o.top);
      k.place(o.x, o.y - o.r - 0.8);
      expect(k.mode).toBe(wet ? "water" : "land");
      expect(k.z).toBeLessThan(FLOOR.z + 1);
    }
  });

  it("hops from the step stool to the mop bucket over the flooded floor", () => {
    const k = lake(), o = FLOOR.bucket, from = FLOOR.steps[1];
    k.place(from.maxX - 0.1, from.minY + 0.1, -40, FLOOR.z + 2);
    expect(k.z).toBe(FLOOR.z + from.top);
    steer(k, o.x, o.y);
    k.squeak();
    for (let i = 0; i < 90 && k.mode === "air"; i++) { steer(k, o.x, o.y); k.step(DT); }
    expect(k.mode).toBe("land");
    expect(k.z).toBe(FLOOR.z + o.top);
  });

  it("a hop from the floor doesn't reach the magnet without the bed", () => {
    const k = dry(44.7, b.maxY + 0.7);
    let top = -Infinity;
    k.squeak();
    run(k, 1, () => { top = Math.max(top, k.z); });
    expect(top + LAKE.deep).toBeLessThan(FLOOR.z + b.top + FLOOR.magnet.above - 0.9);
  });
});

it("a player can do everything on the list in a couple of minutes, and start again", () => {
  const k = afloat();
  for (let i = 0; i < 60 * 300 && !k.finished; i++) {
    const p = k.sim.pos, s = sponge(k).pos, h = ROOM.hole;
    if (!k.plugged) {
      // Get behind the sponge, then shove it at the plughole
      const d = new THREE.Vector2(s.x - h.x, s.y - h.y).normalize(), bx = s.x + d.x * 1.5, by = s.y + d.y * 1.5;
      if (Math.hypot(p.x - bx, p.y - by) < 0.7) steer(k, h.x, h.y);
      // (round it, not through it, when it's in the way)
      else if ((p.x - s.x) * d.x + (p.y - s.y) * d.y < 0.6) steer(k, s.x - d.y * 2 + d.x, s.y + d.x * 2 + d.y);
      else steer(k, Math.min(5, bx), Math.max(-2.7, Math.min(2.7, by)));
    } else if (!k.tapOn) steer(k, ROOM.tap.x, 9);
    else if (!k.done.has("surf") && p.x < 20) steer(k, p.x + 5, 0);
    else if (!k.done.has("magnet")) {
      if (k.mode === "land") { steer(k, ROOM.magnet.x, ROOM.magnet.y); if (i % 30 === 0) k.squeak(); }
      else if (p.x < 21.5) steer(k, 23, 0.6);
      else { steer(k, 24, -2); if (p.y < 1 && i % 30 === 0) k.squeak(); }
    } else if (!k.onFloor && !k.done.has("shelf")) {
      // Onto the scales' pan, and wait for the orange; then along the shelf
      if (k.z > 5) steer(k, SHELF.magnet.x, SHELF.magnet.y);
      else if (k.mode === "air" && k.vz > 0 && k.done.has("scales")) k.sim.setStick(0, 0);
      else if (Math.hypot(p.x - SCALES.panX, p.y - SCALES.y) < 0.5) k.sim.setStick(0, 0);
      else { steer(k, SCALES.panX, p.x > 17 && p.y < 1.6 ? -1.6 : SCALES.y); if (i % 40 === 0) k.squeak(); }
    } else if (!k.onFloor && !k.done.has("bubble")) {
      if (k.mode === "bubble") { steer(k, 12, 2.4); if (k.z > 7 && p.x > 11) k.squeak(); }
      else if (k.bubbles.all.length > 0) { const o = k.bubbles.all[0].pos; steer(k, o.x, o.y); }
      else if (k.z < 5 && p.x > 10) steer(k, 9, 0);
      else steer(k, BUBBLES.bottle.x, BUBBLES.bottle.y);
    } else if (k.z > 5 && !k.done.has("tray")) steer(k, TRAY.x, TRAY.y);
    else if (!k.onFloor) { steer(k, 32, 0); if (k.mode === "land" && i % 30 === 0) k.squeak(); }
    else if (!k.done.has("washer")) steer(k, FLOOR.washer.x, p.x < 34 ? 0 : 9);
    else if (!k.done.has("bounce")) {
      const m = FLOOR.magnet;
      if (k.mode === "land" || p.y < -7) { steer(k, m.x, m.y); if (i % 30 === 0) k.squeak(); } else if (p.x < 41) steer(k, 41.2, -3); else steer(k, 41.2, -9);
      if (k.mode === "water" && p.y < -8 && p.x < 42.5) steer(k, m.x, m.y);
    } else if (p.x < 47.5 && p.y < -7.3) steer(k, 47.8, p.x > 47 ? -3 : -7.2);
    else steer(k, p.x + 5, FLOOR.flap.y);
    k.step(DT);
  }
  expect([...k.done].sort()).toEqual(GOALS.map((g) => g.name).sort());
  expect(k.finished).toBe(true);
  k.restart();
  expect(k.done.size).toBe(0);
  run(k, 4);
  expect(k.mode).toBe("water");
  expect(k.level).toBe(KITCHEN.lowLevel);
});

it("random play never breaks out of the room or leaves the duck with a broken position", () => {
  let seed = 5;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const k = make();
  for (let i = 0; i < 60 * 600; i++) {
    if (i % 25 === 0) { const a = rand() * 6.283, m = rand() < 0.2 ? 0 : 1; k.sim.setStick(m * Math.cos(a), m * Math.sin(a)); }
    if (rand() < 0.02) k.squeak();
    if (rand() < 0.0005) k.turnTap();
    k.step(DT);
    const p = k.sim.pos;
    expect(Number.isFinite(p.x + p.y + k.z)).toBe(true);
    expect(p.x).toBeGreaterThan(ROOM.sinkMinX);
    expect(p.y).toBeLessThan(ROOM.maxY);
    expect(p.y).toBeGreaterThan(k.onFloor ? FLOOR.minY : ROOM.minY);
    if (k.mode !== "out") expect(p.x).toBeLessThan(FLOOR.maxX);
    expect(k.z).toBeGreaterThanOrEqual(k.mode === "out" ? FLOOR.gardenZ : k.onFloor ? FLOOR.z : -ROOM.sinkDepth);
    if (k.finished) k.restart();
  }
}, 30_000);

describe("kitchen: the scales", () => {
  /** Sat in the low pan on the dry counter, and how the fling went. */
  const flung = (steering?: [number, number]) => {
    const k = afloat();
    k.place(SCALES.panX, SCALES.y, 0, 1);
    let top = 0;
    for (let i = 0; i < 60 * 6 && !(k.done.has("scales") && k.mode !== "air"); i++) {
      if (steering) steer(k, k.sim.pos.x + steering[0], k.sim.pos.y + steering[1]);
      else k.sim.setStick(0, 0);
      if (steering && !k.done.has("scales")) { k.sim.pos.set(SCALES.panX, SCALES.y); k.sim.vel.set(0, 0); }
      k.step(DT);
      top = Math.max(top, k.z);
    }
    return { k, top };
  };

  it("flings a duck that just sits there up onto the top shelf", () => {
    const { k, top } = flung();
    expect(k.done.has("scales")).toBe(true);
    expect(top).toBeGreaterThan(SHELF.top + 1);
    expect(k.mode).toBe("land");
    expect(k.z).toBe(SHELF.top);
  });

  it("flings it the way the player points", () => {
    const { k } = flung([3, -2]);
    expect(k.sim.pos.x).toBeGreaterThan(SCALES.panX + 2);
    expect(k.z).toBeLessThan(1);
  });

  it("can be hopped onto from the counter, wet or dry", () => {
    for (const k of [afloat(), flooded()]) {
      k.place(13.9, 1.9, 0);
      for (let i = 0; i < 60 * 12 && !k.done.has("scales"); i++) {
        if (Math.hypot(k.sim.pos.x - SCALES.panX, k.sim.pos.y - SCALES.y) < 0.5) k.sim.setStick(0, 0);
        else { steer(k, SCALES.panX, SCALES.y); if (i % 40 === 0) k.squeak(); }
        k.step(DT);
      }
      expect(k.done.has("scales")).toBe(true);
    }
  });

  it("never runs out of oranges, and the used ones float off", () => {
    const k = flooded();
    for (let n = 0; n < 5; n++) {
      k.place(SCALES.panX, SCALES.y, 0, 1);
      k.scales.reset();
      run(k, Scales.hitAt + 0.1, () => k.sim.setStick(0, 0));
      expect(k.done.has("scales")).toBe(true);
      k.done.delete("scales");
      run(k, 4);
      expect(k.toys.filter((t) => t.kind === "orange" && t.held && !t.away)).toHaveLength(1);
    }
    expect(k.toys.filter((t) => t.kind === "orange" && !t.held && t.z < 1).length).toBeGreaterThan(1);
  });
});

describe("kitchen: the bubbles", () => {
  /** In a bubble, blown by bumping the bottle on a dry counter. */
  const riding = () => {
    const k = afloat();
    k.place(BUBBLES.bottle.x, 1.4, 90);
    for (let i = 0; i < 60 * 15 && k.mode !== "bubble"; i++) {
      const o = k.bubbles.all[0]?.pos ?? BUBBLES.bottle;
      steer(k, o.x, o.y);
      k.step(DT);
    }
    return k;
  };

  it("blows one when the duck leans on the bottle, and it carries the duck up", () => {
    const k = riding();
    expect(k.mode).toBe("bubble");
    run(k, 6, () => k.sim.setStick(0, 0));
    expect(k.z).toBeGreaterThan(SHELF.top + 1);
  });

  it("steers over the top shelf, and a squeak pops it there", () => {
    const k = riding();
    run(k, 5, () => steer(k, 12, 2.4));
    k.squeak();
    expect(k.mode).toBe("air");
    expect(k.popped).toBe(1);
    run(k, 1.5, () => k.sim.setStick(0, 0));
    expect(k.z).toBe(SHELF.top);
    expect(k.done.has("bubble")).toBe(true);
  });

  it("doesn't pick up a magnet far below", () => {
    const k = riding();
    k.sim.pos.set(ROOM.magnet.x, ROOM.magnet.y);
    k.z = 7;
    run(k, 0.5, () => k.sim.setStick(0, 0));
    expect(k.done.has("magnet")).toBe(false);
  });

  it("can go out over the empty sink and back", () => {
    const k = riding();
    while (k.z < 3) k.step(DT);
    for (let i = 0; i < 240 && k.sim.pos.x > 3; i++) { steer(k, 0, 1); k.step(DT); }
    expect(k.sim.pos.x).toBeLessThan(ROOM.sinkMaxX - 1);
    for (let i = 0; i < 360 && k.sim.pos.x < 8; i++) { steer(k, 12, 1); k.step(DT); }
    expect(k.sim.pos.x).toBeGreaterThan(ROOM.sinkMaxX + 1);
  });

  it("pops by itself in the end, and never drifts out over the floor", () => {
    const k = riding();
    for (let i = 0; i < 60 * (BUBBLES.ride + 1) && k.mode === "bubble"; i++) { steer(k, 60, 0); k.step(DT); }
    expect(k.mode).toBe("air");
    expect(k.onFloor).toBe(false);
  });
});

describe("kitchen: the baking tray", () => {
  const sledging = (k: KitchenLevel) => { k.place(TRAY.x, TRAY.y, 0, SHELF.top); k.step(DT); expect(k.mode).toBe("tray"); return k; };

  it("sledges off the shelf's end and lands on the floor, flooded or dry", () => {
    for (const k of [afloat(), flooded()]) {
      sledging(k);
      let splash = 0;
      run(k, 5, () => { k.sim.setStick(0, 0); splash = Math.max(splash, k.splashed); });
      expect(k.onFloor).toBe(true);
      expect(k.sim.pos.x).toBeGreaterThan(34);
      expect(k.done.has("tray")).toBe(true);
      expect(splash > 0.9).toBe(k.floor.depth > 0);
    }
  });

  it("opens the dog flap when it's ridden into it", () => {
    const k = sledging(flooded());
    for (let i = 0; i < 60 * 15 && k.mode !== "out"; i++) {
      steer(k, k.sim.pos.x + 3, FLOOR.flap.y);
      k.step(DT);
    }
    expect(k.mode).toBe("out");
  });

  it("stops in the end, and leaves the tray to float", () => {
    const k = sledging(flooded());
    for (let i = 0; i < 60 * 25 && (k.mode === "tray" || i < 5); i++) { steer(k, 44, -14); k.step(DT); }
    run(k, 2, () => k.sim.setStick(0, 0));
    expect(k.mode).toBe("water");
    expect(k.tray.held).toBe(false);
    expect(k.tray.z).toBeLessThan(FLOOR.z + 2);
  });
});
