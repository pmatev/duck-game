/**
 * How water looks, in every level: its colours, the hard bands of light on its slopes, foam (along edges, round the
 * duck, on crests, in the duck's trail), the bright patches on running water, and the sun's light on open water.
 * The bath set the style. Each level's water file decides where its water is and what stands in it, and paints it with these.
 *
 * What differs on purpose: the pipes keep their own clear, glowing water (src/pipesWater.ts), as they are dark.
 */
import * as THREE from "three";
import { WATER } from "./ripples";
import { AMBIENT, PALETTE, SUN, sunDirection } from "./style";

/** Ripple cells (units) in the bath, which the light on ripples is tuned for. */
export const CELL = 0.036;

/** To compare, for Peter to pick (then the other goes): ?look=web draws still water with a web of light rather than the running water's patches. */
const PATCHES = typeof location === "undefined" || new URLSearchParams(location.search).get("look") !== "web";

/** Deep water's colour, as a share of shallow water's (PALETTE.water). */
const DEEP = new THREE.Color(0.78, 0.86, 0.95);

export const noise = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
`;

/**
 * The painting, for a fragment shader (after `noise`). Lengths are in units; `size` makes a pattern bigger where the
 * camera looks from further away (1 = as in the bath).
 */
export const waterLook = /* glsl */ `
  uniform vec3 uColor, uDeep, uFoam;
  /** The slope of the heights in 'map' at uv: the difference from one side of a cell to the other. */
  vec2 slopeOf(sampler2D map, vec2 uv, vec2 texel) {
    return vec2(
      texture2D(map, uv + vec2(texel.x, 0.0)).r - texture2D(map, uv - vec2(texel.x, 0.0)).r,
      texture2D(map, uv + vec2(0.0, texel.y)).r - texture2D(map, uv - vec2(0.0, texel.y)).r);
  }
  /** Hard bands of light: slopes turned to the sun (s > 0) lighter, those turned away darker. */
  vec3 lightBands(vec3 c, float s) {
    c = mix(c, uColor * 1.12 + 0.05, smoothstep(0.05, 0.08, s));
    return mix(c, uDeep * 0.9, smoothstep(0.05, 0.08, -s));
  }
  /** Foam from the live ripples (a texel of the simulation): breaking crests, and the duck's trail, in patches as it thins. */
  float rippleFoam(vec4 ripple, vec2 p) {
    float crest = smoothstep(${WATER.foamCrest.toFixed(2)}, ${(WATER.foamCrest + 0.05).toFixed(2)}, ripple.r);
    return max(crest, smoothstep(0.32, 0.38, ripple.b * (0.55 + 0.9 * noise(p * 9.0))));
  }
  /** Foam where water meets something 'side' away: a ragged white edge, and a broken line just off it. */
  float edgeFoam(float side, vec2 p, float t, float size) {
    vec2 q = p / size;
    float d = side / size, n = noise(q * 5.0 + t * 0.6), off = 0.2 + 0.07 * noise(q * 3.0 - t * 0.4);
    float edge = 1.0 - smoothstep(0.05, 0.07, d - 0.09 * n);
    float line = (1.0 - smoothstep(0.008, 0.02, abs(d - off))) * step(0.5, noise(q * 4.0 - t * 0.3));
    return max(edge, 0.75 * line);
  }
  /** A thin wobbling line of foam round the duck ('duck': x, y, heading, and 1 while it's afloat here). */
  float duckFoam(vec2 p, vec4 duck, float t) {
    vec2 q = p - duck.xy, fwd = vec2(cos(duck.z), sin(duck.z));
    vec2 local = vec2(dot(q, fwd), dot(q, vec2(-fwd.y, fwd.x)));
    float ang = atan(local.y, local.x), body = length(local / vec2(0.36, 0.27)) - 1.0;
    body += 0.07 * sin(ang * 6.0 + t * 3.0) * (0.5 + 0.5 * sin(t * 1.7 + ang));
    return duck.w * (1.0 - smoothstep(0.008, 0.02, abs(body * 0.3 - 0.02)));
  }
  /** Little sparkles that come and go. */
  float twinkles(vec2 p, float t, float size) {
    vec2 q = p * 7.0 / size, cell = floor(q), f = fract(q) - 0.5;
    float on = smoothstep(0.75, 0.95, sin(t * 2.0 + hash(cell) * 40.0));
    return step(0.92, hash(cell + 3.1)) * on * (1.0 - smoothstep(0.05, 0.07, length(f * vec2(1.0, 1.7))));
  }
  /** Running water's bright patches of light, at p = (along, across) on the water itself, so they go along with it. */
  vec3 streaks(vec3 c, vec2 p, float on) {
    float s = noise(vec2(p.x * 0.55, p.y * 4.5)) * noise(vec2(p.x * 0.8 + 7.0, p.y * 2.2));
    return mix(c, uColor * 1.15 + 0.06, on * smoothstep(0.36, 0.42, s));
  }
  /** Still water out in the sun. */
  vec3 sunlit(vec3 c, vec2 p, float t, float size) {
    vec2 q = p / size;
    ${PATCHES ? `
    // The running water's patches, rounder, drifting lazily and changing shape as they go
    float s = noise(vec2(q.x * 0.9 + t * 0.12, q.y * 2.4)) * noise(vec2(q.x * 1.3 - t * 0.16 + 7.0, q.y * 1.5 + t * 0.1));
    return mix(c, uColor * 1.15 + 0.06, smoothstep(0.36, 0.40, s));` : `
    // A web of light drifting over it
    float web = abs(noise(q * 0.9 + t * 0.35) - noise(q * 0.9 - t * 0.3 + vec2(9.0, -5.0)));
    return mix(c, uColor * 1.1 + 0.05, 0.8 * (1.0 - smoothstep(0.03, 0.06, web)));`}
  }
`;

/** The colours waterLook paints with. */
export function waterColours(): Record<string, THREE.IUniform> {
  const water = new THREE.Color(PALETTE.water);
  return { uColor: { value: water }, uDeep: { value: water.clone().multiply(DEEP) }, uFoam: { value: new THREE.Color(PALETTE.bubble) } };
}

/** Which way the sun shines across the water (Blender xy). */
export function sunAcross() {
  const sun = sunDirection();
  return new THREE.Vector2(sun.x, -sun.z).normalize();
}

/** The light every sunlit water sheet needs, and its clock. */
export function waterLight(): Record<string, THREE.IUniform> {
  return {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights),
    uSunColor: { value: new THREE.Color(1.0, 0.97, 0.9) }, uAmbient: { value: AMBIENT }, uSun: { value: SUN }, uSunDir: { value: sunAcross() }, uTime: { value: 0 },
  };
}
