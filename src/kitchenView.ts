/**
 * Drawing the kitchen, rough version (?level=kitchen): plain shapes for the sink, the counter and what's on them,
 * the duck, the camera, the to-do note and the controls. The rules live in src/kitchen.ts, the water is drawn in
 * src/kitchenWater.ts and src/kitchenLake.ts, and the floor and the back door in src/kitchenFloorView.ts;
 * the scales, bubbles, shelf and tray in src/kitchenToysView.ts.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { FollowCam } from "./camera";
import { Duck } from "./duck";
import { Float } from "./float";
import { GamepadInput, TouchStick } from "./input";
import { KitchenLevel, ROOM, type GoalName, type ToyKind } from "./kitchen";
import { FLOOR } from "./kitchenFloor";
import { buildFloor } from "./kitchenFloorView";
import { LakeWater } from "./kitchenLake";
import { buildToys, makeTray } from "./kitchenToysView";
import { SHELF } from "./kitchenToys";
import { KitchenWater } from "./kitchenWater";
import { goalLines } from "./pipesHud";
import { celMaterial, flatMaterial, makeSun, sunDirection, type PaletteKey } from "./style";
import { Whiteout } from "./whiteout";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Camera, from what it looks at (Blender axes, units): behind the sink end, so the river runs away into the picture. */
const CAMERA = {
  offset: [-3.6, -10.6, 9.6] as const, zEase: 0.35,
  /** Down on the floor it swings round to look towards the back door, higher and further off, easing over about this long (s). */
  floor: [-9.8, -12, 15.6] as const, swing: 0.5,
  /** ...but never further left than this (x), so the counter's end can't hide a duck beside it. */
  floorMinX: 29.8,
  /** Falling, it lets the duck drop this far below the middle before following. */
  fallLag: 1.2,
  /** Flung up, it lets the duck get this far above the middle, or for a moment this far. */
  riseLag: 1.4, mostRise: 2.2,
  /** The finale: from the garden, looking back at the flap, this long (s) after the duck goes through. */
  garden: [71, -11.5, 4.6] as const, gardenAfter: 0.12,
};
/** Where the sun's shadows are centred, for each part (Blender axes). */
const LIT = { counter: [13, 0, 4], floor: [44, -4, 0], garden: [66, -4, 0] } as const;
/** How deep the duck sits in the water, as in the bath. */
const SINK = 0.06;

export interface KitchenHooks { level: KitchenLevel }

