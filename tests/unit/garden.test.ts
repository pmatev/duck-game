import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { GARDEN, GardenLevel } from "../../src/garden";
import { Course, LOST, POND, STREAM } from "../../src/gardenCourse";
import { FENCE, PARK } from "../../src/gardenWave";

const DT = 1 / 60;
const make = () => new GardenLevel(new THREE.Vector2(1, 0));
const run = (g: GardenLevel, seconds: number, each?: () => void) => { for (let i = 0; i < Math.round(seconds * 60); i++) { each?.(); g.step(DT); } };
const steer = (g: GardenLevel, x: number, y: number) => {
  const f = g.sim.forward, dx = x - g.sim.pos.x, dy = y - g.sim.pos.y, l = Math.hypot(dx, dy) || 1;
  g.sim.setStick((dx * f.y - dy * f.x) / l, (dx * f.x + dy * f.y) / l);
};
/** Steer to sit `d` to the left of the middle. */
const lane = (g: GardenLevel, d: number) => { const p = g.course.toWorld(g.s + 4, d); steer(g, p.x, p.y); };

describe("garden: the course", () => {
  const c = new Course();
  it("turns places along the stream into the world and back", () => {
    for (let s = 1; s < c.length; s += 7.3) for (const d of [-2.5, 0, 2]) {
      const p = c.toWorld(s, d), back = c.locate(p.x, p.y, s + 2);
      expect(back.s).toBeCloseTo(s, 0);
      expect(back.d).toBeCloseTo(d, 1);
    }
  });
  it("always runs downhill, and never bends so tightly that its lawn folds over", () => {
    for (let s = 1; s < c.length; s++) {
      expect(c.zAt(s)).toBeLessThan(c.zAt(s - 1));
      expect(Math.abs(c.headingAt(s) - c.headingAt(s - 1))).toBeLessThan(1 / 20);
    }
  });
  it("keeps everything inside the banks, with room to get past every stone", () => {
    for (const o of STREAM.stones) {
      const w = c.half(o.s), gaps = [w - (o.d + o.r), w + (o.d - o.r)];
      expect(Math.max(...gaps), `stone at ${o.s}`).toBeGreaterThan(2 * GARDEN.duckR + GARDEN.bankPad);
    }
    for (const l of LOST) expect(Math.abs(l.d)).toBeLessThan(c.half(l.s) - GARDEN.bankPad);
  });
});

