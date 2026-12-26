/**
 * Live water ripples, shared by every level's water: what the duck does to
 * the water (`waterDrops`), the simulation on the GPU (`RippleSim`), the ripples under the duck's hull (`hullFit`),
 * and `RippleLayer`, which runs them together over one rectangle of water.
 *
 * The pushes and the hull fit are plain logic, so unit tests can check them; the simulation runs in shaders.
 * How water looks is in src/waterLook.ts, and each place's water in its own file. Positions are Blender xy.
 */
import * as THREE from "three";

export const WATER = {
  /** The bath's simulation grid (cells). One cell is about 0.036 units (3.6 mm). */
  resX: 448,
  resY: 176,
  /**
   * Simulation steps per second, whatever the screen's frame rate. Sets how fast waves travel:
   * ~1.5 units/s at 60, below the duck's top speed (2), so the duck outruns its waves and a V wake trails it.
   */
  stepsPerSecond: 60,
  /** Most steps run in one frame, so a long hitch doesn't stall the game. */
  maxStepsPerFrame: 4,
  /** Wave energy kept per step: lower = ripples die sooner. */
  damping: 0.99,
  /** Surface height (units) per unit of simulated height. */
  heightScale: 0.06,
  /** How hard the duck pushes the water: bow wave and stern dip (equal, so no water is gained) per unit/s of speed and bob (per 1/60 s), bumps, squeaks. */
  bowPush: 0.15,
  sternPull: 0.15,
  bobPush: 0.8,
  bumpPush: 6,
  squeakPush: 3,
  /** On a full run-up the bow wave pushes this much harder (1 = twice as hard), and froths this much at the beak. */
  runUpBow: 0.2,
  runUpFoam: 0.35,
  /** The tap's stream: how hard it pounds the water where it lands (per 1/60 s, flickering so it sends out rings) and how much it froths. */
  tapPush: 0.5,
  tapFoam: 0.3,
  /** Simulated height above which a crest turns white. */
  foamCrest: 0.55,
  /** Big waves: crest height (units) where their tops turn white, and how strongly their slopes band the light. */
  swellFoam: 0.3,
  swellBands: 0.35,
  /** Foam trail: laid per unit/s of speed (per 1/60 s), kept per step, and how fast it spreads (0..1). */
  trailFoam: 0.22,
  trailKeep: 0.992,
  trailSpread: 0.25,
};

export interface WaterInput {
  pos: THREE.Vector2;
  vel: THREE.Vector2;
  heading: number;
  /** Vertical speed of the duck's bob spring (units/s): bobbing after a bump sends out rings. */
  heaveVel: number;
  /** Strength of a bump that started this frame (0 = none). */
  bump: number;
  /** True on the frame a squeak starts. */
  squeak: boolean;
  /** 0..1 run-up charge: the bow wave heaps up bigger and froths at the beak. */
  runUp?: number;
  /** The tap's stream, while it runs: where it lands, how fully it runs (0..1), and the time (s) for its flicker. */
  tap?: { x: number; y: number; level: number; t: number };
}

/**
 * A push on the water: centre (Blender xy), radius (units), amount (negative pushes it down).
 * Foam drops lay foam instead of moving the water.
 */
export interface Drop {
  kind: DropKind; x: number; y: number; radius: number; amount: number; foam?: boolean;
  /** Where it was pushing a step ago, if it has come so far since that one round push would leave gaps: it pushes all the way along. */
  from?: { x: number; y: number };
}
export type DropKind = "splash" | "bow" | "stern" | "bob" | "bump" | "squeak" | "foamL" | "foamR" | "foamBow" | "tap" | "tapFoam";
const KINDS: DropKind[] = ["bow", "stern", "bob", "bump", "squeak", "foamL", "foamR", "foamBow", "tap", "tapFoam"];
/** Splashes away from the duck that one step can take (RippleLayer.splash); any more wait for the next. */
const MAX_SPLASHES = 6;
export const MAX_DROPS = KINDS.length + MAX_SPLASHES;
/** Cells read back around the duck each way: enough to cover its hull (about 1.4 units long) at any heading. */
export const HULL_PATCH = 40;

/**
 * Where and how hard the duck pushes the water over a frame of `dt` seconds. The steady pushes
 * (bow wave, bob) scale with dt so they add the same energy at any frame rate; bumps and squeaks
 * are one-off splashes.
 */
