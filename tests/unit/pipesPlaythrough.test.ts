/**
 * Play-testing the whole pipes level for soft locks: a keys-only player can do every goal, the loose sock can't
 * get stuck where it can never be pushed into the outfall, and random play never breaks the level or traps the duck.
 */
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { CHAMBER, GOALS, GUTTER, KITCHEN, LEDGE, LOST, OUTFALL, PIPES, PipesLevel, STREAM, WASHER } from "../../src/pipes";

const FORWARD = new THREE.Vector2(-7.2, 8.7);
const DT = 1 / 60;
const ARROWS = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];

/** Hold just these arrow keys (and centre the stick). */
function hold(l: PipesLevel, ...keys: string[]) {
  for (const k of ARROWS) if (!keys.includes(k)) l.keyUp(k);
  for (const k of keys) l.keyDown(k);
  l.setStick(0, 0);
}
/** Push the stick so the duck paddles along (dx, dy) on the chamber's water, k of the way over. */
function stickToward(l: PipesLevel, dx: number, dy: number, k = 1) {
  const f = l.chamberSim.forward, n = Math.hypot(dx, dy) || 1;
  l.setStick((k * (dx * f.y - dy * f.x)) / n, (k * (dx * f.x + dy * f.y)) / n);
}
/** Paddle towards (x, y) on the chamber's water. */
function go(l: PipesLevel, x: number, y: number, k = 1) {
  const p = l.chamberSim.pos;
  hold(l);
  stickToward(l, x - p.x, y - p.y, k);
}
/** Shove the loose sock towards the outfall's mouth, from behind it. */
function pushSockIn(l: PipesLevel) {
  const mouth = new THREE.Vector2(CHAMBER.maxX, OUTFALL.y);
  const behind = l.sock.pos.clone().sub(mouth).normalize().multiplyScalar(0.7).add(l.sock.pos).sub(l.chamberSim.pos);
  const d = behind.length() > 0.4 ? behind.normalize() : l.sock.pos.clone().sub(l.chamberSim.pos).normalize();
  hold(l);
  stickToward(l, d.x, d.y);
}
/** Hop off the high ledge: let go, then a fresh push. */
function hopOff(l: PipesLevel) {
  hold(l);
  if (l.ledgeFor > 1) stickToward(l, 0, 1);
}

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("pipes play-through: every goal is reachable with the controls alone", () => {
  // The pipes are two levels (Peter's split): the ride, from the plughole until the duck shoots out of the spout, then the hub
  it("the ride level: the U-bend, five buttons on the long pipe, the big drop, and its two lost things", () => {
    const l = new PipesLevel(FORWARD, { part: "ride" });
    for (let i = 0; i < 60 * 300 && !l.rideOver; i++) {
      const m = l.mode;
      // Paddle all the way, steering up the wall for the next button ahead, and carving up the big drop's outside wall for the teaspoon
      const next = l.wind.buttons.find((b) => !b.taken && b.pipe === l.pipe && b.s > l.s - 0.3 && b.s - l.s < 8);
      const want = m === "pipe" && next ? next.angle : 0;
      const steer = m === "pipe" && l.current.spec.name === "drop" ? ["ArrowRight"] : want > l.angle + 4 ? ["ArrowRight"] : want < l.angle - 4 ? ["ArrowLeft"] : [];
      hold(l, "ArrowUp", ...steer);
      l.step(DT);
    }
    expect(l.rideOver).toBe(true);
    expect(l.goals().filter((g) => !g.done).map((g) => g.label)).toEqual([]);
    expect(l.found.size).toBe(2);
    expect(l.t, "a minute or two of riding").toBeLessThan(150);
  });

  it("the hub level: flying in from the spout, the rest of the to-do list and its two lost things", () => {
    const l = new PipesLevel(FORWARD, { part: "hub" });
    const order = ["ride", "kitchen", "monster", "gutter", "washer", "out", "done"] as const;
    let phase = "ride" as (typeof order)[number], sub = "";
    const next = () => { phase = order[order.indexOf(phase) + 1]; sub = ""; };
    for (let i = 0; i < 60 * 300 && phase !== "done"; i++) {
      const m = l.mode;
      if (m === "ledge") hopOff(l);
      else if (phase === "ride") {
        // Paddle all the way, carving up the big drop's outside wall for the teaspoon
        hold(l, "ArrowUp", ...(m === "pipe" && l.current.spec.name === "drop" ? ["ArrowRight"] : []));
        if (m === "chamber") next();
      } else if (phase === "kitchen") {
        // Bump the kitchen sock out, paddle in, sit over the vent until a burp lifts the duck to the sink
        if (m === "chamber" && l.kitchenReached) next();
        else if (m === "chamber") go(l, KITCHEN.x, CHAMBER.maxY);
        else hold(l, ...(m === "pipe" ? ["ArrowUp"] : []));
      } else if (phase === "monster") {
        // Pop the kitchen sock from close in and surf its wave into the gutter sock
        if (m === "chamber" && l.found.has("marble")) next();
        else if (m !== "chamber") hold(l);
        else if (sub === "") {
          if (l.dams.some((d) => d.popped)) go(l, 33, 0, 0.2);
          else { go(l, KITCHEN.x, 3); if (l.chamberSim.pos.distanceTo(new THREE.Vector2(KITCHEN.x, 3)) < 0.3) sub = "charge"; }
        } else if (sub === "charge") { go(l, KITCHEN.x, CHAMBER.maxY); if (l.dams[0].popped) sub = "ride"; }
        else go(l, KITCHEN.x, CHAMBER.minY);
      } else if (phase === "gutter") {
        // Bump the gutter sock out, paddle in and up to the grate; the shower brings the duck back
        if (m === "chamber" && l.gutterReached) next();
        else if (m === "chamber") go(l, GUTTER.x, CHAMBER.minY);
        else hold(l, ...(m === "pipe" ? ["ArrowUp"] : []));
      } else if (phase === "washer") {
        // Plug the outfall with the sock, float up to the washer's mouth, paddle up; then surf its set
        if (m === "chamber" && l.washerReached && l.setSurfed) next();
        else if (m !== "chamber") hold(l, ...(m === "pipe" ? ["ArrowUp"] : []));
        else if (l.washerReached) {
          const p = l.chamberSim.pos, w = l.chamberWaves;
          const coming = w.heightAt(p.x, p.y + 0.6) > 0.15 || w.heightAt(p.x, p.y) > 0.12;
          if (p.y < -3.5 && !l.chamberSim.surfing) go(l, p.x, CHAMBER.maxY);
          else if (l.chamberSim.surfing || coming) go(l, p.x, CHAMBER.minY);
          else go(l, WASHER.x, 2, 0.5);
        } else if (!l.sock.plugged && l.flood < 0.1) pushSockIn(l);
        else if (l.flood < PIPES.floodTop - 0.1) go(l, WASHER.x, 2, 0.3);
        else go(l, WASHER.x, CHAMBER.maxY);
      } else if (phase === "out") {
        // Wait for the plug to give way, then ride the outfall out to the garden stream
        if (l.finished) next();
        else if (m === "chamber") { if (l.sock.plugged) go(l, 33, 0, 0.3); else go(l, CHAMBER.maxX, OUTFALL.y); }
        else hold(l, ...(m === "pipe" ? ["ArrowUp"] : []));
      }
      l.step(DT);
    }
    expect(phase).toBe("done");
    expect(l.goals().filter((g) => !g.done).map((g) => g.label)).toEqual([]);
    expect(l.found.size).toBe(2);
    expect(l.found.size + 2).toBe(LOST.length);
    expect(l.t, "about two minutes of play").toBeLessThan(180);
    expect(GOALS.length).toBe(10);
  });
});

