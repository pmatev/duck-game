/**
 * Drawing the water on the kitchen's floor (rules in src/kitchenFloor.ts): one shallow sheet, spreading out from
 * wherever the flood came in, with the big waves, foam round everything standing in it and the duck's live ripples.
 */
import * as THREE from "three";
import type { KitchenLevel } from "./kitchen";
import { FLOOR, FLOOR_BOUNDS, FLOOR_BOXES, FLOOR_POSTS } from "./kitchenFloor";
import { boxUniform, CELL, noise, rippleLayer, sheetUniforms, SwellTextures, waterVertex, type WaterOptions } from "./kitchenWater";
import { HULL_CALM, WATER, type RippleLayer, type WaterInput } from "./ripples";

const B = FLOOR_BOUNDS, LENGTH = B.maxX - B.minX, WIDTH = B.maxY - B.minY;
/** The floor's ripples are a little coarser than the bath's: it's four times as big. */
const FLOOR_CELL = CELL * 1.25;

const fragment = /* glsl */ `
  uniform vec3 uColor, uDeep, uFoam, uSunColor;
  uniform float uAmbient, uSun, uTime, uReach, uPour, uGush;
  uniform vec2 uSunDir, uTexel, uSwellTexel, uFrom;
  uniform sampler2D uSwell, uHeight;
  uniform vec4 uBox, uSwellBox, uBoxes[${FLOOR_BOXES.length}];
  uniform vec3 uPosts[${FLOOR_POSTS.length}];
  uniform vec3 uFall;   // where the falls land: x, y, half their width
  uniform vec2 uWasher; // where the washing machine gushes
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
    float ragged = uReach - length(p - uFrom) + 0.9 * noise(p * 1.1 + uTime * 0.4) - 0.5;
    if (ragged < 0.0) discard;
    float box = 1e3; // how far from the nearest square thing
    for (int i = 0; i < ${FLOOR_BOXES.length}; i++) {
      vec2 q = abs(p - uBoxes[i].xy) - uBoxes[i].zw;
      box = min(box, length(max(q, 0.0)) + min(max(q.x, q.y), 0.0));
    }
    if (box < -0.2) discard;

    vec2 suv = (p - uSwellBox.xy) / uSwellBox.zw, sd = uSwellTexel / uSwellBox.zw, uv = (p - uBox.xy) / uBox.zw;
    float swell = texture2D(uSwell, suv).r;
    vec2 grad = 0.35 * vec2(
      texture2D(uSwell, suv + vec2(sd.x, 0.0)).r - texture2D(uSwell, suv - vec2(sd.x, 0.0)).r,
      texture2D(uSwell, suv + vec2(0.0, sd.y)).r - texture2D(uSwell, suv - vec2(0.0, sd.y)).r) / (2.0 * uSwellTexel);
    vec4 ripple = texture2D(uHeight, uv);
    grad += 1.2 * vec2(
      texture2D(uHeight, uv + vec2(uTexel.x, 0.0)).r - texture2D(uHeight, uv - vec2(uTexel.x, 0.0)).r,
      texture2D(uHeight, uv + vec2(0.0, uTexel.y)).r - texture2D(uHeight, uv - vec2(0.0, uTexel.y)).r);

    // Shallow enough to see the floor's tiles through it, wobbling
    vec2 seen = p + 0.12 * vec2(noise(p * 1.5 + uTime * 0.5), noise(p * 1.5 - uTime * 0.5)) + 1.5 * grad;
    vec2 tile = abs(fract(seen / 3.0) - 0.5);
    vec2 square = floor(seen / 3.0);
    vec3 c = uColor * (mod(square.x + square.y, 2.0) < 0.5 ? 1.0 : 0.955);
    c = mix(c, uColor * 1.08 + 0.03, smoothstep(0.478, 0.488, max(tile.x, tile.y)));
    float s = -dot(grad, uSunDir);
    c = mix(c, uColor * 1.12 + 0.05, smoothstep(0.04, 0.07, s));
    c = mix(c, uDeep * 0.9, smoothstep(0.04, 0.07, -s));

    // Foam: crests, the front edge, the sides, round whatever stands in it, the falls' foot, the washing machine, the duck's trail
    float n = noise(p * 5.0 + uTime * 0.6);
    float foam = smoothstep(0.2, 0.25, swell) * (0.5 + 0.9 * n);
    foam = max(foam, smoothstep(${WATER.foamCrest.toFixed(2)}, ${(WATER.foamCrest + 0.05).toFixed(2)}, ripple.r));
    foam = max(foam, smoothstep(0.32, 0.38, ripple.b * (0.55 + 0.9 * noise(p * 9.0))));
    foam = max(foam, 1.0 - smoothstep(0.35, 0.6, ragged + 0.5 * (n - 0.5)));
    float side = min(min(p.y - uBox.y, uBox.y + uBox.w - p.y), min(p.x - uBox.x, uBox.x + uBox.z - p.x));
    for (int i = 0; i < ${FLOOR_POSTS.length}; i++) side = min(side, length(p - uPosts[i].xy) - uPosts[i].z);
    side = min(side, box);
    foam = max(foam, 1.0 - smoothstep(0.05, 0.07, side - 0.09 * n));
    vec2 f = vec2(p.x - uFall.x, max(0.0, abs(p.y - uFall.y) - uFall.z));
    float churn = noise(p * 2.6 + vec2(-uTime * 2.2, uTime)) * 0.9 + noise(p * 6.0 - uTime * 3.0) * 0.4;
    foam = max(foam, uPour * smoothstep(0.0, 0.08, 1.5 * churn - 0.35 - length(f) * 0.42));
    vec2 w = p - uWasher;
    foam = max(foam, uGush * smoothstep(0.0, 0.08, 1.5 * churn - 0.3 - length(w * vec2(1.0, 0.6)) * 0.42));
    c = mix(c, uFoam, clamp(foam, 0.0, 1.0));

    gl_FragColor = vec4(c * (uAmbient + uSun * getShadowMask() * uSunColor), 1.0);
    #include <colorspace_fragment>
  }
`;

