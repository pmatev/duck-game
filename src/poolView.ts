/**
 * Drawing the swimming pool, rough version (?level=pool): the duck, the plugs, toys and bottles, the camera and the
 * controls. The rules live in src/pool.ts, the water and the poolside in src/poolScene.ts.
 */
import * as THREE from "three";
import { Duck } from "./duck";
import { tinted } from "./gardenView";
import { Bits } from "./gardenWater";
import type { GoalBook } from "./goals";
import { GamepadInput, TouchStick } from "./input";
import { onwardSearch } from "./levels";
import { BASIN, FLING, PoolLevel, RACK, SWIM, type ToyKind } from "./pool";
import { FINALE } from "./poolFinale";
import { PoolHud } from "./poolHud";
import { buildPool, PLUG_COLOURS } from "./poolScene";
import { loadChains, saveChains } from "./poolSave";
import { PLACES } from "./poolTrips";
import { striped } from "./slideView";
import { celMaterial, flatMaterial, makeSun, sunDirection } from "./style";
import { angleTo, sceneRandom } from "./sums";
import { Whiteout } from "./whiteout";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Camera, in units: always from the front of the pool, looking to the back. */
const CAMERA = {
  back: 21, up: 21, ahead: 1.5,
  /** The middle of the picture stays this far inside the pool. */
  roam: { x: 19, front: -10, back: 8 },
  /** On the slingshot: the ring and the bottles together, from this much further away. By the red plug it also steps back a little, and by the green one more. */
  lane: { x: (8 + RACK.x) / 2, y: 7, far: 1.3 }, feed: 1.1, round: 1.22,
  /** Down the blue plughole: all three fountains in the picture (the middle of it, and half its width). Out at one of them it follows the duck further. */
  pick: { x: 22, y: -7, half: 19.5, most: 2.6 }, trip: { x: 30, far: 1.15 },
  /** The finale: the whole pool in the picture (its middle, and half its width), and closer again as the duck goes down. */
  finale: { x: 0, y: -4.5, half: 27, most: 2.4, close: 1.15 },
  /** Dropping in from the slide, it looks from lower down, up at the end of the tube, for this many seconds. */
  start: { back: 27, up: 9, y: 15, z: 3.5, for: 0.9 },
  /** Seconds it takes to follow the duck, and to change between games. */
  ease: 0.28, change: 0.55,
  /** A tall screen (a phone held upright) sees less from side to side, so it steps back up to this much. */
  tall: 1.5,
};
const SINK = 0.1;

export interface PoolHooks {
  level: PoolLevel;
  goals: GoalBook;
  /** Where a spot in the pool is on the screen (pixels). */
  onScreen(x: number, y: number, z: number): { x: number; y: number };
}

/** A little sign that always faces the camera. */
function sign(text: string) {
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d")!;
  canvas.width = 256; canvas.height = 72;
  g.fillStyle = "#FFF8EC";
  g.beginPath(); g.roundRect(4, 4, 248, 64, 26); g.fill();
  g.fillStyle = "#6b5546";
  g.font = "700 34px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, 128, 38);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true }));
  s.scale.set(4.3, 1.2, 1);
  return s;
}

