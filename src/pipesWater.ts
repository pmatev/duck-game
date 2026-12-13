/**
 * The pipes' flowing water (?level=pipes): the sheets down each pipe, the falls where pipes pour into the
 * chamber, and the chamber's pool. Drawn in one shader family so it all reads as the same glowing water.
 *
 * What shows the flow:
 *   - Streaks ride the water at its own speed: fast down the big drop (long streaks), lazy in the outfall.
 *   - The water banks up the outside of a bend, to where a duck drifting round it settles.
 *   - Foam hugs the walls, froths where the water runs fast, and caps every surge's front.
 *   - Falls pour out of pipe mouths into the chamber and churn the pool where they land; the pool drifts
 *     from the falls towards the outfall (and stops drifting while the sock plugs it).
 *
 * Two looks to compare, `?flow=painted` (the default: flat cel bands and foam lines, like the bath) and
 * `?flow=glassy` (clear water over the pipe floor, soft light ripples, no outlines).
 *
 * The maths that decides where things go (flow phase, banking, surge foam, the pool's drift) is plain
 * functions, so unit tests can check it. Positions are Blender xy unless named otherwise.
 */
import * as THREE from "three";
import { CHAMBER, OUTFALL, PIPES, type Pipe, type PipesLevel, type Surge } from "./pipes";
import { bake, GLOW, lightAt, litWater, type BakedLight } from "./pipesLight";

export type FlowLook = "painted" | "glassy";
export const FLOW_LOOKS: FlowLook[] = ["painted", "glassy"];