export function setupKitchen(scene: THREE.Scene, renderer: THREE.WebGLRenderer, b: ToThree, params: URLSearchParams, fov: number): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: KitchenHooks } {
  const zoom = Number(params.get("zoom")) || 1;
  const above = b(...CAMERA.offset).multiplyScalar(zoom), floorOffset = b(...CAMERA.floor).multiplyScalar(zoom), offset = above.clone();
  const level = new KitchenLevel(new THREE.Vector2(-offset.x, offset.z));
  const s = level.sim;
  const sun = makeSun(26, b(...LIT.counter), 60);
  scene.add(sun, sun.target);
  const { magnets, toys, wet, floor, extras } = buildRoom(scene, b, level);
  const waterOptions = { ripples: params.get("water") !== "flat", sync: params.has("test") };
  const water = new KitchenWater(level, scene, renderer, b, waterOptions), lake = new LakeWater(level, scene, renderer, b, waterOptions);
  const tap = buildTap(scene, b);

  // Up from the pipe ride: the picture fades in from the ride's white light
  const light = params.get("from") === "pipes" ? new Whiteout(scene, 1) : undefined;

  // The burst: a column of water shooting up through the plughole, and the ring where the duck splashes down
  const foamPaint = flatMaterial("bubble");
  const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.5, 1, 20), flatMaterial("water"));
  const jetTop = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), foamPaint);
  scene.add(jet, jetTop);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.75, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0, depthWrite: false }));
  scene.add(ring);
  let ringFor = Infinity;

  const duck = new Duck(0.5);
  scene.add(duck.object);
  const fl = new Float();

  const restart = () => { level.restart(); water.clear(); lake.clear(); fl.reset(); follow.snap(s.pos); focusZ = level.level; down = 0; ringFor = Infinity; };
  const hud = new KitchenHud(level, restart);
  addEventListener("keydown", (e) => { if (e.code === "KeyR" || (level.finished && e.code === "Enter")) restart(); else level.keyDown(e.code); });
  addEventListener("keyup", (e) => s.keyUp(e.code));
  const touch = new TouchStick(document.body, () => level.squeak());
  const pad = new GamepadInput(() => (level.finished ? restart() : level.squeak()));
  addEventListener("blur", () => { s.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.squeak(); });
  const hint = document.getElementById("hint");
  if (hint) Object.assign(hint.style, { background: "rgba(255,248,236,0.88)", color: "#6b5546", padding: "5px 11px", borderRadius: "8px", fontSize: "13px" });
  if (hint) hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to paddle · Tap to squeak, and to hop when you're out of the sink"
    : "Arrow keys or WASD to paddle · Space to squeak, and to hop when you're out of the sink · R to start again";

  const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.1, 200);
  const follow = new FollowCam(s.pos);
  let focusZ = level.level;
  /** 0..1: how far the camera has swung round to its view of the floor. */
  let down = 0;
  const placeCamera = (dt: number) => {
    const part = level.mode === "out" ? "garden" : level.onFloor ? "floor" : "counter";
    sun.target.position.copy(b(LIT[part][0], LIT[part][1], LIT[part][2]));
    sun.position.copy(sun.target.position).addScaledVector(sunDirection(), 60);
    if (level.mode === "out" && level.modeFor >= CAMERA.gardenAfter) {
      cam.position.copy(b(CAMERA.garden[0], CAMERA.garden[1], CAMERA.garden[2]));
      cam.lookAt(b(Math.min(s.pos.x, FLOOR.maxX + 7), FLOOR.flap.y, 1.2));
      return;
    }
    follow.update(dt, s.pos, s.vel, s.surfing ? 1.6 : 1);
    // Up and down with the water and the counter, but not with every hop
    const flying = level.mode === "air" || level.mode === "burst";
    const goal = flying ? THREE.MathUtils.clamp(focusZ, level.z - CAMERA.riseLag, level.z + CAMERA.fallLag) : level.z;
    focusZ += (goal - focusZ) * (1 - Math.exp(-dt / CAMERA.zEase));
    if (flying) focusZ = Math.max(focusZ, level.z - CAMERA.mostRise);
    down += ((level.onFloor ? 1 : 0) - down) * (1 - Math.exp(-dt / CAMERA.swing));
    floorOffset.x = -THREE.MathUtils.clamp(follow.focus.x - CAMERA.floorMinX, 1, -CAMERA.floor[0]) * zoom;
    offset.lerpVectors(above, floorOffset, down);
    s.face(new THREE.Vector2(-offset.x, offset.z)); // (so up on the stick stays up on screen)
    const target = b(follow.focus.x, follow.focus.y, ROOM.counterZ + focusZ);
    cam.position.copy(target).add(offset);
    cam.lookAt(target);
  };

  const rollQ = new THREE.Quaternion();
  let lastBump = 0, lastSqueak = 0, riding = 0;
  const update = (dt: number) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    s.setStick(stick.x, stick.y);
    level.step(dt);
    if (light?.show) light.show -= Math.min(dt, 0.05) / 0.6; // (the first frames can be slow: still fade, don't cut)
    const { t, squeak, paddle, heading, bump, turnRate, stillFor } = s;
    const afloat = level.mode === "water", out = level.mode === "out", flying = level.mode === "air" || level.mode === "burst" || (out && level.z > FLOOR.gardenZ);
    const skimming = level.skimming, onLake = (afloat && level.onFloor) || skimming, sledging = level.mode === "tray";
    riding += ((s.surfing ? 1 : 0) - riding) * (1 - Math.exp(-dt / 0.2));
    const through = s.vel.clone().sub(s.flow), speed = through.length();
    fl.ride(afloat ? level.waves.hull(s.pos.x, s.pos.y, heading) : { height: 0, slopeX: 0, slopeY: 0 }, heading, (onLake ? lake : water).underHull);
    fl.update(dt, afloat ? through : new THREE.Vector2(), heading, bump, squeak, s.isStill);
    const input = afloat || skimming ? {
      pos: s.pos, vel: through, heading, heaveVel: fl.heaveVel, bump: bump > lastBump + 1e-6 ? bump : 0, squeak: squeak > lastSqueak + 1e-6,
      runUp: skimming ? 1 : Math.max(s.runUp, riding),
    } : null;
    water.update(dt, input && !onLake ? { ...input, tap: { x: ROOM.tap.x, y: ROOM.tap.y, level: level.tapLevel, t } } : null);
    lake.update(dt, onLake ? input : null);
    if (dt > 0) { lastBump = bump; lastSqueak = squeak; }

    const sq = squeak > 0 ? Math.sin(squeak * Math.PI) : 0;
    const alive = 1 - 0.85 * THREE.MathUtils.smoothstep(stillFor, 0.1, 0.4);
    const wobble = bump * Math.sin((1 - bump) * Math.PI * 3);
    duck.object.visible = level.mode !== "burst";
    duck.object.rotation.set(0, 0, 0);
    duck.setPose({
      turn: THREE.MathUtils.radToDeg(heading),
      squash: 1 - 0.18 * sq * (flying ? -0.6 : 1) + 0.03 * alive * Math.sin(t * 2.1) - 0.2 * wobble, // stretches as it hops
      beak_open: 26 * sq + (flying ? 14 : 0),
      eyes: flying && (level.vz > 5 || level.vz < -5 || out) ? "wide" : s.surfing || sledging || sq > 0.3 ? "happy" : "open",
      head_pitch: -10 * sq + Math.sin(t * 1.3) * 3 * alive,
      tail_lift: 12 * sq + paddle * 10 * Math.sin(t * 14) + (s.surfing ? 15 : 0),
      lean: afloat ? Math.min(5, speed * 2.5) + 4 * s.runUp + 6 * riding + fl.pitch + fl.wavePitch : 0,
      wing_flap: sledging && level.modeFor > 0.5 ? 40 + 15 * Math.sin(t * 16) : flying ? 45 + 20 * Math.sin(t * 25) : s.surfing ? 25 + 10 * Math.sin(t * 12) : 22 * sq,
    });
    duck.object.position.copy(b(s.pos.x, s.pos.y, ROOM.counterZ + level.z + (afloat ? fl.height - SINK : sledging ? (skimming ? 0.36 : 0.12) : 0)));
    const roll = afloat ? -THREE.MathUtils.clamp(turnRate * speed * 0.05, -0.18, 0.18) + Math.sin(t * 1.7) * 0.04 * alive + THREE.MathUtils.degToRad(fl.waveRoll) : 0;
    duck.object.quaternion.premultiply(rollQ.setFromAxisAngle(b(Math.cos(heading), Math.sin(heading), 0), roll));

    // The floating things sit on the water where there is some, and on the counter where there isn't
    level.toys.forEach((toy, i) => {
      const { x, y } = toy.pos, mesh = toys[i], held = toy.kind === "sponge" && level.plugged, round = toy.kind === "lemon" || toy.kind === "orange" || toy.kind === "ball";
      const w = level.waterAt(x, y);
      const z = held ? level.level - 0.35 : w !== null && toy.z - w < 0.05 ? w + level.wavesAt(x).heightAt(x, y) : toy.z + (round ? toy.r - 0.12 : 0.3); // (sat on the ground, not in it)
      mesh.visible = !toy.away;
      if (toy.kind === "tray" && toy.held) {
        // Sat on the shelf, or under the duck
        mesh.position.copy(b(x, y, ROOM.counterZ + toy.z + (skimming ? 0.3 : 0.06)));
        mesh.rotation.y = sledging ? heading : 0;
        return;
      }
      mesh.position.copy(b(x, y, ROOM.counterZ + (toy.kind === "tray" ? z - (w === null ? 0.24 : -0.2) : z)));
      if (round) mesh.rotation.z -= toy.vel.x * dt * 0.8;
      else mesh.rotation.y += dt * (0.12 + 0.3 * toy.vel.y);
    });
    for (const [goal, m] of magnets) { m.visible = !level.done.has(goal); m.rotation.y += dt * 1.5; }
    wet.update();
    extras.update(dt);
    tap.update(level, t);

    // The burst
    const sinceStart = level.sinceBurst;
    const up = level.mode === "burst" ? THREE.MathUtils.smoothstep(sinceStart, 0.2, 0.7) * 0.7 : Math.max(0, 1 - Math.max(0, sinceStart - 1.1) / 1.4) * Math.min(1, 0.4 + (sinceStart - 0.7) * 3);
    const top = level.level + 3.2 * up;
    jet.visible = jetTop.visible = up > 0.02;
    const base = level.level - 0.3, wob = 1 + 0.08 * Math.sin(t * 31);
    jet.scale.set(wob, Math.max(0.01, top - base), wob);
    jet.position.copy(b(ROOM.hole.x, ROOM.hole.y, ROOM.counterZ + (top + base) / 2));
    jetTop.scale.set(1.05 * wob, 0.4, 1.05 * wob);
    jetTop.position.copy(b(ROOM.hole.x, ROOM.hole.y, ROOM.counterZ + top));
    if (level.splashed > 0.3) { ringFor = 0; ring.position.copy(b(s.pos.x, s.pos.y, ROOM.counterZ + level.z + 0.06)); }
    ringFor += dt;
    ring.scale.setScalar(0.6 + 3 * ringFor);
    (ring.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 * (1 - ringFor / 0.7));

    hud.update();
    placeCamera(dt);
    floor.update(dt, cam.position);
  };
  placeCamera(0);
  return { camera: cam, update, hooks: { level } };
}

