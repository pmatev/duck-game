/**
 * Drawing the kitchen's floor, rough version: the dip by the back door and what stands in it (stools, washing
 * machine, Biscuit's bed), the back door with its dog flap, and the garden outside. Rules: src/kitchenFloor.ts.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { FLOOR, LAKE } from "./kitchenFloor";
import type { KitchenLevel } from "./kitchen";
import { gushMaterial } from "./kitchenWater";
import type { PaletteKey } from "./style";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;
type Corner = [number, number, number];
/** What the room builder lends: its materials, and a box between two corners (heights from the floor). */
export interface Builder {
  scene: THREE.Scene;
  b: ToThree;
  C: (k: PaletteKey) => THREE.Material;
  F: (k: PaletteKey) => THREE.Material;
  box: (lo: Corner, hi: Corner, mat: THREE.Material, radius?: number, shadow?: boolean) => THREE.Mesh;
}

/** The rest of the kitchen's floor is a step up from the dip. */
const STEP = 0.7;
const WALL = 0.6;

export function buildFloor({ scene, b, C, F, box }: Builder, level: KitchenLevel) {
  const { minX, maxX, minY } = FLOOR, back = 4, front = -24;
  // Tiles: a step up everywhere but the dip, whose own tiles match the ones its water shows (src/kitchenLake.ts)
  const tile = (i: number, j: number, x0: number, x1: number, z: number) =>
    box([Math.max(x0, i * 3 + 0.03), j * 3 + 0.03, z - 0.1], [Math.min(x1, i * 3 + 2.97), j * 3 + 2.97, z], F((i + j) % 2 ? "floor" : "floor2"), 0, false);
  for (let i = -9; i < 19; i++) for (let j = -8; j < 2; j++) {
    const low = j * 3 >= minY;
    if (!low || i * 3 < minX) tile(i, j, -99, low ? minX : maxX, STEP);
    if (low && (i + 1) * 3 > minX) tile(i, j, minX, maxX, 0);
  }
  box([-27, front, -0.3], [maxX, back, -0.12], F("grout"), 0, false);
  box([-27, front, 0], [maxX, minY, STEP - 0.05], F("trim"), 0, false);
  box([-27, minY, 0], [minX, -3.6, STEP - 0.05], F("trim"), 0, false);
  box([minX, back - 0.15, 0], [maxX, back + 0.1, 1.1], F("frame"), 0, false); // skirting

  // Bar stools. Their seats fade when they'd hide the duck
  const seats = FLOOR.stools.map((s) => {
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(FLOOR.legR, FLOOR.legR, FLOOR.seatZ, 14), C("boardWood"));
      leg.position.copy(b(s.x + i * FLOOR.stoolLeg, s.y + j * FLOOR.stoolLeg, FLOOR.seatZ / 2));
      leg.castShadow = true;
      scene.add(leg);
    }
    const seat = new THREE.Group();
    const wood = new THREE.MeshBasicMaterial({ color: "#D9A574", transparent: true }), rim = new THREE.MeshBasicMaterial({ color: "#B97F50", transparent: true });
    const top = new THREE.Mesh(new THREE.CylinderGeometry(FLOOR.seatR, FLOOR.seatR, 0.36, 40), [rim, wood, rim]);
    top.castShadow = true;
    seat.add(top);
    seat.position.copy(b(s.x, s.y, FLOOR.seatZ));
    scene.add(seat);
    return { ...s, mats: [wood, rim], seen: 1 };
  });

  const washer = buildWasher({ scene, b, C, F, box });

  // Biscuit's bed: a squashy cushion in a low basket
  const bd = FLOOR.bed, cx = (bd.minX + bd.maxX) / 2, cy = (bd.minY + bd.maxY) / 2;
  box([bd.minX, bd.minY, 0], [bd.maxX, bd.maxY, bd.top - 0.2], C("denim"), 0.35);
  const cushion = new THREE.Mesh(new RoundedBoxGeometry(bd.maxX - bd.minX - 0.5, 0.6, bd.maxY - bd.minY - 0.5, 4, 0.28), C("cream"));
  cushion.castShadow = cushion.receiveShadow = true;
  scene.add(cushion);

  const door = buildDoor({ scene, b, C, F, box });

  return {
    update(dt: number, camera: THREE.Vector3) {
      const { sim, floor } = level, p = sim.pos;
      // A seat is in the way if the line from the camera to the duck passes through it
      const duck = b(p.x, p.y, level.z - FLOOR.z), k = (FLOOR.seatZ - duck.y) / Math.max(1e-3, camera.y - duck.y);
      const at = duck.lerp(camera, k);
      for (const s of seats) {
        const hides = level.onFloor && k > 0 && Math.hypot(at.x - s.x, -at.z - s.y) < FLOOR.seatR + 0.8;
        s.seen += ((hides ? 0.25 : 1) - s.seen) * (1 - Math.exp(-dt / 0.12));
        for (const m of s.mats) m.opacity = s.seen;
      }
      washer.update(dt, level);
      const sat = floor.onBed(p.x, p.y) && level.mode === "land" ? 0.12 : 0;
      const squash = sat + (floor.onBed(p.x, p.y) ? 0.3 * sim.bump : 0);
      cushion.scale.y = 1 - squash;
      cushion.position.copy(b(cx, cy, bd.top - 0.3 - 0.3 * squash));
      door.update(dt, level);
    },
  };
}

