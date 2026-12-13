import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHAMBER, DAMS, OUTFALL, PIPES, PIPE_SPECS, PipesLevel, surgeShape } from "../../src/pipes";
import { EDGE_PAD } from "../../src/sim";

const FORWARD = new THREE.Vector2(-7.2, 8.7);
const DT = 1 / 60;

/** Push the stick so the duck paddles along (dx, dy) on the chamber's water. */
function stickToward(l: PipesLevel, dx: number, dy: number) {
  const f = l.chamberSim.forward;
  l.setStick(dx * f.y - dy * f.x, dx * f.x + dy * f.y);
}

function run(level: PipesLevel, seconds: number, each?: (l: PipesLevel) => void) {
  for (let i = 0; i < Math.round(seconds * 60); i++) { level.step(DT); each?.(level); }
  return level.state();
}

describe("pipes: water", () => {
  it("runs faster down the big drop than along the waste pipe", () => {
    const l = new PipesLevel(FORWARD);
    const drop = l.pipes[l.pipeIndex("drop")], outfall = l.pipes[l.pipeIndex("outfall")];
    expect(drop.at(drop.length / 2).water).toBeGreaterThan(outfall.at(outfall.length / 2).water + 1.5);
  });

  it("every bend is wider than the pipe, so no tube folds through itself", () => {
    const l = new PipesLevel(FORWARD);
    for (const p of l.pipes) for (const s of p.samples) expect(Math.abs(s.bend), p.spec.name).toBeLessThan(1 / (PIPES.radius * 1.05));
  });

  it("carries a duck that isn't paddling", () => {
    const l = new PipesLevel(FORWARD);
    l.place("drop", 5);
    const s = run(l, 1);
    expect(s.pipe).toBe("drop");
    expect(s.s).toBeGreaterThan(8);
  });

  it("a surge has a steep front and a long tail", () => {
    expect(surgeShape(-0.1, 3)).toBe(0);
    expect(surgeShape(0.3, 3)).toBeCloseTo(0.5);
    expect(surgeShape(0.6, 3)).toBeCloseTo(1);
    expect(surgeShape(1.8, 3)).toBeCloseTo(0.5);
    expect(surgeShape(3.1, 3)).toBe(0);
  });
});

describe("pipes: the flush", () => {
  it("drops the duck straight down the plughole, still spinning, into the waste pipe's flow", () => {
    const l = new PipesLevel(FORWARD);
    const start = l.state();
    expect(start.mode).toBe("fall");
    const headings: number[] = [];
    let landed: ReturnType<PipesLevel["state"]> | null = null;
    run(l, 1.5, (x) => {
      const s = x.state();
      if (s.mode === "fall") {
        headings.push(s.heading);
        expect(Math.hypot(s.x - start.x, s.y - start.y)).toBeLessThan(1e-6); // straight down
      } else landed ??= s;
    });
    expect(new Set(headings.map((h) => Math.round(h / 30))).size).toBeGreaterThan(3); // turning as it falls
    expect(landed!.mode).toBe("pipe");
    expect(landed!.pipe).toBe("bath");
    expect(landed!.s).toBeCloseTo(l.landAt, 0);
    expect(landed!.speed).toBeGreaterThan(1); // straight into the flowing water
    expect(start.z - landed!.z).toBeGreaterThan(PIPES.fallFrom - 0.5);
  });

  it("the spin dies away in the water and the duck ends up facing downstream", () => {
    const l = new PipesLevel(FORWARD);
    const s = run(l, 2.8);
    expect(s.mode).toBe("pipe");
    expect(s.spinRate).toBe(0);
    const p = l.current.at(s.s).tangent;
    const want = THREE.MathUtils.radToDeg(Math.atan2(p.y, p.x));
    expect(Math.abs(((s.heading - want + 540) % 360) - 180)).toBeLessThan(10);
  });
});