describe("garden: riding the stream", () => {
  it("carries a duck that never paddles all the way to the pond, past every log and stone", () => {
    const g = make();
    let t = 0;
    while (!g.onPond && t < 240) { g.step(DT); t += DT; }
    expect(g.onPond).toBe(true);
    expect(t).toBeGreaterThan(80); // a good long ride
    // It was heaved over the logs, so that goal is still to do
    expect(g.done.has("log")).toBe(false);
    run(g, 3);
    expect(g.done.has("splash")).toBe(true);
  });

  it("never gets stuck or leaves the water, whatever is pressed", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const g = make();
      let r = seed, last = 0, since = 0;
      const where = () => `seed ${seed} at ${g.s.toFixed(1)}, ${g.d.toFixed(1)}`;
      const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 60 * 240 && !g.onPond; i++) {
        if (i % 40 === 0) g.sim.setStick(rnd() * 2 - 1, rnd() * 2 - 0.9);
        if (rnd() < 0.02) g.squeak();
        g.step(DT);
        // (plain checks: expect() on every one of these many steps nearly doubles the time)
        if (!Number.isFinite(g.z + g.sim.pos.x + g.sim.pos.y)) throw new Error(`${where()}: lost its place`);
        if (!(Math.abs(g.d) < g.course.half(g.s) + 0.1)) throw new Error(`${where()}: out of the water`);
        if (g.s > last + 1) { last = g.s; since = 0; } else since += DT;
        if (!(since < 15)) throw new Error(`${where()}: held up`);
      }
      expect(g.onPond, `seed ${seed}`).toBe(true);
    }
  }, 20_000); // (twelve whole rides: a busy CI machine has needed over 5 s)

  it("hops over a log, keeping its speed", () => {
    const g = make(), log = STREAM.logs[0];
    g.place(log.s - 12);
    while (g.s < log.s - 2.2) g.step(DT);
    const before = g.sim.vel.length();
    g.squeak();
    run(g, 0.3);
    expect(g.mode).toBe("air");
    expect(g.sim.vel.length()).toBeGreaterThan(0.9 * before);
    run(g, 1);
    expect(g.s).toBeGreaterThan(log.s + 1);
    expect(g.done.has("log")).toBe(true);
  });

  it("still hops just after the water drops away, and when asked just before landing", () => {
    const g = make(), fall = STREAM.falls[1];
    g.place(fall.s - 3, 1);
    while (g.mode === "water") g.step(DT);
    run(g, 0.1);
    g.squeak();
    expect(g.vz).toBeCloseTo(GARDEN.hopUp);
    while (g.vz > 0 || g.z - g.state().water > 0.35) g.step(DT);
    g.squeak();
    expect(g.hops).toBe(1);
    run(g, 0.3);
    expect(g.hops).toBe(2);
  });

  it("flies off the waterfalls on any screen, fast or slow", () => {
    for (const hz of [30, 60, 120, 144, 240]) for (const f of STREAM.falls) {
      const g = make();
      g.place(f.s - 3);
      let air = 0;
      for (let i = 0; i < 3 * hz && g.s < f.s + 6; i++) { g.step(1 / hz); if (g.mode === "air") air += 1 / hz; }
      expect(air, `fall at ${f.s}, ${hz} Hz`).toBeGreaterThan(0.2);
    }
  });

  it("can't hop back up the waterfalls", () => {
    for (const f of STREAM.falls) {
      const g = make();
      g.place(f.s + 4);
      let jump = 0, was = g.z;
      run(g, 15, () => {
        lane(g, 0);
        const p = g.course.toWorld(Math.max(0, g.s - 4), 0);
        steer(g, p.x, p.y);
        if (g.mode === "water") g.squeak();
        jump = Math.max(jump, g.z - was);
        was = g.z;
      });
      expect(g.s, `fall at ${f.s}`).toBeGreaterThan(f.s - 1);
      expect(jump).toBeLessThan(0.5);
    }
  });

  it("gets no faster and faster from mashing Space", () => {
    const g = make();
    let top = 0, i = 0;
    run(g, 40, () => { if (!g.onPond) { lane(g, 0); if (i++ % 9 === 0) g.squeak(); } top = Math.max(top, g.sim.vel.length()); });
    expect(top).toBeLessThan(12.5);
    g.restart();
    top = i = 0;
    run(g, 1);
    run(g, 20, () => { const p = g.course.toWorld(0, 0); steer(g, p.x - 5, p.y); if (i++ % 9 === 0) g.squeak(); top = Math.max(top, g.sim.vel.length()); });
    expect(top).toBeLessThan(12.5);
  });

  it("glides on when it splashes into the pond, even if it drifted there", () => {
    const g = make();
    g.place(400);
    let flying = 0;
    for (let i = 0; i < 1800 && !g.done.has("splash"); i++) { flying = g.sim.vel.length(); g.step(DT); }
    expect(flying).toBeGreaterThan(3);
    expect(g.sim.vel.length()).toBeGreaterThan(0.7 * flying);
    g.step(DT);
    expect(g.sim.vel.length()).toBeGreaterThan(0.7 * flying);
  });

  it("hops off the top of the island into the water", () => {
    const g = make(), isle = STREAM.island;
    g.place(isle.s, isle.d + 0.2);
    g.z = g.course.zAt(isle.s) + 2;
    g.mode = "air";
    let was = g.d, slide = 0;
    run(g, 5, () => { slide = Math.max(slide, Math.abs(g.d - was)); was = g.d; });
    expect(slide).toBeLessThan(0.15);
    expect(g.mode).toBe("water");
    expect(Math.abs(g.d - isle.d)).toBeGreaterThan(g.course.islandHalf(g.s));
  });

  it("steers in the air", () => {
    const g = make();
    g.place(30, 0);
    g.squeak();
    run(g, 0.6, () => lane(g, 9));
    expect(g.d).toBeGreaterThan(0.6);
  });

  it("flies off a ramp, higher than a hop", () => {
    const g = make(), r = STREAM.ramps[0];
    g.place(r.s - 2, 0);
    let top = 0;
    run(g, 3, () => { lane(g, 0); top = Math.max(top, g.z - g.course.zAt(g.s)); });
    expect(g.done.has("ramp")).toBe(true);
    expect(top).toBeGreaterThan(1.4);
  });

  it("the hose's jets throw the duck up while they run", () => {
    const g = make(), j = STREAM.jets[1];
    let top = 0;
    for (let i = 0; i < 300 && !g.done.has("jet"); i++) { if (Math.abs(g.s - j.s) > 1) g.place(j.s, j.d); g.step(DT); }
    run(g, 1, () => { top = Math.max(top, g.z - g.course.zAt(g.s)); });
    expect(top).toBeGreaterThan(2.3);
    expect(g.ducklings[4].state).toBe("following");
  });
});

