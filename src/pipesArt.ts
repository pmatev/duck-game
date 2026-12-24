/**
 * The pipes level's modelled art (public/models/pipes.glb, made by art/scenes/pipes_art.py): pipe joints, the caps
 * on the pipes' ends, the plughole's flange and the lost things. Colours are in vertex colours; the
 * game lights them (src/pipesLight.ts bakes the glowing water's light into them, or scene lights for
 * the moving pieces). Load it once, before the level is built.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";

const pieces = new Map<string, THREE.BufferGeometry>();

export async function loadPipesArt(url = "models/pipes.glb", dracoPath = "draco/"): Promise<void> {
  if (pieces.size) return;
  const loader = new GLTFLoader().setDRACOLoader(new DRACOLoader().setDecoderPath(dracoPath));
  const gltf = await loader.loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!(o as THREE.Mesh).isMesh) return;
    const mesh = o as THREE.Mesh;
    const geo = mesh.geometry.clone();
    // Colours as plain RGB floats (the exporter writes RGBA, sometimes packed)
    const src = geo.getAttribute("color");
    if (src) {
      const rgb = new Float32Array(src.count * 3);
      for (let i = 0; i < src.count; i++) { rgb[i * 3] = src.getX(i); rgb[i * 3 + 1] = src.getY(i); rgb[i * 3 + 2] = src.getZ(i); }
      geo.setAttribute("color", new THREE.BufferAttribute(rgb, 3));
    }
    const name = mesh.name || mesh.parent?.name || "";
    pieces.set(name, geo);
  });
}

export function hasPipesArt() { return pieces.size > 0; }

/** A piece's geometry (shared: clone it before changing it). */
export function piece(name: string): THREE.BufferGeometry {
  const g = pieces.get(name);
  if (!g) throw new Error(`pipes art: no piece "${name}" (re-export with npm run export:pipes)`);
  return g;
}

/**
 * A lit material whose glow follows its vertex colours: the lost things keep their own colours in the dusk-blue air, glowing `glow` (0..1) of their own paint.
 */
export function glowingPaint(glow: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color(glow, glow, glow) });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n\ttotalEmissiveRadiance *= vColor.rgb;",
    );
  };
  m.customProgramCacheKey = () => "glowingPaint";
  return m;
}
