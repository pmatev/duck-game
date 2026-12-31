/**
 * The pipe ride's on-screen notes (?level=pipes): the goal in the corner and the long pipe's button count. Plain DOM over the canvas; it only reads the level.
 */
import { GoalNote } from "./goalNote";
import { Count } from "./notes";
import type { PipesLevel } from "./pipes";

/** The long pipe's button count, and the cheer once they're all caught. */
export function buttonCountText(caught: number, need: number): string {
  return caught >= need ? `All ${need} buttons! Up to the kitchen` : `Buttons ${caught} / ${need}`;
}

export class PipesHud {
  private readonly note: GoalNote;
  private readonly count: Count;
  private homeFor = 0;

  /** `homeShow`: seconds the cheer stays up once every button is caught. */
  constructor(private readonly level: PipesLevel, private readonly homeShow: number) {
    this.note = new GoalNote("pipes", () => level.goals());
    this.count = new Count("buttons", this.note.card);
  }

  update(dt: number) {
    const { level } = this, { caught, need } = level.wind, moved = this.note.update(dt);
    // The button count is up while the long pipe is on
    const onLong = need > 0 && level.mode === "pipe" && (level.windPiece() >= 0 || (level.current.spec.name === "bath" && level.passedUBend) || level.current.spec.name === "chute");
    this.homeFor = caught >= need ? this.homeFor + dt : 0;
    this.count.show(onLong && this.homeFor < this.homeShow ? buttonCountText(caught, need) : "", moved);
    this.count.pop(dt, level.picked === "button");
  }
}
