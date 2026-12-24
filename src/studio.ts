/**
 * The inspection views: plain studio scenes for looking at the characters, not part of the game.
 *   ?view=poses    the duck's model sheet
 *   ?view=cast     the NPC line-up beside the duck (&focus=<name> for a close-up, &solo, &clip=<name>)
 *   ?view=faces    one character's modelled and drawn faces side by side (&who=<name>)
 *   ?view=walks    the walkers going round in circles
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { CastName, Npc } from "./cast";
import { Duck } from "./duck";
import { flatMaterial, makeSun } from "./style";

/** What a studio view needs from the page: the scene to fill, and how to stand an NPC in it. */
export interface StudioContext {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  /** Blender coordinates to three.js. */
  b: (x: number, y: number, z: number) => THREE.Vector3;
  params: URLSearchParams;
  /** Position in metres (Blender axes), turn in degrees; `drawn` picks the drawn-on or modelled face. */
  placeNpc: (name: CastName, x: number, y: number, turn?: number, drawn?: boolean) => Npc;
}

export interface StudioView { camera: THREE.Camera; update: (dt: number) => void }

const VIEWS = { poses: setupPoseSheet, cast: setupCastLineup, faces: setupFaceCompare, walks: setupWalks };

export function isStudioView(view: string): view is keyof typeof VIEWS { return Object.keys(VIEWS).includes(view); }

/** Fill the scene with a studio view. */
export function setupStudio(view: keyof typeof VIEWS, ctx: StudioContext): StudioView { return VIEWS[view](ctx); }

/** For views where nothing but the NPCs moves. */
const still = () => {};

function setupPoseSheet({ scene, b }: StudioContext): StudioView {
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
  return { camera: cam, update: still };
}

function setupCastLineup(ctx: StudioContext): StudioView {
  const { scene, b, params, placeNpc } = ctx;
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
  return { camera: cam, update: addOrbit(ctx, cam, target) };
}

/** Drag to turn the camera round the target, scroll or pinch to zoom, right-drag to pan (inspection views only). */
function addOrbit({ renderer, params }: StudioContext, cam: THREE.PerspectiveCamera, target: THREE.Vector3): StudioView["update"] {
  if (params.has("test")) return still; // play tests need a fixed camera
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI / 2 - 0.02; // stay above the floor
  controls.minDistance = 4;
  controls.maxDistance = 200;
  controls.update();
  const hint = document.getElementById("hint");
  if (hint) hint.textContent = "Drag to turn · Scroll to zoom · Right-drag to pan";
  return () => controls.update();
}

/** Two copies of one character side by side: modelled face (left) and drawn face (right). ?view=faces&who=dad */
function setupFaceCompare(ctx: StudioContext): StudioView {
  const { scene, b, params, placeNpc } = ctx;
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
  return { camera: cam, update: addOrbit(ctx, cam, target) };
}

/**
 * The walkers going round in circles at the speed their walk cycle was made for, so feet that slide
 * show up. ?view=walks (&anim=twos to compare held drawings).
 */
function setupWalks({ scene, b, placeNpc }: StudioContext): StudioView {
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
  const update = (dt: number) => {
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
  return { camera: cam, update };
}
