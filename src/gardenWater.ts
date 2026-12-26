/**
 * Drawing the garden's water (rules in src/garden.ts): the stream, laid along its course with streaks that run at the
 * water's own speed, the fall into the pond, the pond with its big waves, and drops thrown up by splashes, the hose's
 * jets and the sprinkler. Both have the duck's live ripples (src/ripples.ts). The stream's run on its water laid flat
 * (x to the right of its middle, y along it), on a stretch that keeps up with the duck, and are carried downstream.
 */
import * as THREE from "three";
import { seededRandom } from "./floaters";
import { GARDEN, type GardenLevel } from "./garden";
import { POND, STREAM, type Course } from "./gardenCourse";
import { Falls } from "./kitchenFalls";
import { rippleLayer, sheetUniforms, showDuck, SwellTextures, waterVertex, type WaterOptions } from "./kitchenWater";
import { gridOver, HULL_CALM, WATER, type RippleLayer, type WaterInput } from "./ripples";
import { Splash } from "./splash";
import { noise, sunAcross, waterLook } from "./waterLook";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/**
 * The stream's live ripples: how far either side of its middle and how long a stretch they cover (units), how much of it is
 * behind the duck, their cells, how often the water's drift is worked out along it, and the share of the water's speed they
 * drift at (as in the pipes: less than 1, so a duck drifting along still leaves a wake), and the fastest the duck counts as
 * going through it (or its trail would be all foam).
 */
const RUN = { half: 6.8, long: 22, behind: 9, cell: 0.045, every: 0.4, drift: 0.5, most: 2.2 };
/** The pond's ripples: it is big, so its cells are too, with fewer steps a second to keep the waves slower than the duck. */
const POND_RIPPLES = { cell: 0.06, steps: 42 };

/** The last ramp is the stream itself, running up over a lip of rock before it falls into the pond. */
const LIP = STREAM.ramps[STREAM.ramps.length - 1];
/** The drawn water's height along the middle of the stream. */
export const waterZ = (c: Course, s: number) => c.zAt(s) + (s > LIP.s ? LIP.high * Math.min(1, (s - LIP.s) / LIP.long) : 0);

/** Rows along the stream: close together where the water curves over a fall. */
export function rows(c: Course, step: number) {
  const out = new Set<number>([0, c.length]);
  for (let s = 0; s < c.length; s += step) out.add(s);
  for (const f of STREAM.falls) for (let k = -1; k <= 6; k++) out.add(f.s + (k * STREAM.fallLong) / 5);
  out.add(LIP.s);
  return [...out].sort((a, b) => a - b);
}

