/**
 * Water looks for the tub, picked with ?water=… while Peter chooses one:
 *   flat     the current flat plane with white ring ripples (default)
 *   painted  flat surface, crisp drawn rings, a V wake, foam round the duck and the tub sides
 *   waves    painted, plus a real wavy surface (gentle swell and ripple bumps) with toon light bands
 *   sim      a GPU ripple simulation: the duck pushes the water, waves bounce off the tub sides
 *
 * Positions are Blender xy (the tub is centred on WATER_BOX). The surface shaders keep the
 * game's flat-colour look: an ambient level plus the sun, so the duck's cast shadow still shows.
 */
import * as THREE from "three";
import { AMBIENT, PALETTE, SUN, sunDirection } from "./style";
import type { Ripple } from "./float";
import { FLOAT } from "./float";

export type WaterMode = "flat" | "painted" | "waves" | "sim";
export const WATER_MODES: WaterMode[] = ["flat", "painted", "waves", "sim"];

/** The water box under the tub rim (Blender xy, centre and half-size), and the visible opening. */
export const WATER_BOX = { cx: 0, cy: 4.6, hx: 2.68, hy: 1.22 };
const OPENING = { hx: 2.5, hy: 1.05, r: 0.3 };

export interface WaterInput {
  t: number;
  dt: number;
  pos: THREE.Vector2;
  vel: THREE.Vector2;
  heading: number;
  /** Vertical speed of the duck's bob (units/s), so bobbing makes rings in the simulation. */
  heaveVel: number;
  /** New bump / squeak this frame, 0..1. */
  bump: number;
  squeak: number;
  ripples: readonly Ripple[];
}

const SIM_RES = new THREE.Vector2(256, 128);
const SIM_SUBSTEPS = 2;

const common = /* glsl */ `
  uniform float uTime;
  uniform vec4 uDuck;          // x, y, heading, speed
  uniform vec4 uRipples[${FLOAT.maxRipples}]; // x, y, age (0..1), strength
  uniform vec4 uBox;           // cx, cy, hx, hy
  uniform vec3 uOpening;       // hx, hy, corner radius

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float sdRoundRect(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  // Gentle swell plus ripple rings, for the "waves" look (height in units)
  float waveHeight(vec2 p) {
    float h = 0.02 * sin(p.x * 2.3 + uTime * 1.3) * sin(p.y * 2.9 - uTime * 0.9)
            + 0.01 * sin(dot(p, vec2(3.7, -2.1)) - uTime * 1.9);
    for (int i = 0; i < ${FLOAT.maxRipples}; i++) {
      vec4 r = uRipples[i];
      if (r.w <= 0.0) continue;
      float R = 0.18 + ${FLOAT.rippleSize.toFixed(2)} * r.z;
      float d = length(p - r.xy) - R;
      h += 0.05 * r.w * (1.0 - r.z) * exp(-d * d * 220.0) * cos(d * 30.0);
    }
    return h;
  }
`;

const surfaceVertex = /* glsl */ `
  #include <common>
  #include <shadowmap_pars_vertex>
  ${common}
  uniform sampler2D uHeight;
  uniform float uMode;
  varying vec2 vP;
  varying vec2 vUv;
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    vUv = uv;
    vP = uBox.xy + (uv * 2.0 - 1.0) * uBox.zw;
    if (uMode == 2.0) transformed.z += waveHeight(vP);
    if (uMode == 3.0) transformed.z += texture2D(uHeight, uv).r * 0.06;
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
  }
`;

const surfaceFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uDeep;
  uniform vec3 uFoam;
  uniform vec3 uSunColor;
  uniform float uAmbient;
  uniform float uSun;
  uniform vec2 uSunDir;        // sun direction across the water (Blender xy)
  uniform sampler2D uHeight;
  uniform vec2 uTexel;
  uniform float uMode;
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  ${common}
  varying vec2 vP;
  varying vec2 vUv;

  float line(float d, float w) { return 1.0 - smoothstep(w - 0.006, w + 0.006, abs(d)); }

  void main() {
    vec2 p = vP;
    vec3 c = uColor;
    float foam = 0.0;

    // Deeper colour away from the sides, a lighter shallow band near them
    float side = sdRoundRect(p - uBox.xy, uOpening.xy, uOpening.z);
    c = mix(uDeep, uColor, smoothstep(-0.7, -0.15, side));

    // Light bands from the surface slope (waves and sim): facing the sun = light, away = shade
    vec2 grad = vec2(0.0);
    float h = 0.0;
    if (uMode == 2.0) {
      float e = 0.01;
      h = waveHeight(p);
      grad = vec2(waveHeight(p + vec2(e, 0.0)) - h, waveHeight(p + vec2(0.0, e)) - h) / e;
    } else if (uMode == 3.0) {
      h = texture2D(uHeight, vUv).r;
      float hx = texture2D(uHeight, vUv + vec2(uTexel.x, 0.0)).r - texture2D(uHeight, vUv - vec2(uTexel.x, 0.0)).r;
      float hy = texture2D(uHeight, vUv + vec2(0.0, uTexel.y)).r - texture2D(uHeight, vUv - vec2(0.0, uTexel.y)).r;
      grad = vec2(hx, hy) * 1.2;                          // height change across two cells
      foam = max(foam, smoothstep(0.55, 0.6, h));   // crests break white
    }
    if (uMode >= 2.0) {
      float s = -dot(grad, uSunDir);
      c = mix(c, uColor * 1.12 + 0.05, smoothstep(0.05, 0.08, s));
      c = mix(c, uDeep * 0.9, smoothstep(0.05, 0.08, -s));
      foam = max(foam, smoothstep(0.30, 0.34, s));    // glints on the steepest sunny faces
    }

    if (uMode == 1.0 || uMode == 2.0) {
      // Drawn ripple rings: crisp, thin as they spread, a shade line just inside
      for (int i = 0; i < ${FLOAT.maxRipples}; i++) {
        vec4 r = uRipples[i];
        if (r.w <= 0.0) continue;
        vec2 q = p - r.xy;
        float R = 0.18 + ${FLOAT.rippleSize.toFixed(2)} * r.z;
        float d = length(q) - R + 0.015 * (noise(q * 9.0 + r.xy * 7.0) - 0.5);
        float fade = r.w * (1.0 - r.z);
        float w = mix(0.03, 0.008, r.z);
        foam = max(foam, line(d, w) * smoothstep(0.0, 0.25, fade));
        c = mix(c, uDeep * 0.92, line(d + w * 2.6, w * 0.8) * smoothstep(0.0, 0.25, fade) * 0.8);
      }
      // V wake behind the moving duck
      float spd = uDuck.w;
      vec2 fwd = vec2(cos(uDuck.z), sin(uDuck.z));
      vec2 q = p - uDuck.xy;
      float along = -dot(q, fwd) - 0.1;
      float lat = abs(dot(q, vec2(-fwd.y, fwd.x)));
      if (along > 0.0) {
        float arm = lat - 0.22 - along * 0.42;
        float len = 0.8 + spd * 0.9;
        float k = smoothstep(0.1, 0.6, spd) * (1.0 - smoothstep(len * 0.4, len, along));
        float broken = step(0.35, noise(vec2(along * 9.0 + uTime * spd * 6.0, lat > 0.0 ? 3.0 : 7.0)));
        foam = max(foam, line(arm, mix(0.03, 0.01, along / len)) * k * broken);
        c = mix(c, uDeep * 0.92, line(arm + 0.07, 0.012) * k * broken * 0.7);
      }
    }

    if (uMode >= 1.0) {
      // Foam hugging the duck where it sits in the water
      vec2 fwd = vec2(cos(uDuck.z), sin(uDuck.z));
      vec2 q = p - uDuck.xy;
      vec2 local = vec2(dot(q, fwd), dot(q, vec2(-fwd.y, fwd.x)));
      float ang = atan(local.y, local.x);
      float body = length(local / vec2(0.36, 0.27)) - 1.0;
      body += 0.07 * sin(ang * 6.0 + uTime * 3.0) * (0.5 + 0.5 * sin(uTime * 1.7 + ang));
      foam = max(foam, line(body * 0.3 - 0.02, 0.014));
      // Foam lines along the tub sides, wobbling in and out
      float wob = 0.022 * sin(atan(p.y - uBox.y, p.x - uBox.x) * 11.0 + uTime * 1.2) + 0.03 * noise(p * 4.0 + uTime * 0.4);
      foam = max(foam, line(side + 0.035 + wob, 0.012));
      foam = max(foam, 0.75 * line(side + 0.11 + wob * 1.6, 0.007) * step(0.45, noise(p * 6.0 - uTime * 0.3)));
      // A few slow sparkles
      vec2 cell = floor(p * 7.0);
      float tw = sin(uTime * 2.0 + hash(cell) * 40.0);
      float spark = step(0.92, hash(cell + 3.1)) * smoothstep(0.75, 0.95, tw);
      vec2 f = fract(p * 7.0) - 0.5;
      foam = max(foam, spark * (1.0 - smoothstep(0.05, 0.07, length(f * vec2(1.0, 1.7)))));
    }

    c = mix(c, uFoam, clamp(foam, 0.0, 1.0));
    float vis = getShadowMask();
    gl_FragColor = vec4(c * (uAmbient + uSun * vis * uSunColor), 1.0);
    #include <colorspace_fragment>
  }
