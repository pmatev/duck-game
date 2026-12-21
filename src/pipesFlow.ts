/**
 * The pipes' flowing water maths (?level=pipes and ?level=hub): its tuning (FLOW), and the plain functions that
 * decide where the water goes and how it looks: the flow phase that moves the streaks, banking in bends and at joints,
 * white water and surge foam, the pool's drift, the shape of each pipe's water sheet and its lips, and the falls' arcs.
 * No rendering here, so unit tests can check it; src/pipesWater.ts draws the water from it. Positions are Blender xy
 * unless named otherwise.
 */
import * as THREE from "three";
import { CHAMBER, OUTFALL, PIPES, radiusOf, type Pipe, type Surge } from "./pipes";

export const FLOW = {
  /** Points across a pipe's water sheet, how far up each wall it reaches (degrees from the bottom), and rows (units apart). */
  across: 13,
  sheet: 72,
  /** How far below the gameplay's water line the drawn surface lies (units). */
  sheetDrop: 0.05,
  /**
   * The lip: where each edge of a pipe's water curls out to meet the wall, so the water always joins the pipe and
   * you never see under it. Columns per side; how far round the wall it climbs past the sheet, in radians per unit
   * of water depth (so a surge, being deeper, wraps further up the walls), at most lipMax degrees from the water's
   * bottom; how far into the wall it tucks (units); and how wide its foam line is, across (units).
   */
  lip: 5,
  lipClimb: 0.25,
  lipMax: 100,
  lipInto: 0.06,
  lipAcross: 0.35,
  /** The water seen from underneath: its tint (times the lit colour), how much of the top's pattern and foam shows through, and its opacity. */
  underTint: [0.5, 0.74, 0.8],
  underShow: 0.35,
  underAlpha: 0.9,
  rowEvery: 0.4,
  /** Streak pattern: the speed (units/s) at which a streak is its "natural" length; faster water stretches them. */
  refSpeed: 2,
  /** Banking: share of the duck's resting angle in a bend the water takes, and the most it ever tilts (degrees). */
  bank: 1,
  bankMax: 32,
  /** Where two pipes join, how far back from the joint (units) each eases its banking to meet the other's. */
  joinBlend: 1.6,
  /** Rapids: water speed (units/s) where white water starts, and where it is at its frothiest. */
  rapidsFrom: 3.2,
  rapidsFull: 6.5,
  /** Surge foam: how white a surge's front is per unit of height, and how far behind the front the foam trails (share of its length). */
  surgeFoam: 1.4,
  surgeTrail: 0.6,
  /** Falls: rows down a fall, how far it falls before it's hidden in the pool, the lowest a mouth must be above the water to pour. */
  fallRows: 18,
  fallMinDrop: 0.35,
  /** Pool drift: speed out of a fall (units/s), how far it spreads, and the drift towards the outfall's mouth. */
  spreadSpeed: 0.9,
  spreadReach: 5,
  drainSpeed: 0.45,
  /** Churn round a fall's landing: radius (units) per unit of the fall's width. */
  churn: 0.5,
  /** Foam colour. */
  foam: "#F4FFFD",
  /** Live ripples: cell size (units; sets how fast ripples travel, about 0.045 x 60 x 0.7 = 1.9 units/s through the water). */
  rippleCell: 0.045,
  /**
   * Ripples, foam trail and soap foam on the pipes' water drift downstream at this share of the water's speed.
   * Less than 1, so a duck drifting with the water still outruns its ripples and leaves a V wake.
   */
  trailDrift: 0.5,
  foamDrift: 0.6,
  /** How strongly the ripples' slopes catch the light, and the duck's foam trail threshold (as in the bath). */
  rippleLight: 9,
  /** Soap foam: puffs in the chamber, and per unit of pipe (at most pipeFoamMax). Share of them that are bubbles. */
  chamberFoam: 46,
  pipeFoam: 1.1,
  pipeFoamMax: 50,
  bubbles: 0.4,
};

/**
 * How far the water has flowed by each point along a pipe, in seconds (the flow phase): ∫ ds / water.
 * Streaks drawn at a fixed phase minus the time move at the water's own speed, stretched where it runs fast.
 */
export function flowPhase(speeds: number[], step: number): number[] {
  const out = [0];
  for (let i = 1; i < speeds.length; i++) out.push(out[i - 1] + step / Math.max(0.2, 0.5 * (speeds[i - 1] + speeds[i])));
  return out;
}

