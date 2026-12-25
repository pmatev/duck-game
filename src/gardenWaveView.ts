/**
 * Drawing the garden's way out: the big wave that Mum's quack brings (rules in src/gardenWave.ts), the spray off its
 * crest, the planks it knocks out of the fence, and the water slide it is heading for, standing in the park next door.
 */
import * as THREE from "three";
import type { GardenLevel } from "./garden";
import { FENCE, PARK, SURGE } from "./gardenWave";
import { Bits } from "./gardenWater";
import { SlideLevel } from "./slide";
import { buildFlume, colour, paintClock, painted } from "./slideScene";
import { flatMaterial, PALETTE } from "./style";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Rows of the wave from its foot to its tail (units behind the crest), and columns from side to side (shares of its half width). */
const ROWS = [-6, -5, -4, -3.1, -2.3, -1.6, -1, -0.5, 0, 1, 2.5, 4.5, 6.5, ...Array.from({ length: 20 }, (_, i) => 8.5 + 2 * i)];
const COLUMNS = [-1, -0.97, -0.94, -0.91, -0.88, -0.84, -0.6, -0.3, 0, 0.3, 0.6, 0.84, 0.88, 0.91, 0.94, 0.97, 1];
/** The park is seen once the duck is this far down the stream. */
const PARK_FROM = 380;

export class WaveView {
  private readonly geo = new THREE.BufferGeometry();
  private readonly wave: THREE.Mesh;
  private readonly park = new THREE.Group();
  private readonly planks: { mesh: THREE.Mesh; home: THREE.Vector3; v: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  private readonly spray: Bits;
  /** Seconds since the fence burst (-1: still standing). */
  private burst = -1;
  private spraying = 0;
  private seed = 9;

  /** `bank`: how high the lawn is above the pond's water. */
  constructor(private readonly level: GardenLevel, scene: THREE.Scene, private readonly b: ToThree, bank: number) {
    const { mouth, pondZ } = level.course;
    const index: number[] = [], n = COLUMNS.length;
    for (let i = 1; i < ROWS.length; i++) for (let j = 1; j < n; j++) { const k = i * n + j; index.push(k - n - 1, k - n, k - 1, k - n, k, k - 1); }
    this.geo.setIndex(index);
    for (const [name, size] of [["position", 3], ["uv", 2], ["aWhite", 1]] as const) this.geo.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(ROWS.length * n * size), size));
    this.wave = new THREE.Mesh(this.geo, painted("garden-wave", { uColor: colour(PALETTE.water), uDeep: colour("#5FB9D6"), uFoam: colour(PALETTE.bubble) }, "uniform vec3 uColor, uDeep, uFoam;", `
      float run = vUv.x + uTime * 7.0, d = vUv.y, n = noise(vec2(run * 0.9, d * 1.7));
      c = mix(uDeep, uColor, 0.35 + 0.65 * noise(vec2(run * 0.16, d * 0.5)));
      c = mix(c, uColor * 1.12 + 0.05, smoothstep(0.34, 0.40, noise(vec2(run * 0.35, d * 1.6)) * noise(vec2(run * 0.6 + 7.0, d * 0.9))));
      c = mix(c, uFoam, step(1.0 - vWhite, 0.15 + 0.8 * n) * step(0.04, vWhite));
    `, THREE.DoubleSide));
    this.wave.frustumCulled = false;
    this.wave.receiveShadow = true;
    scene.add(this.wave);
    this.spray = new Bits(scene, b, new THREE.IcosahedronGeometry(1, 1), flatMaterial("bubble"), 260, 14, (k) => 1 - 0.6 * k);

    // The slide next door
    this.park.scale.setScalar(PARK.scale);
    this.park.position.copy(b(mouth.x + PARK.x, mouth.y, pondZ + bank));
    buildFlume(this.park, b, new SlideLevel(), 3);
    this.park.traverse((o) => { o.castShadow = o.receiveShadow = false; });
    scene.add(this.park);
  }

  private rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  /** A plank of the fence that the wave will knock out. */
  addPlank(mesh: THREE.Mesh) {
    this.planks.push({ mesh, home: mesh.position.clone(), v: this.b(16 + 14 * this.rnd(), 14 * (this.rnd() - 0.5), 9 + 11 * this.rnd()), spin: new THREE.Vector3(this.rnd() - 0.5, this.rnd() - 0.5, this.rnd() - 0.5).multiplyScalar(14) });
  }

  clear() { this.spray.clear(); }

  update(dt: number) {
    const { level: g } = this, w = g.surge, { mouth, pondZ } = g.course;
    paintClock.value = g.t;
    this.park.visible = g.onPond || g.s > PARK_FROM;
    this.wave.visible = w.on;
    this.burst = !w.on || w.foot < FENCE.x ? -1 : Math.max(0, this.burst) + dt;
    for (const p of this.planks) {
      const t = Math.max(0, this.burst);
      p.mesh.position.copy(p.home).addScaledVector(p.v, t);
      p.mesh.position.y -= 11 * t * t;
      p.mesh.rotation.set(p.spin.x * t, p.spin.y * t, p.spin.z * t);
      p.mesh.visible = t < 3;
    }
    if (w.on) this.shape();
    if (w.on && dt > 0) {
      // Spray flung forward off the crest
      this.spraying += 110 * dt;
      while (this.spraying > 1) {
        this.spraying--;
        const y = (2 * this.rnd() - 1) * 0.88 * w.halfAt(w.at), x = w.at + 1.2 * this.rnd();
        this.spray.add(mouth.x + x, mouth.y + y, pondZ + w.heightAt(x, y), w.speed * (0.9 + 0.35 * this.rnd()), 3 * (this.rnd() - 0.5) + 0.3 * y, 2 + 6 * this.rnd() + 0.5 * w.speed * (w.at > SURGE.climbFrom ? 1 : 0), 0.1 + 0.2 * this.rnd(), 0.7);
      }
    }
    this.spray.update(dt);
  }

  /** Lay the sheet over the wave as it is now. */
  private shape() {
    const { b } = this, w = this.level.surge, { mouth, pondZ } = this.level.course, n = COLUMNS.length;
    const pos = this.geo.getAttribute("position"), uv = this.geo.getAttribute("uv"), white = this.geo.getAttribute("aWhite");
    ROWS.forEach((back, i) => COLUMNS.forEach((u, j) => {
      const x = w.at - back, y = u * w.halfAt(x), z = w.heightAt(x, y), top = w.heightAt(x, 0), k = i * n + j, v = b(mouth.x + x, mouth.y + y, pondZ + (z > 0.02 ? z : -0.6));
      pos.setXYZ(k, v.x, v.y, v.z);
      uv.setXY(k, -(x - 0.5 * z), y + Math.sign(u) * 0.5 * (top - z));
      // White at the crest and down its front, along its edges, and where it runs out behind
      white.setX(k, Math.max(back < 0 ? 0.85 - 0.14 * Math.min(4, -back) : 0.85 * Math.max(0, 1 - back / 1.6), Math.abs(u) > 0.8 ? 0.45 : 0, back > 30 ? 0.5 * Math.min(1, (back - 30) / 10) : 0));
    }));
    for (const a of [pos, uv, white]) a.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}