export function waterDrops(w: WaterInput, dt: number): Drop[] {
  const drops: Drop[] = [];
  const per = dt * 60;
  const fx = Math.cos(w.heading), fy = Math.sin(w.heading);
  const ahead = w.vel.x * fx + w.vel.y * fy;
  if (ahead > 0.05) {
    // Paddling forwards: water heaps up at the beak (bigger, further out and frothing on a run-up) and dips behind the tail
    const r = Math.min(Math.max(w.runUp ?? 0, 0), 1);
    const reach = 0.22 + 0.12 * r;
    drops.push({ kind: "bow", x: w.pos.x + fx * reach, y: w.pos.y + fy * reach, radius: 0.2 + 0.12 * r, amount: WATER.bowPush * (1 + WATER.runUpBow * r) * ahead * per });
    if (r > 0.2) drops.push({ kind: "foamBow", x: w.pos.x + fx * (reach + 0.08), y: w.pos.y + fy * (reach + 0.08), radius: 0.16 + 0.1 * r, amount: WATER.runUpFoam * r * ahead * per, foam: true });
    drops.push({ kind: "stern", x: w.pos.x - fx * 0.3, y: w.pos.y - fy * 0.3, radius: 0.2, amount: -WATER.sternPull * ahead * per });
    // ...and foam peels off both flanks, leaving a trail
    for (const [kind, side] of [["foamL", 1], ["foamR", -1]] as const) {
      drops.push({ kind, x: w.pos.x - fx * 0.12 - fy * 0.24 * side, y: w.pos.y - fy * 0.12 + fx * 0.24 * side, radius: 0.11, amount: WATER.trailFoam * ahead * per, foam: true });
    }
  }
  if (Math.abs(w.heaveVel) > 1e-4) drops.push({ kind: "bob", x: w.pos.x, y: w.pos.y, radius: 0.3, amount: w.heaveVel * WATER.bobPush * per });
  if (w.bump > 0) drops.push({ kind: "bump", x: w.pos.x, y: w.pos.y, radius: 0.35, amount: -WATER.bumpPush * w.bump });
  if (w.squeak) drops.push({ kind: "squeak", x: w.pos.x, y: w.pos.y, radius: 0.3, amount: -WATER.squeakPush });
  if (w.tap && w.tap.level > 0) {
    const { x, y, level, t } = w.tap;
    const flicker = 0.5 + 0.3 * Math.sin(t * 29) + 0.2 * Math.sin(t * 47);
    drops.push({ kind: "tap", x, y, radius: 0.16, amount: -WATER.tapPush * level * flicker * per });
    drops.push({ kind: "tapFoam", x: x + 0.15, y, radius: 0.22, amount: WATER.tapFoam * level * per, foam: true });
  }
  return drops;
}

export const shapes = /* glsl */ `
  uniform vec4 uBox;           // cx, cy, hx, hy
  uniform vec3 uOpening;       // hx, hy, corner radius
  float sdRoundRect(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
`;

const simVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// Height in r, vertical speed in g, trail foam in b. Each cell's height is pulled towards its
// neighbours' average; cells outside the tub opening stay at rest, so waves bounce off the sides.
// Foam slowly spreads to its neighbours and fades.
const simFragment = /* glsl */ `
  uniform sampler2D uPrev;
  uniform vec2 uTexel;
  uniform vec4 uDrops[${MAX_DROPS}];      // x, y, radius, amount
  uniform vec2 uDropFrom[${MAX_DROPS}];   // where each has moved from since the last step
  uniform float uDropFoam[${MAX_DROPS}];  // 1 = lays foam instead of moving the water
  uniform int uDropCount;
  uniform float uDamp;
  uniform float uFoamKeep;
  uniform float uFoamSpread;
  ${shapes}
  varying vec2 vUv;
  #ifdef ADVECT
  uniform sampler2D uAdvect; // for each row, how far (uv) the water carries it along y in one step, and half the water's width (0 = as wide as the opening)
  uniform float uScroll;     // how far (uv) the box has just moved along y over the water
  #endif
  void main() {
  #ifdef ADVECT
    // Flowing water (the pipes): everything is carried downstream, read from where it was a step ago
    vec2 uv = vUv + vec2(0.0, uScroll - texture2D(uAdvect, vec2(0.5, vUv.y)).r);
  #else
    vec2 uv = vUv;
  #endif
    vec4 c = texture2D(uPrev, uv);
    vec4 avg = 0.25 * (
      texture2D(uPrev, uv + vec2(uTexel.x, 0.0)) + texture2D(uPrev, uv - vec2(uTexel.x, 0.0)) +
      texture2D(uPrev, uv + vec2(0.0, uTexel.y)) + texture2D(uPrev, uv - vec2(0.0, uTexel.y)));
    float v = (c.g + (avg.r - c.r) * 2.0) * uDamp;
    float h = c.r + v;
    float foam = mix(c.b, avg.b, uFoamSpread) * uFoamKeep;
    vec2 p = uBox.xy + (vUv * 2.0 - 1.0) * uBox.zw;
    for (int i = 0; i < ${MAX_DROPS}; i++) {
      if (i >= uDropCount) break;
      vec4 d = uDrops[i];
      vec2 back = uDropFrom[i] - d.xy, off = p - d.xy;
      off -= back * clamp(dot(off, back) / max(dot(back, back), 1e-6), 0.0, 1.0);
      float k = max(0.0, 1.0 - length(off) / d.z);
      float add = d.w * (0.5 - 0.5 * cos(k * 3.14159));
      if (uDropFoam[i] > 0.5) foam += add; else h += add;
    }
    if (sdRoundRect(p - uBox.xy, uOpening.xy, uOpening.z) > 0.0) { h = 0.0; v = 0.0; foam = 0.0; }
  #ifdef ADVECT
    float wide = texture2D(uAdvect, vec2(0.5, vUv.y)).g;
    if (wide > 0.0 && abs(p.x - uBox.x) > wide) { h = 0.0; v = 0.0; foam = 0.0; }
  #endif
    gl_FragColor = vec4(h, v, min(foam, 2.0), 1.0);
  }
`;

/**
 * GPU heightfield, ping-ponging between two half-float targets. `shared` holds uBox, uOpening and uTexel;
 * `res` is the grid (cells). `advect` (optional, one texel per row) carries the water along y each step.
 */
class RippleSim {
  private readonly targets: THREE.WebGLRenderTarget[];
  private current = 0;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly drops = Array.from({ length: MAX_DROPS }, () => new THREE.Vector4(0, 0, 1, 0));
  private readonly dropFrom = Array.from({ length: MAX_DROPS }, () => new THREE.Vector2());
  private readonly dropFoam = new Array<number>(MAX_DROPS).fill(0);
  private readonly material: THREE.ShaderMaterial;
  private readonly scrolled = { value: 0 };

