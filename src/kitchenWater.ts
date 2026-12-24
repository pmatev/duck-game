/**
 * Drawing the kitchen's water (rough version): one sheet over the sink and the counter, shown only as far as the
 * flood has run, plus the fall off the counter's far edge. It shows the big waves (src/waves.ts), the river's
 * streaks, foam round the jars and along the sides, and the duck's live ripples (src/ripples.ts), as in the bath.
 */
import * as THREE from "three";
import { AMBIENT, PALETTE, SUN, sunDirection } from "./style";
import { KITCHEN, ROOM, type KitchenLevel } from "./kitchen";
import { canRenderHalfFloat, HULL_CALM, RippleLayer, WATER, type WaterInput } from "./ripples";
import type { Bounds } from "./sim";
import type { Waves } from "./waves";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** How far out from the counter the falls land (units). */
const FALL_OUT = 1.8;
const LENGTH = ROOM.edgeX - ROOM.sinkMinX, WIDTH = ROOM.maxY - ROOM.minY;
/** Ripple cells (units): as fine as the bath's, so ripples travel at the same speed. */
export const CELL = 0.036;

export const noise = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`;

/** The water sheet: lifted by the big waves and the live ripples. */
export const waterVertex = /* glsl */ `
  uniform sampler2D uSwell;
  uniform sampler2D uHeight;
  uniform float uHeightScale;
  uniform vec4 uBox;       // minX, minY, width, depth
  uniform vec4 uSwellBox;  // the wave grid's
  varying vec2 vP;
  #include <common>
  #include <shadowmap_pars_vertex>
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    vP = uBox.xy + uv * uBox.zw;
    vec2 su = (vP - uSwellBox.xy) / uSwellBox.zw;
    // (never below the counter it runs over)
    transformed.z += max(texture2D(uSwell, su).r, -0.15) + texture2D(uHeight, uv).r * uHeightScale;
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uColor, uDeep, uFoam, uSunColor;
  uniform float uAmbient, uSun, uTime, uFlowed, uFront, uLevel, uRimX;
  uniform vec2 uSunDir, uTexel, uSwellTexel;
  uniform sampler2D uSwell, uHeight;
  uniform vec4 uBox, uSwellBox, uBoard;
  uniform vec3 uJars[${ROOM.jars.length}];
  uniform vec3 uTap;       // x, y, how fully it runs
  uniform vec4 uHole;      // the plughole: x, y, radius, how open (0 = the sponge is on it)
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  varying vec2 vP;
  ${noise}
  void main() {
    vec2 p = vP;
    // The flood's ragged front edge; beyond the sink there is only water once it has spilled
    float ragged = uFront + 0.5 * noise(vec2(p.y * 1.3, uTime)) - 0.3;
    if (p.x > uRimX && (uLevel <= 0.0 || p.x > ragged)) discard;

    vec2 q = abs(p - uBoard.xy) - uBoard.zw;
    float board = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    if (board < -0.1) discard; // waves break against the chopping board, they don't come up through it

    vec2 suv = (p - uSwellBox.xy) / uSwellBox.zw, sd = uSwellTexel / uSwellBox.zw;
    vec2 uv = (p - uBox.xy) / uBox.zw;
    float swell = texture2D(uSwell, suv).r;
    vec2 grad = 0.35 * vec2(
      texture2D(uSwell, suv + vec2(sd.x, 0.0)).r - texture2D(uSwell, suv - vec2(sd.x, 0.0)).r,
      texture2D(uSwell, suv + vec2(0.0, sd.y)).r - texture2D(uSwell, suv - vec2(0.0, sd.y)).r) / (2.0 * uSwellTexel);
    vec4 ripple = texture2D(uHeight, uv);
    grad += 1.2 * vec2(
      texture2D(uHeight, uv + vec2(uTexel.x, 0.0)).r - texture2D(uHeight, uv - vec2(uTexel.x, 0.0)).r,
      texture2D(uHeight, uv + vec2(0.0, uTexel.y)).r - texture2D(uHeight, uv - vec2(0.0, uTexel.y)).r);

    // Deep in the sink, shallow over the counter
    vec3 c = mix(uDeep, uColor, smoothstep(uRimX - 0.8, uRimX + 0.3, p.x));
    float s = -dot(grad, uSunDir);
    c = mix(c, uColor * 1.12 + 0.05, smoothstep(0.05, 0.08, s));
    c = mix(c, uDeep * 0.9, smoothstep(0.05, 0.08, -s));

    // The river's streaks, carried along at its own speed
    float on = smoothstep(2.0, uRimX, p.x);
    float streak = noise(vec2((p.x - uFlowed) * 0.55, p.y * 4.5)) * noise(vec2((p.x - uFlowed) * 0.8 + 7.0, p.y * 2.2));
    c = mix(c, uColor * 1.15 + 0.06, on * smoothstep(0.36, 0.42, streak));

    // Foam: crests, the front edge, the sides, round the jars and the board, the tap's landing and the duck's trail
    float n = noise(p * 5.0 + uTime * 0.6);
    float foam = smoothstep(0.24, 0.29, swell) * (0.5 + 0.9 * n);
    foam = max(foam, smoothstep(${WATER.foamCrest.toFixed(2)}, ${(WATER.foamCrest + 0.05).toFixed(2)}, ripple.r));
    foam = max(foam, smoothstep(0.32, 0.38, ripple.b * (0.55 + 0.9 * noise(p * 9.0))));
    if (uFront < uBox.x + uBox.z - 0.1) foam = max(foam, step(uRimX, p.x) * smoothstep(ragged - 0.9, ragged - 0.2, p.x + 0.8 * (n - 0.5)));
    float side = min(p.y - uBox.y, uBox.y + uBox.w - p.y);
    side = min(side, p.x - uBox.x);
    if (uLevel <= 0.0) side = min(side, uRimX - p.x);
    for (int i = 0; i < ${ROOM.jars.length}; i++) side = min(side, length(p - uJars[i].xy) - uJars[i].z);
    side = min(side, board);
    foam = max(foam, 1.0 - smoothstep(0.05, 0.07, side - 0.09 * n));
    float land = length(p - uTap.xy);
    foam = max(foam, step(0.3, uTap.z) * (1.0 - smoothstep(0.42, 0.46, land + 0.25 * (noise(p * 6.0 - uTime * 3.0) - 0.5))));
    // The open plughole: water swirling down into the dark
    vec2 d = p - uHole.xy;
    float r = length(d);
    float swirl = smoothstep(0.55, 0.75, sin(atan(d.y, d.x) * 3.0 + 7.0 * log(r + 0.15) + uTime * 5.0));
    foam = max(foam, uHole.w * swirl * smoothstep(uHole.z * 0.8, uHole.z * 1.1, r) * (1.0 - smoothstep(uHole.z * 1.8, uHole.z * 2.6, r)));
    c = mix(c, uDeep * 0.35, uHole.w * (1.0 - smoothstep(uHole.z * 0.85, uHole.z * 0.95, r)));
    c = mix(c, uFoam, clamp(foam, 0.0, 1.0));

    gl_FragColor = vec4(c * (uAmbient + uSun * getShadowMask() * uSunColor), 1.0);
    #include <colorspace_fragment>
  }
