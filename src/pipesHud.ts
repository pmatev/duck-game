/**
 * The pipe ride's on-screen notes (?level=pipes): the to-do list in the corner and the long pipe's button count. Plain DOM over the canvas; it only reads the level.
 */
import type { PipesLevel } from "./pipes";

/** The to-do list's lines: a ticked or empty box per goal, with its count if it has one. */
export function goalLines(goals: readonly { label: string; done: boolean; count?: string }[]): string {
  return goals.map((g) => `${g.done ? "☑" : "☐"} ${g.label}${g.count ? ` (${g.count})` : ""}`).join("\n");
}

/** The long pipe's button count, and the cheer once they're all caught. */
export function buttonCountText(caught: number, need: number): string {
  return caught >= need ? `All ${need} buttons! Up to the kitchen` : `Buttons ${caught} / ${need}`;
}

export class PipesHud {
  private readonly note = document.createElement("div");
  private readonly counter = document.createElement("div");
  private noteText = "";
  private counterText = "";
  private homeFor = Infinity;
  private popFor = Infinity;

  /** `homeShow`: seconds the cheer stays up once every button is caught. */
  constructor(private readonly level: PipesLevel, private readonly homeShow: number) {
    // The to-do list: a little note in the corner, ticked as goals are done
    const note = this.note;
    note.id = "todo";
    Object.assign(note.style, {
      position: "fixed", top: "12px", left: "12px", padding: "8px 12px", borderRadius: "8px", background: "rgba(255,248,236,0.88)",
      font: "600 13px/1.45 system-ui, sans-serif", color: "#6b5546", pointerEvents: "none", userSelect: "none", whiteSpace: "pre-wrap", maxWidth: "calc(100vw - 102px)",
    });
    document.body.appendChild(note);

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
    this.showCounter(dt);
    this.writeNote();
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

  private writeNote() {
    const text = "Things to do\n" + goalLines(this.level.goals());
    if (text !== this.noteText) this.note.textContent = this.noteText = text;
  }
}
