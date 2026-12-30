/**
 * First playable: the rubber duck floating in the bathroom tub.
 *   index.html               the bathroom, playable
 *   index.html?view=poses    model sheet, for comparing against the Blender render
 *   index.html?foam=mix      soap foam look: mix (default: puffs + popping bubbles), suds, puffs, bubbles, balls (the old look) or none
 *   index.html?zoom=3        camera pulled back (3x as far) to see the whole room
 *   index.html?view=cast     the NPC line-up beside the duck (src/cast.ts); add &focus=dad for a close-up
 *   index.html?cast&zoom=3   the bathroom with the NPCs standing around the tub, watching the duck
 *   index.html?view=walks    the walkers going round in circles (more NPC views in src/cast.ts)
 *   index.html?water=flat    water without the ripple simulation (slow GPUs, long play tests)
 *   index.html?fps           frame timer in the corner (checking speed on a phone or tablet)
 *   index.html?level=pipes   level 2: ride the pipes from the plughole, down the long pipe and up the spiral to the kitchen sink (src/pipes.ts)
 *   index.html?level=kitchen the kitchen, rough version: burst up into the sink, flood the counter and the floor (src/kitchen.ts)
 *   index.html?level=garden  level 4, rough version: ride the stream down the garden to the pond, gathering ducklings (src/garden.ts)
 *   index.html?level=slide   level 5, rough version: the water slide in the park, with loops, jumps and a pool (src/slide.ts)
 *   index.html?level=pool    level 6, rough version: the swimming pool, whose plugs start whirlpool games (src/pool.ts)
 */
import * as THREE from "three";
import { Duck, loadDuckModel } from "./duck";
import { loadPipesArt } from "./pipesArt";
import { buildBathroom, ROOM, TUB_WATER } from "./bathroom";
import { flatMaterial, makeSun } from "./style";
import { DuckSim, EDGE_PAD } from "./sim";
import { CAMERA_DISTANCE, FollowCam } from "./camera";
import { Float } from "./float";
import { shownSwell, Water } from "./water";
import { GamepadInput, TouchStick } from "./input";
import { loadCast, Npc, type CastName } from "./cast";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Foam } from "./foam";
import { FOAM_LOOKS, foamOptions, makeFoamView, type FoamLook, type FoamView } from "./foamView";
import { Waves } from "./waves";
import { FrameTimer } from "./fps";
import { Tap } from "./tap";
import { TapView } from "./tapView";
import { setupPipes, type PipesHooks } from "./pipesView";
import { setupKitchen, type KitchenHooks } from "./kitchenView";
import { setupGarden, type GardenHooks } from "./gardenView";
import { setupPool, type PoolHooks } from "./poolView";
import { setupSlide, type SlideHooks } from "./slideView";
import { WHIRL, Whirlpool } from "./whirlpool";
import { WhirlView } from "./whirlView";
import { ROW } from "./bathDucks";
import { BathDucksView } from "./bathDucksView";
import { HomecomingView } from "./homecomingView";
import { LEVELS, levelFrom, levelSearch } from "./levels";
import { FingerHint } from "./fingerHint";
import { GoalBook } from "./goals";
import { LevelMenu } from "./levelMenu";
import { PlayClock } from "./playClock";
import { POOL_GOALS } from "./poolGoals";
import { bathScene, Ears, gardenScene, kitchenScene, pipesScene, poolScene, slideScene, type Scene } from "./heard";
import { soundtrack, type Taped } from "./sound";
import { addSound } from "./soundButton";
import { sceneRandom } from "./sums";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? levelFrom(params);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: params.has("shot") });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color("#F0E2CF");

/** Blender coordinates (Z up, Y into the room) to three.js (Y up). */
const b = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

await loadDuckModel(import.meta.env.BASE_URL + "models/duck.glb");
const showCast = view === "cast" || view === "faces" || view === "walks" || params.has("cast");
if (showCast) await loadCast(import.meta.env.BASE_URL + "models/npcs/", import.meta.env.BASE_URL + "draco/");
if (view === "pipes") await loadPipesArt(import.meta.env.BASE_URL + "models/pipes.glb", import.meta.env.BASE_URL + "draco/");
const drawnFaces = params.get("face") !== "modelled"; // drawn-on faces by default; ?face=modelled shows the modelled ones

let camera: THREE.Camera;
let update: (dt: number) => void = () => {};
let sim: DuckSim | undefined;
let follow: FollowCam | undefined;
let duckModel: Duck | undefined;
let float: Float | undefined;
let foam: Foam | undefined;
let foamDraw: FoamView | undefined;

