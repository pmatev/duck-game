import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHAMBER, DAMS, GRATE, STREAM, GUTTER, LEDGE, LOST, OUTFALL, PIPES, PIPE_SPECS, PipesLevel, KITCHEN, SOCK_START, WASHER, radiusOf, surgeShape } from "../../src/pipes";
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
    for (const p of l.pipes) for (const s of p.samples) expect(Math.abs(s.bend), p.spec.name).toBeLessThan(1 / (radiusOf(p.spec) * 1.05));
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
    let surfedOn = false, dropped = false, caught = false;
    run(l, 2.5, (x) => {
      caught ||= !!x.surfing;
      if (caught && !x.surfing && x.current.spec.name === "bath") dropped = true;
      if (x.surfing && x.windPiece() === 0) surfedOn = true; // into the long pipe
    });
    expect(caught).toBe(true);
    expect(dropped).toBe(false);
    expect(surfedOn).toBe(true);
  });

  it("a surge's water rises and falls smoothly across the joint into the next pipe, and out of a pipe's end", () => {
    const l = new PipesLevel(FORWARD);
    const bathI = l.pipeIndex("bath"), bath = l.pipes[bathI];
    l.place("bath", 2);
    l.surge("bath", 1, bath.length - 1);
    // Water just either side of the joint stays level with itself, while the surge's front and then its tail cross
    let worst = 0, crossed = false;
    run(l, 2, (x) => {
      const into = x.pipeIndex(bath.spec.next);
      const up = x.levelAt(bathI, bath.length), down = x.levelAt(into, 0);
      worst = Math.max(worst, Math.abs(up - down));
      crossed ||= x.surges.some((g) => g.pipe === into);
    });
    expect(crossed).toBe(true);
    expect(worst, "step in the water at the joint").toBeLessThan(0.01);
    // Pouring out into the chamber: the tail drains out after the front rather than vanishing with it
    const drop = l.pipes[l.pipeIndex("drop")];
    l.surge("drop", 1, drop.length - 0.5);
    let tail = 0;
    run(l, 0.3, (x) => { tail = Math.max(tail, x.levelAt(x.pipeIndex("drop"), drop.length - 0.2)); });
    expect(tail).toBeGreaterThan(0.2);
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

  it("paddling into the outfall shoots the duck out into the garden stream: the finale", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", CHAMBER.maxX - EDGE_PAD - 1, OUTFALL.y);
    l.keyDown("ArrowRight"); // screen-right points roughly east (+x) here
    let rode = false, out = false;
    const s = run(l, 14, (x) => { rode ||= x.mode === "pipe" && x.current.spec.name === "outfall"; out ||= x.mode === "daylight"; if (out) x.releaseAll(); });
    expect(rode).toBe(true);
    expect(out).toBe(true);
    expect(s.exits).toBe(1);
    expect(s.mode).toBe("daylight");
    expect(s.afloat).toBe(true);
    expect(s.finished).toBe(true);
    expect(s.goalsDone).toContain("daylight");
  });
});

