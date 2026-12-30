/**
 * The levels' on-screen notes. Part of the level kit (docs/level-kit.md): use these instead of making them again.
 * The strip at the bottom that says how to play, and the count at the top. The goal note is in goalNote.ts, the big cheers in shout.ts.
 */
import type { GoalCard } from "./goalNote";

/** The paper the strip is printed on. */
const STRIP = { background: "rgba(255,248,236,0.88)", color: "#6b5546", padding: "5px 11px", borderRadius: "8px", fontSize: "13px" };

/** Say how to play in the strip at the bottom: `touch` on a phone or tablet, `keys` with a keyboard. */
export function showHint(words: { touch: string; keys: string }) {
  const hint = document.getElementById("hint");
  if (!hint) return;
  Object.assign(hint.style, STRIP);
  hint.textContent = matchMedia("(pointer: coarse)").matches ? words.touch : words.keys;
}

/** A pill of paper for a count or a score. The level says where it goes. */
export function pill(id: string, place: Partial<CSSStyleDeclaration>): HTMLElement {
  const el = document.createElement("div");
  el.id = id;
  Object.assign(el.style, { position: "fixed", padding: "6px 16px", borderRadius: "18px", background: "rgba(255,248,236,0.92)", color: "#6b5546", font: "700 17px/1.4 system-ui, sans-serif", userSelect: "none", pointerEvents: "none" }, place);
  document.body.append(el);
  return el;
}

/** How something is going, in a pill at the top in the middle: "Ducklings 3 / 10". It keeps clear of the goal note and the Levels button. */
export class Count {
  /** How far down it reaches when it had to go under the note, with a little to spare (pixels; 0 when it's up in its place). */
  under = 0;
  private readonly el: HTMLElement;
  private text = "";
  private width = 0;
  private popFor = Infinity;

  /** `note`: the goal note to keep clear of. `oneLine`: never wrap the words. */
  constructor(id: string, private readonly note: GoalCard, oneLine = false) {
    this.el = pill(id, { top: "12px", left: "50%", transform: "translateX(-50%)", transition: "transform 0.15s", whiteSpace: oneLine ? "nowrap" : "" });
  }

  /** Say `text` ("": nothing to count, so it's not there). `noteMoved`: the goal note may have grown or shrunk. */
  show(text: string, noteMoved: boolean) {
    if (!noteMoved && text === this.text && innerWidth === this.width) return;
    this.el.textContent = this.text = text;
    this.el.style.display = text ? "" : "none";
    this.width = innerWidth;
    // Where it would meet the note or the Levels button (a phone, a small window) it goes under them, not over
    const { right, bottom } = this.note, half = this.el.offsetWidth / 2, corner = document.getElementById("levels-button")?.offsetLeft ?? innerWidth;
    const meets = (right > 0 && right + 10 > innerWidth / 2 - half) || innerWidth / 2 + half + 10 > corner;
    this.el.style.top = meets ? `${Math.max(74, bottom + 10)}px` : "12px";
    this.under = meets ? this.el.offsetTop + this.el.offsetHeight + 8 : 0;
  }

  /** A little jump when the count goes `up`. Call it every frame. */
  pop(dt: number, up: boolean) {
    this.popFor = up ? 0 : this.popFor + dt;
    this.el.style.transform = `translateX(-50%) scale(${this.popFor < 0.25 ? 1.25 : 1})`;
  }
}
