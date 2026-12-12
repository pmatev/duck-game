/**
 * The NPCs: first-pass blockout models from art/scenes/export_npcs.py, shown in the game's
 * cel shader. They are static for now (no rigs); this is for judging shapes, colours and scale.
 *
 *   index.html?view=cast         line-up of the whole cast beside the duck, on the studio floor
 *   index.html?cast&zoom=3       the bathroom with the family standing around the tub
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { celMaterial, type PaletteKey } from "./style";

export const CAST_NAMES = ["bubbles", "duchess", "biscuit", "pip", "grandma", "dad"] as const;
export type CastName = (typeof CAST_NAMES)[number];

/** The models are in metres; the game uses 10 units per metre. */
const UNITS_PER_METRE = 10;

const templates = new Map<CastName, THREE.Group>();

/** Load every NPC model once, swapping in the cel shader by material name. */
export async function loadCast(base = "models/npcs/"): Promise<void> {
  const loader = new GLTFLoader();
  const shared = new Map<string, THREE.Material>();
  await Promise.all(CAST_NAMES.map(async (name) => {
    const gltf = await loader.loadAsync(`${base}${name}.glb`);
    gltf.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const swap = (m: THREE.Material) => {
        const key = m.name as PaletteKey;
        return shared.get(key) ?? shared.set(key, celMaterial(key)).get(key)!;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      mesh.castShadow = true;
    });
    templates.set(name, gltf.scene);
  }));
}

/** A new copy of one character, scaled to game units, standing on its origin and facing the camera (-Y in Blender terms). */
export function makeCharacter(name: CastName): THREE.Object3D {
  const t = templates.get(name);
  if (!t) throw new Error("Call loadCast() first");
  const holder = new THREE.Group();
  const model = t.clone();
  model.scale.setScalar(UNITS_PER_METRE);
  holder.add(model);
  holder.name = name;
  return holder;
}