describe("garden: the ducklings", () => {
  it("fall in behind the duck in a line, and hop the log after it", () => {
    const g = make();
    g.place(LOST[0].s - 6, LOST[0].d);
    while (g.s < LOST[1].s + 14) { lane(g, g.s < 40 ? LOST[0].d : LOST[1].d); if (g.s > STREAM.logs[0].s - 2.4 && g.s < STREAM.logs[0].s - 1.5 && g.mode === "water") g.squeak(); g.step(DT); }
    expect(g.found).toBe(2);
    const [a, b] = g.ducklings, duck = new THREE.Vector3(g.sim.pos.x, g.sim.pos.y, g.z);
    expect(a.pos.distanceTo(duck)).toBeLessThan(1.6);
    expect(b.pos.distanceTo(duck)).toBeGreaterThan(a.pos.distanceTo(duck));
    expect(b.pos.distanceTo(duck)).toBeLessThan(2.6);
  });

  it("come down into the pond after the duck, even if it stops where it landed", () => {
    const g = make();
    g.place(425);
    g.ducklings.slice(0, 6).forEach((k) => { k.state = "following"; k.since = 9; });
    for (let i = 0; i < 1200 && !g.done.has("splash"); i++) g.step(DT);
    run(g, 3, () => { g.sim.vel.set(0, 0); });
    for (const k of g.ducklings.slice(0, 6)) if (k.pos.x > g.course.mouth.x) expect(k.pos.z - g.course.pondZ, `duckling ${k.id}`).toBeLessThan(0.5);
  });

  it("on the stump can be reached with a hop right beside it, or a bounce off the lily pad", () => {
    for (const from of [{ x: 8, y: 7.6 }, { x: 19.4, y: 8 }, { x: 15, y: 11.5 }]) {
      const g = make(), k = g.ducklings[9];
      g.placeOnPond(from.x, from.y);
      run(g, 12, () => {
        if (k.state !== "waiting") return;
        steer(g, k.pos.x, k.pos.y);
        if (g.mode === "water" && Math.hypot(k.pos.x - g.sim.pos.x, k.pos.y - g.sim.pos.y) < 1.7) g.squeak();
      });
      expect(k.state, `from ${from.x}, ${from.y}`).toBe("following");
    }
  });

  it("missed on the stream, wash down to the pond, where a squeak calls them over", () => {
    const g = make();
    run(g, 200, () => {});
    expect(g.onPond).toBe(true);
    const k = g.ducklings.find((d) => d.state === "pond" && !d.shy)!;
    expect(k).toBeDefined();
    g.sim.setStick(0, 0);
    g.placeOnPond(k.pos.x - g.course.mouth.x + 5 * (k.pos.x > g.course.mouth.x + 20 ? -1 : 1), k.pos.y - g.course.mouth.y);
    g.squeak();
    for (let i = 0; i < 6 && k.state === "pond"; i++) { run(g, 2); g.squeak(); }
    expect(k.state).toBe("following");
  });

  it("can all be found and brought home by a player who just chases them, then leaves for the slide", () => {
    const g = make();
    let t = 0;
    for (; t < 600 && !g.finished; t += DT) {
      if (!g.onPond) {
        const next = g.ducklings.find((k) => k.state === "waiting" && k.s > g.s - 0.5 && k.s < 1e6), l = next && LOST[next.id];
        lane(g, l && l.s - g.s < 25 ? l.d : 0);
      } else {
        const left = g.ducklings.filter((k) => k.state === "pond" || k.state === "waiting");
        const near = left.sort((a, b) => a.pos.distanceToSquared(new THREE.Vector3(g.sim.pos.x, g.sim.pos.y, g.z)) - b.pos.distanceToSquared(new THREE.Vector3(g.sim.pos.x, g.sim.pos.y, g.z)))[0];
        // The one on the stump: by way of the lily pad beside it
        const pad = g.course.mouth.x + POND.pads[1].x;
        if (near?.state === "waiting" && g.mode === "water") steer(g, pad, g.course.mouth.y + POND.pads[1].y);
        else if (near) steer(g, near.pos.x, near.pos.y);
        else steer(g, g.nest.x, g.nest.y);
      }
      g.step(DT);
    }
    expect(g.ducklings.map((k) => k.state).join()).toBe(Array(10).fill("aboard").join());
    expect(g.done.has("home")).toBe(true);
    expect(g.finished).toBe(true);
    expect(g.done.has("pad")).toBe(true);
    expect(t).toBeGreaterThan(100); // (and that is without a wrong turn)
  });
});