  constructor(private readonly renderer: THREE.WebGLRenderer, shared: Record<string, THREE.IUniform>,
    readonly res: { x: number; y: number }, advect?: THREE.Texture) {
    const make = () => new THREE.WebGLRenderTarget(res.x, res.y, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    });
    this.targets = [make(), make()];
    this.material = new THREE.ShaderMaterial({
      vertexShader: simVertex,
      fragmentShader: simFragment,
      uniforms: {
        ...shared,
        uPrev: { value: null },
        uDrops: { value: this.drops },
        uDropFrom: { value: this.dropFrom },
        uDropFoam: { value: this.dropFoam },
        uDropCount: { value: 0 },
        uDamp: { value: WATER.damping },
        uFoamKeep: { value: WATER.trailKeep },
        uFoamSpread: { value: WATER.trailSpread },
        uScroll: this.scrolled,
        ...(advect ? { uAdvect: { value: advect } } : {}),
      },
      defines: advect ? { ADVECT: 1 } : {},
      depthTest: false,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    this.clear();
  }

  get texture() { return this.targets[this.current].texture; }

  /** Advance the water `steps` times, pushing it with the drops (and scrolling it, in uv along y) on the first step only. */
  step(drops: readonly Drop[], steps: number, scroll = 0) {
    this.scrolled.value = scroll;
    this.drops.forEach((d, i) => {
      const src = drops[i];
      if (src) d.set(src.x, src.y, src.radius, src.amount); else d.set(0, 0, 1, 0);
      this.dropFrom[i].set(src?.from?.x ?? d.x, src?.from?.y ?? d.y);
      this.dropFoam[i] = src?.foam ? 1 : 0;
    });
    this.material.uniforms.uDropCount.value = Math.min(MAX_DROPS, drops.length);
    const prevTarget = this.renderer.getRenderTarget();
    for (let i = 0; i < steps; i++) {
      if (i === 1) { this.material.uniforms.uDropCount.value = 0; this.scrolled.value = 0; }
      this.material.uniforms.uPrev.value = this.texture;
      this.current = 1 - this.current;
      this.renderer.setRenderTarget(this.targets[this.current]);
      this.renderer.render(this.scene, this.cam);
    }
    this.renderer.setRenderTarget(prevTarget);
  }

  /** Read a rectangle of the current heights (cells) back from the GPU, as half floats (4 per cell). */
  read(x: number, y: number, w: number, h: number, buf: Uint16Array, wait: boolean): Promise<void> | void {
    const t = this.targets[this.current];
    if (wait) this.renderer.readRenderTargetPixels(t, x, y, w, h, buf);
    else return this.renderer.readRenderTargetPixelsAsync(t, x, y, w, h, buf).then(() => {});
  }

  /** Largest |height| anywhere, read back from the GPU (slow: tests only). */
  peak(): number {
    const buf = new Uint16Array(this.res.x * this.res.y * 4);
    this.renderer.readRenderTargetPixels(this.targets[this.current], 0, 0, this.res.x, this.res.y, buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i += 4) peak = Math.max(peak, Math.abs(THREE.DataUtils.fromHalfFloat(buf[i])));
    return peak;
  }

  clear() {
    const prev = this.renderer.getRenderTarget();
    const col = this.renderer.getClearColor(new THREE.Color());
    const alpha = this.renderer.getClearAlpha();
    this.renderer.setClearColor(0x000000, 0);
    for (const t of this.targets) { this.renderer.setRenderTarget(t); this.renderer.clear(); }
    this.renderer.setRenderTarget(prev);
    this.renderer.setClearColor(col, alpha);
  }
}

/** The duck's hull as the water feels it: half its length and width (units). */
export const HULL = { halfLength: 0.6, halfWidth: 0.4 };

/** The ripples under the duck: average rise (units) and slope along its beak and towards its left side. */
export interface HullWater { height: number; along: number; side: number }
export const HULL_CALM: Readonly<HullWater> = { height: 0, along: 0, side: 0 };

/**
 * Fit a tilted plane to the water heights under the hull, so the duck can sit on its own bow wave,
 * wake and any ripples bouncing back. `heights` is a w x h patch of the surface (row by row, y up),
 * its first cell centred at (x0, y0), cells dx by dy apart.
 */
export function hullFit(heights: ArrayLike<number>, w: number, h: number, x0: number, y0: number, dx: number, dy: number,
  x: number, y: number, heading: number): HullWater {
  const fx = Math.cos(heading), fy = Math.sin(heading);
  // Least squares for height = a + b*along + c*side over the cells inside the hull's outline
  let n = 0, sa = 0, ss = 0, saa = 0, sss = 0, sas = 0, sh = 0, sah = 0, ssh = 0;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const px = x0 + i * dx - x, py = y0 + j * dy - y;
      const a = px * fx + py * fy, s = -px * fy + py * fx;
      if ((a / HULL.halfLength) ** 2 + (s / HULL.halfWidth) ** 2 > 1) continue;
      const z = heights[j * w + i];
      n++; sa += a; ss += s; saa += a * a; sss += s * s; sas += a * s; sh += z; sah += a * z; ssh += s * z;
    }
  }
  if (n < 3) return { ...HULL_CALM };
  // Solve the 3x3 normal equations (Cramer's rule)
  const m = [[n, sa, ss], [sa, saa, sas], [ss, sas, sss]], r = [sh, sah, ssh];
  const det3 = (q: number[][]) => q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) - q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) + q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const d = det3(m);
  if (Math.abs(d) < 1e-12) return { height: sh / n, along: 0, side: 0 };
  const col = (k: number) => det3(m.map((row, i) => row.map((v, c) => (c === k ? r[i] : v))));
  return { height: col(0) / d, along: col(1) / d, side: col(2) / d };
}

/** Can this browser draw into half-float textures? (WebGL2 needs one of these extensions.) */
export function canRenderHalfFloat(renderer: THREE.WebGLRenderer): boolean {
  return renderer.extensions.has("EXT_color_buffer_half_float") || renderer.extensions.has("EXT_color_buffer_float");
}

/**
 * Where a RippleLayer's water lies and how finely it is simulated: its rectangle, the grid (cells), and the opening
 * the water can move in (half-size and corner radius, centred in the box; cells outside it stay still, so ripples bounce off its sides).
 */