describe("pipes play-through: the loose sock", () => {
  const c = CHAMBER, pad = 0.55;
  const spots: [string, number, number][] = [
    ["the south-west corner", c.minX + pad, c.minY + pad], ["the north-west corner", c.minX + pad, c.maxY - pad],
    ["the south-east corner", c.maxX - pad, c.minY + pad], ["the west wall", c.minX + pad, 0],
    ["the south wall", 30, c.minY + pad], ["the north wall", 35, c.maxY - pad],
  ];

  it.each(spots)("left in %s, it drifts back out into open water", (_, x, y) => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", 33, 0);
    l.sock.pos.set(x, y);
    for (let i = 0; i < 4 * 60; i++) l.step(DT);
    const s = l.sock.pos;
    // Far enough off every wall for the duck (which keeps EDGE_PAD from them) to get round behind it
    expect(Math.min(s.x - c.minX, c.maxX - s.x, s.y - c.minY, c.maxY - s.y)).toBeGreaterThan(1.1);
  });

  it.each(spots)("shoved into %s, the duck can still get it into the outfall", (_, x, y) => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", 33, 0);
    l.sock.pos.set(x, y);
    // (a player can't get behind a sock tucked into a western corner, so waits for it to drift out first)
    const tucked = () => l.sock.pos.x < c.minX + 1.1 && Math.min(l.sock.pos.y - c.minY, c.maxY - l.sock.pos.y) < 1.1;
    for (let i = 0; i < 60 * 60 && !l.sock.plugged; i++) { if (tucked()) go(l, 33, 0, 0.3); else pushSockIn(l); l.step(DT); }
    expect(l.sock.plugged).toBe(true);
  });

  it("still plugs the outfall when pushed along the east wall into its mouth", () => {
    const l = new PipesLevel(FORWARD);
    l.place("chamber", c.maxX - 1, -3.5);
    l.sock.pos.set(c.maxX - pad, -2.5);
    for (let i = 0; i < 20 * 60 && !l.sock.plugged; i++) { go(l, c.maxX - 0.9, OUTFALL.y + 1); l.step(DT); }
    expect(l.sock.plugged).toBe(true);
  });
});