describe("pipes: the U-bend", () => {
  it("holds the duck until the bath's next glug, which sweeps it through", () => {
    const l = new PipesLevel(FORWARD);
    const trap = PIPE_SPECS[0].trapAt!;
    let waited = 0;
    const s = run(l, PIPES.glugFirst + 0.6, (x) => { if (x.waiting) waited += DT; });
    expect(s.waiting).toBe(true);
    expect(s.s).toBeLessThan(trap);
    expect(waited).toBeGreaterThan(0.5);
    const after = run(l, 2);
    expect(after.s).toBeGreaterThan(trap + 2);
  });

  it("stays shut between glugs however hard the duck paddles", () => {
    const l = new PipesLevel(FORWARD);
    l.keyDown("ArrowUp");
    const s = run(l, PIPES.glugFirst + 0.6);
    expect(s.waiting).toBe(true);
    expect(s.s).toBeLessThan(PIPE_SPECS[0].trapAt!);
  });
});

describe("pipes: surfing a surge", () => {
  it("a paddling duck catches a surge and rides it faster than the water", () => {
    const l = new PipesLevel(FORWARD);
    l.place("drop", 10);
    l.surge("drop", 1, 8);
    l.keyDown("ArrowUp");
    let caught = false, fastest = 0, water = 0;
    run(l, 3, (x) => {
      const s = x.state();
      if (s.surfing) { caught = true; fastest = Math.max(fastest, s.speed); water = s.water - 0; }
    });
    expect(caught).toBe(true);
    expect(fastest).toBeGreaterThan(l.pipes[l.pipeIndex("drop")].at(20).water + 1);
    expect(water).toBeGreaterThan(0);
  });

  it("a surfed surge carries the duck on into the next pipe without dropping it", () => {
    const l = new PipesLevel(FORWARD);
    const bath = l.pipes[l.pipeIndex("bath")];
    l.place("bath", bath.length - 6);
    l.surge("bath", 1, bath.length - 5.5);
    l.keyDown("ArrowUp");
    let surfedInDrop = false, dropped = false, caught = false;
    run(l, 2.5, (x) => {
      caught ||= !!x.surfing;
      if (caught && !x.surfing && x.current.spec.name === "bath") dropped = true;
      if (x.surfing && x.current.spec.name === "drop") surfedInDrop = true;
    });
    expect(caught).toBe(true);
    expect(dropped).toBe(false);
    expect(surfedInDrop).toBe(true);
  });

  it("a duck that isn't paddling lets it pass underneath", () => {
    const l = new PipesLevel(FORWARD);
    l.place("drop", 10);
    l.surge("drop", 1, 6);
    let caught = false;
    run(l, 2, (x) => { caught ||= !!x.surfing; });
    expect(caught).toBe(false);
  });
});

describe("pipes: carving", () => {
  it("the big drop's bends throw a fast duck up the outside wall", () => {
    const l = new PipesLevel(FORWARD);
    l.place("drop", 2);
    l.keyDown("ArrowUp");
    let most = 0;
    run(l, 3, (x) => { most = Math.max(most, Math.abs(x.angle)); });
    expect(most).toBeGreaterThan(25);
  });

  it("steering beats bends: in the big drop the duck can climb the inside wall too", () => {
    const l = new PipesLevel(FORWARD);
    l.place("drop", 3);
    l.keyDown("ArrowUp");
    l.keyDown("ArrowLeft");
    let least = 0;
    run(l, 2, (x) => { least = Math.min(least, x.angle); });
    expect(least).toBeLessThan(-25);
  });

  it("steering climbs the wall that way, and letting go slides back down", () => {
    const l = new PipesLevel(FORWARD);
    l.place("outfall", 1, 0, 2);
    l.keyDown("ArrowRight");
    const up = run(l, 0.8);
    expect(up.angle).toBeGreaterThan(20);
    l.keyUp("ArrowRight");
    l.keyDown("ArrowLeft");
    const other = run(l, 1.2);
    expect(other.angle).toBeLessThan(-20);
    l.keyUp("ArrowLeft");
    l.place("outfall", 1, 40, 0.5);
    const back = run(l, 2.5);
    expect(Math.abs(back.angle)).toBeLessThan(10);
  });
});

