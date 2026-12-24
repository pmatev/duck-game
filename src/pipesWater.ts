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
 * The look is "glassy" (Peter's pick): clear water over the pipe floor, soft light on the ripples, no outlines.
 *
 * The maths that decides where things go (flow phase, banking, surge foam, the sheets' shape)
 * and the FLOW tuning live in src/pipesFlow.ts, so unit tests can check them. Positions are Blender xy unless named otherwise.
 */
import * as THREE from "three";
import { PIPES, PIPE_SPECS, type Pipe, type PipesLevel } from "./pipes";
import { Float } from "./float";
import { Foam } from "./foam";
import { foamOptions, makeFoamView, type FoamView } from "./foamView";
import { canRenderHalfFloat, HULL_CALM, HULL_PATCH, RippleLayer, WATER, type RippleGrid, type WaterInput } from "./ripples";
import { GLOW, lightAt, litWater, type BakedLight } from "./pipesLight";
import { bankAngle, FLOW, flowPhase, joinBanks, rapids, SHEET_COLUMNS, sheetColumn, surfaceRadius, surgeFoam, underWater, WATER_RADIUS, SHEET_HALF } from "./pipesFlow";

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
  attribute vec3 aFlow; // across (units from the centre), flow phase (s), distance along (units)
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

/** Point a water material at a ripple layer. */
function showRipples(m: THREE.ShaderMaterial, layer: RippleLayer, light: THREE.Vector2) {
  const { box, res } = layer;
  m.uniforms.uRip.value = layer.texture;
  m.uniforms.uRipBox.value.set(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
  m.uniforms.uRipTexel.value.set(1 / res.x, 1 / res.y);
  m.uniforms.uRipOn.value = 1;
  m.uniforms.uRipLight.value.copy(light);
}

interface Sheet { pipe: Pipe; index: number; mesh: THREE.Mesh; rows: number; laid: Float32Array; frames: { pos: THREE.Vector3; up: THREE.Vector3; right: THREE.Vector3; tangent: THREE.Vector3; s: number; bank: number }[]; phase: [number, number] }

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
  private readonly materials: THREE.ShaderMaterial[] = [];
  /** Live ripples (one simulation, for the pipe the duck is in). */
  private readonly pipeRipples?: RippleLayer;
  private readonly advect?: { tex: THREE.DataTexture; data: Uint16Array };
  private ripplePipe = -1;
  /** The rush home (units/s) that pipe's ripples were last set drifting at. */
  private driftRush = 0;
  /** Soap foam: the current pipe's (laid out flat: x across, y along). */
  pipeFoam: Foam;
  private pipeFoamFor = -1;
  private readonly pipeFoamView: FoamView;
  private readonly pipeFoamCtx: { foam: Foam };
  private last = { squeak: 0, mode: "" };
  time = 0;

  constructor(private readonly level: PipesLevel, private readonly scene: THREE.Scene, renderer: THREE.WebGLRenderer, private readonly b: ToThree, lights: BakedLight[], opts: PipesWaterOptions) {
    // --- The sheets down each fixed pipe (the long pipe's pieces get theirs as they're drawn: addPipe) ---
    for (let i = 0; i < PIPE_SPECS.length; i++) this.addPipe(i, lights);

    // --- Live ripples, as in the bath ---
    if (opts.ripples && canRenderHalfFloat(renderer)) {
      // One simulation sized for the longest pipe; a shorter one uses its start (the rest is never drawn)
      // (and for the longest piece the long pipe might make)
      const longest = Math.max(40, ...level.pipes.map((p) => p.length));
      const rows = Math.ceil(longest / FLOW.rippleCell);
      const data = new Uint16Array(rows * 4);
      const tex = new THREE.DataTexture(data, 1, rows, THREE.RGBAFormat, THREE.HalfFloatType);
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      this.advect = { tex, data };
      this.pipeRipples = new RippleLayer(renderer, rippleGrid({ minX: -SHEET_HALF, maxX: SHEET_HALF, minY: 0, maxY: longest }), opts.sync, tex);
    } else if (opts.ripples) console.warn("Pipes ripples are off: this browser can't render to half-float textures.");

    // --- Soap foam and bubbles, as in the bath (?foam=mix) ---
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
    const halfWidth = SHEET_HALF, wr = WATER_RADIUS, wall = PIPES.radius;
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
    const flow = new Float32Array(rows * n * 3), row = new Float32Array(rows * n * 2), cols = new Float32Array(rows * n * 3);
    const up = new THREE.Vector3(), col = new THREE.Color();
    for (let r = 0; r < rows; r++) {
      const p = pipe.at(frames[r].s);
      const at = p.pos.clone().addScaledVector(p.up, -wr);
      litWater(lightAt(b(at.x, at.y, at.z), up.set(p.up.x, p.up.z, -p.up.y), 1, lights, col), water, col);
      for (let c = 0; c < n; c++) {
        const i = r * n + c;
        flow.set([sheetColumn(c, wr, wall, halfWidth).across, phase[r], frames[r].s], i * 3);
        row.set([0, rapids(p.water) + Math.min(0.3, Math.abs(frames[r].bank) * 0.4)], i * 2);
        cols.set([col.r, col.g, col.b], i * 3);
      }
    }
    geo.setAttribute("aFlow", new THREE.BufferAttribute(flow, 3));
    geo.setAttribute("aRow", new THREE.BufferAttribute(row, 2));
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
    this.sheets[index] = { pipe, index, mesh, rows, frames, laid: new Float32Array(rows * 2).fill(NaN), phase: [phase[0], phase[rows - 1]] };
    // Its neighbours bank again, now that they meet it
    for (const i of [this.feeder(index), this.nextOf(index)]) this.bank(i);
    }

  /** The pipe that runs into pipe `index` (-1 if none, or it's gone). */
  private feeder(index: number) {
    const level = this.level;
    for (let i = level.pipes.length - 1; i >= 0; i--) if (i !== index && !level.retired.has(i) && level.pipeIndex(level.pipes[i].spec.next) === index) return i;
    return -1;
  }

  /** The pipe that pipe `index` runs into (-1 if it pours out into the kitchen sink, or that piece isn't made). */
  private nextOf(index: number) {
    const level = this.level, i = level.pipeIndex(level.pipes[index].spec.next);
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
    const pipe = this.level.pipes[index], w = SHEET_HALF * 0.55;
    const count = Math.min(FLOW.pipeFoamMax, Math.round(pipe.length * FLOW.pipeFoam));
    return new Foam({ minX: -w, maxX: w, minY: 0, maxY: pipe.length }, 13 + index, undefined, count, foamOptions("mix"));
  }

  /** A point on pipe `index`'s water (x across from the sheet's centre, y along), `z` above the surface, in three.js space. */
  private onSheet(index: number, x: number, y: number, z: number) {
    const w = this.sheets[index]!, n = w.rows;
    const f = w.frames[THREE.MathUtils.clamp(Math.round(y / FLOW.rowEvery), 0, n - 1)];
    const p = w.pipe.at(y);
    const rad = WATER_RADIUS - this.level.levelAt(index, y) + FLOW.sheetDrop - z;
    const a = f.bank + x / WATER_RADIUS;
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
    const k = THREE.MathUtils.clamp(s / FLOW.rowEvery, 0, w.rows - 1), r0 = Math.floor(k), r1 = Math.min(w.rows - 1, r0 + 1);
    const bank = THREE.MathUtils.lerp(w.frames[r0].bank, w.frames[r1].bank, k - r0);
    // (between rows as drawn, not the exact water line: at a surge's sharp crest they differ)
    const radOf = (r: number) => (Number.isNaN(w.laid[r * 2]) ? WATER_RADIUS - this.level.levelAt(index, w.frames[r].s) + FLOW.sheetDrop : w.laid[r * 2]);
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

  /** Share of the current pipe's foam in its last fifth (it comes round again from upstream, so it never piles up there). */
  pipeFoamAtEnd() {
    const len = this.level.pipes[this.pipeFoamFor].length, P = this.pipeFoam.puffs;
    return P.length ? P.filter((p) => p.y > len * 0.8).length / P.length : 0;
  }

  /** Are the live ripples running? (Off with ?water=flat, or where the GPU can't run them.) */
  get ripples() { return !!this.pipeRipples; }
  /** Tallest ripple (simulation units) on the current pipe's water: slow, for tests. */
  ripplePeak() { return this.pipeRipples?.peak() ?? 0; }

  update(dt: number) {
    this.time += dt;
    for (const m of this.materials) m.uniforms.uTime.value = this.time;
    this.laySheets();
    this.stepDuckWater(dt);
  }

  /** Set the ripples drifting down the pipe they are in (ripplePipe) with its current. */
  private driftRipples() {
    if (!this.pipeRipples || !this.advect) return;
    const { level, ripplePipe } = this;
    const pipe = level.pipes[ripplePipe], rows = this.advect.data.length / 4, len = this.pipeRipples.box.maxY;
    this.driftRush = level.wind.rush(ripplePipe);
    for (let r = 0; r < rows; r++) {
      const s = ((r + 0.5) / rows) * len;
      const v = s <= pipe.length ? FLOW.trailDrift * level.currentAt(ripplePipe, s) : 0;
      this.advect.data[r * 4] = THREE.DataUtils.toHalfFloat(v / WATER.stepsPerSecond / len);
    }
    this.advect.tex.needsUpdate = true;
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

    // In a pipe: the duck's place and motion on its water laid flat, relative to the drifting surface
    let pipeDuck: WaterInput | null = null, foamDuck: { x: number; y: number; vx: number; vy: number } | undefined;
    if (inPipe) {
      const sheet = this.sheets[level.pipe]!;
      const f = sheet.frames[THREE.MathUtils.clamp(Math.round(level.s / FLOW.rowEvery), 0, sheet.rows - 1)];
      const x = acrossAt(level.angle, f.bank, WATER_RADIUS);
      const across = level.angleVel * WATER_RADIUS;
      const along = level.v - FLOW.trailDrift * level.waterAt(level.pipe, level.s);
      const heading = Math.atan2(1, across / Math.max(1, Math.abs(level.v)));
      pipeDuck = {
        pos: new THREE.Vector2(x, level.s), vel: new THREE.Vector2(across, along), heading, heaveVel: this.float.heaveVel,
        bump: landed ? 1 : 0, squeak, runUp: level.surfing ? 1 : 0,
      };
      foamDuck = { x, y: level.s, vx: across, vy: level.v };
    }
    // The pipes' ripples follow the duck from pipe to pipe, carried downstream with the water
    // (once the last button is caught the current rushes, part way along a pipe)
    if (inPipe && level.pipe === this.ripplePipe && level.wind.rush(level.pipe) !== this.driftRush) this.driftRipples();
    if (this.pipeRipples && this.advect && inPipe && level.pipe !== this.ripplePipe) {
      this.ripplePipe = level.pipe;
      this.pipeRipples.clear();
      this.driftRipples();
      this.sheets.forEach((w, i) => { if (!w) return; if (i === level.pipe) showRipples(w.mesh.material as THREE.ShaderMaterial, this.pipeRipples!, new THREE.Vector2(0.3, -1).normalize()); else (w.mesh.material as THREE.ShaderMaterial).uniforms.uRipOn.value = 0; });
    }
    if (this.pipeRipples && this.ripplePipe >= 0) this.pipeRipples.step(dt, pipeDuck);
    // Keep the drawn textures current (the simulation ping-pongs between two)
    if (this.pipeRipples && this.ripplePipe >= 0) (this.sheets[this.ripplePipe]!.mesh.material as THREE.ShaderMaterial).uniforms.uRip.value = this.pipeRipples.texture;

    // Soap foam: drifts with the water; the duck shoves it aside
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
    if (pipeDuck) {
      this.float.ride({ height: 0, slopeX: 0, slopeY: 0 }, pipeDuck.heading, this.pipeRipples?.hull ?? HULL_CALM);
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
