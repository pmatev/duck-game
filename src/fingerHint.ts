/**
 * How to play, shown rather than written: on a phone or tablet a hand drags to and fro over the game, then taps, for
 * players who can't read yet. Each part goes once the player has done it, and when both are done the words at the
 * bottom go too. `Lesson` decides what the hand does; `FingerHint` draws it. (With a keyboard the words stay.)
 */
import { TOUCH } from "./input";

const LESSON = {
  /** Seconds before the hand first shows, and before it shows the next thing once one is learnt. */
  wait: 1,
  /** Seconds one drag to and fro takes, and one tap. */
  drag: 3.2, tap: 1.3,
  /** It shows for this long, then leaves the player be for this long (s). */
  show: 6.5, rest: 8,
  /** Seconds to fade in and out. */
  fade: 0.25,
  /** Dragged this long (s, all told) counts as learnt. */
  dragged: 0.5,
};

/** The hand: how clearly it shows (0..1), where it is from its middle place (px), whether it presses, and a tap's ring (0..1 as it grows, -1: none). */
export interface Hand { shown: number; x: number; y: number; pressing: boolean; ring: number }

export class Lesson {
  private draggedFor = 0;
  private tapDone = false;
  /** Seconds into the thing being shown (below 0: not yet). */
  private t = -LESSON.wait;

  /** What there is still to show. */
  get part(): "drag" | "tap" | "done" { return this.draggedFor < LESSON.dragged ? "drag" : this.tapDone ? "done" : "tap"; }

  /** The player tapped. */
  tapped() { this.tapDone = true; if (this.part !== "drag") this.t = -LESSON.wait; }

  /** `touching`: a finger is down, so the hand keeps out of the way; `dragging`: and it's steering. */
  step(dt: number, touching: boolean, dragging: boolean): Hand {
    const was = this.part;
    if (dragging) this.draggedFor += dt;
    if (touching || this.part !== was) this.t = -LESSON.wait; else this.t += dt;
    const { part } = this, round = this.t % (LESSON.show + LESSON.rest);
    if (part === "done" || this.t < 0 || round > LESSON.show) return { shown: 0, x: 0, y: 0, pressing: false, ring: -1 };
    const shown = Math.min(1, round / LESSON.fade, (LESSON.show - round) / LESSON.fade);
    if (part === "tap") {
      const k = (round % LESSON.tap) / LESSON.tap;
      return { shown, x: 0, y: 0, pressing: k > 0.3 && k < 0.5, ring: k > 0.35 ? (k - 0.35) / 0.65 : -1 };
    }
    // To one side and over to the other, a little up the way, as a thumb would
    const a = (2 * Math.PI * round) / LESSON.drag, x = Math.sin(a);
    return { shown, x: x * TOUCH.radius, y: -0.3 * TOUCH.radius * x * x, pressing: true, ring: -1 };
  }
}

/** Pointing up, its fingertip at (17, 4). */
const HAND = `<svg width="62" height="74" viewBox="0 0 50 60" aria-hidden="true"><path d="M12 9a5 5 0 0 1 10 0v17l2-.2V23a4.5 4.5 0 0 1 9 0v3.5l1.5-.2a4.3 4.3 0 0 1 8.5 1v14C43 51 37 57 28 57h-3c-6 0-9.5-2.5-12.5-7L4.5 38.5c-3.5-5.5 2.5-9 6-5.5l1.5 2z" fill="#fff" stroke="#6b5546" stroke-width="2.6" stroke-linejoin="round"/></svg>`;

export class FingerHint {
  private readonly lesson = new Lesson();
  private readonly el = document.createElement("div");
  private readonly base = document.createElement("div");
  private readonly ring = document.createElement("div");
  private readonly hand = document.createElement("div");
  private readonly words = document.getElementById("hint");
  private readonly downs = new Map<number, { x: number; y: number; t: number; moved: boolean }>();

  constructor() {
    this.el.id = "finger";
    Object.assign(this.el.style, { position: "fixed", left: "50%", top: "72%", pointerEvents: "none", opacity: "0" });
    const round = (size: number) => ({ position: "absolute", width: `${size}px`, height: `${size}px`, margin: `-${size / 2}px 0 0 -${size / 2}px`, borderRadius: "50%", boxSizing: "border-box" });
    // (the same ring as the thumbstick's, src/input.ts)
    Object.assign(this.base.style, round(2 * TOUCH.radius), { border: "3px solid rgba(255,255,255,.7)", background: "rgba(255,255,255,.15)" });
    Object.assign(this.ring.style, round(80), { border: "5px solid #fff" });
    Object.assign(this.hand.style, { position: "absolute", left: "-21px", top: "-6px", transformOrigin: "21px 60px", filter: "drop-shadow(0 3px 4px rgba(90,60,45,.35))" });
    this.hand.innerHTML = HAND;
    this.el.append(this.base, this.ring, this.hand);
    document.body.append(this.el);
    // Only touches meant for the duck get as far as the page: the buttons keep theirs
    document.body.addEventListener("pointerdown", (e) => { if (e.pointerType !== "mouse") this.downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false }); });
    document.body.addEventListener("pointermove", (e) => { const d = this.downs.get(e.pointerId); if (d && Math.hypot(e.clientX - d.x, e.clientY - d.y) > TOUCH.tapMove) d.moved = true; });
    const up = (e: PointerEvent) => {
      const d = this.downs.get(e.pointerId);
      if (d && e.type === "pointerup" && !d.moved && e.timeStamp - d.t <= TOUCH.tapMs) this.lesson.tapped();
      this.downs.delete(e.pointerId);
    };
    // (on the window, before anything can stop them: a finger may lift over a button)
    for (const type of ["pointerup", "pointercancel"] as const) addEventListener(type, up, true);
    addEventListener("blur", () => this.downs.clear());
    addEventListener("keydown", () => this.notNeeded());
  }

  /** Somebody plays with a keyboard or a gamepad: no hand for them (the words stay). */
  notNeeded() { this.el.style.display = "none"; }

  update(dt: number) {
    const all = [...this.downs.values()], h = this.lesson.step(dt, all.length > 0, all.some((d) => d.moved));
    if (this.words) this.words.style.visibility = this.lesson.part === "done" ? "hidden" : "";
    // (a level takes the words away when they don't fit the moment, such as the slide's card at the end: the hand goes with them)
    this.el.style.opacity = this.words?.style.display === "none" ? "0" : h.shown.toFixed(2);
    this.base.style.display = this.lesson.part === "drag" ? "" : "none";
    this.ring.style.opacity = h.ring < 0 ? "0" : (1 - h.ring).toFixed(2);
    this.ring.style.transform = `scale(${(0.3 + 0.9 * Math.max(0, h.ring)).toFixed(3)})`;
    this.hand.style.transform = `translate(${h.x.toFixed(1)}px, ${h.y.toFixed(1)}px) scale(${h.pressing ? 0.9 : 1})`;
  }
}
