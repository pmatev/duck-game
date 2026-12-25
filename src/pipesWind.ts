/**
 * The long pipe (level 2): after the U-bend the bath's waste pipe runs into a winding pipe that is made up
 * as the duck rides it, a piece at a time. It keeps turning left and right, rolling gently up and down, until
 * the duck has caught enough lost buttons; then it finds its way home to the chute that dives down to the spiral.
 *
 * The pipe runs on a flat grid of cells (WIND.cell units apart) above the rest of the level, north of the bath
 * pipe. It never runs into itself: cells of pieces still drawn are taken, and a turn is only made into open space
 * with room to carry on. Pieces join halfway between two cells, on a straight, so the pipe flows smoothly from one
 * piece into the next.
 *
 * Plain code (no drawing), so unit tests can inspect it. Positions are Blender axes (x, y ground, z up), in units of 10 cm.
 */

import { seeded } from "./pipesLight";
import type { Button, Pipe, PipeSpec } from "./pipes";

export { seeded as seededRand } from "./pipesLight";

type V3 = [number, number, number];

export const WIND = {
  /** Grid spacing (units), and where cell (0, 0) is: just north of the bath pipe's end, where the long pipe starts. */
  cell: 6,
  originX: 8,
  originY: 6,
  /** The long pipe's height (centre line), and how far each cell rolls above or below it (units). */
  z: 26,
  roll: 0.5,
  /** The cells it may use: i east, j north. */
  minI: -4,
  maxI: 6,
  minJ: 0,
  maxJ: 7,
  /** Its water speed on the level (units/s), and on the way home once the buttons are caught (a rush to the spiral). */
  flow: 2.6,
  homeFlow: 5,
  /** Each piece of the wander ends within this many open cells of the way out, if one of nearTries goes at making it does. */
  near: 3,
  nearTries: 12,
  /** Cells in a piece (one more, sometimes). Short, as the piece ahead is always ridden before the pipe can turn for home. */
  pieceCells: 2,
  /**
   * The piece after the next isn't drawn yet, so the next one's end is open: it must be hidden round a bend. A piece
   * whose end could be seen gets more cells, up to maxCells. Seen from up to sightBack units before the piece, by any
   * straight line that keeps within sightRadius of the pipe's centre line (the pipe's own radius).
   */
  maxCells: 5,
  sightBack: 16,
  sightRadius: 1.75,
  /** Chance of going straight on at a cell (never twice running: it keeps turning). */
  straight: 0.3,
  /** A turn needs at least this many open cells reachable beyond it, so the pipe never boxes itself in. */
  room: 20,
  /**
   * Lost buttons: how many to catch, the chance a piece has one (after buttonDry pieces without, one always does),
   * where along it (share of its length), and how far up the wall (degrees; outside of a bend, any side on a straight).
   */
  need: 5,
  buttonChance: 0.25,
  buttonDry: 3,
  buttonFrom: 0.25,
  buttonTo: 0.8,
  buttonAngle: 40,
  /**
   * Every other button is one to steer for: `steerGap` degrees round the wall from where the water would carry a duck
   * that only paddles (it touches a button within about 55), between steerFrom and steerTo up the other wall.
   */
  steerGap: 75,
  steerFrom: 35,
  steerTo: 70,
  /** A button's size (its radius, units: big storybook buttons), and how far its middle floats in from the resting water. */
  buttonRadius: 0.55,
  buttonFloat: 0.44,
  /**
   * Catching one: how near the duck's middle must come to the button's, across the pipe (their half-widths, 0.42 + 0.55,
   * and a whisker) and along it; and how far in from the water the duck's middle is.
   */
  catchAcross: 1,
  catchAlong: 0.7,
  duckMiddle: 0.35,
} as const;

export interface Cell { i: number; j: number; z: number }

