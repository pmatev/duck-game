/**
 * Lighting for the pipes (?level=pipes): cosy, never dark or scary.
 *
 * The pipe walls, the chamber's bricks and the flowing water are lit once, when the level is built:
 * every light (a lantern, a grate letting the sun in, the glowing water) adds a soft pool of colour to
 * the vertices it can see. That keeps the flat, painted look of the bathroom and costs nothing per
 * frame, so it runs on a phone. Only the chamber's moving pool and the socks use real scene lights.
 *
 * Moods to compare (?light=lantern | sunbeam | glow; lantern is the default):
 *   lantern  warm lanterns hang along the pipes, plum shadows, honey light pools
 *   sunbeam  gratings and holes overhead let shafts of daylight in, cool teal between them
 *   glow     the water itself glows, lighting the walls from below, dusk-blue air
 * Every mood keeps the same colour script along the ride: the bathroom's light at the plughole,
 * the mood in the pipes, and growing daylight down the outfall.
 */
import * as THREE from "three";

export type MoodName = "lantern" | "sunbeam" | "glow";
export const MOODS: MoodName[] = ["lantern", "sunbeam", "glow"];

/** One light, baked into the walls. Positions are three.js world space. */
export interface BakedLight {
  pos: THREE.Vector3;
  color: THREE.Color;
  /** Brightness at the centre, and how far the pool reaches (units, 10 cm each). */
  strength: number;
  reach: number;
  /** Lights a ring all round (lanterns, glowing water) rather than only the walls facing it. */
  wrap?: number;
}

export interface Mood {
  /** Background and fog colour: what the far end of a pipe fades into. */
  air: string;
  fogNear: number;
  fogFar: number;
  /** The shadow side: base colour multiplied by this (never black). */
  shade: string;
  /** Light from the water onto the lower walls: colour and strength. */
  bounce: string;
  bounceStrength: number;
  /** Lights placed along every pipe: how often (units), colour, strength, reach, and what they look like. */
  every: number;
  lamp: string;
  lampStrength: number;
  lampReach: number;
  fixture: "lantern" | "grate";
  /** The water's own colour, and how brightly it glows onto nearby walls (0 = not at all). */
  water: string;
  waterGlow: number;
  /** The chamber's lights for the moving pool and the socks: hemisphere sky/ground and a key light. */
  sky: string;
  ground: string;
  hemi: number;
  key: string;
  keyStrength: number;
  /** The colour of an open pipe mouth seen in the chamber walls. */
  mouth: string;
}

export const LIGHT: Record<MoodName, Mood> = {
  lantern: {
    air: "#3B2A3A", fogNear: 6, fogFar: 30,
    shade: "#4A3C55", bounce: "#9FD6DB", bounceStrength: 0.1,
    every: 7, lamp: "#FFC070", lampStrength: 0.95, lampReach: 6, fixture: "lantern",
    water: "#86C4C8", waterGlow: 0,
    sky: "#FFD9A8", ground: "#5A4660", hemi: 1.0, key: "#FFC77D", keyStrength: 0.9,
    mouth: "#2A1F2C",
  },
  sunbeam: {
    air: "#2F5E66", fogNear: 7, fogFar: 34,
    shade: "#5C7488", bounce: "#BDEFF0", bounceStrength: 0.15,
    every: 9, lamp: "#FFF2C8", lampStrength: 0.85, lampReach: 6, fixture: "grate",
    water: "#93D3DE", waterGlow: 0,
    sky: "#FFF5DA", ground: "#4F7A80", hemi: 1.1, key: "#FFF2C8", keyStrength: 1.1,
    mouth: "#1E3E46",
  },
  glow: {
    air: "#27304F", fogNear: 6, fogFar: 30,
    shade: "#3E4478", bounce: "#7FF0E0", bounceStrength: 0.8,
    every: 0, lamp: "#FFD3A0", lampStrength: 0, lampReach: 0, fixture: "lantern",
    water: "#A8F5EC", waterGlow: 0.5,
    sky: "#8FA4E0", ground: "#3A8F94", hemi: 0.9, key: "#7FF0E0", keyStrength: 0.7,
    mouth: "#1A2038",
  },
};

/** Lights everyone gets: the bathroom above the plughole, and the day at the end of the outfall. */
export const ROUTE_LIGHT = {
  /** The bathroom's light falling down the plughole. */
  plughole: { color: "#FFF4E2", strength: 0.8, reach: 6 },
  /** Daylight at the outfall's mouth, and how far up the pipe it reaches. */
  daylight: { color: "#FFF6D8", strength: 1.6, reach: 14 },
};

export function moodFrom(params: URLSearchParams): MoodName {
  const m = params.get("light");
  return (MOODS as string[]).includes(m ?? "") ? (m as MoodName) : "lantern";
}

const tmpL = new THREE.Vector3();
/** The most light anything gets (1 = its own colour). */
const MAX_LIGHT = 1.0;

/** A light's colour as a plain multiplier (the hex read as linear, so "#808080" is half brightness on screen-ish terms). */
export function factor(hex: string): THREE.Color {
  return new THREE.Color().setStyle(hex, THREE.LinearSRGBColorSpace);
}

