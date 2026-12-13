/**
 * The NPCs: sculpted, rigged and animated models from art/scenes/export_npcs.py (rigs and clips in
 * art/scenes/npc_rig.py), shown in the game's cel shader.
 *
 *   index.html?view=cast            line-up of the whole cast beside the duck, playing their idle clips
 *   index.html?view=cast&clip=walk  ... playing another clip (walk, notice, swim) where they have it
 *   index.html?view=walks           the walkers going round in circles, to judge the walk cycles
 *   index.html?cast&zoom=3          the bathroom with the family around the tub, heads following the duck
 *   add &face=modelled              the modelled eyes and mouth instead of the drawn faces (src/faces.ts)
 *   add &anim=twos                  clips held on twos (12 drawings a second, like stop-motion)
 */
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { celMaterial, type PaletteKey } from "./style";
import { makeDrawnFace } from "./faces";
import { approach, lookAngles, steppedTime } from "./look";

export const CAST_NAMES = ["bubbles", "duchess", "biscuit", "pip", "grandma", "dad"] as const;
export type CastName = (typeof CAST_NAMES)[number];

/** The models are in metres; the game uses 10 units per metre. */
const UNITS_PER_METRE = 10;

interface Template {
  scene: THREE.Group;
  clips: THREE.AnimationClip[];
  /** Metres per second at which the walk clip's feet stay planted (from the Blender export). */
  walkSpeed: number;
}

const templates = new Map<CastName, Template>();
const hidden = new THREE.MeshBasicMaterial({ visible: false });

/** Load every NPC model once, swapping in the cel shader by material name. */
export async function loadCast(base = "models/npcs/", dracoPath = "draco/"): Promise<void> {
  // The models are Draco-compressed (about 1.3 MB for all six instead of 10 MB), decoded by the files in public/draco/
  const draco = new DRACOLoader().setDecoderPath(dracoPath);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const shared = new Map<string, THREE.Material>();
  await Promise.all(CAST_NAMES.map(async (name) => {
    const gltf = await loader.loadAsync(`${base}${name}.glb`);
    let walkSpeed = 0;
    gltf.scene.traverse((o) => {
      if (typeof o.userData.walkSpeed === "number") walkSpeed = o.userData.walkSpeed;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const swap = (m: THREE.Material) => {
        const key = m.name as PaletteKey;
        return shared.get(key) ?? shared.set(key, celMaterial(key)).get(key)!;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      mesh.castShadow = true;
      mesh.frustumCulled = false; // skinned bounds don't follow the pose
    });
    templates.set(name, { scene: gltf.scene, clips: gltf.animations, walkSpeed });
  }));
  draco.dispose();
}

/** How long the head takes to swing round to something new, seconds. */
const LOOK_TIME = 0.25;
/** Share of a look done by the neck; the head does the rest. */
const NECK_SHARE = 0.4;

const _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), _r = new THREE.Quaternion();
const _v = new THREE.Vector3(), _e = new THREE.Euler();

/**
 * One character in the scene: its model, its clips and where it is looking.
 * Call update(dt) every frame.
 */
export class Npc {
  readonly name: CastName;
  /** Put this in the scene; move and turn it to place the character. */
  readonly object = new THREE.Group();
  readonly clipNames: string[];
  /** Game units per second for the walk clip (0 if it has none). */
  readonly walkSpeed: number;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private readonly neck?: THREE.Bone;
  private readonly head?: THREE.Bone;
  private current?: THREE.AnimationAction;
  private target: THREE.Vector3 | null = null;
  private yaw = 0;
  private pitch = 0;
  private readonly base = [new THREE.Quaternion(), new THREE.Quaternion()]; // neck and head as the clip posed them
  /** The head's rest orientation relative to the character, to measure how far it has turned. */
  private readonly headRest = new THREE.Quaternion();
  private clock = 0;
  private shown = 0;
  /** Seconds each drawing is held (0 = smooth; 1/12 = on twos). */
  step = 0;

