/**
 * The pipe ride's on-screen notes (?level=pipes): the goal in the corner and the long pipe's button count. Plain DOM over the canvas; it only reads the level.
 */
import { GoalNote } from "./goalNote";
import type { PipesLevel } from "./pipes";

/** The long pipe's button count, and the cheer once they're all caught. */
export function buttonCountText(caught: number, need: number): string {
  return caught >= need ? `All ${need} buttons! Up to the kitchen` : `Buttons ${caught} / ${need}`;
}

export class PipesHud {
  private readonly note: GoalNote;
  private readonly counter = document.createElement("div");
  private counterText = "";
  private width = 0;
  private homeFor = Infinity;
  private popFor = Infinity;

  /** `homeShow`: seconds the cheer stays up once every button is caught. */
  constructor(private readonly level: PipesLevel, private readonly homeShow: number) {
    this.note = new GoalNote("pipes", () => level.goals());

    // The button count, top middle, while the long pipe is on
    const counter = this.counter;
    counter.id = "buttons";
    Object.assign(counter.style, {
      position: "fixed", top: "12px", left: "50%", transform: "translateX(-50%)", padding: "6px 16px", borderRadius: "18px",
      background: "rgba(255,248,236,0.9)", font: "700 17px/1.4 system-ui, sans-serif", color: "#6b5546", pointerEvents: "none",
      userSelect: "none", display: "none", transition: "transform 0.15s",
    });
    document.body.appendChild(counter);
  }

  update(dt: number) {
    const moved = this.note.update(dt);
    this.showCounter(dt);
    if (moved || innerWidth !== this.width) this.place();
  }

  private showCounter(dt: number) {
    const level = this.level, counter = this.counter;
    const onLong = level.wind.need > 0 && level.mode === "pipe" && (level.windPiece() >= 0 || (level.current.spec.name === "bath" && level.passedUBend) || level.current.spec.name === "chute");
    if (level.picked === "button") this.popFor = 0;
    this.popFor += dt;
    this.homeFor = level.wind.caught >= level.wind.need ? this.homeFor + dt : 0;
    const done = level.wind.caught >= level.wind.need;
    counter.style.display = onLong && (!done || this.homeFor < this.homeShow) ? "block" : "none";
    const text = buttonCountText(level.wind.caught, level.wind.need);
    if (text !== this.counterText) counter.textContent = this.counterText = text;
    counter.style.transform = `translateX(-50%) scale(${this.popFor < 0.25 ? 1.25 : 1})`;
  }

  /** Where the two would meet (a phone, a small window) the count goes under the note, not over it. */
  private place() {
    this.width = innerWidth;
    this.counter.style.top = this.note.card.right + 10 > innerWidth / 2 - 100 ? `${this.note.card.bottom + 10}px` : "12px";
  }
}
