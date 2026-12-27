/** Drawing the ducks won for goals (src/bathDucks.ts): the duck's model standing still, each in its own colour, and what it wears. */
import * as THREE from "three";
import { BathDucks, DUCKS, ROW, wonDucks, type Extra } from "./bathDucks";
import { Duck } from "./duck";
import type { FlowAt } from "./floaters";
import { Bits } from "./gardenWater";
import { POOL_GOALS } from "./poolGoals";
import { changeSave, loadSave } from "./save";
import type { Bounds } from "./sim";
import { celMaterial, flatMaterial, type PaletteKey } from "./style";
import { seededRandom } from "./sums";

/** Size of one, as a share of the duck model (the player's is 0.5). */
const SCALE = 0.19;
/** The top of the head, in the model's own units (x forward, y up). */
const HEAD = { x: 0.55, y: 2.24 };

export class BathDucksView {
  readonly level: BathDucks;
  private readonly objects: THREE.Group[];
  /** Beaks and eyes are the same on all of them, so each is drawn in one go. */
  private readonly shared: THREE.InstancedMesh[] = [];
  private readonly drops: Bits;
  private readonly random = seededRandom(31);
  private readonly materials = new Map<PaletteKey, THREE.Material>();
  private readonly parts: Record<"duck" | "beak" | "eye", THREE.BufferGeometry>;

  /** `heightAt`: the water's height at a spot, over its calm level `z`. `wait`: seconds before new ones drop in. `all`: show every duck, won or not, and keep nothing (?ducks=all). */
  constructor(scene: THREE.Scene, private readonly b: (x: number, y: number, z: number) => THREE.Vector3, bounds: Bounds, private readonly z: number, private readonly heightAt: (x: number, y: number) => number, wait?: number, private readonly all = false) {
    const save = loadSave(), ids = all ? POOL_GOALS.map((g) => g.id) : wonDucks(save), seen = new Set(all ? [] : save.bath);
    this.level = new BathDucks(bounds, ids, seen, wait);
    // The browser's Back button may bring this page back just as it was left: start again if more have been won since
    addEventListener("pageshow", (e) => { if (e.persisted && !all && wonDucks(loadSave()).length !== ids.length) location.reload(); });
    this.parts = {} as typeof this.parts;
    // (toys don't move their wings or beaks, so the model's shape is used as it is, without its bones)
    new Duck().object.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) this.parts[(m.material as THREE.Material).name.slice(4) as "duck"] = m.geometry; });
    this.objects = ids.map((id) => {
      const g = new THREE.Group(), { body, extra } = DUCKS[id];
      g.add(this.mesh(this.parts.duck, body));
      if (extra) g.add(this.extra(extra));
      g.scale.setScalar(SCALE);
      scene.add(g);
      return g;
    });
    for (const key of ["beak", "eye"] as const) {
      const m = new THREE.InstancedMesh(this.parts[key], this.cel(key), ids.length);
      m.frustumCulled = false;
      this.shared.push(m);
      scene.add(m);
    }
    this.drops = new Bits(scene, b, new THREE.IcosahedronGeometry(1, 1), flatMaterial("bubble"), 80, ROW.gravity, (k) => 1 - 0.7 * k);
  }

  private cel(key: PaletteKey) { return this.materials.get(key) ?? this.materials.set(key, celMaterial(key)).get(key)!; }
  private mesh(geometry: THREE.BufferGeometry, key: PaletteKey, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geometry, this.cel(key));
    m.position.set(x, y, z);
    m.castShadow = true;
    return m;
  }

  private extra(what: Extra): THREE.Object3D {
    const g = new THREE.Group(), { x, y } = HEAD, add = (geometry: THREE.BufferGeometry, key: PaletteKey, px = x, py = y, pz = 0) => { const m = this.mesh(geometry, key, px, py, pz); g.add(m); return m; };
    const can = (top: number, bottom: number, high: number) => new THREE.CylinderGeometry(top, bottom, high, 24), ball = (r: number) => new THREE.SphereGeometry(r, 20, 14);
    if (what === "ring") add(new THREE.TorusGeometry(1.12, 0.3, 14, 40).rotateX(Math.PI / 2), "hotTap", -0.1, 0.62);
    if (what === "bowl") add(new THREE.SphereGeometry(0.66, 24, 12, 0, 2 * Math.PI, 0, Math.PI / 2).scale(1, 0.8, 1), "bowl", x, y - 0.22);
    if (what === "cap") add(can(0.4, 0.46, 0.5), "collarRed", x, y + 0.14);
    if (what === "nightcap") { add(new THREE.ConeGeometry(0.52, 1.1, 24), "coldTap", x - 0.2, y + 0.35).rotation.z = 0.5; add(ball(0.2), "bubble", x - 0.5, y + 0.88); }
    if (what === "chick") for (const [part, key] of [["duck", "duckling"], ["beak", "beak"], ["eye", "eye"]] as const) add(this.parts[part], key, x, y - 0.06).scale.setScalar(0.45);
    if (what === "propeller") { add(ball(0.52).scale(1, 0.55, 1), "coldTap", x, y - 0.06); add(can(0.05, 0.05, 0.35), "eye", x, y + 0.35); add(new THREE.CapsuleGeometry(0.13, 1.1, 6, 14).rotateX(Math.PI / 2).scale(1, 0.4, 1), "hotTap", x, y + 0.54).rotation.y = 0.6; }
    if (what === "sailor") { add(can(0.62, 0.5, 0.28), "bubble", x, y + 0.06); add(ball(0.4).scale(1, 0.5, 1), "bubble", x, y + 0.2); }
    if (what === "handle") add(new THREE.TorusGeometry(0.34, 0.1, 12, 28), "chrome", x, y + 0.26).rotation.y = Math.PI / 2;
    if (what === "crown") { add(can(0.46, 0.4, 0.3), "collarRed", x, y + 0.06); for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; add(new THREE.ConeGeometry(0.17, 0.42, 12), "collarRed", x + 0.38 * Math.cos(a), y + 0.36, 0.38 * Math.sin(a)); } }
    return g;
  }

  update(dt: number, movers: readonly { x: number; y: number; size: number }[], flowAt: FlowAt) {
    const { level } = this;
    level.step(dt, movers, flowAt);
    if (level.landed.length && !this.all) changeSave((s) => { s.bath = [...new Set([...s.bath, ...level.landed.map((k) => k.id)])]; });
    for (const k of level.landed) for (let i = 0; i < 12; i++) {
      const a = this.random() * 6.283, v = 1.3 * (0.3 + 0.7 * this.random());
      this.drops.add(k.x, k.y, this.z, v * Math.cos(a), v * Math.sin(a), 3 * (0.4 + 0.6 * this.random()), 0.06 * (0.6 + 0.8 * this.random()), 0.6);
    }
    level.ducks.forEach((k, i) => {
      const o = this.objects[i], rise = k.state === "afloat" ? this.heightAt(k.x, k.y) + 0.015 * Math.sin(level.t * 2 + i * 1.7) : k.z;
      o.visible = k.state !== "waiting";
      o.position.copy(this.b(k.x, k.y, this.z - 0.05 + rise));
      o.rotation.set(0, k.turn, 0.04 * Math.sin(level.t * 1.6 + i * 2.1));
      o.scale.setScalar(o.visible ? SCALE : 0); // (so its beak and eyes aren't seen either)
      o.updateMatrix();
      for (const m of this.shared) m.setMatrixAt(i, o.matrix);
    });
    for (const m of this.shared) m.instanceMatrix.needsUpdate = true;
    this.drops.update(dt);
  }
}