  constructor(name: CastName, drawnFace = true) {
    const t = templates.get(name);
    if (!t) throw new Error("Call loadCast() first");
    this.name = name;
    const model = cloneSkinned(t.scene);
    model.scale.setScalar(UNITS_PER_METRE);
    this.object.add(model);
    this.object.name = name;
    this.walkSpeed = t.walkSpeed * UNITS_PER_METRE;
    const bone = (n: string) => { const o = model.getObjectByName(n); return (o as THREE.Bone | undefined)?.isBone ? (o as THREE.Bone) : undefined; };
    this.head = bone("head");
    this.neck = bone("neck");
    const face = drawnFace ? makeDrawnFace(name) : null;
    if (face) {
      model.add(face);
      this.object.updateMatrixWorld(true);
      (this.head ?? model).attach(face); // the face turns with the head
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const swap = (m: THREE.Material) => (m.name === "cel-ink" || m.name === "cel-inkBrow" ? hidden : m);
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      });
    }
    this.mixer = new THREE.AnimationMixer(model);
    for (const clip of t.clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.clipNames = [...this.actions.keys()];
    this.mixer.addEventListener("finished", (e) => {
      if (e.action === this.current && this.actions.has("idle")) this.play("idle", 0.4);
    });
    if (this.head) this.headRest.copy(this.headTurnNow());
    this.play(this.actions.has("idle") ? "idle" : this.clipNames[0], 0);
    this.mixer.update(0);
    if (this.neck && this.head) { this.base[0].copy(this.neck.quaternion); this.base[1].copy(this.head.quaternion); }
  }

  /** The clip playing now. */
  get clip(): string | undefined {
    return this.current?.getClip().name;
  }

  /** Cross-fade to a clip. Clips that don't loop (notice) fall back to idle when they end. */
  play(name: string, fade = 0.3): void {
    const next = this.actions.get(name);
    if (!next || next === this.current) return;
    const loops = name !== "notice";
    next.reset();
    next.setLoop(loops ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    next.clampWhenFinished = !loops;
    next.play();
    if (this.current && fade > 0) this.current.crossFadeTo(next, fade, false);
    else this.current?.stop();
    this.current = next;
  }

  /** Watch a point (world space), or stop watching with null. */
  lookAt(target: THREE.Vector3 | null): void {
    this.target = target ? (this.target ?? new THREE.Vector3()).copy(target) : null;
  }

  /** Where the head is turned now, radians in the character's frame (see src/look.ts). */
  get look(): { yaw: number; pitch: number } {
    return { yaw: this.yaw, pitch: this.pitch };
  }

  /** How far the head is turned from its rest pose, in degrees, clip and look together (0 for characters without one). */
  get headTurn(): number {
    return this.head ? THREE.MathUtils.radToDeg(this.headRest.angleTo(this.headTurnNow())) : 0;
  }

  private headTurnNow(): THREE.Quaternion {
    this.object.updateMatrixWorld(true);
    const q = this.head!.getWorldQuaternion(new THREE.Quaternion());
    return q.premultiply(this.object.getWorldQuaternion(new THREE.Quaternion()).invert());
  }

  update(dt: number): void {
    this.clock += dt;
    const t = steppedTime(this.clock, this.step);
    if (t !== this.shown) {
      // Take the look back off first: the mixer only writes bones it animates, and must never build on last frame's look
      if (this.neck && this.head) { this.neck.quaternion.copy(this.base[0]); this.head.quaternion.copy(this.base[1]); }
      this.mixer.update(t - this.shown);
      this.shown = t;
      if (this.neck && this.head) { this.base[0].copy(this.neck.quaternion); this.base[1].copy(this.head.quaternion); }
    }
    this.applyLook(dt);
  }

  /** Turn the neck and head towards the target, on top of whatever the clip is doing. */
  private applyLook(dt: number): void {
    if (!this.head || !this.neck) return;
    this.neck.quaternion.copy(this.base[0]);
    this.head.quaternion.copy(this.base[1]);
    let yaw = 0, pitch = 0;
    if (this.target) {
      this.object.updateMatrixWorld(true);
      const headPos = this.head.getWorldPosition(_v);
      const local = this.object.worldToLocal(headPos.clone());
      const target = this.object.worldToLocal(_v.copy(this.target));
      ({ yaw, pitch } = lookAngles(local, target));
    }
    this.yaw = approach(this.yaw, yaw, LOOK_TIME, dt);
    this.pitch = approach(this.pitch, pitch, LOOK_TIME, dt);
    if (Math.abs(this.yaw) + Math.abs(this.pitch) < 1e-4) return;
    this.object.getWorldQuaternion(_q);
    for (const [bone, share] of [[this.neck, NECK_SHARE], [this.head, 1 - NECK_SHARE]] as const) {
      // World-space turn about the character's own up and right axes, moved into the bone's parent space
      _r.setFromEuler(_e.set(this.pitch * share, this.yaw * share, 0, "YXZ"));
      _r.premultiply(_q).multiply(_p.copy(_q).invert());
      bone.parent!.updateMatrixWorld(true);
      bone.parent!.getWorldQuaternion(_p);
      // bone' = parent^-1 * R * parent * bone
      bone.quaternion.premultiply(_p).premultiply(_r).premultiply(_p.invert());
      bone.updateMatrixWorld(true);
    }
  }
}

/** A new copy of one character, scaled to game units, standing on its origin and facing the camera (-Y in Blender terms). */
export function makeCharacter(name: CastName, drawnFace = false): Npc {
  return new Npc(name, drawnFace);
}
