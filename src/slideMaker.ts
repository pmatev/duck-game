/**
 * New water slides: a seed (a word or a number) makes one, always the same one for the same seed. It's put together from
 * parts, each a few pieces of slide with the things that belong on it, one after another, and a part that would run
 * through the rest of the slide is swapped for another. Every slide starts with a drop and ends off a ramp into the pool.
 */
import { FIRST, FLUME, loop, POOL, SlideCourse, type Layer, type Piece, type Plan } from "./slideCourse";
import { sceneRandom } from "./sums";

type Random = () => number;
interface Part { name: string; pieces: Piece[]; things(l: Layer): void }

export const MAKER = {
  /** Parts between the first drop and the end. */
  parts: 8,
  /** The least room between two stretches of slide passing each other, middle to middle, and how far apart along the slide counts as another stretch (units). */
  room: 2 * FLUME.radius + 1, along: 26,
  /** The most tries at a slide before giving up on a seed (it hasn't happened: tests/unit/slideMaker.test.ts). */
  tries: 60,
  /** The furthest a slide or its pool may reach from the middle of the park: short of the hills (units). */
  park: 320,
};

const between = (r: Random, low: number, high: number) => low + (high - low) * r();
const sign = (r: Random) => (r() < 0.5 ? -1 : 1);

/** The parts a slide can be made of. In a bend to the left (turn > 0) the duck is thrown up the right-hand wall (a > 0). */
const PARTS: Record<string, (r: Random) => Omit<Part, "name">> = {
  bends(r) {
    const first = sign(r), count = r() < 0.5 ? 2 : 3, bends = Array.from({ length: count }, (_, i) => ({ side: i % 2 ? -first : first, turn: between(r, 80, 150) })), ring = Math.floor(r() * count);
    return {
      pieces: bends.map(({ side, turn }, i) => ({ long: Math.round(12 + 0.33 * turn), turn: side * turn, pitch: -between(r, 8, 12), name: `bend${i}`, ...(i ? {} : { stretch: "bends" }) }) as Piece),
      things({ at, line, rings, whooshes }) {
        bends.forEach(({ side }, i) => {
          if (i === ring) { line(at(`bend${i}`, 0.15), at(`bend${i}`, 0.45), 6, 0.75 * side); rings.push({ s: at(`bend${i}`, 0.65), a: 0.85 * side, h: 0.6 }); } else line(at(`bend${i}`, 0.2), at(`bend${i}`, 0.8), 8, 0.75 * side);
        });
        whooshes.push({ s: at(`bend${count - 1}`, 0.9), a: 0.5 * bends[count - 1].side, h: 0 });
      },
    };
  },
  /** One long curve, round and round in the open air. */
  sweep(r) {
    const side = sign(r), turn = between(r, 230, 330);
    return {
      pieces: [{ long: Math.round(0.36 * turn), turn: side * turn, pitch: -between(r, 11, 13), stretch: "twins", name: "sweep" }],
      things({ at, line, rings, whooshes }) {
        line(at("sweep", 0.12), at("sweep", 0.4), 9, 0.8 * side);
        rings.push({ s: at("sweep", 0.52), a: 0.85 * side, h: 0.6 });
        line(at("sweep", 0.62), at("sweep", 0.88), 8, 0.8 * side, 0.2 * side);
        whooshes.push({ s: at("sweep", 0.05), a: 0, h: 0 });
      },
    };
  },
  hills(r) {
    const count = r() < 0.5 ? 1 : 2;
    return {
      pieces: Array.from({ length: count }, (_, i): Piece[] => [
        { long: 24, pitch: between(r, 12, 17), name: `hill${i}`, ...(i ? {} : { stretch: "hill" }) }, { long: 30, pitch: -between(r, 22, 28), name: `crest${i}` }, { long: 24, pitch: i < count - 1 ? -8 : -4 },
      ]).flat(),
      things({ at, line, rings, noodles }) {
        for (let i = 0; i < count; i++) {
          noodles.push({ s: at(`hill${i}`, 0.5), a: 0, h: 0 });
          line(at(`crest${i}`, 0.1), at(`crest${i}`, 0.6), 6, 0, 0, 0.6, 1.3);
          rings.push({ s: at(`crest${i}`, 0.35), a: 0, h: 1.7 });
        }
      },
    };
  },
  loop(r) {
    const side = 7 * sign(r);
    return {
      pieces: [{ long: 18, pitch: 0, stretch: "loop", name: "runIn" }, loop("loop", side), { long: 16, pitch: -6 }],
      things({ at, line, whooshes }) { whooshes.push({ s: at("runIn", 0.6), a: 0, h: 0 }); line(at("loop", 0.15), at("loop", 0.85), 12, 0); },
    };
  },
  twins(r) {
    const side = 7 * sign(r);
    return {
      pieces: [{ long: 18, pitch: 0, stretch: "loop", name: "runIn" }, { ...loop("one", side, 60), cheer: undefined }, { long: 12, pitch: 0 }, { ...loop("two", side, 60), cheer: "Double loop!" }, { long: 16, pitch: -6 }],
      things({ at, line, whooshes }) {
        whooshes.push({ s: at("runIn", 0.6), a: 0, h: 0 });
        line(at("one", 0.15), at("one", 0.85), 10, 0.5, -0.5);
        line(at("two", 0.15), at("two", 0.85), 10, -0.5, 0.5);
      },
    };
  },
  jump(r) {
    const big = r() < 0.5;
    return {
      pieces: [{ long: big ? 20 : 18, pitch: big ? 30 : 22, stretch: "jump", name: "ramp" }, { long: big ? 56 : 32, pitch: big ? -40 : -30, kind: "gap", name: "gap" }, { long: 26, pitch: -8, name: "land" }],
      things({ at, line, rings, whooshes }) {
        const side = sign(r);
        whooshes.push({ s: at("ramp", 0.3), a: 0, h: 0 });
        if (big) rings.push({ s: at("gap", 0.3), a: -0.7 * side, h: 0.2 }, { s: at("gap", 0.72), a: 0.7 * side, h: 0.2 }); else rings.push({ s: at("gap", 0.5), a: 0, h: 0.2 });
        line(at("land", 0.3), at("land", 0.9), 5, 0);
      },
    };
  },
  tunnel(r) {
    const side = sign(r), turn = between(r, 330, 620), rounds = Math.round(turn / 120);
    return {
      pieces: [{ long: Math.round(0.31 * turn), turn: side * turn, pitch: -between(r, 10.5, 12.5), kind: "tunnel", stretch: "tunnel", name: "tunnel" }],
      things({ at, line, whooshes }) {
        for (let i = 0; i < rounds; i++) line(at("tunnel", 0.06 + (0.9 * i) / rounds), at("tunnel", 0.02 + (0.9 * (i + 0.65)) / rounds), 6, side * (i % 2 ? -0.35 : 0.95));
        whooshes.push({ s: at("tunnel", 0.5), a: 0.55 * side, h: 0 });
      },
    };
  },
  alley(r) {
    const side = sign(r);
    return {
      pieces: [{ long: 18, pitch: -5, stretch: "alley" }, { long: Math.round(between(r, 50, 70)), pitch: -10, name: "alley" }, { long: 16, pitch: -8, name: "out" }],
      things({ at, line, balls, noodles }) {
        for (let i = 0; i < 7; i++) balls.push({ s: at("alley", 0.04 + 0.13 * i), a: side * [0, -0.5, 0.5, 0, 0.6, -0.6, 0][i], h: 0.45 });
        noodles.push({ s: at("alley", 0.5), a: 0, h: 0 });
        line(at("out", 0.1), at("out", 0.9), 4, 0);
      },
    };
  },
  /** Straight down again, and up over the other side. */
  dip(r) {
    const steep = between(r, 36, 48);
    return {
      pieces: [{ long: 20, pitch: -steep, stretch: "drop" }, { long: Math.round(between(r, 14, 24)), pitch: -steep, name: "dip" }, { long: 32, pitch: 10, name: "up" }, { long: 24, pitch: -14, name: "over" }],
      things({ at, line, whooshes, rings }) {
        whooshes.push({ s: at("dip", 0.2), a: 0, h: 0 });
        line(at("dip", 0.4), at("up", 0.6), 7, 0);
        rings.push({ s: at("over", 0.4), a: 0, h: 1.4 });
      },
    };
  },
};