export interface RippleGrid {
  box: { minX: number; minY: number; maxX: number; maxY: number }; res: { x: number; y: number }; opening: THREE.Vector3;
  /** Simulation steps per second (WATER.stepsPerSecond if left out). Big stretches of water have bigger cells, which make waves faster: fewer steps slow them again, so the duck still leaves a V wake. */
  steps?: number;
  /** How much bigger than life the duck's pushes are, for water seen from far off (1 if left out). */
  size?: number;
}

/** A grid over a rectangle of still or running water with sides all round, its cells `cell` units across. */
export function gridOver(box: RippleGrid["box"], cell: number, corner = 0.1): RippleGrid {
  const long = box.maxX - box.minX, wide = box.maxY - box.minY, res = { x: Math.ceil(long / cell), y: Math.ceil(wide / cell) };
  // (the opening stops a cell short of the edges: those cells stay still, so ripples bounce off the sides)
  return { box, res, opening: new THREE.Vector3(long / 2 - long / res.x, wide / 2 - wide / res.y, corner) };
}

/** Pushes that have moved further than this share of their radius in a step push all the way along, up to this many units (further: it was put somewhere else). */
const STREAK = { share: 0.5, most: 4 };

/**
 * Make a step's pushes run on from where the last step's were (`last`) when they have moved so far that they would leave
 * gaps, as behind a duck flung across the pool. Returns where they are now, for the next step.
 */
export function joinUp(drops: Drop[], last: ReadonlyMap<DropKind, { x: number; y: number }>) {
  const now = new Map<DropKind, { x: number; y: number }>();
  for (const d of drops) {
    const was = last.get(d.kind), far = was ? Math.hypot(d.x - was.x, d.y - was.y) : 0;
    if (was && far > STREAK.share * d.radius && far < STREAK.most) d.from = was;
    now.set(d.kind, { x: d.x, y: d.y });
  }
  return now;
}

/**
 * A live ripple simulation over a rectangle of water: the bath, or one pipe's water laid flat
 * (across, along). Gathers the duck's pushes between steps (a frame can be shorter than a step), runs at
 * WATER.stepsPerSecond, and reads the ripples under the duck back so it can bob on them.
 */
export class RippleLayer {
  private readonly sim: RippleSim;
  readonly box: RippleGrid["box"];
  private time = 0;
  private readonly pending = new Map<DropKind, Drop>();
  /** Where each kind of push was made in the last step. */
  private last: ReturnType<typeof joinUp> = new Map();
  private readonly splashes: Drop[] = [];
  private readonly perSecond: number;
  private readonly size: number;
  /** The ripples under the duck's hull, from the last read-back: its own bow wave and wake, and anything bouncing back (units). */
  hull: Readonly<HullWater> = { ...HULL_CALM };
  private hullRead = false;
  private readonly hullBuf = new Uint16Array(4 * HULL_PATCH * HULL_PATCH);
  private readonly cell: { x: number; y: number };
  private readonly boxUniform: THREE.IUniform<THREE.Vector4>;
  /** Cells the box has moved along y since the last step (see scrollTo). */
  private scroll = 0;

  /** `sync`: read the ripples back straight away (test mode, so every run sees the same numbers); otherwise a frame or two later, without stalling the GPU. */
  constructor(renderer: THREE.WebGLRenderer, grid: RippleGrid, private readonly sync: boolean, advect?: THREE.Texture) {
    const { box, res } = grid;
    this.box = { ...box };
    this.perSecond = grid.steps ?? WATER.stepsPerSecond;
    this.size = grid.size ?? 1;
    const hx = (box.maxX - box.minX) / 2, hy = (box.maxY - box.minY) / 2;
    this.cell = { x: (2 * hx) / res.x, y: (2 * hy) / res.y };
    this.boxUniform = { value: new THREE.Vector4(box.minX + hx, box.minY + hy, hx, hy) };
    this.sim = new RippleSim(renderer, {
      uBox: this.boxUniform,
      uOpening: { value: grid.opening },
      uTexel: { value: new THREE.Vector2(1 / res.x, 1 / res.y) },
    }, res, advect);
  }

  /** The current ripples (heights in r, trail foam in b). Changes every step: the simulation swaps between two textures. */
  get texture() { return this.sim.texture; }
  /** The grid's size (cells). */
  get res() { return this.sim.res; }

  /** How many simulation steps advancing by dt will run (a frame can be shorter than a step). */
  due(dt: number) {
    if (!(dt > 0)) return 0;
    return Math.min(WATER.maxStepsPerFrame, Math.floor((this.time + dt) * this.perSecond) - Math.floor(this.time * this.perSecond));
  }