/** The sink, counter, cupboards, wall and window, and the things on the counter. */
function buildRoom(scene: THREE.Scene, b: ToThree, level: KitchenLevel) {
  const mats = new Map<string, THREE.Material>();
  const C = (k: PaletteKey) => mats.get("c" + k) ?? mats.set("c" + k, celMaterial(k)).get("c" + k)!;
  const F = (k: PaletteKey) => mats.get("f" + k) ?? mats.set("f" + k, flatMaterial(k)).get("f" + k)!;
  const top = ROOM.counterZ, { sinkMinX: x0, sinkMaxX: x1, edgeX: x2, minY: y0, maxY: y1 } = ROOM;
  /** A box between two corners (Blender axes, heights from the floor). */
  const box = (lo: [number, number, number], hi: [number, number, number], mat: THREE.Material, radius = 0, shadow = true) => {
    const [w, d, h] = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    const m = new THREE.Mesh(radius ? new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2, d / 2, h / 2) * 0.99) : new THREE.BoxGeometry(w, h, d), mat);
    m.position.copy(b((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2));
    m.castShadow = shadow;
    m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  // The floor and the back door, and the back wall with a tiled strip and a window over the sink
  const floor = buildFloor({ scene, b, C, F, box }, level);
  box([-26, 4, 0], [FLOOR.maxX + 0.6, 5, 26], F("wall"), 0, false);
  box([-9.5, 3.9, top], [x2 + 0.4, 4.05, top + 4.4], F("grout"), 0, false);
  for (let i = 0; i < 19; i++) for (let j = 0; j < 2; j++) box([-9.4 + i * 2.1, 3.8, top + 0.1 + j * 2.15], [-7.4 + i * 2.1, 4, top + 2.15 + j * 2.15], F("tile"), 0, false);
  box([-4.6, 3.75, top + 5.4], [5.6, 4.1, top + 13], F("frame"), 0, false);
  box([-4, 3.7, top + 6], [5, 4.1, top + 12.4], F("sky"), 0, false);
  box([0.3, 3.65, top + 6], [0.7, 4.1, top + 12.4], F("frame"), 0, false);
  // Counter top round the sink, with a lip along the front and the back; the far edge is open
  const t = 0.5;
  box([-9.5, y0 - 0.6, top - t], [x0, 4, top], F("counter"));
  box([x1, y0, top - t], [x2, y1, top], F("counter"));
  box([x0, y0 - 0.6, top - t], [x2, y0, top + 0.42], C("counter"), 0.1);
  box([x0, y1, top - t], [x2, 4, top + 0.42], C("counter"), 0.1);
  // The sink: walls and floor inside, a pale rim
  const deep = top - ROOM.sinkDepth;
  box([x0 - 0.3, y0, deep - 0.2], [x1 + 0.3, y1, deep], F("tubIn"));
  box([x0 - 0.3, y0 - 0.3, deep], [x0, y1 + 0.3, top + 0.42], C("tub"), 0.1);
  box([x1, y0, deep], [x1 + 0.3, y1, top + 0.02], C("tub"));
  box([x0, y0 - 0.05, deep], [x1, y0, top], F("tubIn"), 0, false);
  box([x0, y1, deep], [x1, y1 + 0.05, top], F("tubIn"), 0, false);
  // Cupboards below
  box([-9.3, y0 - 0.3, 0.8], [x2 - 0.5, y0 - 0.1, top - t], F("cabinet"));
  box([x2 - 0.7, y0 - 0.2, 0.8], [x2 - 0.5, 4, top - t], F("cabinet"));
  for (let x = -9; x < x2 - 4; x += 4.8) {
    box([x + 0.2, y0 - 0.42, 1.2], [x + 4.6, y0 - 0.28, top - t - 0.4], F("cabinet"), 0);
    box([x + 2, y0 - 0.6, top - 1.9], [x + 2.8, y0 - 0.4, top - 1.7], C("frame"), 0.08);
  }
  const extras = buildToys({ scene, b, C, F, box }, level);
  // Jars, with lids
  const jarColours = ["jamJar", "flourJar", "teaJar"] as const;
  ROOM.jars.forEach((j, i) => {
    const h = j.top - 0.4;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(j.r, j.r, h, 40), C(jarColours[i]));
    body.position.copy(b(j.x, j.y, top + h / 2));
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(j.r * 1.04, j.r * 1.04, 0.4, 40), C("frame"));
    lid.position.copy(b(j.x, j.y, top + h + 0.2));
    for (const m of [body, lid]) { m.castShadow = true; scene.add(m); }
  });
  const br = ROOM.board;
  box([br.minX, br.minY, top], [br.maxX, br.maxY, top + br.top], F("boardWood"), 0.15);

  // Wet patches: the counter where the flood has been, and the board's lapped-at edges
  const patch = (lo: [number, number], hi: [number, number], z: number) => box([lo[0], lo[1], z], [hi[0], hi[1], z + 0.012], F("counterWet"), 0, false);
  const counterWet = patch([x1 + 0.3, y0], [x2, y1], top);
  const boardWet = patch([br.minX + 0.1, br.minY], [br.maxX - 0.1, br.maxY - 0.1], top + br.top);
  const dry = patch([br.minX + 0.9, br.minY], [br.maxX - 0.9, br.maxY - 0.9], top + br.top + 0.004);
  dry.material = F("boardWood");
  const wet = { update: () => { 
    const from = x1 + 0.3, long = level.wetTo - from;
    counterWet.visible = level.wetFor > 0 && long > 0;
    counterWet.scale.x = Math.max(0.01, long / (x2 - from));
    counterWet.position.x = from + long / 2;
    boardWet.visible = dry.visible = level.wetFor > 0 && level.wetTo > br.minX;
  } };

  const m2 = FLOOR.magnet;
  const magnets: [GoalName, THREE.Mesh][] = [
    ["magnet", makeMagnet("Q", "#E8796B", b(ROOM.magnet.x, ROOM.magnet.y, top + br.top + 0.6))],
    ["bounce", makeMagnet("U", "#5E8CCB", b(m2.x, m2.y, FLOOR.bed.top + m2.above))],
    ["shelf", makeMagnet("A", "#6FA86B", b(SHELF.magnet.x, SHELF.magnet.y, top + SHELF.top + 0.7))],
  ];
  for (const [, m] of magnets) scene.add(m);

  const toys = level.toys.map((toy) => { const m = makeToy(toy.kind, toy.r, C); scene.add(m); return m; });
  return { magnets, toys, wet, floor, extras };
}

