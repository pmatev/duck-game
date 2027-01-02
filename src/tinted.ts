/** Ducks of another colour: the ducklings and the hens. Part of the level kit (docs/level-kit.md). */
import type * as THREE from "three";
import { Duck } from "./duck";
import { celMaterial, type PaletteKey } from "./style";

/** A duck with its yellow painted another colour. */
export function tinted(scale: number, key: PaletteKey) {
  const duck = new Duck(scale), mat = celMaterial(key);
  duck.object.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.material as THREE.Material).name === "cel-duck") m.material = mat; });
  return duck;
}

/** A duckling (the player's duck is 0.5). */
export const duckling = (scale: number) => tinted(scale, "duckling");
