/**
 * Water in the air: the drops thrown up when something lands in it, bumps into its side, or sprays. Every level uses the same
 * white drops, drawn as one instanced mesh.
 */
import * as THREE from "three";
import { seededRandom } from "./floaters";
import { flatMaterial } from "./style";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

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

/** The drops a splash throws up, for the levels at the duck's own scale. */
export class Splash {
  readonly drops: Bits;
  /** Own random numbers, so test runs always look the same. */
  private readonly rnd = seededRandom(1);

  constructor(scene: THREE.Scene, b: ToThree, gravity = 12, count = 120) {
    this.drops = new Bits(scene, b, new THREE.IcosahedronGeometry(1, 1), flatMaterial("bubble"), count, gravity, (k) => 1 - 0.6 * k);
  }

  /** Something hits the water at (x, y, z) this hard (0..1). */
  at(x: number, y: number, z: number, hard: number) {
    const n = Math.round(10 + 26 * hard);
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * this.rnd(), out = (1 + 2.2 * this.rnd()) * (0.5 + hard), r = this.rnd();
      this.drops.add(x + 0.3 * Math.cos(a), y + 0.3 * Math.sin(a), z, out * Math.cos(a), out * Math.sin(a), (2 + 3.5 * r) * (0.4 + 0.8 * hard), 0.07 + 0.1 * r * (0.4 + hard), 0.8);
    }
  }
  update(dt: number) { this.drops.update(dt); }
  clear() { this.drops.clear(); }
}
