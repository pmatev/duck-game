/**
 * The pipes level's layout, as the Blender art script needs it (art/scenes/pipes_art.py reads
 * art/layouts/pipes.json). Everything here comes from the gameplay numbers in src/pipes.ts, so the
 * modelled chamber always matches where the duck can actually go.
 *
 * A unit test (tests/unit/pipesLayout.test.ts) fails when the JSON is out of date. To refresh it:
 *   UPDATE_LAYOUT=1 npx vitest run tests/unit/pipesLayout.test.ts
 * then re-export the art with `npm run export:pipes`.
 */
import { CHAMBER, DAMS, LEDGE, PIPES, PIPE_SPECS, Pipe, radiusOf } from "./pipes";

/** A round opening in one of the chamber's walls: which wall, its centre (Blender xyz), radius and pipe kind. */
export interface Mouth { name: string; wall: "N" | "S" | "E" | "W"; x: number; y: number; z: number; r: number; kind: string; stub: boolean }

export interface PipesLayout {
  chamber: { minX: number; maxX: number; minY: number; maxY: number; z: number };
  radius: number;
  mouths: Mouth[];
  ledge: { minX: number; maxX: number; minY: number; maxY: number; z: number };
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** How high a socked stub's centre sits above the chamber's water (its collar's top tucks just under the high ledge). */
export const STUB_Z = 0.45;

/** A short fingerprint of the layout's JSON (FNV-1a), stamped into the exported model so a test can tell it's current. */
export function layoutStamp(json: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) h = Math.imul(h ^ json.charCodeAt(i), 0x01000193) >>> 0;
  return "layout-" + h.toString(16).padStart(8, "0");
}

export function pipesLayout(): PipesLayout {
  const c = CHAMBER;
  const pipe = (name: string) => new Pipe(PIPE_SPECS.find((p) => p.name === name)!);
  const mouths: Mouth[] = [];
  // Pipes that run into the chamber end on a wall; the outfall starts on one
  for (const spec of PIPE_SPECS) {
    const p = pipe(spec.name);
    const end = spec.name === "outfall" ? p.samples[0].pos : p.samples[p.samples.length - 1].pos;
    const wall = Math.abs(end.x - c.minX) < 0.05 ? "W" : Math.abs(end.x - c.maxX) < 0.05 ? "E" : Math.abs(end.y - c.maxY) < 0.05 ? "N" : Math.abs(end.y - c.minY) < 0.05 ? "S" : null;
    if (!wall) continue;
    mouths.push({ name: spec.name, wall, x: round(end.x), y: round(end.y), z: round(end.z), r: radiusOf(spec), kind: spec.kind, stub: false });
  }
  // Socked stubs that don't lead anywhere yet (the gutter's downpipe: narrower, tucked under the high ledge)
  for (const d of DAMS) {
    if (PIPE_SPECS.some((p) => p.name === d.name)) continue;
    // The wall it's on: `away` points into the water, along `axis`
    const wall = d.axis === "y" ? (d.away > 0 ? "S" : "N") : d.away > 0 ? "W" : "E";
    mouths.push({ name: d.name, wall, x: round(d.x), y: round(d.y), z: c.z + STUB_Z, r: 0.85, kind: "iron", stub: true });
  }
  return {
    chamber: { minX: c.minX, maxX: c.maxX, minY: c.minY, maxY: c.maxY, z: c.z },
    radius: PIPES.radius,
    mouths,
    ledge: { ...LEDGE },
  };
}