/** Draw a frame (the foam may need to prepare its textures first, once per drawn frame rather than per update). */
function draw() {
  foamDraw?.beforeRender?.();
  renderer.render(scene, camera);
}
let water: Water | undefined;
/** Surfing: extra forward lean (degrees), and how much further ahead the camera may look (x the usual cap). */
const SURF_LEAN = 6;
const SURF_REACH = 1.6;
/** Out of the water's reach. */
const ELSEWHERE = new THREE.Vector2(1000, 1000);
/** Every NPC in the scene; each is animated once per frame. */
const npcs: Npc[] = [];
/** &anim=twos holds each drawing for two frames at 24 fps (12 a second), like stop-motion. */
const animStep = params.get("anim") === "twos" ? 1 / 12 : 0;
/** The level menu, on the playable levels only (not the model sheets and line-ups). The game stands still while it's open. */
const playable = LEVELS.some((level) => level.id === view);
/** The level's goals: only the swimming pool has them so far. */
const goals = view === "pool" ? new GoalBook(view, POOL_GOALS) : undefined;
const menu = playable ? new LevelMenu(view, goals) : undefined;
/** On a phone or tablet, a hand that shows how to play. */
const finger = playable && matchMedia("(pointer: coarse)").matches ? new FingerHint() : undefined;
/** How long the level is played, kept on this device. */
const clock = playable ? new PlayClock(view) : undefined;
if (clock) {
  for (const type of ["keydown", "pointerdown", "pointermove"]) addEventListener(type, () => clock.touched(), true);
  addEventListener("pagehide", () => clock.save());
}
/** The sound, on the playable levels, and what the last frame sounded like. */
const sound = playable ? addSound() : undefined;
const ears = new Ears();
const QUIET: Taped = { sounds: [], water: { loud: 0, bright: 0 } };
let heard = QUIET;
function tick(dt: number) {
  if (menu?.poll()) { clock?.touched(); finger?.notNeeded(); }
  if (menu?.open) heard = QUIET;
  else {
    clock?.step(dt);
    update(dt);
    finger?.update(dt);
    for (const npc of npcs) npc.update(dt);
    const now = dt > 0 ? heardNow() : undefined;
    heard = now ? { sounds: ears.listen(now, dt), water: now.water } : { ...heard, sounds: [] };
  }
  if (!params.has("test")) sound?.hear(heard.sounds, heard.water); // (test mode's time isn't real time)
}
/** This frame of the level being played, for the ears. */
function heardNow(): Scene | undefined {
  if (pipes) return pipesScene(pipes.level);
  if (kitchen) return kitchenScene(kitchen.level);
  if (garden) return gardenScene(garden.level);
  if (slide) return slideScene(slide.level);
  if (pool) return poolScene(pool.level);
  if (!sim) return undefined;
  const { squeak, bump, surfing, vel, flow } = sim, speed = Math.hypot(vel.x - flow.x, vel.y - flow.y);
  return bathScene({ squeak, bump, surfing, speed }, tap?.level ?? 0, whirl?.level ?? 0, whirl?.gulped ?? -1, !!won?.level.landed.length || !!home?.level.happened.some((h) => h.what === "splash"));
}
let waves: Waves | undefined;
let tap: Tap | undefined;
let pipes: PipesHooks | undefined;
let kitchen: KitchenHooks | undefined;
let garden: GardenHooks | undefined;
let slide: SlideHooks | undefined;
let pool: PoolHooks | undefined;
let whirl: Whirlpool | undefined;
let home: HomecomingView | undefined;
let won: BathDucksView | undefined;

if (view === "poses") {
  camera = setupPoseSheet();
} else if (view === "cast") {
  camera = setupCastLineup();
} else if (view === "faces") {
  camera = setupFaceCompare();
} else if (view === "walks") {
  camera = setupWalks();
} else if (view === "pipes") {
  const p = setupPipes(scene, renderer, b, params);
  pipes = p.hooks;
  update = p.update;
  camera = p.camera;
} else if (view === "kitchen") {
  const k = setupKitchen(scene, renderer, b, params, blenderFov(38));
  kitchen = k.hooks;
  update = k.update;
  camera = k.camera;
} else if (view === "garden") {
  const g = setupGarden(scene, b, params, blenderFov(38));
  garden = g.hooks;
  update = g.update;
  camera = g.camera;
} else if (view === "slide") {
  const w = setupSlide(scene, b, params);
  slide = w.hooks;
  update = w.update;
  camera = w.camera;
} else if (view === "pool") {
  const p = setupPool(scene, b, params, blenderFov(38), goals!, () => menu?.showGoals());
  pool = p.hooks;
  update = p.update;
  camera = p.camera;
} else {
  camera = setupBath();
}

function setupPoseSheet(): THREE.Camera {
  scene.background = new THREE.Color("#F3E6D6");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), flatMaterial("studio"));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  scene.add(makeSun(14));

  const cols = [-6.6, -2.2, 2.2, 6.6];
  const rows: [number, Parameters<Duck["setPose"]>[0]][][] = [
    [
      [4.2, { turn: -90 }],
      [4.2, { turn: -40 }],
      [4.2, { turn: 0 }],
      [4.2, { turn: 90 }],
    ],
    [
      [-3.4, { turn: -30, head_pitch: -18, head_roll: 18, head_yaw: 10, tail_lift: 10 }],
      [-3.4, { turn: -50, squash: 0.82, eyes: "happy", wing_flap: 40, tail_lift: 25, head_pitch: -12, beak_open: 18 }],
      [-3.4, { turn: -15, head_pitch: 18, head_yaw: 38, lean: 6, wing_l: -8, wing_r: -8, eyes: "closed", tail_lift: -12 }],
      [-3.4, { turn: -35, squash: 1.2, eyes: "wide", wing_flap: 65, head_lift: 0.12, head_pitch: -8, tail_lift: 30, beak_open: 28 }],
    ],
  ];
  for (const row of rows) {
    row.forEach(([y, pose], i) => {
      const spot = new THREE.Mesh(new THREE.CylinderGeometry(1.25, 1.25, 0.02, 64), flatMaterial("spot"));
      spot.position.copy(b(cols[i], y, 0.01));
      spot.receiveShadow = true;
      scene.add(spot);
      const d = new Duck();
      d.setPose(pose);
      d.object.position.copy(b(cols[i], y, 0));
      scene.add(d.object);
    });
  }
  const elev = THREE.MathUtils.degToRad(34);
  const aspect = innerWidth / innerHeight;
  const h = 17 / 2;
  const cam = new THREE.OrthographicCamera(-h, h, h / aspect, -h / aspect, 0.1, 100);
  cam.position.copy(b(0, -30 * Math.cos(elev), 30 * Math.sin(elev) + 1));
  cam.lookAt(b(0, 0.6, 1.0));
  return cam;
}