/** The gate: the cell the pipe goes home through, heading south into the chute (cell 1,1, entered from 1,2). */
export const GATE = { i: 1, j: 1 };
/** Where a cell is (Blender xyz). */
export function cellAt(c: Cell): V3 { return [WIND.originX + c.i * WIND.cell, WIND.originY + c.j * WIND.cell, c.z]; }

/** The chute: from halfway out of the gate, heading south under the bath pipe, in a dive down to the bottom of the spiral. */
export function chutePoints(spiralStart: V3): V3[] {
  const [gx, gy] = cellAt({ ...GATE, z: 0 }), z = WIND.z, [x, y, bottom] = spiralStart;
  return [[gx, gy - WIND.cell / 2, z], [gx, gy - 5.5, z - 0.4], [gx, gy - 8, z - 1.8], [x, y + 9, z - 5.2], [x, y + 5, bottom + 2.4], [x, y + 2.2, bottom + 0.15], spiralStart];
}

/** Where the long pipe starts: halfway between cell (0, -1), just under the bath pipe's end, and cell (0, 0). */
export function windStart(): V3 {
  const [x, y] = cellAt({ i: 0, j: 0, z: 0 });
  return [x, y - WIND.cell / 2, WIND.z + 0.1];
}

/** Which way a pipe heads where it meets another: along the grid way `d`, rising `rise` units per unit. */
function heading(d: readonly [number, number], rise = 0): V3 { return [d[0], d[1], rise]; }
/** How the long pipe sets off, from the bath pipe's end: north, dropping to its first cell. */
export const WIND_START = heading([0, 1], -0.2 / WIND.cell);

const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export interface WindPiece {
  points: V3[];
  /** Which way it heads at its start and end: the same as the pieces it joins, so they meet exactly in line. */
  heads: [V3, V3];
  /** The last piece: it ends at the chute. */
  final: boolean;
  /** Index (in `cells`) of its first cell. */
  first: number;
}

export class WindRoute {
  readonly cells: Cell[] = [{ i: 0, j: 0, z: WIND.z }];
  /** Index of the next piece's first cell; cells before `free` are free again (their pieces are no longer drawn). */
  private next = 0;
  private free = 0;
  /** Indices of the first cell of the piece being made (or last made), and of the cell the piece before it opens from. */
  private at = 0;
  private before = 0;
  private planned: Cell[] = [];
  private straights = 0;

  constructor(private readonly rand: () => number) {}

  /** Take back the last piece made (starting at cell `first`), to make it again another way (heading home). */
  unmake(first: number) {
    this.cells.length = first + 1;
    this.next = this.at = first;
    this.planned = [];
    this.straights = 0;
  }

  /** Cells before index `first` may be used again. */
  forget(first: number) { this.free = Math.max(this.free, first); }

  private taken(i: number, j: number, free = this.free) {
    for (let k = free; k < this.cells.length; k++) if (this.cells[k].i === i && this.cells[k].j === j) return true;
    return false;
  }
  /** Off the grid, or the gate and the chute below it (only the way home goes through the gate). */
  private shut(i: number, j: number, home = false) {
    if (i < WIND.minI || i > WIND.maxI || j < WIND.minJ || j > WIND.maxJ) return true;
    if (i === GATE.i && j < GATE.j) return true;
    return i === GATE.i && j === GATE.j && !home;
  }
  private open(i: number, j: number, free = this.free) { return !this.shut(i, j) && !this.taken(i, j, free); }

  /** Open cells reachable from (i, j), counted up to `limit`. */
  private room(i: number, j: number, limit: number) {
    const seen = new Set([`${i},${j}`]);
    const queue = [[i, j]];
    while (queue.length && seen.size < limit) {
      const [a, b] = queue.shift()!;
      for (const [di, dj] of DIRS) {
        const key = `${a + di},${b + dj}`;
        if (seen.has(key) || !this.open(a + di, b + dj)) continue;
        seen.add(key);
        queue.push([a + di, b + dj]);
      }
    }
    return seen.size;
  }