/** Built into the back wall, with a round door at the duck's end that bursts open. */
function buildWasher({ scene, b, C, F, box }: Builder) {
  const { x, halfWidth: w } = FLOOR.washer, face = FLOOR.maxY;
  box([x - w, face, 0], [x + w, 4.2, 8.4], C("tub"), 0.2);
  box([x - w + 0.3, face - 0.06, 7], [x + w - 0.3, face + 0.1, 8.1], F("mirror"), 0, false);
  for (const [i, k] of [[-1.9, "coldTap"], [-1, "hotTap"]] as const) {
    const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.3, 24).rotateX(Math.PI / 2), C(k));
    knob.position.copy(b(x + i, face - 0.15, 7.55));
    scene.add(knob);
  }
  const middle = 3.4, r = 2;
  const drum = new THREE.Mesh(new THREE.CircleGeometry(r, 48), F("coldTap"));
  drum.position.copy(b(x, face - 0.02, middle));
  // Washing going round: odd socks and suds
  const load = new THREE.Group();
  for (const [a, d, s, k] of [[0.3, 1.1, 0.6, "welly"], [2.2, 1, 0.55, "sponge"], [3.6, 1.15, 0.6, "bubble"], [5, 0.9, 0.5, "pipShirt"]] as const) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(s, 24), F(k));
    m.position.set(d * Math.cos(a), d * Math.sin(a), 0.02);
    m.scale.y = 0.6;
    load.add(m);
  }
  load.position.copy(b(x, face - 0.04, middle));
  const hinge = new THREE.Group(); // on its left side
  hinge.position.copy(b(x - r - 0.1, face - 0.12, middle));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.24, 14, 48), C("chrome"));
  const glass = new THREE.Mesh(new THREE.CircleGeometry(r, 48), new THREE.MeshBasicMaterial({ color: "#DFF3F8", transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
  ring.position.x = glass.position.x = r + 0.1;
  ring.castShadow = true;
  hinge.add(ring, glass);
  scene.add(drum, load, hinge);
  // The gush: a sheet of suds arching out of the door onto the floor
  const arc = new THREE.PlaneGeometry(2.6, 1, 1, 16), pos = arc.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const t = 0.5 - pos.getY(i); // 0 at the door, 1 where it lands
    pos.setXYZ(i, pos.getX(i) * (1 + 0.5 * t), (middle - 0.9) * (1 - t * t), 2.2 * t);
  }
  const paint = gushMaterial(), gush = new THREE.Mesh(arc, paint);
  gush.position.copy(b(x, face - 0.1, 0));
  scene.add(gush);
  let open = 0, turn = 0;
  return {
    update(dt: number, level: KitchenLevel) {
      const { washing, gush: g } = level.floor, on = washing !== Infinity;
      open += ((g > 0.05 ? 1 : 0) - open) * (1 - Math.exp(-dt / 0.12));
      hinge.rotation.y = -1.9 * open;
      turn += dt * (on ? 9 : 0.4);
      load.rotation.z = turn;
      const shake = on && washing < LAKE.washerShake ? 0.07 * Math.sin(level.t * 70) : 0;
      for (const m of [drum, load]) m.position.x = x + shake;
      hinge.position.x = x - r - 0.1 + shake;
      paint.uniforms.uTime.value = level.t;
      gush.visible = g > 0.02;
      gush.scale.set(g * (1 + 0.06 * Math.sin(level.t * 23)), 1, g);
    },
  };
}

/** The back door's wall, inside and out, with the dog flap hanging in its hole, and the garden beyond. */
function buildDoor({ scene, b, C, F, box }: Builder) {
  const x0 = FLOOR.maxX, x1 = x0 + WALL, f = FLOOR.flap, lo = f.y - f.halfWidth, hi = f.y + f.halfWidth, top = f.height;
  const doorLo = f.y - 4, doorHi = f.y + 4, doorTop = 20;
  const plain = (y0: number, y1: number, z0: number, z1: number, k: PaletteKey, out = 0) => box([x0 - out, y0, z0], [x1 + out, y1, z1], F(k), 0, false);
  plain(-24, doorLo, 0, 26, "wall");
  plain(doorHi, 4, 0, 26, "wall");
  plain(doorLo, doorHi, doorTop, 26, "wall");
  // The house goes on, outside
  box([x1 - 0.2, -60, -1], [x1, -24, 26], F("wall"), 0, false);
  box([x1 - 0.2, 4, -1], [x1, 40, 26], F("wall"), 0, false);
  // The door: a frame, panels round the flap's hole, and a window
  for (const [y0, y1] of [[doorLo - 0.5, doorLo], [doorHi, doorHi + 0.5]]) plain(y0, y1, 0, doorTop + 0.5, "frame", 0.12);
  plain(doorLo - 0.5, doorHi + 0.5, doorTop, doorTop + 0.6, "frame", 0.12);
  plain(doorLo, lo, 0, 9, "teal");
  plain(hi, doorHi, 0, 9, "teal");
  plain(lo, hi, top, 9, "teal");
  plain(doorLo, doorHi, 9, doorTop, "teal");
  plain(doorLo + 1, doorHi - 1, 10.5, doorTop - 1, "sky", 0.05);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.35, 20, 14), C("frame"));
  knob.position.copy(b(x0 - 0.35, doorLo + 0.8, 9.6));
  scene.add(knob);
  // Round the hole, a bright surround, so it reads as the way out from across the room
  for (const [y0, y1, z0, z1] of [[lo - 0.35, lo, 0, top + 0.35], [hi, hi + 0.35, 0, top + 0.35], [lo, hi, top, top + 0.35]]) plain(y0, y1, z0, z1, "sponge", 0.1);
  const hinge = new THREE.Group();
  hinge.position.copy(b(x0 + 0.2, f.y, top));
  const panel = new THREE.Mesh(new RoundedBoxGeometry(0.14, top - 0.1, 2 * f.halfWidth - 0.1, 2, 0.06), pawMaterials(C("welly")));
  panel.position.y = -(top - 0.1) / 2;
  hinge.add(panel);
  scene.add(hinge);

  // The garden: a lawn a step down, flowerpots by the door, and the water running off down it
  const out = -(FLOOR.z - FLOOR.gardenZ);
  box([x1, -60, out - 0.4], [130, 40, out - 0.12], F("leaf"), 0, false);
  box([x1, doorLo - 1, out - 0.2], [x1 + 1.2, doorHi + 1, out - 0.04], F("grout"), 0, false);
  for (const y of [doorLo - 2.6, doorHi + 2.6]) {
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.8, 2, 28), C("pot")), bush = new THREE.Mesh(new THREE.ConeGeometry(1.3, 3.6, 28), C("leaf"));
    pot.position.copy(b(x1 + 2, y, out + 0.9));
    bush.position.copy(b(x1 + 2, y, out + 3.6));
    for (const m of [pot, bush]) { m.castShadow = true; scene.add(m); }
  }
  const stream = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 24, 1).rotateX(-Math.PI / 2), F("water"));
  const suds = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 24, 1).rotateX(-Math.PI / 2), F("bubble"));
  for (const m of [stream, suds]) { m.receiveShadow = true; scene.add(m); }
  // Water bursting through the flap behind the duck
  const spout = new THREE.PlaneGeometry(2 * f.halfWidth, 1, 1, 12).rotateY(Math.PI / 2), pos = spout.getAttribute("position");
  for (let i = 0; i < pos.count; i++) { const t = 0.5 - pos.getY(i); pos.setXYZ(i, 3.4 * t, (1 - t * t) * (0.9 - out) + out, pos.getZ(i) * (1 + 0.3 * t)); }
  const paint = gushMaterial(), burst = new THREE.Mesh(spout, paint);
  burst.position.copy(b(x1 - 0.1, f.y, 0));
  scene.add(burst);
  const lay = (m: THREE.Mesh, wide: number, long: number, z: number, t: number) => {
    const p = m.geometry.getAttribute("position");
    for (let i = 0; i < p.count; i++) { // (its edges wander)
      const u = (i % 25) / 24, side = i < 25 ? -1 : 1;
      p.setXYZ(i, u * long, 0, side * (wide * (1 - 0.35 * u ** 6) + 0.18 * Math.sin(u * 17 - t * 3 + side)));
    }
    p.needsUpdate = true;
    m.position.copy(b(x1 + 0.1, f.y, z));
    m.visible = long > 0.1;
    m.frustumCulled = false;
  };
  return {
    update(_dt: number, level: KitchenLevel) {
      hinge.rotation.z = level.floor.flap;
      const long = level.mode === "out" ? 13 * level.modeFor : 0;
      lay(suds, 1.95, long, out - 0.05, level.t);
      lay(stream, 1.7, Math.max(0, long - 0.35), out - 0.03, level.t);
      paint.uniforms.uTime.value = level.t;
      burst.visible = long > 0;
    },
  };
}

/** The flap's panel: plain edges, with a paw print on both faces (box sides: +x, -x, then the edges). */
function pawMaterials(edge: THREE.Material): THREE.Material[] {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#D95B5B"; g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#FFF8EC";
  const dot = (x: number, y: number, rx: number, ry: number) => { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
  dot(64, 82, 22, 18); dot(34, 58, 9, 12); dot(53, 42, 9, 13); dot(75, 42, 9, 13); dot(94, 58, 9, 12);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const face = new THREE.MeshBasicMaterial({ map: tex });
  return [face, face, edge, edge, edge, edge];
}