describe("pipes: the garden stream finale", () => {
  function shootOut(l: PipesLevel) {
    l.place("outfall", l.pipes[l.pipeIndex("outfall")].length - 0.5);
    let flew = false;
    for (let i = 0; i < 300 && !l.garden.afloat; i++) { l.step(DT); flew ||= l.mode === "daylight" && !l.garden.afloat; }
    return flew;
  }

  it("flies out of the outfall's end and splashes down in the stream", () => {
    const l = new PipesLevel(FORWARD);
    expect(shootOut(l), "flew out over the bank").toBe(true);
    const s = l.state();
    expect(s.afloat).toBe(true);
    expect(s.x, "cleared the bank").toBeGreaterThan(STREAM.fromX + 0.5);
    expect(s.x).toBeLessThan(STREAM.toX);
    expect(s.z).toBeCloseTo(STREAM.water, 0);
  });

  it("floats south with the stream, and the to-do list comes up after a moment, without starting again on its own", () => {
    const l = new PipesLevel(FORWARD);
    shootOut(l);
    const y0 = l.state().y;
    expect(l.finished).toBe(false);
    let s = run(l, PIPES.finaleAfter + 0.1);
    expect(s.finished).toBe(true);
    expect(s.y).toBeLessThan(y0 - 1);
    s = run(l, 60);
    expect(s.mode).toBe("daylight");
    expect(s.y).toBeGreaterThanOrEqual(STREAM.endY);
  });

  it("steering keeps the duck between the banks", () => {
    const l = new PipesLevel(FORWARD);
    shootOut(l);
    for (const key of ["ArrowLeft", "ArrowRight"]) {
      l.keys.clear();
      l.keyDown(key);
      const s = run(l, 6);
      expect(s.x).toBeGreaterThan(STREAM.fromX);
      expect(s.x).toBeLessThan(STREAM.toX);
    }
    // Right steers west (the camera looks downstream from behind)
    expect(l.state().x).toBeLessThan(STREAM.fromX + 1);
  });

  it("the stick steers across the stream the way the camera shows it", () => {
    const l = new PipesLevel(FORWARD);
    shootOut(l);
    // A camera on the east bank looking west: screen-up is west, so up steers west
    l.garden.right.set(0, 1);
    l.garden.ahead.set(-1, 0);
    run(l, 3); // (the splash's push dies away)
    l.garden.pos.x = (STREAM.fromX + STREAM.toX) / 2;
    const x0 = l.state().x;
    l.keyDown("ArrowUp");
    expect(run(l, 1).x).toBeLessThan(x0 - 0.5);
  });

  it("ride again goes back to the plughole and keeps the ticks", () => {
    const l = new PipesLevel(FORWARD);
    shootOut(l);
    run(l, PIPES.finaleAfter + 0.1);
    l.rideAgain();
    const s = l.state();
    expect(s.mode).toBe("fall");
    expect(s.goalsDone).toContain("daylight");
  });
});

describe("pipes: the whole ride", () => {
  it("holding paddle goes from the plughole to the chamber in under 25 seconds (with no buttons to catch)", () => {
    const l = new PipesLevel(FORWARD, { need: 0 });
    l.keyDown("ArrowUp");
    let at = -1;
    run(l, 25, (x) => { if (at < 0 && x.mode === "chamber") at = x.t; });
    expect(at).toBeGreaterThan(5);
    expect(at).toBeLessThan(25);
  });
});

describe("pipes: rising water", () => {
  /** Paddle round behind the sock and shove it towards the outfall's mouth. */
  function pushSockIn(l: PipesLevel, seconds: number) {
    const mouth = new THREE.Vector2(CHAMBER.maxX, OUTFALL.y);
    return run(l, seconds, (x) => {
      if (x.sock.plugged) { x.setStick(0, 0); return; }
      const behind = x.sock.pos.clone().sub(mouth).normalize().multiplyScalar(0.7).add(x.sock.pos).sub(x.chamberSim.pos);
      const d = behind.length() > 0.4 ? behind.normalize() : x.sock.pos.clone().sub(x.chamberSim.pos).normalize();
      stickToward(x, d.x, d.y);
    });
  }

  it("pushing the sock into the outfall plugs it, and the chamber fills, lifting the duck", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", SOCK_START.x - 1.5, SOCK_START.y - 1.5);
    const before = l.state().z;
    const s = pushSockIn(l, 5 + PIPES.floodTop / PIPES.fillRate);
    expect(s.sock.plugged).toBe(true);
    expect(s.flood).toBeCloseTo(PIPES.floodTop);
    expect(s.mode).toBe("chamber");
    expect(s.z - before).toBeGreaterThan(PIPES.floodTop - 0.2);
  });

  it("the plugged outfall can't be ridden out of, and leaning on the plug doesn't knock it out", () => {
    const l = new PipesLevel(FORWARD);
    l.plugOutfall();
    l.place("chamber", CHAMBER.maxX - 1.5, OUTFALL.y);
    const s = run(l, 4, (x) => stickToward(x, 0.4, 0));
    expect(s.mode).toBe("chamber");
    expect(s.sock.plugged).toBe(true);
  });

  it("the washing machine pipe is out of reach until the chamber floods", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", WASHER.x, CHAMBER.maxY - 2);
    const s = run(l, 2, (x) => stickToward(x, 0, 1));
    expect(s.mode).toBe("chamber");
  });

  it("flooded, the duck floats into the washing machine pipe, paddles up to the machine, and rides back down", () => {
    const l = new PipesLevel(FORWARD);
    l.plugOutfall();
    run(l, PIPES.floodTop / PIPES.fillRate + 0.5);
    l.place("chamber", WASHER.x, CHAMBER.maxY - 2);
    let inPipe = false, upstream = false, backOut = false;
    run(l, 14, (x) => {
      if (x.mode === "chamber" && !x.washerReached) stickToward(x, 0, 1);
      else { x.setStick(0, 0); x.keys.add("ArrowUp"); }
      inPipe ||= x.mode === "pipe" && x.current.spec.name === "washer";
      upstream ||= x.facing === -1 && x.v < 0;
      backOut ||= x.washerReached && x.mode === "chamber";
    });
    expect(inPipe).toBe(true);
    expect(upstream, "Up paddles up the pipe when facing upstream").toBe(true);
    expect(l.washerReached).toBe(true);
    expect(backOut, "rode back down and out of the mouth into the chamber").toBe(true);
  });

  it("the plug gives way after a while (or to a hard bump) and the chamber drains", () => {
    const l = new PipesLevel(FORWARD);
    l.plugOutfall();
    let s = run(l, PIPES.plugHold + 0.1);
    expect(s.sock.plugged).toBe(false);
    s = run(l, PIPES.floodTop / PIPES.drainRate + 0.5);
    expect(s.flood).toBe(0);
    // A hard bump knocks it out early
    l.plugOutfall();
    run(l, PIPES.unplugAfter + 0.5);
    l.place("chamber", CHAMBER.maxX - 4, OUTFALL.y);
    s = run(l, 3, (x) => stickToward(x, 1, 0));
    expect(s.sock.plugged).toBe(false);
  });

  it("a new ride starts with a drained chamber and the sock back where it lay", () => {
    const l = new PipesLevel(FORWARD);
    l.plugOutfall();
    run(l, 3);
    l.restart();
    const s = l.state();
    expect(s.flood).toBe(0);
    expect(s.sock).toEqual({ x: SOCK_START.x, y: SOCK_START.y, plugged: false });
  });
});

