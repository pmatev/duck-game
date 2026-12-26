/**
 * The garden's land and everything growing or standing in it, rough version: plain shapes placed along the stream's
 * course (src/gardenCourse.ts). The plants are placed by a fixed set of random numbers, so the garden never changes.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { GardenLevel } from "./garden";
import { POND, STREAM, type Course } from "./gardenCourse";
import { strip, waterZ } from "./gardenWater";
import { FENCE } from "./gardenWave";
import { WaveView } from "./gardenWaveView";
import { gushMaterial } from "./kitchenWater";
import { noise } from "./waterLook";
import { AMBIENT, celMaterial, flatMaterial, PALETTE, SUN, type PaletteKey } from "./style";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;
const { lerp, smoothstep, clamp } = THREE.MathUtils;

/** How far the lawn that follows the stream reaches from the banks. */
const LAWN = 17;
/** The lawn's edge above the water, and the pond's. */
const BANK = 0.42, POND_BANK = 0.35;

/** The lawn away from the water: the stream's height with its falls smoothed out. */
function lawnZ(c: Course, s: number) {
  let sum = 0;
  for (let k = -4; k <= 4; k++) sum += c.zAt(clamp(s + 3 * k, 0, c.length));
  return sum / 9 + 0.7;
}
/** The ground's height at (s, d) outside the water. */
function groundZ(c: Course, s: number, d: number) {
  const out = Math.abs(d) - c.half(s);
  return lerp(waterZ(c, s) + BANK, lawnZ(c, s) + 0.05 * out, smoothstep(out, 0.8, 6));
}

