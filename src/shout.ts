/** A big word that pops up near the top of the picture and fades: "Loop the loop!", "QUACK!". Plain DOM over the canvas. */
export class Shout {
  private readonly el = document.createElement("div");
  private since = Infinity;

  constructor() {
    this.el.id = "cheer";
    // (on a phone held upright, under the count and the points)
    Object.assign(this.el.style, { position: "fixed", top: innerWidth < 520 ? "max(17%, 162px)" : "17%", left: "50%", font: "800 40px/1.2 system-ui, sans-serif", color: "#fff", textShadow: "0 3px 0 #e8796b, 0 0 14px rgba(120,70,60,0.45)", whiteSpace: "nowrap", pointerEvents: "none", userSelect: "none", opacity: "0" });
    document.body.append(this.el);
  }

  /** `word`: something new to shout, if there is. */
  update(dt: number, word = "") {
    this.since += dt;
    if (word) { this.el.textContent = word; this.since = 0; }
    const k = this.since, grow = k < 0.12 ? 0.5 + 5 * k : 1 + 0.1 * Math.exp(-8 * (k - 0.12));
    this.el.style.opacity = String(k < 0.7 ? 1 : Math.max(0, 1 - (k - 0.7) / 0.3));
    this.el.style.transform = `translateX(-50%) scale(${grow.toFixed(3)}) rotate(-3deg)`;
  }
}