describe("pipes: the washing machine set", () => {
  it("reaching the machine starts it emptying: three surges down its pipe, each rolling out into the chamber as a wave", () => {
    const l = new PipesLevel(FORWARD);
    l.place("washer", 0.6, 0, -0.5);
    l.facing = -1;
    l.keys.add("ArrowUp");
    let surges = 0, launched = 0, lastPeak = 0;
    const washer = l.pipeIndex("washer");
    let before = 0;
    run(l, 8, (x) => {
      const n = x.surges.filter((g) => g.pipe === washer).length;
      if (n > before) surges += n - before;
      before = n;
      const peak = x.chamberWaves.peak();
      if (peak > 0.3 && lastPeak <= 0.3) launched++;
      lastPeak = peak;
    });
    expect(l.washerReached).toBe(true);
    expect(surges).toBe(PIPES.setCount);
    expect(launched).toBeGreaterThanOrEqual(1);
  });

  it("runs on its own every so often", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", 33, 0);
    const washer = l.pipeIndex("washer");
    let seen = 0;
    run(l, PIPES.setFirst + 0.5, (x) => { if (x.surges.some((g) => g.pipe === washer)) seen++; });
    expect(seen).toBeGreaterThan(0);
    expect(l.washerIn).toBeGreaterThan(PIPES.setEvery - 1);
  });

  it("riding the first surge out and catching the next two in the chamber surfs the set", () => {
    const l = new PipesLevel(FORWARD);
    l.place("washer", 1);
    l.startSet();
    l.keys.add("ArrowUp");
    const s = run(l, 10, (x) => {
      if (x.mode !== "chamber") return;
      x.keys.delete("ArrowUp");
      const p = x.chamberSim.pos;
      // Wait for a crest, paddle with it when it arrives, and swim back north between waves
      const coming = x.chamberWaves.heightAt(p.x, p.y + 0.6) > 0.15 || x.chamberWaves.heightAt(p.x, p.y) > 0.12;
      if (p.y < -3.5 && !x.chamberSim.surfing) stickToward(x, 0, 1);
      else if (x.chamberSim.surfing || coming) stickToward(x, 0, -1);
      else x.setStick(0, 0);
    });
    expect(s.setCatches).toBeGreaterThanOrEqual(3);
    expect(s.setSurfed).toBe(true);
  });

  it("a set that's missed doesn't count", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", 33, 0);
    l.startSet();
    const s = run(l, 16);
    expect(s.setSurfed).toBe(false);
    expect(s.setLive).toBe(false);
  });
});