  private roll() { return WIND.z + WIND.roll * (2 * this.rand() - 1); }

  /** The next cell of a wander: a turn (or now and then straight on) into open space. */
  private wander(tries = 0): Cell {
    const head = this.cells[this.cells.length - 1], prev = this.cells.length > 1 ? this.cells[this.cells.length - 2] : { i: 0, j: -1 };
    const di = head.i - prev.i, dj = head.j - prev.j;
    const ways = [
      { d: [di, dj], w: this.straights > 0 ? 0 : WIND.straight },
      { d: [-dj, di], w: (1 - WIND.straight) / 2 },
      { d: [dj, -di], w: (1 - WIND.straight) / 2 },
    ].filter(({ d }) => this.open(head.i + d[0], head.j + d[1]));
    // Somewhere with room to carry on, if there is one; straight on is only refused when a turn will do
    const roomy = ways.filter(({ d }) => this.room(head.i + d[0], head.j + d[1], WIND.room) >= WIND.room);
    let pick = roomy.length ? roomy : ways;
    if (pick.every((p) => p.w === 0)) pick = pick.map((p) => ({ ...p, w: 1 }));
    let r = this.rand() * pick.reduce((t, p) => t + p.w, 0), way = pick[0];
    for (const p of pick) { if ((r -= p.w) <= 0) { way = p; break; } }
    if (!way) {
      // Boxed in (the room check should stop that): forget all but the last few cells and try again
      if (tries > 1) throw new Error("long pipe: boxed in");
      this.free = Math.max(this.free, this.cells.length - (tries ? 1 : 3));
      return this.wander(tries + 1);
    }
    this.straights = way.d[0] === di && way.d[1] === dj ? this.straights + 1 : 0;
    return { i: head.i + way.d[0], j: head.j + way.d[1], z: this.roll() };
  }

  /**
   * The shortest run of open cells from (i, j), not counting it, to the cell above the gate (none: it's cut off).
   * Cells before index `free` count as open.
   */
  private pathHome(i: number, j: number, free = this.free): [number, number][] | undefined {
    const start = `${i},${j}`, goal = `${GATE.i},${GATE.j + 1}`;
    const from = new Map<string, string | null>([[start, null]]);
    const queue = [[i, j]];
    while (queue.length && !from.has(goal)) {
      const [a, b] = queue.shift()!;
      for (const [di, dj] of DIRS) {
        const key = `${a + di},${b + dj}`;
        if (from.has(key) || !this.open(a + di, b + dj, free)) continue;
        from.set(key, `${a},${b}`);
        queue.push([a + di, b + dj]);
      }
    }
    if (!from.has(goal)) return undefined;
    const path: [number, number][] = [];
    for (let k = goal; k !== start; k = from.get(k)!) path.unshift(k.split(",").map(Number) as [number, number]);
    return path;
  }

  /** Plan the way home: the shortest run of open cells from the head to the cell above the gate, then the gate. */
  private plan() {
    const head = this.cells[this.cells.length - 1];
    const path = this.pathHome(head.i, head.j)?.map(([i, j]): Cell => ({ i, j, z: this.roll() }));
    if (!path) return;
    if (path.length) path[path.length - 1].z = WIND.z; // (empty if the head is already just above the gate)
    path.push({ ...GATE, z: WIND.z });
    this.planned = path;
  }

  /**
   * Wander on until cell `end` is decided. Of a few tries, take the first that leaves a short way out from there
   * (else the one that leaves the shortest), once the pieces older than the last are gone. So the ride home is short
   * whenever the last button is caught. Ways that hide the piece's open end come first (see openEnded).
   */
  private wanderTo(end: number) {
    const from = this.cells.length, straights = this.straights;
    let best: { cells: Cell[]; straights: number; out: number } | undefined;
    for (let t = 0; t < WIND.nearTries && !(best && best.out <= WIND.near); t++) {
      this.cells.length = from;
      this.straights = straights;
      while (this.cells.length <= end) this.cells.push(this.wander());
      const last = this.cells[end], home = this.pathHome(last.i, last.j, this.before)?.length ?? 100;
      if (best && home >= best.out) continue;
      const out = home + (this.openEnded(end) ? 1000 : 0);
      if (!best || out < best.out) best = { cells: this.cells.slice(from), straights: this.straights, out };
    }
    if (!best) return;
    this.cells.splice(from, this.cells.length, ...best.cells);
    this.straights = best.straights;
  }

