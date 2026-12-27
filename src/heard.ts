/**
 * What the player should hear, worked out from what's going on in a level. Plain logic: `Ears` compares one frame with
 * the last and says which sounds start, and how loud the water runs. src/sound.ts makes the sounds.
 */
import type { GardenLevel } from "./garden";
import type { KitchenLevel } from "./kitchen";
import type { PipesLevel } from "./pipes";
import type { Happening, PoolLevel } from "./pool";
import type { SlideLevel } from "./slide";

export type SoundName = "squeak" | "splash" | "bump" | "pop" | "ding" | "cheer" | "cheep" | "glug" | "burp" | "boing" | "whoosh" | "knock";
/** A sound that starts now: how hard (0..1), and for dings how many have been collected, as each rings a little higher. */
export interface Sound { what: SoundName; hard: number; count?: number }
/** The running water: how loud and how bright (both 0..1). */
export interface Running { loud: number; bright: number }

/** One frame of a level, as the ears need it. */
export interface Scene {
  /** These jump up when they happen and fade by themselves. */
  squeak: number;
  bump?: number;
  wobble?: number;
  /** How hard the duck splashed down this frame. */
  splash?: number;
  /** Counts that go up: bubbles popped, things collected, ducklings found, goals done. */
  pops?: number;
  found?: number;
  ducklings?: number;
  goals?: number;
  /** Anything else that happened this frame. */
  also?: Sound[];
  water: Running;
}

/** The softest bump worth hearing. */
const SOFTEST = 0.15;
/** The same sound doesn't start again within this long (s), however fast a child taps. */
const APART: Partial<Record<SoundName, number>> = { squeak: 0.08, splash: 0.1, bump: 0.12, pop: 0.035, knock: 0.05, glug: 0.25 };

const unit = (v: number) => Math.min(1, Math.max(0, v));

export class Ears {
  private last?: Scene;
  private t = 0;
  private readonly heardAt = new Map<SoundName, number>();

  /** The sounds that start this frame. The first frame only sets what to compare with. */
  listen(now: Scene, dt: number): Sound[] {
    this.t += dt;
    const was = this.last, sounds: Sound[] = [];
    this.last = now;
    if (!was) return [];
    const up = (key: "squeak" | "bump" | "wobble" | "pops" | "found" | "ducklings" | "goals") => (now[key] ?? 0) > (was[key] ?? 0) + 1e-6;
    if (up("squeak")) sounds.push({ what: "squeak", hard: 1 });
    if (now.splash) sounds.push({ what: "splash", hard: unit(now.splash) });
    else if (up("bump") && now.bump! > SOFTEST) sounds.push({ what: "bump", hard: unit(now.bump!) });
    if (up("wobble")) sounds.push({ what: "boing", hard: 1 });
    if (up("pops")) sounds.push({ what: "pop", hard: 1, count: now.pops });
    if (up("ducklings")) sounds.push({ what: "cheep", hard: 1 });
    // (a goal's tune says it all, without the ding of the last thing it took)
    if (up("goals")) sounds.push({ what: "cheer", hard: 1 });
    else if (up("found")) sounds.push({ what: "ding", hard: 1, count: now.found });
    for (const s of now.also ?? []) if (!sounds.some((o) => o.what === s.what)) sounds.push(s);
    return sounds.filter(({ what }) => {
      if (this.t - (this.heardAt.get(what) ?? -Infinity) < (APART[what] ?? 0)) return false;
      this.heardAt.set(what, this.t);
      return true;
    });
  }
}

/** The bath, from its parts: the duck, the tap (0..1), the whirlpool (0..1) and being gulped down it (s, -1: not). */
export function bathScene(duck: { squeak: number; bump: number; speed: number; surfing: boolean }, tap: number, whirl: number, gulped: number, landed: boolean): Scene {
  return {
    squeak: duck.squeak, bump: duck.bump, splash: landed ? 0.5 : 0, also: gulped >= 0 ? [{ what: "glug", hard: 1 }] : [],
    water: { loud: unit(0.06 * duck.speed + 0.45 * tap + 0.4 * whirl + (duck.surfing ? 0.2 : 0)), bright: unit(0.25 + 0.5 * tap) },
  };
}

export function pipesScene(g: PipesLevel): Scene {
  const riding = g.mode === "pipe";
  return {
    squeak: g.squeak, splash: g.splashed ? 0.8 : 0, found: g.wind.caught + g.found.size, goals: [g.passedUBend, g.buttonsDone, g.rodeSpiral].filter(Boolean).length,
    // (underground: rushing but dull)
    water: { loud: riding ? unit(0.2 + 0.035 * g.v + (g.surfing ? 0.15 : 0)) : 0.25, bright: riding ? unit(0.02 * g.v) : 0.1 },
  };
}

export function kitchenScene(g: KitchenLevel): Scene {
  const { sim } = g, afloat = g.mode === "water";
  return {
    squeak: sim.squeak, bump: sim.bump, splash: g.splashed, goals: g.done.size,
    water: { loud: unit((g.mode === "burst" ? 0.5 : 0) + (afloat ? 0.04 * sim.vel.length() : 0) + 0.4 * g.tapLevel), bright: unit(0.3 + 0.4 * g.tapLevel) },
  };
}

export function gardenScene(g: GardenLevel): Scene {
  const { sim } = g, carried = g.mode === "carried", near = g.onPond ? 0.12 : 0.25;
  return {
    squeak: sim.squeak, bump: sim.bump, splash: g.splashed, ducklings: g.found, goals: g.done.size,
    also: g.pickedUp ? [{ what: "whoosh", hard: 1 }] : [],
    water: { loud: carried ? 0.7 : unit((near + 0.03 * sim.vel.length()) * (g.mode === "air" ? 0.6 : 1)), bright: carried ? 0.3 : 0.45 },
  };
}

export function slideScene(g: SlideLevel): Scene {
  const whirling = g.whirl.on;
  return {
    squeak: g.squeak, wobble: g.wobble, splash: g.splashed, pops: g.popped.size, found: g.threaded.size, goals: g.done.size,
    also: g.cheer === "Whoosh!" ? [{ what: "whoosh", hard: 1 }] : [],
    water: { loud: whirling ? 0.45 : unit(0.12 + 0.02 * g.v) * (g.afloat ? 1 : 0.5), bright: whirling ? 0.2 : unit(0.2 + 0.02 * g.v) },
  };
}

const POOL_SOUNDS: Partial<Record<Happening["what"], SoundName>> = {
  splash: "splash", spout: "splash", dive: "splash", glug: "glug", hiccup: "glug", plug: "glug", burp: "burp", pop: "pop",
  knock: "knock", bump: "bump", fling: "whoosh", join: "cheep",
};

export function poolScene(g: PoolLevel): Scene {
  // The whirlpools are louder close by; the giant one fills the pool
  const whirl = Math.max(...g.plugs.map((p) => p.level * (p === g.giant ? 1 : 1 / (1 + (Math.hypot(g.x - p.x, g.y - p.y) / 8) ** 2))));
  return {
    squeak: g.squeak, goals: g.done.size, found: g.loose.size,
    also: g.happened.flatMap(({ what, hard }) => { const name = POOL_SOUNDS[what]; return name ? [{ what: name, hard: unit(hard) }] : []; }),
    water: { loud: unit(0.08 + (g.afloat ? 0.015 * g.speed : 0) + 0.4 * whirl), bright: unit(0.35 - 0.15 * whirl) },
  };
}
