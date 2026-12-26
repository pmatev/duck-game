/**
 * The swimming pool's water and everything standing round it. Rough version: plain shapes. The water is one sheet that
 * sinks into a funnel wherever a whirlpool spins, painted with its spiral of foam.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { BASIN, SPOUT, type PlugName, type PoolLevel } from "./pool";
import { bandFor, rippleLayer, showDuck, type WaterOptions } from "./kitchenWater";
import { gridOver, HULL_CALM, type WaterInput } from "./ripples";
import { PLACES, TRIP } from "./poolTrips";
import { clock, colour, painted } from "./slideScene";
import { celMaterial, flatMaterial, PALETTE, type PaletteKey } from "./style";
import { sunAcross, waterColours, waterLook } from "./waterLook";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

export const PLUG_COLOURS: Record<PlugName, string> = { red: "#E4574C", yellow: "#F2B632", green: "#58B368", blue: "#4C86D6", giant: "#5B5870" };
/** How big each plug looks. */
export const PLUG_SIZE: Record<PlugName, number> = { red: 1.5, yellow: 1.5, green: 1.5, blue: 1.5, giant: 4 };
/** The live ripples, as in the bath: cells (units), steps a second (few, as big cells make fast waves), and how much bigger than life they are, as the camera is far off. */
const RIPPLES = { cell: 0.1, steps: 42, size: 1.6 };

/** A rounded rectangle, `grow` units bigger all round than the pool. */
function outline(grow: number) {
  const x = BASIN.x + grow, y = BASIN.y + grow, r = BASIN.corner + grow, s = new THREE.Shape();
  s.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false).lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false).lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, 1.5 * Math.PI, false);
  return s;
}

function waterMaterial(level: PoolLevel, res: { x: number; y: number }) {
  const n = level.plugs.length, spots = level.plugs.map((p) => new THREE.Vector4(p.x, p.y, 0, p.reach)), funnels = level.plugs.map((p) => new THREE.Vector4(p.wide, p.deep, 0, PLUG_SIZE[p.name]));
  const bulge = { value: 0 }, open = level.plugs.map(() => 0);
  const m = painted("pool-water", {
    ...waterColours(), uHole: colour("#1F4B63"),
    uSpot: { value: spots }, uFunnel: { value: funnels }, uTint: { value: level.plugs.map((p) => new THREE.Color(PLUG_COLOURS[p.name])) }, uBulge: bulge, uOpen: { value: open },
    uHeight: { value: null as THREE.Texture | null }, uTexel: { value: new THREE.Vector2(1 / res.x, 1 / res.y) }, uBand: { value: bandFor(RIPPLES.cell) }, uSunDir: { value: sunAcross() }, uDuck: { value: new THREE.Vector4() },
  }, `uniform sampler2D uHeight; uniform vec2 uTexel, uSunDir; uniform float uBand; uniform vec4 uDuck;
    uniform vec3 uHole, uTint[${n}]; uniform vec4 uSpot[${n}], uFunnel[${n}]; uniform float uOpen[${n}];\n${waterLook}`, `
    float n = noise(vP * 0.7 + uTime * 0.5), foam = 0.0;
    vec2 q = abs(vP) - vec2(${(BASIN.x - BASIN.corner).toFixed(1)}, ${(BASIN.y - BASIN.corner).toFixed(1)});
    float side = ${BASIN.corner.toFixed(1)} - (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0));
    c = mix(uColor, uDeep, smoothstep(1.0, 8.0, side + 2.0 * noise(vP * 0.2)));
    c = lightWeb(c, vP, uTime, 2.0, 1.0);
    vec2 uv = vP / vec2(${(2 * BASIN.x).toFixed(1)}, ${(2 * BASIN.y).toFixed(1)}) + 0.5;
    c = lightBands(c, -dot(uBand * slopeOf(uHeight, uv, uTexel), uSunDir));
    for (int i = 0; i < ${n}; i++) {
      vec2 d = vP - uSpot[i].xy;
      float r = length(d), on = uSpot[i].z, big = uFunnel[i].w;
      // The plug, seen through the water while it's in
      float plug = (1.0 - on) * step(r, big);
      c = mix(c, mix(uTint[i] * (0.86 + 0.14 * step(r, big * 0.78)), uHole, step(0.5, uOpen[i])), 0.8 * plug);
      foam = max(foam, 0.7 * (1.0 - on) * step(abs(r - big - 0.12), 0.09));
      if (on <= 0.0 || r > uSpot[i].w) continue;
      // The whirlpool: darker towards the middle, with arms of foam winding in
      float k = 1.0 - smoothstep(0.55, 1.0, r / uSpot[i].w), arms = 4.0;
      c = mix(c, uDeep * 0.84, on * k * (1.0 - step(uFunnel[i].x * 2.1, r)));
      c = mix(c, uHole * 1.6, on * (1.0 - step(uFunnel[i].x * 1.05, r)));
      float turn = arms * (atan(d.y, d.x) + 1.7 * log(r + 0.15)) / 6.28318 - uFunnel[i].z;
      float arm = abs(fract(turn) - 0.5), wide = 0.08 + 0.1 * noise(vec2(turn * 1.5, r * 0.9)) + 0.05 * k;
      foam = max(foam, step(arm, wide * k) * step(0.25, on * k + 0.1 * n));
      float hole = on * 0.95;
      if (r < hole) { c = uHole; foam = 0.0; }
      else if (r < hole + 0.16) foam = 1.0;
    }
    foam = max(foam, max(edgeFoam(side, vP, uTime, 2.0), twinkles(vP, uTime, 2.0)));
    foam = max(foam, max(rippleFoam(texture2D(uHeight, uv), vP), duckFoam(vP, uDuck, uTime)));
    c = mix(c, uFoam, foam);`);
  // (the same shape as PoolLevel.waterAt)
  m.vertexShader = m.vertexShader.replace("void main() {", `uniform vec4 uSpot[${n}], uFunnel[${n}]; uniform float uBulge;
    float waterAt(vec2 p) {
      float z = 0.0;
      for (int i = 0; i < ${n}; i++) {
        float r = length(p - uSpot[i].xy);
        if (uSpot[i].z > 0.0 && r < uSpot[i].w) z -= uFunnel[i].y * uSpot[i].z * (1.0 - smoothstep(0.45, 1.0, r / uSpot[i].w)) / (1.0 + r * r / (uFunnel[i].x * uFunnel[i].x));
      }
      vec2 d = p - uSpot[0].xy;
      return z + uBulge * exp(-dot(d, d) / 6.0);
    }
    void main() {`).replace("#include <begin_vertex>", "#include <begin_vertex>\n transformed.y += waterAt(vec2(position.x, -position.z));");
  return { m, spots, funnels, bulge, open };
}