const start = (r: Random): Omit<Part, "name"> => {
  const steep = -between(r, 40, 50);
  return {
    pieces: [{ long: 16, pitch: -3, stretch: "drop", name: "start" }, { long: 22, pitch: steep }, { long: Math.round(between(r, 24, 40)), pitch: steep, name: "drop" }, { long: 30, pitch: -5 }],
    things({ at, line, whooshes }) { line(at("start", 0.75), at("drop", 0.2), 6, 0); whooshes.push({ s: at("drop", 0.4), a: 0, h: 0 }); },
  };
};
const finish = (r: Random): Omit<Part, "name"> => {
  const side = sign(r), turn = between(r, 90, 140);
  return {
    pieces: [
      { long: Math.round(0.43 * turn), turn: side * turn, pitch: -8, stretch: "plunge", name: "bend" }, { long: 22, pitch: -50 }, { long: 22, pitch: -50, name: "plunge" },
      { long: 34, pitch: 18, name: "ramp" }, { long: 50, pitch: -34, kind: "gap", name: "gap" },
    ],
    things({ at, line, rings, whooshes, noodles }) {
      noodles.push({ s: at("bend", 0.12), a: 0, h: 0 });
      line(at("bend", 0.25), at("bend", 0.8), 8, 0.8 * side);
      whooshes.push({ s: at("plunge", 0.3), a: 0, h: 0 }, { s: at("ramp", 0.7), a: 0, h: 0 });
      line(at("plunge", 0.5), at("ramp", 0.5), 7, 0);
      rings.push({ s: at("gap", 0.5), a: 0, h: 0.2 });
    },
  };
};