describe("pipes: the kitchen pipe", () => {
  function paddleIn(l: PipesLevel, seconds: number) {
    return run(l, seconds, (x) => {
      if (x.mode === "chamber") stickToward(x, 0, 1);
      else { x.setStick(0, 0); x.keys.add("ArrowUp"); }
    });
  }

  it("is shut while its sock is in", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", KITCHEN.x, CHAMBER.maxY - 2);
    const s = paddleIn(l, 2);
    expect(s.mode).toBe("chamber");
  });

  it("with the sock out, the duck paddles in, sits over the vent, and the burp bounces it up to peek out of the kitchen sink", () => {
    const l = new PipesLevel(FORWARD);
    l.popDam("kitchen");
    l.place("chamber", KITCHEN.x, CHAMBER.maxY - 2);
    l.burpIn = 3;
    let lifted = false, peeked = false, cameDown = false;
    run(l, 11, (x) => {
      if (x.mode === "chamber" && !x.kitchenReached) stickToward(x, 0, 1);
      else { x.setStick(0, 0); if (!x.kitchenReached) x.keys.add("ArrowUp"); else x.keys.clear(); }
      lifted ||= x.lift > 0;
      peeked ||= x.peek > 0;
      cameDown ||= x.kitchenReached && x.mode === "chamber";
    });
    expect(lifted, "bounced up by the burp").toBe(true);
    expect(peeked, "peeked out of the sink").toBe(true);
    expect(l.kitchenReached).toBe(true);
    expect(cameDown, "the water takes it back down and out into the chamber").toBe(true);
  });

  it("a burp does nothing for a duck that isn't over the vent", () => {
    const l = new PipesLevel(FORWARD);
    const k = l.pipes[l.pipeIndex("kitchen")];
    l.place("kitchen", k.length - PIPES.ventAt - 2 * PIPES.ventReach, 0, 0);
    l.burpIn = 0.05;
    const s = run(l, 0.5);
    expect(s.lifting).toBe(false);
    expect(s.kitchenReached).toBe(false);
  });
});

describe("pipes: the gutter pipe", () => {
  /** Paddle south on the chamber's water into the gutter, then up the pipe until the duck has peeked out. */
  function climb(x: PipesLevel) {
    if (x.mode === "chamber" && !x.gutterReached) stickToward(x, 0, -1);
    else { x.setStick(0, 0); if (!x.gutterReached) x.keys.add("ArrowUp"); else x.keys.clear(); }
  }

  it("is a snug downpipe whose trickle is slow enough to paddle up", () => {
    const l = new PipesLevel(FORWARD);
    const g = l.pipes[l.pipeIndex("gutter")];
    expect(radiusOf(g.spec)).toBeLessThan(PIPES.radius);
    for (const q of g.samples) expect(q.water).toBeLessThan(PIPES.paddleTop - 0.4);
    // Its mouth tucks in under the high ledge, at water level
    const mouth = g.samples.at(-1)!.pos;
    expect(mouth.z + radiusOf(g.spec)).toBeLessThan(LEDGE.z);
    expect(mouth.z - radiusOf(g.spec) + PIPES.depth).toBeCloseTo(CHAMBER.z, 2);
    // Its top end is under the garden's drain grate
    expect(Math.hypot(g.samples[0].pos.x - GRATE.x, g.samples[0].pos.y - GRATE.y)).toBeLessThan(0.1);
    expect(g.samples[0].pos.z + radiusOf(g.spec)).toBeLessThan(GRATE.z);
  });

  it("is shut while its sock is in", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", GUTTER.x, CHAMBER.minY + 2);
    const s = run(l, 2, (x) => stickToward(x, 0, -1));
    expect(s.mode).toBe("chamber");
  });

  it("with the sock out, the duck paddles up to the drain grate, peeks out, and surfs a shower back into the chamber", () => {
    const l = new PipesLevel(FORWARD);
    l.popDam("gutter");
    l.place("chamber", GUTTER.x, CHAMBER.minY + 2);
    let inGutter = false, peekedAt = -1, rodeDown = false, rose = 0, waveOut = 0;
    const s = run(l, 20, (x) => {
      climb(x);
      const st = x.state();
      inGutter ||= st.pipe === "gutter" && st.mode === "pipe";
      if (st.peeking && peekedAt < 0) peekedAt = x.t;
      if (st.peeking) rose = Math.max(rose, st.z);
      rodeDown ||= x.gutterReached && st.surfing && st.pipe === "gutter" && st.facing === 1;
      if (x.gutterReached && st.mode === "chamber") waveOut = Math.max(waveOut, st.chamberPeak);
    });
    expect(inGutter, "paddled into the gutter").toBe(true);
    expect(peekedAt, "reached the grate").toBeGreaterThan(0);
    expect(peekedAt, "a climb of under 12 s").toBeLessThan(12);
    expect(l.gutterReached).toBe(true);
    expect(rose, "head up through the grate").toBeGreaterThan(GRATE.z - 0.7);
    expect(rodeDown, "surfed the shower down").toBe(true);
    expect(s.mode).toBe("chamber");
    expect(waveOut, "the shower rolls into the chamber as a wave").toBeGreaterThan(0.3);
    expect(l.goals().find((g) => g.name === "gutter")!.done).toBe(true);
  });

  it("its sock stays out while the duck is up the gutter, so the duck and the shower come out through an open mouth", () => {
    const l = new PipesLevel(FORWARD);
    l.popDam("gutter");
    l.place("chamber", GUTTER.x, CHAMBER.minY + 2);
    let shutWhileIn = false;
    run(l, 20, (x) => {
      climb(x);
      if (x.mode !== "chamber" && x.mode !== "ledge" && !x.dams.find((d) => d.name === "gutter")!.popped) shutWhileIn = true;
    });
    expect(l.gutterReached).toBe(true);
    expect(shutWhileIn).toBe(false);
    // ...and goes back in once the duck is out and the shower has gone
    run(l, PIPES.damRefill + 1);
    expect(l.dams.find((d) => d.name === "gutter")!.popped).toBe(false);
  });

  it("can't be entered while the flood has risen over its mouth", () => {
    const l = new PipesLevel(FORWARD);
    l.plugOutfall();
    run(l, PIPES.floodTop / PIPES.fillRate + 1);
    l.popDam("gutter");
    l.place("chamber", GUTTER.x, CHAMBER.minY + 2);
    const s = run(l, 2, (x) => stickToward(x, 0, -1));
    expect(s.mode).toBe("chamber");
  });

  it("echo squeak glows its mouth until the duck has peeked out", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", 33, 0);
    l.squeakAloud();
    expect(l.state().echo).toContain("gutter");
    l.gutterReached = true;
    l.squeakAloud();
    expect(l.state().echo).not.toContain("gutter");
  });
});

