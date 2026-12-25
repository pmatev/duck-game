/**
 * Drawing the garden's water (rules in src/garden.ts): the stream, laid along its course with streaks that run at the
 * water's own speed, the fall into the pond, the pond with its big waves, the foam the duck leaves behind it, and drops
 * thrown up by splashes, the hose's jets and the sprinkler.
 */
import * as THREE from "three";
import { GARDEN, type GardenLevel } from "./garden";
import { POND, STREAM, type Course } from "./gardenCourse";
import { noise, sheetUniforms, SwellTextures, waterVertex, gushMaterial } from "./kitchenWater";
import { flatMaterial } from "./style";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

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
  uniform vec3 uColor, uDeep, uFoam, uSunColor;
  uniform float uAmbient, uSun, uTime;
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${noise}
`;

const STONES = [...STREAM.stones, STREAM.sprinkler];

const streamFragment = /* glsl */ `
  ${lit}
  uniform vec3 uStones[${STONES.length}];
  uniform vec4 uIsland;
  varying vec2 vSD;
  varying vec3 vRun; // seconds the water has run, half the stream's width, how white it is
  void main() {
    float s = vSD.x, d = vSD.y, run = (vRun.x - uTime) * 2.0;
    vec3 c = mix(uDeep, uColor, smoothstep(0.35, 0.95, abs(d) / vRun.y));
    float streak = noise(vec2(run, d * 3.4)) * noise(vec2(run * 1.7 + 7.0, d * 1.9));
    c = mix(c, uColor * 1.14 + 0.05, smoothstep(0.34, 0.40, streak));
    float n = noise(vec2(run * 3.0, d * 4.0));
    // Foam: down the falls, along the banks, and round the stones and the island, trailing off downstream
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
    foam = max(foam, 1.0 - smoothstep(0.10, 0.13, side - 0.16 * n));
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
    vec2 grad = 0.6 * vec2(
      texture2D(uSwell, suv + vec2(sd.x, 0.0)).r - texture2D(uSwell, suv - vec2(sd.x, 0.0)).r,
      texture2D(uSwell, suv + vec2(0.0, sd.y)).r - texture2D(uSwell, suv - vec2(0.0, sd.y)).r) / (2.0 * uSwellTexel);
    vec3 c = mix(uColor, uDeep, smoothstep(1.0, 5.0, side + 1.5 * noise(p * 0.5)));
    float s = -dot(grad, uSunDir);
    c = mix(c, uColor * 1.12 + 0.05, smoothstep(0.05, 0.08, s));
    c = mix(c, uDeep * 0.9, smoothstep(0.05, 0.08, -s));
    // Glints drifting on it
    c = mix(c, uColor * 1.16 + 0.06, smoothstep(0.80, 0.84, noise(vec2(p.x * 0.7 + uTime * 0.3, p.y * 3.0)) * (0.7 + 0.45 * noise(p * 0.8 - uTime * 0.2))));
    float n = noise(p * 5.0 + uTime * 0.6);
    float foam = smoothstep(0.16, 0.20, swell * (0.6 + 0.7 * n));
    for (int i = 0; i < ${POND.pads.length + 2}; i++) side = min(side, length(p - uThings[i].xy) - uThings[i].z);
    foam = max(foam, 1.0 - smoothstep(0.05, 0.07, side - 0.09 * n));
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
  varying vec2 vSD;
  varying vec3 vRun;
  #include <common>
  #include <shadowmap_pars_vertex>
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    vSD = uv; vRun = aRun;
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
  }