describe("pipes play-through: random play", () => {
  /** Random keys, stick, squeaks and trips across the chamber, mixed with a player's intents (plug the outfall, go up a side pipe). */
  function randomPlayer(l: PipesLevel, r: () => number) {
    let left = 0, act = () => {};
    return () => {
      if (l.finished && r() < 0.01) l.rideAgain();
      if ((left -= DT) <= 0) {
        left = 0.2 + r() * 3;
        hold(l);
        const k = r();
        if (k < 0.12) { act = () => { if (l.mode === "chamber" && !l.sock.plugged) pushSockIn(l); }; left = 5 + r() * 20; }
        else if (k < 0.22) {
          const [tx, ty] = [[KITCHEN.x, c().maxY], [GUTTER.x, c().minY], [WASHER.x, c().maxY]][Math.floor(r() * 3)];
          act = () => { if (l.mode === "chamber") go(l, tx, ty); else if (l.mode === "ledge") hopOff(l); else hold(l, "ArrowUp"); };
          left = 5 + r() * 25;
        } else if (k < 0.4) {
          const tx = c().minX + r() * 12, ty = c().minY + r() * 10, strength = 0.3 + r() * 0.7;
          act = () => { if (l.mode === "chamber") go(l, tx, ty, strength); };
          left = 1 + r() * 6;
        } else if (k < 0.62) { const keys = ARROWS.filter(() => r() < 0.4); act = () => hold(l, ...keys); }
        else if (k < 0.8) { const a = r() * 2 * Math.PI, m = r(); act = () => l.setStick(Math.cos(a) * m, Math.sin(a) * m); }
        else if (k < 0.85) { l.keyDown("Space"); l.keyUp("Space"); act = () => {}; }
        else act = () => {};
      }
      act();
    };
  }
  const c = () => CHAMBER;

  /** From wherever the duck is, head for the garden stream: paddle down pipes, hop off the ledge, ram a plugged outfall, paddle out. */
  function escape(l: PipesLevel, ram: { on: boolean }) {
    const m = l.mode, p = l.chamberSim.pos;
    if (m === "ledge") return hopOff(l);
    if (m === "pipe") return hold(l, l.facing > 0 ? "ArrowUp" : "ArrowDown");
    if (m !== "chamber") return hold(l);
    if (!l.sock.plugged) return go(l, CHAMBER.maxX, OUTFALL.y);
    if (p.x > CHAMBER.maxX - 1) ram.on = false;
    else if (p.x < CHAMBER.maxX - 4) ram.on = true;
    go(l, ram.on ? CHAMBER.maxX : CHAMBER.minX, OUTFALL.y);
  }

  it.each([1, 2, 3])("seed %i: three minutes of it never breaks the level, and the duck can always get out", (seed) => {
    const l = new PipesLevel(FORWARD), r = rng(seed), play = randomPlayer(l, r);
    let modeSince = 0, lastMode = l.mode, pinned = 0, escapeAt = 40 + r() * 40, escaping = -1;
    const ram = { on: true };
    for (let i = 0; i < 180 * 60; i++) {
      if (escaping >= 0) {
        escape(l, ram);
        if (l.mode === "daylight") { escaping = -1; escapeAt = l.t + 40 + r() * 60; }
        else expect(l.t - escaping, `got out to the garden from where it was at ${escaping.toFixed(1)} s`).toBeLessThan(120);
      } else if (l.t > escapeAt && l.mode === "chamber") escaping = l.t;
      else play();
      l.step(DT);
      const s = l.state();
      for (const [k, v] of Object.entries(s)) if (typeof v === "number") expect(Number.isFinite(v), k).toBe(true);
      if (l.mode !== lastMode) { lastMode = l.mode; modeSince = l.t; }
      const inMode = l.t - modeSince;
      if (l.mode === "pipe") { expect(l.s).toBeGreaterThanOrEqual(0); expect(l.s).toBeLessThanOrEqual(l.current.length); }
      if (l.mode === "chamber") {
        const p = l.chamberSim.pos;
        expect(p.x >= CHAMBER.minX && p.x <= CHAMBER.maxX && p.y >= CHAMBER.minY && p.y <= CHAMBER.maxY, "on the chamber's water").toBe(true);
      }
      if (l.mode === "air" || l.mode === "fall") expect(inMode, `${l.mode} never lands`).toBeLessThan(5);
      if (l.mode === "ledge") expect(l.chamberWaterZ(l.air.pos.x, l.air.pos.y)).toBeLessThan(LEDGE.z + 0.05);
      if (l.mode === "daylight" && l.garden.afloat) expect(l.garden.pos.x >= STREAM.fromX && l.garden.pos.x <= STREAM.toX, "between the banks").toBe(true);
      // The sock never sits against a wall for long (only in the outfall's mouth)
      const sp = l.sock.pos;
      const atWall = !l.sock.plugged && Math.min(sp.x - CHAMBER.minX, CHAMBER.maxX - sp.x, sp.y - CHAMBER.minY, CHAMBER.maxY - sp.y) < 0.6;
      pinned = atWall ? pinned + DT : 0;
      expect(pinned, `sock stuck against a wall at ${sp.x.toFixed(2)}, ${sp.y.toFixed(2)}`).toBeLessThan(20);
    }
  });
});