describe("pipes: echo squeak", () => {
  it("a squeak in the chamber makes the pipes that lead somewhere new glow, for a moment", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", 33, 0);
    l.keyDown("Space");
    l.keyUp("Space");
    let s = run(l, 0.1);
    expect(s.echo.sort()).toEqual(["gutter", "kitchen", "outfall", "washer"]);
    s = run(l, PIPES.echoTime);
    expect(s.echo).toEqual([]);
    // Found places stop glowing
    l.washerReached = true;
    l.keyDown("Space");
    s = run(l, 0.1);
    expect(s.echo.sort()).toEqual(["gutter", "kitchen", "outfall"]);
  });

  it("doesn't echo from inside a pipe", () => {
    const l = new PipesLevel(FORWARD);
    l.place("drop", 3);
    l.keyDown("Space");
    expect(run(l, 0.1).echo).toEqual([]);
  });
});

describe("pipes: stacking a monster wave", () => {
  it("a big wave reaching a sock knocks it out, but the kitchen's wave alone is too small by the time it gets across", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", 29, 0);
    l.popDam("kitchen");
    let s = run(l, 5);
    expect(s.dams.find((d) => d.name === "gutter")!.popped).toBe(false);
    l.chamberWaves.launch(33, CHAMBER.minY + 3, -Math.PI / 2, 1);
    s = run(l, 1.5);
    expect(s.dams.find((d) => d.name === "gutter")!.popped).toBe(true);
    expect(s.mode).toBe("chamber"); // nobody riding it, nobody thrown
    expect(s.monsterWave).toBe(false);
  });

  it("surfing the kitchen's wave into the gutter sock, the stacked burst throws the duck up onto the high ledge", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", KITCHEN.x, 3);
    let popped = false, flew = false;
    const s = run(l, 6, (x) => {
      popped ||= x.dams[0].popped;
      flew ||= x.monsterWave && x.mode === "air";
      if (x.mode === "chamber") stickToward(x, 0, popped ? -1 : 1); else x.setStick(0, 0);
    });
    expect(flew).toBe(true);
    expect(s.monsterWave).toBe(true);
    expect(s.mode).toBe("ledge");
    expect(s.z).toBeCloseTo(LEDGE.z);
  });

  it("sits on the ledge until a fresh push hops it back down", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", KITCHEN.x, 3);
    let popped = false;
    run(l, 6, (x) => {
      popped ||= x.dams[0].popped;
      if (x.mode === "chamber") stickToward(x, 0, popped ? -1 : 1);
    });
    // Still holding the stick from the ride: stays put
    let s = run(l, 1);
    expect(s.mode).toBe("ledge");
    l.setStick(0, 0);
    run(l, 0.2);
    stickToward(l, 0, 1);
    s = run(l, 1.5);
    expect(s.mode).toBe("chamber");
  });
});