  /** Whether the open end of the piece being made, if it ran up to (not including) cell `end`, could be seen by a duck in the piece before. */
  private openEnded(end: number) {
    const from = Math.max(0, this.at - 4);
    const run = [from > 0 ? this.cells[from - 1] : { i: 0, j: -1, z: WIND.z + 0.2 }, ...this.cells.slice(from, end + 1)];
    return seesEnd(trace(run), trace(run.slice(this.at - from)));
  }

  private isGate(c: Cell) { return c.i === GATE.i && c.j === GATE.j; }

  /** Decide the cells up to `end`: along the way home if it's planned (no further than the gate), wandering otherwise. */
  private decide(end: number) {
    if (this.planned.length) while (this.planned.length && this.cells.length <= end) this.cells.push(this.planned.shift()!);
    else if (!this.isGate(this.cells[this.cells.length - 1])) this.wanderTo(end);
  }

  /** Make the next piece. `home`: the buttons are all caught, so head for the gate. */
  piece(home: boolean): WindPiece {
    const a = this.next;
    if (a !== this.at) { this.before = Math.max(0, this.at - 1); this.at = a; }
    if (home && !this.planned.length && !this.cells.slice(a).some((c) => this.isGate(c))) this.plan();
    let n = WIND.pieceCells + (this.rand() < 0.5 ? 1 : 0);
    // Cells a .. a+n-1 make the piece; cell a+n is decided too, so the piece knows which way it leaves
    this.decide(a + n);
    while (n < WIND.maxCells && this.cells.length > a + n && !this.isGate(this.cells[a + n - 1]) && this.openEnded(a + n)) this.decide(a + ++n);
    let b = a + n - 1;
    for (let k = a; k <= Math.min(b, this.cells.length - 1); k++) if (this.isGate(this.cells[k])) { b = k; break; }
    const final = this.isGate(this.cells[b]);
    const before = a > 0 ? this.cells[a - 1] : { i: 0, j: -1, z: WIND.z + 0.2 };
    const after = final ? { i: GATE.i, j: GATE.j - 1, z: WIND.z } : this.cells[b + 1];
    const points = trace([before, ...this.cells.slice(a, b + 1), after]);
    this.next = b + 1;
    const over = (p: { i: number; j: number; z: number }, q: { i: number; j: number; z: number }) => heading([q.i - p.i, q.j - p.j], (q.z - p.z) / WIND.cell);
    return { points, heads: [over(before, this.cells[a]), over(this.cells[b], after)], final, first: a };
  }
}

/**
 * A piece's centre line through `run` (the cell before it, its cells, the cell after it): from halfway into its first
 * cell to halfway out of its last. Straight on through a cell is a point at its centre; a turn is a quarter circle
 * from edge to edge (radius half a cell), so every bend is as gentle as the grid allows.
 */
