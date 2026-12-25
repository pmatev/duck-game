/**
 * The level menu: a button in the corner of every level that opens a sheet of level cards. The game stands still while
 * it is open (main.ts checks `open`), and none of its key presses, clicks or touches reach the duck.
 *
 * Mouse or touch: press the button, then a card. Keyboard: M or Esc opens and closes it, arrows and Enter pick, 1-9 go
 * straight to a level. Gamepad: Start opens and closes it, d-pad or stick and A pick, B closes.
 */
import { readPad } from "./input";
import { LEVELS, levelSearch, stepPick } from "./levels";

const STYLE = `
#levels-button { position: fixed; top: 12px; right: 12px; z-index: 20; height: 44px; min-width: 44px; padding: 0 16px; border: none; border-radius: 22px;
  background: rgba(255,248,236,0.92); color: #6b5546; font: 700 15px system-ui, sans-serif; cursor: pointer; touch-action: manipulation; user-select: none; -webkit-user-select: none; }
#levels-button svg { display: inline-block; vertical-align: -3px; margin-right: 8px; }
#levels-menu { position: fixed; inset: 0; z-index: 30; display: flex; overflow: auto; padding: 16px; box-sizing: border-box; background: rgba(74,52,40,0.45);
  color: #5a4636; font-family: system-ui, sans-serif; touch-action: pan-y; user-select: none; -webkit-user-select: none; }
#levels-menu[hidden] { display: none; }
#levels-menu .sheet { margin: auto; width: 100%; max-width: 640px; box-sizing: border-box; padding: 18px 20px 20px; border-radius: 22px; background: #FFF8EC; }
#levels-menu .top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
#levels-menu h2 { margin: 0; font-size: 22px; }
#levels-menu .close { height: 44px; padding: 0 18px; border: none; border-radius: 22px; background: #F0E2CF; color: inherit; font: 700 15px system-ui, sans-serif; cursor: pointer; }
#levels-menu .cards { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
#levels-menu .card { display: flex; flex-direction: column; align-items: stretch; padding: 0 0 10px; border: none; border-radius: 16px; overflow: hidden; background: #F0E2CF; color: inherit; font: inherit; text-align: left; cursor: pointer; }
#levels-menu .card.picked { outline: 4px solid #F2C94C; }
#levels-menu .card:focus-visible, #levels-menu .close:focus-visible { outline: 4px solid #F2C94C; }
#levels-menu img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; background: #d9c6ae; }
#levels-menu .title { display: block; margin: 9px 12px 0; font-size: 17px; font-weight: 700; }
#levels-menu .blurb { display: block; margin: 2px 12px 0; font-size: 14px; line-height: 1.35; color: #7a6353; }
@media (max-width: 600px) {
  #levels-button { padding: 0; } #levels-button svg { margin: 0; } #levels-button span { display: none; }
  #levels-menu .sheet { padding: 14px; } #levels-menu .cards { gap: 10px; }
}
@media (max-height: 600px) {
  #levels-menu { padding: 8px; } #levels-menu .sheet { max-width: 920px; padding: 10px 14px 14px; } #levels-menu .cards { grid-template-columns: repeat(4, 1fr); gap: 10px; }
}`;

/** Gamepad buttons (standard mapping). */
const PAD = { a: 0, b: 1, start: 9 };

export class LevelMenu {
  private readonly button = document.createElement("button");
  private readonly sheet = document.createElement("div");
  private readonly grid = document.createElement("div");
  private readonly cards: HTMLButtonElement[] = [];
  private picked = 0;
  /** What was held on the gamepad last frame, so each press counts once. */
  private held = { a: false, b: false, start: false, stick: false };
  private leaving = false;