describe("pipes: lost things and the to-do list", () => {
  it("the razor cap is picked up waiting at the U-bend, and riding through ticks the U-bend and the big drop", () => {
    const l = new PipesLevel(FORWARD, { need: 0 });
    l.keyDown("ArrowUp");
    const s = run(l, 23);
    expect(s.found).toContain("razor");
    expect(s.goalsDone).toEqual(expect.arrayContaining(["uBend", "bigDrop"]));
  });

  it("the teaspoon is up the big drop's outside wall: riding the natural line misses it, carving higher picks it up", () => {
    const missed = new PipesLevel(FORWARD);
    missed.place("drop", 3);
    missed.keyDown("ArrowUp");
    expect(run(missed, 6).found).not.toContain("teaspoon");
    const carved = new PipesLevel(FORWARD);
    carved.place("drop", 3);
    carved.keyDown("ArrowUp");
    carved.keyDown("ArrowRight");
    expect(run(carved, 6).found).toContain("teaspoon");
  });

  it("the hair clip is under the kitchen sink, and the marble on the high ledge", () => {
    const l = new PipesLevel(FORWARD);
    l.place("kitchen", 1.2, 0, -1);
    l.facing = -1;
    l.keyDown("ArrowUp");
    expect(run(l, 0.5).found).toContain("clip");
    l.releaseAll();
    l.place("chamber", KITCHEN.x, 3);
    let popped = false;
    const s = run(l, 6, (x) => {
      popped ||= x.dams[0].popped;
      if (x.mode === "chamber") stickToward(x, 0, popped ? -1 : 1);
    });
    expect(s.found).toContain("marble");
    expect(s.goalsDone).toContain("monster");
  });

  it("finding all four ticks the lost things goal, and the list counts them", () => {
    const l = new PipesLevel(FORWARD);
    for (const t of LOST.slice(0, 3)) l.found.add(t.name);
    expect(l.goals().find((g) => g.name === "lost")).toMatchObject({ done: false, count: "3/4" });
    l.found.add(LOST[3].name);
    expect(l.goals().find((g) => g.name === "lost")).toMatchObject({ done: true, count: "4/4" });
  });
});

describe("pipes: the ride and the hub are two levels", () => {
  it("the ride ends as the duck shoots out of the spout, with only the ride's goals and lost things", () => {
    const l = new PipesLevel(FORWARD, { need: 0, part: "ride" });
    expect(l.goals().map((g) => g.name)).toEqual(["uBend", "bigDrop", "lost"]);
    expect(l.lost.map((x) => x.name)).toEqual(["razor", "teaspoon"]);
    l.keyDown("ArrowUp");
    let over = -1;
    run(l, 25, (x) => { if (over < 0 && x.rideOver) over = x.t; });
    expect(over).toBeGreaterThan(5);
    expect(l.goals().find((g) => g.name === "bigDrop")!.done).toBe(true);
    l.restart();
    expect(l.rideOver).toBe(false);
  });

  it("the hub starts with the duck flying in from the spout, with the hub's goals; starting again flies in again", () => {
    const l = new PipesLevel(FORWARD, { part: "hub" });
    expect(l.mode).toBe("air");
    expect(l.goals().map((g) => g.name)).toEqual(["monster", "set", "washer", "kitchen", "gutter", "daylight", "lost"]);
    expect(l.lost.map((x) => x.name)).toEqual(["clip", "marble"]);
    expect(run(l, 2).mode).toBe("chamber");
    run(l, 10); // (the bath's glugs keep coming, with nowhere to go: they just stop)
    l.restart();
    expect(l.mode).toBe("air");
    expect(l.rideOver).toBe(false);
  });
});
