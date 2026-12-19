/**
 * The pipes levels' on-screen notes (?level=pipes and ?level=hub): the to-do list in the corner, the long
 * pipe's button count, and the finale panel with "Ride again". Plain DOM over the canvas; it only reads the level.
 */
import type { PipesLevel } from "./pipes";

/** The to-do list's lines: a ticked or empty box per goal, with its count if it has one. */
export function goalLines(goals: readonly { label: string; done: boolean; count?: string }[]): string {
  return goals.map((g) => `${g.done ? "☑" : "☐"} ${g.label}${g.count ? ` (${g.count})` : ""}`).join("\n");
}

/** The long pipe's button count, and the cheer once they're all caught. */
export function buttonCountText(caught: number, need: number): string {
  return caught >= need ? `All ${need} buttons! Off to the big drop` : `Buttons ${caught} / ${need}`;
}

export class PipesHud {
  private readonly note = document.createElement("div");
  private readonly finale = document.createElement("div");
  private readonly finaleList = document.createElement("div");
  private readonly counter = document.createElement("div");
  private noteText = "";
  private finaleText = "";
  private counterText = "";
  private homeFor = Infinity;
  private popFor = Infinity;

  /** `homeShow`: seconds the cheer stays up once every button is caught. */
  constructor(private readonly level: PipesLevel, rideAgain: () => void, private readonly homeShow: number) {
    // The to-do list: a little note in the corner, ticked as goals are done
    const note = this.note;
    note.id = "todo";
    Object.assign(note.style, {
      position: "fixed", top: "12px", left: "12px", padding: "8px 12px", borderRadius: "8px", background: "rgba(255,248,236,0.88)",
      font: "600 13px/1.45 system-ui, sans-serif", color: "#6b5546", pointerEvents: "none", userSelect: "none", whiteSpace: "pre",
    });
    document.body.appendChild(note);

    // The finale: once the duck is floating down the garden stream, the to-do list comes up with "Ride again"
    const finale = this.finale;
    finale.id = "finale";
    Object.assign(finale.style, {
      position: "fixed", right: "24px", top: "50%", transform: "translateY(-50%)", padding: "16px 22px 18px", borderRadius: "14px",
      background: "rgba(255,248,236,0.94)", font: "600 15px/1.6 system-ui, sans-serif", color: "#6b5546", textAlign: "left",
      boxShadow: "0 6px 24px rgba(60,40,20,0.18)", display: "none", minWidth: "260px",
    });
    const finaleTitle = document.createElement("div");
    Object.assign(finaleTitle.style, { font: "700 22px/1.3 system-ui, sans-serif", marginBottom: "8px", textAlign: "center" });
    finaleTitle.textContent = "Out in the garden!";
    this.finaleList.style.whiteSpace = "pre";
    const again = document.createElement("button");
    again.id = "ride-again";
    again.textContent = "Ride again";
    Object.assign(again.style, {
      display: "block", margin: "14px auto 0", padding: "8px 22px", border: "none", borderRadius: "20px", background: "#F2C94C",
      color: "#5a4636", font: "700 16px system-ui, sans-serif", cursor: "pointer",
    });
    // (pointerdown, so the click doesn't also squeak)
    again.addEventListener("pointerdown", (e) => { e.stopPropagation(); rideAgain(); });
    again.addEventListener("click", () => { if (level.finished) rideAgain(); });
    finale.append(finaleTitle, this.finaleList, again);
    document.body.appendChild(finale);
    addEventListener("keydown", (e) => { if ((e.code === "Enter" || e.code === "NumpadEnter") && level.finished) rideAgain(); });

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
    this.showFinale();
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

  private showFinale() {
    const on = this.level.finished;
    this.finale.style.display = on ? "block" : "none";
    this.note.style.display = on ? "none" : "block";
    if (!on) return;
    const text = goalLines(this.level.goals());
    if (text !== this.finaleText) this.finaleList.textContent = this.finaleText = text;
  }
}
