/** The water slide's on-screen notes: the goal, the count, cheers and the card at the end, which goes again when the whirlpool carries everyone on. It only reads the level. */
import { GoalNote } from "./goalNote";
import { pill } from "./notes";
import { Shout } from "./shout";
import { changeSave, loadSave } from "./save";
import type { SlideLevel } from "./slide";
import type { Choice } from "./slideMaker";

const BEST = "duck-slide-best";

/** The best score on the first slide so far (kept in the browser where it's allowed). */
export function best(): number { try { return Number(localStorage.getItem(BEST)) || 0; } catch { return 0; } }
function keep(score: number) { try { localStorage.setItem(BEST, String(score)); } catch { /* (private windows may refuse: then it's just not kept) */ } }

export class SlideHud {
  private readonly note: GoalNote;
  private readonly counter: HTMLElement;
  private readonly shout = new Shout();
  private readonly card = document.createElement("div");
  private readonly lines = document.createElement("div");
  private readonly title = document.createElement("div");
  private countText = "";
  private shown = false;
  private width = 0;
  private readonly hint = document.getElementById("hint");

  /** `today`: the day, for the best score on its slide. */
  constructor(private readonly level: SlideLevel, private readonly which: Choice["which"], private readonly today: string, go: { again(): void; another(): void; ofTheDay(): void }) {
    const paper = { position: "fixed", background: "rgba(255,248,236,0.92)", color: "#6b5546", borderRadius: "10px", userSelect: "none" };
    this.note = new GoalNote("slide", () => level.goals());
    this.counter = pill("score", { top: "116px", right: "12px" });
    this.card.id = "finale";
    Object.assign(this.card.style, paper, { left: "50%", bottom: "5%", transform: "translateX(-50%)", padding: "12px 26px", font: "600 15px/1.6 system-ui, sans-serif", textAlign: "center", display: "none", width: "max-content", maxWidth: "88vw", boxSizing: "border-box", whiteSpace: "pre-line" });
    this.title.style.font = "700 22px/1.4 system-ui, sans-serif";
    const button = (id: string, text: string, style: Partial<CSSStyleDeclaration>, press: () => void) => {
      const el = document.createElement("button");
      el.id = id;
      el.textContent = text;
      Object.assign(el.style, { border: "none", cursor: "pointer" }, style);
      // (pointerdown, so the click doesn't also hop)
      el.addEventListener("pointerdown", (e) => { e.stopPropagation(); press(); });
      // Reached with Tab: Enter and Space press this button, instead of what they do on the card
      el.addEventListener("keydown", (e) => { if (e.code === "Enter" || e.code === "Space") e.stopPropagation(); });
      el.addEventListener("click", (e) => { if (!e.detail) press(); });
      return el;
    };
    const quiet = { padding: "6px 10px", background: "none", color: "#7a6353", font: "600 15px system-ui, sans-serif", textDecoration: "underline" }, more = document.createElement("div");
    more.style.marginTop = "4px";
    more.append(button("play-again", "Same slide", quiet, go.again));
    if (which !== "day") more.append(button("day-slide", "Slide of the day", quiet, go.ofTheDay));
    this.card.append(this.title, this.lines,
      button("new-slide", "New slide!", { marginTop: "8px", padding: "10px 30px", borderRadius: "24px", background: "#F2C94C", color: "#5a4636", font: "700 19px system-ui, sans-serif" }, go.another), more);
    document.body.append(this.card);
  }

  /** The best score on this slide before this ride, keeping this one if it's better. (A new slide has none: no two are alike.) */
  private best(score: number): number {
    if (this.which === "new") return 0;
    if (this.which === "first") {
      const was = best();
      if (score > was) keep(score);
      changeSave((s) => { s.slide = { day: "", best: 0, ...s.slide, ridden: true }; });
      return was;
    }
    const kept = loadSave().slide, was = kept?.day === this.today ? kept.best : 0;
    if (score > was) changeSave((s) => { s.slide = { ridden: !!s.slide?.ridden, day: this.today, best: score }; });
    return was;
  }

  update(dt: number) {
    const g = this.level, moved = this.note.update(dt), count = `${g.score} points`;
    if (count !== this.countText) this.counter.textContent = this.countText = count;
    if (moved || innerWidth !== this.width) {
      this.width = innerWidth;
      // On a phone held upright the points go under the note, not over it
      this.counter.style.top = innerWidth < 520 ? `${Math.max(116, this.note.card.bottom + 10)}px` : "116px";
    }
    this.shout.update(dt, g.cheer);
    if (g.carded && !this.shown) {
      const was = this.best(g.score);
      this.title.textContent = `${this.which === "day" ? "Slide of the day: " : ""}${g.score} points!`;
      this.lines.textContent = [
        `${g.popped.size} bubbles · ${g.threaded.size} of ${g.things.rings.length} rings · ${g.flips} flips · ${g.skips} skips`,
        `Down in ${g.time.toFixed(1)} seconds`,
        was && g.score > was ? `A new best! (It was ${was})` : was ? `Your best: ${was}` : "",
      ].filter(Boolean).join("\n");
    }
    this.shown = g.carded;
    this.card.style.display = g.carded ? "block" : "none";
    if (this.hint) this.hint.style.display = g.rest >= 0 ? "none" : "";
  }
}