export function buildPool(scene: THREE.Scene, renderer: THREE.WebGLRenderer, opts: WaterOptions, b: ToThree, level: PoolLevel) {
  let seed = 9;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  const plain = (geo: THREE.BufferGeometry) => { geo.setAttribute("aWhite", new THREE.Float32BufferAttribute(new Array(geo.getAttribute("position").count).fill(0), 1)); return geo; };

  // --- The water, and the pool's edge ---
  const grid = { ...gridOver({ minX: -BASIN.x, maxX: BASIN.x, minY: -BASIN.y, maxY: BASIN.y }, RIPPLES.cell, BASIN.corner), steps: RIPPLES.steps, size: RIPPLES.size };
  const water = waterMaterial(level, grid.res), layer = rippleLayer(renderer, grid, opts);
  mesh(plain(new THREE.PlaneGeometry(2 * BASIN.x, 2 * BASIN.y, 240, 152).rotateX(-Math.PI / 2)), water.m, false);
  const edge = outline(1.5);
  edge.holes.push(new THREE.Path(outline(0).getPoints(12)));
  mesh(new THREE.ExtrudeGeometry(edge, { depth: 0.5, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.12, curveSegments: 14 }).rotateX(-Math.PI / 2).translate(0, -0.12, 0), celMaterial("tub"));
  const deck = new THREE.Shape([[-62, -44], [62, -44], [62, 42], [-62, 42]].map(([x, y]) => new THREE.Vector2(x, y)));
  deck.holes.push(new THREE.Path(outline(1).getPoints(12)));
  const tiles = painted("pool-deck", { uA: colour("#F3DDBD"), uB: colour("#E9CDA8") }, "uniform vec3 uA, uB;", `
    vec2 k = vP / 4.0, f = abs(fract(k) - 0.5);
    c = mix(uA, uA * 0.97, step(0.5, hash(floor(k))));
    c = mix(c, uB, step(0.485, max(f.x, f.y)));`);
  mesh(plain(new THREE.ShapeGeometry(deck, 14).rotateX(-Math.PI / 2)), tiles, false).position.y = 0.3;
  const lawn = new THREE.Shape().absarc(0, 0, 400, 0, 2 * Math.PI, false);
  lawn.holes.push(new THREE.Path(outline(1).getPoints(12)));
  mesh(new THREE.ShapeGeometry(lawn, 32).rotateX(-Math.PI / 2), flatMaterial("lawn"), false).position.y = 0.2;

  // --- The end of the slide: a tube over the back edge, with its water pouring out ---
  const path = new THREE.CatmullRomCurve3([b(-26, 62, 34), b(-18, 46, 24), b(-7, 37, 14), b(SPOUT.x, 27, 7), b(SPOUT.x, 21.5, SPOUT.z)]);
  const tube = mesh(new THREE.TubeGeometry(path, 60, 2.3, 22), celMaterial("sponge"));
  (tube.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
  for (let i = 0; i <= 10; i++) {
    const hoop = mesh(new THREE.TorusGeometry(2.4, i === 10 ? 0.42 : 0.24, 10, 30), celMaterial(i % 2 ? "petal" : "hotTap")), k = i / 10;
    hoop.position.copy(path.getPointAt(k));
    hoop.lookAt(path.getPointAt(k).add(path.getTangentAt(k)));
  }
  const inside = mesh(new THREE.CircleGeometry(2.25, 28), new THREE.MeshBasicMaterial({ color: "#8A6A2E" }), false);
  inside.position.copy(path.getPointAt(0.93));
  inside.lookAt(path.getPointAt(1).add(path.getTangentAt(1)));
  for (const k of [0.18, 0.42, 0.66, 0.86]) { const p = path.getPointAt(k), h = p.y - 2.4; if (h > 0.6) mesh(new THREE.CylinderGeometry(0.45, 0.6, h, 12), celMaterial("petal")).position.set(p.x, h / 2 + 0.2, p.z); }
  const pour = new THREE.PlaneGeometry(3, 1, 6, 14), at = pour.getAttribute("position");
  for (let i = 0; i < at.count; i++) {
    const across = at.getX(i) * (1 - 0.1 * at.getY(i)), t = 0.5 - at.getY(i);
    pour.getAttribute("uv").setXY(i, 6 * t, at.getX(i) / 1.5);
    at.setXYZ(i, ...b(SPOUT.x + across, 21.7 - 4.6 * t, SPOUT.z - 1.5 + 0.35 * (across / 1.5) ** 2 - 3.2 * t * t).toArray());
  }
  mesh(plain(pour), painted("pool-pour", { uA: colour(PALETTE.water), uB: colour(PALETTE.bubble) }, "uniform vec3 uA, uB;", `
    float s = noise(vec2(vUv.x * 0.7 - uTime * 6.0, vUv.y * 5.0));
    c = mix(uA, uB, max(step(0.6, s), step(0.86, abs(vUv.y))));`, THREE.DoubleSide), false);

  // --- Round the pool ---
  type Place = { at: THREE.Vector3; size: number; turn?: number };
  const many = (geo: THREE.BufferGeometry, mat: THREE.Material, places: Place[], cast = true) => {
    const m = new THREE.InstancedMesh(geo, mat, places.length), turn = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    places.forEach((p, i) => m.setMatrixAt(i, new THREE.Matrix4().compose(p.at, turn.setFromAxisAngle(up, p.turn ?? 0), new THREE.Vector3().setScalar(p.size))));
    m.castShadow = cast;
    m.receiveShadow = true;
    scene.add(m);
  };
  const poles: Place[] = [], shades: Place[][] = [[], []], towels: Place[][] = [[], []], beds: Place[] = [];
  [-50, -38, -20, 14, 26, 40, 52].forEach((x, i) => {
    const y = 29 + 2 * rnd();
    poles.push({ at: b(x, y, 4.8), size: 1 });
    shades[i % 2].push({ at: b(x, y, 9.6), size: 1 });
    beds.push({ at: b(x + 5, y - 1, 1), size: 1 });
    towels[i % 2].push({ at: b(x + 5, y - 1, 1.55), size: 1 });
  });
  many(new THREE.CylinderGeometry(0.2, 0.2, 9.6, 8), celMaterial("petal"), poles);
  const shade = (odd: boolean) => mergeGeometries(Array.from({ length: 4 }, (_, i) => new THREE.ConeGeometry(5, 2.6, 4, 1, false, ((2 * i + (odd ? 1 : 0)) / 8) * 2 * Math.PI, Math.PI / 4)));
  (["hotTap", "coldTap"] as const).forEach((key, i) => { many(shade(false), celMaterial(key), shades[i]); many(shade(true), celMaterial("petal"), shades[i]); many(new THREE.BoxGeometry(2.6, 0.15, 5.6), flatMaterial(i ? "pipShirt" : "sponge"), towels[i]); });
  many(new THREE.BoxGeometry(3, 0.9, 6.2), celMaterial("boardWood"), beds);
  const trunks: Place[] = [], crowns: Place[] = [];
  for (let i = 0; i < 46; i++) {
    const x = -95 + (190 * i) / 45 + 3 * rnd(), y = 50 + 26 * rnd(), k = 0.9 + 0.7 * rnd();
    if (Math.abs(x + 20) < 11 && y < 68) continue; // (the slide comes through here)
    trunks.push({ at: b(x, y, 4 * k), size: k });
    for (const [dx, up, r] of [[0, 12, 5.5], [3.6, 9.6, 4], [-3.4, 9.9, 4.2]]) crowns.push({ at: b(x + dx * k, y, up * k), size: r * k });
  }
  many(new THREE.CylinderGeometry(0.8, 1.1, 9, 10), celMaterial("bark"), trunks);
  many(new THREE.IcosahedronGeometry(1, 3), celMaterial("hedge"), crowns);

  // --- Where the blue plughole comes out: a nozzle at each place, with a ring that lights up when it's that one's turn ---
  const nozzles = PLACES.map((p) => {
    const at = b(p.fountain.x, p.fountain.y, p.name === "baby" ? p.z : 0), nozzle = mesh(new THREE.TorusGeometry(0.75, 0.22, 10, 28).rotateX(Math.PI / 2), celMaterial("coldTap"));
    const lit = mesh(new THREE.TorusGeometry(1.5, 0.3, 10, 36).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#FFE27A" }), false), arrow = mesh(new THREE.ConeGeometry(0.95, 1.7, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: "#FFE27A" }), false);
    nozzle.position.copy(at); lit.position.copy(at); arrow.position.copy(at);
    lit.position.y += 0.15;
    return { lit, arrow, y: at.y };
  });
  // The diving board
  const [spring, baby] = PLACES, back = 33.5, plank = new THREE.Group(), length = back - spring.x + 1.1;
  plank.position.copy(b(back, spring.y, spring.z - 0.12));
  const wood = new THREE.Mesh(new THREE.BoxGeometry(length + 2, 0.24, 2.1).translate(1 - length / 2, 0, 0), celMaterial("coldTap")), tip = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.26, 2.12).translate(0.7 - length, 0, 0), celMaterial("petal"));
  for (const m of [wood, tip]) { m.castShadow = m.receiveShadow = true; plank.add(m); }
  scene.add(plank);
  for (const side of [-0.8, 0.8]) {
    mesh(new THREE.CylinderGeometry(0.18, 0.18, spring.z, 10), celMaterial("chrome")).position.copy(b(back - 1, spring.y + side, spring.z / 2));
    mesh(new THREE.CylinderGeometry(0.14, 0.14, spring.z + 2, 10), celMaterial("chrome")).position.copy(b(back + 1, spring.y + side, spring.z / 2 + 1));
  }
  for (let i = 0; i < 4; i++) mesh(new THREE.CylinderGeometry(0.11, 0.11, 1.6, 8).rotateX(Math.PI / 2), celMaterial("chrome")).position.copy(b(back + 1, spring.y, 1.1 + i));
  // The baby pool: three soft rings, one on the other
  (["hotTap", "sponge", "teal"] as const).forEach((key, i) => { mesh(new THREE.TorusGeometry(TRIP.baby + 0.3, 0.36, 14, 48).rotateX(Math.PI / 2), celMaterial(key)).position.copy(b(baby.fountain.x, baby.fountain.y, 0.55 + 0.45 * i)); });
  mesh(plain(new THREE.CircleGeometry(TRIP.baby + 0.2, 40).rotateX(-Math.PI / 2)), painted("pool-baby", waterColours(), waterLook, "c = lightWeb(uColor, vP, uTime, 0.8, 1.0);"), false).position.copy(b(baby.fountain.x, baby.fountain.y, baby.z));

  const giant = level.plugs[4];
  /** A chain floating from the giant plug to each of the others, hooked on until that plug's game is done. */
  const chains = level.plugs.slice(0, 4).map((p) => {
    const dx = p.x - giant.x, dy = p.y - giant.y, l = Math.hypot(dx, dy), from = PLUG_SIZE.giant - 0.4, to = l - (p.reach ? 4.5 : PLUG_SIZE[p.name] + 0.2), count = Math.floor((to - from) / 0.75);
    const m = new THREE.InstancedMesh(new THREE.TorusGeometry(0.34, 0.11, 8, 16), celMaterial(({ red: "hotTap", yellow: "sponge", green: "spongePad", blue: "coldTap", giant: "plug" } satisfies Record<PlugName, PaletteKey>)[p.name]), count);
    m.frustumCulled = false;
    m.castShadow = true;
    scene.add(m);
    return { m, name: p.name, off: 0, at: (i: number) => { const d = from + ((i + 0.5) / count) * (to - from); return { x: giant.x + (dx / l) * d, y: giant.y + (dy / l) * d }; }, turn: Math.atan2(dy, dx) };
  });
  const o = new THREE.Object3D();
  return {
    /** A ring spreading over the water. */
    ripple(x: number, y: number, hard: number) { layer?.splash(x, y, hard); },
    /** The duck's own ripples, for it to bob on. */
    get underHull() { return layer?.hull ?? HULL_CALM; },
    clear() { layer?.clear(); },
    /** Tallest live ripple (simulation units; slow, for tests). */
    ripplePeak: () => layer?.peak() ?? 0,
    /** Whether each plug is out (its hole shows even when the water is calm). */
    open: water.open,
    /** `duck`: its pushes on the water, or null while it isn't afloat. */
    update(dt: number, duck: WaterInput | null = null) {
      clock.value = level.t;
      showDuck(water.m.uniforms, duck);
      if (layer) { layer.step(dt, duck); water.m.uniforms.uHeight.value = layer.texture; }
      level.plugs.forEach((p, i) => { water.spots[i].z = p.level; water.funnels[i].z += dt * p.level * (p.name === "yellow" ? 0.95 + 0.65 * Math.max(0, level.wind) : 1.5); });
      water.bulge.value = level.bulge;
      const { trip } = level;
      nozzles.forEach((n, i) => {
        const on = !!trip && trip.at === i && (trip.phase === "pick" || trip.phase === "rumble"), k = 1 + 0.12 * Math.sin(level.t * 14);
        n.lit.visible = n.arrow.visible = on;
        n.lit.scale.set(k, 1, k);
        n.arrow.position.y = n.y + 4.2 + 0.5 * Math.sin(level.t * 9);
        n.arrow.rotation.y = 3 * level.t;
      });
      // (it bends when it's landed on or pushed off, and quivers after)
      const onBoard = trip && trip.phase === "there" && PLACES[trip.at].name === "board";
      plank.rotation.z = onBoard || Math.abs(plank.rotation.z) > 0.002 ? 0.1 * level.bump * Math.cos((1 - level.bump) * 12) : 0;
      for (const c of chains) {
        // Unhooked, it splashes loose and sinks
        c.off = level.loose.has(c.name) ? Math.min(1, c.off + dt / 1.6) : 0;
        c.m.visible = c.off < 1;
        for (let i = 0; i < c.m.count; i++) {
          const p = c.at(i);
          o.position.copy(b(p.x, p.y, level.waterAt(p.x, p.y) + 0.08 + 0.05 * Math.sin(level.t * 2 + i * 0.6) + 2.2 * Math.sin(Math.PI * Math.min(1, c.off * 1.6)) * Math.sin((i / c.m.count) * Math.PI) - 1.6 * c.off * c.off));
          o.rotation.set(i % 2 ? 0 : Math.PI / 2, c.turn, 0, "YXZ");
          o.updateMatrix();
          c.m.setMatrixAt(i, o.matrix);
        }
        c.m.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