/** A fridge magnet: a letter on a square. */
function makeMagnet(letter: string, colour: string, at: THREE.Vector3) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d")!;
  g.fillStyle = colour; g.fillRect(0, 0, 128, 128);
  g.fillStyle = "#FFF8EC"; g.font = "900 104px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(letter, 64, 66);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const magnet = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.9, 0.25, 3, 0.08), new THREE.MeshBasicMaterial({ map: tex }));
  magnet.position.copy(at);
  magnet.castShadow = true;
  return magnet;
}

/** A floating thing, its origin at the waterline. */
function makeToy(kind: ToyKind, r: number, C: (k: PaletteKey) => THREE.Material): THREE.Object3D {
  if (kind === "tray") return makeTray(C);
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0) => { const m = new THREE.Mesh(geo, mat); m.position.y = y; m.castShadow = true; g.add(m); return m; };
  if (kind === "sponge") {
    add(new RoundedBoxGeometry(r * 2.1, 0.45, r * 1.5, 3, 0.12), C("sponge"), 0.1);
    add(new RoundedBoxGeometry(r * 2.1, 0.16, r * 1.5, 3, 0.07), C("spongePad"), 0.4);
  } else if (kind === "bowl" || kind === "cup" || kind === "dogBowl") {
    const deep = kind !== "cup";
    const side = deep ? [[0.45, -0.3], [0.8, -0.1], [1, 0.4], [0.92, 0.4], [0.75, 0.14], [0, 0.12]] : [[0.7, -0.4], [0.9, -0.2], [1, 0.6], [0.88, 0.6], [0.8, 0.14], [0, 0.12]];
    const m = add(new THREE.LatheGeometry(side.map(([x, y]) => new THREE.Vector2(x * r, y)), 36), C(kind === "dogBowl" ? "coldTap" : kind));
    (m.material as THREE.Material).side = THREE.DoubleSide;
    if (kind === "dogBowl") add(new THREE.CylinderGeometry(r * 0.85, r * 0.85, 0.05, 32), C("boardWood"), 0.24); // his breakfast
    if (!deep) { const h = add(new THREE.TorusGeometry(0.22, 0.07, 10, 24), C("cup"), 0.15); h.position.x = r + 0.1; }
  } else {
    const m = add(new THREE.SphereGeometry(r, 28, 18), C(kind === "ball" ? "hotTap" : kind), 0.12);
    if (kind === "lemon") m.scale.x = 1.25;
  }
  return g;
}

