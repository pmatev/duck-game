/**
 * Drawing the kitchen's appliances and furniture, rough version: the kettle, toaster, coffee machine and basil on
 * the counter, and the cooker, fridge, bin, step stool and mop bucket down on the floor. Where the solid ones stand
 * is in ROOM (src/kitchenMap.ts) and FLOOR (src/kitchenFloor.ts).
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { ROOM } from "./kitchenMap";
import { FLOOR } from "./kitchenFloor";
import type { Builder } from "./kitchenFloorView";
import type { PaletteKey } from "./style";

/** Puts shapes into a group standing at a spot; positions inside it are x right, y into the room, z up. */
function kit({ scene, b, C }: Builder, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.position.copy(b(x, y, z));
  scene.add(g);
  const put = (geo: THREE.BufferGeometry, k: PaletteKey, at: [number, number, number] = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, C(k));
    m.position.copy(b(...at));
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
  };
  return {
    put,
    block: (w: number, d: number, h: number, k: PaletteKey, at: [number, number, number], round = 0.1) => put(new RoundedBoxGeometry(w, h, d, 3, Math.min(round, w / 2, d / 2, h / 2) * 0.99), k, at),
    tube: (r1: number, r2: number, h: number, k: PaletteKey, at: [number, number, number]) => put(new THREE.CylinderGeometry(r1, r2, h, 36), k, at),
    ball: (r: number, k: PaletteKey, at: [number, number, number]) => put(new THREE.SphereGeometry(r, 24, 16), k, at),
    turned: (profile: [number, number][], k: PaletteKey) => put(new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), 44), k),
    /** A round bar bent through these points. */
    bar: (points: [number, number, number][], r: number, k: PaletteKey) => put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => b(...p))), 28, r, 12), k),
  };
}

export function buildAppliances(to: Builder) {
  const top = ROOM.counterZ, { kettle, basil, toaster, coffee } = ROOM;

  // A stove-top kettle, its spout towards the sink
  const k = kit(to, kettle.x, kettle.y, top), r = kettle.r;
  k.turned([[0, 0], [r * 0.92, 0], [r, 0.25], [r * 0.97, 0.8], [r * 0.72, 1.45], [r * 0.42, 1.72], [0, 1.75]], "jamJar");
  k.turned([[0, 1.72], [r * 0.46, 1.72], [r * 0.4, 1.86], [0, 1.95]], "chrome");
  k.ball(0.15, "plug", [0, 0, 2.05]);
  k.bar([[-0.6, -0.1, 0.75], [-0.98, -0.16, 1.15], [-1.18, -0.2, 1.6]], 0.15, "jamJar");
  k.bar([[-0.5, 0, 1.55], [-0.45, 0, 2.3], [0, 0, 2.55], [0.45, 0, 2.3], [0.5, 0, 1.55]], 0.09, "plug");

  // A two-slice toaster, toast up
  const w = toaster.maxX - toaster.minX, d = toaster.maxY - toaster.minY, h = toaster.top;
  const t = kit(to, (toaster.minX + toaster.maxX) / 2, (toaster.minY + toaster.maxY) / 2, top);
  t.block(w - 0.1, d - 0.1, 0.2, "plug", [0, 0, 0.1]);
  t.block(w, d, h - 0.2, "bowl", [0, 0, 0.2 + (h - 0.2) / 2], 0.32);
  for (const i of [-1, 1]) {
    t.block(w * 0.72, 0.24, 0.06, "plug", [0, i * 0.3, h], 0.02);
    t.block(w * 0.6, 0.17, 0.8, "boardWood", [0, i * 0.3, h + 0.05], 0.12);
    t.block(w * 0.52, 0.18, 0.7, "cream", [0, i * 0.3, h + 0.04], 0.1);
  }
  t.block(0.12, 0.34, 0.16, "plug", [-w / 2 - 0.05, 0, h * 0.68], 0.05);
  const dial = t.tube(0.17, 0.17, 0.1, "chrome", [w * 0.3, -d / 2 - 0.02, 0.6]);
  dial.rotation.x = Math.PI / 2;

  // A coffee machine with its jug, half full
  const cw = coffee.maxX - coffee.minX, cd = coffee.maxY - coffee.minY, ch = coffee.top, front = -cd / 2;
  const c = kit(to, (coffee.minX + coffee.maxX) / 2, (coffee.minY + coffee.maxY) / 2, top);
  c.block(cw, cd, 0.35, "teal", [0, 0, 0.175], 0.1);
  c.block(cw, cd * 0.42, ch, "teal", [0, cd * 0.29, ch / 2], 0.16);
  c.block(cw, cd, ch * 0.32, "teal", [0, 0, ch * 0.84], 0.16);
  c.block(cw * 0.6, 0.06, 0.42, "cream", [-0.2, front, ch * 0.84], 0.03);
  c.ball(0.1, "sponge", [cw * 0.34, front, ch * 0.84]);
  c.tube(0.62, 0.62, 0.06, "plug", [0, -0.12, 0.38]);
  c.put(new THREE.CylinderGeometry(0.56, 0.5, 0.75, 32), "hairPip", [0, -0.12, 0.79]);
  c.put(new THREE.CylinderGeometry(0.42, 0.56, 0.42, 32), "mirror", [0, -0.12, 1.37]);
  c.tube(0.45, 0.45, 0.12, "plug", [0, -0.12, 1.64]);
  c.bar([[0.42, -0.3, 1.5], [0.85, -0.5, 1.4], [0.8, -0.48, 0.85], [0.5, -0.32, 0.75]], 0.07, "plug");

  // Basil in a pot by the edge
  const p = kit(to, basil.x, basil.y, top);
  p.turned([[0, 0], [basil.r * 0.72, 0], [basil.r * 0.95, 0.75], [basil.r, 0.75], [basil.r, 0.98], [basil.r * 0.86, 0.98], [basil.r * 0.8, 0.85], [0, 0.85]], "pot");
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4, out = 0.62 * Math.sqrt(i / 13);
    const leaf = p.ball(0.3, "leaf", [out * Math.cos(a), out * Math.sin(a), 1.75 - 0.75 * out + 0.12 * (i % 3)]);
    leaf.scale.set(1.15, 0.6, 0.85);
    leaf.rotation.set(0.5 * Math.sin(a), a, 0.5 * Math.cos(a));
  }
}