/** Blender-style placement for an NPC: position in metres (Blender axes), turn in degrees (0 faces the front of the room). */
function placeNpc(name: CastName, x: number, y: number, turn = 0, drawn = drawnFaces): Npc {
  const npc = new Npc(name, drawn);
  npc.step = animStep;
  npc.object.position.copy(b(x * 10, y * 10, 0));
  npc.object.rotation.y = THREE.MathUtils.degToRad(turn);
  scene.add(npc.object);
  npcs.push(npc);
  return npc;
}

function setupCastLineup(): THREE.Camera {
  scene.background = new THREE.Color("#F3E6D6");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 120), flatMaterial("studio"));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  scene.add(makeSun(30, b(17, 0, 0), 60));

  // Left to right, smallest to tallest, in metres
  const duck = new Duck(0.5);
  duck.setPose({ turn: -70 });
  duck.object.position.copy(b(0, 0, 0));
  scene.add(duck.object);
  const spots: [CastName, number, number][] = [
    ["bubbles", 0.35, -15], ["duchess", 0.75, -15], ["biscuit", 1.6, -75], ["pip", 2.3, -10], ["grandma", 3.0, -10], ["dad", 3.75, -10],
  ];
  // &focus=<name>&solo shows that character alone, to turn round and inspect
  const focus = spots.find((s) => s[0] === params.get("focus"));
  const shown = focus && params.has("solo") ? [focus] : spots;
  if (shown !== spots) duck.object.visible = false;
  let focusHeight = 0;
  const clip = params.get("clip");
  for (const [name, x, turn] of shown) {
    const npc = placeNpc(name, x, 0, turn);
    if (clip) npc.play(clip, 0);
    if (name === focus?.[0]) focusHeight = new THREE.Box3().setFromObject(npc.object).max.y;
  }
  for (const x of [0, ...shown.map((s) => s[1])]) {
    const spot = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 0.02, 64), flatMaterial("spot"));
    spot.position.copy(b(x * 10, 0, 0.005));
    spot.receiveShadow = true;
    scene.add(spot);
  }

  // A slightly raised, nearly frontal view so heights compare at a glance.
  // &focus=<name> frames one character close up instead.
  const cam = new THREE.PerspectiveCamera(24, innerWidth / innerHeight, 1, 400);
  const target = focus ? b(focus[1] * 10, 0, Math.min(9, focusHeight * 0.55)) : b(19, 0, 7.5);
  const near = focus ? Math.max(0.45, Math.min(1, focusHeight / 16)) : 1; // frame small characters closer
  cam.position.copy(target).add(focus ? b(4, -48, 14).multiplyScalar(near) : b(5, -68, 22));
  cam.lookAt(target);
  addOrbit(cam, target);
  return cam;
}

/** Drag to turn the camera round the target, scroll or pinch to zoom, right-drag to pan (inspection views only). */
function addOrbit(cam: THREE.PerspectiveCamera, target: THREE.Vector3) {
  if (params.has("test")) return; // play tests need a fixed camera
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.02; // stay above the floor
  controls.minDistance = 4;
  controls.maxDistance = 200;
  controls.update();
  update = () => controls.update();
  const hint = document.getElementById("hint");
  if (hint) hint.textContent = "Drag to turn · Scroll to zoom · Right-drag to pan";
}

/** Two copies of one character side by side: modelled face (left) and drawn face (right). ?view=faces&who=dad */
function setupFaceCompare(): THREE.Camera {
  scene.background = new THREE.Color("#F3E6D6");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 120), flatMaterial("studio"));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  scene.add(makeSun(20, b(0, 0, 0), 60));
  const who = (params.get("who") ?? "dad") as CastName;
  for (const [x, drawn] of [[-5, false], [5, true]] as const) {
    placeNpc(who, x / 10, 0, 0, drawn);
    const spot = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 0.02, 64), flatMaterial("spot"));
    spot.position.copy(b(x, 0, 0.005));
    spot.receiveShadow = true;
    scene.add(spot);
  }
  const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 400);
  const target = b(0, 0, 10);
  cam.position.copy(target).add(b(0, -58, 6));
  cam.lookAt(target);
  addOrbit(cam, target);
  return cam;
}

/**
 * The walkers going round in circles at the speed their walk cycle was made for, so feet that slide
 * show up. ?view=walks (&anim=twos to compare held drawings).
 */