/**
 * How far round the pipe the water's centre sits in a bend (degrees, + = up the right wall): the angle where
 * a duck drifting at the water's speed settles, the bend's throw balanced by the wall's pull.
 */
export function bankAngle(bend: number, water: number): number {
  const deg = THREE.MathUtils.radToDeg(Math.atan2(-water * water * bend, PIPES.wallGravity)) * FLOW.bank;
  return THREE.MathUtils.clamp(deg, -FLOW.bankMax, FLOW.bankMax);
}

/**
 * A pipe's banking down its rows (radians), rolled smoothly into the banking where it joins the pipes before and after
 * (`startTo`, `endTo`; undefined where nothing joins), then smoothed, so the water never steps at a joint.
 */
export function joinBanks(raw: number[], startTo?: number, endTo?: number, rowEvery = FLOW.rowEvery): number[] {
  const out = raw.slice(), n = out.length, reach = Math.max(1, Math.round(FLOW.joinBlend / rowEvery));
  for (let r = 0; r < n; r++) {
    const fromStart = r, fromEnd = n - 1 - r;
    if (startTo !== undefined && fromStart < reach) out[r] = THREE.MathUtils.lerp(startTo, out[r], THREE.MathUtils.smoothstep(fromStart / reach, 0, 1));
    if (endTo !== undefined && fromEnd < reach) out[r] = THREE.MathUtils.lerp(endTo, out[r], THREE.MathUtils.smoothstep(fromEnd / reach, 0, 1));
  }
  for (let pass = 0; pass < 3; pass++) for (let r = 1; r < n - 1; r++) out[r] = (out[r - 1] + 2 * out[r] + out[r + 1]) / 4;
  return out;
}

/** White water from speed alone (0..1): calm along the flat, frothing down the big drop. */
export function rapids(water: number): number {
  return THREE.MathUtils.smoothstep(water, FLOW.rapidsFrom, FLOW.rapidsFull);
}

/**
 * How white the water is at `s` along pipe `pipe` from the surges passing (0..1): a cap at each front, trailing off behind.
 * `behind` says how far behind a surge's front that point is (NaN if the surge isn't on its way): PipesLevel.behindFront.
 */
export function surgeFoam(surges: readonly Surge[], pipe: number, s: number, behind = (g: Surge) => (g.pipe === pipe ? g.front - s : NaN)): number {
  let f = 0;
  for (const g of surges) {
    const d = behind(g); // how far behind the front (units)
    if (!(d >= -0.3 && d <= g.length)) continue;
    const cap = THREE.MathUtils.smoothstep(d, -0.3, 0.05) * (1 - THREE.MathUtils.smoothstep(d, 0.4, 1.3));
    const trail = d > 0 ? FLOW.surgeTrail * (1 - d / g.length) : 0;
    f = Math.max(f, Math.min(1, g.height * FLOW.surgeFoam) * Math.max(cap, trail));
  }
  return f;
}

/** Where a fall lands on the chamber's water, how wide it is, and whether it is pouring now. */
export interface FallSpot { x: number; y: number; width: number; on: boolean }

/**
 * The pool's drift at (x, y) (units/s, Blender xy): out from each pouring fall, and towards the outfall's mouth
 * unless the sock plugs it.
 */
export function poolFlow(x: number, y: number, falls: readonly FallSpot[], draining: boolean, out = new THREE.Vector2()): THREE.Vector2 {
  out.set(0, 0);
  for (const f of falls) {
    if (!f.on) continue;
    const dx = x - f.x, dy = y - f.y, d = Math.hypot(dx, dy);
    if (d < 1e-3 || d > FLOW.spreadReach) continue;
    const k = FLOW.spreadSpeed * (1 - d / FLOW.spreadReach) * Math.min(1, d / 0.8);
    out.x += (dx / d) * k;
    out.y += (dy / d) * k;
  }
  if (draining) {
    const mx = CHAMBER.maxX + 0.5, my = OUTFALL.y;
    const dx = mx - x, dy = my - y, d = Math.hypot(dx, dy);
    // Gentle everywhere, quicker as it nears the mouth
    const k = FLOW.drainSpeed * (0.5 + 1.5 * (1 - THREE.MathUtils.smoothstep(d, 1, 6)));
    out.x += (dx / Math.max(d, 1e-3)) * k;
    out.y += (dy / Math.max(d, 1e-3)) * k;
  }
  return out;
}

