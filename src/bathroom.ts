/**
 * The bathroom, rebuilt from art/scenes/duck_flat.py with three.js primitives.
 * Positions are given in Blender coordinates (Z up) and converted with `b()`.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { celMaterial, flatMaterial, type PaletteKey } from "./style";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Water surface of the tub, in Blender coordinates. */
export const TUB_WATER = { minX: -2.62, maxX: 2.62, minY: 3.43, maxY: 5.77, z: 1.32 };

/** Builds the room and returns the flat water surface, so another water look can replace it. */
export function buildBathroom(scene: THREE.Scene, b: ToThree): THREE.Mesh {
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
  const tileGeo = new RoundedBoxGeometry(0.96, 0.1, 0.96, 2, 0.03);
  for (const k of ["floor", "floor2"] as const) {
    const cells: [number, number][] = [];
    for (let i = -7; i < 7; i++) for (let j = -7; j < 7; j++) {
      if (((i + j) % 2 !== 0) === (k === "floor")) cells.push([i + 0.5, j + 0.5]);
    }
    const inst = new THREE.InstancedMesh(tileGeo, F(k), cells.length);
    const mtx = new THREE.Matrix4();
    cells.forEach(([x, y], n) => inst.setMatrixAt(n, mtx.makeTranslation(b(x, y, -0.05))));
    inst.receiveShadow = true;
    scene.add(inst);
  }
  box([0, 0, -0.12], [7, 7, 0.05], F("grout"));
  // Walls don't cast shadows: with the sun behind them they would darken the
  // whole room, and the Blender renders keep the floor and bath in sunlight.
  for (const w of [
    box([0, 6.6, 3], [7, 0.1, 3], F("wall")),
    box([-6.6, 0, 3], [0.1, 7, 3], F("wall")),
    box([0, 6.47, 0.35], [7, 0.04, 0.35], F("trim")),
    box([-6.47, 0, 0.35], [0.04, 7, 0.35], F("trim")),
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
  const outline = rr(5.76, 2.86, 0.5);
  const hole = rr(5.24, 2.34, 0.42);
  outline.holes.push(hole);
  const shell = new THREE.ExtrudeGeometry(outline, {
    depth: 1.36, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.12, bevelSegments: 5, curveSegments: 16,
  });
  shell.rotateX(-Math.PI / 2); // extrude along +Y (up)
  const tub = new THREE.Mesh(shell, C("tub"));
  tub.position.copy(b(0, 4.6, 0.12));
  tub.castShadow = true;
  scene.add(tub);
  box([0, 4.6, 0.6], [2.7, 1.25, 0.5], C("tubIn")); // fills the base under the water
  const water = box([0, 4.6, TUB_WATER.z - 0.02], [2.68, 1.22, 0.02], F("water"));
  for (const fx of [-2.4, 2.4]) for (const fy of [3.4, 5.8]) sphere([fx, fy, 0.1], [0.2, 0.2, 0.14], C("feet"), 16);
  box([-2.75, 4.6, 1.68], [0.22, 0.14, 0.08], C("soap"), 0.07, 3);

  // --- Props --------------------------------------------------------------------
  box([0.3, 2.3, 0.03], [1.4, 0.75, 0.03], F("mat"), 0.02);
  box([-6.45, 0.8, 2.3], [0.12, 0.85, 1.0], C("towel"), 0.12, 3);
  cyl([-6.52, 0.8, 3.35], 0.05, 2.0, C("frame"), true, 16);
  cyl([0, 6.5, 4.0], 1.0, 0.08, C("frame"), true, 64);
  cyl([0, 6.44, 4.0], 0.85, 0.06, F("mirror"), true, 64);
  cyl([-5.5, 4.4, 0.75], 0.22, 1.5, C("sink"));
  sphere([-5.5, 4.4, 1.6], [0.75, 0.6, 0.25], C("sink"), 48);
  cyl([3.9, 5.9, 0.45], 0.45, 0.9, C("pot"));
  for (let a = 0; a < 7; a++) {
    const ang = (a * 2 * Math.PI) / 7;
    const leaf = sphere([3.9 + 0.35 * Math.cos(ang), 5.9 + 0.35 * Math.sin(ang), 1.35], [0.16, 0.16, 0.55], C("leaf"), 20);
    // Blender Euler (0.45 sin, -0.45 cos, 0) about X and Y; three: X stays, Blender Y -> three -Z
    leaf.rotation.set(0.45 * Math.sin(ang), 0, 0.45 * Math.cos(ang), "XZY");
  }
  return water;
}
