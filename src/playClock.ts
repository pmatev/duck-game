/**
 * Counts how long each level is really played, day by day, so we can tell which goals and levels bring players back.
 * It stops when nobody has touched the controls for a while. Kept on this device only (src/save.ts).
 */
import { changeSave } from "./save";

export const CLOCK = {
  /** Seconds without a touch of the controls until it stops counting, and seconds between saves. */
  idle: 20, every: 5,
};

/** Today where the player is, as 2026-12-27. */
export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export class PlayClock {
  private quiet = Infinity;
  private unsaved = 0;

  constructor(private readonly level: string, private readonly today = () => dayOf(new Date())) {}

  /** Someone touched the controls. */
  touched() { this.quiet = 0; }

  step(dt: number) {
    this.quiet += dt;
    if (this.quiet > CLOCK.idle) { this.save(); return; }
    this.unsaved += dt;
    if (this.unsaved >= CLOCK.every) this.save();
  }

  save() {
    if (!this.unsaved) return;
    const more = this.unsaved;
    this.unsaved = 0;
    changeSave((s) => { const days = (s.played[this.level] ??= {}), day = this.today(); days[day] = Math.round(((days[day] ?? 0) + more) * 10) / 10; });
  }
}
