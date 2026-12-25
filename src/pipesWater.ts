/**
 * The pipes' flowing water (?level=pipes): the glowing sheet of water down each pipe.
 *
 * What shows the flow:
 *   - Streaks ride the water at its own speed: fast up the spiral (long streaks), lazy on the flat.
 *   - The water banks up the outside of a bend, to where a duck drifting round it settles.
 *   - Foam hugs the walls, froths where the water runs fast, and caps every surge's front.
 *
 *   - Like the bath (src/ripples.ts, src/foam.ts): live ripples on the GPU (the duck's V wake, its foam trail,
 *     rings from squeaks and landings that bounce off the walls), which the duck bobs and tips on, and soap
 *     foam and bubbles that drift with the water and get pushed aside (bubbles pop). In a pipe the ripples
 *     and foam are carried downstream (at FLOW.trailDrift of the water's speed, so a drifting duck leaves a wake).
 *
 * Every pipe has its own sheet, but all that moves on them belongs to the whole ride (src/pipesRide.ts: one distance
 * along all the pipes), so nothing jumps or starts again at a joint: the streaks' phase carries on, the banking, speed
 * and froth are averaged through it, and the ripples and the soap foam (src/pipesSoap.ts) keep up with the duck.
 *
 * The look is "glassy" (Peter's pick): clear water over the pipe floor, soft light on the ripples, no outlines.
 *
 * The maths that decides where things go (flow phase, banking, surge foam, the sheets' shape)
 * and the FLOW tuning live in src/pipesFlow.ts, so unit tests can check them. Positions are Blender xy unless named otherwise.
 */
import * as THREE from "three";
import { PIPES, PIPE_SPECS, type Pipe, type PipesLevel } from "./pipes";
import { Float } from "./float";
import type { Foam } from "./foam";
import { makeFoamView, type FoamView } from "./foamView";
import { canRenderHalfFloat, HULL_CALM, HULL_PATCH, RippleLayer, WATER, type RippleGrid, type WaterInput } from "./ripples";
import { GLOW, lightAt, litWater, type BakedLight } from "./pipesLight";
import { bankAngle, FLOW, flowPhase, rapids, SHEET_COLUMNS, sheetColumn, surfaceRadius, surgeFoam, underWater, WATER_RADIUS, SHEET_HALF } from "./pipesFlow";
import { RideLine } from "./pipesRide";
import { PipeSoap, SOAP, type Reach } from "./pipesSoap";

// --- Shaders ---

