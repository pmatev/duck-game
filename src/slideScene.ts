/**
 * Everything standing still (or nearly) at the water slide: the flume and its water, the park around it and the
 * paddling pool at the bottom. Rough version: plain shapes, placed by a fixed set of random numbers.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rippleLayer, showDuck, bandFor, type WaterOptions } from "./kitchenWater";
import { gridOver, type WaterInput } from "./ripples";
import type { SlideLevel } from "./slide";
import { WHIRL } from "./slideWhirl";
import { FLUME, POOL, type Frame, type Stretch } from "./slideCourse";
import { AMBIENT, celMaterial, flatMaterial, PALETTE, SUN, type PaletteKey } from "./style";
import { noise, sunAcross, waterColours, waterLook } from "./waterLook";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;
const { lerp, clamp, degToRad } = THREE.MathUtils;

/** Each stretch of the slide in its own two shades, which race past in turn. */
const COLOURS: Record<Stretch, [string, string]> = {
  drop: ["#FFD45C", "#FFE38F"], bends: ["#F58E7C", "#FFB3A3"], hill: ["#8CCB84", "#B3E0A6"], loop: ["#B79BE6", "#D3C0F4"], jump: ["#F2A24F", "#FFC583"],
  tunnel: ["#6BA9E0", "#97C6EF"], alley: ["#F391B6", "#FBB8D0"], twins: ["#5FC0B4", "#94DBD0"], plunge: ["#EE7468", "#FFA192"],
};
/** How long each shade runs (units), and how far round the wall the water reaches each side of its middle (radians). */
const TILE = 5, WET = 0.8;

/** The pool's live ripples: the stretch of it they cover (units), how much of that is behind the duck, their cells, steps a second (few, as big cells make fast waves), and how much bigger than life they are, seen from further off. */
const POOL_RIPPLES = { long: 44, behind: 20, cell: 0.1, steps: 42, size: 1.5 };

/** How far round the wall the water lies in a bend. */
export function waterLean(level: SlideLevel, s: number) {
  const { down, right } = level.pull(s, level.flowAt(s));
  return clamp(Math.atan2(right, down), -0.65, 0.65);
}

const lights = /* glsl */ `
  uniform vec3 uSunColor; uniform float uAmbient, uSun, uTime;
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${noise}
`;
const vertex = /* glsl */ `
  attribute float aWhite;
  varying vec2 vUv; varying vec3 vN; varying float vWhite; varying vec2 vP;
  #include <common>
  #include <shadowmap_pars_vertex>
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    vUv = uv; vN = normalize(transformedNormal); vWhite = aWhite;
    #include <project_vertex>
    #include <worldpos_vertex>
    vP = vec2((modelMatrix * vec4(position, 1.0)).x, -(modelMatrix * vec4(position, 1.0)).z);
    #include <shadowmap_vertex>
  }
`;
export const clock = { value: 0 };
/** A material lit like the rest of the game (sun and cast shadows), its colour worked out by `body` into `c`. */
export function painted(name: string, uniforms: Record<string, THREE.IUniform>, declare: string, body: string, side: THREE.Side = THREE.FrontSide) {
  const m = new THREE.ShaderMaterial({
    name, lights: true, side, vertexShader: vertex,
    fragmentShader: `${lights}\n${declare}\nvarying vec2 vUv; varying vec3 vN; varying float vWhite; varying vec2 vP;\nvoid main() {\nvec3 c;\n${body}\ngl_FragColor = vec4(c * (uAmbient + uSun * getShadowMask() * uSunColor), 1.0);\n#include <colorspace_fragment>\n}`,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...uniforms, uAmbient: { value: AMBIENT }, uSun: { value: SUN }, uSunColor: { value: new THREE.Color(1, 0.97, 0.9) } },
  });
  m.uniforms.uTime = clock; // (one clock for them all)
  return m;
}
export const colour = (hex: string) => ({ value: new THREE.Color(hex) });

type Place = { at: THREE.Vector3; size: number | THREE.Vector3; turn?: number };

/**
 * The slide itself: flume, water, whoosh arrows, legs and the tower it starts from. The garden shows it too, over the
 * fence: `coarse` lays it in longer steps for that, as it's far away.
 */
