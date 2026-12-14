/**
 * The tub's water: a live ripple simulation on the GPU, drawn in the game's flat cel colours.
 * Waves travel a little slower than a paddling duck, so a V wake opens behind it, and its flanks
 * leave a foam trail that spreads and fades. Bumps and squeaks send out rings that bounce off the
 * tub sides. Foam also hugs the duck and the sides.
 *
 * What the duck does to the water is plain logic (`waterDrops`), so unit tests can check it;
 * the simulation itself runs in shaders. Positions are Blender xy.
 */
import * as THREE from "three";
import { AMBIENT, PALETTE, SUN, sunDirection } from "./style";
import { M, TUB, TUB_WATER } from "./bathroom";
import type { Waves } from "./waves";

/** The visible opening inside the rim (half-size, corner radius), and the water box reaching just under the rim. */
const OPENING = { hx: TUB_WATER.maxX - TUB.bevel, hy: TUB_WATER.maxY - TUB.bevel, r: 0.06 * M };
export const WATER_BOX = { cx: 0, cy: 0, hx: TUB_WATER.maxX + 0.06, hy: TUB_WATER.maxY + 0.06 };

export const WATER = {
  /** Simulation grid (cells). One cell is about 0.036 units (3.6 mm). */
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
export interface Drop { kind: DropKind; x: number; y: number; radius: number; amount: number; foam?: boolean }
export type DropKind = "bow" | "stern" | "bob" | "bump" | "squeak" | "foamL" | "foamR" | "foamBow" | "tap" | "tapFoam";
export const KINDS: DropKind[] = ["bow", "stern", "bob", "bump", "squeak", "foamL", "foamR", "foamBow", "tap", "tapFoam"];
export const MAX_DROPS = KINDS.length;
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

const shapes = /* glsl */ `
  uniform vec4 uBox;           // cx, cy, hx, hy
  uniform vec3 uOpening;       // hx, hy, corner radius
  float sdRoundRect(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
`;

const surfaceVertex = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>
  ${shapes}
  uniform sampler2D uHeight;
  uniform float uHeightScale;
  uniform sampler2D uSwell;
  uniform vec4 uSwellBox;      // minX, minY, width, depth of the big-wave grid
  uniform float uSwellRim;     // highest a big wave may stand against the sides (units)
  varying vec2 vP;
  varying vec2 vUv;
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    vUv = uv;
    vP = uBox.xy + (uv * 2.0 - 1.0) * uBox.zw;
    // Big waves keep below the rim where they meet the sides (the tub is full, so a cartoon crest would poke through)
    float swell = texture2D(uSwell, (vP - uSwellBox.xy) / uSwellBox.zw).r;
    float side = sdRoundRect(vP - uBox.xy, uOpening.xy, uOpening.z);
    swell = min(swell, uSwellRim + 2.0 * (1.0 - smoothstep(-0.9, -0.1, side)));
    transformed.z += texture2D(uHeight, uv).r * uHeightScale + swell;
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
  }
