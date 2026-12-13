/**
 * Draws the bath tap (src/tap.ts): a chrome spout on the end rim, red and blue handles either side
 * that give a quarter turn when bumped, the falling stream, a froth ring where it lands and the
 * bubbles drifting down the current. Placeholder shapes until the Blender version exists.
 */
import * as THREE from "three";
import { TUB } from "./bathroom";
import { celMaterial, flatMaterial } from "./style";
import { TAP, type Tap } from "./tap";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

export class TapView {
  private readonly stream: THREE.Mesh;
  private readonly froth: THREE.Mesh;
  private readonly handles: THREE.Object3D[] = [];
  private readonly bubbles: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private turn = 0;
  private readonly mouthZ: number;

  constructor(scene: THREE.Scene, private readonly b: ToThree, private readonly tap: Tap, private readonly z: number,
    private readonly rise: (x: number, y: number) => number = () => 0) {
    const chrome = celMaterial("chrome");
    const rimX = -(TUB.length / 2 - TUB.rim / 2), top = TUB.top;
    const add = (m: THREE.Mesh) => { m.castShadow = true; scene.add(m); return m; };
    // Spout: a pillar on the end rim, an arm reaching over the water and a short mouth pointing down
    const pillarH = 0.9;
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, pillarH, 24), chrome)).position.copy(b(rimX, 0, top + pillarH / 2));
    const armL = tap.spoutX - rimX + 0.1;
    const arm = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.13, armL, 6, 16), chrome));
    arm.rotation.z = Math.PI / 2;
    arm.position.copy(b(rimX + armL / 2, 0, top + pillarH));
    this.mouthZ = top + pillarH - 0.22;
    add(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.22, 20), chrome)).position.copy(b(tap.spoutX, 0, this.mouthZ + 0.11));
    // Handles: a short stem and a round cap that turns, red (hot) on one side and blue (cold) on the other
    for (const [y, key] of [[TAP.handleY, "hotTap"], [-TAP.handleY, "coldTap"]] as const) {
      add(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.3, 16), chrome)).position.copy(b(rimX, y, top + 0.15));
      const head = new THREE.Object3D();
      head.position.copy(b(rimX, y, top + 0.36));
      const cross = add(new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.42, 4, 12), chrome));
      cross.rotation.z = Math.PI / 2;
      cross.removeFromParent();
      head.add(cross);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 10), celMaterial(key));
      cap.position.y = 0.05;
      cap.castShadow = true;
      head.add(cap);
      scene.add(head);
      this.handles.push(head);
    }
    // The stream: a pale, see-through column from the mouth to the water
    const streamMat = new THREE.MeshBasicMaterial({ color: "#E4F6FA", transparent: true, opacity: 0.8, depthWrite: false });
    this.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 1, 16, 1, true), streamMat);
    scene.add(this.stream);
    const frothMat = flatMaterial("bubble");
    this.froth = new THREE.Mesh(new THREE.CircleGeometry(0.24, 24), frothMat);
    this.froth.rotation.x = -Math.PI / 2;
    scene.add(this.froth);
    this.bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 10, 6), frothMat, TAP.maxBubbles);
    this.bubbles.frustumCulled = false;
    scene.add(this.bubbles);
    this.update(0);
  }

  update(t: number) {
    const tap = this.tap, b = this.b, lv = tap.level;
    // Handles ease a quarter turn round while the tap is on
    this.turn += ((tap.on ? 1 : 0) - this.turn) * 0.2;
    for (const [i, h] of this.handles.entries()) h.rotation.y = (i === 0 ? 1 : -1) * this.turn * Math.PI / 2;
    const surface = this.z + this.rise(tap.spoutX, tap.spoutY);
    const fall = this.mouthZ - surface;
    // The stream pours down from the mouth as it turns on, and thins as it turns off
    this.stream.visible = this.froth.visible = lv > 0.01;
    const shown = Math.min(1, lv * 2);
    this.stream.scale.set(0.4 + 0.6 * lv, fall * shown, 0.4 + 0.6 * lv);
    this.stream.position.copy(b(tap.spoutX, tap.spoutY, this.mouthZ - (fall * shown) / 2));
    const wobble = 1 + 0.08 * Math.sin(t * 23) + 0.05 * Math.sin(t * 37);
    this.froth.scale.setScalar(Math.max(0.01, lv * wobble));
    this.froth.position.copy(b(tap.spoutX, tap.spoutY, surface + 0.01));
    // Bubbles grow in, then shrink away at the end of their life
    tap.bubbles.forEach((p, i) => {
      const life = Math.min(1, p.age / 0.3, (TAP.bubbleLife - p.age) / 1.2);
      this.dummy.position.copy(b(p.x, p.y, this.z + this.rise(p.x, p.y) + 0.01));
      this.dummy.scale.set(p.r * life, p.r * life * 0.6, p.r * life);
      this.dummy.updateMatrix();
      this.bubbles.setMatrixAt(i, this.dummy.matrix);
    });
    this.bubbles.count = tap.bubbles.length;
    this.bubbles.instanceMatrix.needsUpdate = true;
  }
}