const COMMON = /* glsl */ `
  #define UNDER_TINT vec3(${FLOW.underTint.join(", ")})
  #define UNDER_SHOW ${FLOW.underShow.toFixed(3)}
  #define UNDER_ALPHA ${FLOW.underAlpha.toFixed(3)}
  uniform float uTime;
  uniform vec3 uFoam;
  // Live ripples (src/ripples.ts's simulation): heights in r, the duck's foam trail in b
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
  attribute vec3 aFlow; // across (units from the centre), flow phase (s), distance along the whole ride (units)
  attribute vec2 aRow;  // surge foam, white water
  uniform float uTime;
  uniform float uRef;
  uniform float uHalf;
  varying vec3 vColor;
  varying vec2 vP;
  varying vec2 vQ;
  varying vec2 vRow;
  varying float vEdge;
  void main() {
    vColor = color;
    // Along: the phase in "natural streak" units, moving downstream at the water's own speed
    vP = vec2(aFlow.x, (aFlow.y - uTime) * uRef);
    vQ = aFlow.xz; // where on the ripple simulation (across, along the ride)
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
  varying vec2 vRow;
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

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** The ripple grid over a rectangle of the pipes' water. */
function rippleGrid(box: RippleGrid["box"]): RippleGrid {
  const hx = (box.maxX - box.minX) / 2, hy = (box.maxY - box.minY) / 2;
  // At least as many cells as the patch read back under the duck, each way (a narrow pipe gets finer cells across)
  const res = { x: Math.max(HULL_PATCH, Math.ceil((2 * hx) / FLOW.rippleCell)), y: Math.max(HULL_PATCH, Math.ceil((2 * hy) / FLOW.rippleCell)) };
  // The opening stops a cell short of the edges: those cells stay still, so ripples bounce off the walls
  return { box, res, opening: new THREE.Vector3(hx - (2 * hx) / res.x, hy - (2 * hy) / res.y, 0.1) };
}

interface Sheet {
  pipe: Pipe; index: number; mesh: THREE.Mesh; rows: number; laid: Float32Array;
  frames: { pos: THREE.Vector3; up: THREE.Vector3; right: THREE.Vector3; tangent: THREE.Vector3; s: number; bank: number }[];
  /** The flow phase at its start and end. */
  phase: [number, number];
}

/** The rows of a sheet either side of `s` along its pipe, and how far between them that is (0..1; the last two are closer together). */
function rowsAt(w: Sheet, s: number) {
  const r0 = THREE.MathUtils.clamp(Math.floor(s / FLOW.rowEvery), 0, w.rows - 2), r1 = r0 + 1, a = w.frames[r0].s;
  return { r0, r1, k: THREE.MathUtils.clamp((s - a) / Math.max(1e-6, w.frames[r1].s - a), 0, 1) };
}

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
  readonly float = new Float();
  /** Each pipe's sheet, by its index in level.pipes (none for the long pipe's pieces not drawn, or no longer drawn). */
  private readonly sheets: (Sheet | undefined)[] = [];
  /** What every sheet is drawn with. */
  private readonly material: THREE.ShaderMaterial;
  /** All the pipes as one line: where each lies along the ride. */
  private readonly line: RideLine;
  /** Live ripples: one simulation over the stretch of the ride round the duck, and how fast the water carries each bit of it. */
  private readonly rippleLayer?: RippleLayer;
  private readonly advect?: { tex: THREE.DataTexture; data: Uint16Array };
  /** The stretch, pipes and rush home that the ripples' drift was last worked out for; and where along the ride the duck was. */
  private driftFor = "";
  private rideAt = NaN;
  /** Counts changes to the pipes drawn. */
  private changes = 0;
  /** Soap foam round the duck, laid out flat (x across, y along the ride). */
  private readonly soap: PipeSoap;
  private readonly foamView: FoamView;
  private readonly foamCtx: { foam: Foam };
  private last = { squeak: 0, mode: "" };
  time = 0;

  constructor(private readonly level: PipesLevel, private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer, private readonly b: ToThree, lights: BakedLight[], opts: PipesWaterOptions) {
    this.line = new RideLine(level);
    this.material = waterMaterial(PIPE_VERTEX, PIPE_FRAGMENT, { uRef: { value: FLOW.refSpeed }, uHalf: { value: SHEET_HALF + FLOW.lipAcross } });
    // --- The sheets down each fixed pipe (the long pipe's pieces get theirs as they're drawn: addPipe) ---
    for (let i = 0; i < PIPE_SPECS.length; i++) this.addPipe(i, lights);

    // --- Live ripples, as in the bath ---
    if (opts.ripples && canRenderHalfFloat(renderer)) {
      const rows = Math.ceil(FLOW.rippleLength / FLOW.rowEvery);
      const data = new Uint16Array(rows * 4);
      const tex = new THREE.DataTexture(data, 1, rows, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      this.advect = { tex, data };
      const layer = this.rippleLayer = new RippleLayer(renderer, rippleGrid({ minX: -SHEET_HALF, maxX: SHEET_HALF, minY: 0, maxY: FLOW.rippleLength }), opts.sync, tex);
      const u = this.material.uniforms;
      u.uRipTexel.value.set(1 / layer.res.x, 1 / layer.res.y);
      u.uRipLight.value.set(0.3, -1).normalize();
      u.uRipOn.value = 1;
    } else if (opts.ripples) console.warn("Pipes ripples are off: this browser can't render to half-float textures.");

    // --- Soap foam and bubbles, as in the bath (?foam=mix) ---
    this.soap = new PipeSoap(this.along(level.pipe, level.s), this.reach());
    // The foam lives on the ride's water laid flat (x across, y along); drawn back onto the curved sheets
    this.foamCtx = { scene, renderer, b: (x: number, y: number, z: number) => this.onSheet(x, y, z), foam: this.soap.foam, z: 0 } as { foam: Foam };
    this.foamView = makeFoamView("mix", this.foamCtx as Parameters<typeof makeFoamView>[1]);
  }

  /** How far along the ride `s` along pipe `index` is; and the point `y` along the ride, counting from the duck's pipe. */
  private along(index: number, s: number) { return this.line.start(index) + s; }
  private pointAt(y: number) { return this.line.walk(this.level.pipe, y - this.line.start(this.level.pipe)); }

  /** The stretch of the ride, round the duck, whose water is drawn. */
  private reach(): Reach {
    const { line, sheets } = this;
    let first = this.level.pipe, last = first;
    for (let i = line.before(first); i >= 0 && sheets[i]; i = line.before(i)) first = i;
    for (let i = line.after(last); i >= 0 && sheets[i]; i = line.after(i)) last = i;
    return { from: line.start(first), to: this.along(last, this.level.pipes[last].length) };
  }

  /** Lay a sheet of water down pipe `index`, lit by `lights`: straight on from the pipe before it, if that's drawn. */
  addPipe(index: number, lights: BakedLight[]) {
    this.line.link();
    this.line.place(index);
    this.changes++;
    const pipe = this.level.pipes[index], b = this.b, start = this.line.start(index);
    const water = new THREE.Color(GLOW.water);
    const wr = WATER_RADIUS, rows = Math.ceil(pipe.length / FLOW.rowEvery) + 1, n = SHEET_COLUMNS;
    const frames: Sheet["frames"] = [];
    const flow = new Float32Array(rows * n * 3), cols = new Float32Array(rows * n * 3);
    const up = new THREE.Vector3(), col = new THREE.Color();
    for (let r = 0; r < rows; r++) {
      const s = Math.min(pipe.length, r * FLOW.rowEvery), p = pipe.at(s);
      frames.push({ pos: p.pos, up: p.up, right: p.right, tangent: p.tangent, s, bank: 0 });
      const at = p.pos.clone().addScaledVector(p.up, -wr);
      litWater(lightAt(b(at.x, at.y, at.z), up.set(p.up.x, p.up.z, -p.up.y), 1, lights, col), water, col);
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        flow.set([sheetColumn(c, wr, PIPES.radius, SHEET_HALF).across, 0, start + s], i * 3);
        cols.set([col.r, col.g, col.b], i * 3);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(rows * n * 3), 3));
    geo.setAttribute("aFlow", new THREE.BufferAttribute(flow, 3));
    geo.setAttribute("aRow", new THREE.BufferAttribute(new Float32Array(rows * n * 2), 2));
    geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < n - 1; c++) {
      const a = r * n + c;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    this.scene.add(mesh);
    this.sheets[index] = { pipe, index, mesh, rows, frames, laid: new Float32Array(rows * 2), phase: [0, 0] };
    // (the pipe before eases into this one, which it may not have known when it was laid)
    this.layFlow(this.line.before(index));
    this.layFlow(index);
  }

  /**
   * How pipe `index`'s water runs: banked round its bends, its streaks moving at its speed, white where it is fast. All of it
   * is averaged along the ride, through the joints, and the streaks carry on from the pipe before.
   */
  private layFlow(index: number) {
    const w = this.sheets[index];
    if (!w) return;
    const { line, level } = this, n = SHEET_COLUMNS;
    const bankOf = (i: number, s: number) => { const q = level.pipes[i].at(s); return THREE.MathUtils.degToRad(bankAngle(q.bend, q.water)); };
    for (const f of w.frames) f.bank = line.smooth(index, f.s, bankOf);
    const speeds = w.frames.map((f) => line.smooth(index, f.s, (i, s) => level.pipes[i].at(s).water));
    const from = this.sheets[line.before(index)]?.phase[1] ?? w.phase[0];
    const phase = flowPhase(speeds, w.frames.map((f) => f.s)).map((p) => from + p);
    w.phase = [from, phase[w.rows - 1]];
    const flow = w.mesh.geometry.getAttribute("aFlow") as THREE.BufferAttribute, row = w.mesh.geometry.getAttribute("aRow") as THREE.BufferAttribute;
    for (let r = 0; r < w.rows; r++) {
      const froth = rapids(speeds[r]) + Math.min(0.3, Math.abs(w.frames[r].bank) * 0.4);
      for (let c = 0; c < n; c++) {
        flow.setY(r * n + c, phase[r]);
        row.setY(r * n + c, froth);
      }
    }
    flow.needsUpdate = true;
    // (laid again from scratch, all of it sent to the GPU)
    w.laid.fill(NaN);
  }

  /** Take away pipe `index`'s sheet (a piece of the long pipe no longer drawn). */
  removePipe(index: number) {
    const w = this.sheets[index];
    if (!w) return;
    this.scene.remove(w.mesh);
    w.mesh.geometry.dispose();
    this.sheets[index] = undefined;
    this.line.link();
    this.changes++;
  }

  /** A point on the ride's water (x across from the sheet's centre, y along the ride), `z` above the surface, in three.js space. */
  private onSheet(x: number, y: number, z: number) {
    const { pipe: index, s } = this.pointAt(y);
    const p = this.level.pipes[index].at(s);
    const rad = WATER_RADIUS - this.level.levelAt(index, s) + FLOW.sheetDrop - z;
    const a = this.bankAt(index, s) + x / WATER_RADIUS;
    const ca = Math.cos(a), sa = Math.sin(a);
    return this.b(p.pos.x + rad * (-ca * p.up.x + sa * p.right.x), p.pos.y + rad * (-ca * p.up.y + sa * p.right.y), p.pos.z + rad * (-ca * p.up.z + sa * p.right.z));
  }

  /** The banking (radians) of pipe `index`'s water `s` along it, as drawn (0 if it isn't). */
  private bankAt(index: number, s: number) {
    const w = this.sheets[index];
    if (!w) return 0;
    const { r0, r1, k } = rowsAt(w, s);
    return THREE.MathUtils.lerp(w.frames[r0].bank, w.frames[r1].bank, k);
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
      const wall = PIPES.radius;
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
      const radOf = (r: number) => (Number.isNaN(w.laid[r * 2]) ? WATER_RADIUS + FLOW.sheetDrop : w.laid[r * 2]);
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
    const p = w.pipe.at(s), wall = PIPES.radius;
    const { r0, r1, k } = rowsAt(w, s), bank = this.bankAt(index, s);
    // (between rows as drawn, not the exact water line: at a surge's sharp crest they differ)
    const radOf = (r: number) => (Number.isNaN(w.laid[r * 2]) ? WATER_RADIUS - this.level.levelAt(index, w.frames[r].s) + FLOW.sheetDrop : w.laid[r * 2]);
    const rad = THREE.MathUtils.lerp(radOf(r0), radOf(r1), k);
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
    const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute, n = SHEET_COLUMNS, wall = PIPES.radius;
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

  /**
   * The biggest jump in the drawn water at any joint between two drawn pipes, comparing the last row of one with the
   * first of the next: in place (units), in the streaks' phase (s), in froth (0..1), in colour (0..1) and in distance
   * along the ride (units); and how many joints there are. For tests.
   */
  jointSteps() {
    const worst = { joints: 0, place: 0, phase: 0, froth: 0, colour: 0, along: 0 };
    for (const a of this.sheets) {
      const b = a && this.sheets[this.line.after(a.index)];
      if (!b) continue;
      worst.joints++;
      const step = (name: string, item: number) => {
        const p = a.mesh.geometry.getAttribute(name), q = b.mesh.geometry.getAttribute(name);
        let most = 0;
        for (let c = 0; c < SHEET_COLUMNS; c++) most = Math.max(most, Math.abs(p.getComponent((a.rows - 1) * SHEET_COLUMNS + c, item) - q.getComponent(c, item)));
        return most;
      };
      const check = (key: Exclude<keyof typeof worst, "joints">, name: string, items: number[]) => { worst[key] = Math.max(worst[key], ...items.map((i) => step(name, i))); };
      check("place", "position", [0, 1, 2]);
      check("phase", "aFlow", [1]);
      check("along", "aFlow", [2]);
      check("froth", "aRow", [0, 1]);
      check("colour", "color", [0, 1, 2]);
    }
    return worst;
  }

  /** The soap foam round the duck: which puffs, bubbles popped, and the share of it in its last fifth (it never piles up there). */
  soapState() { return { ids: this.soap.foam.puffs.map((p) => p.id), popped: this.soap.foam.popped, atEnd: this.soap.atEnd() }; }

  /** Are the live ripples running? (Off with ?water=flat, or where the GPU can't run them.) */
  get ripples() { return !!this.rippleLayer; }
  /** Tallest ripple (simulation units) on the water round the duck: slow, for tests. */
  ripplePeak() { return this.rippleLayer?.peak() ?? 0; }

  update(dt: number) {
    this.time += dt;
    this.material.uniforms.uTime.value = this.time;
    this.laySheets();
    this.stepDuckWater(dt);
  }

  /** The current (units/s) at `y` along the ride, averaged through the joints. */
  private currentAlong(y: number) {
    const at = this.pointAt(y);
    return this.line.smooth(at.pipe, at.s, (i, s) => this.level.currentAt(i, s));
  }

  /**
   * Run the ripples on by `dt`, pushed by the duck, `y` along the ride. The simulation's box keeps up with the duck,
   * and its water is carried downstream with the current.
   */
  private stepRipples(dt: number, y: number, duck: WaterInput | null) {
    const layer = this.rippleLayer, { wind } = this.level;
    if (!layer || !this.advect) return;
    if (!(Math.abs(y - this.rideAt) <= SOAP.jump)) layer.clear(); // (put somewhere new)
    this.rideAt = y;
    if (layer.due(dt) > 0) {
      const from = y - FLOW.rippleBehind;
      if (Math.abs(from - layer.box.minY) > 1) layer.scrollTo(from);
      const drift = `${layer.box.minY} ${this.changes} ${wind.caught >= wind.need}`;
      if (drift !== this.driftFor) {
        this.driftFor = drift;
        const { data, tex } = this.advect, rows = data.length / 4;
        for (let r = 0; r < rows; r++) {
          const v = FLOW.trailDrift * this.currentAlong(layer.box.minY + ((r + 0.5) / rows) * FLOW.rippleLength);
          data[r * 4] = THREE.DataUtils.toHalfFloat(v / WATER.stepsPerSecond / FLOW.rippleLength);
        }
        tex.needsUpdate = true;
      }
    }
    layer.step(dt, duck);
    // (the simulation swaps between two textures)
    const u = this.material.uniforms, { box } = layer;
    u.uRip.value = layer.texture;
    u.uRipBox.value.set(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
  }

  /** The duck on the water: its pushes on the ripples, the foam it shoves aside, and its bob on the ripples. */
  private stepDuckWater(dt: number) {
    const level = this.level;
    // (in a pipe with its water drawn: the long pipe's pieces get theirs a frame after they're made)
    const inPipe = level.mode === "pipe" && !!this.sheets[level.pipe];
    const squeak = level.squeak > this.last.squeak + 1e-6;
    // Landing on the water from the plughole is a splash
    const landed = inPipe && this.last.mode === "fall";
    if (dt > 0) { this.last.squeak = level.squeak; this.last.mode = level.mode; }

    // (its pipe's water is always drawn, but for a frame when it is put in a piece only just made)
    if (!this.sheets[level.pipe]) return;
    const y = this.along(level.pipe, level.s);
    // In a pipe: the duck's place and motion on its water laid flat, relative to the drifting surface
    let pipeDuck: WaterInput | null = null, foamDuck: { x: number; y: number; vx: number; vy: number } | undefined;
    if (inPipe) {
      const x = acrossAt(level.angle, this.bankAt(level.pipe, level.s), WATER_RADIUS);
      const across = level.angleVel * WATER_RADIUS;
      const surge = level.waterAt(level.pipe, level.s) - level.currentAt(level.pipe, level.s);
      const along = level.v - FLOW.trailDrift * (this.currentAlong(y) + surge);
      const heading = Math.atan2(1, across / Math.max(1, Math.abs(level.v)));
      pipeDuck = {
        pos: new THREE.Vector2(x, y), vel: new THREE.Vector2(across, along), heading, heaveVel: this.float.heaveVel,
        bump: landed ? 1 : 0, squeak, runUp: level.surfing ? 1 : 0,
      };
      foamDuck = { x, y, vx: across, vy: level.v };
    }
    this.stepRipples(dt, y, pipeDuck);

    // Soap foam: drifts with the water; the duck shoves it aside
    this.soap.step(dt, y, this.reach(), foamDuck, (at) => { const p = this.pointAt(at); return FLOW.foamDrift * level.waterAt(p.pipe, p.s); });
    this.foamCtx.foam = this.soap.foam;
    this.foamView.update();

    // The duck bobs and tips on the ripples under it
    if (pipeDuck) {
      this.float.ride({ height: 0, slopeX: 0, slopeY: 0 }, pipeDuck.heading, this.rippleLayer?.hull ?? HULL_CALM);
      this.float.update(dt, pipeDuck.vel, pipeDuck.heading, landed ? 1 : 0, level.squeak, false);
    }
  }

  /** Lay each pipe's water sheet: lifted where surges are, banked round bends, foamy on surge fronts.
   *  Only rows whose water changed since last frame are rewritten and sent to the GPU (most of the level is calm). */
  private laySheets() {
    const level = this.level, n = SHEET_COLUMNS;
    for (const w of this.sheets) {
      if (!w) continue;
      const wall = PIPES.radius, half = SHEET_HALF;
      const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      const row = w.mesh.geometry.getAttribute("aRow") as THREE.BufferAttribute;
      let first = -1, last = -1;
      for (let r = 0; r < w.rows; r++) {
        const f = w.frames[r];
        const rad = WATER_RADIUS - level.levelAt(w.index, f.s) + FLOW.sheetDrop;
        const foam = surgeFoam(level.surges, w.index, f.s, (g) => level.behindFront(g, w.index, f.s));
        const k = r * 2;
        if (Math.abs(w.laid[k] - rad) < 1e-4 && Math.abs(w.laid[k + 1] - foam) < 1e-3) continue;
        w.laid[k] = rad; w.laid[k + 1] = foam;
        if (first < 0) first = r;
        last = r;
        for (let c = 0; c < n; c++) {
          const col = sheetColumn(c, rad, wall, half), a = f.bank + col.angle, d = col.radius;
          const ca = Math.cos(a), sa = Math.sin(a);
          const x = f.pos.x + d * (-ca * f.up.x + sa * f.right.x);
          const y = f.pos.y + d * (-ca * f.up.y + sa * f.right.y);
          const z = f.pos.z + d * (-ca * f.up.z + sa * f.right.z);
          pos.setXYZ(r * n + c, x, z, -y);
          row.setX(r * n + c, foam);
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
}