export function buildFlume(scene: THREE.Object3D, b: ToThree, level: SlideLevel, coarse = 1) {
  const c = level.course, v3 = (p: THREE.Vector3) => b(p.x, p.y, p.z);
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };

  /** A strip laid along the slide from `from` to `to`: `at(s, j)` places column j across and up from its middle line, with the way it faces, its uv and its whiteness. */
  type Point = { x: number; y: number; nx: number; ny: number; v: number; white?: number };
  const strip = (from: number, to: number, step: number, columns: number, at: (s: number, j: number, f: Frame) => Point) => {
    const n = Math.max(1, Math.round((to - from) / step)), pos: number[] = [], nor: number[] = [], uv: number[] = [], white: number[] = [], index: number[] = [], p = new THREE.Vector3();
    for (let i = 0; i <= n; i++) {
      const s = lerp(from, to, i / n), f = c.frame(s);
      for (let j = 0; j < columns; j++) {
        const q = at(s, j, f);
        p.copy(f.pos).addScaledVector(f.right, q.x).addScaledVector(f.up, q.y);
        pos.push(...v3(p).toArray());
        p.set(0, 0, 0).addScaledVector(f.right, q.nx).addScaledVector(f.up, q.ny);
        nor.push(...v3(p).toArray());
        uv.push(s, q.v);
        white.push(q.white ?? 0);
        if (i && j) { const k = i * columns + j; index.push(k - columns - 1, k - columns, k - 1, k - columns, k, k - 1); }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute("aWhite", new THREE.Float32BufferAttribute(white, 1));
    geo.setIndex(index);
    return geo;
  };

  // --- The flume: a rounded trough with fat rims, in short lengths so only what's in sight is drawn ---
  const SIDE = degToRad(FLUME.sides), IN = 16, RIM = 6, OUT = 10, thick = 0.24, fat = 0.3;
  const trough = (_s: number, j: number, f: Frame): Point => {
    const r = f.radius;
    if (j <= IN) { const a = lerp(-SIDE, SIDE, j / IN); return { x: r * Math.sin(a), y: -r * Math.cos(a), nx: -Math.sin(a), ny: Math.cos(a), v: a }; }
    if (j <= IN + RIM || j > IN + RIM + OUT) {
      // Over a rim: half a circle, from the inside to the outside (or back again)
      const right = j <= IN + RIM, k = right ? (j - IN) / RIM : 1 - (j - IN - RIM - OUT) / RIM, turn = Math.PI * k, side = right ? 1 : -1;
      const mx = (r + thick / 2) * Math.sin(SIDE), my = -(r + thick / 2) * Math.cos(SIDE), nx = -Math.cos(turn), ny = Math.sin(turn);
      return { x: side * (mx + fat * nx), y: my + fat * ny, nx: side * nx, ny, v: 9 };
    }
    const a = lerp(SIDE, -SIDE, (j - IN - RIM) / OUT);
    return { x: (r + thick) * Math.sin(a), y: -(r + thick) * Math.cos(a), nx: Math.sin(a), ny: -Math.cos(a), v: a };
  };
  const flume = (st: Stretch) => painted("slide-flume", { uA: colour(COLOURS[st][0]), uB: colour(COLOURS[st][1]) }, "uniform vec3 uA, uB;", `
    float k = fract(vUv.x / ${(2 * TILE).toFixed(1)}), edge = min(abs(k - 0.5), min(k, 1.0 - k)) * ${(2 * TILE).toFixed(1)};
    c = mix(uA, uB, step(0.5, k));
    vec3 n = normalize(vN);
    c = mix(c * vec3(0.84, 0.79, 0.92), c, smoothstep(0.02, 0.06, dot(n, normalize(vec3(-0.55, 0.65, 0.55)))));
    c *= 1.0 - 0.18 * (1.0 - step(0.07, edge));
    if (vUv.y > 5.0) c = mix(vec3(0.98, 0.96, 0.92), c, step(0.5, k) * 0.75); // striped rims
  `, THREE.DoubleSide);
  const laid = c.kinds.filter((k) => k.kind === "flume" || k.kind === "tunnel"), white = celMaterial("petal");
  for (const st of c.stretches) {
    const mat = flume(st.name);
    for (const k of laid) {
      const from = Math.max(st.from, k.from), to = Math.min(st.to, k.to);
      if (to <= from) continue;
      const parts = Math.max(1, Math.round((to - from) / 40));
      for (let i = 0; i < parts; i++) mesh(strip(lerp(from, to, i / parts), lerp(from, to, (i + 1) / parts), 0.7 * coarse, IN + RIM + OUT + RIM + 1, trough), mat);
    }
  }
  /** A hoop right round the slide at `s`. */
  const hoop = (s: number, r: number, tube: number, mat: THREE.Material) => {
    const f = c.frame(s), m = mesh(new THREE.TorusGeometry(r, tube, 10, 40), mat);
    m.position.copy(v3(f.pos));
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(v3(f.right), v3(f.up), v3(f.along).negate()));
  };
  // The tunnel: a see-through roof, with hoops flashing past
  const tunnel = laid.find((k) => k.kind === "tunnel")!;
  const roof = new THREE.MeshBasicMaterial({ color: "#7CC4F0", transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
  for (let i = 0; i < 5; i++) {
    const roofGeo = strip(lerp(tunnel.from, tunnel.to, i / 5), lerp(tunnel.from, tunnel.to, (i + 1) / 5), 0.8, 15, (_s, j, f) => { const a = lerp(SIDE, 2 * Math.PI - SIDE, j / 14), r = f.radius + 0.1; return { x: r * Math.sin(a), y: -r * Math.cos(a), nx: Math.sin(a), ny: -Math.cos(a), v: a }; });
    mesh(roofGeo, roof, false).receiveShadow = false;
  }
  const hoops = [celMaterial("sponge"), celMaterial("pipShirt"), celMaterial("hotTap"), celMaterial("leaf")];
  for (let s = tunnel.from, i = 0; s <= tunnel.to; s += 5, i++) hoop(s, FLUME.radius + 0.32, 0.2, hoops[i % 4]);

  // --- The water down the flume ---
  const water = painted("slide-water", waterColours(), waterLook, `
    float run = vUv.x - uTime * 9.0, d = vUv.y;
    c = mix(uDeep, uColor, smoothstep(0.1, 0.9, abs(d)));
    vec2 p = vec2(run, ${((FLUME.radius - FLUME.depth) * WET).toFixed(2)} * d);
    // (the stream's patches, drawn out further: the duck goes by at up to 30 units a second)
    c = streaks(c, p * vec2(0.75, 1.0), 1.0);
    float n = noise(vec2(run * 1.2, d * 9.0));
    float foam = edgeFoam(${((FLUME.radius - FLUME.depth) * WET).toFixed(2)} - abs(p.y), p * vec2(0.4, 1.0), uTime, 1.4);
    // Flecks of white all the way down, and more where it's steep or a jump lands
    foam = max(foam, step(1.0 - max(vWhite, 0.2), 0.2 + 0.75 * n));
    c = mix(c, uFoam, foam);
  `, THREE.DoubleSide);
  const WAVES = 12;
  for (const k of laid) {
    const parts = Math.max(1, Math.round((k.to - k.from) / 40));
    for (let i = 0; i < parts; i++) {
      const from = lerp(k.from, k.to, i / parts), to = lerp(k.from, k.to, (i + 1) / parts);
      mesh(strip(from, to, 0.7 * coarse, WAVES + 1, (s, j, f) => {
        const u = (2 * j) / WAVES - 1, a = waterLean(level, s) + u * WET, r = f.radius - lerp(FLUME.depth, 0.02, Math.abs(u) ** 5);
        // White where it's steep, and where a jump lands
        const landing = k.from > 0 && c.kindAt(k.from - 1) === "gap" ? 0.9 * (1 - (s - k.from) / 10) : 0;
        return { x: r * Math.sin(a), y: -r * Math.cos(a), nx: -Math.sin(a), ny: Math.cos(a), v: u, white: clamp(Math.max(landing, 0.55 * (-f.along.z - 0.35)), 0, 0.9) };
      }), water, false);
    }
    // Pouring off the end of a ramp
    if (c.kindAt(k.to + 1) === "gap" || k.to >= c.length) {
      const f = c.frame(k.to), g = new THREE.PlaneGeometry(1, 1, 8, 10), p = g.getAttribute("position"), q = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        const a = p.getX(i) * 2 * WET, t = (0.5 - p.getY(i)) * 1.1, r = f.radius - 0.2;
        q.copy(f.pos).addScaledVector(f.right, r * Math.sin(a) * (1 - 0.3 * t)).addScaledVector(f.up, -r * Math.cos(a)).addScaledVector(f.along, 7 * t);
        q.z -= 9 * t * t;
        p.setXYZ(i, ...v3(q).toArray());
        g.getAttribute("uv").setXY(i, k.to + 7 * t, 1.6 * p.getX(i) || 0);
      }
      g.setAttribute("aWhite", new THREE.Float32BufferAttribute(new Array(p.count).fill(0.6), 1));
      mesh(g, water, false).frustumCulled = false;
    }
  }

  // --- Whooshes: bright arrows racing down the flume ---
  const arrows = painted("slide-whoosh", { uA: colour("#FF8A3D"), uB: colour("#FFF1A8") }, "uniform vec3 uA, uB;", "c = mix(uA, uB, step(0.5, fract(vUv.x * 0.55 + abs(vUv.y) * 0.75 - uTime * 3.0))); c *= 1.06;", THREE.DoubleSide);
  for (const o of level.things.whooshes) mesh(strip(o.s - 3.4, o.s + 1.2, 0.5, 9, (_s, j, f) => {
    const u = j / 4 - 1, a = o.a + u * 0.45, r = f.radius - FLUME.depth - 0.06;
    return { x: r * Math.sin(a), y: -r * Math.cos(a), nx: -Math.sin(a), ny: Math.cos(a), v: u };
  }), arrows, false);

  const many = (geo: THREE.BufferGeometry, mat: THREE.Material, places: Place[], cast = true) => {
    const m = new THREE.InstancedMesh(geo, mat, places.length), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3();
    places.forEach((p, i) => { if (typeof p.size === "number") one.setScalar(p.size); else one.copy(p.size); m.setMatrixAt(i, new THREE.Matrix4().compose(p.at, q.setFromAxisAngle(up, p.turn ?? 0), one)); });
    m.castShadow = cast;
    m.receiveShadow = true;
    m.computeBoundingSphere();
    scene.add(m);
  };
  /** The slide's lowest point within `reach` of a spot on the ground (Infinity: none). */
  const spine: THREE.Vector3[] = [];
  for (let s = 0; s < c.length; s += 3) spine.push(c.frame(s).pos.clone());
  const lowest = (x: number, y: number, reach: number) => spine.reduce((z, p) => (Math.hypot(p.x - x, p.y - y) < reach ? Math.min(z, p.z) : z), Infinity);

  // The pool, long ways on to the slide's end
  const end = c.frame(c.length), way = new THREE.Vector3(end.along.x, end.along.y, 0).normalize(), turn = Math.atan2(way.y, way.x);
  const pool = end.pos.clone().addScaledVector(way, POOL.long / 2 - POOL.in);
  /** From the pool's own axes (along it, to its left) to the world. */
  const inPool = (x: number, y: number, z: number) => b(pool.x + way.x * x - way.y * y, pool.y + way.y * x + way.x * y, z);
  const nearPool = (x: number, y: number) => { const dx = x - pool.x, dy = y - pool.y; return Math.abs(dx * way.x + dy * way.y) < POOL.long / 2 + 12 && Math.abs(dy * way.x - dx * way.y) < POOL.half + 12; };

  // Legs holding the slide up, wherever nothing is in the way
  const legs: Place[] = [], feet: Place[] = [];
  for (const k of laid) for (let s = k.from + 5; s < k.to - 2; s += 17) {
    const f = c.frame(s), z = f.pos.z - FLUME.radius - 0.1;
    if (f.up.z < 0.75 || nearPool(f.pos.x, f.pos.y) || lowest(f.pos.x, f.pos.y, 5.5) < f.pos.z - 6) continue;
    legs.push({ at: b(f.pos.x, f.pos.y, z / 2), size: new THREE.Vector3(1, z, 1) });
    feet.push({ at: b(f.pos.x, f.pos.y, 0.4), size: 1 });
  }
  many(new THREE.CylinderGeometry(0.45, 0.6, 1, 14), white, legs);
  many(new THREE.CylinderGeometry(1.6, 1.8, 0.8, 20), celMaterial("stone"), feet);

  // The tower it starts from: four posts, a deck round the flume's top end and a striped roof
  const top = c.frame(0).pos.z, deck = top - 3.2;
  for (const [x, y] of [[-6, -6], [-6, 6], [7, -6], [7, 6]]) mesh(new THREE.CylinderGeometry(0.5, 0.7, deck + 15, 14), white).position.copy(b(x, y, (deck + 15) / 2));
  mesh(new THREE.BoxGeometry(15, 0.6, 14), flatMaterial("boardWood")).position.copy(b(0.5, 0, deck));
  for (let z = 25; z < deck - 10; z += 32) for (const [x, y, w, d] of [[0.5, -6, 13, 0.5], [0.5, 6, 13, 0.5], [-6, 0, 0.5, 12], [7, 0, 0.5, 12]]) mesh(new THREE.BoxGeometry(w, 0.7, d), celMaterial("sponge")).position.copy(b(x, y, z));
  for (const odd of [false, true]) {
    const cone = mergeGeometries(Array.from({ length: 6 }, (_, i) => new THREE.ConeGeometry(12, 7, 4, 1, true, ((2 * i + (odd ? 1 : 0)) / 12) * 2 * Math.PI, Math.PI / 6)));
    const m = mesh(cone, odd ? white : celMaterial("hotTap"));
    (m.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    m.position.copy(b(0.5, 0, deck + 18.4));
  }

  return { mesh, many, white, lowest, nearPool, inPool, pool, turn };
}

export function buildSlide(scene: THREE.Scene, renderer: THREE.WebGLRenderer, opts: WaterOptions, b: ToThree, level: SlideLevel) {
  const { mesh, many, white, lowest, nearPool, inPool, pool, turn } = buildFlume(scene, b, level);
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // --- The park ---
  const mid = { x: 125, y: 100 };
  const ground = painted("slide-lawn", { uGrass: colour(PALETTE.lawn) }, "uniform vec3 uGrass;", `
    c = uGrass * mix(0.94, 1.0, step(0.5, fract((vP.x + vP.y * 0.4) / 44.0 + 0.03 * noise(vP * 0.08))));
    c = mix(c, uGrass * 0.88, smoothstep(0.76, 0.78, noise(vP * 0.16)));`);
  const lawn = new THREE.CircleGeometry(900, 64).rotateX(-Math.PI / 2);
  lawn.setAttribute("aWhite", new THREE.Float32BufferAttribute(new Array(lawn.getAttribute("position").count).fill(0), 1));
  mesh(lawn, ground, false).position.copy(b(mid.x, mid.y, 0));
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: { uTop: colour("#7CC3EC"), uLow: colour("#E4F4F6") },
    vertexShader: "varying float vH; void main() { vH = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform vec3 uTop, uLow; varying float vH; void main() { gl_FragColor = vec4(mix(uLow, uTop, smoothstep(0.0, 0.55, vH)), 1.0);\n#include <colorspace_fragment>\n}",
  }));
  sky.position.copy(b(mid.x, mid.y, 0));
  scene.add(sky);

  // Trees and hills
  const trunks: Place[] = [], crowns: Place[] = [], apples: Place[] = [], hills: Place[] = [];
  for (let i = 0; i < 420 && trunks.length < 190; i++) {
    const a = rnd() * 6.283, d = 20 + 330 * Math.sqrt(rnd()), x = mid.x + d * Math.cos(a), y = mid.y + d * Math.sin(a), k = 0.9 + 0.9 * rnd();
    if (nearPool(x, y) || lowest(x, y, 9 * k + 5) < 22 * k + 5 || Math.hypot(x, y) < 26) continue;
    const at = b(x, y, 0);
    trunks.push({ at: at.clone().add(new THREE.Vector3(0, 5 * k, 0)), size: k });
    for (const [dx, up, dy, r] of [[0, 14, 0, 5.5], [3.6, 11.5, 1, 4], [-3.4, 11.8, -1.2, 4.2]]) crowns.push({ at: at.clone().add(new THREE.Vector3(dx * k, up * k, dy * k)), size: r * k });
    if (i % 3 === 0) for (let n = 0; n < 7; n++) { const t = rnd() * 6.283, e = rnd() * 1.4 - 0.4; apples.push({ at: at.clone().add(new THREE.Vector3(5.4 * k * Math.cos(t) * Math.cos(e), (14 + 5.4 * Math.sin(e)) * k, 5.4 * k * Math.sin(t) * Math.cos(e))), size: 0.7 * k }); }
  }
  for (let i = 0; i < 26; i++) { const a = (i / 26) * 6.283 + 0.2 * rnd(), d = 520 + 160 * rnd(); hills.push({ at: b(mid.x + d * Math.cos(a), mid.y + d * Math.sin(a), -12), size: new THREE.Vector3(120 + 60 * rnd(), 40 + 60 * rnd(), 120 + 60 * rnd()) }); }
  many(new THREE.CylinderGeometry(0.8, 1.1, 10, 12), celMaterial("bark"), trunks);
  many(new THREE.IcosahedronGeometry(1, 3), celMaterial("hedge"), crowns);
  many(new THREE.SphereGeometry(1, 10, 8), celMaterial("tulip"), apples, false);
  many(new THREE.SphereGeometry(1, 32, 16), celMaterial("hedge"), hills, false);

  // Clouds, and hot air balloons watching from the sky
  const puffs: Place[] = [];
  for (let i = 0; i < 16; i++) {
    const a = rnd() * 6.283, d = 190 + 260 * rnd(), at = b(mid.x + d * Math.cos(a), mid.y + d * Math.sin(a), 150 + 130 * rnd()), k = 10 + 9 * rnd();
    for (const [x, y, z, r] of [[0, 0, 0, 1], [1.1, -0.2, 0.2, 0.75], [-1.1, -0.15, -0.1, 0.8], [0.5, 0.4, -0.2, 0.7], [-2, -0.35, 0.1, 0.45], [2, -0.38, 0, 0.45]]) puffs.push({ at: at.clone().add(new THREE.Vector3(x * k, y * k, z * k)), size: new THREE.Vector3(r * k, 0.75 * r * k, r * k) });
  }
  many(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: "#FDFEFF" }), puffs, false);
  const wedge = (count: number, odd: boolean, r: number) => mergeGeometries(Array.from({ length: count / 2 }, (_, i) => new THREE.SphereGeometry(r, 5, 20, ((2 * i + (odd ? 1 : 0)) / count) * 2 * Math.PI, (2 * Math.PI) / count)));
  const balloons = ([[-60, 150, 170, "hotTap"], [330, 210, 130, "sponge"], [150, -110, 150, "pipShirt"], [60, 330, 110, "coldTap"]] as [number, number, number, PaletteKey][]).map(([x, y, z, key]) => {
    const g = new THREE.Group();
    for (const odd of [false, true]) { const m = new THREE.Mesh(wedge(12, odd, 14).scale(1, 1.12, 1), odd ? white : celMaterial(key)); g.add(m); }
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(3, 2.5, 4, 16).translate(0, -25, 0), celMaterial("boardWood"));
    g.add(basket);
    for (const [dx, dz] of [[2.4, 2.4], [-2.4, 2.4], [2.4, -2.4], [-2.4, -2.4]]) g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 12, 6).translate(dx, -18, dz), celMaterial("bark")));
    g.position.copy(b(x, y, z));
    scene.add(g);
    return g;
  });

  // The pool: three fat inflated tubes round the water
  const rim = new THREE.CurvePath<THREE.Vector3>(), corner = 14, ring: THREE.Vector3[] = [];
  for (const [sx, sy, from] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 8; i++) { const a = ((from + i / 8) * Math.PI) / 2; ring.push(new THREE.Vector3(sx * (POOL.long / 2 - corner) + corner * Math.cos(a), 0, -(sy * (POOL.half - corner) + corner * Math.sin(a)))); }
  rim.add(new THREE.CatmullRomCurve3(ring, true, "centripetal"));
  (["coldTap", "sponge", "hotTap"] as const).forEach((key, i) => { const m = mesh(new THREE.TubeGeometry(rim as unknown as THREE.Curve<THREE.Vector3>, 160, 1.35, 14, true), celMaterial(key)); m.position.copy(b(pool.x, pool.y, 1.1 + 1.55 * i)); m.rotation.y = turn; });
  /** The plughole, once it's there: where, how hard it swirls, and 1 (0: none yet). And how far its foam has turned. */
  const hole = { value: new THREE.Vector4() }, winding = { value: 0 };
  // Its water has the duck's live ripples, as in the bath, on the stretch round the duck (laid flat: x to the right of its middle, y along it)
  const stretch = { minX: -POOL.half, maxX: POOL.half, minY: 0, maxY: POOL_RIPPLES.long }, grid = { ...gridOver(stretch, POOL_RIPPLES.cell), steps: POOL_RIPPLES.steps, size: POOL_RIPPLES.size };
  const still = new THREE.DataTexture(new Uint16Array(4), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType);
  still.needsUpdate = true;
  const layer = rippleLayer(renderer, grid, opts, still);
  /** From the world (Blender axes) to the pool's water laid flat. */
  const quarter = Math.PI / 2 - turn, spun = (v: THREE.Vector2) => v.rotateAround(new THREE.Vector2(), quarter), laidFlat = (x: number, y: number) => spun(new THREE.Vector2(x - pool.x, y - pool.y));
  const poolLook = {
    ...waterColours(), uHalf: { value: new THREE.Vector2(POOL.long / 2, POOL.half) }, uSunDir: { value: spun(sunAcross()) },
    uHeight: { value: still as THREE.Texture }, uTexel: { value: new THREE.Vector2(1 / grid.res.x, 1 / grid.res.y) }, uBox: { value: new THREE.Vector4(stretch.minX, stretch.minY, 2 * POOL.half, POOL_RIPPLES.long) },
    uBand: { value: bandFor(POOL_RIPPLES.cell) }, uDuck: { value: new THREE.Vector4() },
    uHole: hole, uTurn: winding, uDark: colour("#1F4B63"),
  };
  const poolWater = painted("slide-pool", poolLook, `uniform sampler2D uHeight; uniform vec4 uBox, uDuck, uHole; uniform float uTurn; uniform vec3 uDark; uniform vec2 uHalf, uSunDir, uTexel; uniform float uBand;\n${waterLook}`, `
    vec2 q = abs(vUv) - uHalf + 14.0, p = vec2(-vUv.y, vUv.x), uv = (p - uBox.xy) / uBox.zw;
    float n = noise(vP * 0.7 + uTime * 0.5), side = 14.0 - 1.2 - (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0));
    if (side < -0.6) discard; // (outside the rounded corners)
    // Round the plughole a finer sheet (vWhite = 1) takes over, which can sink into a funnel
    vec2 d = vP - uHole.xy;
    float off = length(d), on = uHole.z;
    if (uHole.w > 0.0 && vWhite < 0.5 && off < WHIRL_REACH - 0.1) discard;
    c = mix(uColor, uDeep, smoothstep(1.0, 9.0, side + 2.0 * noise(p * 0.2)));
    c = sunlit(c, p, uTime, 1.6);
    float foam = max(edgeFoam(side, p, uTime, 2.0), twinkles(p, uTime, 2.0));
    if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
      c = lightBands(c, -dot(uBand * slopeOf(uHeight, uv, uTexel), uSunDir));
      foam = max(foam, max(rippleFoam(texture2D(uHeight, uv), p), duckFoam(p, uDuck, uTime)));
    }
    if (uHole.w > 0.0 && off < WHIRL_REACH) {
      // The whirlpool: darker towards the middle, with arms of foam winding in
      float k = 1.0 - smoothstep(0.5, 1.0, off / WHIRL_REACH);
      c = mix(c, uDeep * 0.84, on * k * (1.0 - step(WHIRL_WIDE * 1.9, off)));
      c = mix(c, uDark * 1.6, on * (1.0 - step(WHIRL_WIDE, off)));
      float turn = 4.0 * (atan(d.y, d.x) + 1.7 * log(off + 0.15)) / 6.28318 - uTurn, wide = 0.08 + 0.1 * noise(vec2(turn * 1.5, off * 0.9)) + 0.05 * k;
      foam = max(foam, step(abs(fract(turn) - 0.5), wide * k) * step(0.25, on * k + 0.1 * n));
      float mouth = 1.05 * smoothstep(0.0, 0.2, on);
      if (off < mouth) { c = uDark; foam = 0.0; } else if (off < mouth + 0.16 && on > 0.0) foam = 1.0;
    }
    c = mix(c, uFoam, foam);`.replaceAll("WHIRL_REACH", WHIRL.reach.toFixed(2)).replaceAll("WHIRL_WIDE", WHIRL.wide.toFixed(2)));
  // (the same shape as Whirl.heightAt)
  poolWater.vertexShader = poolWater.vertexShader.replace("void main() {", "uniform vec4 uHole;\n  void main() {").replace("#include <begin_vertex>", `#include <begin_vertex>
    vec4 at = modelMatrix * vec4(position, 1.0);
    float off = length(vec2(at.x, -at.z) - uHole.xy);
    if (uHole.w > 0.0 && aWhite > 0.5 && off < ${WHIRL.reach.toFixed(2)}) transformed.y -= ${WHIRL.deep.toFixed(2)} * uHole.z * (1.0 - smoothstep(0.45, 1.0, off / ${WHIRL.reach.toFixed(2)})) / (1.0 + off * off / ${(WHIRL.wide ** 2).toFixed(3)});`);
  const sheet = new THREE.PlaneGeometry(POOL.long, 2 * POOL.half).rotateX(-Math.PI / 2), su = sheet.getAttribute("uv");
  for (let i = 0; i < su.count; i++) su.setXY(i, (su.getX(i) - 0.5) * POOL.long, (su.getY(i) - 0.5) * 2 * POOL.half);
  sheet.setAttribute("aWhite", new THREE.Float32BufferAttribute(new Array(su.count).fill(0), 1));
  const poolMesh = mesh(sheet, poolWater, false);
  poolMesh.position.copy(b(pool.x, pool.y, POOL.z));
  poolMesh.rotation.y = turn;
  // The finer sheet round the plughole
  const patch = new THREE.RingGeometry(0.01, WHIRL.reach, 96, 48).rotateX(-Math.PI / 2), pu = patch.getAttribute("uv"), pp = patch.getAttribute("position");
  patch.setAttribute("aWhite", new THREE.Float32BufferAttribute(new Array(pu.count).fill(1), 1));
  const patchMesh = mesh(patch, poolWater, false);
  patchMesh.rotation.y = turn;
  patchMesh.visible = false;
  patchMesh.frustumCulled = false;

  // Parasols and towels round it
  const shades = { a: [] as Place[], b: [] as Place[], pole: [] as Place[], towel: [] as Place[] };
  for (let i = 0; i < 9; i++) for (const side of [-1, 1]) {
    const x = lerp(-60, 74, i / 8), y = side * (POOL.half + 9 + 3 * rnd()), at = inPool(x, y, 0);
    shades.pole.push({ at: at.clone().add(new THREE.Vector3(0, 5, 0)), size: 1 });
    (i % 2 ? shades.a : shades.b).push({ at: at.clone().add(new THREE.Vector3(0, 10.5, 0)), size: 1 });
    shades.towel.push({ at: inPool(x + 5, y + side * 2, 0.1), size: 1, turn });
  }
  many(new THREE.CylinderGeometry(0.18, 0.18, 11, 8), white, shades.pole);
  const shade = (odd: boolean) => mergeGeometries(Array.from({ length: 4 }, (_, i) => new THREE.ConeGeometry(5, 2.4, 4, 1, false, ((2 * i + (odd ? 1 : 0)) / 8) * 2 * Math.PI, Math.PI / 4)));
  for (const [list, key] of [[shades.a, "hotTap"], [shades.b, "coldTap"]] as const) { many(shade(false), celMaterial(key), list); many(shade(true), white, list); }
  many(new THREE.BoxGeometry(3, 0.15, 6), flatMaterial("pipShirt"), shades.towel, false);

  let sum = 0, rippledAt = NaN;
  return {
    inPool,
    /** Which way the pool runs (radians, Blender axes). */
    turn,
    /** Rings spreading over the pool from a splash, this hard (0..1). */
    ripple(p: THREE.Vector3, hard = 0.7) { const q = laidFlat(p.x, p.y); layer?.splash(q.x, q.y, hard); },
    clear() { layer?.clear(); rippledAt = NaN; },
    /** Tallest live ripple (simulation units; slow, for tests). */
    ripplePeak: () => layer?.peak() ?? 0,
    /** Open the plughole at a spot in the world. */
    open(p: THREE.Vector3) {
      hole.value.set(p.x, p.y, 0, 1);
      const way = { x: Math.cos(turn), y: Math.sin(turn) };
      const x = (p.x - pool.x) * way.x + (p.y - pool.y) * way.y, y = (p.y - pool.y) * way.x - (p.x - pool.x) * way.y;
      for (let i = 0; i < pu.count; i++) pu.setXY(i, x + pp.getX(i), y - pp.getZ(i));
      pu.needsUpdate = true;
      patchMesh.position.copy(b(p.x, p.y, POOL.z));
      patchMesh.visible = true;
    },
    /** `duck`: where it is over the pool and its pushes on the water (null: not on the pool); `afloat`: on the water rather than skipping over it. */
    update(dt: number, duck: WaterInput | null = null, afloat = false) {
      const at = duck && laidFlat(duck.pos.x, duck.pos.y), swim = duck && at && afloat ? { ...duck, pos: at, vel: spun(duck.vel.clone()), heading: duck.heading + quarter } : null;
      showDuck(poolLook, swim);
      if (layer && at) {
        // The stretch keeps up with the duck
        if (Math.abs(at.y - rippledAt) > POOL_RIPPLES.behind) { layer.clear(); rippledAt = NaN; }
        const from = at.y - POOL_RIPPLES.behind;
        if (layer.due(dt) > 0 && (Number.isNaN(rippledAt) || Math.abs(from - layer.box.minY) > 1)) { layer.scrollTo(from); poolLook.uBox.value.y = layer.box.minY; }
        rippledAt = at.y;
        layer.step(dt, swim);
        poolLook.uHeight.value = layer.texture;
      }
      clock.value = level.t;
      sum += dt;
      if (!level.whirl.on) { hole.value.w = 0; patchMesh.visible = false; }
      hole.value.z = level.whirl.level;
      winding.value += 1.6 * dt * level.whirl.level;
      balloons.forEach((g, i) => { g.position.y += 0.6 * Math.sin(sum * 0.4 + 2 * i) * dt; });
    },
  };
}