/** How far the water's surface lies from a pipe's centre line (units): its radius less the water's depth. */
export function waterRadius(pipe: Pipe) { return radiusOf(pipe.spec) - PIPES.depth; }
/** Half the width of a pipe's water sheet, measured round the wall (units). */
export function sheetHalf(pipe: Pipe) { return waterRadius(pipe) * THREE.MathUtils.degToRad(FLOW.sheet); }

/** Columns across a pipe's water: the sheet and a lip each side. */
export const SHEET_COLUMNS = FLOW.across + 2 * FLOW.lip;

/** How far round the wall (radians) a sheet's lip climbs past the sheet's edge, for water whose surface lies `rad` from the centre of a pipe `wall` in radius. */
export function lipReach(rad: number, wall: number) {
  const spread = THREE.MathUtils.degToRad(FLOW.sheet);
  return Math.max(0.05, Math.min(THREE.MathUtils.degToRad(FLOW.lipMax) - spread, FLOW.lipClimb * (wall - rad)));
}

/**
 * Column `c` of a pipe's water, whose surface lies `rad` from the centre line of a pipe of radius `wall`: how far round
 * the pipe it sits (radians from the water's banked bottom), how far out from the centre line, and where it is across
 * the water (units, the pattern's coordinate). The middle FLOW.across columns are the surface; FLOW.lip columns each
 * side curl out from its edges, steepening as they go, and tuck into the wall, so the water is always joined to the pipe.
 */
export function sheetColumn(c: number, rad: number, wall: number, halfWidth: number) {
  const spread = THREE.MathUtils.degToRad(FLOW.sheet), L = FLOW.lip;
  const m = c - L;
  if (m >= 0 && m <= FLOW.across - 1) {
    const u = (2 * m) / (FLOW.across - 1) - 1;
    return { angle: u * spread, radius: rad, across: u * halfWidth };
  }
  const side = m < 0 ? -1 : 1, t = m < 0 ? -m / L : (m - FLOW.across + 1) / L;
  const outer = wall + FLOW.lipInto;
  return { angle: side * (spread + t * lipReach(rad, wall)), radius: rad + (outer - rad) * t * t, across: side * (halfWidth + t * FLOW.lipAcross) };
}

/**
 * How far out from a pipe's centre line its water's surface is (units), `angle` radians round from the water's banked
 * bottom, for water whose middle lies `rad` out in a pipe `wall` in radius: `rad` across the middle, further out up the
 * lips, and Infinity above them, where there is no water.
 */
export function surfaceRadius(angle: number, rad: number, wall: number) {
  const spread = THREE.MathUtils.degToRad(FLOW.sheet), a = Math.abs(angle), reach = lipReach(rad, wall);
  if (a <= spread) return rad;
  if (a > spread + reach) return Infinity;
  const t = (a - spread) / reach;
  return rad + (wall + FLOW.lipInto - rad) * t * t;
}

/**
 * How far below a pipe's water surface a point is (units; negative = above it, in the air): the point lies `dist`
 * from the centre line, `angle` radians round from the water's banked bottom. Where no water reaches (high on the
 * walls), it is in the air.
 */
export function underWater(dist: number, angle: number, rad: number, wall: number) {
  return dist - surfaceRadius(angle, rad, wall);
}

/** Where water leaving a pipe's end goes: a fall's centre line (Blender xyz), from the water's surface at the mouth down to `toZ`. */
export function fallPath(pipe: Pipe, toZ: number, rows = FLOW.fallRows): THREE.Vector3[] {
  const end = pipe.samples[pipe.samples.length - 1];
  const start = end.pos.clone().addScaledVector(end.up, -waterRadius(pipe));
  const v = end.tangent.clone().multiplyScalar(end.water);
  const g = PIPES.jumpGravity; // the duck's gravity, so water and duck arc alike
  // Time to fall from the mouth to toZ: start.z + v.z t - g t²/2 = toZ
  const drop = start.z - toZ;
  const t = (v.z + Math.sqrt(v.z * v.z + 2 * g * Math.max(drop, 0))) / g;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= rows; i++) {
    const u = (i / rows) * t;
    pts.push(new THREE.Vector3(start.x + v.x * u, start.y + v.y * u, start.z + v.z * u - 0.5 * g * u * u));
  }
  return pts;
}