  /** `current`: the level being played. */
  constructor(private readonly current: string) {
    const style = document.createElement("style");
    style.textContent = STYLE;
    document.head.append(style);

    this.button.id = "levels-button";
    this.button.setAttribute("aria-label", "Levels");
    this.button.innerHTML = `<svg width="18" height="18" fill="currentColor" aria-hidden="true"><rect width="8" height="8" rx="2"/><rect x="10" width="8" height="8" rx="2"/><rect y="10" width="8" height="8" rx="2"/><rect x="10" y="10" width="8" height="8" rx="2"/></svg><span>Levels</span>`;
    this.button.addEventListener("click", () => this.show());

    this.sheet.id = "levels-menu";
    this.sheet.hidden = true;
    this.sheet.setAttribute("role", "dialog");
    this.sheet.setAttribute("aria-label", "Choose a level");
    const box = document.createElement("div"), top = document.createElement("div"), heading = document.createElement("h2"), close = document.createElement("button");
    box.className = "sheet";
    top.className = "top";
    heading.textContent = "Choose a level";
    close.className = "close";
    close.textContent = "Keep playing";
    close.addEventListener("click", () => this.hide());
    top.append(heading, close);
    this.grid.className = "cards";
    LEVELS.forEach((level, i) => {
      const card = document.createElement("button"), title = document.createElement("span"), blurb = document.createElement("span");
      card.className = "card";
      card.dataset.level = level.id;
      title.className = "title";
      title.textContent = `${i + 1}. ${level.title}`;
      blurb.className = "blurb";
      blurb.textContent = level.id === current ? "You're here. Start it again" : level.blurb;
      card.append(title, blurb);
      card.addEventListener("click", () => this.go(i));
      card.addEventListener("pointerenter", () => this.pick(i));
      this.cards.push(card);
    });
    this.grid.append(...this.cards);
    box.append(top, this.grid);
    this.sheet.append(box);
    this.sheet.addEventListener("click", (e) => { if (e.target === this.sheet) this.hide(); }); // beside the sheet
    document.body.append(this.button, this.sheet);

    // Presses here are not squeaks or paddling: the levels listen on the body and the window
    for (const el of [this.button, this.sheet]) {
      for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) el.addEventListener(type, (e) => e.stopPropagation());
    }
    // Capture, so this runs before the level's own key listeners
    addEventListener("keydown", (e) => this.key(e), true);
    // The browser's Back button may bring this page back just as it was left, menu and all
    addEventListener("pageshow", (e) => { if (e.persisted) { this.leaving = false; this.hide(); } });
  }

  get open(): boolean { return !this.sheet.hidden; }

  show() {
    if (this.open) return;
    dispatchEvent(new Event("blur")); // every level lets go of its keys and touches on blur
    // The pictures load the first time the menu opens, so they never slow a level's start
    this.cards.forEach((card, i) => {
      if (card.querySelector("img")) return;
      const img = document.createElement("img");
      img.alt = "";
      img.src = `${import.meta.env.BASE_URL}levels/${LEVELS[i].id}.jpg`;
      card.prepend(img);
    });
    this.sheet.hidden = false;
    this.button.blur();
    this.pick(Math.max(0, LEVELS.findIndex((l) => l.id === this.current)));
  }

  hide() {
    this.sheet.hidden = true;
    // A focused button would be pressed again by Space, which is the duck's squeak
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** Reads the gamepad; call once a frame, open or not. */
  poll() {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    let x = 0, y = 0;
    const now = { a: false, b: false, start: false, stick: false };
    for (const pad of pads) {
      if (!pad) continue;
      const { stick } = readPad(pad);
      if (Math.hypot(stick.x, stick.y) > Math.hypot(x, y)) ({ x, y } = stick);
      now.a ||= !!pad.buttons[PAD.a]?.pressed;
      now.b ||= !!pad.buttons[PAD.b]?.pressed;
      now.start ||= !!pad.buttons[PAD.start]?.pressed;
    }
    now.stick = Math.hypot(x, y) > 0.5;
    const was = this.held;
    this.held = now;
    if (now.start && !was.start) { if (this.open) this.hide(); else this.show(); return; }
    if (!this.open) return;
    if (now.stick && !was.stick) { if (Math.abs(x) > Math.abs(y)) this.step(Math.sign(x), 0); else this.step(0, -Math.sign(y)); }
    if (now.b && !was.b) this.hide();
    else if (now.a && !was.a) this.go(this.picked);
  }

  private key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const toggle = e.code === "KeyM" || e.code === "Escape";
    if (!this.open) {
      if (toggle && !e.repeat) { e.stopImmediatePropagation(); this.show(); }
      return;
    }
    e.stopImmediatePropagation();
    if (toggle) { if (!e.repeat) this.hide(); return; }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) { if (Number(digit[1]) <= LEVELS.length) this.go(Number(digit[1]) - 1); return; }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1] };
    const move = arrows[e.code];
    if (move) { e.preventDefault(); this.step(...move); return; }
    // Enter or Space on a button reached with Tab presses that button; otherwise they pick the marked card
    if ((e.code === "Enter" || e.code === "Space") && !(document.activeElement instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (!e.repeat) this.go(this.picked);
    }
  }

  private step(dx: number, dy: number) {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // back from Tab to the marked card
    const columns = getComputedStyle(this.grid).gridTemplateColumns.split(" ").length;
    this.pick(stepPick(this.picked, dx, dy, columns, LEVELS.length));
    this.cards[this.picked].scrollIntoView({ block: "nearest" });
  }

  private pick(i: number) {
    this.picked = i;
    this.cards.forEach((card, n) => card.classList.toggle("picked", n === i));
  }

  private go(i: number) {
    if (this.leaving) return;
    this.leaving = true;
    const next = levelSearch(location.search, LEVELS[i].id);
    if (next === location.search.replace(/^\?/, "")) location.reload();
    else location.search = next;
  }
}