`;

const fallFragment = /* glsl */ `
  uniform vec3 uColor, uFoam;
  uniform float uTime, uTop, uFoot; // how far down (0..1) its last and first drops are
  varying vec2 vUv;
  ${noise}
  void main() {
    float down = 1.0 - vUv.y, ragged = 0.12 * noise(vec2(vUv.x * 14.0, uTime * 3.0));
    if (down < uTop - ragged || down > uFoot + 0.12 - ragged) discard;
    float streak = noise(vec2(vUv.x * 22.0, vUv.y * 3.0 + uTime * 2.2));
    vec3 c = mix(uColor, uFoam, smoothstep(0.55, 0.62, streak + 0.35 * smoothstep(0.25, 0.0, vUv.y)));
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Falling water with streaks running down it, ragged at its sides and foot, for a sheet whose uv.y runs from 1 at the source to 0. */
export function gushMaterial() {
  return new THREE.ShaderMaterial({
    name: "kitchen-gush", side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(PALETTE.water) }, uFoam: { value: new THREE.Color(PALETTE.bubble) }, uTime: { value: 0 } },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uFoam;
      uniform float uTime;
      varying vec2 vUv;
      ${noise}
      void main() {
        float down = 1.0 - vUv.y, side = min(vUv.x, 1.0 - vUv.x);
        if (side < 0.09 * noise(vec2(vUv.y * 5.0 + uTime * 5.0, step(0.5, vUv.x) * 9.0)) || down > 0.85 + 0.15 * noise(vec2(vUv.x * 9.0, uTime * 6.0))) discard;
        float streak = noise(vec2(vUv.x * 11.0, vUv.y * 2.5 + uTime * 4.0));
        vec3 c = mix(uColor, uFoam, smoothstep(0.5, 0.57, streak + 0.45 * smoothstep(0.55, 1.0, down) + 0.3 * smoothstep(0.12, 0.03, side)));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
}

/** The big waves' heights as textures for the water shaders, sent again only when they've moved. */
export class SwellTextures {
  private readonly swells = new Map<Waves, { tex: THREE.DataTexture; data: Uint16Array; version: number }>();

  /** Point uSwell, uSwellBox and uSwellTexel at these waves. */
  show(waves: Waves, u: Record<string, THREE.IUniform>) {
    let s = this.swells.get(waves);
    if (!s) {
      const data = new Uint16Array(waves.nx * waves.ny);
      const tex = new THREE.DataTexture(data, waves.nx, waves.ny, THREE.RedFormat, THREE.HalfFloatType);
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      tex.unpackAlignment = 2; // (two bytes a cell, and rows may hold an odd number of cells)
      s = { tex, data, version: -1 };
      this.swells.set(waves, s);
    }
    const b = waves.bounds;
    u.uSwell.value = s.tex;
    u.uSwellBox.value.set(b.minX, b.minY, b.maxX - b.minX, b.maxY - b.minY);
    u.uSwellTexel.value.set(waves.dx, waves.dy);
    if (s.version === waves.version) return;
    for (let i = 0; i < waves.h.length; i++) s.data[i] = THREE.DataUtils.toHalfFloat(waves.h[i]);
    s.tex.needsUpdate = true;
    s.version = waves.version;
  }
}

/** The uniforms every kitchen water sheet shares: its box, waves, ripples, colours and light. */
export function sheetUniforms(box: Bounds, res: { x: number; y: number }): Record<string, THREE.IUniform> {
  const none = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  none.needsUpdate = true;
  const sun = sunDirection(), water = new THREE.Color(PALETTE.water);
  return {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    uBox: { value: new THREE.Vector4(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY) },
    uTexel: { value: new THREE.Vector2(1 / res.x, 1 / res.y) },
    uHeight: { value: none },
    uHeightScale: { value: WATER.heightScale },
    uSwell: { value: none },
    uSwellBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uSwellTexel: { value: new THREE.Vector2(1, 1) },
    uColor: { value: water },
    uDeep: { value: water.clone().multiply(new THREE.Color(0.78, 0.86, 0.95)) },
    uFoam: { value: new THREE.Color(PALETTE.bubble) },
    uSunColor: { value: new THREE.Color(1.0, 0.97, 0.9) },
    uAmbient: { value: AMBIENT },
    uSun: { value: SUN },
    uSunDir: { value: new THREE.Vector2(sun.x, -sun.z).normalize() },
    uTime: { value: 0 },
  };
}

/** The duck's live ripples over a box of water, if this GPU can (and `ripples` is on). */
export function rippleLayer(renderer: THREE.WebGLRenderer, box: Bounds, res: { x: number; y: number }, opts: WaterOptions) {
  if (!opts.ripples || !canRenderHalfFloat(renderer)) return undefined;
  const opening = new THREE.Vector3((box.maxX - box.minX) / 2 - CELL, (box.maxY - box.minY) / 2 - CELL, 0.1);
  return new RippleLayer(renderer, { box, res, opening }, opts.sync);
}

/** `ripples: false` leaves out the duck's live ripples (play tests, slow GPUs). `sync`: read them back at once (test mode). */
export interface WaterOptions { ripples: boolean; sync: boolean }

export class KitchenWater {
  private readonly mesh: THREE.Mesh;
  private readonly fall: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly fallUniforms: Record<string, THREE.IUniform>;
  private readonly layer?: RippleLayer;
  private readonly swells = new SwellTextures();
  /** How far the river has flowed (units), for its streaks. */
  private flowed = 0;

  constructor(private readonly level: KitchenLevel, scene: THREE.Scene, renderer: THREE.WebGLRenderer, private readonly b: ToThree, opts: WaterOptions) {
    const box = { minX: ROOM.sinkMinX, maxX: ROOM.edgeX, minY: ROOM.minY, maxY: ROOM.maxY };
    const res = { x: Math.ceil(LENGTH / CELL), y: Math.ceil(WIDTH / CELL) };
    this.layer = rippleLayer(renderer, box, res, opts);
    const br = ROOM.board;
    this.uniforms = {
      ...sheetUniforms(box, res),
      uFlowed: { value: 0 },
      uFront: { value: 0 },
      uLevel: { value: 0 },
      uRimX: { value: ROOM.sinkMaxX },
      uBoard: { value: new THREE.Vector4((br.minX + br.maxX) / 2, (br.minY + br.maxY) / 2, (br.maxX - br.minX) / 2, (br.maxY - br.minY) / 2) },
      uJars: { value: ROOM.jars.map((j) => new THREE.Vector3(j.x, j.y, j.r)) },
      uHole: { value: new THREE.Vector4(ROOM.hole.x, ROOM.hole.y, ROOM.hole.r, 1) },
      uTap: { value: new THREE.Vector3(ROOM.tap.x, ROOM.tap.y, 0) },
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(LENGTH, WIDTH, 180, 35), new THREE.ShaderMaterial({
      name: "kitchen-water", vertexShader: waterVertex, fragmentShader: fragment, uniforms: this.uniforms, lights: true,
    }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    // The fall off the counter's far edge, curving out and down to the floor
    this.fallUniforms = { uColor: { value: this.uniforms.uColor.value.clone().multiplyScalar(0.98) }, uFoam: this.uniforms.uFoam, uTime: this.uniforms.uTime, uTop: { value: 1 }, uFoot: { value: 1 } };
    const sheet = new THREE.PlaneGeometry(WIDTH, 1, 1, 24).translate(0, -0.5, 0), pos = sheet.getAttribute("position");
    for (let i = 0; i < pos.count; i++) pos.setZ(i, FALL_OUT * Math.sqrt(-pos.getY(i)));
    this.fall = new THREE.Mesh(sheet, new THREE.ShaderMaterial({
      name: "kitchen-fall", side: THREE.DoubleSide, uniforms: this.fallUniforms, fragmentShader: fallFragment,
      vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    }));
    this.fall.rotation.y = Math.PI / 2;
    this.fall.frustumCulled = false;
    scene.add(this.fall);
  }

  /** Advance the ripples (`duck`: its pushes, or null while it isn't afloat) and show the water as it now is. */
  update(dt: number, duck: WaterInput | null) {
    const { level: k, uniforms: u } = this;
    if (this.layer) { this.layer.step(dt, duck); u.uHeight.value = this.layer.texture; }
    this.flowed += dt * (k.flooding ? KITCHEN.river * 1.3 : 0);
    u.uTime.value = k.t;
    u.uFlowed.value = this.flowed;
    u.uFront.value = k.front + (k.front >= ROOM.edgeX ? 1 : 0);
    u.uLevel.value = k.level;
    u.uTap.value.z = k.tapLevel;
    u.uHole.value.w += ((k.plugged ? 0 : 1) - u.uHole.value.w) * (1 - Math.exp(-6 * dt));
    this.swells.show(k.flooding ? k.allWaves : k.sinkWaves, u);
    this.mesh.position.copy(this.b((ROOM.sinkMinX + ROOM.edgeX) / 2, 0, ROOM.counterZ + k.level));
    // The water tips over the edge once the flood gets there, and its last drops fall when it stops
    const pouring = k.floor.pouring, f = this.fallUniforms;
    f.uFoot.value = pouring && f.uTop.value > 0 ? 0 : f.uFoot.value;
    f.uTop.value = pouring ? 0 : Math.min(1, f.uTop.value + 1.3 * dt);
    f.uFoot.value = pouring ? Math.min(1, f.uFoot.value + 1.3 * dt) : f.uFoot.value;
    this.fall.visible = f.uTop.value < 1;
    this.fall.position.copy(this.b(ROOM.edgeX, 0, ROOM.counterZ + Math.max(0, k.level)));
    this.fall.scale.y = Math.max(0, k.level) - k.floor.level;
  }

  /** The duck's own ripples, for it to bob on. */
  get underHull() { return this.layer?.hull ?? HULL_CALM; }

  clear() { this.layer?.clear(); this.fallUniforms.uTop.value = 1; }
}