function setupWalks(): THREE.Camera {
  scene.background = new THREE.Color("#F3E6D6");
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(300, 200), flatMaterial("studio"));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  scene.add(makeSun(40, b(0, 0, 0), 80));
  // Circle centres and radii in metres; walkers go anticlockwise seen from above
  const rings: [CastName, number, number, number][] = [["biscuit", -2.4, 0.4, 0.8], ["pip", -0.8, 0.2, 0.7], ["grandma", 0.8, 0.2, 0.7], ["dad", 2.4, 0.4, 0.9]];
  const walkers = rings.map(([name, cx, cy, r]) => {
    const npc = placeNpc(name, cx, cy);
    npc.play("walk", 0);
    const spot = new THREE.Mesh(new THREE.RingGeometry(r * 10 - 0.05, r * 10 + 0.05, 96).rotateX(-Math.PI / 2), flatMaterial("spot"));
    spot.position.copy(b(cx * 10, cy * 10, 0.01));
    scene.add(spot);
    return { npc, centre: b(cx * 10, cy * 10, 0), r: r * 10, angle: -Math.PI / 2 };
  });
  update = (dt) => {
    for (const w of walkers) {
      w.angle += (w.npc.walkSpeed / w.r) * dt;
      // Blender (cos, sin) on the ground -> three (x, -z); facing along the circle
      w.npc.object.position.copy(w.centre).add(b(Math.cos(w.angle) * w.r, Math.sin(w.angle) * w.r, 0));
      w.npc.object.rotation.y = w.angle + Math.PI;
    }
  };
  const cam = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 600);
  const target = b(0, 0.3, 4);
  cam.position.copy(target).add(b(0, -95, 42));
  cam.lookAt(target);
  return cam;
}

