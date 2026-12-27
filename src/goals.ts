/**
 * A level's goals: which are done, on any visit, and the one being gone for, which is the only one the screen shows.
 * Any goal counts whenever it's done, picked or not. Plain code; the note and the page that show them are elsewhere.
 */
import { changeSave, loadSave, playedIn } from "./save";

export interface Goal { id: string; label: string }

export class GoalBook {
  private readonly done: Set<string>;
  private pickedId: string;

  constructor(readonly level: string, readonly goals: readonly Goal[]) {
    const save = loadSave();
    this.done = new Set(Object.keys(save.goals[level] ?? {}).filter((id) => goals.some((g) => g.id === id)));
    // A new player goes for the first one; "" is somebody who chose to just play
    this.pickedId = save.picked[level] ?? this.next();
    if (this.pickedId && !this.open(this.pickedId)) this.pickedId = this.next();
  }

  get count() { return this.done.size; }
  /** The goal being gone for, if any. */
  get picked(): Goal | undefined { return this.goals.find((g) => g.id === this.pickedId); }
  has(id: string) { return this.done.has(id); }
  private open(id: string) { return this.goals.some((g) => g.id === id) && !this.done.has(id); }
  /** The first goal still to do ("" when that's all of them). */
  private next() { return this.goals.find((g) => !this.done.has(g.id))?.id ?? ""; }

  /** Go for this one, if it's still to do; "" is none, just playing. */
  pick(id: string) {
    if (id && !this.open(id)) return;
    this.pickedId = id;
    changeSave((s) => { s.picked[this.level] = this.pickedId; });
  }

  /** What the level says is done. Returns the goals that are new, having moved on from the picked one if it's among them. */
  add(ids: Iterable<string>): Goal[] {
    let news = false;
    for (const id of ids) news ||= !this.done.has(id); // (asked every frame, and nearly always nothing)
    if (!news) return [];
    const list = new Set(ids), fresh = this.goals.filter((g) => !this.done.has(g.id) && list.has(g.id));
    if (!fresh.length) return fresh;
    for (const g of fresh) this.done.add(g.id);
    if (this.pickedId && this.done.has(this.pickedId)) this.pickedId = this.next();
    changeSave((s) => {
      const at = Math.round(playedIn(s, this.level));
      for (const g of fresh) (s.goals[this.level] ??= {})[g.id] = at;
      s.picked[this.level] = this.pickedId;
    });
    return fresh;
  }
}
