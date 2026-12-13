/**
 * The bathroom, in the flat cel style of art/scenes/duck_flat.py but laid out at real-world sizes
 * (the Blender render's tub was too small for the room and the duck too big for the tub).
 * One unit is 10 cm: sizes below are written in metres times M. Positions use Blender
 * coordinates (Z up, Y into the room) and are converted with `b()`. The tub is centred on x = y = 0.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { celMaterial, flatMaterial, type PaletteKey } from "./style";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Units per metre. */
export const M = 10;

/** The tub, in units: a typical 1.7 m x 0.75 m bath with its rim 55 cm off the floor, filled to 3 cm below the rim (a full bath, so the rim never hides the duck). */
export const TUB = {
  length: 1.7 * M, width: 0.75 * M, radius: 0.12 * M,
  /** Rim width (seen from above) and the rounding where the rim meets the inside. */
  rim: 0.06 * M, bevel: 0.012 * M,
  /** Bottom of the shell (it stands on little feet) and top of the rim. */
  base: 0.1 * M, top: 0.55 * M,
  water: 0.52 * M,
};

const holeX = TUB.length / 2 - TUB.rim, holeY = TUB.width / 2 - TUB.rim;
/** Water surface of the tub, in Blender coordinates. */
export const TUB_WATER = { minX: -holeX, maxX: holeX, minY: -holeY, maxY: holeY, z: TUB.water };

/** The walls: the back wall runs behind the tub, the left wall sits past the sink. Ceiling 2.4 m. */
export const ROOM = { back: 0.4 * M, left: -1.65 * M, height: 2.4 * M, right: 2.0 * M, front: -2.6 * M };