/** Ground: soil along the water's edge, then grass in broad mown stripes. uv = (along, how far from the water). */
function groundMaterial() {
  const col = (k: PaletteKey) => ({ value: new THREE.Color(PALETTE[k]) });
  return new THREE.ShaderMaterial({
    name: "garden-ground", lights: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), uGrass: col("lawn"), uSoil: col("soil"), uAmbient: { value: AMBIENT }, uSun: { value: SUN }, uSunColor: { value: new THREE.Color(1, 0.97, 0.9) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec2 vP;
      #include <common>
      #include <shadowmap_pars_vertex>
      void main() {
        #include <beginnormal_vertex>
        #include <defaultnormal_vertex>
        #include <begin_vertex>
        vUv = uv; vP = vec2(position.x, -position.z);
        #include <project_vertex>
        #include <worldpos_vertex>
        #include <shadowmap_vertex>
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uGrass, uSoil, uSunColor; uniform float uAmbient, uSun;
      varying vec2 vUv; varying vec2 vP;
      #include <common>
      #include <packing>
      #include <bsdfs>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${noise}
      void main() {
        float n = noise(vP * 1.3), stripe = step(0.5, fract(vP.x / 12.0 + 0.04 * noise(vP * 0.6)));
        vec3 c = uGrass * mix(0.93, 1.0, stripe);
        c = mix(c, uGrass * 0.84, smoothstep(0.80, 0.82, noise(vP * 2.6)));
        c = mix(uSoil, c, smoothstep(0.0, 0.05, vUv.y - 0.35 - 0.55 * n));
        gl_FragColor = vec4(c * (uAmbient + uSun * getShadowMask() * uSunColor), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

export function buildGarden(scene: THREE.Scene, b: ToThree, level: GardenLevel) {
  const c = level.course;
  const mats = new Map<string, THREE.Material>();
  const C = (k: PaletteKey) => mats.get("c" + k) ?? mats.set("c" + k, celMaterial(k)).get("c" + k)!;
  const F = (k: PaletteKey) => mats.get("f" + k) ?? mats.set("f" + k, flatMaterial(k)).get("f" + k)!;
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Vector3, shadow = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(at);
    m.castShadow = shadow;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const box = (lo: [number, number, number], hi: [number, number, number], mat: THREE.Material, shadow = false) =>
    add(new THREE.BoxGeometry(hi[0] - lo[0], hi[2] - lo[2], hi[1] - lo[1]), mat, b((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2), shadow);
  /** The same thing in many places: each a position, a size and a turn. */
  type Place = { at: THREE.Vector3; size: number | THREE.Vector3; turn?: number; tilt?: number };
  const chunks: { mesh: THREE.InstancedMesh; x: number }[] = [];
  /** Small things are only drawn this near the duck, a stretch of garden at a time: phones can't draw them all at once. */
  const CHUNK = 30, AHEAD = 115, BEHIND = 35;
  const many = (geo: THREE.BufferGeometry, mat: THREE.Material, places: Place[], shadow = true, always = false) => {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(), groups = new Map<number, Place[]>();
    for (const p of places) { const k = always ? 0 : Math.floor(p.at.x / CHUNK); groups.set(k, [...(groups.get(k) ?? []), p]); }
    for (const [k, group] of groups) {
      const mesh = new THREE.InstancedMesh(geo, mat, group.length);
      group.forEach((p, i) => {
        if (typeof p.size === "number") one.setScalar(p.size); else one.copy(p.size);
        mesh.setMatrixAt(i, m.compose(p.at, q.setFromEuler(e.set(p.tilt ?? 0, p.turn ?? 0, 0)), one));
      });
      mesh.computeBoundingSphere();
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      scene.add(mesh);
      if (!always) chunks.push({ mesh, x: (k + 0.5) * CHUNK });
    }
  };

  // --- The land: banks and lawn along the stream, the rest of the garden beyond, and the step down to the pond ---
  const ground = groundMaterial();
  const outs = [-0.35, 0.05, 0.5, 1.4, 3, 6, 11, LAWN, LAWN + 1];
  for (const side of [-1, 1]) {
    const order = side > 0 ? outs : [...outs].reverse();
    const { geo } = strip(c, b, 1.2, outs.length, (s, j) => {
      const out = order[j], d = c.half(s) + out;
      return { d: side * d, z: out < 0 ? waterZ(c, s) - 0.5 : out > LAWN ? groundZ(c, s, d) - 4 : out < 0.1 ? waterZ(c, s) + 0.12 : groundZ(c, s, d) };
    });
    const uv = geo.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setY(i, Math.abs(uv.getY(i)) - c.half(uv.getX(i)));
    const m = new THREE.Mesh(geo, ground);
    m.receiveShadow = true;
    scene.add(m);
  }
  const { mouth, pondZ } = c;
  // Beyond, a coarse lawn at the same slope, tucked under the edges of the other
  const xEnd = mouth.x - 1;
  for (const side of [-1, 1]) {
    const far = new THREE.PlaneGeometry(1, 1, 90, 6), fp = far.getAttribute("position"), fuv = far.getAttribute("uv"), order = far.getIndex()!;
    for (let i = 0; i < fp.count; i++) {
      const x = lerp(-2, xEnd, fp.getX(i) + 0.5), s = sAtX(c, x), out = (c.half(s) + 11) / Math.cos(c.headingAt(s)), y = side * lerp(out, 120, (fp.getY(i) + 0.5) ** 1.6);
      const v = b(x, c.toWorld(s, 0).y + y, lawnZ(c, s) - 0.5 + 0.012 * Math.abs(y));
      fp.setXYZ(i, v.x, v.y, v.z);
      fuv.setXY(i, 0, 9);
    }
    if (side < 0) for (let i = 0; i < order.count; i += 3) { const k = order.getX(i); order.setX(i, order.getX(i + 1)); order.setX(i + 1, k); }
    const lawn = new THREE.Mesh(far, ground);
    lawn.receiveShadow = true;
    scene.add(lawn);
  }
  // The rock step the stream falls off, and the lawn round the pond with a pond-shaped hole
  const lipZ = waterZ(c, c.length), half = c.half(c.length), cliffTop = lawnZ(c, c.length) - 0.3;
  box([mouth.x - 3, mouth.y - 130, pondZ - 1], [mouth.x - 0.6, mouth.y + 130, cliffTop], F("stone"));
  box([mouth.x - 0.9, mouth.y - half - 0.9, pondZ - 1], [mouth.x - 0.05, mouth.y + half + 0.9, lipZ - 0.4], F("stone"));
  const outline = pondOutline(c, 0), shape = new THREE.Shape([[mouth.x - 1.5, -130], [mouth.x + 170, -130], [mouth.x + 170, 130], [mouth.x - 1.5, 130]].map(([x, y]) => new THREE.Vector2(x, mouth.y + y)));
  shape.holes.push(new THREE.Path(outline));
  const around = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), auv = around.getAttribute("uv");
  for (let i = 0; i < auv.count; i++) auv.setXY(i, 0, 9);
  add(around, ground, new THREE.Vector3(0, pondZ + POND_BANK, 0), false);
  // Over the fence, the park the slide stands in
  const park = new THREE.CircleGeometry(400, 48).rotateX(-Math.PI / 2), puv = park.getAttribute("uv");
  for (let i = 0; i < puv.count; i++) puv.setXY(i, 0, 9);
  add(park, ground, b(mouth.x + 480, mouth.y, pondZ + POND_BANK - 0.12), false);
  const leaving = new WaveView(level, scene, b, POND_BANK);
  const rim = pondRim(c, b), rimMesh = new THREE.Mesh(rim, new THREE.MeshBasicMaterial({ color: new THREE.Color(PALETTE.soil).multiplyScalar(0.86), side: THREE.DoubleSide }));
  scene.add(rimMesh);

  // --- The house behind, with the back door and its flap ---
  // (only its garden side is drawn, so the camera can look out through it as the duck shoots out)
  const wall = -0.7;
  const panel = (y0: number, y1: number, z0: number, z1: number, k: PaletteKey, x: number) =>
    add(new THREE.PlaneGeometry(y1 - y0, z1 - z0).rotateY(Math.PI / 2), F(k), b(x, (y0 + y1) / 2, (z0 + z1) / 2), false);
  panel(-60, 60, -3, 30, "wall", wall);
  panel(-4.6, 4.6, 0, 20.6, "frame", wall + 0.05);
  panel(-4, 4, 0.2, 20, "teal", wall + 0.1);
  panel(-1.5, 1.5, 0.2, 3, "welly", wall + 0.15);
  box([-16, -12, -0.5], [0.1, 12, -0.02], F("grout")); // the doorstep

  // --- Things in the stream ---
  const pebble = new THREE.IcosahedronGeometry(1, 3);
  const place = (s: number, d: number, z: number) => { const p = c.toWorld(s, d); return b(p.x, p.y, z); };
  many(pebble, C("stone"), STREAM.stones.map((o) => ({ at: place(o.s, o.d, c.zAt(o.s) + 0.1), size: new THREE.Vector3(o.r * 1.05, o.top, o.r * 1.05), turn: o.s })));
  for (const l of STREAM.logs) {
    const w = c.half(l.s) + 1.6, mid = place(l.s, 0, c.zAt(l.s) + l.top - 0.42), r = 0.44;
    const log = add(new THREE.CylinderGeometry(r, r * 1.08, 2 * w, 20).rotateX(Math.PI / 2), C("bark"), mid);
    log.rotation.y = c.headingAt(l.s);
    for (const e of [-1, 1]) { const end = add(new THREE.CylinderGeometry(r * 0.84, r * 0.84, 0.04, 20).rotateX(Math.PI / 2), F("cream"), place(l.s, e * (w + 0.01), c.zAt(l.s) + l.top - 0.42)); end.rotation.y = log.rotation.y; }
  }
  for (const r of STREAM.ramps.slice(0, -1)) {
    // A plank from the water up to a brick
    const long = Math.hypot(r.long, r.high), z0 = c.zAt(r.s), z1 = c.zAt(r.s + r.long) + r.high;
    const plank = add(new RoundedBoxGeometry(long + 0.3, 0.2, 2 * r.half, 2, 0.06), C("boardWood"), place(r.s + r.long / 2, r.d, (z0 + z1) / 2 - 0.14));
    plank.rotation.order = "YZX";
    plank.rotation.set(0, c.headingAt(r.s + r.long / 2), Math.atan2(z1 - z0, r.long));
    for (const [k, col] of [[0.62, "hotTap"], [0.8, "sponge"]] as const) { // stripes to aim for
      const m = add(new THREE.BoxGeometry(0.28, 0.02, 2 * r.half - 0.2), F(col), place(r.s + r.long * k, r.d, lerp(z0, z1, k) - 0.02), false);
      m.rotation.copy(plank.rotation);
    }
    const brick = add(new RoundedBoxGeometry(0.9, r.high + 0.6, 2 * r.half - 0.6, 2, 0.08), C("pot"), place(r.s + r.long - 0.6, r.d, z1 - 0.75 - r.high / 2));
    brick.rotation.y = c.headingAt(r.s + r.long);
  }
  // The island: a mound with flowers
  const isle = STREAM.island, islePts: THREE.Vector2[] = [], isleC = c.toWorld(isle.s, isle.d);
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * 2 * Math.PI, p = c.toWorld(isle.s + (isle.long / 2) * Math.cos(a), isle.d + isle.half * Math.sin(a));
    islePts.push(new THREE.Vector2(p.x - isleC.x, p.y - isleC.y));
  }
  const mound = new THREE.ExtrudeGeometry(new THREE.Shape(islePts), { depth: 0.75, bevelEnabled: true, bevelThickness: 0.3, bevelSize: 0.25, bevelOffset: -0.25, bevelSegments: 3 }).rotateX(-Math.PI / 2);
  add(mound, C("hedge"), b(isleC.x, isleC.y, c.zAt(isle.s) - 0.15));

  // --- The hose and its jets, and the sprinkler ---
  const j0 = STREAM.jets[0], jn = STREAM.jets[STREAM.jets.length - 1];
  const hosePts = [place(j0.s - 14, -c.half(j0.s) - 9, lawnZ(c, j0.s - 14) + 0.5), place(j0.s - 6, -c.half(j0.s) - 2, groundZ(c, j0.s - 6, c.half(j0.s) + 2) + 0.2), place(j0.s - 1, -c.half(j0.s) + 0.4, c.zAt(j0.s) + 0.25),
    ...STREAM.jets.map((j) => place(j.s, j.d, c.zAt(j.s) + 0.02)), place(jn.s + 3, c.half(jn.s), c.zAt(jn.s) + 0.3), place(jn.s + 8, c.half(jn.s) + 5, lawnZ(c, jn.s + 8) + 0.6)];
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hosePts), 120, 0.2, 10), C("hose"), new THREE.Vector3());
  const gush = gushMaterial();
  const jets = STREAM.jets.map((j) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.38, 1, 24, 6, true).translate(0, 0.5, 0), gush);
    m.position.copy(place(j.s, j.d, c.zAt(j.s)));
    scene.add(m);
    return m;
  });
  const sp = STREAM.sprinkler, spZ = c.zAt(sp.s);
  add(pebble, C("stone"), place(sp.s, sp.d, spZ + 0.1)).scale.set(sp.r * 1.1, sp.top - 0.3, sp.r * 1.1);
  add(new THREE.CylinderGeometry(0.14, 0.2, 1.1, 16), C("chrome"), place(sp.s, sp.d, spZ + sp.top + 0.05));
  const arms = add(new THREE.CapsuleGeometry(0.11, 1.4, 6, 12).rotateZ(Math.PI / 2), C("hotTap"), place(sp.s, sp.d, spZ + sp.top + 0.6));

  // --- The pond's things ---
  const pads = POND.pads.map((p, i) => {
    const g = new THREE.Group();
    const leaf = new THREE.Mesh(new THREE.CylinderGeometry(p.r, p.r * 0.94, 0.14, 40, 1, false, 0.22, 2 * Math.PI - 0.44), C("lilyPad"));
    leaf.castShadow = leaf.receiveShadow = true;
    g.add(leaf);
    if (i % 2 === 0) for (const [n, r, up] of [[7, 0.42, 0.18], [5, 0.24, 0.32]]) for (let k = 0; k < n; k++) {
      const petal = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), C(r > 0.3 ? "pipShirt" : "petal")), a = (k / n) * 2 * Math.PI;
      petal.scale.set(0.6, 0.5, 1.4);
      petal.position.set(-p.r * 0.55 + r * Math.sin(a), up, r * Math.cos(a));
      petal.rotation.set(-0.6, a, 0, "YXZ");
      g.add(petal);
    }
    g.position.copy(b(mouth.x + p.x, mouth.y + p.y, pondZ + 0.06));
    g.rotation.y = i * 1.3;
    scene.add(g);
    return g;
  });
  const st = POND.stump, stumpAt = (z: number) => b(mouth.x + st.x, mouth.y + st.y, pondZ + z);
  add(new THREE.CylinderGeometry(st.r * 0.92, st.r * 1.1, st.top + 0.6, 28), C("bark"), stumpAt(st.top / 2 - 0.3));
  add(new THREE.CylinderGeometry(st.r * 0.8, st.r * 0.8, 0.04, 28), F("cream"), stumpAt(st.top + 0.01));
  const nest = POND.nest, nestAt = (z: number) => b(mouth.x + nest.x, mouth.y + nest.y, pondZ + z);
  add(new THREE.CylinderGeometry(nest.r * 0.95, nest.r * 1.02, 0.7, 36), C("hedge"), nestAt(-0.1)); // (the big wave rolls over it)
  for (const [r, z, k] of [[1.35, 0.45, "boardWood"], [1.25, 0.7, "frame"], [1.35, 0.9, "boardWood"]] as const) add(new THREE.TorusGeometry(r, 0.22, 10, 36).rotateX(Math.PI / 2), C(k), nestAt(z));
  const reeds: Place[] = [], heads: Place[] = [];
  for (let i = 0; i < 90; i++) {
    const p = outline[Math.floor(rnd() * outline.length)];
    if (p.x < mouth.x + 3) continue;
    const k = 0.4 + 0.9 * rnd(), x = p.x + (rnd() - 0.4) * 1.1 * Math.sign(p.x - mouth.x - 17), y = p.y + (rnd() - 0.4) * 1.1 * Math.sign(p.y - mouth.y);
    reeds.push({ at: b(x, y, pondZ + 1.5 * k), size: new THREE.Vector3(1, 3.4 * k, 1), tilt: 0.12 * (rnd() - 0.5) });
    if (i % 2) heads.push({ at: b(x, y, pondZ + 3.2 * k), size: 1 });
  }
  many(new THREE.CylinderGeometry(0.035, 0.07, 1, 6), C("leaf"), reeds);
  many(new THREE.CapsuleGeometry(0.12, 0.5, 4, 10), C("bark"), heads);

  // --- Plants along the banks: grass everywhere, and something different by each stretch ---
  const blade = (x: number, z: number, h: number, lean: number) => new THREE.ConeGeometry(0.075, h, 4, 1, true).translate(0, h / 2, 0).rotateZ(lean).translate(x, 0, z);
  const tuft = mergeGeometries([blade(0, 0, 0.9, 0.05), blade(0.12, 0.05, 0.7, -0.35), blade(-0.12, 0.04, 0.75, 0.4), blade(0.02, -0.12, 0.6, -0.12), blade(-0.04, 0.13, 0.65, 0.2)]);
  const spots = (from: number, to: number, count: number, near: number, wide: number, take: (at: THREE.Vector3, size: number, turn: number) => void) => {
    for (let i = 0; i < count; i++) {
      const s = lerp(from, to, rnd()), out = near + wide * rnd() ** 1.5, side = rnd() < 0.5 ? -1 : 1, d = side * (c.half(s) + out);
      take(place(s, d, groundZ(c, s, d)), 0.75 + 0.5 * rnd(), rnd() * 6.28);
    }
  };
  const grass: Place[] = [];
  spots(2, c.length - 4, 1500, 0.5, 15, (at, size, turn) => grass.push({ at, size: size * 1.1, turn }));
  for (let i = 0; i < 240; i++) {
    const p = outline[Math.floor(rnd() * outline.length)], k = 1.05 + 0.6 * rnd(), x = mouth.x + 17 + (p.x - mouth.x - 17) * k, y = mouth.y + (p.y - mouth.y) * k;
    if (x > mouth.x + 1) grass.push({ at: b(x, y, pondZ + POND_BANK), size: 0.8 + 0.6 * rnd(), turn: rnd() * 6 });
  }
  many(tuft, C("leaf"), grass, false);

  /** Flowers: stems and heads. */
  const flowers = (list: { at: THREE.Vector3; high: number; turn: number }[], heads: [THREE.BufferGeometry, PaletteKey][]) => {
    many(new THREE.CylinderGeometry(0.05, 0.07, 1, 6).translate(0, 0.5, 0), C("leaf"), list.map((f) => ({ at: f.at, size: new THREE.Vector3(1, f.high, 1) })));
    for (const [geo, k] of heads) many(geo, C(k), list.map((f) => ({ at: f.at.clone().add(new THREE.Vector3(0, f.high, 0)), size: 1, turn: f.turn, tilt: 0.45 })));
  };
  const petals = mergeGeometries(Array.from({ length: 9 }, (_, i) => new THREE.SphereGeometry(0.24, 7, 4).scale(1.3, 0.35, 0.65).translate(0.42, 0, 0).rotateY((i / 9) * 2 * Math.PI)));
  const eye = new THREE.SphereGeometry(0.26, 10, 6).scale(1, 0.6, 1).translate(0, 0.06, 0);
  const cup = new THREE.SphereGeometry(0.42, 16, 12).scale(1, 1.3, 1).translate(0, 0.3, 0);
  const daisies: Parameters<typeof flowers>[0] = [], tulips: typeof daisies = [], lilacs: typeof daisies = [];
  spots(6, c.length - 8, 210, 0.7, 11, (at, size, turn) => daisies.push({ at, high: 1.5 * size, turn }));
  spots(8, 98, 70, 0.8, 6, (at, size, turn) => tulips.push({ at, high: 2.4 * size, turn }));
  spots(8, 98, 60, 1.2, 7, (at, size, turn) => lilacs.push({ at, high: 2 * size, turn }));
  for (let i = 0; i < 12; i++) daisies.push({ at: place(isle.s + (rnd() - 0.5) * isle.long * 0.75, isle.d + (rnd() - 0.5) * 1.2, c.zAt(isle.s) + 0.8), high: 0.9 + 0.8 * rnd(), turn: rnd() * 6 });
  flowers(daisies, [[petals, "petal"], [eye, "sponge"]]);
  flowers(tulips, [[cup, "tulip"]]);
  flowers(lilacs, [[petals, "pipShirt"], [eye, "sponge"]]);

  // The rockery's boulders, thickest by its falls
  const rocks: Place[] = [];
  const rock = (at: THREE.Vector3, size: number, turn: number) => rocks.push({ at, size: new THREE.Vector3(1.1 * size, 0.85 * size, 1.3 * size), turn });
  spots(100, 190, 80, 0.3, 7, (at, size, turn) => rock(at, 1.1 * size, turn));
  for (const f of [...STREAM.falls.map((o) => o.s), 451, 449]) for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    const s = f - 0.6 + 1.6 * rnd(), d = side * (c.half(s) + 0.55 + 1.3 * i * rnd());
    rock(place(s, d, waterZ(c, f) - 0.2), 0.8 + 0.6 * rnd(), rnd() * 6);
  }
  for (let i = 0; i < 46; i++) { const y = (rnd() - 0.5) * 70; if (Math.abs(y) > half + 0.6) rock(b(mouth.x - 0.7 + 0.8 * rnd(), mouth.y + y, pondZ + 4.6 * rnd() ** 1.4), 0.9 + 0.8 * rnd(), rnd() * 6); }
  many(pebble, C("stone"), rocks);

  // The vegetable patch: rows of carrots, cabbages and pumpkins
  const tops: Place[] = [], roots: Place[] = [], cabbages: Place[] = [], hearts: Place[] = [], pumpkins: Place[] = [];
  for (let s = 292; s < 382; s += 2.6) for (const side of [-1, 1]) for (let row = 0; row < 3; row++) {
    const d = side * (c.half(s) + 1.6 + 2.6 * row), at = place(s + 0.8 * (rnd() - 0.5), d, groundZ(c, s, d)), size = 0.85 + 0.35 * rnd(), kind = Math.floor((s - 292) / 24) % 3;
    if (kind === 0) { roots.push({ at, size }); tops.push({ at: at.clone().add(new THREE.Vector3(0, 0.35, 0)), size: 1.7 * size, turn: rnd() * 6 }); }
    else if (kind === 1) { cabbages.push({ at, size: 0.95 * size, turn: rnd() * 6 }); hearts.push({ at: at.clone().add(new THREE.Vector3(0, 0.45, 0)), size: 0.62 * size }); }
    else if (row !== 1) pumpkins.push({ at: at.clone().add(new THREE.Vector3(0, 0.6, 0)), size: 1.15 * size, turn: rnd() * 6 });
  }
  many(new THREE.SphereGeometry(0.45, 16, 10), C("carrot"), roots);
  many(tuft, C("leaf"), tops);
  many(mergeGeometries(Array.from({ length: 6 }, (_, i) => new THREE.SphereGeometry(0.7, 9, 6).scale(1, 0.75, 0.28).rotateX(-0.5).translate(0, 0.35, 0.62).rotateY((i / 6) * 2 * Math.PI))), C("lilyPad"), cabbages);
  many(new THREE.SphereGeometry(1, 18, 12), C("lawn"), hearts);
  many(mergeGeometries(Array.from({ length: 8 }, (_, i) => new THREE.SphereGeometry(0.55, 10, 7).scale(0.75, 1.15, 0.6).translate(0.5, 0, 0).rotateY((i / 8) * 2 * Math.PI))), C("orange"), pumpkins);

  // Trees and hedges beyond, and a fence along the far end
  const trunks: Place[] = [], crowns: Place[] = [], hedges: Place[] = [];
  const tree = (at: THREE.Vector3, k: number) => {
    trunks.push({ at: at.clone().add(new THREE.Vector3(0, 5 * k, 0)), size: k });
    for (const [x, y, z, r] of [[0, 14, 0, 5.5], [3.6, 11.5, 1, 4], [-3.4, 11.8, -1.2, 4.2]]) crowns.push({ at: at.clone().add(new THREE.Vector3(x * k, y * k, z * k)), size: r * k });
  };
  for (let s = 14; s < c.length; s += 26) for (const side of [-1, 1]) { const d = side * (c.half(s) + 25 + 16 * rnd()); tree(place(s + 9 * rnd(), d, lawnZ(c, s) - 0.5), 0.8 + 0.5 * rnd()); }
  for (let i = 0; i < 9; i++) {
    const at = b(mouth.x + 50 + 14 * rnd(), mouth.y - 60 + 15 * i, pondZ), k = 0.9 + 0.5 * rnd();
    if (i !== 4) tree(at, k); // (the middle is kept clear, for the wave to the slide)
  }
  for (const side of [-1, 1]) for (let x = 0; x < mouth.x + 60; x += 6) hedges.push({ at: b(x, (x < mouth.x ? c.toWorld(sAtX(c, x), 0).y : mouth.y) + side * 56, (x < mouth.x ? lawnZ(c, sAtX(c, x)) : pondZ) + 2), size: new THREE.Vector3(4.6, 4.5, 3) });
  many(new THREE.CylinderGeometry(0.8, 1.1, 10, 16), C("bark"), trunks, true, true);
  many(new THREE.IcosahedronGeometry(1, 3), C("hedge"), crowns, true, true);
  many(new THREE.SphereGeometry(1, 20, 14), C("hedge"), hedges, false, true);
  for (let y = -62; y <= 62; y += 2.1) {
    const plank = box([mouth.x + FENCE.x, mouth.y + y - 0.9, pondZ], [mouth.x + FENCE.x + 0.3, mouth.y + y + 0.9, pondZ + 8 + 0.5 * Math.sin(y)], F(Math.round(y / 2.1) % 2 ? "boardWood" : "bark"));
    if (Math.abs(y) < FENCE.gap) leaving.addPlank(plank);
  }

  let press = 0;
  return {
    clear() { leaving.clear(); },
    update(dt: number) {
      leaving.update(dt);
      gush.uniforms.uTime.value = level.t;
      for (const k of chunks) { const x = k.x - level.sim.pos.x; k.mesh.visible = x < AHEAD && (x > -BEHIND || level.onPond); }
      jets.forEach((m, i) => { const k = level.jetAt(i); m.visible = k > 0.02; m.scale.set(0.7 + 0.3 * k + 0.05 * Math.sin(level.t * 27), 2.7 * k, 0.7 + 0.3 * k); });
      arms.rotation.y = level.sprinklerTurn;
      // The pad the duck last bounced on dips and springs back
      const p = level.sim.pos;
      press = Math.max(0, press - 2.5 * dt);
      POND.pads.forEach((pad, i) => {
        const on = level.onPond && Math.hypot(p.x - mouth.x - pad.x, p.y - mouth.y - pad.y) < pad.r + 0.6;
        if (on && level.mode === "air" && level.modeFor < 0.05) press = 1;
        pads[i].position.y = pondZ + 0.06 - (on ? 0.3 * press * Math.cos(press * 9) : 0) + 0.02 * Math.sin(level.t * 1.7 + i) + Math.max(0, 1.1 * level.waves.heightAt(mouth.x + pad.x, mouth.y + pad.y)) + level.surgeAt(mouth.x + pad.x, mouth.y + pad.y) - pondZ;
      });
    },
  };
}

