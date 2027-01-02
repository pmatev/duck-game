/** Drops and other little pieces of water. Part of the level kit (docs/level-kit.md): each level splashes with these. */
import * as THREE from "three";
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

/** Round white drops that fly up, fall and shrink. */
export class Drops extends Bits {
  /** `count`: how many there can be at once. `shrink`: how much smaller they are at the end (0..1). */
  constructor(scene: THREE.Scene, b: ToThree, count: number, gravity: number, private readonly random: () => number, shrink = 0.7) {
    super(scene, b, new THREE.IcosahedronGeometry(1, 1), flatMaterial("bubble"), count, gravity, (k) => 1 - shrink * k);
  }

  /**
   * Drops bursting out of a spot, up to `wide` (units a second) sideways and `high` upwards. `ring`: how far from the
   * spot they start. `vary`: how much their sizes differ. `life`: how long they last (s).
   */
  burst(x: number, y: number, z: number, count: number, wide: number, high: number, size = 0.16, { ring = 0.3, vary = 0.9, life = 0.5 + 0.06 * high } = {}) {
    const { random } = this;
    for (let i = 0; i < count; i++) {
      const a = random() * 6.283, v = wide * (0.3 + 0.7 * random());
      this.add(x + ring * Math.cos(a), y + ring * Math.sin(a), z, v * Math.cos(a), v * Math.sin(a), high * (0.4 + 0.6 * random()), size * (0.6 + vary * random()), life);
    }
  }
}