export function trace(run: Cell[]): V3[] {
  const h = WIND.cell / 2;
  const points: V3[] = [];
  const add = (p: V3) => {
    const last = points[points.length - 1];
    if (!last || Math.hypot(last[0] - p[0], last[1] - p[1], last[2] - p[2]) > 1e-6) points.push(p);
  };
  for (let k = 1; k < run.length - 1; k++) {
    const prev = run[k - 1], c = run[k], next = run[k + 1];
    const [x, y, z] = cellAt(c);
    const d1 = [c.i - prev.i, c.j - prev.j], d2 = [next.i - c.i, next.j - c.j];
    const zIn = (prev.z + c.z) / 2, zOut = (c.z + next.z) / 2;
    const entry: V3 = [x - d1[0] * h, y - d1[1] * h, zIn];
    add(entry);
    if (d1[0] === d2[0] && d1[1] === d2[1]) add([x, y, z]);
    else {
      // The arc's centre is the corner's inside; it swings from the entry (back along d1) to the exit (on along d2)
      const cx = entry[0] + d2[0] * h, cy = entry[1] + d2[1] * h;
      // (with points just after the entry and just before the exit, so the curve leaves and joins the straights true)
      for (const u of [0.06, 0.25, 0.5, 0.75, 0.94]) {
        const t = u * (Math.PI / 2);
        add([cx - d2[0] * h * Math.cos(t) + d1[0] * h * Math.sin(t), cy - d2[1] * h * Math.cos(t) + d1[1] * h * Math.sin(t), zIn + (zOut - zIn) * u]);
      }
    }
    add([x + d2[0] * h, y + d2[1] * h, zOut]);
  }
  return points;
}

/**
 * Whether the end of `line` (a centre line) can be seen from inside the pipe: a straight line to the middle of the
 * opening, or near its rim, from a point WIND.sightBack or less before the last piece (`piece`) that never leaves the pipe.
 */
export function seesEnd(line: V3[], piece: V3[]): boolean {
  const gap = (p: V3, q: V3) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const between = (p: V3, q: V3, f: number): V3 => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f];
  // The centre line filled in, about every half unit
  const pts: V3[] = [line[0]];
  for (let k = 1; k < line.length; k++) {
    const steps = Math.ceil(gap(line[k - 1], line[k]) / 0.5);
    for (let u = 1; u <= steps; u++) pts.push(between(line[k - 1], line[k], u / steps));
  }
  // (starting from the centre line point that was near enough last time, as the next step along a line is close by)
  let near = 0;
  const inside = (p: V3) => {
    for (let k = 0; k < pts.length; k++) {
      const n = near + (k % 2 ? (k + 1) >> 1 : -(k >> 1));
      const q = pts[((n % pts.length) + pts.length) % pts.length];
      const x = p[0] - q[0], y = p[1] - q[1], z = p[2] - q[2];
      if (x * x + y * y + z * z < WIND.sightRadius ** 2) { near = n; return true; }
    }
    return false;
  };
  const end = pts[pts.length - 1], last = pts[pts.length - 2], d = gap(last, end);
  const side: V3 = [(end[1] - last[1]) / d, (last[0] - end[0]) / d, 0];
  const targets = [0, 1.2, -1.2].map((x): V3 => [end[0] + side[0] * x, end[1] + side[1] * x, end[2]]);
  let ahead = 0;
  for (let k = 1; k < piece.length; k++) ahead += gap(piece[k - 1], piece[k]);
  let back = 0;
  for (let k = pts.length - 2; k >= 0 && back < ahead + WIND.sightBack; k--) {
    back += gap(pts[k], pts[k + 1]);
    if (back < ahead) continue;
    for (const t of targets) {
      const steps = Math.ceil(gap(pts[k], t) / 0.5);
      let clear = true;
      for (let u = 1; u < steps && clear; u++) clear = inside(between(pts[k], t, u / steps));
      if (clear) return true;
    }
  }
  return false;
}

/** Where a piece's button lies: distance along it and degrees up the wall (the outside of a bend there, if it bends). */
export function buttonSpot(rand: () => number, length: number, bendAt: (s: number) => number): { s: number; angle: number } {
  const s = length * (WIND.buttonFrom + (WIND.buttonTo - WIND.buttonFrom) * rand());
  const bend = bendAt(s);
  const up = WIND.buttonAngle * (0.35 + 0.65 * rand());
  // Bending right throws the duck up the left wall (negative angles), and the other way round
  const side = Math.abs(bend) > 0.05 ? -Math.sign(bend) : rand() < 0.5 ? -1 : 1;
  return { s, angle: Math.round(side * up) };
}

