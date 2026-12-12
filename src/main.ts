/**
 * First playable: the rubber duck floating in the bathroom tub.
 *   index.html               the bathroom, playable
 *   index.html?view=poses    model sheet, for comparing against the Blender render
 */
import * as THREE from "three";
import { Duck, loadDuckModel } from "./duck";
import { buildBathroom, TUB_WATER } from "./bathroom";
import { celMaterial, flatMaterial, makeSun } from "./style";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "bath";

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

let camera: THREE.Camera;
let update: (dt: number, t: number) => void = () => {};

if (view === "poses") {
  camera = setupPoseSheet();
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

function setupBath(): THREE.Camera {
  buildBathroom(scene, b);
  scene.add(makeSun(10, b(0, 2, 0)));

  const duck = new Duck(0.5);
  scene.add(duck.object);

  // Simple floating controller: paddle with arrows/WASD, squeak with space
  const keys = new Set<string>();
  addEventListener("keydown", (e) => {
    keys.add(e.code);
    if (e.code === "Space") squeak = 1;
  });
  addEventListener("keyup", (e) => keys.delete(e.code));
  addEventListener("pointerdown", () => (squeak = 1));

  const pos = new THREE.Vector2(0.6, 4.4); // Blender x, y
  const vel = new THREE.Vector2();
  let heading = THREE.MathUtils.degToRad(-40);
  let squeak = 0;
  let paddle = 0;

  // Bubbles
  const bubbleMat = celMaterial("bubble");
  const rng = mulberry32(7);
  for (let i = 0; i < 16; i++) {
    const r = 0.07 + rng() * 0.1;
    const s = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), bubbleMat);
    s.scale.set(r, r * 0.75, r);
    s.position.copy(b(-2.3 + rng() * 4.6, 3.6 + rng() * 2.0, TUB_WATER.z + 0.03));
    s.castShadow = true;
    scene.add(s);
  }

  const cam = new THREE.PerspectiveCamera(blenderFov(38), innerWidth / innerHeight, 0.1, 100);
  const camOffset = b(6.8, -5.6, 7.6).sub(b(-0.4, 3.1, 0.9));
  const camTarget = b(-0.4, 3.1, 0.9);
  cam.position.copy(camTarget).add(camOffset);
  cam.lookAt(camTarget);

  update = (dt, t) => {
    // Input in screen terms: up = away from camera
    const ix = (keys.has("ArrowRight") || keys.has("KeyD") ? 1 : 0) - (keys.has("ArrowLeft") || keys.has("KeyA") ? 1 : 0);
    const iy = (keys.has("ArrowUp") || keys.has("KeyW") ? 1 : 0) - (keys.has("ArrowDown") || keys.has("KeyS") ? 1 : 0);
    const fwd = new THREE.Vector2(-camOffset.x, camOffset.z).normalize(); // Blender xy towards scene
    const right = new THREE.Vector2(fwd.y, -fwd.x);
    const wish = right.multiplyScalar(ix).add(fwd.clone().multiplyScalar(iy));
    if (wish.lengthSq() > 0) {
      wish.normalize();
      vel.addScaledVector(wish, 3.2 * dt);
      const target = Math.atan2(wish.y, wish.x);
      let d = target - heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      heading += d * Math.min(1, 6 * dt);
      paddle = Math.min(1, paddle + 4 * dt);
    } else {
      paddle = Math.max(0, paddle - 3 * dt);
    }
    vel.multiplyScalar(Math.exp(-1.6 * dt)); // water drag
    pos.addScaledVector(vel, dt);
    // Stay inside the tub, bouncing softly off the sides
    const pad = 0.45;
    for (const [axis, lo, hi] of [["x", TUB_WATER.minX + pad, TUB_WATER.maxX - pad], ["y", TUB_WATER.minY + pad, TUB_WATER.maxY - pad]] as const) {
      if (pos[axis] < lo) { pos[axis] = lo; vel[axis] = Math.abs(vel[axis]) * 0.4; }
      if (pos[axis] > hi) { pos[axis] = hi; vel[axis] = -Math.abs(vel[axis]) * 0.4; }
    }

    squeak = Math.max(0, squeak - dt * 2.5);
    const sq = squeak > 0 ? Math.sin(squeak * Math.PI) : 0;
    const bob = Math.sin(t * 2.1) * 0.02;
    const speed = vel.length();
    duck.setPose({
      turn: THREE.MathUtils.radToDeg(heading),
      squash: 1 - 0.18 * sq + 0.03 * Math.sin(t * 2.1),
      beak_open: 26 * sq,
      eyes: sq > 0.3 ? "happy" : "open",
      head_pitch: -10 * sq + Math.sin(t * 1.3) * 3,
      tail_lift: 12 * sq + paddle * 10 * Math.sin(t * 14),
      lean: Math.min(8, speed * 6),
      wing_flap: 22 * sq,
    });
    duck.object.position.copy(b(pos.x, pos.y, TUB_WATER.z - 0.06 + bob));
    duck.object.rotation.z = Math.sin(t * 1.7) * 0.04;
  };
  return cam;
}

/** Vertical FOV for a Blender lens (36 mm sensor, fitted to the wider side). */
function blenderFov(lens: number, aspect = innerWidth / innerHeight): number {
  const half = 18 / lens;
  return THREE.MathUtils.radToDeg(2 * Math.atan(aspect >= 1 ? half / aspect : half));
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  const aspect = innerWidth / innerHeight;
  if (camera instanceof THREE.PerspectiveCamera) {
    camera.aspect = aspect;
    camera.fov = blenderFov(38, aspect);
    camera.updateProjectionMatrix();
  } else if (camera instanceof THREE.OrthographicCamera) {
    camera.top = camera.right / aspect;
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
  }
}
addEventListener("resize", resize);

const timer = new THREE.Timer();
renderer.setAnimationLoop((now) => {
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 0.05);
  update(dt, timer.getElapsed());
  renderer.render(scene, camera);
});
(window as unknown as { __ready: boolean }).__ready = true;
