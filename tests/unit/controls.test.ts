import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addControls, type ControlsFor } from "../../src/controls";

/** Just enough of a page for the controls: a window and a body that pass events on, and one gamepad. */
let page: EventTarget, body: EventTarget, pad: { axes: number[]; buttons: { pressed: boolean }[] };
const send = (to: EventTarget, type: string, what: object = {}) => to.dispatchEvent(Object.assign(new Event(type), what));

beforeEach(() => {
  page = new EventTarget();
  body = Object.assign(new EventTarget(), { appendChild() {} });
  pad = { axes: [0, 0], buttons: [{ pressed: false }] };
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("document", { body, createElement: () => ({ style: {} }) });
  vi.stubGlobal("navigator", { getGamepads: () => [pad] });
});
afterEach(() => vi.unstubAllGlobals());

function level(extra: Partial<ControlsFor> = {}) {
  const steers = { keyUp: vi.fn(), releaseAll: vi.fn(), setStick: vi.fn() };
  const l = { steers, keyDown: vi.fn(), press: vi.fn(), restart: vi.fn() };
  return { ...l, controls: addControls({ ...l, ...extra }) };
}

describe("addControls", () => {
  it("passes keys on, and keeps R for starting again", () => {
    const l = level();
    send(page, "keydown", { code: "Space", repeat: true });
    send(page, "keydown", { code: "KeyR", repeat: false });
    send(page, "keyup", { code: "Space" });
    expect(l.keyDown.mock.calls).toEqual([["Space", true]]);
    expect(l.restart).toHaveBeenCalledTimes(1);
    expect(l.steers.keyUp).toHaveBeenCalledWith("Space");
  });

  it("presses the button for a mouse click, a tap and a gamepad's A, once each", () => {
    const l = level();
    send(page, "pointerdown", { pointerType: "mouse" });
    expect(l.press).toHaveBeenCalledTimes(1);
    const finger = { pointerType: "touch", pointerId: 1, clientX: 50, clientY: 50 };
    send(page, "pointerdown", finger);
    send(body, "pointerdown", finger);
    send(body, "pointerup", finger);
    expect(l.press).toHaveBeenCalledTimes(2);
    pad.buttons[0].pressed = true;
    l.controls.poll();
    l.controls.poll();
    expect(l.press).toHaveBeenCalledTimes(3);
  });

  it("lets a level give the gamepad's A a job of its own", () => {
    const padPress = vi.fn(), l = level({ padPress });
    pad.buttons[0].pressed = true;
    l.controls.poll();
    expect(padPress).toHaveBeenCalledTimes(1);
    expect(l.press).not.toHaveBeenCalled();
  });

  it("steers with the finger before the gamepad, and lets go of both keys and finger when the window loses focus", () => {
    const l = level();
    pad.axes = [0, -1];
    l.controls.poll();
    expect(l.steers.setStick).toHaveBeenLastCalledWith(0, 1);
    send(body, "pointerdown", { pointerType: "touch", pointerId: 1, clientX: 0, clientY: 0 });
    send(body, "pointermove", { pointerType: "touch", pointerId: 1, clientX: 60, clientY: 0 });
    l.controls.poll();
    expect(l.steers.setStick.mock.lastCall![0]).toBe(1);
    send(page, "blur");
    expect(l.steers.releaseAll).toHaveBeenCalledTimes(1);
    l.controls.poll();
    expect(l.steers.setStick).toHaveBeenLastCalledWith(0, 1);
  });
});