  /**
   * Move the box along y over the water, to start at `minY` or within half a cell of it (whole cells, so the ripples
   * keep their exact shape). For flowing water (`advect`), and only just before a step that is `due`, which moves the picture.
   */
  scrollTo(minY: number) {
    const cells = Math.round((minY - this.box.minY) / this.cell.y);
    if (Math.abs(this.scroll + cells) >= this.sim.res.y) { this.sim.clear(); this.scroll = 0; } // (nothing of the old water is left in it)
    else this.scroll += cells;
    const by = cells * this.cell.y;
    this.box.minY += by;
    this.box.maxY += by;
    this.boxUniform.value.y += by;
  }

  /** Something lands in the water at (x, y), this hard (0..1): rings spread from it, round a patch of foam. */
  splash(x: number, y: number, hard: number) {
    const radius = (0.35 + 0.35 * hard) * this.size;
    this.splashes.push({ kind: "splash", x, y, radius, amount: -WATER.bumpPush * (0.3 + 0.7 * hard) }, { kind: "splash", x, y, radius: 1.5 * radius, amount: 0.4 + 0.9 * hard, foam: true });
  }

  /** The duck's pushes over `dt`, as big as this water shows them. */
  private pushes(duck: WaterInput, dt: number) {
    const drops = waterDrops(duck, dt), { size } = this, { x, y } = duck.pos;
    if (size !== 1) for (const d of drops) if (d.kind !== "tap" && d.kind !== "tapFoam") { d.x = x + (d.x - x) * size; d.y = y + (d.y - y) * size; d.radius *= size; }
    return drops;
  }

  /** Advance by dt: the duck's pushes (null: it isn't on this water) and any splashes. Returns true if it stepped. */
  step(dt: number, duck: WaterInput | null) {
    if (!(dt > 0)) return false;
    for (const d of duck ? this.pushes(duck, dt) : []) {
      const p = this.pending.get(d.kind);
      if (p) { p.x = d.x; p.y = d.y; p.radius = d.radius; p.amount += d.amount; } else this.pending.set(d.kind, d);
    }
    const steps = this.due(dt);
    this.time += dt;
    if (steps <= 0) return false;
    const drops = KINDS.flatMap((k) => this.pending.get(k) ?? []);
    this.last = joinUp(drops, this.last);
    this.sim.step([...drops, ...this.splashes.splice(0, MAX_SPLASHES)], steps, this.scroll / this.sim.res.y);
    this.scroll = 0;
    this.pending.clear();
    if (duck) this.readHull(duck.pos.x, duck.pos.y, duck.heading); else this.hull = { ...HULL_CALM };
    return true;
  }

  /** Fetch the patch of ripples around the duck and fit its hull to them. */
  private readHull(x: number, y: number, heading: number) {
    if (this.hullRead) return;
    const { x: cw, y: ch } = this.cell, res = this.sim.res;
    const i0 = THREE.MathUtils.clamp(Math.round((x - this.box.minX) / cw - HULL_PATCH / 2), 0, res.x - HULL_PATCH);
    const j0 = THREE.MathUtils.clamp(Math.round((y - this.box.minY) / ch - HULL_PATCH / 2), 0, res.y - HULL_PATCH);
    const x0 = this.box.minX + (i0 + 0.5) * cw, y0 = this.box.minY + (j0 + 0.5) * ch; // (now: the box may move before the read is done)
    const fit = () => {
      const heights = new Float32Array(HULL_PATCH * HULL_PATCH);
      for (let k = 0; k < heights.length; k++) heights[k] = THREE.DataUtils.fromHalfFloat(this.hullBuf[k * 4]) * WATER.heightScale;
      this.hull = hullFit(heights, HULL_PATCH, HULL_PATCH, x0, y0, cw, ch, x, y, heading);
    };
    const done = this.sim.read(i0, j0, HULL_PATCH, HULL_PATCH, this.hullBuf, this.sync);
    if (!done) { fit(); return; }
    this.hullRead = true;
    done.then(fit, () => {}).finally(() => { this.hullRead = false; });
  }

  clear() { this.sim.clear(); this.scroll = 0; this.pending.clear(); this.last.clear(); this.splashes.length = 0; this.hull = { ...HULL_CALM }; }
  /** Largest wave height anywhere (simulation units), read back from the GPU: for tests. */
  peak() { return this.sim.peak(); }
}