export class LakeWater {
  private readonly mesh: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly layer?: RippleLayer;
  private readonly swells = new SwellTextures();

  constructor(private readonly level: KitchenLevel, scene: THREE.Scene, renderer: THREE.WebGLRenderer, private readonly b: (x: number, y: number, z: number) => THREE.Vector3, opts: WaterOptions) {
    const res = { x: Math.ceil(LENGTH / FLOOR_CELL), y: Math.ceil(WIDTH / FLOOR_CELL) };
    this.layer = rippleLayer(renderer, B, res, opts);
    this.uniforms = {
      ...sheetUniforms(B, res),
      uFrom: { value: new THREE.Vector2() },
      uReach: { value: 0 },
      uPour: { value: 0 },
      uGush: { value: 0 },
      uBoxes: { value: FLOOR_BOXES.map(boxUniform) },
      uPosts: { value: FLOOR_POSTS.map((o) => new THREE.Vector3(o.x, o.y, o.r)) },
      uFall: { value: new THREE.Vector3(FLOOR.fall.x + 0.6, FLOOR.fall.y, FLOOR.fall.halfWidth) },
      uWasher: { value: new THREE.Vector2(FLOOR.washer.x, FLOOR.maxY - 1.8) },
    };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(LENGTH, WIDTH, 180, 100), new THREE.ShaderMaterial({
      name: "kitchen-lake", vertexShader: waterVertex, fragmentShader: fragment, uniforms: this.uniforms, lights: true,
    }));
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
    scene.add(this.mesh);
  }

  /** Advance the ripples (`duck`: its pushes, or null while it isn't afloat here) and show the water as it now is. */
  update(dt: number, duck: WaterInput | null) {
    const { floor } = this.level, u = this.uniforms;
    this.mesh.visible = floor.depth > 0;
    if (!this.mesh.visible) return;
    if (this.layer && (duck || this.level.onFloor)) { this.layer.step(dt, duck); u.uHeight.value = this.layer.texture; }
    u.uTime.value = this.level.t;
    u.uFrom.value.copy(floor.from);
    u.uReach.value = floor.reach;
    u.uPour.value += ((floor.pouring ? 1 : 0) - u.uPour.value) * (1 - Math.exp(-dt / 0.6));
    u.uGush.value = floor.gush;
    this.swells.show(floor.waves, u);
    this.mesh.position.copy(this.b((B.minX + B.maxX) / 2, (B.minY + B.maxY) / 2, floor.level - FLOOR.z));
  }

  /** The duck's own ripples, for it to bob on. */
  get underHull() { return this.layer?.hull ?? HULL_CALM; }

  clear() { this.layer?.clear(); }
}
