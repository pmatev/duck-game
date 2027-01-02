/**
 * Coming into a level from the one before it and going on to the next: the picture fades in from the light the last
 * level ended in, fades out into the next one's, and the browser's Back button starts the level again.
 * Part of the level kit (docs/level-kit.md): use this instead of writing it again. The light is src/whiteout.ts.
 */
import type * as THREE from "three";
import { onwardSearch } from "./levels";
import { Whiteout } from "./whiteout";

export interface Way {
  /** This level, the one whose ending leads here, and the one it leads on to (ids from src/levels.ts). */
  here: string;
  from: string;
  to: string;
  /** How long it takes to fade in (s). */
  fadeIn: number;
}

export class Passage {
  readonly light: Whiteout;
  /** On its way to the next level, whose page is loading: nothing may start again now. */
  leaving = false;

  /** `params`: this page's address. It opens in the light only if it was reached from the end of the level before, or of this one. */
  constructor(scene: THREE.Scene, params: URLSearchParams, private readonly way: Way) {
    this.light = new Whiteout(scene, params.get("from") === way.from || params.get("from") === way.here ? 1 : 0);
    // Back from the next level, the browser may bring this page back just as it was left: start the level again
    addEventListener("pageshow", (e) => { if (e.persisted && this.leaving) location.reload(); });
  }

  /** Every update: `out` is how much of the picture the light at the level's end covers by now (0..1); while it's 0, any light left fades away. */
  update(dt: number, out: number) {
    const { light } = this;
    if (this.leaving) light.show = Math.max(light.show, out); // (it stays light until the next page is there)
    else if (out) light.show = out;
    else if (light.show) light.show -= Math.min(dt, 0.05) / this.way.fadeIn; // (the first frames can be slow: still fade, don't cut)
  }

  /** On to the next level, keeping the rest of the address: test mode, water... Safe to call on every frame. */
  leave() {
    if (this.leaving) return;
    this.leaving = true;
    location.search = onwardSearch(location.search, this.way.to, this.way.here);
  }

  /** Somewhere else instead, straight into the light: another go at this level, laid out anew. */
  to(search: string) {
    if (this.leaving) return;
    this.leaving = true;
    this.light.show = 1;
    location.search = search;
  }
}
