/**
 * Starting a level: every level but the bath (which is in main.ts), by its id in src/levels.ts, all in one shape.
 * Part of the level kit (docs/level-kit.md): a new level adds one line to `STARTS`, and main.ts does the rest.
 */
import type * as THREE from "three";
import { setupGarden } from "./gardenView";
import type { GoalBook } from "./goals";
import { gardenScene, kitchenScene, pipesScene, poolScene, slideScene, type Scene } from "./heard";
import { setupKitchen } from "./kitchenView";
import { setupPipes } from "./pipesView";
import { setupPool } from "./poolView";
import { setupSlide } from "./slideView";

/** What a level is given to set itself up with. */
export interface Stage {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  /** Blender coordinates (Z up) to three.js ones (Y up). */
  b(x: number, y: number, z: number): THREE.Vector3;
  /** This page's address. */
  params: URLSearchParams;
  /** The camera's usual field of view in this window (degrees). */
  fov: number;
  /** The level's goals, if it has any, and what opens the menu at them. */
  goals: GoalBook | undefined;
  showGoals(): void;
}

/** What setting a level up gives back. `hooks` are what its tests and pictures reach for, its rules (`level`) among them. */
interface SetUp<L, H> { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: H & { level: L } }

/** `sounds`: what the level sounds like now. `ownFov`: it looks after its camera's field of view when the window changes. */
function started<L extends { state(): object }, H>({ camera, update, hooks }: SetUp<L, H>, sounds: (level: L) => Scene, ownFov = false) {
  return { camera, update, hooks, ownFov, state: () => hooks.level.state(), heard: () => sounds(hooks.level) };
}

const STARTS = {
  pipes: (on: Stage) => started(setupPipes(on.scene, on.renderer, on.b, on.params), pipesScene, true),
  kitchen: (on: Stage) => started(setupKitchen(on.scene, on.renderer, on.b, on.params, on.fov), kitchenScene),
  garden: (on: Stage) => started(setupGarden(on.scene, on.b, on.params, on.fov), gardenScene),
  slide: (on: Stage) => started(setupSlide(on.scene, on.b, on.params), slideScene, true),
  pool: (on: Stage) => started(setupPool(on.scene, on.b, on.params, on.fov, on.goals!, on.showGoals), poolScene),
};
type Starts = typeof STARTS;
/** The hooks of the level being played, under its id. */
export type LevelHooks = { [Id in keyof Starts]?: ReturnType<Starts[Id]>["hooks"] };

/** Start the level called `id`; nothing for the bath and the inspection views. */
export function startLevel(id: string, on: Stage) {
  if (!Object.hasOwn(STARTS, id)) return undefined;
  const playing = STARTS[id as keyof Starts](on), hooks: LevelHooks = { [id]: playing.hooks };
  return { ...playing, level: playing.hooks.level, hooks };
}