export function setupPool(scene: THREE.Scene, b: ToThree, params: URLSearchParams, fov: number, goals: GoalBook, showGoals: () => void): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: PoolHooks } {
  const zoom = Number(params.get("zoom")) || 1, level = new PoolLevel();
  // The chains that came off on an earlier visit are still off
  for (const name of loadChains()) level.loose.add(name);
  let kept = level.loose.size;
  scene.background = new THREE.Color("#BFE3F2");
  scene.fog = null;
  const sun = makeSun(34, new THREE.Vector3(), 80);
  sun.shadow.normalBias = 0.08;
  scene.add(sun, sun.target);
  const pool = buildPool(scene, b, level);
  const duck = new Duck(0.5), size = duck.object.scale.clone();
  scene.add(duck.object);

  // --- The plugs: a striped buoy floats over each, on a chain to the plug ---
  const solid = (geo: THREE.BufferGeometry, mat: THREE.Material) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; return m; };
  const buoys = level.plugs.map((p) => {
    const g = new THREE.Group(), k = p.name === "giant" ? 1.7 : 1, coat = striped([PLUG_COLOURS[p.name], "#FFF8EC"], "y", 5);
    const ball = solid(new THREE.SphereGeometry(0.85 * k, 28, 20), coat), handle = solid(new THREE.TorusGeometry(0.42 * k, 0.12 * k, 10, 24), celMaterial("chrome"));
    ball.position.y = 0.3 * k;
    handle.position.y = 1.35 * k;
    // (the plug hangs underneath, and shows once it's out)
    const plug = solid(new THREE.CylinderGeometry(p.name === "giant" ? 3.4 : 1.25, p.name === "giant" ? 2.8 : 1, 0.7 * k, 28), striped([PLUG_COLOURS[p.name]], "x", 1));
    plug.position.y = -1.1;
    plug.visible = false;
    g.add(ball, handle, plug);
    // (the giant one says how many chains still hold it)
    const labels = p.name !== "giant" ? [] : ["Pull me!", "1 chain", "2 chains", "3 chains", "4 chains"].map(sign);
    for (const l of labels) { l.position.y = 1.35 * k + 1.5; g.add(l); }
    scene.add(g);
    // Pulled out, it lies on the side at the back until the water has settled
    return { p, g, plug, labels, out: 0, side: new THREE.Vector3(p.name === "giant" ? 11 : p.x + 3, BASIN.y + 4, 1.9) };
  });

  // --- Toys ---
  const ballMats = [["#E8796B", "#FFF8EC", "#6FA8DC", "#FFF8EC", "#F2C14E", "#FFF8EC"], ["#A893D9", "#FFF8EC", "#7DB07A", "#FFF8EC"]].map((c) => striped(c, "x", c.length === 6 ? 6 : 8));
  const ringMats = [striped(["#E8556B", "#FFF8EC"], "x", 12), striped(["#4F9C9A", "#FFF8EC"], "x", 12)];
  const make: Record<ToyKind, (i: number) => THREE.Object3D> = {
    ball: (i) => { const m = solid(new THREE.SphereGeometry(1, 32, 20), ballMats[i % 2]); m.position.y = 0.55; m.rotation.x = 0.5; return m; },
    ring: (i) => { const m = solid(new THREE.TorusGeometry(0.75, 0.34, 14, 40).rotateX(Math.PI / 2), ringMats[i % 2]); m.position.y = 0.12; return m; },
    float: (i) => {
      const s = new THREE.Shape();
      s.moveTo(-0.62, -1).lineTo(0.62, -1).lineTo(0.62, 0.45).absarc(0, 0.45, 0.62, 0, Math.PI, false).lineTo(-0.62, -1);
      const m = solid(new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelSize: 0.08, bevelThickness: 0.08, curveSegments: 12 }).rotateX(-Math.PI / 2), celMaterial(i % 2 ? "sponge" : "pipShirt"));
      m.position.y = 0.05;
      return m;
    },
    flipflop: (i) => {
      const g = new THREE.Group(), sole = solid(new THREE.CapsuleGeometry(0.36, 0.7, 6, 18).rotateX(Math.PI / 2).scale(1, 0.32, 1), celMaterial(i % 2 ? "teal" : "hotTap")), strap = solid(new THREE.TorusGeometry(0.3, 0.06, 8, 20, Math.PI), celMaterial("petal"));
      sole.position.y = 0.1; strap.position.set(0, 0.16, 0.15);
      g.add(sole, strap);
      return g;
    },
  };
  const toys = level.toys.map((k, i) => { const g = new THREE.Group(); g.add(make[k.kind](i)); scene.add(g); return g; });

  // --- Bottles: shampoo, by the look of them ---
  const profile = [[0, 0], [0.42, 0], [0.5, 0.1], [0.5, 1.1], [0.36, 1.45], [0.2, 1.55], [0.2, 1.7]].map(([x, y]) => new THREE.Vector2(x, y));
  const bottleGeo = new THREE.LatheGeometry(profile, 24), capGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.35, 16), bandGeo = new THREE.CylinderGeometry(0.515, 0.515, 0.42, 24);
  const bottles = level.bottles.map((_, i) => {
    const g = new THREE.Group(), cap = solid(capGeo, celMaterial("hotTap")), band = solid(bandGeo, celMaterial((["coldTap", "sponge", "pipShirt"] as const)[i % 3]));
    cap.position.y = 1.85; band.position.y = 0.62;
    g.add(solid(bottleGeo, celMaterial("petal")), cap, band);
    scene.add(g);
    return { g, up: 1 };
  });

  // The way the slingshot would fling the duck: an arrow that grows as it winds up and turns green on target
  const arrow = new THREE.Group(), arrowMat = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, depthTest: false });
  const chevron = new THREE.Shape([[0, 0], [0.7, 0.8], [0, 1.6], [0.6, 1.6], [1.35, 0.8], [0.6, 0]].map(([x, y]) => new THREE.Vector2(x, y - 0.8)));
  for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(new THREE.ShapeGeometry(chevron).rotateX(-Math.PI / 2), arrowMat); m.position.x = 1.5 + 1.15 * i; m.renderOrder = 5; arrow.add(m); }
  scene.add(arrow);

  // The family, watching from the side
  const watchers = ([[-34, 13, 0.85, "hen"], [-34, 7, 0.4, "duckling"], [-34, 3.5, 0.4, "duckling"], [34, 9, 0.4, "duckling"], [34, 5.5, 0.4, "duckling"]] as const).map(([x, y, s, key]) => {
    const d = tinted(s, key);
    d.object.position.copy(b(x, y, 0.45));
    scene.add(d.object);
    return { d, x, y };
  });

  // The ducklings round the green plug, and the hen asleep on her lilo
  const little = level.round.list.map(() => { const d = tinted(0.3, "duckling"); scene.add(d.object); return { d }; });
  const small = little[0].d.object.scale.clone();
  const lilo = new THREE.Group(), hen = tinted(0.62, "hen"), zed = sign("Zzz…");
  const slab = new THREE.Shape(), [lx, ly, lr] = [2.7, 1.55, 0.6];
  slab.moveTo(-lx + lr, -ly).lineTo(lx - lr, -ly).absarc(lx - lr, -ly + lr, lr, -Math.PI / 2, 0, false).lineTo(lx, ly - lr).absarc(lx - lr, ly - lr, lr, 0, Math.PI / 2, false);
  slab.lineTo(-lx + lr, ly).absarc(-lx + lr, ly - lr, lr, Math.PI / 2, Math.PI, false).lineTo(-lx, -ly + lr).absarc(-lx + lr, -ly + lr, lr, Math.PI, 1.5 * Math.PI, false);
  const bed = solid(new THREE.ExtrudeGeometry(slab, { depth: 0.2, bevelSize: 0.14, bevelThickness: 0.12, curveSegments: 10 }).rotateX(-Math.PI / 2), striped(["#E8796B", "#FFF8EC"], "x", 9)), pillow = solid(new THREE.CapsuleGeometry(0.32, 2, 8, 18).rotateX(Math.PI / 2), celMaterial("petal"));
  pillow.position.set(2.3, 0.42, 0);
  hen.object.position.set(1.35, 0.26, 0);
  zed.position.set(1.6, 2.9, 0);
  zed.scale.multiplyScalar(0.7);
  lilo.add(bed, pillow, hen.object, zed);
  scene.add(lilo);

  const drops = new Bits(scene, b, new THREE.IcosahedronGeometry(1, 1), flatMaterial("bubble"), 420, SWIM.gravity, (k) => 1 - 0.7 * k);
  const rnd = sceneRandom(3);
  const burst = (x: number, y: number, z: number, count: number, wide: number, high: number, drop = 0.16) => {
    for (let i = 0; i < count; i++) {
      const a = rnd() * 6.283, v = wide * (0.3 + 0.7 * rnd());
      drops.add(x + 0.3 * Math.cos(a), y + 0.3 * Math.sin(a), z, v * Math.cos(a), v * Math.sin(a), high * (0.4 + 0.6 * rnd()), drop * (0.6 + 0.9 * rnd()), 0.5 + 0.06 * high);
    }
  };

  const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.5, 500);
  const eye = { x: 0, y: 6, far: 1, lane: 0, feed: 0, round: 0, pick: 0, trip: 0, finale: 0, start: 1, shake: 0 };
  const placeCamera = (dt: number) => {
    const k = CAMERA, ease = (secs: number) => (dt <= 0 ? 1 : 1 - Math.exp(-dt / secs)), { clamp, lerp } = THREE.MathUtils, { red, green } = level;
    // (only while the duck is over there: it may paddle off before the bottles are counted)
    const there = level.x > 0 && level.y > -3;
    eye.lane += ((there && (level.wind >= 0 || (level.free > 0 && level.x > level.yellow.x) || level.since >= 0) ? 1 : 0) - eye.lane) * ease(k.change);
    eye.feed += (((red.out > 0 || level.hiccup >= 0) && level.x < 4 ? 1 : 0) - eye.feed) * ease(k.change);
    eye.round += (green.out > 0 && !level.trip && level.x < 0 && level.y < 5 ? 1 - eye.round : -eye.round) * ease(k.change);
    // (with the plug out it keeps the plughole in the picture too)
    const phase = level.trip?.phase, out = phase === "fly" || phase === "there" || phase === "back";
    eye.pick += ((phase && !out ? 1 : 0) - eye.pick) * ease(k.change);
    eye.trip += ((out || level.diving ? 1 : 0) - eye.trip) * ease(k.change);
    const near = (at: number, to: "x" | "y") => lerp(lerp(at, red[to], 0.3 * eye.feed), green[to], 0.6 * eye.round), high = 0.7 * Math.max(0, level.h - 3); // (and looks up after a duck that flies high)
    eye.finale += ((level.finale ? 1 : 0) - eye.finale) * ease(k.change);
    const x = lerp(near(level.x, "x"), k.lane.x, eye.lane), y = lerp(near(level.y + k.ahead + high, "y"), k.lane.y, eye.lane);
    eye.x += (lerp(lerp(clamp(x, -k.roam.x, lerp(k.roam.x, k.trip.x, eye.trip)), k.pick.x, eye.pick), k.finale.x, eye.finale) - eye.x) * ease(k.ease);
    eye.y += (lerp(lerp(clamp(y, k.roam.front, k.roam.back), k.pick.y, eye.pick), k.finale.y, eye.finale) - eye.y) * ease(k.ease);
    eye.start = level.t < k.start.for ? 1 : eye.start * (dt <= 0 ? 0 : Math.exp(-dt / k.change));
    const tall = clamp(1.25 / cam.aspect, 1, k.tall), seen = Math.hypot(k.back, k.up) * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect;
    const whole = lerp(clamp(k.finale.half / seen, 1, k.finale.most), k.finale.close, THREE.MathUtils.smoothstep(level.gulped, -0.2, 1.2) * eye.finale);
    const far = zoom * lerp(lerp(tall * lerp(lerp(lerp(lerp(1, k.feed, eye.feed), k.round, eye.round), k.lane.far, eye.lane), k.trip.far, eye.trip), clamp(k.pick.half / seen, 1, k.pick.most), eye.pick), whole, eye.finale);
    eye.shake *= Math.exp(-6 * dt);
    const wobble = 0.35 * eye.shake * Math.sin(level.t * 50);
    const at = lerp(eye.y, k.start.y, eye.start);
    cam.position.copy(b(eye.x, at - lerp(k.back * far, k.start.back * tall, eye.start), lerp(k.up * far, k.start.up * tall, eye.start) + wobble));
    cam.lookAt(b(eye.x, at, k.start.z * eye.start + wobble));
    // The sun's shadows go along, in whole steps so their edges don't crawl
    sun.target.position.copy(b(Math.round(eye.x / 2) * 2, Math.round(eye.y / 2) * 2, 0));
    sun.position.copy(sun.target.position).addScaledVector(sunDirection(), 80);
  };

  // Down the giant plughole the light fills the picture, and the next page fades in from it: home, in the bath
  // (and out of the slide's plughole this page fades in from the light)
  const light = new Whiteout(scene, params.get("from") === "slide" ? 1 : 0);
  let left = false;
  // (Back in the browser may bring this page as it was: down the hole, all light)
  addEventListener("pageshow", (e) => { if (e.persisted && left) location.reload(); });
  const hud = new PoolHud(level, goals, showGoals);
  const restart = () => { level.restart(); drops.clear(); pool.clear(); placeCamera(0); };
  addEventListener("keydown", (e) => { if (e.code === "KeyR") restart(); else level.keyDown(e.code, e.repeat); });
  addEventListener("keyup", (e) => level.keyUp(e.code));
  const touch = new TouchStick(document.body, () => level.press());
  const pad = new GamepadInput(() => level.press());
  addEventListener("blur", () => { level.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.press(); });
  const hint = document.getElementById("hint");
  if (hint) {
    Object.assign(hint.style, { background: "rgba(255,248,236,0.88)", color: "#6b5546", padding: "5px 11px", borderRadius: "8px", fontSize: "13px" });
    hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to paddle · Tap to hop, or to let go" : "Arrow keys or WASD to paddle · Space to hop, or to let go · G for goals · R to start again";
  }

  const up = new THREE.Vector3(), tilt = new THREE.Quaternion(), tipped = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
  /** Tilt something floating at (x, y) to lie along the water. */
  const lie = (o: THREE.Object3D, x: number, y: number, how = 1) => {
    const e = 0.5, sx = (level.waterAt(x + e, y) - level.waterAt(x - e, y)) / (2 * e), sy = (level.waterAt(x, y + e) - level.waterAt(x, y - e)) / (2 * e);
    o.quaternion.premultiply(tilt.setFromUnitVectors(Y, up.copy(b(-sx * how, -sy * how, 1)).normalize()));
  };
  let wake = 0, lean = 0, fountain = 0, spout = 0, spoutAt = { x: 0, y: 0, z: 0 }, lastHeading = level.heading;
  const update = (dt: number) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    level.setStick(stick.x, stick.y);
    level.step(dt);
    const g = level, t = g.t, { red } = g;
    for (const { what, x, y, hard, z: high } of g.happened) {
      const z = high ?? g.waterAt(x, y);
      if (what === "splash") { burst(x, y, z, Math.round(10 + 34 * hard), 3 + 4 * hard, 4 + 7 * hard); if (high === undefined) pool.ripple(x, y, hard); }
      else if (what === "glug") { burst(x, y, z + 0.4, 12, 3, 8); pool.ripple(x, y, 0.35); }
      else if (what === "hiccup") { burst(x, y, z, 10, 3, 6); pool.ripple(x, y, 0.4); }
      else if (what === "burp") { if (!g.finale) fountain = 0.9; burst(x, y, 0.5, 90, 9, 20, 0.26); pool.ripple(x, y, 1); eye.shake = 1; }
      else if (what === "pop") { burst(x, y, 0.3, 30, 4, 13); pool.ripple(x, y, 0.6); }
      else if (what === "plug") { burst(x, y, 0.2, 26, 4, 10); pool.ripple(x, y, 0.8); }
      else if (what === "fling") { burst(x, y, z, 26, 6, 6); pool.ripple(x, y, 0.7); eye.shake = Math.max(eye.shake, 0.5 * hard); }
      else if (what === "knock" && hard > 0.15) burst(x, y, 0.4, Math.round(4 + 8 * hard), 4, 5, 0.12);
      else if (what === "bump") { burst(x, y, z, Math.round(6 + 24 * hard), 4, 6); if (high === undefined) pool.ripple(x, y, 0.3 + 0.5 * hard); if (hard > 0.5) eye.shake = Math.max(eye.shake, 0.6); }
      else if (what === "chain") { burst(x, y, 0.3, 40, 6, 9); pool.ripple(x, y, 0.9); }
      else if (what === "join") { burst(x, y, z + 0.3, 8, 3, 6, 0.12); pool.ripple(x, y, 0.3); }
      else if (what === "rumble") { eye.shake = 0.6; pool.ripple(x, y, 0.5); }
      else if (what === "spout") { spout = 0.8; spoutAt = { x, y, z: g.h }; pool.ripple(x, y, 0.8); eye.shake = 0.6; }
      else if (what === "dive") { burst(x, y, 0.2, 110, 10, 17, 0.26); pool.ripple(x, y, 1); eye.shake = 1; }
    }
    if (fountain > 0) { fountain -= dt; burst(red.x, red.y, 0.3, 7, 3.5, 22, 0.28); }
    if (spout > 0) { spout -= dt; burst(spoutAt.x, spoutAt.y, spoutAt.z, 6, 2, 19, 0.24); }
    // The fountain whose turn it is bubbles, and rumbles once it's picked
    if (g.trip && dt > 0 && (g.trip.phase === "pick" || g.trip.phase === "rumble")) {
      const p = PLACES[g.trip.at], loud = g.trip.phase === "rumble";
      if (rnd() < (loud ? 60 : 22) * dt) burst(p.fountain.x, p.fountain.y, p.name === "baby" ? p.z : 0.1, loud ? 5 : 3, 2, loud ? 9 : 6, 0.16);
    }

    // --- The duck ---
    const sq = g.squeak > 0 ? Math.sin(g.squeak * Math.PI) : 0, wobble = g.bump * Math.sin((1 - g.bump) * Math.PI * 3), flying = g.air, fast = g.skimming, riding = g.wind >= 0, away = !!g.trip && g.gulped < 0;
    duck.object.quaternion.identity();
    duck.setPose({
      turn: THREE.MathUtils.radToDeg(g.heading),
      squash: 1 - 0.18 * sq * (flying ? -0.7 : 1) + 0.03 * Math.sin(t * 2.1) - 0.16 * wobble,
      beak_open: 26 * sq + (flying && g.h > 2 ? 18 : 0) + (riding ? 10 * g.wind : 0),
      eyes: flying && g.h > 2 ? "wide" : sq > 0.3 || fast || riding ? "happy" : "open",
      head_pitch: -8 * sq + 3 * Math.sin(t * 1.3), tail_lift: 12 * sq + 10 * g.paddling * Math.sin(t * 14),
      lean: Math.min(9, 0.7 * g.speed) * (flying ? 0.3 : 1), wing_flap: flying ? 45 + 25 * Math.sin(t * 28) : riding ? 25 * g.wind * (1 + Math.sin(t * 24)) : fast ? 35 : 22 * sq,
    });
    const turned = angleTo(g.heading, lastHeading);
    lastHeading = g.heading;
    if (dt > 0) lean += (THREE.MathUtils.clamp(-(turned / dt) * g.speed * 0.022, -0.35, 0.35) - lean) * (1 - Math.exp(-8 * dt));
    duck.object.quaternion.premultiply(tilt.setFromAxisAngle(tipped.copy(b(Math.cos(g.heading), Math.sin(g.heading), 0)), lean));
    if (!flying && !away) lie(duck.object, g.x, g.y, 0.9);
    duck.object.position.copy(b(g.x, g.y, (flying || away ? g.h + (g.perched ? 0.03 * Math.sin(t * 2.1) : 0) : g.waterAt(g.x, g.y) + 0.03 * Math.sin(t * 2.1)) - SINK));
    duck.object.scale.copy(size);
    if (g.gulped >= 0) {
      // Down the plughole, spinning
      const k = Math.min(1, g.gulped / 0.4);
      duck.object.scale.multiplyScalar(Math.max(0.001, 1 - k));
      duck.object.rotateY(14 * k);
      duck.object.position.y -= 1.2 * k;
    }
    // Its wake: drops off the bow when it's fast, rings behind it as it goes
    if (!flying && !away && g.gulped < 0 && dt > 0) {
      wake += dt * g.speed;
      if (wake > (fast ? 1.6 : 1.1)) {
        wake = 0;
        if (!riding) pool.ripple(g.x - 0.6 * Math.cos(g.heading), g.y - 0.6 * Math.sin(g.heading), fast ? 0.28 : 0.12);
        if (fast || riding) for (const side of [-1, 1]) drops.add(g.x, g.y, g.waterAt(g.x, g.y) + 0.2, 0.4 * g.vx - side * 3 * Math.sin(g.heading), 0.4 * g.vy + side * 3 * Math.cos(g.heading), 3.5 + 2 * rnd(), 0.13, 0.5);
      }
    }

    // --- The ducklings and the hen ---
    g.round.list.forEach((k, i) => {
      const { d } = little[i], flies = k.state === "flying" || k.state === "arriving", under = k.state === "under" ? Math.max(0, 1 - k.for / 0.35) : 1, lined = k.state === "line", party = lined && g.round.over >= 0, hop = party ? Math.max(0, Math.sin(t * 11 + i)) : 0;
      d.object.visible = k.state !== "arriving" || k.for >= 0;
      d.object.quaternion.identity();
      d.setPose({
        turn: THREE.MathUtils.radToDeg(k.turn) + (k.state === "under" ? 900 * k.for : 0), eyes: k.state === "dozing" ? "closed" : flies ? "wide" : "happy",
        beak_open: party ? 26 * hop : flies || k.state === "whirling" ? 14 + 12 * Math.sin(t * 9 + i) : 0, wing_flap: flies ? 45 + 25 * Math.sin(t * 28) : party ? 40 * hop : 0, head_pitch: k.state === "dozing" ? 14 + 3 * Math.sin(t * 1.6 + i) : 0,
      });
      if (k.state === "whirling") lie(d.object, k.x, k.y, 0.9);
      d.object.position.copy(b(k.x, k.y, k.z + 0.03 * Math.sin(t * 2.4 + i) - 0.06 + 0.5 * hop - 1.2 * (1 - under)));
      d.object.scale.copy(small).multiplyScalar(Math.max(0.001, under * (g.finale?.size(k) ?? 1)));
    });
    const awake = g.lilo.awake, startled = g.perched && awake >= 1 && g.trip!.t < 1.2;
    lilo.scale.setScalar(Math.max(0.001, g.finale?.size(g.lilo) ?? 1));
    lilo.position.copy(b(g.lilo.x, g.lilo.y, g.waterAt(g.lilo.x, g.lilo.y) + 0.12 + 0.04 * Math.sin(t * 1.7)));
    lilo.rotation.set(0.02 * Math.sin(t * 1.3) - 0.012 * g.lilo.vy, 0, 0.02 * Math.cos(t * 1.5) + 0.012 * g.lilo.vx);
    hen.setPose({ turn: 180, eyes: startled ? "wide" : awake > 0.4 ? "open" : "closed", beak_open: startled ? 26 : 0, wing_flap: startled ? 50 + 25 * Math.sin(t * 26) : 0, head_pitch: awake > 0.4 ? 0 : 14 + 3 * Math.sin(t * 1.4) });
    hen.object.position.y = 0.26 + (startled ? 0.5 * Math.abs(Math.sin(t * 9)) : 0);
    zed.visible = awake <= 0;
    zed.position.y = 2.9 + 0.15 * Math.sin(t * 1.4);
    if (g.perched && dt > 0 && PLACES[g.trip!.at].name === "lilo") { wake += dt * g.speed; if (wake > 1.4) { wake = 0; pool.ripple(g.x, g.y, 0.25); } }

    // --- Plugs ---
    buoys.forEach((u, i) => {
      const { p } = u, at = g.buoys[i] ?? p, size = Math.max(0.001, g.finale?.size(at) ?? 1), away = p.out > 0 || p.level > 0.02 || (p === red && !g.finale && (g.hiccup >= 0 || g.toys.some((k) => k.state === "flying" || k.state === "inside"))) || (p.name === "green" && g.round.line.length > 0);
      u.out = THREE.MathUtils.clamp(u.out + (away ? dt : -dt) / 0.85, 0, 1);
      const k = u.out * u.out * (3 - 2 * u.out), bob = 0.1 * Math.sin(t * 1.9 + p.x);
      u.g.position.copy(b(THREE.MathUtils.lerp(at.x, u.side.x, k), THREE.MathUtils.lerp(at.y, u.side.y, k), THREE.MathUtils.lerp(bob + (g.finale ? g.waterAt(at.x, at.y) : 0), u.side.z, k) + 9 * Math.sin(Math.PI * k)));
      u.g.rotation.set(0.1 * Math.sin(t * 1.4 + p.y), 0, 0.1 * Math.cos(t * 1.7 + p.x) + 2 * Math.PI * k);
      u.g.scale.setScalar(size);
      u.plug.visible = k > 0.01;
      pool.open[i] = k > 0.3 ? 1 : 0;
      u.labels.forEach((l, left) => { l.visible = eye.lane < 0.3 && left === 4 - g.loose.size; });
    });

    // --- Toys ---
    g.toys.forEach((k, i) => {
      const o = toys[i], sinking = k.state === "swallowed" ? Math.max(0, 1 - k.down / 0.5) : 1;
      o.visible = k.state !== "inside";
      o.position.copy(b(k.x, k.y, k.state === "flying" ? k.z : g.waterAt(k.x, k.y) + 0.05 * Math.sin(t * 2 + i) - 1.2 * (1 - sinking)));
      o.rotation.set(k.state === "flying" ? k.turn : 0, k.turn, 0);
      if (k.state === "afloat") lie(o, k.x, k.y);
      o.scale.setScalar(Math.max(0.001, k.r * (k.kind === "ball" ? 1 : 1.05) * sinking * (g.finale?.size(k) ?? 1)));
    });

    // --- Bottles ---
    g.bottles.forEach((o, i) => {
      const s = bottles[i];
      // (they pop back up one after another)
      if (g.since < 0 && s.up < 1) s.up = Math.min(1, s.up + dt / 0.5);
      const rise = g.since >= 0 && g.since > FLING.stand - 0.35 ? Math.max(0, (FLING.stand - g.since) / 0.35) : 1;
      if (rise < 1) s.up = -0.08 * i;
      const k = rise < 1 ? rise : Math.max(0, s.up), grow = k < 1 && rise === 1 ? k * (1 + 0.5 * Math.sin(k * Math.PI)) : k;
      s.g.position.copy(b(o.x, o.y, -0.25 + (g.finale ? g.waterAt(o.x, o.y) : 0) + 0.06 * Math.sin(t * 2.3 + i) + 0.35 * Math.sin(o.tip)));
      s.g.quaternion.setFromAxisAngle(tipped.copy(b(-Math.sin(o.way), Math.cos(o.way), 0)), o.tip + 0.05 * Math.sin(t * 1.9 + 2 * i));
      s.g.scale.setScalar(Math.max(0.001, grow * (g.finale?.size(o) ?? 1)));
    });

    // --- The arrow ---
    arrow.visible = riding;
    if (riding) {
      const near = Math.abs(g.aim.off) < FLING.help * 0.55;
      arrow.position.copy(b(g.x, g.y, 0.4));
      arrow.rotation.y = Math.atan2(g.vy, g.vx);
      arrowMat.color.set(near ? "#5FD068" : "#ffffff");
      arrow.children.forEach((m, i) => { const on = g.wind * 6 > i - 0.9; m.visible = on; m.scale.setScalar(near ? 1.25 : 0.85 + 0.12 * Math.sin(t * 12 - i)); });
    }

    // --- The family ---
    const joy = g.since >= 0 && g.down >= 5 || fountain > 0 || (g.round.over >= 0 && g.round.line.length > 5) || (g.h > 3 && g.gulped < 0);
    watchers.forEach(({ d, x, y }, i) => {
      const hop = joy ? Math.max(0, Math.sin(t * 9 + i)) : 0;
      d.object.position.y = 0.45 + 0.7 * hop;
      d.setPose({ turn: THREE.MathUtils.radToDeg(Math.atan2(g.y - y, g.x - x)), beak_open: 26 * hop, wing_flap: 50 * hop, eyes: joy ? "happy" : "open" });
    });
    // White water thrown up round a whirlpool's mouth
    if (dt > 0 && rnd() < 9 * dt) for (const p of g.plugs) if (p.level > 0.5) { const a = rnd() * 6.283, r = 1.1 + 0.6 * rnd(); drops.add(p.x + r * Math.cos(a), p.y + r * Math.sin(a), g.waterAt(p.x + r, p.y), -4 * Math.sin(a), 4 * Math.cos(a), 3 + 2 * rnd(), 0.1, 0.5); }
    drops.update(dt);
    pool.update(dt);
    hud.update(dt);
    placeCamera(dt);
    if (g.finale && g.gulped >= 0) light.show = (g.gulped - 0.6) / (FINALE.leave - 0.7);
    else if (light.show) light.show -= Math.min(dt, 0.05) / 0.5;
    if (g.loose.size !== kept) { kept = g.loose.size; saveChains(g.loose); }
    // (gone home: the next visit is a new game, with all the chains on again)
    if (g.leaving && !left) { left = true; saveChains([]); location.search = onwardSearch(location.search, "bath", "pool"); }
  };
  placeCamera(0);
  const onScreen = (x: number, y: number, z: number) => { cam.updateMatrixWorld(); const p = b(x, y, z).project(cam); return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight }; };
  return { camera: cam, update, hooks: { level, goals, onScreen } };
}
