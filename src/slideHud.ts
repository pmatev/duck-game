/** The water slide's on-screen notes: the to-do list, the count, cheers and the card at the end. It only reads the level. */
import { levelSearch } from "./levels";
import { goalLines } from "./pipesHud";
import type { SlideLevel } from "./slide";

const BEST = "duck-slide-best";

/** The best score so far (kept in the browser where it's allowed). */
function best(): number { try { return Number(localStorage.getItem(BEST)) || 0; } catch { return 0; } }
function keep(score: number) { try { localStorage.setItem(BEST, String(score)); } catch { /* (private windows may refuse: then it's just not kept) */ } }

export class SlideHud {
  private readonly note = document.createElement("div");
  private readonly counter = document.createElement("div");
  private readonly shout = document.createElement("div");
  private readonly card = document.createElement("div");
  private readonly lines = document.createElement("div");
  private readonly title = document.createElement("div");
  private noteText = "";
  private countText = "";
  private shoutFor = Infinity;
  private shown = false;
  private width = 0;
  private readonly hint = document.getElementById("hint");

  constructor(private readonly level: SlideLevel, again: () => void) {
    const paper = { position: "fixed", background: "rgba(255,248,236,0.92)", color: "#6b5546", borderRadius: "10px", userSelect: "none" };
    this.note.id = "todo";
    Object.assign(this.note.style, paper, { top: "12px", left: "12px", padding: "8px 12px", font: "600 13px/1.45 system-ui, sans-serif", whiteSpace: "pre", pointerEvents: "none" });
    this.counter.id = "score";
    Object.assign(this.counter.style, paper, { top: "64px", right: "12px", padding: "6px 16px", borderRadius: "18px", font: "700 17px/1.4 system-ui, sans-serif", pointerEvents: "none" });
    this.shout.id = "cheer";
    Object.assign(this.shout.style, { position: "fixed", top: "17%", left: "50%", font: "800 40px/1.2 system-ui, sans-serif", color: "#fff", textShadow: "0 3px 0 #e8796b, 0 0 14px rgba(120,70,60,0.45)", whiteSpace: "nowrap", pointerEvents: "none", userSelect: "none", opacity: "0" });
    this.card.id = "finale";
    Object.assign(this.card.style, paper, { left: "50%", bottom: "9%", transform: "translateX(-50%)", padding: "16px 26px", font: "600 15px/1.6 system-ui, sans-serif", textAlign: "center", display: "none", width: "max-content", maxWidth: "88vw", boxSizing: "border-box", whiteSpace: "pre-line" });
    this.title.style.font = "700 22px/1.4 system-ui, sans-serif";
    const button = (id: string, text: string, style: Partial<CSSStyleDeclaration>, press: () => void) => {
      const el = document.createElement("button");
      el.id = id;
      el.textContent = text;
      Object.assign(el.style, { border: "none", cursor: "pointer" }, style);
      // (pointerdown, so the click doesn't also hop)
      el.addEventListener("pointerdown", (e) => { e.stopPropagation(); press(); });
      return el;
    };
    this.card.append(this.title, this.lines,
      button("to-the-pool", "On to the swimming pool!", { marginTop: "12px", padding: "8px 22px", borderRadius: "20px", background: "#F2C94C", color: "#5a4636", font: "700 16px system-ui, sans-serif" }, () => { location.search = levelSearch(location.search, "pool"); }),
      button("play-again", "Slide again!", { display: "block", margin: "10px auto 0", background: "none", color: "#6b5546", textDecoration: "underline", font: "600 14px system-ui, sans-serif" }, again),
      button("from-the-bath", "Start again from the bath", { display: "block", margin: "10px auto 0", background: "none", color: "#6b5546", textDecoration: "underline", font: "600 14px system-ui, sans-serif" }, () => { location.search = ""; }));
    document.body.append(this.note, this.counter, this.shout, this.card);
  }

  update(dt: number) {
    const g = this.level, note = "Things to do\n" + goalLines(g.goals()), count = `${g.score} points`;
    if (note !== this.noteText) this.note.textContent = this.noteText = note;
    if (count !== this.countText) this.counter.textContent = this.countText = count;
    if (innerWidth !== this.width) {
      this.width = innerWidth;
      // On a phone held upright the points go under the note, not over it
      this.counter.style.top = innerWidth < 520 ? `${this.note.offsetTop + this.note.offsetHeight + 10}px` : "64px";
    }
    this.shoutFor += dt;
    if (g.cheer) { this.shout.textContent = g.cheer; this.shoutFor = 0; }
    const k = this.shoutFor, grow = k < 0.12 ? 0.5 + 5 * k : 1 + 0.1 * Math.exp(-8 * (k - 0.12));
    this.shout.style.opacity = String(k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3));
    this.shout.style.transform = `translateX(-50%) scale(${grow.toFixed(3)}) rotate(-3deg)`;
    if (g.finished && !this.shown) {
      const was = best();
      if (g.score > was) keep(g.score);
      this.title.textContent = `${g.score} points!`;
      this.lines.textContent = [
        `${g.popped.size} bubbles · ${g.threaded.size} of ${g.things.rings.length} rings · ${g.flips} flips · ${g.skips} skips`,
        `Down in ${g.time.toFixed(1)} seconds`,
        was && g.score > was ? `A new best! (It was ${was})` : was ? `Your best: ${was}` : "",
      ].filter(Boolean).join("\n");
    }
    this.shown = g.finished;
    this.card.style.display = g.finished ? "block" : "none";
    if (this.hint) this.hint.style.display = g.finished ? "none" : "";
  }
}
