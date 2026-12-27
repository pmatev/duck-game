/**
 * The level menu: a button in the corner of every level that opens a sheet of level cards. The game stands still while
 * it is open (main.ts checks `open`), and none of its key presses, clicks or touches reach the duck.
 * In a level with goals the sheet has a second page, with a card for each of them.
 *
 * Mouse or touch: press the button, then a card. Keyboard: M or Esc opens and closes it, G opens it at the goals, arrows
 * and Enter pick, 1-9 go straight to a level. Gamepad: Start opens and closes it, LB and RB change page, d-pad or stick
 * and A pick, B closes.
 */
import type { GoalBook } from "./goals";
import { readPad } from "./input";
import { LEVELS, levelSearch, stepPick } from "./levels";
import { loadSave, playedIn } from "./save";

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
#levels-menu .card.picked, #levels-menu .close.picked { outline: 4px solid #F2C94C; }
#levels-menu .card:focus-visible, #levels-menu .close:focus-visible { outline: 4px solid #F2C94C; }
#levels-menu img { display: block; width: 100%; aspect-ratio: 16 / 9; object-fit: cover; background: #d9c6ae; }
#levels-menu .cards[hidden] { display: none; }
#levels-menu .pages { display: flex; gap: 18px; }
#levels-menu .pages button { height: 44px; padding: 0; border: none; border-bottom: 3px solid transparent; background: none; color: #7a6353; font: 700 20px system-ui, sans-serif; cursor: pointer; }
#levels-menu .pages button.on { color: inherit; border-color: #F2C94C; }
#levels-menu .pages button:focus-visible { outline: 4px solid #F2C94C; }
#levels-menu.goals .sheet { max-width: 900px; }
#levels-menu .goals-page { grid-template-columns: repeat(5, 1fr); gap: 12px; }
#levels-menu .goal { position: relative; font-size: 14px; font-weight: 600; line-height: 1.3; }
#levels-menu .goal .label { margin: 8px 10px 0; }
#levels-menu .goal.done { cursor: default; color: #7a6353; }
#levels-menu .goal.done::after { content: "✓"; position: absolute; top: 8px; right: 8px; width: 26px; height: 26px; border-radius: 13px; background: #F2C94C; color: #5a4636; font: 800 17px/26px system-ui, sans-serif; text-align: center; }
#levels-menu .under { display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; margin-top: 14px; font-size: 14px; color: #7a6353; }
#levels-menu .under[hidden] { display: none; }
#levels-menu .under button { flex: none; }
#levels-menu .title { display: block; margin: 9px 12px 0; font-size: 17px; font-weight: 700; }
#levels-menu .blurb { display: block; margin: 2px 12px 0; font-size: 14px; line-height: 1.35; color: #7a6353; }
@media (max-width: 600px) {
  #levels-button { padding: 0; } #levels-button svg { margin: 0; } #levels-button span { display: none; }
  #levels-menu .sheet { padding: 14px; } #levels-menu .cards { gap: 10px; } #levels-menu .goals-page { grid-template-columns: 1fr 1fr; }
  #levels-menu .under { flex-direction: column-reverse; align-items: flex-start; }
  #levels-menu .pages { gap: 12px; } #levels-menu .pages button { font-size: 17px; }
}
@media (max-height: 600px) {
  #levels-menu { padding: 8px; } #levels-menu .sheet { max-width: 920px; padding: 10px 14px 14px; } #levels-menu .cards { grid-template-columns: repeat(5, 1fr); gap: 10px; }
}`;

/** Gamepad buttons (standard mapping). */
const PAD = { a: 0, b: 1, left: 4, right: 5, start: 9 };

/** One page of the sheet: its cards, what picking one does, which is marked when it opens, and a button under the cards that the arrows also reach. */
interface Page { grid: HTMLElement; cards: HTMLButtonElement[]; go(i: number): void; start(): number; picture(i: number): string; under?: HTMLButtonElement }

export class LevelMenu {
  private readonly button = document.createElement("button");
  private readonly sheet = document.createElement("div");
  private readonly pages: Page[] = [];
  private readonly tabs: HTMLButtonElement[] = [];
  /** Under the goals: a button to just play, and how long the level has been played. */
  private readonly under = document.createElement("div");
  private page = 0;
  private picked = 0;
  /** What was held on the gamepad last frame, so each press counts once. */
  private held = { a: false, b: false, turn: false, start: false, stick: false };
  private leaving = false;

  /** `current`: the level being played, and its goals if it has any. */
  constructor(private readonly current: string, private readonly goals?: GoalBook) {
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
    const grid = document.createElement("div"), cards: HTMLButtonElement[] = [];
    box.className = "sheet";
    top.className = "top";
    heading.textContent = "Choose a level";
    close.className = "close";
    close.textContent = "Keep playing";
    close.addEventListener("click", () => this.hide());
    top.append(goals ? this.tabRow() : heading, close);
    grid.className = "cards";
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
      cards.push(card);
    });
    grid.append(...cards);
    this.pages.push({ grid, cards, go: (i) => this.go(i), start: () => Math.max(0, LEVELS.findIndex((l) => l.id === this.current)), picture: (i) => `levels/${LEVELS[i].id}.jpg` });
    box.append(top, grid);
    if (goals) { this.pages.push(this.goalsPage(goals)); box.append(this.pages[1].grid, this.under); }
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

  show(page = 0) {
    if (this.open) return;
    dispatchEvent(new Event("blur")); // every level lets go of its keys and touches on blur
    this.sheet.hidden = false;
    this.button.blur();
    this.turnTo(page);
  }

  /** Open at the level's goals. */
  showGoals() { if (this.goals) this.show(1); }

  private turnTo(page: number) {
    this.page = page;
    const { grid, cards, start, picture } = this.pages[page], { goals } = this;
    this.pages.forEach((p) => { p.grid.hidden = p.grid !== grid; });
    this.tabs.forEach((tab, i) => { tab.classList.toggle("on", i === page); tab.setAttribute("aria-pressed", String(i === page)); });
    this.sheet.classList.toggle("goals", page === 1);
    this.sheet.setAttribute("aria-label", page === 1 ? "Choose a goal" : "Choose a level");
    this.under.hidden = page !== 1;
    // The pictures load the first time a page is opened, so they never slow a level's start
    cards.forEach((card, i) => {
      if (card.querySelector("img")) return;
      const img = document.createElement("img");
      img.alt = "";
      img.src = import.meta.env.BASE_URL + picture(i);
      card.prepend(img);
    });
    if (goals) {
      this.tabs[1].textContent = `Goals ${goals.count}/${goals.goals.length}`;
      goals.goals.forEach((g, i) => {
        const card = this.pages[1].cards[i], done = goals.has(g.id);
        card.classList.toggle("done", done);
        card.setAttribute("aria-label", done ? `${g.label} (done)` : g.label);
      });
      const minutes = Math.floor(playedIn(loadSave(), this.current) / 60);
      this.under.querySelector("span")!.textContent = `Each goal wins a rubber duck for your bath${minutes ? ` · played here for ${minutes} ${minutes === 1 ? "minute" : "minutes"}` : ""}`;
    }
    this.pick(start());
  }

  private tabRow() {
    const row = document.createElement("div");
    row.className = "pages";
    ["Levels", "Goals"].forEach((name, i) => {
      const tab = document.createElement("button");
      tab.textContent = name;
      tab.addEventListener("click", () => { this.turnTo(i); tab.blur(); });
      this.tabs.push(tab);
    });
    row.append(...this.tabs);
    return row;
  }

  private goalsPage(goals: GoalBook): Page {
    const grid = document.createElement("div"), just = document.createElement("button");
    grid.className = "cards goals-page";
    const go = (i: number) => { if (i === goals.goals.length) { just.click(); return; } const { id } = goals.goals[i]; if (!goals.has(id)) { goals.pick(id); this.hide(); } };
    const cards = goals.goals.map((g, i) => {
      const card = document.createElement("button"), label = document.createElement("span");
      card.className = "card goal";
      card.dataset.goal = g.id;
      label.className = "label";
      label.textContent = g.label;
      card.append(label);
      card.addEventListener("click", () => go(i));
      card.addEventListener("pointerenter", () => this.pick(i));
      return card;
    });
    grid.append(...cards);
    this.under.className = "under";
    just.className = "close just-play";
    just.textContent = "No goal, just play";
    just.addEventListener("click", () => { goals.pick(""); this.hide(); });
    this.under.append(just, document.createElement("span"));
    return { grid, cards, go, start: () => Math.max(0, goals.goals.findIndex((g) => g.id === goals.picked?.id)), picture: (i) => `goals/${goals.level}/${goals.goals[i].id}.jpg`, under: just };
  }

  hide() {
    this.sheet.hidden = true;
    // A focused button would be pressed again by Space, which is the duck's squeak
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  /** Reads the gamepad; call once a frame, open or not. Returns whether anyone is using it. */
  poll(): boolean {
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    let x = 0, y = 0;
    const now = { a: false, b: false, turn: false, start: false, stick: false };
    for (const pad of pads) {
      if (!pad) continue;
      const { stick } = readPad(pad);
      if (Math.hypot(stick.x, stick.y) > Math.hypot(x, y)) ({ x, y } = stick);
      now.a ||= !!pad.buttons[PAD.a]?.pressed;
      now.b ||= !!pad.buttons[PAD.b]?.pressed;
      now.turn ||= !!pad.buttons[PAD.left]?.pressed || !!pad.buttons[PAD.right]?.pressed;
      now.start ||= !!pad.buttons[PAD.start]?.pressed;
    }
    now.stick = Math.hypot(x, y) > 0.5;
    const was = this.held;
    this.held = now;
    const used = Object.values(now).some(Boolean);
    if (now.start && !was.start) { if (this.open) this.hide(); else this.show(); return used; }
    if (!this.open) return used;
    if (now.turn && !was.turn && this.goals) this.turnTo(1 - this.page);
    if (now.stick && !was.stick) { if (Math.abs(x) > Math.abs(y)) this.step(Math.sign(x), 0); else this.step(0, -Math.sign(y)); }
    if (now.b && !was.b) this.hide();
    else if (now.a && !was.a) this.pages[this.page].go(this.picked);
    return used;
  }

  private key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const toggle = e.code === "KeyM" || e.code === "Escape", goals = e.code === "KeyG" && !!this.goals;
    if (!this.open) {
      if ((toggle || goals) && !e.repeat) { e.stopImmediatePropagation(); this.show(goals ? 1 : 0); }
      return;
    }
    e.stopImmediatePropagation();
    if (goals) { if (!e.repeat) { if (this.page === 1) this.hide(); else this.turnTo(1); } return; }
    if (toggle) { if (!e.repeat) this.hide(); return; }
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
    if (digit) { if (this.page === 0 && Number(digit[1]) <= LEVELS.length) this.go(Number(digit[1]) - 1); return; }
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1], KeyA: [-1, 0], KeyD: [1, 0], KeyW: [0, -1], KeyS: [0, 1] };
    const move = arrows[e.code];
    if (move) { e.preventDefault(); this.step(...move); return; }
    // Enter or Space on a button reached with Tab presses that button; otherwise they pick the marked card
    if ((e.code === "Enter" || e.code === "Space") && !(document.activeElement instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (!e.repeat) this.pages[this.page].go(this.picked);
    }
  }

  private step(dx: number, dy: number) {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); // back from Tab to the marked card
    const { grid, cards, under } = this.pages[this.page], columns = getComputedStyle(grid).gridTemplateColumns.split(" ").length, at = this.picked;
    let to = at < cards.length ? stepPick(at, dx, dy, columns, cards.length) : dy < 0 ? cards.length - columns : at;
    if (under && dy > 0 && to === at) to = cards.length;
    this.pick(to);
    (cards[to] ?? under).scrollIntoView({ block: "nearest" });
  }

  private pick(i: number) {
    this.picked = i;
    const { cards, under } = this.pages[this.page];
    cards.forEach((card, n) => card.classList.toggle("picked", n === i));
    under?.classList.toggle("picked", i === cards.length);
  }

  private go(i: number) {
    if (this.leaving) return;
    this.leaving = true;
    const next = levelSearch(location.search, LEVELS[i].id);
    if (next === location.search.replace(/^\?/, "")) location.reload();
    else location.search = next;
  }
}
