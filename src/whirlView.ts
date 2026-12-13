/**
 * Draws the plug and whirlpool (src/whirlpool.ts): a chain from a ring on the far end rim down into
 * the water to the plug, the plug dangling from the rim while it's out, a dark dimple over the plug
 * hole and foam motes spiralling in. Placeholder shapes until the Blender version exists.
 */
import * as THREE from "three";
import { TUB } from "./bathroom";
import { celMaterial, flatMaterial } from "./style";
import { WHIRL, type Whirlpool } from "./whirlpool";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

const LINKS = 26;

export class WhirlView {
  private readonly links: THREE.InstancedMesh;
  private readonly plug: THREE.Mesh;
  private readonly dimple: THREE.Mesh;
  /** The plug seen through the water while it's in. */
  private readonly hole: THREE.Mesh;
  private readonly motes: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly anchor: THREE.Vector3;
  private lift = 0;

  constructor(scene: THREE.Scene, private readonly b: ToThree, private readonly whirl: Whirlpool, private readonly z: number,
    private readonly rise: (x: number, y: number) => number = () => 0) {
    const chrome = celMaterial("chrome");
    const rimX = TUB.length / 2 - TUB.rim / 2;
    this.anchor = new THREE.Vector3(rimX, WHIRL.chainY, TUB.top + 0.08);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.04, 8, 20), chrome);
    ring.position.copy(b(this.anchor.x, this.anchor.y, this.anchor.z));
    ring.rotation.y = Math.PI / 2;
    ring.castShadow = true;
    scene.add(ring);
    this.links = new THREE.InstancedMesh(new THREE.TorusGeometry(0.07, 0.022, 6, 12), chrome, LINKS);
    this.links.castShadow = true;
    this.links.frustumCulled = false;
    scene.add(this.links);
    this.plug = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.12, 24), celMaterial("plug"));
    this.plug.castShadow = true;
    scene.add(this.plug);
    this.hole = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24),
      new THREE.MeshBasicMaterial({ color: "#3C5866", transparent: true, opacity: 0.55, depthWrite: false }));
    this.hole.rotation.x = -Math.PI / 2;
    scene.add(this.hole);
    this.dimple = new THREE.Mesh(new THREE.CircleGeometry(1, 40),
      new THREE.MeshBasicMaterial({ color: "#2E6F86", transparent: true, opacity: 0, depthWrite: false }));
    this.dimple.rotation.x = -Math.PI / 2;
    scene.add(this.dimple);
    this.motes = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), flatMaterial("bubble"), WHIRL.maxMotes);
    this.motes.frustumCulled = false;
    scene.add(this.motes);
    this.update(0);
  }

  update(t: number) {
    const w = this.whirl, b = this.b, d = this.dummy;
    // The plug rises out of the water to hang from the rim while it's out
    this.lift += ((w.plugOut ? 1 : 0) - this.lift) * 0.12;
    const surface = this.z + this.rise(w.x, w.y);
    const inHole = new THREE.Vector3(w.x, w.y, surface - 0.25);
    const hanging = new THREE.Vector3(this.anchor.x - 0.45, this.anchor.y, this.anchor.z - 0.3);
    const plugAt = inHole.clone().lerp(hanging, this.lift);
    this.plug.position.copy(b(plugAt.x, plugAt.y, plugAt.z));
    this.plug.visible = this.lift > 0.05;
    this.hole.visible = this.lift < 0.95;
    (this.hole.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - this.lift);
    this.hole.position.copy(b(w.x, w.y, surface + 0.006));
    // The chain runs from the ring over the inside of the rim, then floats along the water to the plug
    const edge = new THREE.Vector3(this.anchor.x - TUB.rim / 2 - 0.12, this.anchor.y, surface + 0.03);
    const end = this.lift > 0.5 ? plugAt.clone().setZ(plugAt.z + 0.08) : new THREE.Vector3(w.x, w.y, surface + 0.03).lerp(plugAt, this.lift);
    const first = this.anchor.distanceTo(edge), total = first + edge.distanceTo(end);
    for (let i = 0; i < LINKS; i++) {
      const at = ((i + 0.5) / LINKS) * total;
      const p = at < first ? this.anchor.clone().lerp(edge, at / first) : edge.clone().lerp(end, (at - first) / (total - first));
      const q = at < first ? edge : end, from = at < first ? this.anchor : edge;
      if (at >= first) p.z = Math.max(p.z, this.z + this.rise(p.x, p.y) + 0.03); // floats on the water
      d.position.copy(b(p.x, p.y, p.z));
      d.lookAt(b(q.x, q.y, q.z).add(b(p.x, p.y, p.z)).sub(b(from.x, from.y, from.z)));
      d.rotateZ(i % 2 ? Math.PI / 2 : 0);
      d.scale.setScalar(1);
      d.updateMatrix();
      this.links.setMatrixAt(i, d.matrix);
    }
    this.links.instanceMatrix.needsUpdate = true;
    // A dark dimple over the plug hole that wobbles as it spins
    const lv = w.level;
    const dim = this.dimple.material as THREE.MeshBasicMaterial;
    dim.opacity = 0.35 * lv;
    this.dimple.visible = lv > 0.01;
    this.dimple.scale.setScalar(WHIRL.core * (0.8 + 0.1 * Math.sin(t * 7)) * lv);
    this.dimple.position.copy(b(w.x, w.y, surface + 0.012));
    // Foam motes, flattened, fading in and out
    w.motes.forEach((m, i) => {
      const life = Math.min(1, m.age / 0.4, (WHIRL.moteLife - m.age) / 1.2, Math.hypot(m.x - w.x, m.y - w.y) / 0.5);
      d.position.copy(b(m.x, m.y, this.z + this.rise(m.x, m.y) + 0.015));
      d.rotation.set(0, 0, 0);
      d.scale.set(m.r * life, m.r * life * 0.6, m.r * life);
      d.updateMatrix();
      this.motes.setMatrixAt(i, d.matrix);
    });
    this.motes.count = w.motes.length;
    this.motes.instanceMatrix.needsUpdate = true;
  }
}