/** Where the water carries a duck that only paddles: degrees up the wall along a piece, and how it leaves the piece. */
export interface Drift { at(s: number): number; end: Lean }
/** How far round the wall a duck is (degrees), and how fast it's moving round it (radians/s). */
export interface Lean { angle: number; vel: number }

/** How far up the wall a button to steer for lies (degrees), where the water would carry the duck to `drift`; `side` if that's the bottom. */
export function steerAngle(drift: number, side: number): number {
  const away = Math.abs(drift) > 5 ? -Math.sign(drift) : side;
  return Math.round(away * Math.min(WIND.steerTo, Math.max(WIND.steerFrom, WIND.steerGap - Math.abs(drift))));
}

/**
 * Whether a duck riding `duckAngle` degrees up the wall touches a button `buttonAngle` degrees up it, as drawn: the
 * distance between their middles across the pipe. `water`: how far the resting water is from the pipe's centre line,
 * `lift`: how far a surge has lifted the duck above it (towards the middle of the pipe).
 */
export function touchesButton(duckAngle: number, buttonAngle: number, water: number, lift: number): boolean {
  const duck = water - lift - WIND.duckMiddle, button = water - WIND.buttonFloat;
  const between = ((duckAngle - buttonAngle) * Math.PI) / 180;
  return duck * duck + button * button - 2 * duck * button * Math.cos(between) <= WIND.catchAcross ** 2;
}

/**
 * The long pipe on one level: its pieces on this ride (indices into the level's `pipes`, oldest first), the lost buttons
 * lying in it, and how many have been caught this ride. It adds its pieces to `pipes` as the duck rides, and puts pieces
 * no longer drawn in `retired` (the view drops their meshes).
 */
export class LongPipe {
  pieces: number[] = [];
  buttons: Button[] = [];
  caught = 0;
  private ride = 0;
  private route?: WindRoute;
  private rand!: () => number;
  /** Each piece's first route step (for giving its cells back). */
  private firsts: number[] = [];
  /** Which piece has the duck reached (index into pieces; -1 before it). */
  private reached = -1;
  private done = false;
  /** How a duck that only paddles leaves the last piece made. */
  private lean: Lean = { angle: 0, vel: 0 };
  /** How many buttons this ride has had so far (every other one is to steer for). */
  private made = 0;

  /** `drift`: where the water carries a duck that only paddles down a pipe it enters leaning so; `need`: buttons to catch before it turns for home (0: straight home); `seed`: its twists and turns. */
  constructor(private readonly pipes: Pipe[], private readonly retired: Set<number>, private readonly make: (spec: PipeSpec) => Pipe,
    private readonly drift: (pipe: Pipe, from: Lean) => Drift,
    readonly need: number, private readonly seed: number) {}

  /** A fresh long pipe for a new ride (the duck in pipe `pipe`): new twists and turns, no buttons caught yet. */
  start(pipe: number) {
    for (const i of this.pieces) this.retired.add(i);
    this.rand = seeded(this.seed * 7919 + this.ride++ * 104729);
    this.route = new WindRoute(this.rand);
    this.pieces = [];
    this.firsts = [];
    this.buttons = [];
    this.lean = { angle: 0, vel: 0 };
    this.made = 0;
    this.caught = 0;
    this.reached = -1;
    this.done = false;
    this.addPiece();
    this.pipes[0].spec.next = this.pipes[this.pieces[0]].spec.name;
    this.ahead(pipe);
  }