`;

/** Little pieces of water (drops in the air, or foam on the water), drawn as one instanced mesh. The oldest is used again first. */
export class Bits {
  readonly mesh: THREE.InstancedMesh;
  private next = 0;
  readonly list: { p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number }[] = [];
  private readonly m = new THREE.Matrix4();
  constructor(scene: THREE.Scene, private readonly b: ToThree, geo: THREE.BufferGeometry, mat: THREE.Material, count: number, private readonly gravity: number, private readonly shape: (k: number) => number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) this.list.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), age: 1, life: 1, size: 0 });
    scene.add(this.mesh);
  }
  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number) {
    const k = this.list[this.next = (this.next + 1) % this.list.length];
    k.p.set(x, y, z); k.v.set(vx, vy, vz);
    Object.assign(k, { age: 0, life, size });
  }
  update(dt: number) {
    this.list.forEach((k, i) => {
      k.age += dt;
      k.v.z -= this.gravity * dt;
      k.p.addScaledVector(k.v, dt);
      const r = k.age < k.life ? k.size * this.shape(k.age / k.life) : 0;
      this.mesh.setMatrixAt(i, this.m.makeScale(r, r, r).setPosition(this.b(k.p.x, k.p.y, k.p.z)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { for (const k of this.list) k.age = k.life; }
}

export class GardenWater {
  private readonly stream: Record<string, THREE.IUniform>;
  private readonly pond: Record<string, THREE.IUniform>;
  private readonly swells = new SwellTextures();
  private readonly gush = gushMaterial();
  private readonly drops: Bits;
  private readonly foam: Bits;
  private laid = 0;
  private spray = 0;
  /** Own random numbers, so test runs always look the same. */
  private seed = 1;

  constructor(private readonly level: GardenLevel, scene: THREE.Scene, b: ToThree) {
    const c = level.course, COLUMNS = 13;
    const { geo, list } = strip(c, b, 0.8, COLUMNS, (s, j) => ({ d: ((c.half(s) + 0.25) * (j - 6)) / 6, z: waterZ(c, s) }));
    // For each row: how long the water takes to get there, the stream's half width, and how white it is there
    const run: number[] = [];
    let time = 0;
    list.forEach((s, i) => {
      if (i) time += (s - list[i - 1]) / c.flow(s);
      let white = s > LIP.s ? 0.1 + 0.3 * ((s - LIP.s) / LIP.long) : 0;
      for (const f of STREAM.falls) if (s > f.s - 0.2) white = Math.max(white, s < f.s + STREAM.fallLong ? 0.85 : 1 - (s - f.s - STREAM.fallLong) / 5);
      for (const l of STREAM.logs) if (s > l.s) white = Math.max(white, 0.8 - (s - l.s) / 4);
      for (let j = 0; j < COLUMNS; j++) run.push(time, c.half(s), white);
    });
    geo.setAttribute("aRun", new THREE.Float32BufferAttribute(run, 3));
    const isle = STREAM.island;
    this.stream = {
      ...sheetUniforms(c.pond, { x: 1, y: 1 }),
      uStones: { value: STONES.map((o) => new THREE.Vector3(o.s, o.d, o.r)) },
      uIsland: { value: new THREE.Vector4(isle.s, isle.d, isle.long / 2, isle.half) },
    };
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ name: "garden-stream", vertexShader: streamVertex, fragmentShader: streamFragment, uniforms: this.stream, lights: true }));
    mesh.receiveShadow = true;
    scene.add(mesh);

    const long = c.pond.maxX - c.pond.minX, wide = c.pond.maxY - c.pond.minY;
    this.pond = {
      ...sheetUniforms(c.pond, { x: 1, y: 1 }),
      uCorner: { value: POND.corner },
      uThings: { value: [...POND.pads, POND.stump, POND.nest].map((p) => new THREE.Vector3(c.mouth.x + p.x, c.mouth.y + p.y, p.r)) },
    };
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(long, wide, 116, 86), new THREE.ShaderMaterial({ name: "garden-pond", vertexShader: waterVertex, fragmentShader: pondFragment, uniforms: this.pond, lights: true }));
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.copy(b(c.pond.minX + long / 2, c.mouth.y, c.pondZ));
    sheet.receiveShadow = true;
    scene.add(sheet);

    // Over the lip and down into the pond
    const top = waterZ(c, c.length), half = c.half(c.length) + 0.2, fall = new THREE.PlaneGeometry(2 * half, 1, 1, 24), pos = fall.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const t = 0.5 - pos.getY(i), v = b(c.mouth.x + 2.6 * t, c.mouth.y + pos.getX(i), top + (c.pondZ - 0.1 - top) * (1.15 * t * t - 0.15 * t));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    const falls = new THREE.Mesh(fall, this.gush);
    falls.frustumCulled = false;
    scene.add(falls);

    const white = flatMaterial("bubble");
    this.drops = new Bits(scene, b, new THREE.IcosahedronGeometry(1, 1), white, 260, GARDEN.gravity, (k) => 1 - 0.6 * k);
    this.foam = new Bits(scene, b, new THREE.CylinderGeometry(1, 1, 0.02, 14), white, 90, 0, (k) => Math.sin(Math.PI * Math.min(1, 0.25 + 0.75 * k)));
  }

  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  /** Drops flying up from a splash this hard (0..1). */
  splash(x: number, y: number, z: number, hard: number) {
    const n = Math.round(10 + 26 * hard);
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * this.rnd(), out = (1 + 2.2 * this.rnd()) * (0.5 + hard), r = this.rnd();
      this.drops.add(x + 0.3 * Math.cos(a), y + 0.3 * Math.sin(a), z, out * Math.cos(a), out * Math.sin(a), (2 + 3.5 * r) * (0.4 + 0.8 * hard), 0.07 + 0.1 * r * (0.4 + hard), 0.8);
    }
  }

  update(dt: number) {
    const { level: g, stream, pond } = this, c = g.course, m = g.sim;
    stream.uTime.value = pond.uTime.value = this.gush.uniforms.uTime.value = g.t;
    this.swells.show(g.waves, pond);
    if (dt > 0) {
      if (g.splashed > 0.2) this.splash(m.pos.x, m.pos.y, g.z, g.splashed);
      // Foam off the duck's flanks as it paddles, carried on by the water
      const through = m.vel.distanceTo(m.flow);
      this.laid += dt * (g.mode === "water" ? through : 0);
      if (this.laid > 0.3) {
        this.laid = 0;
        for (const side of [-1, 1]) {
          const x = m.pos.x - 0.35 * Math.cos(m.heading) - side * 0.28 * Math.sin(m.heading), y = m.pos.y - 0.35 * Math.sin(m.heading) + side * 0.28 * Math.cos(m.heading);
          this.foam.add(x, y, g.z + 0.03, m.flow.x - side * 0.35 * Math.sin(m.heading), m.flow.y + side * 0.35 * Math.cos(m.heading), 0, 0.13 + 0.06 * this.rnd(), 1.1);
        }
      }
      // (the foam follows the stream down)
      if (!g.onPond) for (const f of this.foam.list) if (f.age < f.life) { const at = c.locate(f.p.x, f.p.y, g.s, 8); f.p.z = waterZ(c, at.s) + 0.03; }
      this.spray += dt;
      while (this.spray > 1 / 60) { this.spray -= 1 / 60; this.throwDrops(); }
    }
    this.drops.update(dt);
    this.foam.update(dt);
  }

  /** The jets and the sprinkler, when they're near. */
  private throwDrops() {
    const { level: g } = this, c = g.course;
    if (g.onPond) return;
    STREAM.jets.forEach((j, i) => {
      if (Math.abs(j.s - g.s) > 30 || g.jetAt(i) < 0.3 || this.rnd() > 0.5) return;
      const p = c.toWorld(j.s, j.d), a = 2 * Math.PI * this.rnd();
      this.drops.add(p.x, p.y, c.zAt(j.s) + 2.6, 1.3 * Math.cos(a), 1.3 * Math.sin(a), 2 + 1.5 * this.rnd(), 0.13, 1.1);
    });
    const sp = STREAM.sprinkler;
    if (Math.abs(sp.s - g.s) > 30) return;
    const at = c.toWorld(sp.s, sp.d);
    for (const arm of [0, Math.PI]) {
      const a = g.sprinklerTurn + arm + 0.12 * (this.rnd() - 0.5), v = 7 * (0.75 + 0.25 * this.rnd());
      this.drops.add(at.x + 0.7 * Math.cos(a), at.y + 0.7 * Math.sin(a), c.zAt(sp.s) + sp.top + 0.5, v * Math.cos(a), v * Math.sin(a), 3, 0.1, 0.85);
    }
  }

  clear() { this.drops.clear(); this.foam.clear(); }
}
