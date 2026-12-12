/**
 * The rubber duck: loads the skinned glTF exported by art/scenes/export_duck.py and
 * poses it with the same keys as the Blender rig (art/scenes/duck_rig.py).
 *
 * Below the root bone, every bone's frame uses Blender's axes (X forward, Y left,
 * Z up), so pose rotations here read exactly like the Python ones.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { celMaterial, type PaletteKey } from "./style";

export type Eyes = "open" | "happy" | "wide" | "closed";

export interface Pose {
  turn?: number;
  lean?: number;
  squash?: number;
  head_pitch?: number;
  head_yaw?: number;
  head_roll?: number;
  head_lift?: number;
  tail_lift?: number;
  wing_flap?: number;
  wing_l?: number;
  wing_r?: number;
  eyes?: Eyes;
  beak_open?: number;
}

const BONES = ["body", "tail", "wing_L", "wing_R", "neck", "beak_U", "beak_L", "eye_L", "eye_R"] as const;
type BoneName = (typeof BONES)[number];

/** Eye scale relative to the rest ("open") shape, from duck_rig.py. */
const EYE_SHAPE: Record<Eyes, { xy: number; z: number }> = {
  open: { xy: 0.085, z: 0.11 },
  happy: { xy: 0.085, z: 0.035 },
  wide: { xy: 0.13, z: 0.15 },
  closed: { xy: 0.085, z: 0.015 },
};

const R = THREE.MathUtils.degToRad;
const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);

/** Blender Euler (radians) as a quaternion. "XYZ" = Rz·Ry·Rx, "ZYX" = Rx·Ry·Rz. */
function blenderEuler(x: number, y: number, z: number, order: "XYZ" | "ZYX" = "XYZ"): THREE.Quaternion {
  const qx = new THREE.Quaternion().setFromAxisAngle(AX, x);
  const qy = new THREE.Quaternion().setFromAxisAngle(AY, y);
  const qz = new THREE.Quaternion().setFromAxisAngle(AZ, z);
  return order === "XYZ" ? qz.multiply(qy).multiply(qx) : qx.multiply(qy).multiply(qz);
}

let template: THREE.Group | null = null;

export async function loadDuckModel(url = "models/duck.glb"): Promise<void> {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).name as PaletteKey;
    mesh.material = celMaterial(name);
    mesh.castShadow = true;
    mesh.frustumCulled = false; // skinned bounds don't follow the pose
  });
  template = gltf.scene;
}

export class Duck {
  readonly object = new THREE.Group();
  private readonly bones = {} as Record<BoneName, THREE.Bone>;
  private readonly rest = {} as Record<BoneName, { p: THREE.Vector3; q: THREE.Quaternion; s: THREE.Vector3 }>;

  constructor(scale = 1) {
    if (!template) throw new Error("Call loadDuckModel() first");
    const model = cloneSkinned(template); // each duck gets its own bones
    this.object.add(model);
    this.object.scale.setScalar(scale);
    model.traverse((o) => {
      if ((o as THREE.Bone).isBone && (BONES as readonly string[]).includes(o.name)) {
        const b = o as THREE.Bone;
        this.bones[b.name as BoneName] = b;
        this.rest[b.name as BoneName] = { p: b.position.clone(), q: b.quaternion.clone(), s: b.scale.clone() };
      }
    });
  }

  /** Apply a pose. Keys left out return to rest. Angles in degrees, as in duck_rig.py. */
  setPose(p: Pose = {}): void {
    const b = this.bones;
    for (const n of BONES) {
      b[n].position.copy(this.rest[n].p);
      b[n].quaternion.copy(this.rest[n].q);
      b[n].scale.copy(this.rest[n].s);
    }
    this.object.rotation.y = R(p.turn ?? 0);

    const sq = p.squash ?? 1;
    const side = 1 / Math.sqrt(sq);
    b.body.scale.set(side, side, sq);
    b.body.quaternion.premultiply(blenderEuler(0, R(p.lean ?? 0), 0));

    b.tail.quaternion.premultiply(blenderEuler(0, R(-(p.tail_lift ?? 0)), 0));

    const flap = p.wing_flap ?? 0;
    for (const [s, bone, key] of [[1, b.wing_L, "wing_l"], [-1, b.wing_R, "wing_r"]] as const) {
      const a = R(p[key] ?? flap);
      bone.quaternion.premultiply(blenderEuler(-s * a, 0, -s * a * 0.3));
    }

    b.neck.position.z += p.head_lift ?? 0;
    b.neck.quaternion.premultiply(
      blenderEuler(R(p.head_roll ?? 0), R(p.head_pitch ?? 0), R(p.head_yaw ?? 0), "ZYX"),
    );

    const beak = R(p.beak_open ?? 0);
    b.beak_L.quaternion.premultiply(blenderEuler(0, beak, 0));
    b.beak_U.quaternion.premultiply(blenderEuler(0, -beak * 0.4, 0));

    // Eyes: the exported mesh is the "open" shape; scale it towards the others
    const shape = EYE_SHAPE[p.eyes ?? "open"];
    const open = EYE_SHAPE.open;
    for (const bone of [b.eye_L, b.eye_R]) {
      bone.scale.set(shape.xy / open.xy, shape.xy / open.xy, shape.z / open.z);
      // Upturned arcs: duck_rig tilts a happy eye from -12° to +8° pitch
      if (p.eyes === "happy") bone.quaternion.premultiply(blenderEuler(0, R(20), 0));
    }
  }
}
