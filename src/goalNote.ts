/**
 * The note in the corner that says what to do: one goal at a time, as a picture with a few words for whoever can read.
 * A goal that's done is ticked, then the note moves on. `GoalTurns` decides what it shows; `GoalCard` draws it.
 */

/** Seconds a goal that has just been done stays up, ticked (or one with something new found, with its count). */
const SHOWN = 3.2;

export interface NoteGoal {
  name: string; label: string; done: boolean; count?: string;
  /** It can't be done from here (it's behind you, or in another part of the level), so it isn't asked for. */
  away?: boolean;
  /** Each step towards it is worth showing, even while another goal is up. */
  steps?: boolean;
}
type Shown = Pick<NoteGoal, "name" | "label" | "count" | "done">;

export class GoalTurns {
  private done = new Set<string>();
  private readonly counts = new Map<string, string | undefined>();
  /** Just done or a step further on, waiting for its turn, and seconds the first of them has been up. */
  private news: Shown[] = [];
  private newsFor = 0;
  /** The goal somebody asked for by pressing the note ("": the first that's left). */
  private wanted = "";

  /** What the note shows now (nothing once there's nothing left to do here). */
  step(dt: number, goals: readonly NoteGoal[]): Shown | undefined {
    if (this.news.length && (this.newsFor += dt) > SHOWN) { this.news.shift(); this.newsFor = 0; }
    for (const g of goals) {
      const further = g.steps && this.counts.has(g.name) && this.counts.get(g.name) !== g.count;
      if (g.done ? !this.done.has(g.name) : further) this.news.push({ ...g });
      this.counts.set(g.name, g.count);
    }
    this.done = new Set(goals.filter((g) => g.done).map((g) => g.name)); // (a new go may have cleared them)
    return this.news.at(0) ?? this.asked(goals);
  }

  /** On to another goal, for one that's too hard or no fun. (While a tick is up it only puts that away: the goal behind it hasn't been seen yet.) */
  next(goals: readonly NoteGoal[]) {
    if (this.news.length) { this.news = []; this.newsFor = 0; return; }
    const left = open(goals), now = this.asked(goals);
    if (now) this.wanted = left[(left.indexOf(now) + 1) % left.length].name;
  }

  private asked(goals: readonly NoteGoal[]) {
    const left = open(goals);
    return left.find((g) => g.name === this.wanted) ?? left.at(0);
  }
}

const open = (goals: readonly NoteGoal[]) => goals.filter((g) => !g.done && !g.away);

/** The note itself: a picture, and a few words. */
export class GoalCard {
  readonly el = document.createElement("button");
  private readonly picture = document.createElement("img");
  private readonly words = document.createElement("span");
  /** On the picture when the goal is done, like on the goals page. */
  private readonly tick = document.createElement("span");
  private was = "";

  /** `level`: whose pictures (public/goals/<level>/<goal>.jpg). `press`: what pressing the note does. */
  constructor(private readonly level: string, press: () => void) {
    this.el.id = "todo";
    Object.assign(this.el.style, {
      position: "fixed", top: "12px", left: "12px", display: "none", alignItems: "center", gap: "10px", maxWidth: "min(290px, calc(100vw - 102px))", padding: "6px 14px 6px 6px", border: "none", borderRadius: "10px",
      color: "#6b5546", font: "600 14px/1.3 system-ui, sans-serif", textAlign: "left", cursor: "pointer", userSelect: "none", touchAction: "manipulation",
    });
    Object.assign(this.picture.style, { width: "88px", height: "55px", objectFit: "cover", borderRadius: "6px", flex: "none" });
    this.picture.alt = "";
    Object.assign(this.tick.style, { position: "absolute", left: "35px", top: "50%", width: "30px", height: "30px", marginTop: "-15px", borderRadius: "15px", background: "#F2C94C", color: "#5a4636", font: "800 19px/30px system-ui, sans-serif", textAlign: "center" });
    this.el.append(this.picture, this.tick, this.words);
    this.el.addEventListener("click", () => { this.el.blur(); press(); });
    // (pressing it is no squeak or paddling)
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) this.el.addEventListener(type, (e) => e.stopPropagation());
    document.body.append(this.el);
  }

  /** Show this goal (none: no note). Returns whether anything changed. */
  show(goal: Shown | undefined): boolean {
    const now = goal ? `${goal.done ? "✓" : ""}${goal.name} ${goal.label} ${goal.count ?? ""}` : "";
    if (now === this.was) return false;
    this.was = now;
    this.el.style.display = goal ? "flex" : "none";
    if (!goal) return true;
    this.words.textContent = goal.label + (goal.count && !goal.done ? ` (${goal.count})` : "");
    this.tick.textContent = goal.done ? "✓" : "";
    this.tick.style.display = goal.done ? "" : "none";
    this.el.style.background = goal.done ? "#F2C94C" : "rgba(255,248,236,0.92)";
    const src = `${import.meta.env.BASE_URL}goals/${this.level}/${goal.name}.jpg`;
    if (this.picture.getAttribute("src") !== src) this.picture.src = src;
    return true;
  }

  /** The note's right-hand edge and its bottom (0 when there's none), for keeping other notes clear of it. */
  get right() { return this.el.offsetLeft + this.el.offsetWidth; }
  get bottom() { return this.el.offsetTop + this.el.offsetHeight; }
}

/** A level's note: shows its goals in turn. Press it for another goal. */
export class GoalNote {
  readonly card: GoalCard;
  private readonly turns = new GoalTurns();

  constructor(level: string, private readonly goals: () => readonly NoteGoal[]) {
    this.card = new GoalCard(level, () => this.turns.next(goals()));
  }

  /** Returns whether the note changed (so it may have grown or shrunk). */
  update(dt: number): boolean { return this.card.show(this.turns.step(dt, this.goals())); }
}