/** A strip laid along the stream: `at(s, j)` gives column j's distance from the middle and height. */
export function strip(c: Course, b: ToThree, step: number, columns: number, at: (s: number, j: number) => { d: number; z: number }) {
  const list = rows(c, step), pos: number[] = [], sd: number[] = [], index: number[] = [];
  list.forEach((s, i) => {
    for (let j = 0; j < columns; j++) {
      const { d, z } = at(s, j), p = c.toWorld(s, d), v = b(p.x, p.y, z);
      pos.push(v.x, v.y, v.z);
      sd.push(s, d);
      if (i > 0 && j > 0) { const k = i * columns + j; index.push(k - columns - 1, k - 1, k - columns, k - columns, k - 1, k); }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(sd, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return { geo, list };
}

const lit = /* glsl */ `
  uniform vec3 uSunColor;
  uniform float uAmbient, uSun, uTime, uBand;
  uniform sampler2D uHeight;
  uniform vec2 uTexel;
  uniform vec4 uBox, uDuck;
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${noise}
  ${waterLook}
`;

const STONES = [...STREAM.stones, STREAM.sprinkler];

const streamFragment = /* glsl */ `
  ${lit}
  uniform vec3 uStones[${STONES.length}];
  uniform vec4 uIsland;
  varying vec2 vSD;
  varying vec3 vRun; // seconds the water has run, half the stream's width, how white it is
  varying vec2 vSun;  // which way the sun shines across it, laid flat
  void main() {
    float s = vSD.x, d = vSD.y, run = (vRun.x - uTime) * 2.0;
    vec2 p = vec2(-d, s), uv = (p - uBox.xy) / uBox.zw;
    bool near = all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0))); // (the ripples are only round the duck)
    vec4 ripple = near ? texture2D(uHeight, uv) : vec4(0.0);
    vec3 c = mix(uDeep, uColor, smoothstep(0.35, 0.95, abs(d) / vRun.y));
    if (near) c = lightBands(c, -dot(uBand * slopeOf(uHeight, uv, uTexel), vSun));
    c = lightWeb(c, vec2(3.0 * run, d), uTime, 0.9, 3.4);
    float n = noise(vec2(run * 3.0, d * 4.0));
    // Foam: down the falls, along the banks, and round the stones and the island, trailing off downstream; and the duck's
    float foam = step(1.0 - vRun.z, 0.25 + 0.7 * n) * step(0.05, vRun.z);
    float side = vRun.y - abs(d);
    for (int i = 0; i < ${STONES.length}; i++) {
      vec2 q = vec2(s, d) - uStones[i].xy;
      if (abs(q.x) > 6.0) continue;
      side = min(side, length(q) - uStones[i].z - 0.05);
      float wake = q.x > 0.0 ? abs(abs(q.y) - uStones[i].z - 0.12 * q.x) + 0.10 * q.x : 9.0;
      foam = max(foam, step(wake, 0.16 + 0.2 * (n - 0.5)));
    }
    float k = (s - uIsland.x) / uIsland.z;
    if (abs(k) < 1.0) side = min(side, abs(d - uIsland.y) - uIsland.w * sqrt(1.0 - k * k));
    foam = max(foam, max(edgeFoam(side, vSD, uTime, 1.4), twinkles(p, uTime, 1.0)));
    foam = max(foam, max(rippleFoam(ripple, p), duckFoam(p, uDuck, uTime)));
    c = mix(c, uFoam, clamp(foam, 0.0, 1.0));
    gl_FragColor = vec4(c * (uAmbient + uSun * getShadowMask() * uSunColor), 1.0);
    #include <colorspace_fragment>
  }
`;

const pondFragment = /* glsl */ `
  ${lit}
  uniform vec2 uSunDir, uSwellTexel;
  uniform sampler2D uSwell;
  uniform vec4 uSwellBox;
  uniform float uCorner;
  uniform vec3 uThings[${POND.pads.length + 2}];
  varying vec2 vP;
  void main() {
    vec2 p = vP, half2 = uSwellBox.zw * 0.5, q = abs(p - uSwellBox.xy - half2) - half2 + uCorner;
    float side = uCorner - (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0));
    if (side < -0.3) discard;
    vec2 suv = (p - uSwellBox.xy) / uSwellBox.zw, sd = uSwellTexel / uSwellBox.zw;
    float swell = texture2D(uSwell, suv).r;
    vec2 grad = 0.35 * slopeOf(uSwell, suv, sd) / (2.0 * uSwellTexel);
    vec2 uv = (p - uBox.xy) / uBox.zw;
    grad += uBand * slopeOf(uHeight, uv, uTexel);
    vec3 c = mix(uColor, uDeep, smoothstep(1.0, 5.0, side + 1.5 * noise(p * 0.5)));
    c = lightWeb(c, p, uTime, 1.0, 1.0);
    c = lightBands(c, -dot(grad, uSunDir));
    float n = noise(p * 5.0 + uTime * 0.6);
    float foam = smoothstep(0.16, 0.20, swell * (0.6 + 0.7 * n));
    for (int i = 0; i < ${POND.pads.length + 2}; i++) side = min(side, length(p - uThings[i].xy) - uThings[i].z);
    foam = max(foam, max(edgeFoam(side, p, uTime, 1.0), twinkles(p, uTime, 1.0)));
    foam = max(foam, max(rippleFoam(texture2D(uHeight, uv), p), duckFoam(p, uDuck, uTime)));
    // The falls pounding in
    vec2 f = (p - vec2(uSwellBox.x + 1.8, uSwellBox.y + half2.y)) / vec2(2.6, 3.6);
    foam = max(foam, step(length(f) + 0.7 * noise(p * 2.2 - vec2(uTime * 2.5, 0.0)), 1.05));
    c = mix(c, uFoam, clamp(foam, 0.0, 1.0));
    gl_FragColor = vec4(c * (uAmbient + uSun * getShadowMask() * uSunColor), 1.0);
    #include <colorspace_fragment>
  }
`;

const streamVertex = /* glsl */ `
  attribute vec3 aRun;
  attribute vec2 aSun;
  varying vec2 vSD, vSun;
  varying vec3 vRun;
  #include <common>
  #include <shadowmap_pars_vertex>
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    vSD = uv; vRun = aRun; vSun = aSun;
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
  }
`;

export class GardenWater {
  private readonly stream: Record<string, THREE.IUniform>;
  private readonly pond: Record<string, THREE.IUniform>;
  private readonly swells = new SwellTextures();
  private readonly falls: Falls;
  /** From the lip's water down to the pond's (units). */
  private readonly fallDrop: number;
  private readonly splashes: Splash;
  /** Live ripples: on the stretch of stream round the duck, and on the pond. `drift`: how the stream carries each bit of its own. */
  private readonly streamLayer?: RippleLayer;
  private readonly pondLayer?: RippleLayer;
  private readonly drift: { tex: THREE.DataTexture; data: Uint16Array };
  private rippledAt = NaN;
  private spray = 0;
  /** Own random numbers, so test runs always look the same. */
  private readonly rnd = seededRandom(1);

  constructor(private readonly level: GardenLevel, scene: THREE.Scene, renderer: THREE.WebGLRenderer, b: ToThree, opts: WaterOptions) {
    const c = level.course, COLUMNS = 13;
    const { geo, list } = strip(c, b, 0.8, COLUMNS, (s, j) => ({ d: ((c.half(s) + 0.25) * (j - 6)) / 6, z: waterZ(c, s) }));
    // For each row: how long the water takes to get there, the stream's half width, how white it is there, and the sun's way across it
    const run: number[] = [], sunny: number[] = [], sun = sunAcross();
    let time = 0;
    list.forEach((s, i) => {
      if (i) time += (s - list[i - 1]) / c.flow(s);
      let white = s > LIP.s ? 0.1 + 0.3 * ((s - LIP.s) / LIP.long) : 0;
      for (const f of STREAM.falls) if (s > f.s - 0.2) white = Math.max(white, s < f.s + STREAM.fallLong ? 0.85 : 1 - (s - f.s - STREAM.fallLong) / 5);
      for (const l of STREAM.logs) if (s > l.s) white = Math.max(white, 0.8 - (s - l.s) / 4);
      const flat = sun.clone().rotateAround(new THREE.Vector2(), Math.PI / 2 - c.headingAt(s));
      for (let j = 0; j < COLUMNS; j++) { run.push(time, c.half(s), white); sunny.push(flat.x, flat.y); }
    });
    geo.setAttribute("aRun", new THREE.Float32BufferAttribute(run, 3));
    geo.setAttribute("aSun", new THREE.Float32BufferAttribute(sunny, 2));

    const driftRows = Math.ceil(RUN.long / RUN.every), data = new Uint16Array(driftRows * 4), tex = new THREE.DataTexture(data, 1, driftRows, THREE.RGBAFormat, THREE.HalfFloatType);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    this.drift = { tex, data };
    const stretch = { minX: -RUN.half, maxX: RUN.half, minY: 0, maxY: RUN.long }, runs = gridOver(stretch, RUN.cell);
    this.streamLayer = rippleLayer(renderer, runs, opts, tex);
    const isle = STREAM.island;
    this.stream = {
      ...sheetUniforms(stretch, runs.res),
      uStones: { value: STONES.map((o) => new THREE.Vector3(o.s, o.d, o.r)) },
      uIsland: { value: new THREE.Vector4(isle.s, isle.d, isle.long / 2, isle.half) },
    };
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ name: "garden-stream", vertexShader: streamVertex, fragmentShader: streamFragment, uniforms: this.stream, lights: true }));
    mesh.receiveShadow = true;
    scene.add(mesh);

    const long = c.pond.maxX - c.pond.minX, wide = c.pond.maxY - c.pond.minY, grid = { ...gridOver(c.pond, POND_RIPPLES.cell, POND.corner), steps: POND_RIPPLES.steps };
    this.pondLayer = rippleLayer(renderer, grid, opts);
    this.pond = {
      ...sheetUniforms(c.pond, grid.res),
      uCorner: { value: POND.corner },
      uThings: { value: [...POND.pads, POND.stump, POND.nest].map((p) => new THREE.Vector3(c.mouth.x + p.x, c.mouth.y + p.y, p.r)) },
    };
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(long, wide, 116, 86), new THREE.ShaderMaterial({ name: "garden-pond", vertexShader: waterVertex, fragmentShader: pondFragment, uniforms: this.pond, lights: true }));
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.copy(b(c.pond.minX + long / 2, c.mouth.y, c.pondZ));
    sheet.receiveShadow = true;
    scene.add(sheet);

    // Over the lip and down into the pond: the same thick waterfall as off the kitchen counter
    const top = waterZ(c, c.length);
    this.falls = new Falls({ width: 2 * c.half(c.length) + 0.4, out: 2.6 });
    this.fallDrop = top - c.pondZ;
    this.falls.object.rotation.y = Math.PI / 2;
    this.falls.object.position.copy(b(c.mouth.x - 0.1, c.mouth.y, top));
    scene.add(this.falls.object);

    this.splashes = new Splash(scene, b, GARDEN.gravity, 260);
  }

  /** The duck's own ripples, for it to bob on. */
  get underHull() { return (this.level.onPond ? this.pondLayer : this.streamLayer)?.hull ?? HULL_CALM; }
  /** Tallest live ripple round the duck (simulation units; slow, for tests). */
  ripplePeak() { return (this.level.onPond ? this.pondLayer : this.streamLayer)?.peak() ?? 0; }

  /** What the duck does to the stream, on its water laid flat and measured against its drifting surface. */
  private laidFlat(duck: WaterInput): WaterInput {
    const { course: c, s, d, sim } = this.level, turn = Math.PI / 2 - c.headingAt(s), o = new THREE.Vector2();
    const vel = duck.vel.clone().addScaledVector(sim.flow, 1 - RUN.drift).rotateAround(o, turn).clampLength(0, RUN.most);
    return { ...duck, pos: new THREE.Vector2(-d, s), vel, heading: duck.heading + turn };
  }

  /** Run the stream's ripples on: their stretch keeps up with the duck, and the water carries them along between its banks. */
  private stepStream(dt: number, duck: WaterInput | null) {
    const { streamLayer: layer, stream: u, level: { course: c, s } } = this, flat = duck && this.laidFlat(duck);
    showDuck(u, flat);
    if (!layer) return;
    if (!(Math.abs(s - this.rippledAt) < 4)) { layer.clear(); this.rippledAt = NaN; } // (put somewhere new)
    const from = s - RUN.behind, fresh = Number.isNaN(this.rippledAt);
    this.rippledAt = s;
    if (layer.due(dt) > 0 && (fresh || Math.abs(from - layer.box.minY) > 1)) {
      layer.scrollTo(from);
      const { data, tex } = this.drift, n = data.length / 4;
      for (let r = 0; r < n; r++) {
        const at = layer.box.minY + ((r + 0.5) / n) * RUN.long;
        data[4 * r] = THREE.DataUtils.toHalfFloat((RUN.drift * c.flow(at)) / WATER.stepsPerSecond / RUN.long);
        data[4 * r + 1] = THREE.DataUtils.toHalfFloat(c.half(at));
      }
      tex.needsUpdate = true;
      u.uBox.value.y = layer.box.minY;
    }
    layer.step(dt, flat);
    u.uHeight.value = layer.texture;
  }

  /** `duck`: its pushes on the water, or null while it isn't afloat. */
  update(dt: number, duck: WaterInput | null) {
    const { level: g, stream, pond } = this, m = g.sim;
    stream.uTime.value = pond.uTime.value = g.t;
    this.swells.show(g.waves, pond);
    showDuck(pond, g.onPond ? duck : null);
    if (g.onPond) {
      if (this.pondLayer) { this.pondLayer.step(dt, duck); pond.uHeight.value = this.pondLayer.texture; }
      showDuck(stream, null);
    } else this.stepStream(dt, duck);
    // (the falls are only worth moving once they can be seen)
    if (g.onPond || g.s > STREAM.length - 80) this.falls.update(dt, g.t, true, this.fallDrop);
    if (dt > 0) {
      if (g.splashed > 0.2) this.splashes.at(m.pos.x, m.pos.y, g.z, g.splashed);
      this.spray += dt;
      while (this.spray > 1 / 60) { this.spray -= 1 / 60; this.throwDrops(); }
    }
    this.splashes.update(dt);
  }

  /** The jets and the sprinkler, when they're near. */
  private throwDrops() {
    const { level: g } = this, c = g.course;
    if (g.onPond) return;
    STREAM.jets.forEach((j, i) => {
      if (Math.abs(j.s - g.s) > 30 || g.jetAt(i) < 0.3 || this.rnd() > 0.5) return;
      const p = c.toWorld(j.s, j.d), a = 2 * Math.PI * this.rnd();
      this.splashes.drops.add(p.x, p.y, c.zAt(j.s) + 2.6, 1.3 * Math.cos(a), 1.3 * Math.sin(a), 2 + 1.5 * this.rnd(), 0.13, 1.1);
    });
    const sp = STREAM.sprinkler;
    if (Math.abs(sp.s - g.s) > 30) return;
    const at = c.toWorld(sp.s, sp.d);
    for (const arm of [0, Math.PI]) {
      const a = g.sprinklerTurn + arm + 0.12 * (this.rnd() - 0.5), v = 7 * (0.75 + 0.25 * this.rnd());
      this.splashes.drops.add(at.x + 0.7 * Math.cos(a), at.y + 0.7 * Math.sin(a), c.zAt(sp.s) + sp.top + 0.5, v * Math.cos(a), v * Math.sin(a), 3, 0.1, 0.85);
    }
  }

  clear() { this.splashes.clear(); this.streamLayer?.clear(); this.pondLayer?.clear(); this.rippledAt = NaN; }
}