/** The mixer tap on the back rim, its stream and its lever. */
function buildTap(scene: THREE.Scene, b: ToThree) {
  const chrome = celMaterial("chrome"), top = ROOM.counterZ, { x, y } = ROOM.tap, back = ROOM.maxY + 0.25, high = top + 3.2;
  const pipe = new THREE.CatmullRomCurve3([b(x, back, top), b(x, back, high - 0.8), b(x, back - 0.5, high), b(x, y + 0.5, high), b(x, y, high - 0.5), b(x, y, high - 0.9)]);
  const spout = new THREE.Mesh(new THREE.TubeGeometry(pipe, 48, 0.2, 16), chrome);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.45, 0.7, 24), chrome);
  foot.position.copy(b(x, back, top + 0.6));
  const lever = new THREE.Group();
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.9, 6, 12), chrome), knob = new THREE.Mesh(new THREE.SphereGeometry(0.22, 20, 12), celMaterial("coldTap"));
  arm.rotation.z = Math.PI / 2;
  arm.position.x = 0.5;
  knob.position.x = 1.05;
  lever.add(arm, knob);
  lever.position.copy(b(x + 0.2, back - 0.1, top + 0.95));
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.2, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: "#E4F6FA", transparent: true, opacity: 0.85, depthWrite: false }));
  for (const m of [spout, foot, arm, knob]) m.castShadow = true;
  scene.add(spout, foot, lever, stream);
  let turned = 0;
  return {
    update(level: KitchenLevel, t: number) {
      turned += ((level.tapOn ? 1 : 0) - turned) * 0.2;
      lever.rotation.z = 0.7 * turned;
      const mouth = high - 0.9, surface = top + level.level, l = level.tapLevel;
      const fall = Math.max(0.01, (mouth - surface) * Math.min(1, l * 2));
      stream.visible = l > 0.01;
      stream.scale.set((0.4 + 0.6 * l) * (1 + 0.06 * Math.sin(t * 27)), fall, 0.4 + 0.6 * l);
      stream.position.copy(b(x, y, mouth - fall / 2));
    },
  };
}