`;

const simVertex = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// Height in r, vertical speed in g. Each cell is pulled towards its neighbours' average;
// cells outside the tub opening stay at rest, so waves bounce off the sides.
const simFragment = /* glsl */ `
  uniform sampler2D uPrev;
  uniform vec2 uTexel;
  uniform vec4 uBox;
  uniform vec3 uOpening;
  uniform vec4 uDrops[4];      // x, y (Blender), radius, amount
  uniform float uDamp;
  varying vec2 vUv;
  float sdRoundRect(vec2 p, vec2 b, float r) {
    vec2 q = abs(p) - b + r;
    return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  }
  void main() {
    vec4 c = texture2D(uPrev, vUv);
    float avg = 0.25 * (
      texture2D(uPrev, vUv + vec2(uTexel.x, 0.0)).r + texture2D(uPrev, vUv - vec2(uTexel.x, 0.0)).r +
      texture2D(uPrev, vUv + vec2(0.0, uTexel.y)).r + texture2D(uPrev, vUv - vec2(0.0, uTexel.y)).r);
    float v = (c.g + (avg - c.r) * 2.0) * uDamp;
    float h = c.r + v;
    vec2 p = uBox.xy + (vUv * 2.0 - 1.0) * uBox.zw;
    for (int i = 0; i < 4; i++) {
      vec4 d = uDrops[i];
      float k = max(0.0, 1.0 - length(p - d.xy) / d.z);
      h += d.w * (0.5 - 0.5 * cos(k * 3.14159));
    }
    if (sdRoundRect(p - uBox.xy, uOpening.xy, uOpening.z) > 0.0) { h = 0.0; v = 0.0; }
    gl_FragColor = vec4(h, v, 0.0, 1.0);
  }
