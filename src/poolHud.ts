/** The swimming pool's on-screen notes: the goal being gone for, how the game you're in is going, and cheers. It only reads the level. */
import type { Goal, GoalBook } from "./goals";
import type { PoolLevel } from "./pool";
import { PLACES, TRIP } from "./poolTrips";

const BEST = "duck-pool-best";
/** Seconds a goal that has just been done stays up, ticked. */
const TICKED = 3.2;
/** (`time`: seconds to line up all ten ducklings, 0 = not done yet) */
interface Best { fed: number; down: number; time: number }

/** The best goes so far (kept in the browser where it's allowed). */
function best(): Best {
  try { const b = JSON.parse(localStorage.getItem(BEST) ?? "{}"); return { fed: Number(b.fed) || 0, down: Number(b.down) || 0, time: Number(b.time) || 0 }; } catch { return { fed: 0, down: 0, time: 0 }; }
}
function keep(b: Best) { try { localStorage.setItem(BEST, JSON.stringify(b)); } catch { /* (private windows may refuse: then it's just not kept) */ } }

/** What the pill at the top says ("" when no game is going: then it's not there). */
export function statusText(g: Pick<PoolLevel, "red" | "hiccup" | "fed" | "wind" | "since" | "down" | "trip" | "found" | "green" | "blue" | "round" | "finale" | "loose">, b: Best): string {
  if (g.finale) return g.finale.left ? `${g.finale.left} still swirling` : "Down you go, duck!";
  if (g.wind >= 0) return g.wind >= 1 ? "Fully wound up!" : "Winding up…";
  if (g.since >= 0) return `${g.down} of 10 down${b.down ? ` · best ${b.down}` : ""}`;
  if (g.trip) return `Places found: ${g.found.size} of ${PLACES.length}`;
  if (g.green.out > 0) return `${g.round.line.length} of 10 in line${b.time ? ` · best ${b.time.toFixed(1)} s` : ""} · ${Math.ceil(g.green.out)} s left`;
  if (g.hiccup >= 0) return "Hic… hic…";
  if (g.red.out > 0) return `Fed ${g.fed}${b.fed ? ` · best ${b.fed}` : ""} · ${Math.ceil(g.red.out)} s`;
  if (g.loose.size === 4) return "Pull the giant plug!";
  if (g.blue.out > 0) return "Let the whirlpool have you!";
  return "";
}

/** What Space does just now, when that's worth saying big ("" when it only hops). */
export function promptText(g: Pick<PoolLevel, "wind" | "trip" | "perched">, key: string): string {
  if (g.wind >= 0) return `${key} to let go!`;
  if (g.trip?.phase === "pick") return `${key}: ${PLACES[g.trip.at].label}!`;
  if (!g.trip || !g.perched) return "";
  const place = PLACES[g.trip.at].name;
  return place === "board" ? `${key} to ${g.trip.bounces < TRIP.bounces.length - 1 ? "bounce" : "dive"}!` : place === "baby" ? `${key} to hop out!` : `Steer the lilo! ${key} to hop off`;
}

export class PoolHud {
  /** The goal: its picture and words. Press it for all the goals. */
  private readonly note = document.createElement("button");
  private readonly picture = document.createElement("img");
  private readonly words = document.createElement("span");
  /** On the picture when the goal is done, like on the goals page. */
  private readonly tick = document.createElement("span");
  /** Goals just done, waiting to be shown ticked, and seconds the first of them has been up. */
  private ticked: Goal[] = [];
  private tickedFor = 0;
  private readonly pill = document.createElement("div");
  private readonly shout = document.createElement("div");
  private readonly prompt = document.createElement("div");
  private noteText = "";
  private pillText = "";
  private width = 0;
  private shoutFor = Infinity;
  private best = best();
  private seen = { fed: 0, down: 0, time: 0 };
  private readonly key = matchMedia("(pointer: coarse)").matches ? "Tap" : "Space";
  private readonly hint = document.getElementById("hint");

