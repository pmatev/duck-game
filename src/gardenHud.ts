/**
 * The garden's on-screen notes: the goal, how many ducklings are found, and Mum's quack at the end. Plain DOM over
 * the canvas; it only reads the level.
 */
import type { GardenLevel } from "./garden";
import { GoalNote } from "./goalNote";
import { Count } from "./notes";
import { Shout } from "./shout";

/** The count at the top: how many are found, then where to take them, then the cheer. */
export function ducklingText(found: number, all: number, home: boolean, onPond: boolean, leaving = false): string {
  if (leaving) return "Hold on tight!";
  if (home) return "All home!";
  if (found < all) return `Ducklings ${found} / ${all}`;
  return onPond ? "All of them! Take them to Mum on her nest" : "All of them! Down to the pond";
}

export class GardenHud {
  private readonly note: GoalNote;
  private readonly count: Count;
  private readonly shout = new Shout();

  constructor(private readonly level: GardenLevel) {
    this.note = new GoalNote("garden", () => level.goals());
    this.count = new Count("ducklings", this.note.card);
  }

  update(dt: number) {
    const g = this.level, moved = this.note.update(dt);
    this.count.show(ducklingText(g.found, g.ducklings.length, g.done.has("home"), g.onPond, g.surge.on), moved);
    this.count.pop(dt, g.joined);
    this.shout.update(dt, g.quacked ? "QUACK!" : g.pickedUp ? "Wheee!" : "");
  }
}