function setupBath(): THREE.Camera {
  buildBathroom(scene, b);
  if (showCast) {
    // The family around the tub (metres from the tub's centre; the room's front is -y)
    // They all watch the duck, and look up with a start when it squeaks
    placeNpc("dad", -1.2, -0.55, 114);
    placeNpc("pip", -0.3, -0.75, 158);
    placeNpc("grandma", -1.0, -1.8, 151);
    placeNpc("biscuit", 1.0, -0.85, -130);
    placeNpc("duchess", 1.65, -0.15, -95);
  }
  // Shadows over the whole floor; the sun sits well back so the tall walls and props all fall inside
  scene.add(makeSun(22, b((ROOM.left + ROOM.right) / 2, (ROOM.front + ROOM.back) / 2, 0), 60));
  const w = (water = new Water(renderer, b, TUB_WATER.z, params.get("water") !== "flat", params.has("test")));
  scene.add(w.mesh);

  const duck = (duckModel = new Duck(0.5));
  scene.add(duck.object);

  // Fixed three-quarter angle (the original wide shot's direction), brought closer and aimed at the duck
  const cam = new THREE.PerspectiveCamera(blenderFov(38), innerWidth / innerHeight, 0.1, 100);
  const camOffset = b(6.8, -5.6, 7.6).sub(b(-0.4, 3.1, 0.9)).multiplyScalar(CAMERA_DISTANCE * (Number(params.get("zoom")) || 1));
  const camTarget = new THREE.Vector3();
  const placeCamera = (focus: THREE.Vector2) => {
    camTarget.copy(b(focus.x, focus.y, TUB_WATER.z));
    cam.position.copy(camTarget).add(camOffset);
    cam.lookAt(camTarget);
  };

  // Floating controller: paddle with arrows/WASD, squeak with space or a tap
  const s = (sim = new DuckSim(TUB_WATER, new THREE.Vector2(-camOffset.x, camOffset.z), new THREE.Vector2(1.0, -0.3), -40));
  const f = (follow = new FollowCam(s.pos));
  placeCamera(f.focus);
  addEventListener("keydown", (e) => s.keyDown(e.code));
  addEventListener("keyup", (e) => s.keyUp(e.code));
  // Touch: drag anywhere to paddle, tap to squeak. Gamepad: left stick / d-pad, A squeaks. Mouse: click squeaks.
  const touch = new TouchStick(document.body, () => s.squeakNow());
  const pad = new GamepadInput(() => s.squeakNow());
  addEventListener("blur", () => { s.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") s.squeakNow(); });
  if (matchMedia("(pointer: coarse)").matches) {
    const hint = document.getElementById("hint");
    if (hint) hint.textContent = "Drag to paddle · Tap to squeak";
  }

  // Soap foam: drifts, clumps and merges, and gets pushed out of the duck's way. ?foam= picks the look.
  const look = (FOAM_LOOKS as readonly string[]).includes(params.get("foam") ?? "") ? params.get("foam") as FoamLook : "mix";
  // Big waves: the water the duck (and the foam) float and drift on
  const wv = (waves = new Waves(TUB_WATER));
  // The tap: bump a handle at the tap end to turn it on, and its current carries things down the tub
  const tp = (tap = new Tap(TUB_WATER));
  const tapView = new TapView(scene, b, tp, TUB_WATER.z, (x, y) => shownSwell(wv.heightAt(x, y), x, y));
  // The plug: bump the far end by its chain to pull it, and the water swirls round the plug hole for a while
  const wp = (whirl = new Whirlpool(TUB_WATER));
  const whirlView = new WhirlView(scene, b, wp, TUB_WATER.z, (x, y) => shownSwell(wv.heightAt(x, y), x, y));
  /** All the water's flow at (x, y): the big waves, the tap's current and the whirlpool. */
  const flowAt = (x: number, y: number) => {
    const f = wv.flowAt(x, y), c = tp.flowAt(x, y), sw = wp.flowAt(x, y);
    return { flowX: f.flowX + c.x + sw.x, flowY: f.flowY + c.y + sw.y };
  };
  const fm = (foam = new Foam(TUB_WATER, 7, s.pos, undefined, foamOptions(look)));
  const foamView = (foamDraw = makeFoamView(look, { scene, renderer, b, foam: fm, z: TUB_WATER.z, rise: (x, y) => shownSwell(wv.heightAt(x, y), x, y) }));
  foamView.update();

  const fl = (float = new Float());
  // Home from the swimming pool: up through the plughole, with the ducklings after it
  const back = params.get("from") === "pool"
    ? (home = new HomecomingView(scene, b, TUB_WATER, TUB_WATER.z, wp, s.pos, (x, y) => shownSwell(wv.heightAt(x, y), x, y), (x, y, height) => wv.splash(x, y, height, 0.8, 0.8)))
    : undefined;
  // The rubber ducks won for goals; new ones drop in, once the ducklings are home. &ducks=all shows every one
  const toys = (won = new BathDucksView(scene, b, TUB_WATER, TUB_WATER.z, (x, y) => shownSwell(wv.heightAt(x, y), x, y), back && 6, params.get("ducks") === "all"));
  if (back) { s.heading = back.level.duck.turn; f.snap(new THREE.Vector2(wp.x, wp.y)); }

  const rollAxis = new THREE.Vector3();
  const rollQ = new THREE.Quaternion();
  let lastBump = 0, lastSqueak = 0, flushed = false;
  const duckScale = duck.object.scale.clone();
  /** 0..1, eases in while surfing: leans the duck down the face and lets the camera look further ahead. */
  let riding = 0;
  update = (dt) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    s.setStick(stick.x, stick.y);
    const here = wv.sample(s.pos.x, s.pos.y), current = tp.flowAt(s.pos.x, s.pos.y), swirl = wp.flowAt(s.pos.x, s.pos.y);
    back?.update(dt, s.pos, flowAt);
    const arriving = back?.level.arriving ? back.level.duck : undefined;
    toys.update(dt, [...(arriving ? [] : [{ x: s.pos.x, y: s.pos.y, size: ROW.duck }]), ...(back?.level.ducklings ?? []).filter((k) => k.state === "afloat").map(({ x, y }) => ({ x, y, size: ROW.duckling }))], flowAt);
    if (arriving) s.t += dt; // (the water, the tap and the whirlpool run on its clock)
    s.step(arriving ? 0 : dt, {
      ...here, flowX: here.flowX + current.x + swirl.x, flowY: here.flowY + current.y + swirl.y,
      waveFlowX: here.flowX, waveFlowY: here.flowY, swirlX: swirl.x, swirlY: swirl.y, spin: wp.spinAt(s.pos.x, s.pos.y),
    });
    if (s.hit) { tp.bumped(s.hit.axis, s.hit.away, s.hit.along, s.hit.strength); wp.bumped(s.hit.axis, s.hit.away, s.hit.along, s.hit.strength); }
    tp.step(dt, flowAt);
    wp.step(dt, flowAt);
    if (wp.watchDuck(dt, s.pos.x, s.pos.y)) s.squeakNow();
    tapView.update(s.t);
    whirlView.update(s.t);
    fm.step(dt, arriving ? undefined : { x: s.pos.x, y: s.pos.y, vx: s.vel.x, vy: s.vel.y }, flowAt);
    foamView.update();
    const { t, squeak, paddle, heading, bump, turnRate, stillFor } = s;
    riding += ((s.surfing ? 1 : 0) - riding) * (1 - Math.exp(-dt / 0.2));
    // When the duck stops pushing its run-up's bow wave, that water rolls on ahead as a big wave
    if (s.release > 0) wv.launch(s.pos.x, s.pos.y, s.releaseHeading, s.release);
    wv.update(dt);
    const under = wv.hull(s.pos.x, s.pos.y, heading);
    fl.ride({ ...under, height: shownSwell(under.height, s.pos.x, s.pos.y) }, heading, w.underHull);
    // Leaning, wake and nose-bob follow the duck's own paddling, not the water carrying it
    const through = s.vel.clone().sub(s.flow);
    const speed = through.length();
    const sq = squeak > 0 ? Math.sin(squeak * Math.PI) : 0;
    // Frozen: idle fidgets fade out so the duck looks like an ordinary bath toy
    const alive = 1 - 0.85 * THREE.MathUtils.smoothstep(stillFor, 0.1, 0.4);
    // Bumping a side: a quick squash-and-wobble
    const wobble = bump * Math.sin((1 - bump) * Math.PI * 3);
    fl.update(dt, through, heading, bump, squeak, s.isStill);
    w.update(t, dt, {
      pos: arriving ? ELSEWHERE : s.pos, vel: through, // (no duck on the water while it's still on its way)
      heading, heaveVel: fl.heaveVel,
      bump: bump > lastBump + 1e-6 ? bump : 0, squeak: squeak > lastSqueak + 1e-6, runUp: Math.max(s.runUp, riding), // spray at the beak while surfing
      tap: { x: tp.spoutX, y: tp.spoutY, level: tp.level, t },
    });
    if (squeak > lastSqueak + 1e-6) for (const npc of npcs) npc.play("notice", 0.15);
    w.showSwell(wv);
    if (dt > 0) { lastBump = bump; lastSqueak = squeak; } // like Float, only real frames count
    duck.object.rotation.set(0, 0, 0); // clear last frame's roll; setPose sets the turn
    duck.setPose({
      turn: THREE.MathUtils.radToDeg(heading),
      squash: 1 - 0.18 * sq + 0.03 * alive * Math.sin(t * 2.1) - 0.12 * wobble,
      beak_open: 26 * sq,
      eyes: sq > 0.3 ? "happy" : "open",
      head_pitch: -10 * sq + Math.sin(t * 1.3) * 3 * alive,
      tail_lift: 12 * sq + paddle * 10 * Math.sin(t * 14),
      lean: Math.min(5, speed * 2.5) + 4 * s.runUp + SURF_LEAN * riding + fl.pitch + fl.wavePitch, // leans in harder on a run-up
      wing_flap: 22 * sq,
    });
    duck.object.position.copy(b(s.pos.x, s.pos.y, TUB_WATER.z - 0.06 + fl.height));
    duck.object.visible = arriving?.state !== "waiting";
    if (arriving) {
      // Out of the plughole and over the water, turning a somersault on the way
      duck.object.position.copy(b(arriving.x, arriving.y, TUB_WATER.z - 0.06 + arriving.z));
      duck.object.rotateZ(-2 * Math.PI * THREE.MathUtils.clamp((back!.level.t - arriving.starts) / back!.level.flight, 0, 1));
    }
    if (wp.gulped >= 0) {
      // Gulped: squashed thin and pulled down the plughole, spinning, then on into the pipes
      const g = Math.min(1, wp.gulped / WHIRL.gulpTime), e = g * g;
      duck.object.position.lerp(b(wp.x, wp.y, TUB_WATER.z - 0.06), Math.min(1, g * 2)).add(b(0, 0, -0.9 * e));
      duck.object.scale.set(duckScale.x * (1 - 0.5 * e), duckScale.y * (1 - 0.7 * e), duckScale.z * (1 - 0.5 * e));
      duck.object.rotateY(g * 14);
      if (g >= 1 && !flushed) {
        flushed = true;
        location.search = levelSearch(location.search, "pipes");
      }
    }
    for (const npc of npcs) npc.lookAt(duck.object.position);
    // Lean into turns (more at speed), plus a gentle rock while alive
    const roll = -THREE.MathUtils.clamp(turnRate * speed * 0.05, -0.18, 0.18) + Math.sin(t * 1.7) * 0.04 * alive + THREE.MathUtils.degToRad(fl.waveRoll);
    rollAxis.copy(b(Math.cos(heading), Math.sin(heading), 0));
    duck.object.quaternion.premultiply(rollQ.setFromAxisAngle(rollAxis, roll)); // after setPose's turn
    f.update(dt, arriving ? new THREE.Vector2(arriving.x, arriving.y) : s.pos, s.vel, 1 + (SURF_REACH - 1) * riding);
    placeCamera(f.focus);
  };
  return cam;
}

/** Vertical FOV for a Blender lens (36 mm sensor, fitted to the wider side). */
function blenderFov(lens: number, aspect = innerWidth / innerHeight): number {
  const half = 18 / lens;
  return THREE.MathUtils.radToDeg(2 * Math.atan(aspect >= 1 ? half / aspect : half));
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  const aspect = innerWidth / innerHeight;
  if (camera instanceof THREE.PerspectiveCamera) {
    camera.aspect = aspect;
    if (!pipes && !slide) camera.fov = blenderFov(38, aspect);
    camera.updateProjectionMatrix();
  } else if (camera instanceof THREE.OrthographicCamera) {
    camera.top = camera.right / aspect;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
  }
}
addEventListener("resize", resize);

if (params.has("test")) {
  // Test mode: time only moves when a play test calls __game.step(), on a fixed 60 Hz timestep,
  // so every run sees exactly the same frames however slow the machine is.
  const FIXED_DT = 1 / 60;
  let frame = 0;
  const game = {
    view,
    get frame() { return frame; },
    /**
     * Advance n fixed frames (or one frame of a given length) and render the last one (unless `drawFrame` is false).
     * Waits for the GPU to finish the frame: otherwise a test can queue frames faster than software
     * WebGL draws them, and the backlog (minutes on a CI runner) stalls the browser for the next test.
     */
    step(n = 1, dt = FIXED_DT, drawFrame = true) {
      for (let i = 0; i < n; i++) { tick(dt); frame++; }
      if (drawFrame) {
        draw();
        renderer.getContext().finish();
      }
      return game.state();
    },
    /** Advance n frames, grabbing the picture every `every` frames as a JPEG data URL (for play test videos). */
    film(n: number, every = 2) {
      const shots: string[] = [], tape: Taped[] = [];
      for (let i = 1; i <= n; i++) {
        tick(FIXED_DT); frame++;
        tape.push(heard);
        if (i % every === 0) {
          draw();
          shots.push(renderer.domElement.toDataURL("image/jpeg", 0.85));
        }
      }
      draw();
      return { state: game.state(), shots, tape };
    },
    /** What the last frame sounded like: the sounds that started, and how the water runs. */
    get heard() { return heard; },
    /** The soundtrack of filmed frames, as a WAV data URL. */
    async soundtrack(tape: Taped[]) {
      const wav = await soundtrack(tape, sceneRandom(5)), reader = new FileReader();
      return new Promise<string>((done) => { reader.onload = () => done(reader.result as string); reader.readAsDataURL(new Blob([wav as BlobPart], { type: "audio/wav" })); });
    },
    state() {
      if (pipes) return { ...pipes.level.state(), frame };
      if (kitchen) return { ...kitchen.level.state(), frame };
      if (garden) return { ...garden.level.state(), frame };
      if (slide) return { ...slide.level.state(), frame };
      if (pool) return { ...pool.level.state(), frame };
      if (!sim) return { frame };
      return {
        ...sim.state(), frame, pitch: float?.pitch ?? 0, height: float?.height ?? 0,
        wave: float?.waveHeight ?? 0, wavePitch: float?.wavePitch ?? 0, waveRoll: float?.waveRoll ?? 0,
        ripple: { ...(float?.ripple ?? { height: 0, along: 0, side: 0 }) },
        ...(won?.level.ducks.length ? { won: won.level.ducks.map((k) => ({ id: k.id, x: k.x, y: k.y, state: k.state })) } : {}),
        ...(home ? { arriving: home.level.arriving, ducklings: home.level.ducklings.map((k) => ({ x: k.x, y: k.y, state: k.state })) } : {}),
      };
    },
    /** The tap: on or off, how fully it runs, its handles and how many bubbles are drifting. Pass `toggle` to turn it. */
    tap(toggle = false) {
      if (!tap) return null;
      if (toggle) { tap.toggle(); update(0); }
      return { on: tap.on, level: tap.level, spoutX: tap.spoutX, bubbles: tap.bubbles.length, bubbleMaxX: Math.max(-Infinity, ...tap.bubbles.map((p) => p.x)) };
    },
    /** The plug and whirlpool: plug out or in, seconds left, how hard it swirls, where. Pass `tug` to pull the plug (`full`: already swirling hard). */
    whirl(tug = false, full = false) {
      if (!whirl) return null;
      if (tug) { whirl.tug(); if (full) whirl.level = 1; update(0); }
      return { plugOut: whirl.plugOut, out: whirl.out, level: whirl.level, x: whirl.x, y: whirl.y, motes: whirl.motes.length, eyeFor: whirl.eyeFor, gulped: whirl.gulped };
    },
    /** The tap's current at (x, y) (units/s). */
    currentAt(x: number, y: number) { return tap?.flowAt(x, y) ?? { x: 0, y: 0 }; },
    /** Tallest big wave anywhere in the tub (units; 0 = calm). */
    wavePeak() { return waves?.peak() ?? 0; },
    /** Big wave height at (x, y) (units). */
    waveAt(x: number, y: number) { return waves?.heightAt(x, y) ?? 0; },
    /** Raise a hump of water `height` units tall at (x, y), stretched `along` units at `angleDeg` (for tests). */
    splash(x: number, y: number, height: number, along?: number, across?: number, angleDeg = 0) {
      waves?.splash(x, y, height, along, across, THREE.MathUtils.degToRad(angleDeg));
      update(0);
      return game.step(0);
    },
    /** Largest wave height anywhere in the tub (simulation units; 0 = flat calm). */
    waterPeak() { return water?.peak() ?? 0; },
    teleport(x: number, y: number, headingDeg?: number) {
      sim?.teleport(x, y, headingDeg);
      if (sim) follow?.snap(sim.pos);
      float?.reset();
      water?.reset();
      waves?.reset();
      tap?.reset();
      whirl?.reset();
      update(0);
      return game.step(0);
    },
    /** The soap foam: counts, total area, clumps and how close it is to the duck (see FoamState). */
    foam() {
      return foam ? { ...foam.state(sim?.pos), drawn: foamDraw?.drawn() ?? 0, puffs: foam.puffs.map((p) => ({ x: p.x, y: p.y, r: p.r, bubbly: p.bubbly })) } : null;
    },
    /** Which way the drawn duck's beak points, in degrees (Blender xy), to check it matches the sim. */
    modelHeading() {
      if (!duckModel) return null;
      duckModel.object.updateMatrixWorld();
      const x = new THREE.Vector3().setFromMatrixColumn(duckModel.object.matrixWorld, 0);
      return THREE.MathUtils.radToDeg(Math.atan2(-x.z, x.x));
    },
    /** Follow camera state, plus where the duck is on screen (-1..1 each way, 0 = centre). */
    camera() {
      if (!follow || !sim) return null;
      camera.updateMatrixWorld();
      const p = b(sim.pos.x, sim.pos.y, TUB_WATER.z).project(camera);
      return { ...follow.state(), duckScreenX: p.x, duckScreenY: p.y };
    },
    /** The NPCs: which clip each is playing, where its head is turned (degrees) and where it stands (Blender units). */
    npcs() {
      return npcs.map((n) => ({
        name: n.name, clip: n.clip, clips: n.clipNames, walkSpeed: n.walkSpeed,
        yaw: THREE.MathUtils.radToDeg(n.look.yaw), pitch: THREE.MathUtils.radToDeg(n.look.pitch), headTurn: n.headTurn,
        x: n.object.position.x, y: -n.object.position.z, turn: THREE.MathUtils.radToDeg(n.object.rotation.y),
      }));
    },
    /** Level 2 (?level=pipes): put the duck in a pipe, start a surge, and which camera shows. */
    pipes: {
      place(pipe: string, s: number, angle = 0, speed?: number) { pipes?.level.place(pipe, s, angle, speed); update(0); return game.step(0); },
      surge(pipe: string, height?: number, at = 0) { pipes?.level.surge(pipe, height, at); },
      camera() { return pipes?.camera() ?? null; },
      /** How deep under the pipes' water the camera is (units; negative = in the air). */
      cameraUnderWater() { return pipes?.cameraUnderWater() ?? null; },
      /** How deep in the pipes' water the duck sits (units; negative = floating above it). */
      duckUnderWater() { return pipes?.duckUnderWater() ?? null; },
      /** The water's clock (s) and foam. */
      water() { return pipes?.water() ?? null; },
      ripplePeak() { return pipes?.ripplePeak() ?? null; },
      /** How far the kitchen's light has filled the picture at the top of the spiral (0..1). */
      whiteout() { return pipes?.whiteout() ?? null; },
      /** The long pipe: pieces drawn, and its lost buttons. */
      wind() { return pipes?.wind() ?? null; },
      /** Count `n` of the long pipe's buttons as caught already (to film the last one). */
      caught(n: number) { if (pipes) pipes.level.wind.caught = n; },
    },
    /** The kitchen (?level=kitchen): put the duck or a floating thing somewhere, turn the tap, or set how full it is. */
    kitchen: {
      place(x: number, y: number, headingDeg?: number, z?: number) { kitchen?.level.place(x, y, headingDeg, z); return game.step(0); },
      placeToy(kind: string, x: number, y: number) { kitchen?.level.toys.find((o) => o.kind === kind)?.pos.set(x, y); return game.step(0); },
      forward() { const f = kitchen?.level.sim.forward; return f ? { x: f.x, y: f.y } : null; },
      turnTap() { kitchen?.level.turnTap(); return game.step(0); },
      setLevel(z: number) { if (kitchen) kitchen.level.level = z; return game.step(0); },
    },
    /** The garden (?level=garden): put the duck along the stream or on the pond, or count ducklings as found (to film the ending). */
    garden: {
      place(s: number, d = 0) { garden?.level.place(s, d); return game.step(0); },
      placeOnPond(x: number, y: number, headingDeg?: number) { garden?.level.placeOnPond(x, y, headingDeg); return game.step(0); },
      forward() { const f = garden?.level.sim.forward; return f ? { x: f.x, y: f.y } : null; },
      ducklings() { return garden?.level.ducklings.map((k) => ({ state: k.state, x: k.pos.x, y: k.pos.y, z: k.pos.z })) ?? []; },
      find(n: number) { garden?.level.ducklings.slice(0, n).forEach((k) => { k.state = "following"; }); return game.step(0); },
      /** The arrow keys that steer towards `d` units left of the stream's middle, a little way ahead. */
      keysToLane(d: number) {
        if (!garden) return [];
        const g = garden.level, p = g.course.toWorld(g.s + 4, d), f = g.sim.forward, dx = p.x - g.sim.pos.x, dy = p.y - g.sim.pos.y, l = Math.hypot(dx, dy);
        const x = (dx * f.y - dy * f.x) / l, y = (dx * f.x + dy * f.y) / l;
        return [...(x > 0.2 ? ["ArrowRight"] : x < -0.2 ? ["ArrowLeft"] : []), ...(y > 0.38 ? ["ArrowUp"] : y < -0.38 ? ["ArrowDown"] : [])];
      },
    },
    /** The water slide (?level=slide): put the duck somewhere on it, where its named pieces are, and a steer for the next thing to catch. */
    slide: {
      place(s: number, a = 0) { slide?.level.place(s, a); update(0); return game.step(0); },
      where(name: string) { return slide?.level.course.at[name] ?? null; },
      /** The keys a player after every bubble and ring would hold now, and whether they'd press Space. */
      play() {
        if (!slide) return { hold: [], press: false };
        const g = slide.level, next = [...g.things.bubbles, ...g.things.rings].filter((o) => o.s > g.s + 1).sort((p, q) => p.s - q.s)[0];
        const x = next ? 4 * (next.a - g.a) - 1.4 * g.av : 0, noodle = g.things.noodles.some((o) => o.s > g.s && o.s < g.s + 0.3 * g.v);
        return {
          hold: x > 0.5 ? ["ArrowRight"] : x < -0.5 ? ["ArrowLeft"] : [],
          press: (g.afloat && noodle) || (g.kind === "gap" && g.flipping < 0) || (g.kind === "pool" && g.vh < 0 && g.h < 1),
        };
      },
    },
    /** The swimming pool (?level=pool): put the duck somewhere, have toys already down the red plughole and the burp on its way, the ducklings already at the green plug, or all four chains off the giant one. `level` is the game itself, for the goals' pictures (scripts/goal-pictures.mjs). */
    pool: {
      get level() { return pool?.level; },
      place(x: number, y: number, headingDeg?: number) { pool?.level.place(x, y, headingDeg); update(0); return game.step(0); },
      feed(n: number) { pool?.level.stuff(n); return game.step(0); },
      unchain() { pool?.level.unchain(); return game.step(0); },
      settle() { pool?.level.round.settle(); return game.step(0); },
    },
    /** The level being played (for the goals' pictures), and where a spot in it is on the screen (pixels). */
    get level() { return (pipes ?? kitchen ?? garden ?? slide ?? pool)?.level; },
    onScreen(x: number, y: number, z: number) {
      camera.updateMatrixWorld();
      const p = b(x, y, z).project(camera);
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight };
    },
    bounds: TUB_WATER,
    /** Screen-up direction in Blender xy, and the gap kept from the tub sides. */
    get forward() { return sim ? { x: sim.forward.x, y: sim.forward.y } : null; },
    edgePad: EDGE_PAD,
  };
  (window as unknown as { __game: typeof game }).__game = game;
  game.step(0);
} else {
  const timer = new THREE.Timer();
  const frameTimer = params.has("fps") ? new FrameTimer(document.body, !!water?.ripples) : undefined;
  renderer.setAnimationLoop((now) => {
    timer.update(now);
    frameTimer?.frame(now);
    tick(timer.getDelta());
    draw();
  });
}
const startHint = document.getElementById("hint");
if (startHint?.textContent === "Loading…") startHint.textContent = "Arrow keys or WASD to paddle · Space to squeak";
(window as unknown as { __ready: boolean }).__ready = true;