/** How far along the stream it passes `x` (it always runs on in x). */
function sAtX(c: Course, x: number) {
  let lo = 0, hi = c.length;
  for (let i = 0; i < 20; i++) { const mid = (lo + hi) / 2; if (c.toWorld(mid, 0).x < x) lo = mid; else hi = mid; }
  return lo;
}

/** The pond's edge, anticlockwise, `out` units outside the water. */
function pondOutline(c: Course, out: number) {
  const p = c.pond, k = POND.corner, pts: THREE.Vector2[] = [];
  for (const [x, y, from] of [[p.maxX - k, p.maxY - k, 0], [p.minX + k, p.maxY - k, 1], [p.minX + k, p.minY + k, 2], [p.maxX - k, p.minY + k, 3]]) {
    for (let i = 0; i <= 10; i++) { const a = ((from + i / 10) * Math.PI) / 2; pts.push(new THREE.Vector2(x + (k + out) * Math.cos(a), y + (k + out) * Math.sin(a))); }
  }
  // (points along the straights too, for the plants)
  return pts.flatMap((q, i) => { const n = pts[(i + 1) % pts.length], steps = Math.max(1, Math.round(q.distanceTo(n) / 1.5)); return Array.from({ length: steps }, (_, j) => q.clone().lerp(n, j / steps)); });
}

/** The pond's soil edge, from the lawn down into the water. */
function pondRim(c: Course, b: ToThree) {
  const pts = pondOutline(c, 0), pos: number[] = [], index: number[] = [];
  pts.forEach((p, i) => {
    for (const z of [POND_BANK, -0.6]) { const v = b(p.x, p.y, c.pondZ + z); pos.push(v.x, v.y, v.z); }
    const j = (i + 1) % pts.length;
    index.push(2 * i, 2 * i + 1, 2 * j, 2 * j, 2 * i + 1, 2 * j + 1);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  return geo;
}
