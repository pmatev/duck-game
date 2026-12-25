/**
 * Drawing the waterfall off the counter's edge: a solid body of water, thick at the sides as well as wide in front,
 * that rolls over the edge, swells and breaks into lumps on the way down, with foam and spray boiling at its foot.
 */
import * as THREE from "three";
import { noise } from "./kitchenWater";
import { celMaterial, PALETTE, sunDirection } from "./style";

export interface FallShape {
  /** Width at the top, and how far out from the edge it lands (units). */
  width: number;
  out: number;
}

// (functions, as kitchenWater.ts and this file use each other)
const vertexShader = () => /* glsl */ `
  uniform float uWidth, uOut, uDrop, uTime;
  varying vec2 vAt;      // round the body (0..1), and how far down (0..1)
  varying vec3 vNormalW;
  varying float vLump;
  ${noise}
  /** A point of the body's skin: 'a' is the angle round it (0 = its near side, a quarter = the front), 'v' how far down. */
  vec3 skin(float a, float v, out float lump) {
    float root = sqrt(v + 0.004);
    // The middle of the water: out and over the edge, then ever steeper
    vec2 mid = vec2(uOut * root, -v * uDrop);                                     // out, up
    vec2 n = normalize(vec2(uDrop, uOut * 0.5 / root));                           // off its face
    float thick = mix(0.3, 1.0, smoothstep(0.02, 0.6, v)) + 0.5 * v * v;
    float wide = uWidth * 0.5 * (1.0 - 0.05 * sin(3.14159 * min(1.0, v * 1.3))) + 0.35 * v * v;
    float ca = cos(a), sa = sin(a);
    float across = sign(ca) * pow(abs(ca), 0.3) * wide, off = sign(sa) * pow(abs(sa), 0.75) * thick * 0.5 - thick * 0.5;
    // Lumps and ropes of water sliding down it, longer and faster the further they've fallen
    float slide = 5.0 * root - uTime * 2.1;
    lump = noise(vec2(across * 1.5 + 3.0 * step(sa, 0.0), slide * 1.3)) * 0.65 + noise(vec2(across * 3.4 + 9.0, slide * 2.6)) * 0.35;
    float swell = smoothstep(0.03, 0.45, v) * (lump - 0.45) * (0.7 + 0.6 * v);
    off += swell * (0.35 + 0.65 * max(0.0, sa));
    across += sign(ca) * abs(ca) * abs(ca) * swell * 0.9;
    vec2 p = mid + n * off;
    return vec3(across, p.y, p.x);
  }
  void main() {
    float a = uv.x * 6.28318, v = 1.0 - uv.y, l;
    vec3 p = skin(a, v, vLump);
    vec3 da = skin(a + 0.05, v, l) - skin(a - 0.05, v, l), dv = skin(a, min(1.0, v + 0.012), l) - skin(a, max(0.0, v - 0.012), l);
    vNormalW = normalize(mat3(modelMatrix) * cross(da, dv));
    vAt = vec2(uv.x, v);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = () => /* glsl */ `
  uniform vec3 uColor, uDeep, uFoam, uSunDir;
  uniform float uTime, uTop, uFoot; // how far down (0..1) its last and first drops are
  varying vec2 vAt;
  varying vec3 vNormalW;
  varying float vLump;
  ${noise}
  void main() {
    float down = vAt.y, round = vAt.x * 40.0, ragged = 0.12 * noise(vec2(round * 0.8, uTime * 3.0));
    if (down < uTop - ragged || down > uFoot + 0.12 - ragged) discard;
    vec3 n = normalize(vNormalW);
    float light = dot(n, uSunDir) * 0.5 + 0.5 + 0.1 * n.y;
    // Three flat tones, as on everything else, so its sides and lumps read as solid
    vec3 c = mix(uDeep, uColor, smoothstep(0.36, 0.4, light));
    c = mix(c, uColor * 1.1 + 0.05, smoothstep(0.74, 0.78, light));
    float slide = 5.0 * sqrt(down) - uTime * 2.1;
    float streak = noise(vec2(round * 0.6, slide * 0.8)) * 0.6 + noise(vec2(round * 1.5, slide * 1.5)) * 0.4;
    float foam = smoothstep(0.6, 0.66, streak + 0.22 * (vLump - 0.4) + 0.34 * smoothstep(0.5, 1.0, down) + 0.1 * smoothstep(0.06, 0.0, down));
    c = mix(c, uFoam * mix(0.86, 1.0, smoothstep(0.34, 0.4, light)), foam);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

const PUFFS = 26, DROPS = 44;
const fract = (x: number) => x - Math.floor(x);

export class Falls {
  /** At the edge's height, facing the way the water goes. */
  readonly object = new THREE.Group();
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly puffs: THREE.InstancedMesh;
  private readonly drops: THREE.InstancedMesh;
  /** How hard the foot is boiling, 0..1. */
  private churn = 0;

  constructor(private readonly shape: FallShape) {
    const water = new THREE.Color(PALETTE.water);
    this.uniforms = {
      uWidth: { value: shape.width }, uOut: { value: shape.out }, uDrop: { value: 1 }, uTime: { value: 0 }, uTop: { value: 1 }, uFoot: { value: 1 },
      uColor: { value: water }, uDeep: { value: water.clone().multiply(new THREE.Color(0.72, 0.82, 0.93)) }, uFoam: { value: new THREE.Color(PALETTE.bubble) },
      uSunDir: { value: sunDirection() },
    };
    const body = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 96, 40), new THREE.ShaderMaterial({ name: "kitchen-fall", side: THREE.DoubleSide, uniforms: this.uniforms, vertexShader: vertexShader(), fragmentShader: fragmentShader() }));
    body.frustumCulled = false;
    const ball = new THREE.SphereGeometry(1, 16, 12), foam = celMaterial("bubble");
    this.puffs = new THREE.InstancedMesh(ball, foam, PUFFS);
    this.drops = new THREE.InstancedMesh(ball, foam, DROPS);
    this.puffs.frustumCulled = this.drops.frustumCulled = false;
    this.object.add(body, this.puffs, this.drops);
    this.stop();
  }

  /** Dry again, at once. */
  stop() { this.uniforms.uTop.value = 1; this.churn = 0; this.object.visible = false; }

  /** `drop`: from the edge to the water (or floor) below. */
  update(dt: number, t: number, pouring: boolean, drop: number) {
    const u = this.uniforms;
    // The water tips over the edge once the flood gets there, and its last drops fall when it stops
    if (pouring && u.uTop.value > 0) u.uFoot.value = 0;
    u.uTop.value = pouring ? 0 : Math.min(1, u.uTop.value + 1.3 * dt);
    if (pouring) u.uFoot.value = Math.min(1, u.uFoot.value + 1.3 * dt);
    const landing = u.uFoot.value >= 1 && u.uTop.value < 0.9;
    this.churn += ((landing ? 1 : 0) - this.churn) * (1 - Math.exp(-dt / 0.25));
    this.object.visible = u.uTop.value < 1 || this.churn > 0.01;
    if (!this.object.visible) return;
    u.uTime.value = t;
    u.uDrop.value = drop;

    const { width, out } = this.shape, m = new THREE.Matrix4(), half = width / 2 + 0.2;
    // Foam heaped along the foot and round both its ends, each lump swelling and sinking
    for (let i = 0; i < PUFFS; i++) {
      const f = i / (PUFFS - 1), end = Math.abs(f - 0.5) * 2, pulse = Math.sin(t * (2.6 + fract(i * 0.37)) + i * 2.4);
      const r = this.churn * (0.42 + 0.3 * fract(i * 0.618) + 0.1 * pulse);
      m.makeScale(r * 1.15, r * 0.75, r).setPosition((f * 2 - 1) * half, -drop + 0.05 + 0.08 * pulse, out + 0.35 - 1.1 * end ** 6 + 0.45 * fract(i * 0.73));
      this.puffs.setMatrixAt(i, m);
    }
    // Spray thrown up and out from it
    for (let i = 0; i < DROPS; i++) {
      const life = 0.55 + 0.35 * fract(i * 0.41), turn = t / life + i * 0.618, age = fract(turn), k = Math.floor(turn) * 7.3 + i;
      const x = (fract(k * 0.7548) * 2 - 1) * half, up = 2.2 + 2.6 * fract(k * 0.5698), along = 0.6 + 1.8 * fract(k * 0.329), s = age * life;
      const r = this.churn * (0.07 + 0.11 * fract(k * 0.913)) * Math.sin(Math.PI * Math.min(1, age * 1.15 + 0.1));
      m.makeScale(Math.max(1e-4, r), Math.max(1e-4, r), Math.max(1e-4, r)).setPosition(x + 0.9 * s * Math.sign(x) * fract(k * 0.17), -drop + 0.3 + up * s - 6 * s * s, out + 0.3 + along * s);
      this.drops.setMatrixAt(i, m);
    }
    this.puffs.instanceMatrix.needsUpdate = this.drops.instanceMatrix.needsUpdate = true;
  }
}
