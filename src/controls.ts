/**
 * A level's controls, wired up in one go: arrow keys or WASD, touch, a gamepad and the mouse, letting go of everything
 * when the window loses focus, and R to start again.
 * Part of the level kit (docs/level-kit.md): use this instead of wiring them up again. How a drag or a gamepad becomes a
 * stick is in src/input.ts.
 */
import { GamepadInput, TouchStick } from "./input";

/** What a level tells its controls. */
export interface ControlsFor {
  /** What the keys and the stick steer: the level's rules, or its DuckSim. */
  steers: { keyUp(code: string): void; releaseAll(): void; setStick(x: number, y: number): void };
  /** A key goes down, any but R. Space is the level's to handle here; `repeat` is true while a key is held down. */
  keyDown(code: string, repeat: boolean): void;
  /** The one button: a tap, a mouse click, or A on a gamepad. */
  press(): void;
  /** What A on a gamepad does, where it isn't the same as `press`. */
  padPress?(): void;
  /** R: start again (left out where there's nothing to start again, like the bath). */
  restart?(): void;
}

/** Wire up the controls. Call `poll` at the start of every update, before the level's own step. */
export function addControls(level: ControlsFor): { poll(): void } {
  const { steers } = level;
  addEventListener("keydown", (e) => { if (e.code === "KeyR") level.restart?.(); else level.keyDown(e.code, e.repeat); });
  addEventListener("keyup", (e) => steers.keyUp(e.code));
  const touch = new TouchStick(document.body, () => level.press());
  const pad = new GamepadInput(() => (level.padPress ? level.padPress() : level.press()));
  addEventListener("blur", () => { steers.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.press(); });
  return {
    poll() {
      pad.poll();
      const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
      steers.setStick(stick.x, stick.y);
    },
  };
}