`;

/** GPU heightfield ripples, ping-ponging between two half-float targets. */
class RippleSim {
  private targets: THREE.WebGLRenderTarget[];
  private current = 0;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.Camera();
  readonly material: THREE.ShaderMaterial;
  readonly drops = Array.from({ length: 4 }, () => new THREE.Vector4());
  private nDrops = 0;

  constructor(private readonly renderer: THREE.WebGLRenderer, uniforms: Record<string, THREE.IUniform>) {
    const make = () => new THREE.WebGLRenderTarget(SIM_RES.x, SIM_RES.y, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false,
    });
    this.targets = [make(), make()];
    this.material = new THREE.ShaderMaterial({
      vertexShader: simVertex,
      fragmentShader: simFragment,
      uniforms: {
        ...uniforms,
        uPrev: { value: null },
        uTexel: { value: new THREE.Vector2(1 / SIM_RES.x, 1 / SIM_RES.y) },
        uDrops: { value: this.drops },
        uDamp: { value: 0.996 },
      },
      depthTest: false,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material));
    this.clear();
  }

  get texture() { return this.targets[this.current].texture; }

  /** Push the water at a point: negative amount pushes it down. Up to four per frame. */
  drop(x: number, y: number, radius: number, amount: number) {
    if (this.nDrops < this.drops.length) this.drops[this.nDrops++].set(x, y, radius, amount);
  }

  step(substeps: number) {
    const prevTarget = this.renderer.getRenderTarget();
    for (let i = 0; i < substeps; i++) {
      if (i > 0) for (const d of this.drops) d.w = 0; // drops go in once per frame
      this.material.uniforms.uPrev.value = this.texture;
      this.current = 1 - this.current;
      this.renderer.setRenderTarget(this.targets[this.current]);
      this.renderer.render(this.scene, this.cam);
    }
    this.renderer.setRenderTarget(prevTarget);
    for (const d of this.drops) d.set(0, 0, 1, 0);
    this.nDrops = 0;
  }

  clear() {
    const prev = this.renderer.getRenderTarget();
    const col = this.renderer.getClearColor(new THREE.Color());
    const alpha = this.renderer.getClearAlpha();
    this.renderer.setClearColor(0x000000, 0);
    for (const t of this.targets) { this.renderer.setRenderTarget(t); this.renderer.clear(); }
    this.renderer.setRenderTarget(prev);
    this.renderer.setClearColor(col, alpha);
  }
}

export class Water {
  readonly mesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly sim?: RippleSim;

  constructor(readonly mode: WaterMode, renderer: THREE.WebGLRenderer, b: (x: number, y: number, z: number) => THREE.Vector3, z: number) {
    const sun = sunDirection(); // three.js world: Blender xy is (x, -z)
    const shared = {
      uTime: { value: 0 },
      uDuck: { value: new THREE.Vector4() },
      uRipples: { value: Array.from({ length: FLOAT.maxRipples }, () => new THREE.Vector4()) },
      uBox: { value: new THREE.Vector4(WATER_BOX.cx, WATER_BOX.cy, WATER_BOX.hx, WATER_BOX.hy) },
      uOpening: { value: new THREE.Vector3(OPENING.hx, OPENING.hy, OPENING.r) },
    };
    if (mode === "sim") this.sim = new RippleSim(renderer, shared);
    const water = new THREE.Color(PALETTE.water);
    this.uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.lights, {
      uColor: { value: water },
      uDeep: { value: water.clone().multiply(new THREE.Color(0.78, 0.86, 0.95)) },
      uFoam: { value: new THREE.Color(PALETTE.bubble) },
      uSunColor: { value: new THREE.Color(1.0, 0.97, 0.9) },
      uAmbient: { value: AMBIENT },
      uSun: { value: SUN },
      uSunDir: { value: new THREE.Vector2(sun.x, -sun.z).normalize() },
      uHeight: { value: null },
      uTexel: { value: new THREE.Vector2(1 / SIM_RES.x, 1 / SIM_RES.y) },
      uMode: { value: WATER_MODES.indexOf(mode) },
    }]);
    Object.assign(this.uniforms, shared); // share (not copy) the per-frame values with the sim

    const segs: [number, number] = mode === "waves" ? [192, 96] : mode === "sim" ? [SIM_RES.x, SIM_RES.y] : [1, 1];
    const geo = new THREE.PlaneGeometry(WATER_BOX.hx * 2, WATER_BOX.hy * 2, ...segs);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      name: `water-${mode}`,
      vertexShader: surfaceVertex,
      fragmentShader: surfaceFragment,
      uniforms: this.uniforms,
      lights: true,
    }));
    this.mesh.rotation.x = -Math.PI / 2; // plane xy -> Blender xy
    this.mesh.position.copy(b(WATER_BOX.cx, WATER_BOX.cy, z));
    this.mesh.receiveShadow = true;
  }

  update(w: WaterInput) {
    const u = this.uniforms;
    u.uTime.value = w.t;
    u.uDuck.value.set(w.pos.x, w.pos.y, w.heading, w.vel.length());
    const rs = u.uRipples.value as THREE.Vector4[];
    rs.forEach((v, i) => {
      const r = w.ripples[i];
      if (r) v.set(r.x, r.y, r.age / FLOAT.rippleLife, r.strength);
      else v.set(0, 0, 0, 0);
    });
    if (this.sim && w.dt > 0) {
      const speed = w.vel.length();
      // Moving pushes a bow wave; bobbing and bumps send out rings
      const ahead = new THREE.Vector2(Math.cos(w.heading), Math.sin(w.heading)).multiplyScalar(0.22);
      if (speed > 0.05) this.sim.drop(w.pos.x + ahead.x, w.pos.y + ahead.y, 0.2, 0.45 * speed);
      this.sim.drop(w.pos.x, w.pos.y, 0.3, -w.heaveVel * 0.8);
      if (w.bump > 0) this.sim.drop(w.pos.x, w.pos.y, 0.35, -6.0 * w.bump);
      if (w.squeak > 0) this.sim.drop(w.pos.x, w.pos.y, 0.3, -3.0);
      this.sim.step(SIM_SUBSTEPS);
      u.uHeight.value = this.sim.texture;
    }
  }

  reset() { this.sim?.clear(); }
}