export const FLOW = {
  /** Points across a pipe's water sheet, how far up each wall it reaches (degrees from the bottom), and rows (units apart). */
  across: 13,
  sheet: 72,
  rowEvery: 0.4,
  /** Streak pattern: the speed (units/s) at which a streak is its "natural" length; faster water stretches them. */
  refSpeed: 2,
  /** Banking: share of the duck's resting angle in a bend the water takes, and the most it ever tilts (degrees). */
  bank: 1,
  bankMax: 32,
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
  /** Foam colour (painted: crisp white; glassy: a touch of the glow in it). */
  foam: "#F4FFFD",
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

/** White water from speed alone (0..1): calm along the flat, frothing down the big drop. */
export function rapids(water: number): number {
  return THREE.MathUtils.smoothstep(water, FLOW.rapidsFrom, FLOW.rapidsFull);
}

/** How white the water is at `s` along pipe `pipe` from the surges passing (0..1): a cap at each front, trailing off behind. */
export function surgeFoam(surges: readonly Surge[], pipe: number, s: number): number {
  let f = 0;
  for (const g of surges) {
    if (g.pipe !== pipe) continue;
    const d = g.front - s; // how far behind the front (units)
    if (d < -0.3 || d > g.length) continue;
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

/** Where water leaving a pipe's end goes: a fall's centre line (Blender xyz), from the water's surface at the mouth down to `toZ`. */
export function fallPath(pipe: Pipe, toZ: number, rows = FLOW.fallRows): THREE.Vector3[] {
  const end = pipe.samples[pipe.samples.length - 1];
  const start = end.pos.clone().addScaledVector(end.up, -(PIPES.radius - PIPES.depth));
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

// --- Shaders ---

const COMMON = /* glsl */ `
  uniform float uTime;
  uniform vec3 uFoam;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  /** A crisp line of half-width w round d = 0, antialiased. */
  float aline(float d, float w) { float fw = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - fw, w + fw, abs(d)); }
  /** Crisp (painted) or soft (glassy) step. */
  float cut(float edge, float x) {
  #ifdef GLASSY
    return smoothstep(edge - 0.12, edge + 0.12, x);
  #else
    float fw = fwidth(x) + 1e-4; return smoothstep(edge - fw, edge + fw, x);
  #endif
  }
  /**
   * The moving surface pattern at flow coordinates p (x across, y along, units): x = darker bands, y = streak lines,
   * z = light ripples (glassy). Two scales of noise, stretched along the flow.
   */
  vec3 pattern(vec2 p, float stretch) {
    vec2 q = vec2(p.x * 1.5, p.y * 0.3 / stretch);
    float n = noise(q) * 0.65 + noise(q * vec2(2.3, 2.1) + 7.3) * 0.35;
    float band = smoothstep(0.52, 0.56, n);
    float lines = aline(fract(n * 4.0) - 0.5, 0.07) * step(0.35, n);
    float rip = 1.0 - smoothstep(0.0, 0.07, abs(noise(q * 1.7 + 3.1) - 0.5));
    return vec3(band, lines, rip);
  }
  /** The water's colour and opacity, from its lit colour, the pattern, foam (0..1), white water and a sparkle cell. */
  vec4 surface(vec3 base, vec3 pat, float foam, float white, vec2 sparkleAt) {
  #ifdef GLASSY
    vec3 c = base * (0.92 + 0.12 * pat.x);
    c += base * 0.28 * pat.z;
    float a = 0.62;
  #else
    vec3 c = mix(base, base * 0.86, pat.x);
    c = mix(c, mix(base, uFoam, 0.55), pat.y);
    float a = 1.0;
  #endif
    // A twinkle now and then, fixed to the water so it rides along
    vec2 cell = floor(sparkleAt * 3.0), f = fract(sparkleAt * 3.0) - 0.5;
    float tw = step(0.93, hash(cell)) * step(0.5, sin(uTime * 4.0 + hash(cell + 1.7) * 6.28));
    foam = max(foam, tw * (1.0 - smoothstep(0.06, 0.09, length(f))));
    foam = max(foam, white);
    foam = clamp(foam, 0.0, 1.0);
    c = mix(c, uFoam, foam);
  #ifdef GLASSY
    a = mix(a, 0.95, foam);
  #endif
    return vec4(c, a);
  }
`;

/** A ShaderMaterial in the scene's fog, drawing vertex-coloured (baked-light) water. */
function waterMaterial(look: FlowLook, vertex: string, fragment: string, uniforms: Record<string, THREE.IUniform> = {}, extra: Partial<THREE.ShaderMaterialParameters> = {}) {
  return new THREE.ShaderMaterial({
    defines: look === "glassy" ? { GLASSY: 1 } : {},
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uFoam: { value: new THREE.Color(FLOW.foam) } }, uniforms]),
    vertexShader: vertex,
    fragmentShader: fragment,
    vertexColors: true,
    fog: true,
    side: THREE.DoubleSide,
    transparent: look === "glassy",
    ...extra,
  });
}

const PIPE_VERTEX = /* glsl */ `
  #include <fog_pars_vertex>
  attribute vec3 aFlow; // across (units from the centre), flow phase (s), distance along (units)
  attribute vec3 aRow;  // surge foam, white water, flowing (1) or lying still (0)
  uniform float uTime;
  uniform float uRef;
  uniform float uHalf;
  varying vec3 vColor;
  varying vec2 vP;
  varying vec3 vRow;
  varying float vEdge;
  varying vec2 vDuck;
  uniform vec3 uDuck; // across (units), along (units), on
  void main() {
    vColor = color;
    // Along: the phase in "natural streak" units, moving downstream at the water's own speed (still water doesn't move)
    vP = vec2(aFlow.x, (aFlow.y - uTime * aRow.z) * uRef);
    vRow = aRow;
    vEdge = uHalf - abs(aFlow.x);
    vDuck = vec2(aFlow.x - uDuck.x, aFlow.z - uDuck.y);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const PIPE_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  ${COMMON}
  uniform vec3 uDuck;
  varying vec3 vColor;
  varying vec2 vP;
  varying vec3 vRow;
  varying float vEdge;
  varying vec2 vDuck;
  void main() {
    float stretch = 1.0;
    vec3 pat = pattern(vP, stretch);
    // Foam hugging both walls, its edge wobbling with the flow; a thinner broken line just inside it
    float wob = noise(vec2(vP.y * 1.3, vP.x > 0.0 ? 3.0 : 9.0)) - 0.5;
    float foam = 1.0 - cut(0.12 + 0.1 * wob + 0.12 * vRow.y, vEdge);
  #ifndef GLASSY
    foam = max(foam, aline(vEdge - 0.3 - 0.12 * wob, 0.025) * step(0.45, noise(vP * vec2(2.0, 0.8))));
  #endif
    // A surge's front: blotchy white foam, thickest at the cap
    float blot = noise(vP * vec2(2.2, 1.4) + 11.0);
    foam = max(foam, cut(1.0 - vRow.x, blot * 0.8 + 0.1));
    // White water where it runs fast: streaky froth
    float froth = noise(vec2(vP.x * 3.2, vP.y * 0.35) + 5.0) * 0.75 + noise(vP * vec2(6.0, 1.2)) * 0.25;
    float white = cut(1.0 - 0.4 * vRow.y, froth);
    // A ring of foam where the duck sits in the water
    float dd = length(vDuck * vec2(1.0, 0.75));
    foam = max(foam, uDuck.z * aline(dd - 0.62 - 0.06 * noise(vDuck * 6.0 + uTime), 0.05));
    vec4 c = surface(vColor, pat, foam, white, vP);
    gl_FragColor = c;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const FALL_VERTEX = /* glsl */ `
  #include <fog_pars_vertex>
  attribute vec2 aFall; // across (units from the centre), down the fall (0 at the mouth .. 1 at the bottom)
  uniform float uTime;
  uniform float uPoolY; // the pool's surface (three.js y)
  varying vec2 vF;
  varying float vUnder;
  void main() {
    vF = aFall;
    vec3 p = position;
    vUnder = uPoolY - p.y;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FALL_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  ${COMMON}
  uniform vec3 uColor;
  uniform float uHalf;
  uniform float uSpeed;
  varying vec2 vF;
  varying float vUnder;
  void main() {
    if (vUnder > 0.0) discard; // below the pool
    vec2 p = vec2(vF.x, vF.y * 3.0 - uTime * uSpeed);
    vec3 pat = pattern(p, 2.2);
    float edge = uHalf - abs(vF.x);
    float wob = noise(vec2(p.y * 2.0, vF.x > 0.0 ? 1.0 : 5.0)) - 0.5;
    float foam = 1.0 - cut(0.1 + 0.08 * wob, edge);
    // Frothier as it falls, white where it plunges in
    float white = cut(1.0 - 0.35 * vF.y * vF.y, noise(vec2(vF.x * 3.0, p.y * 0.6) + 2.0));
    white = max(white, 1.0 - cut(0.18, -vUnder + 0.05 * wob));
    vec4 c = surface(uColor, pat, foam, white, p);
    gl_FragColor = c;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const POOL_VERTEX = /* glsl */ `
  #include <fog_pars_vertex>
  attribute vec2 aSpread; // drift out from the falls (units/s, Blender xy)
  attribute vec2 aDrain;  // drift towards the outfall
  attribute float aHeight; // wave height (units)
  uniform float uDrain;
  varying vec3 vColor;
  varying vec2 vXY;
  varying vec2 vFlow;
  varying float vH;
  uniform vec2 uOffset; // the pool's centre (Blender xy)
  void main() {
    vColor = color;
    vXY = vec2(position.x, -position.z) + uOffset;
    vFlow = aSpread + aDrain * uDrain;
    vH = aHeight;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const POOL_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  ${COMMON}
  uniform vec4 uBounds; // minX, maxX, minY, maxY
  uniform vec4 uFalls[MAX_FALLS]; // x, y, churn radius, on
  uniform vec3 uCrest;
  uniform vec3 uTrough;
  varying vec3 vColor;
  varying vec2 vXY;
  varying vec2 vFlow;
  varying float vH;
  void main() {
    // Flow-mapped pattern: two copies dragged along the drift, each reset in turn while it's faded out
    const float PERIOD = 3.0;
    float t0 = fract(uTime / PERIOD), t1 = fract(uTime / PERIOD + 0.5);
    vec2 f = vFlow * PERIOD;
    vec3 pa = pattern((vXY - f * t0) * vec2(1.0, 1.0), 1.4);
    vec3 pb = pattern((vXY - f * t1) + vec2(3.7, 1.9), 1.4);
    float w = abs(2.0 * t0 - 1.0);
    vec3 pat = mix(pa, pb, w);
  #ifndef GLASSY
    pat.y = step(0.5, pat.y); // keep the lines crisp through the blend
    pat.x = step(0.5, pat.x);
  #endif
    // Crests whiten, troughs deepen, so the waves read from the camera's height
    vec3 base = vColor * mix(vec3(1.0), vH > 0.0 ? uCrest : uTrough, min(1.0, abs(vH) * 1.6));
    // Foam along the walls, its edge wobbling
    float edge = min(min(vXY.x - uBounds.x, uBounds.y - vXY.x), min(vXY.y - uBounds.z, uBounds.w - vXY.y));
    float wob = noise(vXY * 1.2 + uTime * 0.3) - 0.5;
    float foam = 1.0 - cut(0.14 + 0.1 * wob, edge);
  #ifndef GLASSY
    foam = max(foam, aline(edge - 0.38 - 0.12 * wob, 0.025) * step(0.45, noise(vXY * 2.0 - uTime * 0.3)));
  #endif
    // Churn where each fall lands: boiling blotches in a ring that spreads out
    float white = 0.0;
    for (int i = 0; i < MAX_FALLS; i++) {
      vec4 fl = uFalls[i];
      float d = length(vXY - fl.xy);
      float r = fl.z;
      float k = 0.85 * fl.w * (1.0 - smoothstep(r * 0.3, r * 1.3, d));
      float boil = noise(vXY * 2.4 + vec2(0.0, uTime * 1.7)) * 0.6 + noise(vXY * 5.0 - uTime * 2.3) * 0.4;
      white = max(white, cut(1.0 - k, boil));
      white = max(white, fl.w * aline(d - r * (1.1 + 0.5 * fract(uTime * 0.7)) - 0.1 * wob, 0.04) * (1.0 - fract(uTime * 0.7)));
    }
    // Wave crests break into foam
    white = max(white, cut(0.6, vH * 1.6 + 0.25 * noise(vXY * 3.0)));
    vec4 c = surface(base, pat, foam, white, vXY - vFlow * uTime);
    gl_FragColor = c;
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** a / b, channel by channel. */
function ratio(a: THREE.Color, b: THREE.Color) { return new THREE.Color(a.r / b.r, a.g / b.g, a.b / b.b); }

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

interface Sheet { pipe: Pipe; index: number; mesh: THREE.Mesh; rows: number; frames: { pos: THREE.Vector3; up: THREE.Vector3; right: THREE.Vector3; s: number; bank: number }[] }
interface Fall { pipe: Pipe; index: number; mesh: THREE.Mesh; spot: FallSpot; mouthZ: number }

/**
 * All the pipes level's water: build once, then `update(dt)` each frame. `pool` is the chamber's water mesh
 * (its position follows the flood); `duck` says where the duck sits in a pipe, for the foam ring round it.
 */
export class PipesWater {
  readonly pool: THREE.Mesh;
  private readonly sheets: Sheet[] = [];
  private readonly falls: Fall[] = [];
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly poolMat: THREE.ShaderMaterial;
  private poolVersion = -1;
  time = 0;

  constructor(private readonly level: PipesLevel, scene: THREE.Scene, b: ToThree, lights: BakedLight[], readonly look: FlowLook) {
    const water = new THREE.Color(GLOW.water);
    const halfWidth = (PIPES.radius - PIPES.depth) * THREE.MathUtils.degToRad(FLOW.sheet);

    // --- The sheets down each pipe ---
    level.pipes.forEach((pipe, index) => {
      const rows = Math.ceil(pipe.length / FLOW.rowEvery) + 1, n = FLOW.across;
      const frames: Sheet["frames"] = [];
      const speeds: number[] = [];
      for (let r = 0; r < rows; r++) {
        const s = Math.min(pipe.length, r * FLOW.rowEvery), p = pipe.at(s);
        frames.push({ pos: p.pos, up: p.up, right: p.right, s, bank: THREE.MathUtils.degToRad(bankAngle(p.bend, p.water)) });
        speeds.push(p.water);
      }
      // Smooth the banking so the water rolls into and out of a bend rather than snapping
      for (let pass = 0; pass < 3; pass++) for (let r = 1; r < rows - 1; r++) frames[r].bank = (frames[r - 1].bank + 2 * frames[r].bank + frames[r + 1].bank) / 4;
      const phase = flowPhase(speeds, FLOW.rowEvery);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(rows * n * 3), 3));
      const flow = new Float32Array(rows * n * 3), row = new Float32Array(rows * n * 3), cols = new Float32Array(rows * n * 3);
      const up = new THREE.Vector3(), col = new THREE.Color();
      for (let r = 0; r < rows; r++) {
        const p = pipe.at(frames[r].s);
        const at = p.pos.clone().addScaledVector(p.up, -PIPES.radius + PIPES.depth);
        litWater(lightAt(b(at.x, at.y, at.z), up.set(p.up.x, p.up.z, -p.up.y), 1, lights, col), water, col);
        for (let c = 0; c < n; c++) {
          const i = r * n + c;
          flow.set([(c / (n - 1) - 0.5) * 2 * halfWidth, phase[r], frames[r].s], i * 3);
          row.set([0, rapids(p.water) + Math.min(0.3, Math.abs(frames[r].bank) * 0.4), 1], i * 3);
          cols.set([col.r, col.g, col.b], i * 3);
        }
      }
      geo.setAttribute("aFlow", new THREE.BufferAttribute(flow, 3));
      geo.setAttribute("aRow", new THREE.BufferAttribute(row, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
      const idx: number[] = [];
      for (let r = 0; r < rows - 1; r++) for (let c = 0; c < n - 1; c++) {
        const a = r * n + c;
        idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
      }
      geo.setIndex(idx);
      const mat = waterMaterial(look, PIPE_VERTEX, PIPE_FRAGMENT, {
        uRef: { value: FLOW.refSpeed }, uHalf: { value: halfWidth }, uDuck: { value: new THREE.Vector3() },
      });
      this.materials.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      scene.add(mesh);
      this.sheets.push({ pipe, index, mesh, rows, frames });
    });

    // --- Falls: wherever a pipe pours out above the chamber's water ---
    level.pipes.forEach((pipe, index) => {
      if (pipe.spec.next !== "chamber") return;
      const end = pipe.samples[pipe.samples.length - 1];
      const mouthZ = end.pos.z - (PIPES.radius - PIPES.depth);
      if (mouthZ - CHAMBER.z < FLOW.fallMinDrop) return;
      const path = fallPath(pipe, CHAMBER.z - 0.3);
      const half = halfWidth * 0.6, n = 5, rows = path.length;
      const side = end.right.clone();
      const geo = new THREE.BufferGeometry();
      const pos = new Float32Array(rows * n * 3), fall = new Float32Array(rows * n * 2);
      for (let r = 0; r < rows; r++) for (let c = 0; c < n; c++) {
        const u = (c / (n - 1) - 0.5) * 2, k = r / (rows - 1);
        const w = half * (1 + 0.15 * k); // spreads a little as it falls
        // Curved across like the sheet it came from, flattening as it falls
        const sag = (1 - k) * 0.35 * (1 - u * u);
        const at = path[r].clone().addScaledVector(side, u * w).addScaledVector(end.up, -sag);
        const t = b(at.x, at.y, at.z);
        pos.set([t.x, t.y, t.z], (r * n + c) * 3);
        fall.set([u * w, k], (r * n + c) * 2);
      }
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      geo.setAttribute("aFall", new THREE.BufferAttribute(fall, 2));
      const idx: number[] = [];
      for (let r = 0; r < rows - 1; r++) for (let c = 0; c < n - 1; c++) { const a = r * n + c; idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1); }
      geo.setIndex(idx);
      const top = path[0], foot = path[path.length - 1];
      const lit = litWater(lightAt(b(top.x, top.y, top.z), null, 1, lights, new THREE.Color()), water);
      const mat = waterMaterial(look, FALL_VERTEX, FALL_FRAGMENT, {
        uColor: { value: lit }, uHalf: { value: half * 1.2 }, uSpeed: { value: 2.5 + end.water }, uPoolY: { value: CHAMBER.z },
      }, { vertexColors: false });
      this.materials.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.falls.push({ pipe, index, mesh, mouthZ, spot: { x: foot.x, y: foot.y, width: half * 2, on: true } });
    });

    // --- The chamber's pool ---
    const c = CHAMBER, cw = c.maxX - c.minX, cd = c.maxY - c.minY;
    const geo = new THREE.PlaneGeometry(cw, cd, level.chamberWaves.nx, level.chamberWaves.ny).rotateX(-Math.PI / 2);
    const count = geo.getAttribute("position").count;
    const cx = (c.minX + c.maxX) / 2, cy = (c.minY + c.maxY) / 2;
    const spread = new Float32Array(count * 2), drain = new Float32Array(count * 2), cols = new Float32Array(count * 3);
    const pp = geo.getAttribute("position"), v = new THREE.Vector2(), l = new THREE.Color(), lit = new THREE.Color();
    const spots = this.falls.map((f) => ({ ...f.spot, on: true }));
    for (let i = 0; i < count; i++) {
      const x = pp.getX(i) + cx, y = -pp.getZ(i) + cy;
      poolFlow(x, y, spots, false, v); spread.set([v.x, v.y], i * 2);
      poolFlow(x, y, [], true, v); drain.set([v.x, v.y], i * 2);
      // The pool's light, baked once where it rests (the waves only tint it); never darker than a soft glow
      lightAt(b(x, y, c.z), new THREE.Vector3(0, 1, 0), 1, lights, l);
      litWater(l, water, lit);
      cols.set([lit.r, lit.g, lit.b], i * 3);
    }
    geo.setAttribute("aSpread", new THREE.BufferAttribute(spread, 2));
    geo.setAttribute("aDrain", new THREE.BufferAttribute(drain, 2));
    geo.setAttribute("aHeight", new THREE.BufferAttribute(new Float32Array(count), 1));
    geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    this.poolMat = waterMaterial(look, POOL_VERTEX, POOL_FRAGMENT, {
      uDrain: { value: 1 },
      uOffset: { value: new THREE.Vector2(cx, cy) },
      uBounds: { value: new THREE.Vector4(c.minX, c.maxX, c.minY, c.maxY) },
      uFalls: { value: this.falls.map(() => new THREE.Vector4()).concat(this.falls.length ? [] : [new THREE.Vector4()]) },
      // Tints relative to the calm water's colour: crests go white, troughs a deeper teal
      uCrest: { value: ratio(new THREE.Color("#FFFFFF"), water) },
      uTrough: { value: ratio(new THREE.Color("#4E9FB0"), water) },
    }, { side: THREE.FrontSide });
    this.poolMat.defines.MAX_FALLS = Math.max(1, this.falls.length); // one churn per fall, however many pipes pour in
    this.materials.push(this.poolMat);
    this.pool = new THREE.Mesh(geo, this.poolMat);
    this.pool.position.copy(b(cx, cy, c.z));
    scene.add(this.pool);
    if (look === "glassy") {
      // Clear water needs something to see through to: a pale stone floor under the pool, lit by the water's glow
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(cw, cd, 24, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ vertexColors: true }));
      floor.position.copy(b(cx, cy, c.z - 0.9));
      bake(floor, "#B9B2A0", lights, () => 1);
      scene.add(floor);
    }
  }

  /** Where the falls land now, and whether each is pouring (a fall under the flood is drowned). */
  fallSpots(): FallSpot[] { return this.falls.map((f) => f.spot); }

  update(dt: number) {
    const level = this.level;
    this.time += dt;
    for (const m of this.materials) m.uniforms.uTime.value = this.time;
    this.laySheets();
    // Falls drown once the flood is up to their mouth
    const poolZ = CHAMBER.z + level.flood;
    this.falls.forEach((f, i) => {
      f.spot.on = f.mouthZ > poolZ + 0.15;
      f.mesh.visible = f.spot.on;
      (f.mesh.material as THREE.ShaderMaterial).uniforms.uPoolY.value = poolZ;
      const surge = level.levelAt(f.index, f.pipe.length - 0.2);
      const v = this.poolMat.uniforms.uFalls.value[i] as THREE.Vector4;
      v.set(f.spot.x, f.spot.y, FLOW.churn * f.spot.width * (1 + surge), f.spot.on ? 1 : 0);
    });
    this.poolMat.uniforms.uDrain.value = level.sock.plugged ? 0 : 1;
    this.pool.position.y = poolZ;
    this.layPool();
  }

  /** Lay each pipe's water sheet: lifted where surges are, banked round bends, foamy on surge fronts, still where flooded. */
  private laySheets() {
    const level = this.level, n = FLOW.across, spread = THREE.MathUtils.degToRad(FLOW.sheet);
    const inPipe = level.mode === "pipe";
    for (const w of this.sheets) {
      const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const row = w.mesh.geometry.getAttribute("aRow") as THREE.BufferAttribute;
      for (let r = 0; r < w.rows; r++) {
        const f = w.frames[r];
        const rad = PIPES.radius - PIPES.depth - level.levelAt(w.index, f.s) + 0.05;
        for (let c = 0; c < n; c++) {
          const a = f.bank - spread + (2 * spread * c) / (n - 1);
          const ca = Math.cos(a), sa = Math.sin(a);
          const x = f.pos.x + rad * (-ca * f.up.x + sa * f.right.x);
          const y = f.pos.y + rad * (-ca * f.up.y + sa * f.right.y);
          const z = f.pos.z + rad * (-ca * f.up.z + sa * f.right.z);
          pos.setXYZ(r * n + c, x, z, -y);
        }
        const foam = surgeFoam(level.surges, w.index, f.s), still = level.flooded(w.index, f.s) ? 0 : 1;
        for (let c = 0; c < n; c++) { row.setX(r * n + c, foam); row.setZ(r * n + c, still); }
      }
      pos.needsUpdate = true;
      row.needsUpdate = true;
      // The foam ring round the duck, on the sheet it's riding (across measured from the sheet's banked centre)
      const duck = (w.mesh.material as THREE.ShaderMaterial).uniforms.uDuck.value as THREE.Vector3;
      if (inPipe && level.pipe === w.index) {
        const f = w.frames[Math.min(w.rows - 1, Math.round(level.s / FLOW.rowEvery))];
        duck.set((PIPES.radius - PIPES.depth) * (THREE.MathUtils.degToRad(level.angle) - f.bank), level.s, 1);
      } else duck.z = 0;
    }
  }

  private layPool() {
    const waves = this.level.chamberWaves;
    if (waves.version === this.poolVersion) return;
    this.poolVersion = waves.version;
    const c = CHAMBER, cx = (c.minX + c.maxX) / 2, cy = (c.minY + c.maxY) / 2;
    const pos = this.pool.geometry.getAttribute("position") as THREE.BufferAttribute;
    const hgt = this.pool.geometry.getAttribute("aHeight") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // Plane local x = Blender x, local z = -Blender y (after the rotation)
      const h = waves.heightAt(pos.getX(i) + cx, -pos.getZ(i) + cy);
      pos.setY(i, h);
      hgt.setX(i, h);
    }
    pos.needsUpdate = true;
    hgt.needsUpdate = true;
  }
}