  /** Make the long pipe's next piece (the last one leads into the chute), maybe with a button in it. */
  private addPiece() {
    const home = this.caught >= this.need;
    // By the time this piece is drawn only the two before it still are, so the cells of any older ones are free
    // (but for the last, as the older of the two opens at its edge)
    if (this.pieces.length > 2) this.route!.forget(this.firsts[this.pieces.length - 2] - 1);
    const piece = this.route!.piece(home);
    const name = `wind${this.ride}.${this.pieces.length}`;
    const pipe = this.make({ name, kind: "plastic", flow: home ? WIND.homeFlow : WIND.flow, next: piece.final ? "chute" : `wind${this.ride}.${this.pieces.length + 1}`, points: piece.points, heads: piece.heads });
    this.pipes.push(pipe);
    this.pieces.push(this.pipes.length - 1);
    this.firsts.push(piece.first);
    if (piece.final) this.done = true;
    const drift = this.drift(pipe, this.lean);
    this.lean = drift.end;
    // A button in some pieces, and always after WIND.buttonDry without (none once enough are caught)
    const recent = this.pieces.slice(-1 - WIND.buttonDry, -1);
    const due = recent.length === WIND.buttonDry && !this.buttons.some((b) => recent.includes(b.pipe));
    if (!home && !piece.final && (this.rand() < WIND.buttonChance || due)) {
      // Easy ones first and in between, so a duck that can't steer yet still fills up
      const steer = this.made++ % 2 === 1, bendAt = (at: number) => pipe.at(at).bend;
      let { s, angle } = buttonSpot(this.rand, pipe.length, bendAt);
      if (steer) {
        // Where the water carries the duck furthest up one wall, of a few places, so the button is well clear up the other
        for (let i = 0; i < 3; i++) {
          const other = buttonSpot(this.rand, pipe.length, bendAt).s;
          if (Math.abs(drift.at(other)) > Math.abs(drift.at(s))) s = other;
        }
        angle = steerAngle(drift.at(s), Math.sign(angle));
      }
      this.buttons.push({ pipe: this.pipes.length - 1, s, angle, colour: Math.floor(this.rand() * 1000), taken: false });
    }
  }

  /** All the buttons caught (the duck in pipe `pipe`): the piece made but not yet drawn is made again, heading home. */
  turnForHome(pipe: number) {
    const last = this.pieces.length - 1;
    if (this.done || last <= this.reached + 1) return;
    this.retired.add(this.pieces[last]);
    this.route!.unmake(this.firsts[last]);
    this.pieces.pop();
    this.firsts.pop();
    this.buttons = this.buttons.filter((b) => !this.retired.has(b.pipe));
    this.ahead(pipe); // (made again under the same name, so the piece before leads into it)
  }

  /**
   * How much faster than its own flow (which its streaks are drawn at) the current runs in pipe `pipe` (units/s): once the buttons are caught, the pieces
   * already made carry the duck at the way home's speed too, rather than only those made after.
   */
  rush(pipe: number) {
    return this.caught >= this.need && this.pieces.includes(pipe) ? WIND.homeFlow - this.pipes[pipe].spec.flow : 0;
  }

  /**
   * The duck is in pipe `pipe`: keep two pieces made ahead of the one it's in (the view draws a piece once the one after
   * it is made, so the next is always drawn, lit to match where they join), and forget old ones.
   */
  ahead(pipe: number) {
    const k = this.pieces.indexOf(pipe);
    if (k > this.reached) this.reached = k;
    while (!this.done && this.pieces.length < this.reached + 3) this.addPiece();
    // Pieces two behind the duck are out of sight: drop them
    for (let i = 0; i < this.reached - 1; i++) this.retired.add(this.pieces[i]);
  }

  /**
   * Whether the `k`th piece is drawn: from the one behind the duck to the next one ahead. (The one after that may
   * cross a piece the duck has yet to leave behind, so it mustn't show early.)
   */
  showing(k: number) { return k <= this.reached + 1 && !this.retired.has(this.pieces[k]); }

  /** The piece pipe `index` is, counted from the long pipe's start (-1: not in it). */
  piece(index: number) { return this.pieces.indexOf(index); }
}
