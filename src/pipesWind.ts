/**
 * The long pipe (level 2): after the U-bend the bath's waste pipe runs into a winding pipe that is made up
 * as the duck rides it, a piece at a time. It keeps turning left and right, rolling gently up and down, until
 * the duck has caught enough lost buttons; then it finds its way home to the chute that drops into the big drop.
 *
 * The pipe runs on a flat grid of cells (WIND.cell units apart) above the rest of the level, north of the bath
 * pipe. It never runs into itself: cells of pieces still drawn are taken, and a turn is only made into open space
 * with room to carry on. Pieces join halfway between two cells, on a straight, so the pipe flows smoothly from one
 * piece into the next.
 *
 * Plain code (no drawing), so unit tests can inspect it. Positions are Blender axes (x, y ground, z up), in units of 10 cm.
 */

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
  /** Its water speed on the level (units/s), and on the way home once the buttons are caught (a rush to the big drop). */
  flow: 2.6,
  homeFlow: 3.6,
  /** Cells in a piece (one more, sometimes). */
  pieceCells: 3,
  /** Chance of going straight on at a cell (never twice running: it keeps turning). */
  straight: 0.3,
  /** A turn needs at least this many open cells reachable beyond it, so the pipe never boxes itself in. */
  room: 20,
  /**
   * Lost buttons: how many to catch, the chance a piece has one (after two pieces without, one always does),
   * where along it (share of its length), and how far up the wall (degrees; outside of a bend, any side on a straight).
   */
  need: 5,
  buttonChance: 0.45,
  buttonFrom: 0.25,
  buttonTo: 0.8,
  buttonAngle: 40,
} as const;

export interface Cell { i: number; j: number; z: number }

/** The gate: the cell the pipe goes home through, heading south into the chute (cell 1,1, entered from 1,2). */
export const GATE = { i: 1, j: 1 };
/** Where a cell is (Blender xyz). */
export function cellAt(c: Cell): V3 { return [WIND.originX + c.i * WIND.cell, WIND.originY + c.j * WIND.cell, c.z]; }

/** The chute: from halfway out of the gate down to the top of the big drop (helixTop), heading east into it. */
export function chutePoints(helixTop: V3): V3[] {
  const [gx, gy] = cellAt({ ...GATE, z: 0 });
  const z = WIND.z;
  return [[gx, gy - WIND.cell / 2, z], [gx, gy - 5.5, z - 0.3], [gx + 0.4, gy - 7.8, z - 1], [gx + 1.7, gy - 9.4, z - 2.1], helixTop];
}

/** Where the long pipe starts: halfway between cell (0, -1), just under the bath pipe's end, and cell (0, 0). */
export function windStart(): V3 {
  const [x, y] = cellAt({ i: 0, j: 0, z: 0 });
  return [x, y - WIND.cell / 2, WIND.z + 0.1];
}

const DIRS: [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

export interface WindPiece {
  points: V3[];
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
  private planned: Cell[] = [];
  private straights = 0;

  constructor(private readonly rand: () => number) {}

  /** Take back the last piece made (starting at cell `first`), to make it again another way (heading home). */
  unmake(first: number) {
    this.cells.length = first + 1;
    this.next = first;
    this.planned = [];
    this.straights = 0;
  }

  /** Cells before index `first` may be used again. */
  forget(first: number) { this.free = Math.max(this.free, first); }

  private taken(i: number, j: number) {
    for (let k = this.free; k < this.cells.length; k++) if (this.cells[k].i === i && this.cells[k].j === j) return true;
    return false;
  }
  /** Off the grid, or the gate and the chute below it (only the way home goes through the gate). */
  private shut(i: number, j: number, home = false) {
    if (i < WIND.minI || i > WIND.maxI || j < WIND.minJ || j > WIND.maxJ) return true;
    if (i === GATE.i && j < GATE.j) return true;
    return i === GATE.i && j === GATE.j && !home;
  }
  private open(i: number, j: number) { return !this.shut(i, j) && !this.taken(i, j); }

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

  /** The way home: the shortest run of open cells from the head to the cell above the gate, then the gate. */
  private plan() {
    const head = this.cells[this.cells.length - 1];
    const goal = `${GATE.i},${GATE.j + 1}`;
    const from = new Map<string, string | null>([[`${head.i},${head.j}`, null]]);
    const queue = [[head.i, head.j]];
    while (queue.length && !from.has(goal)) {
      const [a, b] = queue.shift()!;
      for (const [di, dj] of DIRS) {
        const key = `${a + di},${b + dj}`;
        if (from.has(key) || !this.open(a + di, b + dj)) continue;
        from.set(key, `${a},${b}`);
        queue.push([a + di, b + dj]);
      }
    }
    if (!from.has(goal)) return;
    const path: Cell[] = [];
    for (let k: string | null = goal; k && k !== `${head.i},${head.j}`; k = from.get(k)!) {
      const [i, j] = k.split(",").map(Number);
      path.unshift({ i, j, z: this.roll() });
    }
    path[path.length - 1].z = WIND.z;
    path.push({ ...GATE, z: WIND.z });
    this.planned = path;
  }

  private isGate(c: Cell) { return c.i === GATE.i && c.j === GATE.j; }

  /** Make the next piece. `home`: the buttons are all caught, so head for the gate. */
  piece(home: boolean): WindPiece {
    const a = this.next;
    if (home && !this.planned.length && !this.cells.slice(a).some((c) => this.isGate(c))) this.plan();
    const n = WIND.pieceCells + (this.rand() < 0.5 ? 1 : 0);
    // Cells a .. a+n-1 make the piece; cell a+n is decided too, so the piece knows which way it leaves
    while (this.cells.length <= a + n && !this.isGate(this.cells[this.cells.length - 1])) {
      this.cells.push(this.planned.length ? this.planned.shift()! : this.wander());
    }
    let b = a + n - 1;
    for (let k = a; k <= Math.min(b, this.cells.length - 1); k++) if (this.isGate(this.cells[k])) { b = k; break; }
    const final = this.isGate(this.cells[b]);
    const before = a > 0 ? this.cells[a - 1] : { i: 0, j: -1, z: WIND.z + 0.2 };
    const after = final ? { i: GATE.i, j: GATE.j - 1, z: WIND.z } : this.cells[b + 1];
    const points = trace([before, ...this.cells.slice(a, b + 1), after]);
    this.next = b + 1;
    return { points, final, first: a };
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

/** Where a piece's button lies: distance along it and degrees up the wall (the outside of a bend there, if it bends). */
export function buttonSpot(rand: () => number, length: number, bendAt: (s: number) => number): { s: number; angle: number } {
  const s = length * (WIND.buttonFrom + (WIND.buttonTo - WIND.buttonFrom) * rand());
  const bend = bendAt(s);
  const up = WIND.buttonAngle * (0.35 + 0.65 * rand());
  // Bending right throws the duck up the left wall (negative angles), and the other way round
  const side = Math.abs(bend) > 0.05 ? -Math.sign(bend) : rand() < 0.5 ? -1 : 1;
  return { s, angle: Math.round(side * up) };
}
