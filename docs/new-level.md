# Starting a new level

The smallest level that runs, made only of parts of the [level kit](level-kit.md): a puddle the duck paddles across to get to the next level. Copy it, rename it, and build on it. It needs two new files and three small additions to shared ones; `main.ts` doesn't change.

With these you get, without doing anything: the duck's paddling and squeak, keys, touch and gamepad, the level menu, the hand that shows how to play on phones, the sound and its button, the play clock, the window changing size, and test mode.

## The two new files

**The rules**, `src/puddle.ts`. No drawing and no page here, so that unit tests can play it.

```ts
/** The puddle (?level=puddle): paddle across it to the far side. Plain logic; src/puddleView.ts draws it. */
import * as THREE from "three";
import { DuckSim } from "./sim";

/** The puddle, in units (the duck is about 1.45 long), and where its water is. */
export const PUDDLE = { minX: -8, maxX: 8, minY: -4, maxY: 4, z: 0 };

export class PuddleLevel {
  readonly sim: DuckSim;
  /** The far side is reached, and seconds since. */
  across = false;
  acrossFor = 0;

  /** `forward`: which way is up on the screen. */
  constructor(forward: THREE.Vector2) {
    this.sim = new DuckSim(PUDDLE, forward, new THREE.Vector2(-5, 0), 0);
  }

  step(dt: number) {
    this.sim.step(dt);
    if (this.sim.pos.x > 6) this.across = true;
    if (this.across) this.acrossFor += dt;
  }

  /** Back to the start. */
  restart() {
    this.sim.teleport(-5, 0, 0);
    this.across = false;
    this.acrossFor = 0;
  }

  state() { return { ...this.sim.state(), across: this.across }; }
}
```

**The drawing**, `src/puddleView.ts`: the scene, the duck, the camera and the controls. `setup...` gives back the camera, what to do every frame, and `hooks`, which always has the `level`.

```ts
/** Drawing the puddle (?level=puddle). The rules live in src/puddle.ts. */
import * as THREE from "three";
import { FollowCam } from "./camera";
import { addControls } from "./controls";
import { Duck } from "./duck";
import { showHint } from "./notes";
import { Passage } from "./passage";
import { PUDDLE, PuddleLevel } from "./puddle";
import type { Stage } from "./startLevel";
import { flatMaterial, makeSun, PALETTE } from "./style";

/** Seconds the picture takes to fade out at the end. */
const FADE_OUT = 0.8;

export function setupPuddle({ scene, b, params, fov }: Stage) {
  // Blender axes (Z up) everywhere but in three.js itself: `b` turns one into the other
  const offset = b(0, -9, 8), level = new PuddleLevel(new THREE.Vector2(-offset.x, offset.z)), s = level.sim;
  scene.background = new THREE.Color(PALETTE.lawn);
  scene.add(makeSun(14));
  const water = new THREE.Mesh(new THREE.PlaneGeometry(PUDDLE.maxX - PUDDLE.minX, PUDDLE.maxY - PUDDLE.minY).rotateX(-Math.PI / 2), flatMaterial("water"));
  water.position.copy(b(0, 0, PUDDLE.z));
  water.receiveShadow = true;
  const duck = new Duck(0.5);
  scene.add(water, duck.object);
  const passage = new Passage(scene, params, { here: "puddle", from: "pool", to: "bath", fadeIn: 0.6 });

  const camera = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.1, 200), follow = new FollowCam(s.pos);
  const controls = addControls({
    steers: s, press: () => s.squeakNow(), keyDown: (code) => s.keyDown(code),
    restart: () => { if (!passage.leaving) { level.restart(); follow.snap(s.pos); } },
  });
  showHint({ touch: "Drag to paddle · Tap to squeak", keys: "Arrow keys or WASD to paddle · Space to squeak · R to start again" });

  const draw = () => {
    duck.setPose({ turn: THREE.MathUtils.radToDeg(s.heading), squash: 1 - 0.18 * Math.sin(s.squeak * Math.PI) });
    duck.object.position.copy(b(s.pos.x, s.pos.y, PUDDLE.z - 0.06));
    const at = b(follow.focus.x, follow.focus.y, PUDDLE.z);
    camera.position.copy(at).add(offset);
    camera.lookAt(at);
  };
  const update = (dt: number) => {
    controls.poll();
    level.step(dt);
    follow.update(dt, s.pos, s.vel);
    passage.update(dt, Math.min(1, level.acrossFor / FADE_OUT));
    if (level.acrossFor >= FADE_OUT) passage.leave();
    draw();
  };
  draw();
  return { camera, update, hooks: { level } };
}
```

## The three additions

1. Its entry in the list, `src/levels.ts`. The order is the playing order, and the level menu follows it.

   ```ts
   { id: "puddle", title: "The puddle", blurb: "Paddle to the other side" },
   ```

2. What it sounds like, in `src/heard.ts`. The numbers only have to go up when something happens; `Scene` lists the others.

   ```ts
   export function puddleScene({ sim, across }: PuddleLevel): Scene {
     return { squeak: sim.squeak, bump: sim.bump, goals: across ? 1 : 0, water: { loud: unit(0.04 * sim.vel.length()), bright: 0.4 } };
   }
   ```

3. Its line in `STARTS`, in `src/startLevel.ts`. (Add `true` at the end if the level sets its camera's field of view itself.)

   ```ts
   puddle: (on: Stage) => started(setupPuddle(on), puddleScene),
   ```

`npm run dev`, then open `?level=puddle`. To join it up, the level before it names it as `to` in its own `Passage`.

## What it needs before it ships

| What | Where |
| --- | --- |
| A picture for the menu (a unit test checks) | a spot in `scripts/level-pictures.mjs`, then `node scripts/level-pictures.mjs puddle` |
| What tests may do to it: put the duck somewhere, skip ahead | a block in `src/levelTests.ts`, used as `window.__game.puddle` |
| Unit tests of its rules | `tests/unit/puddle.test.ts` |
| Play tests, and a showcase clip for Peter | `tests/play/puddle.spec.ts`, with `test.use({ query: "level=puddle" })` |
| A session, so later refactors are checked against it | `SESSIONS` in `scripts/same-behaviour.mjs`, and its id in the list for the notes on a phone |
| Its address, controls and tuning | the list at the top of `src/main.ts`, and [gameplay.md](gameplay.md) (or leave that to the nightly sync) |

A level is something Peter sees, hears and plays, so it goes to him as a Lane B review packet.

## Parts to add when you need them

| For | Use |
| --- | --- |
| A note that asks for one goal at a time | `GoalNote` in `src/goalNote.ts`; each goal needs a picture, from `scripts/goal-pictures.mjs` |
| A count at the top ("Ducklings 3 / 10") | `Count` in `src/notes.ts`, or `pill` for one you place yourself |
| A big word that pops up ("QUACK!") | `Shout` in `src/shout.ts` |
| Goals that stay done between visits | `GoalBook` in `src/goals.ts`; for now `main.ts` makes one for the pool only |
| Ducklings, and ducks of any other colour | `duckling` and `tinted` in `src/tinted.ts` |
| The duck bobbing and tilting on the water | `Float` in `src/float.ts` |
| Splashes | `Drops` in `src/drops.ts` |
| Turning the shortest way, and random scenery that's the same every time | `angleTo` and `sceneRandom` in `src/sums.ts` |
| Colours and cartoon shading | `PALETTE`, `celMaterial` and `flatMaterial` in `src/style.ts` |

The garden's `src/gardenHud.ts` shows the goal note, the count and the big word working together. Water, scenery and camera are each level's own.