`;

const surfaceFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform vec3 uSunColor;
  uniform float uAmbient;
  uniform float uSun;
  uniform vec2 uSunDir;        // sun direction across the water (Blender xy)
  uniform sampler2D uHeight;
  uniform vec2 uTexel;
  uniform float uTime;
  uniform vec3 uDuck;          // x, y, heading
  uniform float uFoamCrest;
  uniform sampler2D uSwell;
  uniform vec4 uSwellBox;
  uniform vec2 uSwellTexel;    // one big-wave cell, in units
  uniform float uSwellFoam;
  uniform float uSwellBands;
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${shapes}
  varying vec2 vP;
  varying vec2 vUv;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float line(float d, float w) { return 1.0 - smoothstep(w - 0.006, w + 0.006, abs(d)); }

  void main() {
    vec2 p = vP;
    // Deeper colour in the middle, lighter shallow band near the sides
    float side = sdRoundRect(p - uBox.xy, uOpening.xy, uOpening.z);
    vec3 c = mix(uDeep, uColor, smoothstep(-0.7, -0.15, side));

    // Hard light bands from the slope: faces turned to the sun lighter, faces turned away darker
    float h = texture2D(uHeight, vUv).r;
    vec2 grad = 1.2 * vec2(
      texture2D(uHeight, vUv + vec2(uTexel.x, 0.0)).r - texture2D(uHeight, vUv - vec2(uTexel.x, 0.0)).r,
      texture2D(uHeight, vUv + vec2(0.0, uTexel.y)).r - texture2D(uHeight, vUv - vec2(0.0, uTexel.y)).r);
    // Big waves: their slopes band the light too, and their tops turn white
    vec2 su = (p - uSwellBox.xy) / uSwellBox.zw, sd = uSwellTexel / uSwellBox.zw;
    float swell = texture2D(uSwell, su).r;
    vec2 swellGrad = vec2(
      texture2D(uSwell, su + vec2(sd.x, 0.0)).r - texture2D(uSwell, su - vec2(sd.x, 0.0)).r,
      texture2D(uSwell, su + vec2(0.0, sd.y)).r - texture2D(uSwell, su - vec2(0.0, sd.y)).r) / (2.0 * uSwellTexel);
    grad += uSwellBands * swellGrad;
    float s = -dot(grad, uSunDir);
    c = mix(c, uColor * 1.12 + 0.05, smoothstep(0.05, 0.08, s));
    c = mix(c, uDeep * 0.9, smoothstep(0.05, 0.08, -s));

    // Foam: high crests, glints on the steepest sunny faces, round the duck, along the sides, sparkles
    float foam = smoothstep(uFoamCrest, uFoamCrest + 0.05, h);
    foam = max(foam, smoothstep(uSwellFoam, uSwellFoam + 0.04, swell) * (0.6 + 0.8 * noise(p * 5.0 + uTime * 0.5)));
    // The foam trail, broken up into patches as it thins out
    float trail = texture2D(uHeight, vUv).b * (0.55 + 0.9 * noise(p * 9.0));
    foam = max(foam, smoothstep(0.32, 0.38, trail));
    foam = max(foam, smoothstep(0.30, 0.34, s));
    vec2 fwd = vec2(cos(uDuck.z), sin(uDuck.z));
    vec2 q = p - uDuck.xy;
    vec2 local = vec2(dot(q, fwd), dot(q, vec2(-fwd.y, fwd.x)));
    float ang = atan(local.y, local.x);
    float body = length(local / vec2(0.36, 0.27)) - 1.0;
    body += 0.07 * sin(ang * 6.0 + uTime * 3.0) * (0.5 + 0.5 * sin(uTime * 1.7 + ang));
    foam = max(foam, line(body * 0.3 - 0.02, 0.014));
    float wob = 0.022 * sin(atan(p.y - uBox.y, p.x - uBox.x) * 11.0 + uTime * 1.2) + 0.03 * noise(p * 4.0 + uTime * 0.4);
    foam = max(foam, line(side + 0.035 + wob, 0.012));
    foam = max(foam, 0.75 * line(side + 0.11 + wob * 1.6, 0.007) * step(0.45, noise(p * 6.0 - uTime * 0.3)));
    vec2 cell = floor(p * 7.0);
    float twinkle = smoothstep(0.75, 0.95, sin(uTime * 2.0 + hash(cell) * 40.0));
    vec2 f = fract(p * 7.0) - 0.5;
    foam = max(foam, step(0.92, hash(cell + 3.1)) * twinkle * (1.0 - smoothstep(0.05, 0.07, length(f * vec2(1.0, 1.7)))));

    c = mix(c, uFoam, clamp(foam, 0.0, 1.0));
    float vis = getShadowMask();
    gl_FragColor = vec4(c * (uAmbient + uSun * vis * uSunColor), 1.0);
    #include <colorspace_fragment>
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
  uniform float uDropFoam[${MAX_DROPS}];  // 1 = lays foam instead of moving the water
  uniform float uDamp;
  uniform float uFoamKeep;
  uniform float uFoamSpread;
  ${shapes}
  varying vec2 vUv;
  #ifdef ADVECT
  uniform sampler2D uAdvect; // how far (uv) the water carries each row along y in one step
  #endif
  void main() {
  #ifdef ADVECT
    // Flowing water (the pipes): everything is carried downstream, read from where it was a step ago
    vec2 uv = vUv - vec2(0.0, texture2D(uAdvect, vec2(0.5, vUv.y)).r);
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
      vec4 d = uDrops[i];
      float k = max(0.0, 1.0 - length(p - d.xy) / d.z);
      float add = d.w * (0.5 - 0.5 * cos(k * 3.14159));
      if (uDropFoam[i] > 0.5) foam += add; else h += add;
    }
    if (sdRoundRect(p - uBox.xy, uOpening.xy, uOpening.z) > 0.0) { h = 0.0; v = 0.0; foam = 0.0; }
    gl_FragColor = vec4(h, v, min(foam, 2.0), 1.0);
  }
`;

