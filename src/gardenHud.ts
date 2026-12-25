/**
 * The garden's on-screen notes: the to-do list, how many ducklings are found, and the card at the end. Plain DOM over
 * the canvas; it only reads the level.
 */
import type { GardenLevel } from "./garden";
import { levelSearch } from "./levels";
import { goalLines } from "./pipesHud";

/** The count at the top: how many are found, then where to take them, then the cheer. */
export function ducklingText(found: number, all: number, home: boolean, onPond: boolean): string {
  if (home) return "All home!";
  if (found < all) return `Ducklings ${found} / ${all}`;
  return onPond ? "All of them! Take them to Mum on her nest" : "All of them! Down to the pond";
}

export class GardenHud {
  private readonly note = document.createElement("div");
  private readonly counter = document.createElement("div");
  private readonly card = document.createElement("div");
  private noteText = "";
  private countText = "";
  private width = 0;
  private popFor = Infinity;

  constructor(private readonly level: GardenLevel, again: () => void) {
    const paper = { position: "fixed", background: "rgba(255,248,236,0.92)", color: "#6b5546", borderRadius: "10px", userSelect: "none" };
    this.note.id = "todo";
    Object.assign(this.note.style, paper, { top: "12px", left: "12px", padding: "8px 12px", font: "600 13px/1.45 system-ui, sans-serif", whiteSpace: "pre", pointerEvents: "none" });
    this.counter.id = "ducklings";
    Object.assign(this.counter.style, paper, { top: "12px", left: "50%", transform: "translateX(-50%)", padding: "6px 16px", borderRadius: "18px", font: "700 17px/1.4 system-ui, sans-serif", pointerEvents: "none", transition: "transform 0.15s" });
    this.card.id = "finale";
    Object.assign(this.card.style, paper, { left: "50%", bottom: "9%", transform: "translateX(-50%)", padding: "16px 26px", font: "600 15px/1.6 system-ui, sans-serif", textAlign: "center", display: "none" });
    const title = document.createElement("div"), body = document.createElement("div");
    title.textContent = "All the ducklings are home!";
    title.style.font = "700 22px/1.4 system-ui, sans-serif";
    body.textContent = "From the bath, down the pipes, through the kitchen and all the way to the pond. And over the hedge there is a water slide...";
    const button = (id: string, text: string, style: Partial<CSSStyleDeclaration>, press: () => void) => {
      const el = document.createElement("button");
      el.id = id;
      el.textContent = text;
      Object.assign(el.style, { border: "none", cursor: "pointer" }, style);
      // (pointerdown, so the click doesn't also squeak)
      el.addEventListener("pointerdown", (e) => { e.stopPropagation(); press(); });
      return el;
    };
    this.card.append(title, body,
      button("to-the-slide", "On to the water slide!", { marginTop: "12px", padding: "8px 22px", borderRadius: "20px", background: "#F2C94C", color: "#5a4636", font: "700 16px system-ui, sans-serif" }, () => { location.search = levelSearch(location.search, "slide"); }),
      button("play-again", "Ride the garden again", { display: "block", margin: "10px auto 0", background: "none", color: "#6b5546", textDecoration: "underline", font: "600 14px system-ui, sans-serif" }, again),
      button("from-the-bath", "Start again from the bath", { display: "block", margin: "10px auto 0", background: "none", color: "#6b5546", textDecoration: "underline", font: "600 14px system-ui, sans-serif" }, () => { location.search = ""; }));
    document.body.append(this.note, this.counter, this.card);
  }

  update(dt: number) {
    const g = this.level, note = "Things to do\n" + goalLines(g.goals()), count = ducklingText(g.found, g.ducklings.length, g.done.has("home"), g.onPond);
    if (note !== this.noteText || count !== this.countText || innerWidth !== this.width) {
      this.note.textContent = this.noteText = note;
      this.counter.textContent = this.countText = count;
      this.width = innerWidth;
      // Where the two would meet (a phone, a small window) the count goes under the note, not over it
      const meets = this.note.offsetLeft + this.note.offsetWidth + 10 > (innerWidth - this.counter.offsetWidth) / 2;
      this.counter.style.top = meets ? `${this.note.offsetTop + this.note.offsetHeight + 10}px` : "12px";
    }
    this.popFor = g.joined ? 0 : this.popFor + dt;
    this.counter.style.transform = `translateX(-50%) scale(${this.popFor < 0.25 ? 1.25 : 1})`;
    this.card.style.display = g.finished ? "block" : "none";
  }
}
