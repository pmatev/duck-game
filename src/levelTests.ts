/**
 * What each level's play tests and pictures can do to it in test mode: `window.__game.pipes`, `.kitchen` and so on.
 * Part of the level kit (docs/level-kit.md): a new level adds its own block here, and main.ts puts them all on `window.__game`.
 * Every block is there on every level; on a level that isn't being played, it does nothing.
 */
import type { LevelHooks } from "./startLevel";

/** `hooks`: the level being played, under its id. `update` catches its picture up with a change, without time passing; `show` draws it and gives the game's state. */
export function levelTests({ pipes, kitchen, garden, slide, pool }: LevelHooks, { update, show }: { update(): void; show(): object }) {
  return {
    /** Level 2 (?level=pipes): put the duck in a pipe, start a surge, and which camera shows. */
    pipes: {
      place(pipe: string, s: number, angle = 0, speed?: number) { pipes?.level.place(pipe, s, angle, speed); update(); return show(); },
      surge(pipe: string, height?: number, at = 0) { pipes?.level.surge(pipe, height, at); },
      camera() { return pipes?.camera() ?? null; },
      /** How deep under the pipes' water the camera is (units; negative = in the air). */
      cameraUnderWater() { return pipes?.cameraUnderWater() ?? null; },
      /** How deep in the pipes' water the duck sits (units; negative = floating above it). */
      duckUnderWater() { return pipes?.duckUnderWater() ?? null; },
      /** The water's clock (s) and foam. */
      water() { return pipes?.water() ?? null; },
      ripplePeak() { return pipes?.ripplePeak() ?? null; },
      /** How far the kitchen's light has filled the picture at the top of the spiral (0..1). */
      whiteout() { return pipes?.whiteout() ?? null; },
      /** The long pipe: pieces drawn, and its lost buttons. */
      wind() { return pipes?.wind() ?? null; },
      /** Count `n` of the long pipe's buttons as caught already (to film the last one). */
      caught(n: number) { if (pipes) pipes.level.wind.caught = n; },
    },
    /** The kitchen (?level=kitchen): put the duck or a floating thing somewhere, turn the tap, or set how full it is. */
    kitchen: {
      place(x: number, y: number, headingDeg?: number, z?: number) { kitchen?.level.place(x, y, headingDeg, z); return show(); },
      placeToy(kind: string, x: number, y: number) { kitchen?.level.toys.find((o) => o.kind === kind)?.pos.set(x, y); return show(); },
      forward() { const f = kitchen?.level.sim.forward; return f ? { x: f.x, y: f.y } : null; },
      turnTap() { kitchen?.level.turnTap(); return show(); },
      setLevel(z: number) { if (kitchen) kitchen.level.level = z; return show(); },
    },
    /** The garden (?level=garden): put the duck along the stream or on the pond, or count ducklings as found (to film the ending). */
    garden: {
      place(s: number, d = 0) { garden?.level.place(s, d); return show(); },
      placeOnPond(x: number, y: number, headingDeg?: number) { garden?.level.placeOnPond(x, y, headingDeg); return show(); },
      forward() { const f = garden?.level.sim.forward; return f ? { x: f.x, y: f.y } : null; },
      ducklings() { return garden?.level.ducklings.map((k) => ({ state: k.state, x: k.pos.x, y: k.pos.y, z: k.pos.z })) ?? []; },
      find(n: number) { garden?.level.ducklings.slice(0, n).forEach((k) => { k.state = "following"; }); return show(); },
      /** The arrow keys that steer towards `d` units left of the stream's middle, a little way ahead. */
      keysToLane(d: number) {
        if (!garden) return [];
        const g = garden.level, p = g.course.toWorld(g.s + 4, d), f = g.sim.forward, dx = p.x - g.sim.pos.x, dy = p.y - g.sim.pos.y, l = Math.hypot(dx, dy);
        const x = (dx * f.y - dy * f.x) / l, y = (dx * f.x + dy * f.y) / l;
        return [...(x > 0.2 ? ["ArrowRight"] : x < -0.2 ? ["ArrowLeft"] : []), ...(y > 0.38 ? ["ArrowUp"] : y < -0.38 ? ["ArrowDown"] : [])];
      },
    },
    /** The water slide (?level=slide): put the duck somewhere on it, where its named pieces are, and a steer for the next thing to catch. */
    slide: {
      place(s: number, a = 0) { slide?.level.place(s, a); update(); return show(); },
      where(name: string) { return slide?.level.course.at[name] ?? null; },
      /** The keys a player after every bubble and ring would hold now, and whether they'd press Space. */
      play() {
        if (!slide) return { hold: [], press: false };
        const g = slide.level, next = [...g.things.bubbles, ...g.things.rings].filter((o) => o.s > g.s + 1).sort((p, q) => p.s - q.s)[0];
        const x = next ? 4 * (next.a - g.a) - 1.4 * g.av : 0, noodle = g.things.noodles.some((o) => o.s > g.s && o.s < g.s + 0.3 * g.v);
        return {
          hold: x > 0.5 ? ["ArrowRight"] : x < -0.5 ? ["ArrowLeft"] : [],
          press: (g.afloat && noodle) || (g.kind === "gap" && g.flipping < 0) || (g.kind === "pool" && g.vh < 0 && g.h < 1),
        };
      },
    },
    /** The swimming pool (?level=pool): put the duck somewhere, have toys already down the red plughole and the burp on its way, the ducklings already at the green plug, or all four chains off the giant one. `level` is the game itself, for the goals' pictures (scripts/goal-pictures.mjs). */
    pool: {
      get level() { return pool?.level; },
      place(x: number, y: number, headingDeg?: number) { pool?.level.place(x, y, headingDeg); update(); return show(); },
      feed(n: number) { pool?.level.stuff(n); return show(); },
      unchain() { pool?.level.unchain(); return show(); },
      settle() { pool?.level.round.settle(); return show(); },
    },
  };
}
