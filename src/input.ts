/**
 * Touch and gamepad controls. Both end up as one analog stick for the sim (DuckSim.setStick) plus
 * squeaks; the keyboard is handled directly by the sim.
 *
 * Touch: put a finger down anywhere and drag to paddle (a thumbstick appears under it); a quick tap
 *   squeaks, with the same finger or a second one while the first is paddling.
 * Gamepad: left stick or d-pad paddles (gentle tilt = slow), A squeaks.
 */

export const TOUCH = {
  /** How far (CSS px) a finger drags for a full-strength push. */
  radius: 60,
  /** A touch that moves less than this (px) and lifts within tapMs is a tap: squeak. */
  tapMove: 12,
  tapMs: 300,
};

export interface Stick { x: number; y: number }

/** A finger drag (screen px, y down) as a stick (y up), capped at length 1. */
export function dragToStick(dx: number, dy: number, radius = TOUCH.radius): Stick {
  const x = dx / radius, y = -dy / radius;
  const len = Math.hypot(x, y);
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}

export interface PadLike {
  axes: readonly number[];
  buttons: readonly { pressed: boolean; value?: number }[];
}

/** Standard-mapping gamepad to a stick and the squeak button. D-pad wins over the left stick. */
export function readPad(pad: PadLike): { stick: Stick; squeak: boolean } {
  const btn = (i: number) => !!pad.buttons[i]?.pressed;
  const dx = (btn(15) ? 1 : 0) - (btn(14) ? 1 : 0);
  const dy = (btn(12) ? 1 : 0) - (btn(13) ? 1 : 0);
  let stick: Stick;
  if (dx || dy) {
    const len = Math.hypot(dx, dy);
    stick = { x: dx / len, y: dy / len };
  } else {
    stick = { x: pad.axes[0] ?? 0, y: -(pad.axes[1] ?? 0) };
    if (!Number.isFinite(stick.x) || !Number.isFinite(stick.y)) stick = { x: 0, y: 0 };
  }
  return { stick, squeak: btn(0) };
}

/** Finger thumbstick on the page, drawn as two rings under the finger. */
export class TouchStick {
  stick: Stick = { x: 0, y: 0 };
  private id: number | null = null;
  private origin = { x: 0, y: 0 };
  private readonly downs = new Map<number, { x: number; y: number; t: number; moved: boolean }>();
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;

  constructor(target: HTMLElement, private readonly onTap: () => void) {
    const ring = (size: number, css: string) => {
      const d = document.createElement("div");
      d.style.cssText = `position:fixed;width:${size}px;height:${size}px;margin:-${size / 2}px 0 0 -${size / 2}px;border-radius:50%;pointer-events:none;display:none;${css}`;
      document.body.appendChild(d);
      return d;
    };
    this.base = ring(TOUCH.radius * 2, "border:3px solid rgba(255,255,255,.7);background:rgba(255,255,255,.15)");
    this.knob = ring(48, "background:rgba(255,255,255,.75);box-shadow:0 2px 6px rgba(120,90,70,.3)");
    this.base.className = "touch-stick";

    target.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse") return;
      this.downs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: e.timeStamp, moved: false });
      if (this.id === null) {
        this.id = e.pointerId;
        this.origin = { x: e.clientX, y: e.clientY };
      }
    });
    target.addEventListener("pointermove", (e) => {
      const d = this.downs.get(e.pointerId);
      if (!d) return;
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > TOUCH.tapMove) d.moved = true;
      if (e.pointerId !== this.id || !d.moved) return;
      this.stick = dragToStick(e.clientX - this.origin.x, e.clientY - this.origin.y);
      this.show(this.origin.x + this.stick.x * TOUCH.radius, this.origin.y - this.stick.y * TOUCH.radius);
    });
    const up = (e: PointerEvent) => {
      const d = this.downs.get(e.pointerId);
      if (!d) return;
      this.downs.delete(e.pointerId);
      if (e.type === "pointerup" && !d.moved && e.timeStamp - d.t <= TOUCH.tapMs) this.onTap();
      if (e.pointerId === this.id) this.release();
    };
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }

  /** Let go of the stick, e.g. when the window loses focus. */
  release() {
    this.id = null;
    this.stick = { x: 0, y: 0 };
    this.base.style.display = this.knob.style.display = "none";
  }

  private show(kx: number, ky: number) {
    this.base.style.display = this.knob.style.display = "block";
    this.base.style.left = `${this.origin.x}px`;
    this.base.style.top = `${this.origin.y}px`;
    this.knob.style.left = `${kx}px`;
    this.knob.style.top = `${ky}px`;
  }
}

/** Polls connected gamepads each frame; squeaks once per press of A. */
export class GamepadInput {
  stick: Stick = { x: 0, y: 0 };
  private wasSqueak = false;
  constructor(private readonly onSqueak: () => void) {}

  poll() {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    let stick: Stick = { x: 0, y: 0 }, squeak = false;
    for (const pad of pads) {
      if (!pad) continue;
      const r = readPad(pad);
      if (Math.hypot(r.stick.x, r.stick.y) > Math.hypot(stick.x, stick.y)) stick = r.stick;
      squeak ||= r.squeak;
    }
    this.stick = stick;
    if (squeak && !this.wasSqueak) this.onSqueak();
    this.wasSqueak = squeak;
  }
}
