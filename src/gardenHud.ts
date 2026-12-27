/**
 * The garden's on-screen notes: the goal, how many ducklings are found, and Mum's quack at the end. Plain DOM over
 * the canvas; it only reads the level.
 */
import type { GardenLevel } from "./garden";
import { GoalNote } from "./goalNote";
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
  private readonly counter = document.createElement("div");
  private readonly shout = new Shout();
  private countText = "";
  private width = 0;
  private popFor = Infinity;

  constructor(private readonly level: GardenLevel) {
    const paper = { position: "fixed", background: "rgba(255,248,236,0.92)", color: "#6b5546", borderRadius: "10px", userSelect: "none" };
    this.note = new GoalNote("garden", () => level.goals());
    this.counter.id = "ducklings";
    Object.assign(this.counter.style, paper, { top: "12px", left: "50%", transform: "translateX(-50%)", padding: "6px 16px", borderRadius: "18px", font: "700 17px/1.4 system-ui, sans-serif", pointerEvents: "none", transition: "transform 0.15s" });
    document.body.append(this.counter);
  }

  update(dt: number) {
    const g = this.level, moved = this.note.update(dt), count = ducklingText(g.found, g.ducklings.length, g.done.has("home"), g.onPond, g.surge.on);
    if (moved || count !== this.countText || innerWidth !== this.width) {
      this.counter.textContent = this.countText = count;
      this.width = innerWidth;
      // Where the two would meet (a phone, a small window) the count goes under the note, not over it
      const meets = this.note.card.right + 10 > (innerWidth - this.counter.offsetWidth) / 2;
      this.counter.style.top = meets ? `${this.note.card.bottom + 10}px` : "12px";
    }
    this.popFor = g.joined ? 0 : this.popFor + dt;
    this.counter.style.transform = `translateX(-50%) scale(${this.popFor < 0.25 ? 1.25 : 1})`;
    this.shout.update(dt, g.quacked ? "QUACK!" : g.pickedUp ? "Wheee!" : "");
  }
}
