/**
 * Lighting for the pipes (?level=pipes): glowing water (Peter's pick). Cosy, never dark or scary.
 *
 * The water itself glows a soft aqua and lights the walls from below; the air between is dusk blue,
 * and glowing specks drift over the water. The bathroom's light falls down the plughole at the start,
 * and daylight grows down the outfall at the end.
 *
 * The pipe walls, the chamber's bricks and the water are lit once, when the level is built: every light
 * adds a soft pool of colour to the vertices it can see. That keeps the flat, painted look of the
 * bathroom and costs nothing per frame, so it runs on a phone. Only the socks and caps use scene lights.
 */
import * as THREE from "three";

/** One light, baked into the walls. Positions are three.js world space. */
export interface BakedLight {
  pos: THREE.Vector3;
  color: THREE.Color;
  /** Brightness at the centre, and how far the pool reaches (units, 10 cm each). */
  strength: number;
  reach: number;
  /** How far round the light wraps (0 = only walls facing it, 1 = all round). */
  wrap: number;
}

/** The look. Light colours are plain multipliers (the hex read as linear: "#FFFFFF" leaves a colour as it is). */
export const GLOW = {
  /** Background and fog: what the far end of a pipe fades into. */
  air: "#27304F",
  fogNear: 6,
  fogFar: 30,
  /** The shadow side: every colour multiplied by this (never black). */
  shade: "#3E4478",
  /** The water's own colour; the colour its glow throws, how strongly onto the lower walls, and the glow lights' strength. */
  water: "#A8F5EC",
  glow: "#7FF0E0",
  bounce: 0.8,
  glowStrength: 0.5,
  /** Glow lights along each pipe and across the chamber (units apart), and how far each reaches. */
  glowEvery: 2.5,
  glowReach: 3.2,
  chamberEvery: 3,
  chamberReach: 4.5,
  /** The darkest the water ever gets (share of its own colour), so the route always reads. */
  waterFloor: 0.7,
  /** Drifting specks over the water: colour and size (units). */
  speck: "#9FFFF0",
  speckSize: 0.14,
  /** How much the socks glow on their own (0..1 of their colour), so they stay warm and easy to spot. */
  sockGlow: 0.5,
  /** An open pipe mouth in the chamber walls. */
  mouth: "#1A2038",
  /** Scene lights for the socks and caps (the only lit things left): hemisphere sky/ground and a key. */
  sky: "#8FA4E0",
  ground: "#3A8F94",
  hemi: 0.9,
  key: "#7FF0E0",
  keyStrength: 0.7,
};

/** Lights along the route: the bathroom above the plughole, and the day at the end of the outfall. */
export const ROUTE_LIGHT = {
  plughole: { color: "#FFF4E2", strength: 0.9, reach: 10 },
  daylight: { color: "#FFF6D8", strength: 1.6, reach: 14 },
};

/** The most light anything gets (1 = its own colour), so pale pipes don't wash out to white. */
const MAX_LIGHT = 1.0;

/** A light colour as a plain multiplier. */
export function factor(hex: string): THREE.Color {
  return new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
}

const SHADE = factor(GLOW.shade), BOUNCE = factor(GLOW.glow);
const tmpL = new THREE.Vector3();

/**
 * How much light reaches a point (a multiplier per channel), given the surface's normal facing into
 * the space (null: ignore which way it faces). `low` (0..1) is how near the water the point is.
 */
export function lightAt(pos: THREE.Vector3, normal: THREE.Vector3 | null, low: number, lights: BakedLight[], out = new THREE.Color()): THREE.Color {
  out.copy(SHADE);
  out.r += BOUNCE.r * GLOW.bounce * low;
  out.g += BOUNCE.g * GLOW.bounce * low;
  out.b += BOUNCE.b * GLOW.bounce * low;
  for (const l of lights) {
    tmpL.copy(l.pos).sub(pos);
    const d = tmpL.length();
    if (d >= l.reach) continue;
    // A soft-edged pool: full near the light, easing out to nothing at its reach
    const f = 1 - THREE.MathUtils.smoothstep(d, l.reach * 0.25, l.reach);
    const facing = normal ? THREE.MathUtils.clamp((tmpL.divideScalar(Math.max(d, 1e-3)).dot(normal) + l.wrap) / (1 + l.wrap), 0, 1) : 1;
    const k = l.strength * f * facing;
    out.r += l.color.r * k;
    out.g += l.color.g * k;
    out.b += l.color.b * k;
  }
  out.r = Math.min(out.r, MAX_LIGHT); out.g = Math.min(out.g, MAX_LIGHT); out.b = Math.min(out.b, MAX_LIGHT);
  return out;
}

/**
 * Bake the lights into a mesh's vertex colours (base colour x light). `base` null: the mesh's own vertex
 * colours are its paint (the modelled art). `inward`: flip the normals (a tube or room seen from inside).
 */
export function bake(mesh: THREE.Mesh, base: string | null, lights: BakedLight[], lowAt: (p: THREE.Vector3) => number, inward = false) {
  mesh.updateMatrixWorld(true);
  const geo = mesh.geometry;
  const pos = geo.getAttribute("position"), nor = geo.getAttribute("normal"), paint = base ? null : geo.getAttribute("color");
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color(), b = new THREE.Color(base ?? "#FFFFFF");
  const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
    if (inward) n.negate();
    lightAt(p, n, lowAt(p), lights, c);
    if (paint) b.setRGB(paint.getX(i), paint.getY(i), paint.getZ(i));
    colors[i * 3] = b.r * c.r;
    colors[i * 3 + 1] = b.g * c.g;
    colors[i * 3 + 2] = b.b * c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

/** Water's colour under the baked light, never darker than GLOW.waterFloor of itself. */
export function litWater(light: THREE.Color, water: THREE.Color, out = new THREE.Color()): THREE.Color {
  const f = GLOW.waterFloor;
  return out.setRGB(water.r * Math.max(light.r, f), water.g * Math.max(light.g, f), water.b * Math.max(light.b, f));
}

/** A repeatable random number generator (0..1), so the specks land in the same places every time. */
export function seeded(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => ((x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 4294967296);
}

/** Glowing specks drifting over the water: one Points cloud for the whole level. */
export function makeSpecks(points: THREE.Vector3[]): THREE.Points {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const cv = document.createElement("canvas");
  cv.width = cv.height = 32;
  const x = cv.getContext("2d")!;
  const grad = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.35, "rgba(255,255,255,0.8)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = grad; x.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(cv);
  return new THREE.Points(geo, new THREE.PointsMaterial({ color: GLOW.speck, map, size: GLOW.speckSize, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
}
