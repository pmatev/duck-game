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
 *   - Like the bath (src/water.ts, src/foam.ts): live ripples on the GPU (the duck's V wake, its foam trail,
 *     rings from squeaks and landings that bounce off the walls), which the duck bobs and tips on, and soap
 *     foam and bubbles that drift with the water and get pushed aside (bubbles pop). In a pipe the ripples
 *     and foam are carried downstream (at FLOW.trailDrift of the water's speed, so a drifting duck leaves a wake).
 *
 * The look is "glassy" (Peter's pick): clear water over the pipe floor, soft light on the ripples, no outlines.
 *
 * The maths that decides where things go (flow phase, banking, surge foam, the pool's drift) is plain
 * functions, so unit tests can check it. Positions are Blender xy unless named otherwise.
 */
import * as THREE from "three";
import { CHAMBER, OUTFALL, PIPES, PIPE_SPECS, radiusOf, type Pipe, type PipesLevel, type Surge } from "./pipes";
import { Float } from "./float";
import { Foam } from "./foam";
import { foamOptions, makeFoamView, type FoamView } from "./foamView";
import { canRenderHalfFloat, hullFit, HULL_CALM, HULL_PATCH, KINDS, RippleSim, WATER, waterDrops, type Drop, type DropKind, type HullWater, type WaterInput } from "./water";
import { bake, GLOW, lightAt, litWater, type BakedLight } from "./pipesLight";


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

// --- Shaders ---

const COMMON = /* glsl */ `
  #define UNDER_TINT vec3(${FLOW.underTint.join(", ")})
  #define UNDER_SHOW ${FLOW.underShow.toFixed(3)}
  #define UNDER_ALPHA ${FLOW.underAlpha.toFixed(3)}
  uniform float uTime;
  uniform vec3 uFoam;
  // Live ripples (src/water.ts's simulation): heights in r, the duck's foam trail in b
  uniform sampler2D uRip;
  uniform vec4 uRipBox;    // the simulation's min corner and size, in its own coordinates
  uniform vec2 uRipTexel;
  uniform float uRipOn;
  uniform vec2 uRipLight;  // which way the light falls across the ripples
  uniform float uRipLightK;
  uniform float uFoamCrest;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  /** A line of half-width w round d = 0, antialiased. */
  float aline(float d, float w) { float fw = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - fw, w + fw, abs(d)); }
  /** A soft step. */
  float cut(float edge, float x) { return smoothstep(edge - 0.12, edge + 0.12, x); }
  /**
   * The moving surface pattern at flow coordinates p (x across, y along, units): x = darker patches,
   * z = light ripples. Two scales of noise, stretched along the flow.
   */
  vec3 pattern(vec2 p, float stretch) {
    vec2 q = vec2(p.x * 1.5, p.y * 0.3 / stretch);
    float n = noise(q) * 0.65 + noise(q * vec2(2.3, 2.1) + 7.3) * 0.35;
    float rip = 1.0 - smoothstep(0.0, 0.07, abs(noise(q * 1.7 + 3.1) - 0.5));
    return vec3(smoothstep(0.52, 0.56, n), 0.0, rip);
  }
  /**
   * The live ripples at q (the simulation's coordinates): x = how much their slope catches the light (-1..1),
   * y = foam (the duck's trail, broken into patches as it thins, and breaking crests).
   */
  vec2 ripples(vec2 q) {
    if (uRipOn < 0.5) return vec2(0.0);
    vec2 uv = (q - uRipBox.xy) / uRipBox.zw;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(0.0);
    vec4 c = texture2D(uRip, uv);
    vec2 g = vec2(
      texture2D(uRip, uv + vec2(uRipTexel.x, 0.0)).r - texture2D(uRip, uv - vec2(uRipTexel.x, 0.0)).r,
      texture2D(uRip, uv + vec2(0.0, uRipTexel.y)).r - texture2D(uRip, uv - vec2(0.0, uRipTexel.y)).r);
    float light = clamp(-dot(g, uRipLight) * uRipLightK, -1.0, 1.0);
    float trail = c.b * (0.75 + 0.5 * noise(q * 4.0));
    float foam = max(smoothstep(0.26, 0.4, trail), smoothstep(uFoamCrest, uFoamCrest + 0.08, c.r));
    return vec2(light, foam);
  }
  /** The water's colour and opacity, from its lit colour, the pattern, the ripples, foam (0..1), white water and a sparkle cell. */
  vec4 surface(vec3 base, vec3 pat, vec2 rip, float foam, float white, vec2 sparkleAt) {
    vec3 c = base * (0.92 + 0.12 * pat.x);
    c += base * 0.28 * pat.z;
    // Ripples: soft light on the slopes facing the glow, a little shade on the others
    c += base * 0.42 * smoothstep(0.08, 0.6, rip.x) - base * 0.2 * smoothstep(0.08, 0.6, -rip.x);
    float a = 0.62 + 0.18 * abs(rip.x);
    // A twinkle now and then, fixed to the water so it rides along
    vec2 cell = floor(sparkleAt * 3.0), f = fract(sparkleAt * 3.0) - 0.5;
    float tw = step(0.93, hash(cell)) * step(0.5, sin(uTime * 4.0 + hash(cell + 1.7) * 6.28));
    foam = max(foam, tw * (1.0 - smoothstep(0.06, 0.09, length(f))));
    foam = max(foam, max(white, rip.y));
    foam = clamp(foam, 0.0, 1.0);
    c = mix(c, uFoam, foam);
    a = mix(a, 0.95, foam);
    return vec4(c, a);
  }
  /**
   * The same water seen from underneath (a surge's front from downstream, a lip from the far side): as from under
   * water, the surface mirrors the deep water below it, so it reads as a solid, deeper body with its patterns showing
   * through dimly, rather than a see-through film.
   */
  vec4 underside(vec4 top, vec3 pat) {
    vec3 deep = top.rgb * UNDER_TINT;
    vec3 c = mix(deep, top.rgb, UNDER_SHOW * (0.6 + 0.4 * pat.z));
    return vec4(c, max(top.a, UNDER_ALPHA));
  }
`;

/** Uniforms every water material has: time, foam colour, and the live ripples (off until a simulation is attached). */
function rippleUniforms(): Record<string, THREE.IUniform> {
  return {
    uTime: { value: 0 }, uFoam: { value: new THREE.Color(FLOW.foam) },
    uRip: { value: null }, uRipBox: { value: new THREE.Vector4(0, 0, 1, 1) }, uRipTexel: { value: new THREE.Vector2(1, 1) },
    uRipOn: { value: 0 }, uRipLight: { value: new THREE.Vector2(0.5, -0.8).normalize() }, uRipLightK: { value: FLOW.rippleLight },
    uFoamCrest: { value: WATER.foamCrest },
  };
}

/** A see-through ShaderMaterial in the scene's fog, drawing vertex-coloured (baked-light) water. */
function waterMaterial(vertex: string, fragment: string, uniforms: Record<string, THREE.IUniform> = {}, extra: Partial<THREE.ShaderMaterialParameters> = {}) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, rippleUniforms(), uniforms]),
    vertexShader: vertex,
    fragmentShader: fragment,
    vertexColors: true,
    fog: true,
    side: THREE.DoubleSide,
    transparent: true,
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
  varying vec2 vQ;
  varying vec3 vRow;
  varying float vEdge;
  void main() {
    vColor = color;
    // Along: the phase in "natural streak" units, moving downstream at the water's own speed (still water doesn't move)
    vP = vec2(aFlow.x, (aFlow.y - uTime * aRow.z) * uRef);
    vQ = aFlow.xz; // where on the pipe's ripple simulation (across, along)
    vRow = aRow;
    vEdge = uHalf - abs(aFlow.x);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const PIPE_FRAGMENT = /* glsl */ `
  #include <fog_pars_fragment>
  ${COMMON}
  varying vec3 vColor;
  varying vec2 vP;
  varying vec2 vQ;
  varying vec3 vRow;
  varying float vEdge;
  void main() {
    vec3 pat = pattern(vP, 1.0);
    // Foam hugging both walls, its edge wobbling with the flow
    float wob = noise(vec2(vP.y * 1.3, vP.x > 0.0 ? 3.0 : 9.0)) - 0.5;
    float foam = 1.0 - cut(0.12 + 0.1 * wob + 0.12 * vRow.y, vEdge);
    // A surge's front: blotchy white foam, thickest at the cap
    float blot = noise(vP * vec2(2.2, 1.4) + 11.0);
    foam = max(foam, cut(1.0 - vRow.x, blot * 0.8 + 0.1));
    // White water where it runs fast: streaky froth
    float froth = noise(vec2(vP.x * 3.2, vP.y * 0.35) + 5.0) * 0.75 + noise(vP * vec2(6.0, 1.2)) * 0.25;
    float white = cut(1.0 - 0.4 * vRow.y, froth);
    gl_FragColor = surface(vColor, pat, ripples(vQ), foam, white, vP);
    // (the sheet's back faces are its top: seen from its front, it is seen from underneath)
    if (gl_FrontFacing) gl_FragColor = underside(gl_FragColor, pat);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const FALL_VERTEX = /* glsl */ `
  #include <fog_pars_vertex>
  attribute vec2 aFall; // across (units from the centre), down the fall (0 at the mouth .. 1 at the bottom)
  uniform float uPoolY; // the pool's surface (three.js y)
  varying vec2 vF;
  varying float vUnder;
  void main() {
    vF = aFall;
    vUnder = uPoolY - position.y;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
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
    gl_FragColor = surface(uColor, pat, vec2(0.0), foam, white, p);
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
    vec3 pa = pattern(vXY - f * t0, 1.4);
    vec3 pb = pattern((vXY - f * t1) + vec2(3.7, 1.9), 1.4);
    vec3 pat = mix(pa, pb, abs(2.0 * t0 - 1.0));
    // Crests whiten, troughs deepen, so the big waves read from the camera's height
    vec3 base = vColor * mix(vec3(1.0), vH > 0.0 ? uCrest : uTrough, min(1.0, abs(vH) * 1.6));
    // Foam along the walls, its edge wobbling
    float edge = min(min(vXY.x - uBounds.x, uBounds.y - vXY.x), min(vXY.y - uBounds.z, uBounds.w - vXY.y));
    float wob = noise(vXY * 1.2 + uTime * 0.3) - 0.5;
    float foam = 1.0 - cut(0.14 + 0.1 * wob, edge);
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
    // Big wave crests break into foam
    white = max(white, cut(0.6, vH * 1.6 + 0.25 * noise(vXY * 3.0)));
    gl_FragColor = surface(base, pat, ripples(vXY), foam, white, vXY - vFlow * uTime);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

/** a / b, channel by channel. */
function ratio(a: THREE.Color, b: THREE.Color) { return new THREE.Color(a.r / b.r, a.g / b.g, a.b / b.b); }

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/**
 * A live ripple simulation (src/water.ts's) over a rectangle: the chamber's pool, or one pipe's water laid flat
 * (across, along). Gathers the duck's pushes between steps, runs at the bath's steps per second, and reads the
 * ripples under the duck back so it can bob on them.
 */
class RippleLayer {
  readonly sim: RippleSim;
  private time = 0;
  private readonly pending = new Map<DropKind, Drop>();
  hull: HullWater = { ...HULL_CALM };
  private hullRead = false;
  private readonly hullBuf = new Uint16Array(4 * HULL_PATCH * HULL_PATCH);
  readonly cell: { x: number; y: number };

  constructor(renderer: THREE.WebGLRenderer, readonly box: { minX: number; minY: number; maxX: number; maxY: number }, private readonly sync: boolean, advect?: THREE.Texture) {
    const hx = (box.maxX - box.minX) / 2, hy = (box.maxY - box.minY) / 2;
    // At least as many cells as the patch read back under the duck, each way (a narrow pipe gets finer cells across)
    const res = { x: Math.max(HULL_PATCH, Math.ceil((2 * hx) / FLOW.rippleCell)), y: Math.max(HULL_PATCH, Math.ceil((2 * hy) / FLOW.rippleCell)) };
    this.cell = { x: (2 * hx) / res.x, y: (2 * hy) / res.y };
    const shared = {
      uBox: { value: new THREE.Vector4(box.minX + hx, box.minY + hy, hx, hy) },
      // The opening stops a cell short of the edges: those cells stay still, so ripples bounce off the walls
      uOpening: { value: new THREE.Vector3(hx - this.cell.x, hy - this.cell.y, 0.1) },
      uTexel: { value: new THREE.Vector2(1 / res.x, 1 / res.y) },
    };
    this.sim = new RippleSim(renderer, shared, res, advect);
  }

  /** Point a water material at this simulation. */
  attach(m: THREE.ShaderMaterial, light?: THREE.Vector2) {
    m.uniforms.uRip.value = this.sim.texture;
    m.uniforms.uRipBox.value.set(this.box.minX, this.box.minY, this.box.maxX - this.box.minX, this.box.maxY - this.box.minY);
    m.uniforms.uRipTexel.value.set(1 / this.sim.res.x, 1 / this.sim.res.y);
    m.uniforms.uRipOn.value = 1;
    if (light) m.uniforms.uRipLight.value.copy(light);
  }

  /** Advance by dt: the duck's pushes (null: it isn't on this water) and any extra ones. Returns true if it stepped. */
  step(dt: number, duck: WaterInput | null) {
    if (!(dt > 0)) return false;
    for (const d of duck ? waterDrops(duck, dt) : []) {
      const p = this.pending.get(d.kind);
      if (p) { p.x = d.x; p.y = d.y; p.radius = d.radius; p.amount += d.amount; } else this.pending.set(d.kind, d);
    }
    const before = Math.floor(this.time * WATER.stepsPerSecond);
    this.time += dt;
    const steps = Math.min(WATER.maxStepsPerFrame, Math.floor(this.time * WATER.stepsPerSecond) - before);
    if (steps <= 0) return false;
    this.sim.step(KINDS.flatMap((k) => this.pending.get(k) ?? []), steps);
    this.pending.clear();
    if (duck) this.readHull(duck.pos.x, duck.pos.y, duck.heading); else this.hull = { ...HULL_CALM };
    return true;
  }

  /** Fetch the patch of ripples around the duck and fit its hull to them (as the bath does). */
  private readHull(x: number, y: number, heading: number) {
    if (this.hullRead) return;
    const { x: cw, y: ch } = this.cell, res = this.sim.res;
    const i0 = THREE.MathUtils.clamp(Math.round((x - this.box.minX) / cw - HULL_PATCH / 2), 0, res.x - HULL_PATCH);
    const j0 = THREE.MathUtils.clamp(Math.round((y - this.box.minY) / ch - HULL_PATCH / 2), 0, res.y - HULL_PATCH);
    const fit = () => {
      const heights = new Float32Array(HULL_PATCH * HULL_PATCH);
      for (let k = 0; k < heights.length; k++) heights[k] = THREE.DataUtils.fromHalfFloat(this.hullBuf[k * 4]) * WATER.heightScale;
      this.hull = hullFit(heights, HULL_PATCH, HULL_PATCH, this.box.minX + (i0 + 0.5) * cw, this.box.minY + (j0 + 0.5) * ch, cw, ch, x, y, heading);
    };
    const done = this.sim.read(i0, j0, HULL_PATCH, HULL_PATCH, this.hullBuf, this.sync);
    if (!done) { fit(); return; }
    this.hullRead = true;
    done.then(fit, () => {}).finally(() => { this.hullRead = false; });
  }

  clear() { this.sim.clear(); this.pending.clear(); this.hull = { ...HULL_CALM }; }
  peak() { return this.sim.peak(); }
}

interface Sheet { pipe: Pipe; index: number; mesh: THREE.Mesh; rows: number; laid: Float32Array; frames: { pos: THREE.Vector3; up: THREE.Vector3; right: THREE.Vector3; tangent: THREE.Vector3; s: number; bank: number }[]; phase: [number, number] }
interface Fall { pipe: Pipe; index: number; mesh: THREE.Mesh; spot: FallSpot; mouthZ: number }

/** Where on a sheet (across from its banked centre, units) a point round the pipe sits, `angle` degrees from the bottom. */
export function acrossAt(angle: number, bankRad: number, rad = PIPES.radius - PIPES.depth) {
  return rad * (THREE.MathUtils.degToRad(angle) - bankRad);
}

/** Options: `ripples` runs the live ripple simulations (off for most play tests, like the bath); `sync` reads them back at once (test mode). */
export interface PipesWaterOptions { ripples: boolean; sync: boolean }

/**
 * All the pipes level's water: build once, then `update(dt)` each frame. The duck's bob and tilt on the
 * ripples is in `float` (its height and pitch), for the view to add to the duck.
 */
export class PipesWater {
  readonly pool: THREE.Mesh;
  readonly float = new Float();
  /** Each pipe's sheet, by its index in level.pipes (none for the long pipe's pieces not drawn, or no longer drawn). */
  private readonly sheets: (Sheet | undefined)[] = [];
  private readonly falls: Fall[] = [];
  private readonly materials: THREE.ShaderMaterial[] = [];
  private readonly poolMat: THREE.ShaderMaterial;
  private poolVersion = -1;
  /** Live ripples: the chamber's, and the pipes' (one simulation, for the pipe the duck is in). */
  private readonly chamberRipples?: RippleLayer;
  private readonly pipeRipples?: RippleLayer;
  private readonly advect?: { tex: THREE.DataTexture; data: Uint16Array };
  private ripplePipe = -1;
  /** Soap foam: the chamber's, and the current pipe's (laid out flat: x across, y along). */
  readonly chamberFoam: Foam;
  pipeFoam: Foam;
  private pipeFoamFor = -1;
  private readonly chamberFoamView: FoamView;
  private readonly pipeFoamView: FoamView;
  private readonly pipeFoamCtx: { foam: Foam };
  private last = { bump: 0, squeak: 0, mode: "" };
  time = 0;

  constructor(private readonly level: PipesLevel, private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer, private readonly b: ToThree, lights: BakedLight[], opts: PipesWaterOptions) {
    const water = new THREE.Color(GLOW.water);
    // --- The sheets down each fixed pipe (the long pipe's pieces get theirs as they're drawn: addPipe) ---
    for (let i = 0; i < PIPE_SPECS.length; i++) this.addPipe(i, lights);

    // --- Falls: wherever a pipe pours out above the chamber's water ---
    level.pipes.forEach((pipe, index) => {
      if (pipe.spec.next !== "chamber") return;
      const end = pipe.samples[pipe.samples.length - 1];
      const mouthZ = end.pos.z - waterRadius(pipe);
      if (mouthZ - CHAMBER.z < FLOW.fallMinDrop) return;
      const path = fallPath(pipe, CHAMBER.z - 0.3);
      const half = sheetHalf(pipe) * 0.6, n = 5, rows = path.length;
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
      const mat = waterMaterial(FALL_VERTEX, FALL_FRAGMENT, {
        uColor: { value: lit }, uHalf: { value: half * 1.2 }, uSpeed: { value: 2.5 + end.water }, uPoolY: { value: CHAMBER.z },
      }, { vertexColors: false });
      this.materials.push(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 2;
      scene.add(mesh);
      this.falls.push({ pipe, index, mesh, mouthZ, spot: { x: foot.x, y: foot.y, width: half * 2, on: true } });
    });

    // --- The chamber's pool, with a pale stone floor to see through to ---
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
    this.poolMat = waterMaterial(POOL_VERTEX, POOL_FRAGMENT, {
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
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(cw, cd, 24, 20).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ vertexColors: true }));
    floor.position.copy(b(cx, cy, c.z - 0.9));
    bake(floor, "#B9B2A0", lights, () => 1);
    scene.add(floor);

    // --- Live ripples, as in the bath ---
    if (opts.ripples && canRenderHalfFloat(renderer)) {
      this.chamberRipples = new RippleLayer(renderer, CHAMBER, opts.sync);
      this.chamberRipples.attach(this.poolMat, new THREE.Vector2(0.45, 0.9).normalize()); // lit from the far wall, towards the camera
      // One simulation sized for the longest pipe; a shorter one uses its start (the rest is never drawn)
      // (and for the longest piece the long pipe might make)
      const longest = Math.max(40, ...level.pipes.map((p) => p.length));
      const rows = Math.ceil(longest / FLOW.rippleCell);
      const data = new Uint16Array(rows * 4);
      const tex = new THREE.DataTexture(data, 1, rows, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      this.advect = { tex, data };
      // Wide enough for the widest pipe's water; a narrower pipe uses the middle of it
      const widest = Math.max(...level.pipes.map(sheetHalf));
      this.pipeRipples = new RippleLayer(renderer, { minX: -widest, maxX: widest, minY: 0, maxY: longest }, opts.sync, tex);
    } else if (opts.ripples) console.warn("Pipes ripples are off: this browser can't render to half-float textures.");

    // --- Soap foam and bubbles, as in the bath (?foam=mix) ---
    const fall0 = this.falls[0]?.spot;
    this.chamberFoam = new Foam(CHAMBER, 11, fall0, FLOW.chamberFoam, foamOptions("mix"));
    this.chamberFoamView = makeFoamView("mix", {
      scene, renderer, b, foam: this.chamberFoam, z: CHAMBER.z,
      rise: (x, y) => level.flood + level.chamberWaves.heightAt(x, y),
    });
    this.pipeFoam = this.makePipeFoam(0);
    this.pipeFoamFor = 0;
    // The pipe's foam lives on its water laid flat (x across, y along); drawn back onto the curved sheet
    this.pipeFoamCtx = { scene, renderer, b: (x: number, y: number, z: number) => this.onSheet(this.pipeFoamFor, x, y, z), foam: this.pipeFoam, z: 0 } as { foam: Foam };
    this.pipeFoamView = makeFoamView("mix", this.pipeFoamCtx as Parameters<typeof makeFoamView>[1]);
  }

  /** Lay a sheet of water down pipe `index`, lit by `lights`. */
  addPipe(index: number, lights: BakedLight[]) {
    const pipe = this.level.pipes[index], b = this.b, scene = this.scene;
    const water = new THREE.Color(GLOW.water);
    const halfWidth = sheetHalf(pipe), wr = waterRadius(pipe), wall = radiusOf(pipe.spec);
    const rows = Math.ceil(pipe.length / FLOW.rowEvery) + 1, n = SHEET_COLUMNS;
    const frames: Sheet["frames"] = [];
    const speeds: number[] = [];
    for (let r = 0; r < rows; r++) {
      const s = Math.min(pipe.length, r * FLOW.rowEvery), p = pipe.at(s);
      frames.push({ pos: p.pos, up: p.up, right: p.right, tangent: p.tangent, s, bank: 0 });
      speeds.push(p.water);
    }
    // The streaks carry on across the joint from the pipe before (or into the pipe after, if only that one is drawn yet)
    const phase = flowPhase(speeds, FLOW.rowEvery);
    const before = this.sheets[this.feeder(index)], after = this.sheets[this.nextOf(index)];
    const shift = before ? before.phase[1] : after ? after.phase[0] - phase[rows - 1] : 0;
    for (let r = 0; r < rows; r++) phase[r] += shift;
    this.banksFor(index, frames).forEach((b, r) => { frames[r].bank = b; });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(rows * n * 3), 3));
    const flow = new Float32Array(rows * n * 3), row = new Float32Array(rows * n * 3), cols = new Float32Array(rows * n * 3);
    const up = new THREE.Vector3(), col = new THREE.Color();
    for (let r = 0; r < rows; r++) {
      const p = pipe.at(frames[r].s);
      const at = p.pos.clone().addScaledVector(p.up, -wr);
      litWater(lightAt(b(at.x, at.y, at.z), up.set(p.up.x, p.up.z, -p.up.y), 1, lights, col), water, col);
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        flow.set([sheetColumn(c, wr, wall, halfWidth).across, phase[r], frames[r].s], i * 3);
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
    const mat = waterMaterial(PIPE_VERTEX, PIPE_FRAGMENT, { uRef: { value: FLOW.refSpeed }, uHalf: { value: halfWidth + FLOW.lipAcross } });
    this.materials.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    scene.add(mesh);
    this.sheets[index] = { pipe, index, mesh, rows, frames, laid: new Float32Array(rows * 3).fill(NaN), phase: [phase[0], phase[rows - 1]] };
    // Its neighbours bank again, now that they meet it
    for (const i of [this.feeder(index), this.nextOf(index)]) this.bank(i);
    }

  /** The pipe that runs into pipe `index` (-1 if none, or it's gone). */
  private feeder(index: number) {
    const level = this.level;
    for (let i = level.pipes.length - 1; i >= 0; i--) if (i !== index && !level.retired.has(i) && level.pipeIndex(level.pipes[i].spec.next) === index) return i;
    return -1;
  }

  /** The pipe that pipe `index` runs into (-1 if it pours out into the chamber or the garden, or that piece isn't made). */
  private nextOf(index: number) {
    const level = this.level, next = level.pipes[index].spec.next;
    if (next === "chamber" || next === "daylight") return -1;
    const i = level.pipeIndex(next);
    return i < 0 || level.retired.has(i) ? -1 : i;
  }

  /** Bank pipe `index`'s sheet round its bends, meeting the banking of the pipes it joins (and lay it again). */
  private bank(index: number) {
    const w = this.sheets[index];
    if (!w) return;
    this.banksFor(index, w.frames).forEach((b, r) => { w.frames[r].bank = b; });
    w.laid.fill(NaN);
  }

  /** The banking (radians) down pipe `index` at each of `frames`, meeting the pipes it joins. */
  private banksFor(index: number, frames: readonly { s: number }[]) {
    const level = this.level, pipe = level.pipes[index];
    const rad = (p: Pipe, s: number) => { const q = p.at(s); return THREE.MathUtils.degToRad(bankAngle(q.bend, q.water)); };
    const raw = frames.map((f) => rad(pipe, f.s));
    const before = this.feeder(index), after = this.nextOf(index);
    // Where two pipes meet, both bank to the same angle: halfway between theirs
    const startTo = before >= 0 ? (raw[0] + rad(level.pipes[before], level.pipes[before].length)) / 2 : undefined;
    const endTo = after >= 0 ? (raw[raw.length - 1] + rad(level.pipes[after], 0)) / 2 : undefined;
    return joinBanks(raw, startTo, endTo);
  }

  /** Take away pipe `index`'s sheet (a piece of the long pipe no longer drawn). */
  removePipe(index: number) {
    const w = this.sheets[index];
    if (!w) return;
    this.scene.remove(w.mesh);
    w.mesh.geometry.dispose();
    const m = w.mesh.material as THREE.ShaderMaterial;
    m.dispose();
    this.materials.splice(this.materials.indexOf(m), 1);
    this.sheets[index] = undefined;
    if (this.ripplePipe === index) this.ripplePipe = -1;
    if (this.pipeFoamFor === index) {
      this.pipeFoamFor = 0;
      this.pipeFoam = this.pipeFoamCtx.foam = this.makePipeFoam(0);
    }
  }

  /** Foam for a pipe, spread along it: x across the middle of its water, y along. */
  private makePipeFoam(index: number) {
    const pipe = this.level.pipes[index], w = sheetHalf(pipe) * 0.55;
    const count = Math.min(FLOW.pipeFoamMax, Math.round(pipe.length * FLOW.pipeFoam));
    return new Foam({ minX: -w, maxX: w, minY: 0, maxY: pipe.length }, 13 + index, undefined, count, foamOptions("mix"));
  }

  /** A point on pipe `index`'s water (x across from the sheet's centre, y along), `z` above the surface, in three.js space. */
  private onSheet(index: number, x: number, y: number, z: number) {
    const w = this.sheets[index]!, n = w.rows;
    const f = w.frames[THREE.MathUtils.clamp(Math.round(y / FLOW.rowEvery), 0, n - 1)];
    const p = w.pipe.at(y);
    const rad = waterRadius(w.pipe) - this.level.levelAt(index, y) + FLOW.sheetDrop - z;
    const a = f.bank + x / waterRadius(w.pipe);
    const ca = Math.cos(a), sa = Math.sin(a);
    return this.b(p.pos.x + rad * (-ca * p.up.x + sa * p.right.x), p.pos.y + rad * (-ca * p.up.y + sa * p.right.y), p.pos.z + rad * (-ca * p.up.z + sa * p.right.z));
  }

  /**
   * How deep under the pipes' water a point is (Blender xyz; units, negative = in the air above it), going by the
   * cross-section of water it is in (the nearest row of a drawn sheet). Points in no pipe's water are in the air.
   */
  depthAt(point: THREE.Vector3) {
    let best = -Infinity;
    const d = new THREE.Vector3();
    for (const w of this.sheets) {
      if (!w) continue;
      const wall = radiusOf(w.pipe.spec);
      // (the row whose cross-section the point is in: nearest along the pipe)
      let row = -1, along = FLOW.rowEvery * 0.75;
      for (let r = 0; r < w.rows; r++) {
        d.subVectors(point, w.frames[r].pos);
        const t = Math.abs(d.dot(w.frames[r].tangent));
        if (t < along && d.lengthSq() < (wall + 0.5) ** 2) { along = t; row = r; }
      }
      if (row < 0) continue;
      const f = w.frames[row];
      d.subVectors(point, f.pos);
      const x = d.dot(f.right), y = -d.dot(f.up);
      // Between this row and the next one along, as the surface is drawn
      const other = THREE.MathUtils.clamp(row + Math.sign(d.dot(f.tangent)), 0, w.rows - 1), k = Math.min(1, along / FLOW.rowEvery);
      const radOf = (r: number) => (Number.isNaN(w.laid[r * 3]) ? waterRadius(w.pipe) + FLOW.sheetDrop : w.laid[r * 3]);
      const rad = THREE.MathUtils.lerp(radOf(row), radOf(other), k), bank = THREE.MathUtils.lerp(f.bank, w.frames[other].bank, k);
      best = Math.max(best, underWater(Math.hypot(x, y), Math.atan2(x, y) - bank, rad, wall));
    }
    return best;
  }

  /**
   * Where on pipe `index`'s drawn water a floating thing sits, `s` along and `angle` degrees round the wall (Blender
   * xyz), and the water's up there: its surface as drawn (lifted by surges, banked, up the lips), so the duck sits in
   * it rather than on the gameplay's simpler water line. Undefined if the pipe has no water drawn.
   */
  surfaceAt(index: number, s: number, angle: number) {
    const w = this.sheets[index];
    if (!w) return undefined;
    const p = w.pipe.at(s), wall = radiusOf(w.pipe.spec);
    const k = THREE.MathUtils.clamp(s / FLOW.rowEvery, 0, w.rows - 1), r0 = Math.floor(k), r1 = Math.min(w.rows - 1, r0 + 1);
    const bank = THREE.MathUtils.lerp(w.frames[r0].bank, w.frames[r1].bank, k - r0);
    // (between rows as drawn, not the exact water line: at a surge's sharp crest they differ)
    const radOf = (r: number) => (Number.isNaN(w.laid[r * 3]) ? waterRadius(w.pipe) - this.level.levelAt(index, w.frames[r].s) + FLOW.sheetDrop : w.laid[r * 3]);
    const rad = THREE.MathUtils.lerp(radOf(r0), radOf(r1), k - r0);
    const a = THREE.MathUtils.degToRad(angle);
    // Up a wall past the water's edge there's no water: it rests where the water would be, at its edge's height
    const d = Math.min(surfaceRadius(a - bank, rad, wall), wall);
    const out = p.up.clone().multiplyScalar(-Math.cos(a)).addScaledVector(p.right, Math.sin(a));
    return { pos: p.pos.clone().addScaledVector(out, d), up: out.negate() };
  }

  /** How far surfaceAt strays from pipe `index`'s drawn water, at worst (units), checked at the middle of each row. */
  surfaceError(index: number) {
    const w = this.sheets[index];
    if (!w) return NaN;
    const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute, mid = (SHEET_COLUMNS - 1) / 2;
    let worst = 0;
    for (let r = 0; r < w.rows; r++) {
      const at = this.surfaceAt(index, w.frames[r].s, THREE.MathUtils.radToDeg(w.frames[r].bank))!.pos;
      const i = r * SHEET_COLUMNS + mid;
      worst = Math.max(worst, at.distanceTo(new THREE.Vector3(pos.getX(i), -pos.getZ(i), pos.getY(i))));
    }
    return worst;
  }

  /** How far the water's edges in pipe `index` stop short of its wall, at worst (units; negative = tucked into the wall). */
  edgeGap(index: number) {
    const w = this.sheets[index];
    if (!w) return NaN;
    const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute, n = SHEET_COLUMNS, wall = radiusOf(w.pipe.spec);
    let worst = -Infinity;
    const p = new THREE.Vector3();
    for (let r = 0; r < w.rows; r++) for (const c of [0, n - 1]) {
      // (three.js xyz back to Blender's)
      p.set(pos.getX(r * n + c), -pos.getZ(r * n + c), pos.getY(r * n + c)).sub(w.frames[r].pos);
      p.addScaledVector(w.frames[r].tangent, -p.dot(w.frames[r].tangent));
      worst = Math.max(worst, wall - p.length());
    }
    return worst;
  }

  /** Where the falls land now, and whether each is pouring (a fall under the flood is drowned). */
  fallSpots(): FallSpot[] { return this.falls.map((f) => f.spot); }

  /** Share of the current pipe's foam in its last fifth (it comes round again from upstream, so it never piles up there). */
  pipeFoamAtEnd() {
    const len = this.level.pipes[this.pipeFoamFor].length, P = this.pipeFoam.puffs;
    return P.length ? P.filter((p) => p.y > len * 0.8).length / P.length : 0;
  }

  /** Are the live ripples running? (Off with ?water=flat, or where the GPU can't run them.) */
  get ripples() { return !!this.chamberRipples; }
  /** Tallest ripple (simulation units) on the chamber's water and on the current pipe's: slow, for tests. */
  ripplePeak() { return { chamber: this.chamberRipples?.peak() ?? 0, pipe: this.pipeRipples?.peak() ?? 0 }; }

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
    this.stepDuckWater(dt);
  }

  /** The duck on the water: its pushes on the ripples, the foam it shoves aside, and its bob on the ripples. */
  private stepDuckWater(dt: number) {
    const level = this.level;
    // (in a pipe with its water drawn: the long pipe's pieces get theirs a frame after they're made)
    const inPipe = level.mode === "pipe" && !!this.sheets[level.pipe], inChamber = level.mode === "chamber";
    const squeak = level.squeak > this.last.squeak + 1e-6;
    // Landing on the water (from the plughole or the spout) is a splash
    const landed = (inPipe || inChamber) && (this.last.mode === "fall" || this.last.mode === "air");
    if (dt > 0) { this.last.squeak = level.squeak; this.last.mode = level.mode; }

    // In a pipe: the duck's place and motion on its water laid flat, relative to the drifting surface
    let pipeDuck: WaterInput | null = null, foamDuck: { x: number; y: number; vx: number; vy: number } | undefined;
    if (inPipe) {
      const sheet = this.sheets[level.pipe]!;
      const f = sheet.frames[THREE.MathUtils.clamp(Math.round(level.s / FLOW.rowEvery), 0, sheet.rows - 1)];
      const x = acrossAt(level.angle, f.bank, waterRadius(sheet.pipe));
      const across = level.angleVel * waterRadius(sheet.pipe);
      const along = level.v - FLOW.trailDrift * level.waterAt(level.pipe, level.s);
      const heading = Math.atan2(level.facing, across / Math.max(1, Math.abs(level.v)));
      pipeDuck = {
        pos: new THREE.Vector2(x, level.s), vel: new THREE.Vector2(across, along), heading, heaveVel: this.float.heaveVel,
        bump: landed ? 1 : 0, squeak, runUp: level.surfing ? 1 : 0,
      };
      foamDuck = { x, y: level.s, vx: across, vy: level.v };
    }
    let chamberDuck: WaterInput | null = null;
    const sim = level.chamberSim;
    if (inChamber) {
      const bump = sim.bump > this.last.bump + 1e-6 ? sim.bump : landed ? 1 : 0;
      chamberDuck = {
        pos: sim.pos, vel: sim.vel.clone().sub(sim.flow), heading: sim.heading, heaveVel: this.float.heaveVel,
        bump, squeak, runUp: Math.max(sim.runUp, sim.surfing ? 1 : 0),
      };
    }
    if (dt > 0) this.last.bump = sim.bump;
    // The spout's fall pounds the pool like the bath's tap
    const fall = this.falls[0];
    const tap = fall?.spot.on ? { x: fall.spot.x, y: fall.spot.y, level: 0.8, t: this.time } : undefined;
    this.chamberRipples?.step(dt, chamberDuck ? { ...chamberDuck, tap } : tap ? { pos: new THREE.Vector2(-99, -99), vel: new THREE.Vector2(), heading: 0, heaveVel: 0, bump: 0, squeak: false, tap } : null);

    // The pipes' ripples follow the duck from pipe to pipe, carried downstream with the water
    if (this.pipeRipples && this.advect && inPipe && level.pipe !== this.ripplePipe) {
      this.ripplePipe = level.pipe;
      this.pipeRipples.clear();
      const pipe = level.pipes[level.pipe], rows = this.advect.data.length / 4, len = this.pipeRipples.box.maxY;
      for (let r = 0; r < rows; r++) {
        const s = ((r + 0.5) / rows) * len;
        const v = s <= pipe.length ? FLOW.trailDrift * pipe.at(s).water : 0;
        this.advect.data[r * 4] = THREE.DataUtils.toHalfFloat(v / WATER.stepsPerSecond / len);
      }
      this.advect.tex.needsUpdate = true;
      this.sheets.forEach((w, i) => { if (!w) return; if (i === level.pipe) this.pipeRipples!.attach(w.mesh.material as THREE.ShaderMaterial, new THREE.Vector2(0.3, -1).normalize()); else (w.mesh.material as THREE.ShaderMaterial).uniforms.uRipOn.value = 0; });
    }
    if (this.pipeRipples && this.ripplePipe >= 0) this.pipeRipples.step(dt, pipeDuck);
    // Keep the drawn textures current (the simulation ping-pongs between two)
    if (this.chamberRipples) this.poolMat.uniforms.uRip.value = this.chamberRipples.sim.texture;
    if (this.pipeRipples && this.ripplePipe >= 0) (this.sheets[this.ripplePipe]!.mesh.material as THREE.ShaderMaterial).uniforms.uRip.value = this.pipeRipples.sim.texture;

    // Soap foam: the chamber's drifts with the pool, the pipe's with its water; the duck shoves it aside
    const drain = !level.sock.plugged, spots = this.fallSpots(), out = new THREE.Vector2();
    this.chamberFoam.step(dt, inChamber ? { x: sim.pos.x, y: sim.pos.y, vx: sim.vel.x, vy: sim.vel.y } : undefined, (x, y) => {
      poolFlow(x, y, spots, drain, out);
      const w = level.chamberWaves.flowAt(x, y);
      return { flowX: out.x * 0.7 + w.flowX, flowY: out.y * 0.7 + w.flowY };
    });
    this.chamberFoamView.update();
    if (inPipe && level.pipe !== this.pipeFoamFor) {
      this.pipeFoamFor = level.pipe;
      this.pipeFoam = this.pipeFoamCtx.foam = this.makePipeFoam(level.pipe);
    }
    const fp = level.pipes[this.pipeFoamFor];
    this.pipeFoam.step(dt, inPipe ? foamDuck : undefined, (_x, y) => ({ flowX: 0, flowY: FLOW.foamDrift * level.waterAt(this.pipeFoamFor, Math.min(fp.length, Math.max(0, y))) }));
    // Foam that reaches the end of the pipe comes round again from upstream, so there's always some about
    for (const p of this.pipeFoam.puffs) {
      if (p.y > fp.length - 0.6) { p.y = 0.3 + 2 * Math.random(); p.vy = 0; p.shown = 0.01; }
    }
    this.pipeFoamView.update();

    // The duck bobs and tips on the ripples under it
    const layer = inPipe ? this.pipeRipples : inChamber ? this.chamberRipples : undefined;
    const duck = inPipe ? pipeDuck : chamberDuck;
    if (duck) {
      this.float.ride({ height: 0, slopeX: 0, slopeY: 0 }, duck.heading, layer?.hull ?? HULL_CALM);
      this.float.update(dt, duck.vel, duck.heading, inChamber ? sim.bump : landed ? 1 : 0, level.squeak, inChamber ? sim.isStill : false);
    }
  }

  /** Lay each pipe's water sheet: lifted where surges are, banked round bends, foamy on surge fronts, still where flooded.
   *  Only rows whose water changed since last frame are rewritten and sent to the GPU (most of the level is calm). */
  private laySheets() {
    const level = this.level, n = SHEET_COLUMNS;
    for (const w of this.sheets) {
      if (!w) continue;
      const wall = radiusOf(w.pipe.spec), half = sheetHalf(w.pipe);
      const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const row = w.mesh.geometry.getAttribute("aRow") as THREE.BufferAttribute;
      let first = -1, last = -1;
      for (let r = 0; r < w.rows; r++) {
        const f = w.frames[r];
        const rad = waterRadius(w.pipe) - level.levelAt(w.index, f.s) + FLOW.sheetDrop;
        const foam = surgeFoam(level.surges, w.index, f.s, (g) => level.behindFront(g, w.index, f.s)), still = level.flooded(w.index, f.s) ? 0 : 1;
        const k = r * 3;
        if (Math.abs(w.laid[k] - rad) < 1e-4 && Math.abs(w.laid[k + 1] - foam) < 1e-3 && w.laid[k + 2] === still) continue;
        w.laid[k] = rad; w.laid[k + 1] = foam; w.laid[k + 2] = still;
        if (first < 0) first = r;
        last = r;
        for (let c = 0; c < n; c++) {
          const col = sheetColumn(c, rad, wall, half), a = f.bank + col.angle, d = col.radius;
          const ca = Math.cos(a), sa = Math.sin(a);
          const x = f.pos.x + d * (-ca * f.up.x + sa * f.right.x);
          const y = f.pos.y + d * (-ca * f.up.y + sa * f.right.y);
          const z = f.pos.z + d * (-ca * f.up.z + sa * f.right.z);
          pos.setXYZ(r * n + c, x, z, -y);
          row.setX(r * n + c, foam); row.setZ(r * n + c, still);
        }
      }
      if (first < 0) continue;
      // Send only the changed span of rows
      for (const attr of [pos, row]) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(first * n * attr.itemSize, (last - first + 1) * n * attr.itemSize);
        attr.needsUpdate = true;
      }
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