/**
 * How much light reaches a point on a wall (colour, 0..~1.5 per channel), given the wall's inward
 * normal. `low` (0..1) is how near the water the point is, for the water's bounce light.
 */
export function lightAt(pos: THREE.Vector3, normal: THREE.Vector3 | null, low: number, mood: Mood, lights: BakedLight[], out = new THREE.Color()): THREE.Color {
  out.copy(factor(mood.shade));
  const bounce = factor(mood.bounce);
  out.r += bounce.r * mood.bounceStrength * low;
  out.g += bounce.g * mood.bounceStrength * low;
  out.b += bounce.b * mood.bounceStrength * low;
  for (const l of lights) {
    tmpL.copy(l.pos).sub(pos);
    const d = tmpL.length();
    if (d >= l.reach) continue;
    // A soft-edged pool: full near the light, easing out to nothing at its reach
    const f = 1 - THREE.MathUtils.smoothstep(d, l.reach * 0.25, l.reach);
    const facing = normal ? THREE.MathUtils.clamp((tmpL.divideScalar(Math.max(d, 1e-3)).dot(normal) + (l.wrap ?? 0.35)) / (1 + (l.wrap ?? 0.35)), 0, 1) : 1;
    const k = l.strength * f * facing;
    out.r += l.color.r * k;
    out.g += l.color.g * k;
    out.b += l.color.b * k;
  }
  // Never brighter than the colour itself in full light, so pale pipes don't wash out to white
  out.r = Math.min(out.r, MAX_LIGHT); out.g = Math.min(out.g, MAX_LIGHT); out.b = Math.min(out.b, MAX_LIGHT);
  return out;
}

/** Bake the lights into a mesh's vertex colours (base colour x light). `inward`: flip the normals (a tube seen from inside). */
export function bake(mesh: THREE.Mesh, base: string, mood: Mood, lights: BakedLight[], lowAt: (p: THREE.Vector3) => number, inward = false) {
  mesh.updateMatrixWorld(true);
  const geo = mesh.geometry;
  const pos = geo.getAttribute("position"), nor = geo.getAttribute("normal");
  const colors = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color(), b = new THREE.Color(base);
  const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    n.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize();
    if (inward) n.negate();
    lightAt(p, n, lowAt(p), mood, lights, c);
    colors[i * 3] = b.r * c.r;
    colors[i * 3 + 1] = b.g * c.g;
    colors[i * 3 + 2] = b.b * c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

/** A small hanging lantern: a warm glass bulb in a dark cap, glowing (unlit, so it always reads). */
export function makeLantern(color: string): THREE.Group {
  const g = new THREE.Group();
  const glass = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), new THREE.MeshBasicMaterial({ color, fog: false }));
  const halo = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, depthWrite: false, fog: false }));
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.2, 0.14, 12), new THREE.MeshBasicMaterial({ color: "#5A3E36" }));
  cap.position.y = 0.22;
  const wire = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.4, 5), new THREE.MeshBasicMaterial({ color: "#5A3E36" }));
  wire.position.y = 0.48;
  g.add(glass, halo, cap, wire);
  return g;
}

/** A grating in the pipe's roof with daylight behind it, and a soft shaft of light falling from it. */
export function makeGrate(color: string, shaft: number): THREE.Group {
  const g = new THREE.Group();
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const x = cv.getContext("2d")!;
  x.fillStyle = "#FFFFFF";
  x.beginPath(); x.arc(32, 32, 31, 0, Math.PI * 2); x.fill();
  x.fillStyle = "#6B6F78";
  for (let i = 0; i < 4; i++) x.fillRect(10 + i * 13, 0, 4, 64);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.55, 24), new THREE.MeshBasicMaterial({ color, map: tex, transparent: true, alphaTest: 0.5, fog: false, side: THREE.DoubleSide }));
  disc.rotation.x = Math.PI / 2; // faces down
  // The shaft: an open cone, brightest at the top, fading towards the water
  const cone = new THREE.CylinderGeometry(0.4, 0.75, shaft, 20, 4, true);
  cone.translate(0, -shaft / 2, 0);
  const cols = new Float32Array(cone.getAttribute("position").count * 3);
  const cp = cone.getAttribute("position");
  for (let i = 0; i < cp.count; i++) { const k = 1 + cp.getY(i) / shaft; cols.set([k, k, k], i * 3); }
  cone.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  const beam = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color, vertexColors: true, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  g.add(disc, beam);
  return g;
}

/** Glowing specks drifting over the water (the glow mood): one Points cloud for the whole level. */
export function makeSpecks(points: THREE.Vector3[], color: string): THREE.Points {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const cv = document.createElement("canvas");
  cv.width = cv.height = 32;
  const x = cv.getContext("2d")!;
  const grad = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, "rgba(255,255,255,1)"); grad.addColorStop(0.35, "rgba(255,255,255,0.8)"); grad.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = grad; x.fillRect(0, 0, 32, 32);
  const map = new THREE.CanvasTexture(cv);
  return new THREE.Points(geo, new THREE.PointsMaterial({ color, map, size: 0.22, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
}