/**
 * GPU heightfield, ping-ponging between two half-float targets. `shared` holds uBox, uOpening and uTexel;
 * `res` is the grid (cells). `advect` (optional, one texel per row) carries the water along y each step.
 */
export class RippleSim {
  private readonly targets: THREE.WebGLRenderTarget[];
  private current = 0;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  private readonly drops = Array.from({ length: MAX_DROPS }, () => new THREE.Vector4(0, 0, 1, 0));
  private readonly dropFoam = new Array<number>(MAX_DROPS).fill(0);
  private readonly material: THREE.ShaderMaterial;

  constructor(private readonly renderer: THREE.WebGLRenderer, shared: Record<string, THREE.IUniform>,
    readonly res = { x: WATER.resX, y: WATER.resY }, advect?: THREE.Texture) {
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
        uDropFoam: { value: this.dropFoam },
        uDamp: { value: WATER.damping },
        uFoamKeep: { value: WATER.trailKeep },
        uFoamSpread: { value: WATER.trailSpread },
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

  /** Advance the water `steps` times, pushing it with the drops on the first step only. */
  step(drops: readonly Drop[], steps: number) {
    this.drops.forEach((d, i) => {
      const src = drops[i];
      if (src) d.set(src.x, src.y, src.radius, src.amount); else d.set(0, 0, 1, 0);
      this.dropFoam[i] = src?.foam ? 1 : 0;
    });
    const prevTarget = this.renderer.getRenderTarget();
    for (let i = 0; i < steps; i++) {
      if (i === 1) for (const d of this.drops) d.w = 0;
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

/** Signed distance (units) from the visible water's edge, negative inside: the same shape the shaders use. */
function sideDistance(x: number, y: number) {
  const qx = Math.abs(x - WATER_BOX.cx) - OPENING.hx + OPENING.r, qy = Math.abs(y - WATER_BOX.cy) - OPENING.hy + OPENING.r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - OPENING.r;
}

/** Highest a big wave may stand against the sides (units): the tub is full, so a cartoon crest would poke through the rim. */
const SWELL_RIM = (TUB.top - TUB.water) * 0.6;

/**
 * How high a big wave is drawn at (x, y): kept below the rim near the sides. Matches the water
 * surface's vertex shader, so things floating on the water (foam, the duck) sit on what is drawn.
 */
export function shownSwell(height: number, x: number, y: number) {
  const t = THREE.MathUtils.smoothstep(sideDistance(x, y), -0.9, -0.1);
  return Math.min(height, SWELL_RIM + 2 * (1 - t));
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

export class Water {
  readonly mesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  /** Missing where the GPU can't run it: the water then stays flat, with its foam. */
  private readonly sim?: RippleSim;
  private readonly flat = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  /** Big waves (waves.ts), uploaded as a small half-float texture whenever they have moved. */
  private swell?: { tex: THREE.DataTexture; data: Uint16Array; version: number };
  private time = 0;
  /** The ripples under the duck, from the last read-back (units). */
  private hull: HullWater = { ...HULL_CALM };
  private hullRead = false;
  private readonly hullBuf = new Uint16Array(4 * HULL_PATCH * HULL_PATCH);
  /** Pushes gathered since the last simulation step (a frame can be shorter than a step). */
  private readonly pending = new Map<DropKind, Drop>();

  /** `ripples: false` keeps the water flat (with its foam): for slow GPUs, and long play tests that don't look at the water. */
  /**
   * `syncReadback`: read the ripples under the duck back from the GPU straight away (test mode, so every
   * run sees the same numbers); otherwise the read finishes a frame or two later without stalling the GPU.
   */
  constructor(renderer: THREE.WebGLRenderer, b: (x: number, y: number, z: number) => THREE.Vector3, z: number, ripples = true, private readonly syncReadback = false) {
    const shared = {
      uBox: { value: new THREE.Vector4(WATER_BOX.cx, WATER_BOX.cy, WATER_BOX.hx, WATER_BOX.hy) },
      uOpening: { value: new THREE.Vector3(OPENING.hx, OPENING.hy, OPENING.r) },
      uTexel: { value: new THREE.Vector2(1 / WATER.resX, 1 / WATER.resY) },
    };
    if (!ripples) { /* flat water */ }
    else if (canRenderHalfFloat(renderer)) this.sim = new RippleSim(renderer, shared);
    else console.warn("Water ripples are off: this browser can't render to half-float textures.");
    this.flat.needsUpdate = true;
    const sun = sunDirection(); // three.js world: Blender xy is (x, -z)
    const water = new THREE.Color(PALETTE.water);
    this.uniforms = {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
      ...shared,
      uColor: { value: water },
      uDeep: { value: water.clone().multiply(new THREE.Color(0.78, 0.86, 0.95)) },
      uFoam: { value: new THREE.Color(PALETTE.bubble) },
      uSunColor: { value: new THREE.Color(1.0, 0.97, 0.9) },
      uAmbient: { value: AMBIENT },
      uSun: { value: SUN },
      uSunDir: { value: new THREE.Vector2(sun.x, -sun.z).normalize() },
      uHeight: { value: this.sim?.texture ?? this.flat },
      uHeightScale: { value: WATER.heightScale },
      uTime: { value: 0 },
      uDuck: { value: new THREE.Vector3() },
      uFoamCrest: { value: WATER.foamCrest },
      uSwell: { value: this.flat },
      uSwellBox: { value: new THREE.Vector4(0, 0, 1, 1) },
      uSwellTexel: { value: new THREE.Vector2(1, 1) },
      uSwellFoam: { value: WATER.swellFoam },
      uSwellBands: { value: WATER.swellBands },
      uSwellRim: { value: SWELL_RIM },
    };
    // The ripples move only millimetres and their shading reads the simulation per pixel, so a mesh at
    // a quarter of the grid looks the same and draws faster. It is also fine enough for the big waves,
    // which flat water (no ripples) shows too, so it always needs the grid.
    const segs = [WATER.resX / 4, WATER.resY / 4];
    const geo = new THREE.PlaneGeometry(WATER_BOX.hx * 2, WATER_BOX.hy * 2, segs[0], segs[1]);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      name: "water",
      vertexShader: surfaceVertex,
      fragmentShader: surfaceFragment,
      uniforms: this.uniforms,
      lights: true,
    }));
    this.mesh.rotation.x = -Math.PI / 2; // plane xy -> Blender xy
    this.mesh.position.copy(b(WATER_BOX.cx, WATER_BOX.cy, z));
    this.mesh.receiveShadow = true;
  }

  /** Advance one frame of `dt` seconds. With dt = 0 it only refreshes what is drawn. */
  update(t: number, dt: number, w: WaterInput) {
    this.uniforms.uTime.value = t;
    this.uniforms.uDuck.value.set(w.pos.x, w.pos.y, w.heading);
    if (!this.sim || !(dt > 0)) return;
    for (const d of waterDrops(w, dt)) {
      const p = this.pending.get(d.kind);
      if (p) { p.x = d.x; p.y = d.y; p.radius = d.radius; p.amount += d.amount; } else this.pending.set(d.kind, d);
    }
    const before = Math.floor(this.time * WATER.stepsPerSecond);
    this.time += dt;
    const steps = Math.min(WATER.maxStepsPerFrame, Math.floor(this.time * WATER.stepsPerSecond) - before);
    if (steps <= 0) return;
    this.sim.step(KINDS.flatMap((k) => this.pending.get(k) ?? []), steps);
    this.pending.clear();
    this.uniforms.uHeight.value = this.sim.texture;
    this.readHull(w.pos.x, w.pos.y, w.heading);
  }

  /** The ripples under the duck's hull: its own bow wave and wake, and anything bouncing back (units). */
  get underHull(): Readonly<HullWater> { return this.hull; }

  /** Fetch the patch of ripples around the duck and fit its hull to them. */
  private readHull(x: number, y: number, heading: number) {
    if (!this.sim || this.hullRead) return;
    const cw = (2 * WATER_BOX.hx) / WATER.resX, ch = (2 * WATER_BOX.hy) / WATER.resY;
    const i0 = THREE.MathUtils.clamp(Math.round((x - (WATER_BOX.cx - WATER_BOX.hx)) / cw - HULL_PATCH / 2), 0, WATER.resX - HULL_PATCH);
    const j0 = THREE.MathUtils.clamp(Math.round((y - (WATER_BOX.cy - WATER_BOX.hy)) / ch - HULL_PATCH / 2), 0, WATER.resY - HULL_PATCH);
    const fit = () => {
      const heights = new Float32Array(HULL_PATCH * HULL_PATCH);
      for (let k = 0; k < heights.length; k++) heights[k] = THREE.DataUtils.fromHalfFloat(this.hullBuf[k * 4]) * WATER.heightScale;
      this.hull = hullFit(heights, HULL_PATCH, HULL_PATCH,
        WATER_BOX.cx - WATER_BOX.hx + (i0 + 0.5) * cw, WATER_BOX.cy - WATER_BOX.hy + (j0 + 0.5) * ch, cw, ch, x, y, heading);
    };
    const done = this.sim.read(i0, j0, HULL_PATCH, HULL_PATCH, this.hullBuf, this.syncReadback);
    if (!done) { fit(); return; }
    this.hullRead = true;
    done.then(fit, () => {}).finally(() => { this.hullRead = false; });
  }

  /** Is the live ripple simulation running? (Off with ?water=flat, or where the GPU can't run it.) */
  get ripples() { return !!this.sim; }

  /** Show the big waves: copies their heights to the GPU when they have changed. */
  showSwell(waves: Waves) {
    if (!this.swell) {
      const data = new Uint16Array(waves.nx * waves.ny);
      const tex = new THREE.DataTexture(data, waves.nx, waves.ny, THREE.RedFormat, THREE.HalfFloatType);
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      this.swell = { tex, data, version: -1 };
      const b = waves.bounds;
      this.uniforms.uSwell.value = tex;
      this.uniforms.uSwellBox.value.set(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
      this.uniforms.uSwellTexel.value.set(waves.dx, waves.dy);
    }
    if (this.swell.version === waves.version) return;
    for (let i = 0; i < waves.h.length; i++) this.swell.data[i] = THREE.DataUtils.toHalfFloat(waves.h[i]);
    this.swell.tex.needsUpdate = true;
    this.swell.version = waves.version;
  }

  /** Largest wave height anywhere (simulation units), read back from the GPU: for tests. */
  peak() { return this.sim?.peak() ?? 0; }
  reset() { this.sim?.clear(); this.pending.clear(); this.hull = { ...HULL_CALM }; }
}
