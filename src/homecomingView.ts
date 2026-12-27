/** Drawing the arrival back in the bath (see src/homecoming.ts): the ducklings, the spray and the welcome. */
import * as THREE from "three";
import type { FlowAt } from "./floaters";
import { tinted } from "./gardenView";
import { Bits } from "./gardenWater";
import { HOME, Homecoming } from "./homecoming";
import { Shout } from "./shout";
import type { Bounds } from "./sim";
import { flatMaterial } from "./style";
import { seededRandom } from "./sums";
import { Whiteout } from "./whiteout";

export class HomecomingView {
  readonly level: Homecoming;
  private readonly little;
  private readonly drops: Bits;
  private readonly light: Whiteout;
  private readonly shout = new Shout();
  private word = "";
  private readonly random = seededRandom(5);

  /** `heightAt`: the water's height at a spot, over its calm level `z`. `splash`: raise a wave there. */
  constructor(scene: THREE.Scene, private readonly b: (x: number, y: number, z: number) => THREE.Vector3, bounds: Bounds, private readonly z: number, hole: { x: number; y: number }, to: { x: number; y: number }, private readonly heightAt: (x: number, y: number) => number, private readonly splash: (x: number, y: number, height: number) => void) {
    this.level = new Homecoming(bounds, hole, to);
    this.light = new Whiteout(scene, 1);
    this.drops = new Bits(scene, b, new THREE.IcosahedronGeometry(1, 1), flatMaterial("bubble"), 260, HOME.gravity, (k) => 1 - 0.7 * k);
    this.little = this.level.ducklings.map(() => { const d = tinted(0.24, "duckling"); d.object.visible = false; scene.add(d.object); return d; });
  }

  private burst(x: number, y: number, count: number, wide: number, high: number, size: number) {
    for (let i = 0; i < count; i++) {
      const a = this.random() * 6.283, v = wide * (0.3 + 0.7 * this.random());
      this.drops.add(x, y, this.z, v * Math.cos(a), v * Math.sin(a), high * (0.4 + 0.6 * this.random()), size * (0.6 + 0.8 * this.random()), 0.5 + 0.06 * high);
    }
  }

  update(dt: number, duck: { x: number; y: number }, flowAt: FlowAt) {
    const g = this.level, { hole } = g;
    g.step(dt, duck, flowAt);
    this.light.show = 1 - g.t / 0.8;
    // The plughole bubbles until the last one is out
    if (g.ducklings.some((k) => k.state === "waiting") && this.random() < 30 * dt) this.burst(hole.x + 0.4 * (this.random() - 0.5), hole.y + 0.4 * (this.random() - 0.5), 2, 0.8, 2.5, 0.07);
    for (const { what, x, y, big } of g.happened) {
      this.burst(x, y, big ? 40 : 10, big ? 3 : 1.4, what === "out" ? (big ? 9 : 5) : big ? 5 : 3, big ? 0.12 : 0.07);
      if (big) this.splash(x, y, what === "out" ? 0.25 : 0.4);
      if (big && what === "splash") this.word = "Home again!";
    }
    g.ducklings.forEach((k, i) => {
      const { object } = this.little[i], d = this.little[i], flying = k.state === "flying", t = g.t;
      object.visible = k.state !== "waiting";
      object.quaternion.identity();
      d.setPose({ turn: THREE.MathUtils.radToDeg(k.turn) + (flying ? 420 * (t - k.starts) : 0), eyes: flying ? "wide" : "open", wing_flap: flying ? 45 + 25 * Math.sin(t * 28) : 0, beak_open: flying ? 20 : 0, head_pitch: 4 * Math.sin(t * 1.7 + i) });
      object.position.copy(this.b(k.x, k.y, this.z - 0.04 + (flying ? k.z : this.heightAt(k.x, k.y) + 0.02 * Math.sin(t * 2.2 + i))));
    });
    this.drops.update(dt);
    this.shout.update(dt, this.word);
    this.word = "";
  }
}