/** The to-do note, and the card at the end of the rough version. */
class KitchenHud {
  private readonly note = document.createElement("div");
  private readonly card = document.createElement("div");
  private text = "";

  constructor(private readonly level: KitchenLevel, again: () => void) {
    const paper = { position: "fixed", background: "rgba(255,248,236,0.92)", color: "#6b5546", borderRadius: "10px", userSelect: "none" };
    this.note.id = "todo";
    Object.assign(this.note.style, paper, { top: "12px", left: "12px", padding: "8px 12px", font: "600 13px/1.45 system-ui, sans-serif", whiteSpace: "pre", pointerEvents: "none" });
    this.card.id = "finale";
    Object.assign(this.card.style, paper, { left: "50%", top: "50%", transform: "translate(-50%, -50%)", padding: "18px 26px", font: "600 15px/1.6 system-ui, sans-serif", textAlign: "center", display: "none" });
    const title = document.createElement("div"), body = document.createElement("div"), button = document.createElement("button");
    title.textContent = "Out into the garden!";
    title.style.font = "700 22px/1.4 system-ui, sans-serif";
    body.textContent = "You flooded the whole kitchen.";
    button.id = "play-again";
    button.textContent = "Play again";
    Object.assign(button.style, { marginTop: "12px", padding: "8px 22px", border: "none", borderRadius: "20px", background: "#F2C94C", color: "#5a4636", font: "700 16px system-ui, sans-serif", cursor: "pointer" });
    // (pointerdown, so the click doesn't also squeak)
    button.addEventListener("pointerdown", (e) => { e.stopPropagation(); again(); });
    const ride = document.createElement("button");
    ride.id = "ride-again";
    ride.textContent = "Ride the pipes again";
    Object.assign(ride.style, { display: "block", margin: "10px auto 0", border: "none", background: "none", color: "#6b5546", textDecoration: "underline", font: "600 14px system-ui, sans-serif", cursor: "pointer" });
    ride.addEventListener("pointerdown", (e) => { e.stopPropagation(); location.search = "?level=pipes"; });
    this.card.append(title, body, button, ride);
    document.body.append(this.note, this.card);
  }

  update() {
    const text = "Things to do\n" + goalLines(this.level.goals());
    if (text !== this.text) this.note.textContent = this.text = text;
    this.card.style.display = this.level.finished ? "block" : "none";
  }
}