export function buildBathroom(scene: THREE.Scene, b: ToThree): void {
  const cel = new Map<PaletteKey, THREE.Material>();
  const flat = new Map<PaletteKey, THREE.Material>();
  const C = (k: PaletteKey) => cel.get(k) ?? cel.set(k, celMaterial(k)).get(k)!;
  const F = (k: PaletteKey) => flat.get(k) ?? flat.set(k, flatMaterial(k)).get(k)!;

  /** Box centred at (x, y, z) with half-extents (sx, sy, sz), Blender axes. */
  function box(c: [number, number, number], h: [number, number, number], mat: THREE.Material, radius = 0, segs = 2) {
    const [w, d, hgt] = [h[0] * 2, h[1] * 2, h[2] * 2];
    const geo = radius > 0
      ? new RoundedBoxGeometry(w, hgt, d, segs, Math.min(radius, w / 2, d / 2, hgt / 2) * 0.999)
      : new THREE.BoxGeometry(w, hgt, d);
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(b(...c));
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }

  function sphere(c: [number, number, number], s: [number, number, number], mat: THREE.Material, seg = 32) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, seg / 2), mat);
    m.position.copy(b(...c));
    m.scale.set(s[0], s[2], s[1]);
    m.castShadow = true;
    scene.add(m);
    return m;
  }

  function cyl(c: [number, number, number], r: number, depth: number, mat: THREE.Material, alongY = false, verts = 48) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, depth, verts), mat);
    m.position.copy(b(...c));
    if (alongY) m.rotation.x = Math.PI / 2; // Blender: rotated 90° about X, axis along Y
    m.castShadow = true;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  }

  // --- Room -------------------------------------------------------------------
  // 30 cm floor tiles in a checkerboard
  const tile = 0.3 * M;
  const tileGeo = new RoundedBoxGeometry(tile - 0.04, 0.1, tile - 0.04, 2, 0.09);
  const nx0 = Math.floor(ROOM.left / tile), nx1 = Math.ceil(ROOM.right / tile);
  const ny0 = Math.floor(ROOM.front / tile), ny1 = Math.ceil(ROOM.back / tile);
  for (const k of ["floor", "floor2"] as const) {
    const cells: [number, number][] = [];
    for (let i = nx0; i < nx1; i++) for (let j = ny0; j < ny1; j++) {
      if (((i + j) % 2 !== 0) === (k === "floor")) cells.push([(i + 0.5) * tile, (j + 0.5) * tile]);
    }
    const inst = new THREE.InstancedMesh(tileGeo, F(k), cells.length);
    const mtx = new THREE.Matrix4();
    cells.forEach(([x, y], n) => inst.setMatrixAt(n, mtx.makeTranslation(b(x, y, -0.05))));
    inst.receiveShadow = true;
    scene.add(inst);
  }
  const cx = (ROOM.left + ROOM.right) / 2, cy = (ROOM.front + ROOM.back) / 2;
  const hx = (ROOM.right - ROOM.left) / 2, hy = (ROOM.back - ROOM.front) / 2;
  box([cx, cy, -0.12], [hx + 1, hy + 1, 0.05], F("grout"));
  // Walls don't cast shadows: with the sun behind them they would darken the
  // whole room, and the Blender renders keep the floor and bath in sunlight.
  const wallT = 0.1 * M, skirt = 0.1 * M, h = ROOM.height / 2;
  for (const w of [
    box([cx, ROOM.back + wallT / 2, h], [hx + 1, wallT / 2, h], F("wall")),
    box([ROOM.left - wallT / 2, cy, h], [wallT / 2, hy + 1, h], F("wall")),
    box([cx, ROOM.back - 0.02 * M, skirt / 2], [hx + 1, 0.02 * M, skirt / 2], F("trim")),
    box([ROOM.left + 0.02 * M, cy, skirt / 2], [0.02 * M, hy + 1, skirt / 2], F("trim")),
  ]) w.castShadow = false;

  // --- Bath tub: rounded rectangle with a rounded hole, extruded upwards ---------
  const rr = (w: number, h: number, r: number) => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2 + r, -h / 2);
    s.lineTo(w / 2 - r, -h / 2);
    s.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    s.lineTo(w / 2, h / 2 - r);
    s.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    s.lineTo(-w / 2 + r, h / 2);
    s.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    s.lineTo(-w / 2, -h / 2 + r);
    s.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);
    return s;
  };
  const bev = TUB.bevel;
  const outline = rr(TUB.length - 2 * bev, TUB.width - 2 * bev, TUB.radius);
  // Inside corners round no more than the gap the duck keeps from the sides (EDGE_PAD), so it never pokes through
  const hole = rr(holeX * 2, holeY * 2, 0.06 * M);
  outline.holes.push(hole);
  const shell = new THREE.ExtrudeGeometry(outline, {
    depth: TUB.top - TUB.base - 2 * bev, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 5, curveSegments: 16,
  });
  shell.rotateX(-Math.PI / 2); // extrude along +Y (up)
  const tub = new THREE.Mesh(shell, C("tub"));
  tub.position.copy(b(0, 0, TUB.base + bev));
  tub.castShadow = true;
  scene.add(tub);
  const under = (TUB.water - 0.3 - TUB.base) / 2; // stops short of the water so the two never fight
  box([0, 0, TUB.base + under], [holeX + 0.08, holeY + 0.08, under], C("tubIn")); // fills the base under the water
  // The water surface itself is drawn by water.ts
  const footX = TUB.length / 2 - 0.12 * M, footY = TUB.width / 2 - 0.06 * M;
  for (const fx of [-footX, footX]) for (const fy of [-footY, footY]) sphere([fx, fy, TUB.base * 0.8], [0.5, 0.5, 0.4], C("feet"), 16);
  // A 9 x 6 cm bar of soap on the back rim near the tap end (the tap itself is drawn by tapView.ts)
  box([-(TUB.length / 2 - 0.2 * M), TUB.width / 2 - TUB.rim / 2, TUB.top + 0.15], [0.45, 0.3, 0.15], C("soap"), 0.1, 3);

  // --- Props --------------------------------------------------------------------
  // Bath mat (80 x 50 cm) in front of the tub
  box([0.1 * M, -(TUB.width / 2 + 0.35 * M), 0.03], [0.4 * M, 0.25 * M, 0.03], F("mat"), 0.02);
  // Towel (50 x 70 cm) on a rail on the left wall
  const towelY = -1.0 * M;
  box([ROOM.left + 0.04 * M, towelY, 1.05 * M], [0.02 * M, 0.25 * M, 0.35 * M], C("towel"), 0.12, 3);
  cyl([ROOM.left + 0.04 * M, towelY, 1.42 * M], 0.012 * M, 0.6 * M, C("frame"), true, 16);
  // Pedestal sink (basin top 85 cm) against the back wall, left of the tub, with a round mirror above
  const sinkX = -1.27 * M, sinkY = ROOM.back - 0.25 * M;
  cyl([sinkX, sinkY, 0.38 * M], 0.08 * M, 0.76 * M, C("sink"));
  sphere([sinkX, sinkY, 0.8 * M], [0.28 * M, 0.23 * M, 0.09 * M], C("sink"), 48);
  cyl([sinkX, ROOM.back - 0.01 * M, 1.5 * M], 0.3 * M, 0.08, C("frame"), true, 64);
  cyl([sinkX, ROOM.back - 0.016 * M, 1.5 * M], 0.26 * M, 0.06, F("mirror"), true, 64);
  // Potted plant (pot 32 cm across) right of the tub
  const potX = 1.15 * M, potY = ROOM.back - 0.22 * M, potR = 0.16 * M, potH = 0.32 * M;
  cyl([potX, potY, potH / 2], potR, potH, C("pot"));
  const k = potR / 0.45; // the Blender plant's proportions, scaled to the pot
  for (let a = 0; a < 7; a++) {
    const ang = (a * 2 * Math.PI) / 7;
    const leaf = sphere([potX + 0.35 * k * Math.cos(ang), potY + 0.35 * k * Math.sin(ang), potH + 0.45 * k], [0.16 * k, 0.16 * k, 0.55 * k], C("leaf"), 20);
    // Blender Euler (0.45 sin, -0.45 cos, 0) about X and Y; three: X stays, Blender Y -> three -Z
    leaf.rotation.set(0.45 * Math.sin(ang), 0, 0.45 * Math.cos(ang), "XZY");
  }
}
