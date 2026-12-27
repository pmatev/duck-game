/** The button under the level menu's that turns the sound off and on. The choice is kept on the device. */
import { changeSave, loadSave } from "./save";
import { SoundBox } from "./sound";

const SPEAKER = `<path d="M3 8v6h4l5 4V4L7 8z" fill="currentColor"/>`;
const WAVES = `<path d="M15 8q2 3 0 6M17.5 5.5q4 5.5 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`;
const CROSS = `<path d="M15 8.5l5 5M20 8.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`;

export function addSound(): SoundBox {
  const box = new SoundBox(!!loadSave().muted), button = document.createElement("button");
  button.id = "sound-button";
  button.style.cssText = "position:fixed;top:64px;right:12px;z-index:20;width:44px;height:44px;padding:0;border:none;border-radius:22px;background:rgba(255,248,236,0.92);color:#6b5546;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;display:grid;place-items:center";
  const show = () => {
    button.innerHTML = `<svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">${SPEAKER}${box.muted ? CROSS : WAVES}</svg>`;
    button.setAttribute("aria-label", box.muted ? "Turn the sound on" : "Turn the sound off");
  };
  show();
  button.addEventListener("click", () => {
    box.muted = !box.muted;
    changeSave((save) => { save.muted = box.muted; });
    show();
    button.blur(); // or Space, the duck's squeak, would press it again
  });
  // Presses here are not squeaks or paddling: the levels listen on the body and the window
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) button.addEventListener(type, (e) => e.stopPropagation());
  document.body.append(button);
  return box;
}