export function buildFurniture(to: Builder) {
  const { C, F, box } = to, face = FLOOR.maxY, { cooker, fridge, bin, bucket, steps } = FLOOR;

  // The cooker, between the washing machine and the fridge, with a pan on top; a worktop runs over both machines
  const x0 = cooker.minX, x1 = cooker.maxX, mid = (x0 + x1) / 2;
  box([x0, face, 0.3], [x1, 4.2, 8.4], C("cream"), 0.12);
  box([x0 + 0.1, face + 0.06, 0], [x1 - 0.1, 4.2, 0.4], F("plug"), 0, false);
  box([x0 + 0.35, face - 0.08, 1.5], [x1 - 0.35, face + 0.1, 6], C("plug"), 0.15);
  box([x0 + 0.8, face - 0.11, 2.1], [x1 - 0.8, face, 4.7], F("orange"), 0.12, false); // the oven light is on
  box([x0 + 1.1, face - 0.13, 3.1], [x1 - 1.1, face - 0.05, 3.2], F("plug"), 0, false); // its shelf
  box([x0 + 0.6, face - 0.42, 5.35], [x1 - 0.6, face - 0.22, 5.6], C("chrome"), 0.09);
  for (let i = 0; i < 4; i++) {
    const knob = kit(to, x0 + 0.85 + (i * (x1 - x0 - 1.7)) / 3, face - 0.12, 7.3).tube(0.3, 0.34, 0.3, i ? "chrome" : "hotTap", [0, 0, 0]);
    knob.rotation.x = Math.PI / 2;
  }
  box([FLOOR.washer.x - FLOOR.washer.halfWidth - 0.1, face - 0.2, 8.4], [x1 + 0.1, 4.2, 8.9], C("counter"), 0.1);
  const pan = kit(to, mid - 0.6, face + 0.1, 8.9);
  pan.turned([[0, 0], [1.05, 0], [1.1, 1.1], [1.18, 1.15], [0, 1.2]], "welly");
  pan.turned([[0, 1.2], [1.12, 1.18], [0.7, 1.42], [0, 1.5]], "chrome");
  pan.ball(0.17, "plug", [0, 0, 1.62]);

  // The fridge: two doors with long handles, magnets and a child's drawing
  const f0 = fridge.minX, f1 = fridge.maxX;
  box([f0, face, 0.3], [f1, 4.6, 15], C("mirror"), 0.3);
  box([f0 + 0.06, face - 0.16, 0.7], [f1 - 0.06, face + 0.1, 8.2], C("mirror"), 0.22);
  box([f0 + 0.06, face - 0.16, 8.4], [f1 - 0.06, face + 0.1, 14.9], C("mirror"), 0.22);
  box([f0 + 0.1, face + 0.06, 0], [f1 - 0.1, 4.6, 0.4], F("plug"), 0, false);
  for (const [lo, hi] of [[4.2, 7.6], [9, 12.2]]) box([f0 + 0.4, face - 0.5, lo], [f0 + 0.65, face - 0.26, hi], C("chrome"), 0.1);
  const stuck = face - 0.18;
  box([f0 + 1.7, stuck - 0.02, 4.3], [f1 - 0.8, stuck, 6.9], F("tile"), 0, false);
  const art = kit(to, (f0 + f1) / 2 + 0.45, stuck - 0.04, 5.4), flat = (radius: number, at: [number, number, number], key: PaletteKey, squash = 1) => { const m = art.put(new THREE.CircleGeometry(radius, 28), key, at); m.material = F(key); m.scale.y = squash; m.castShadow = false; };
  flat(0.5, [-0.1, 0, -0.15], "duck", 0.7); // a duck, of course
  flat(0.29, [0.32, -0.01, 0.3], "duck");
  flat(0.1, [0.62, -0.02, 0.28], "beak", 0.6);
  flat(0.04, [0.38, -0.03, 0.38], "eye");
  box([f0 + 1.9, stuck - 0.06, 4.6], [f1 - 1, stuck - 0.03, 4.75], F("water"), 0, false);
  for (const [i, key] of (["hotTap", "sponge", "spongePad", "soap"] as const).entries()) box([f0 + 1.6 + i * 0.62, stuck - 0.14, 7.25 - (i % 2) * 0.12], [f0 + 1.95 + i * 0.62, stuck, 7.6 - (i % 2) * 0.12], C(key), 0.08);

  // A pedal bin
  const n = kit(to, bin.x, bin.y, 0);
  n.tube(bin.r, bin.r, 0.3, "plug", [0, 0, 0.15]);
  n.tube(bin.r * 0.98, bin.r * 0.96, bin.top - 0.75, "towel", [0, 0, 0.3 + (bin.top - 0.75) / 2]);
  n.turned([[0, bin.top - 0.45], [bin.r * 1.02, bin.top - 0.45], [bin.r * 0.95, bin.top - 0.25], [bin.r * 0.6, bin.top - 0.05], [0, bin.top]], "chrome");
  n.block(0.7, 0.5, 0.14, "chrome", [-0.3, -bin.r - 0.15, 0.62], 0.06);

  // A child's step stool: two treads to hop up
  const high = steps[1];
  for (const s of steps) {
    const cx = (s.minX + s.maxX) / 2, cy = (s.minY + s.maxY) / 2, sw = s.maxX - s.minX, sd = s.maxY - s.minY, g = kit(to, cx, cy, 0);
    g.block(sw + 0.08, sd, 0.24, "sponge", [0, 0, s.top - 0.12], 0.1);
    for (const i of [-1, 1]) g.block(sw - 0.1, 0.22, s.top - 0.2, "tub", [0, i * (sd / 2 - 0.18), (s.top - 0.2) / 2], 0.06);
    for (let i = -1; i <= 1; i++) g.block(0.14, sd * 0.66, 0.05, "frame", [i * 0.38, 0, s.top + 0.005], 0.02); // grips
  }
  box([high.maxX - 0.2, high.minY + 0.3, 0.1], [high.maxX - 0.05, high.maxY - 0.3, high.top - 0.2], C("tub"), 0.05);

  // The mop in its bucket: it's going to be needed
  const m = kit(to, bucket.x, bucket.y, 0), br = bucket.r, bh = bucket.top;
  m.turned([[0, 0.1], [br * 0.72, 0.1], [br * 0.98, bh], [br * 1.06, bh], [br * 1.06, bh - 0.16], [br * 0.95, bh - 0.18]], "hotTap");
  m.turned([[br * 0.92, bh - 0.02], [br * 0.86, bh - 0.35], [0, bh - 0.35]], "water");
  m.bar([[-br, 0, bh - 0.1], [-br * 0.8, -br * 0.75, bh + 0.05], [0, -br * 1.18, bh + 0.1], [br * 0.8, -br * 0.75, bh + 0.05], [br, 0, bh - 0.1]], 0.05, "chrome");
  m.bar([[0, 0.1, bh - 0.3], [0.5, 0.4, 4.6], [1, 0.7, 7.6]], 0.11, "boardWood");
  for (let i = 0; i < 9; i++) { const a = i * 0.7; m.bar([[0.05, 0.12, bh + 0.35], [0.05 + 0.33 * Math.cos(a), 0.12 + 0.33 * Math.sin(a), bh + 0.12], [0.05 + 0.42 * Math.cos(a), 0.12 + 0.42 * Math.sin(a), bh - 0.4]], 0.1, "cream"); }
}