describe("pipes: the chamber", () => {
  it("the spout throws the duck out, and it lands on the water with a splash", () => {
    const l = new PipesLevel(FORWARD);
    const spout = l.pipes[l.pipeIndex("spout")];
    l.place("spout", spout.length - 2);
    let flew = false, splash = 0;
    const s = run(l, 2, (x) => { flew ||= x.mode === "air"; splash = Math.max(splash, x.splashed); });
    expect(flew).toBe(true);
    expect(s.mode).toBe("chamber");
    expect(s.landings).toBe(1);
    expect(splash).toBeGreaterThan(1);
    expect(s.x).toBeGreaterThan(CHAMBER.minX + 1); // it flew out into the room, not straight down the wall
  });

  it("paddling into a sock pops it, sending a wave into the chamber", () => {
    const l = new PipesLevel(FORWARD);
    const d = DAMS[0];
    l.place("chamber", d.x, d.y + d.away * (EDGE_PAD + 1.5));
    stickToward(l, 0, -d.away);
    let popped: string | null = null;
    run(l, 2.5, (x) => { popped ??= x.popped; });
    expect(popped).toBe(d.name);
    expect(l.state().dams.find((x) => x.name === d.name)!.popped).toBe(true);
    expect(l.chamberWaves.peak()).toBeGreaterThan(0.4);
  });

  it("bumping out a sock turns the duck round onto its wave, and paddling with it surfs across", () => {
    const l = new PipesLevel(FORWARD);
    const d = DAMS[0];
    l.place("chamber", d.x, d.y + d.away * (EDGE_PAD + 1.5));
    stickToward(l, 0, -d.away);
    let surfed = 0;
    run(l, 4, (x) => {
      if (x.popped) stickToward(x, 0, d.away); // paddle away from the wall, with the wave
      if (x.chamberSim.surfing) surfed += DT;
    });
    expect(surfed).toBeGreaterThan(1);
  });

  it("two socks popped together meet in the middle and stack into a wave twice the size", () => {
    const peakOf = (names: string[]) => {
      const l = new PipesLevel(FORWARD);
      l.place("chamber", CHAMBER.minX + 2, 0);
      for (const n of names) l.popDam(n);
      let most = 0;
      const mid = (CHAMBER.minY + CHAMBER.maxY) / 2;
      run(l, 2.5, (x) => { most = Math.max(most, x.chamberWaves.heightAt(DAMS[0].x, mid)); });
      return most;
    };
    expect(peakOf(["kitchen", "gutter"])).toBeGreaterThan(1.7 * peakOf(["kitchen"]));
  });

  it("a popped sock jams again after a while", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", CHAMBER.minX + 2, 0);
    l.popDam("kitchen");
    run(l, PIPES.damRefill + 0.5);
    expect(l.state().dams.find((x) => x.name === "kitchen")!.popped).toBe(false);
  });

  it("paddling into the outfall rides out to daylight, then starts again at the plughole", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", CHAMBER.maxX - EDGE_PAD - 1, OUTFALL.y);
    l.keyDown("ArrowRight"); // screen-right points roughly east (+x) here
    let rode = false, out = false;
    const s = run(l, 14, (x) => { rode ||= x.mode === "pipe" && x.current.spec.name === "outfall"; out ||= x.mode === "daylight"; if (out) x.releaseAll(); });
    expect(rode).toBe(true);
    expect(out).toBe(true);
    expect(s.exits).toBe(1);
    expect(s.pipe).toBe("bath");
  });
});

describe("pipes: the whole ride", () => {
  it("holding paddle goes from the plughole to the chamber in under 25 seconds", () => {
    const l = new PipesLevel(FORWARD);
    l.keyDown("ArrowUp");
    let at = -1;
    run(l, 25, (x) => { if (at < 0 && x.mode === "chamber") at = x.t; });
    expect(at).toBeGreaterThan(5);
    expect(at).toBeLessThan(25);
  });
});