  constructor(private readonly level: PoolLevel, private readonly goals: GoalBook, showGoals: () => void) {
    const paper = { position: "fixed", background: "rgba(255,248,236,0.92)", color: "#6b5546", borderRadius: "10px", userSelect: "none", pointerEvents: "none" };
    this.note.id = "todo";
    Object.assign(this.note.style, paper, { top: "12px", left: "12px", display: "none", alignItems: "center", gap: "10px", maxWidth: "min(290px, calc(100vw - 102px))", padding: "6px 14px 6px 6px", border: "none", font: "600 14px/1.3 system-ui, sans-serif", textAlign: "left", cursor: "pointer", pointerEvents: "auto", touchAction: "manipulation" });
    Object.assign(this.picture.style, { width: "64px", height: "40px", objectFit: "cover", borderRadius: "6px", flex: "none" });
    this.picture.alt = "";
    Object.assign(this.tick.style, { position: "absolute", left: "25px", top: "50%", width: "26px", height: "26px", marginTop: "-13px", borderRadius: "13px", background: "#F2C94C", color: "#5a4636", font: "800 17px/26px system-ui, sans-serif", textAlign: "center" });
    this.note.append(this.picture, this.tick, this.words);
    this.note.addEventListener("click", () => { this.note.blur(); showGoals(); });
    // (pressing it is no squeak or paddling)
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) this.note.addEventListener(type, (e) => e.stopPropagation());
    this.pill.id = "score";
    Object.assign(this.pill.style, paper, { top: "12px", left: "50%", transform: "translateX(-50%)", padding: "6px 16px", borderRadius: "18px", font: "700 17px/1.4 system-ui, sans-serif", whiteSpace: "nowrap" });
    this.shout.id = "cheer";
    Object.assign(this.shout.style, { position: "fixed", top: "17%", left: "50%", font: "800 40px/1.2 system-ui, sans-serif", color: "#fff", textShadow: "0 3px 0 #e8796b, 0 0 14px rgba(120,70,60,0.45)", whiteSpace: "nowrap", pointerEvents: "none", userSelect: "none", opacity: "0" });
    this.prompt.id = "let-go";
    Object.assign(this.prompt.style, paper, { left: "50%", bottom: "9%", padding: "10px 26px", borderRadius: "26px", background: "#F2C94C", color: "#5a4636", font: "800 22px/1.3 system-ui, sans-serif", whiteSpace: "nowrap", display: "none" });
    document.body.append(this.note, this.pill, this.shout, this.prompt);
  }

  update(dt: number) {
    const g = this.level;
    for (const key of ["fed", "down", "time"] as const) {
      // (a time is better the shorter it is)
      const better = key === "time" ? !this.best.time || g.last.time < this.best.time : g.last[key] > this.best[key];
      if (g.goes[key] > this.seen[key] && better) { this.best[key] = g.last[key]; keep(this.best); }
      this.seen[key] = g.goes[key];
    }
    this.ticked.push(...this.goals.add(g.done));
    if (this.ticked.length && (this.tickedFor += dt) > TICKED) { this.ticked.shift(); this.tickedFor = 0; }
    const done = this.ticked.at(0), goal = done ?? this.goals.picked, note = goal ? `${done ? "✓" : ""}${goal.label}` : "", pill = statusText(g, this.best);
    if (note !== this.noteText || pill !== this.pillText || innerWidth !== this.width) {
      this.noteText = note;
      this.words.textContent = goal?.label ?? "";
      this.tick.textContent = done ? "✓" : "";
      this.tick.style.display = done ? "" : "none";
      if (goal) {
        const src = `${import.meta.env.BASE_URL}goals/${this.goals.level}/${goal.id}.jpg`;
        if (this.picture.getAttribute("src") !== src) this.picture.src = src;
      }
      this.note.style.display = goal ? "flex" : "none";
      this.note.style.background = done ? "#F2C94C" : "rgba(255,248,236,0.92)";
      this.pill.textContent = this.pillText = pill;
      this.pill.style.display = pill ? "" : "none";
      this.width = innerWidth;
      // Where the two would meet (a phone, a small window), or the pill would reach the Levels button, it goes under them
      const half = this.pill.offsetWidth / 2, corner = document.getElementById("levels-button")?.offsetLeft ?? innerWidth;
      const meets = (!!goal && this.note.offsetLeft + this.note.offsetWidth + 10 > innerWidth / 2 - half) || innerWidth / 2 + half + 10 > corner;
      this.pill.style.top = meets ? "74px" : "12px";
      this.shout.style.top = `max(17%, ${meets ? this.pill.offsetTop + this.pill.offsetHeight + 8 : 0}px)`;
    }
    this.shoutFor += dt;
    if (g.cheer) { this.shout.textContent = g.cheer; this.shoutFor = 0; }
    const k = this.shoutFor, grow = k < 0.12 ? 0.5 + 5 * k : 1 + 0.1 * Math.exp(-8 * (k - 0.12));
    this.shout.style.opacity = String(k < 0.8 ? 1 : Math.max(0, 1 - (k - 0.8) / 0.3));
    this.shout.style.transform = `translateX(-50%) scale(${(grow * Math.min(1, innerWidth / 480)).toFixed(3)}) rotate(-3deg)`;
    // Where Space does something special, that's said big
    const say = promptText(g, this.key);
    if (this.prompt.textContent !== say) this.prompt.textContent = say;
    this.prompt.style.display = say ? "block" : "none";
    this.prompt.style.transform = `translateX(-50%) scale(${(1 + (g.wind >= 1 ? 0.08 * Math.sin(g.t * 9) : 0)).toFixed(3)})`;
    if (this.hint) this.hint.style.display = say ? "none" : "";
  }
}