const planOf = (parts: readonly Part[]): Plan => ({
  pieces: parts.flatMap(({ name, pieces }) => pieces.map((p) => (p.name ? { ...p, name: name + p.name } : p))),
  things: (l) => { for (const { name, things } of parts) things(l.part(name)); },
});

/** Whether the slide keeps clear of itself from `from` on (what's before that has been looked at), of the tower it starts from, and of the ground and the pool if it's `whole`. */
function clear(c: SlideCourse, from: number, whole: boolean) {
  const step = 3, spots: { s: number; x: number; y: number; z: number }[] = [];
  for (let s = 0; s < c.length; s += step) { const { x, y, z } = c.frame(s).pos; spots.push({ s, x, y, z }); }
  for (const p of spots) {
    if (p.s > 60 && Math.hypot(p.x, p.y) < 17) return false;
    if (p.s < from) continue;
    for (const q of spots) { if (q.s > p.s - MAKER.along) break; if ((p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2 < MAKER.room ** 2) return false; }
  }
  if (!whole) return true;
  const end = c.frame(c.length), l = Math.hypot(end.along.x, end.along.y), wx = end.along.x / l, wy = end.along.y / l;
  // It keeps within the park, short of the hills round it
  const far = POOL.long - POOL.in, out = (x: number, y: number) => Math.hypot(x - c.mid.x, y - c.mid.y) > MAKER.park;
  if (out(end.pos.x + far * wx, end.pos.y + far * wy) || spots.some((p) => out(p.x, p.y))) return false;
  return spots.every((p) => {
    const dx = p.x - end.pos.x, dy = p.y - end.pos.y, along = dx * wx + dy * wy, across = Math.abs(dy * wx - dx * wy);
    // (over the pool and its parasols only high up, but for the last ramp)
    return p.z > FLUME.radius + 1.5 && (p.s > c.length - 70 || p.z > POOL.z + 24 || along < -POOL.in - 8 || along > POOL.long || across > POOL.half + 18);
  });
}

/** A whole number from 1 up for a seed, spread out so that seeds that look alike don't make slides that do. */
function numberFor(seed: string) {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) % 2147483646 + 1;
}

/** The slide for a seed. */
export function makeSlide(seed: string): SlideCourse {
  const r = sceneRandom(numberFor(seed));
  for (let i = 0; i < MAKER.tries; i++) { const made = attempt(r); if (made) return made; }
  return new SlideCourse(FIRST);
}

function attempt(r: Random): SlideCourse | undefined {
  const parts: Part[] = [{ name: "0.", ...start(r) }], kinds: string[] = [];
  let c = new SlideCourse(planOf(parts));
  /** Add a part, if there's room for it. */
  const add = (part: Omit<Part, "name">, whole = false) => {
    const next = [...parts, { name: `${parts.length}.`, ...part }], longer = new SlideCourse(planOf(next));
    if (!clear(longer, c.length, whole)) return false;
    parts.push(next[next.length - 1]);
    c = longer;
    return true;
  };
  // Every slide has a loop and a jump somewhere, and never the same thing twice running
  const spin = Math.floor(r() * MAKER.parts), fly = (spin + 2 + Math.floor(r() * (MAKER.parts - 3))) % MAKER.parts, LOOPS = ["loop", "twins"];
  while (kinds.length < MAKER.parts) {
    const n = kinds.length, near = kinds.slice(-2);
    const bag = n === spin ? LOOPS : n === fly ? ["jump"] : Object.keys(PARTS).filter((k) => k !== near[near.length - 1] && kinds.filter((o) => o === k).length < 2
      && !(k === "jump" && n + 1 === fly) && !(LOOPS.includes(k) && (n + 1 === spin || near.some((o) => LOOPS.includes(o)))));
    let put = false;
    for (let i = 0; i < 6 && !put; i++) { const kind = bag[Math.floor(r() * bag.length)]; if (add(PARTS[kind](r))) { kinds.push(kind); put = true; } }
    if (!put) return undefined;
  }
  for (let n = 0; n < 6; n++) if (add(finish(r), true)) return c;
  return undefined;
}

/** Which slide to ride: the first one, a new one made from a seed, or the day's, which is the same for everyone. */
export interface Choice { which: "first" | "new" | "day"; seed: string }

/** A seed for a slide nobody has asked for before. */
export const newSeed = () => String(1 + Math.floor(Math.random() * 999999));

/** `asked`: what the address asks for (?slide=): "first", a day (2026-12-30), any other seed, or nothing. Then it's the first slide until that has been ridden, and a new one after. */
export function chooseSlide(asked: string | null, today: string, ridden: boolean): Choice {
  if (asked === "first" || (!asked && !ridden)) return { which: "first", seed: "first" };
  if (!asked) return { which: "new", seed: newSeed() };
  return { which: asked === today ? "day" : "new", seed: asked };
}
export const slideFor = (choice: Choice) => (choice.which === "first" ? new SlideCourse(FIRST) : makeSlide(choice.seed));
