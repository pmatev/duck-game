/**
 * A small frame timer in the corner (`?fps`), for checking the game runs smoothly on a phone or
 * tablet: frames per second, the average frame time, and the slowest frame, over the last second.
 */
export class FrameTimer {
  private readonly el: HTMLDivElement;
  private last = 0;
  private frames = 0;
  private total = 0;
  private worst = 0;

  constructor(parent: HTMLElement, private readonly ripples: boolean) {
    this.el = document.createElement("div");
    this.el.id = "fps";
    Object.assign(this.el.style, {
      position: "fixed", top: "8px", left: "8px", padding: "4px 8px", borderRadius: "6px",
      background: "rgba(0,0,0,0.55)", color: "#fff", font: "13px/1.3 ui-monospace, monospace",
      pointerEvents: "none", zIndex: "10", whiteSpace: "pre",
    });
    this.el.textContent = "timing…";
    parent.appendChild(this.el);
  }

  /** Call once per animation frame with its timestamp (ms). */
  frame(now: number) {
    if (this.last > 0) {
      const ms = now - this.last;
      this.frames++;
      this.total += ms;
      this.worst = Math.max(this.worst, ms);
      if (this.total >= 1000) {
        const avg = this.total / this.frames;
        this.el.textContent = `${Math.round(1000 / avg)} fps · ${avg.toFixed(1)} ms · slowest ${this.worst.toFixed(0)} ms\nripples ${this.ripples ? "on" : "off"} · ${devicePixelRatio}x`;
        this.frames = this.total = this.worst = 0;
      }
    }
    this.last = now;
  }
}