describe("garden: the pond", () => {
  it("the falls' waves can be surfed towards the nest", () => {
    const g = make();
    g.placeOnPond(8, 0);
    run(g, 16, () => steer(g, g.nest.x, g.nest.y));
    expect(g.done.has("surf")).toBe(true);
  });

  it("bounces higher and higher on a lily pad", () => {
    const g = make(), p = POND.pads[4];
    g.placeOnPond(p.x - 2.6, p.y);
    const tops: number[] = [];
    let top = 0, was = 0;
    run(g, 8, () => {
      steer(g, g.course.mouth.x + p.x, g.course.mouth.y + p.y);
      const up = g.z - g.course.pondZ;
      if (g.vz > was + 1 && top > 0.5) { tops.push(top); top = 0; }
      was = g.vz;
      top = Math.max(top, up);
    });
    expect(tops.length).toBeGreaterThan(1);
    expect(Math.max(...tops)).toBeGreaterThan(tops[0] + 0.5);
  });

  it("starts afresh", () => {
    const g = make();
    g.placeOnPond(8, 0);
    run(g, 5);
    g.restart();
    expect(g.onPond).toBe(false);
    expect(g.found).toBe(0);
    run(g, 2);
    expect(g.mode).toBe("water");
    expect(g.s).toBeGreaterThan(4);
  });
});

describe("garden: the wave to the slide", () => {
  /** Everyone home, with the duck this far from the end of the stream. */
  const home = (x: number, y: number) => {
    const g = make();
    g.placeOnPond(26, 1);
    g.ducklings.forEach((k) => { k.state = "following"; });
    run(g, 0.1);
    expect(g.done.has("home")).toBe(true);
    g.placeOnPond(x, y);
    return g;
  };

  it.each([[26, 1], [1, 0], [8, -9], [33, 5], [20, 11], [POND.pads[4].x, POND.pads[4].y]])("comes when Mum quacks, and takes everyone through the fence and up to the slide, from %d, %d", (x, y) => {
    for (const push of [0, 1, -1]) {
      const g = home(x, y), { mouth, pondZ } = g.course;
      // (worst cases, checked once at the end: checking every step is slow)
      let t = 0, was = g.z, quacks = 0, jolt = 0, off = 0, overNest = Infinity;
      for (; t < 30 && !g.finished; t += DT) {
        g.sim.setStick(push, 0);
        if (Math.round(t / DT) % 50 === 0) g.squeak();
        g.step(DT);
        quacks += Number(g.quacked);
        jolt = Math.max(jolt, Math.abs(g.z - was));
        was = g.z;
        if (g.mode === "carried" && Math.hypot(g.sim.pos.x - g.nest.x, g.sim.pos.y - g.nest.y) < 1.8) overNest = Math.min(overNest, g.z - pondZ);
        if (g.sim.pos.x - mouth.x > FENCE.x - 1) off = Math.max(off, Math.abs(g.sim.pos.y - mouth.y));
      }
      expect(g.finished).toBe(true);
      expect(quacks).toBe(1);
      expect(t).toBeLessThan(16);
      expect(jolt).toBeLessThan(1);
      expect(off, "through the gap in the fence").toBeLessThan(FENCE.gap - 0.5);
      expect(overNest, "over the top of the nest, not through it").toBeGreaterThan(1.3);
      expect(g.sim.pos.x - mouth.x).toBeGreaterThan(PARK.x - 10);
      expect(g.z - pondZ).toBeGreaterThan(0.95 * g.surge.top);
      for (const k of g.ducklings) {
        expect(k.state).toBe("aboard");
        expect(k.pos.distanceTo(new THREE.Vector3(g.sim.pos.x, g.sim.pos.y, g.z))).toBeLessThan(10);
      }
    }
  });

  it("carries the duck the same on a slow screen as on a fast one", () => {
    const times = [20, 60, 144].map((hz) => { const g = home(26, 1); let t = 0; while (!g.finished && t < 30) { g.step(1 / hz); t += 1 / hz; } return t; });
    for (const t of times) expect(Math.abs(t - times[1])).toBeLessThan(0.3);
  });

  it("is gone again after starting afresh", () => {
    const g = home(26, 1);
    run(g, 7);
    expect(g.mode).toBe("carried");
    g.restart();
    expect(g.surge.on).toBe(false);
    run(g, 3);
    expect(g.mode).toBe("water");
    expect(g.found).toBe(0);
  });
});
