/**
 * Drawing the garden, rough version (?level=garden): the duck, the ducklings and their mum, the camera and the controls.
 * The rules live in src/garden.ts, the land and plants in src/gardenScene.ts and the water in src/gardenWater.ts.
 */
import * as THREE from "three";
import { Duck } from "./duck";
import { Float } from "./float";
import { GardenLevel } from "./garden";
import { GardenHud } from "./gardenHud";
import { buildGarden } from "./gardenScene";
import { GardenWater, waterZ } from "./gardenWater";
import { GamepadInput, TouchStick } from "./input";
import { onwardSearch } from "./levels";
import { celMaterial, makeSun, PALETTE, sunDirection, type PaletteKey } from "./style";
import { Whiteout } from "./whiteout";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Camera, in units: behind the duck, looking down the stream; higher and further back on the pond. */
const CAMERA = {
  back: 10, up: 5.6, ahead: 5.4,
  pondBack: 10, pondUp: 7.6, pondAhead: 2.4,
  /** On the pond it stays this far in from the falls, so their rocks never hide the duck; dropping into it, this far above them. */
  inside: 0.5,
  overFalls: 2.4,
  /** By the door, and dropping into the pond, it comes this close. */
  close: 5,
  /** Seconds it takes to follow: the duck, its height, and the stream's bends. */
  ease: 0.22, zEase: 0.32, turnEase: 0.7,
  /** Everyone home: closer, on the nest, then round to the far side of it to see the wave come (after `wait` s, over `round` s). */
  home: { back: 8.7, up: 4, ease: 1.2, wait: 1.6, round: 2.4, farBack: 10.5, farUp: 5.6 },
  /** On the wave: behind the duck again, this long (s) after it's picked up. */
  wave: { back: 12.5, up: 5.8, ahead: 5, after: 1.5 },
};
const SINK = 0.06;
/** Ducklings and Mum, as sizes of the duck model (the duck is 0.5). */
const DUCKLING = 0.25, MUM = 0.85;
/** Ducklings further than this from the duck aren't drawn. */
const SEEN = 60;

export interface GardenHooks { level: GardenLevel; whiteout: () => number; ripplePeak: () => number }

/** A duck of another colour. */
export function tinted(scale: number, key: PaletteKey) {
  const duck = new Duck(scale), mat = celMaterial(key);
  duck.object.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.material as THREE.Material).name === "cel-duck") m.material = mat; });
  return duck;
}

export function setupGarden(scene: THREE.Scene, renderer: THREE.WebGLRenderer, b: ToThree, params: URLSearchParams, fov: number): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: GardenHooks } {
  const zoom = Number(params.get("zoom")) || 1;
  const level = new GardenLevel(new THREE.Vector2(1, 0)), s = level.sim, c = level.course;
  scene.background = new THREE.Color(PALETTE.sky);
  scene.fog = null;
  const sun = makeSun(24, new THREE.Vector3(), 60);
  scene.add(sun, sun.target);
  const garden = buildGarden(scene, b, level), water = new GardenWater(level, scene, renderer, b, { ripples: params.get("water") !== "flat", sync: params.has("test") });
  // In from the kitchen's light, and out into the slide's
  const light = new Whiteout(scene, params.get("from") === "kitchen" ? 1 : 0);
  let leaving = false;
  const goToSlide = () => { leaving = true; location.search = onwardSearch(location.search, "slide", "garden"); };
  // Back from the slide, the browser may bring this page back just as it was left: start the garden again
  addEventListener("pageshow", (e) => { if (e.persisted && leaving) location.reload(); });

  const duck = new Duck(0.5), mum = tinted(MUM, "hen"), little = level.ducklings.map(() => tinted(DUCKLING, "duckling"));
  scene.add(duck.object, mum.object, ...little.map((k) => k.object));
  const appleMesh = level.apples.map(() => {
    const g = new THREE.Group(), body = new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 16).scale(1, 0.9, 1), celMaterial("collarRed")), stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.3, 8).translate(0.04, 0.5, 0), celMaterial("bark"));
    body.castShadow = true;
    g.add(body, stalk);
    scene.add(g);
    return g;
  });
  const fl = new Float();

  const cam = new THREE.PerspectiveCamera(fov, innerWidth / innerHeight, 0.1, 700);
  /** The camera's own state: the spot it follows (Blender axes), the way it looks (radians) and its distances. */
  const eye = { at: new THREE.Vector3(), turn: 0, pond: 0, home: 0, back: CAMERA.close, high: 0 };
  const goalTurn = () => (level.onPond ? 0 : (c.headingAt(level.s) + c.headingAt(level.s + 5) + c.headingAt(level.s + 10)) / 3);
  const snap = () => { eye.at.set(s.pos.x, s.pos.y, level.z); eye.turn = goalTurn(); eye.pond = level.onPond ? 1 : 0; eye.home = 0; eye.back = CAMERA.close; eye.high = 0; };
  const placeCamera = (dt: number) => {
    const ease = (secs: number) => 1 - Math.exp(-dt / secs), k = CAMERA;
    if (Math.hypot(eye.at.x - s.pos.x, eye.at.y - s.pos.y) > 25) snap(); // (put somewhere else)
    eye.at.x += (s.pos.x - eye.at.x) * ease(k.ease * (1 - 0.6 * eye.high));
    eye.at.y += (s.pos.y - eye.at.y) * ease(k.ease);
    // Follow the water's height rather than every hop, but keep up with a high flight
    const falling = level.onPond && !level.done.has("splash") && level.mode === "air";
    const ground = level.water, z = level.mode === "water" || falling ? level.z : ground + Math.max(0, level.z - ground - 1) * 0.5;
    eye.at.z += (z - eye.at.z) * ease(falling ? 0.12 : k.zEase);
    eye.turn += (goalTurn() - eye.turn) * ease(k.turnEase);
    eye.pond += ((level.onPond ? 1 : 0) - eye.pond) * ease(0.8);
    eye.home += ((level.done.has("home") ? 1 : 0) - eye.home) * ease(k.home.ease);
    const lerp = THREE.MathUtils.lerp, fx = Math.cos(eye.turn), fy = Math.sin(eye.turn);
    const far = lerp(k.back, k.pondBack, eye.pond) * zoom;
    const room = level.onPond ? Math.max(falling ? k.close : 1.5, eye.at.x - c.mouth.x - k.inside) : Math.max(k.close, eye.at.x + 4);
    eye.back += (Math.min(far, room) - eye.back) * (dt > 0 ? ease(0.25) : 1);
    eye.high += ((falling ? 1 : 0) - eye.high) * ease(0.3);
    const back = eye.back;
    const ahead = lerp(k.ahead, k.pondAhead, eye.pond) * Math.min(1, back / far), up = lerp(k.up, k.pondUp, eye.pond) * zoom;
    const at = new THREE.Vector3(eye.at.x - fx * back, eye.at.y - fy * back, eye.at.z + up), look = new THREE.Vector3(eye.at.x + fx * ahead, eye.at.y + fy * ahead, eye.at.z + 0.3);
    at.z += Math.max(0, waterZ(c, c.length) + k.overFalls - at.z) * eye.high;
    if (eye.home > 0.001) {
      const n = level.nest;
      // Round the family in one long turn: from this side of the nest to the far side, and on to behind the duck once the wave has it
      const { smoothstep } = THREE.MathUtils, far = smoothstep(level.homeFor, k.home.wait, k.home.wait + k.home.round), up = level.mode === "carried" ? smoothstep(level.modeFor, 0, k.wave.after) : 0;
      const around = Math.PI + 0.4 + (Math.PI - 0.8) * far + (Math.PI + 0.4) * up, out = lerp(k.home.back, k.home.farBack, far);
      const mid = new THREE.Vector3(n.x, n.y, c.pondZ + 0.6);
      const spot = new THREE.Vector3(n.x + out * Math.cos(around), n.y + out * Math.sin(around), c.pondZ + lerp(k.home.up, k.home.farUp, far)), see = mid.clone();
      see.x -= 3 * far;
      if (up > 0) {
        // Keep above the wave, which runs downhill behind the duck
        const x = s.pos.x + k.wave.back * zoom * Math.cos(around), y = lerp(c.mouth.y, s.pos.y, 0.7) + k.wave.back * zoom * Math.sin(around);
        spot.lerp(new THREE.Vector3(x, y, Math.max(level.surgeAt(x, c.mouth.y), level.water - k.wave.back) + k.wave.up * zoom), smoothstep(up, 0, 0.6));
        const slope = level.surge.crestAt(level.surge.at + 4) - level.surge.crestAt(level.surge.at - 4);
        see.lerp(new THREE.Vector3(s.pos.x + k.wave.ahead * up, lerp(s.pos.y, c.mouth.y, 0.5 * up), level.water - 0.3 + 0.5 * slope * up), smoothstep(up, 0, 0.6));
      }
      at.lerp(spot, eye.home);
      look.lerp(see, eye.home);
    }
    cam.position.copy(b(at.x, at.y, at.z));
    cam.lookAt(b(look.x, look.y, look.z));
    // (up on the stick is always up on screen)
    if (eye.home > 0.5) s.face(new THREE.Vector2(look.x - at.x, look.y - at.y)); else s.face(new THREE.Vector2(fx, fy));
    // The sun's shadows go along with the duck, in whole steps so their edges don't crawl
    sun.target.position.copy(b(Math.round(eye.at.x / 2) * 2 + 4 * fx, Math.round(eye.at.y / 2) * 2 + 4 * fy, Math.round(eye.at.z)));
    sun.position.copy(sun.target.position).addScaledVector(sunDirection(), 60);
  };

  const restart = () => { level.restart(); water.clear(); garden.clear(); light.show = 0; fl.reset(); snap(); };
  const hud = new GardenHud(level);
  addEventListener("keydown", (e) => { if (e.code === "KeyR") { if (!leaving) restart(); } else level.keyDown(e.code); });
  addEventListener("keyup", (e) => s.keyUp(e.code));
  const touch = new TouchStick(document.body, () => level.squeak());
  const pad = new GamepadInput(() => level.squeak());
  addEventListener("blur", () => { s.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.squeak(); });
  const hint = document.getElementById("hint");
  if (hint) {
    Object.assign(hint.style, { background: "rgba(255,248,236,0.88)", color: "#6b5546", padding: "5px 11px", borderRadius: "8px", fontSize: "13px" });
    hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to steer · Tap to hop and to call the ducklings" : "Arrow keys or WASD to steer · Space to hop and to call the ducklings · R to start again";
  }

  const rollQ = new THREE.Quaternion();
  let lean = 0, riding = 0, mumSqueak = 0, lastBump = 0, lastSqueak = 0;
  const update = (dt: number) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    s.setStick(stick.x, stick.y);
    level.step(dt);
    if (level.surge.light) light.show = level.surge.light;
    else if (light.show) light.show -= Math.min(dt, 0.05) / 0.6;
    if (level.finished && !leaving && dt > 0) goToSlide();
    const { t, squeak, paddle, heading, bump, turnRate } = s, carried = level.mode === "carried", afloat = level.mode === "water" || (carried && level.hopZ <= 0);
    riding += ((s.surfing || carried ? 1 : 0) - riding) * (1 - Math.exp(-dt / 0.2));
    const through = s.vel.clone().sub(s.flow), speed = through.length();
    fl.ride(afloat && level.onPond && !carried ? level.waves.hull(s.pos.x, s.pos.y, heading) : { height: 0, slopeX: 0, slopeY: 0 }, heading, water.underHull);
    fl.update(dt, afloat ? through : new THREE.Vector2(), heading, bump, squeak, false);
    // Nose along the slope: up a ramp, down a fall, and over the top of a flight
    const steep = carried ? (level.surgeAt(s.pos.x - 0.5, c.mouth.y) - level.surgeAt(s.pos.x + 0.4, c.mouth.y)) / 0.9 : afloat ? (level.onPond ? 0 : (c.zAt(level.s - 0.4) + c.rampAt(level.s - 0.4, level.d) - c.zAt(level.s + 0.4) - c.rampAt(level.s + 0.4, level.d)) / 0.8) : -level.vz / 9;
    lean += (THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(Math.atan(steep)), -28, 28) - lean) * (1 - Math.exp(-dt / 0.08));
    const sq = squeak > 0 ? Math.sin(squeak * Math.PI) : 0, wobble = bump * Math.sin((1 - bump) * Math.PI * 3), high = !afloat && Math.abs(level.vz) > 5.5;
    duck.object.rotation.set(0, 0, 0);
    duck.setPose({
      turn: THREE.MathUtils.radToDeg(heading),
      squash: 1 - 0.18 * sq * (afloat ? 1 : -0.6) + 0.03 * Math.sin(t * 2.1) - 0.2 * wobble,
      beak_open: 26 * sq + (afloat ? 0 : 14),
      eyes: high ? "wide" : s.surfing || carried || sq > 0.3 ? "happy" : "open",
      head_pitch: -10 * sq + Math.sin(t * 1.3) * 3,
      tail_lift: 12 * sq + paddle * 10 * Math.sin(t * 14),
      lean: lean + (afloat ? Math.min(5, speed * 2.5) + 6 * riding + fl.pitch + fl.wavePitch : 0),
      wing_flap: !afloat ? 45 + 20 * Math.sin(t * 25) : s.surfing || carried ? 25 + 10 * Math.sin(t * 12) : 22 * sq,
    });
    duck.object.position.copy(b(s.pos.x, s.pos.y, level.z + (afloat ? fl.height - SINK : 0)));
    const roll = afloat ? -THREE.MathUtils.clamp(turnRate * speed * 0.05, -0.18, 0.18) + Math.sin(t * 1.7) * 0.05 + THREE.MathUtils.degToRad(fl.waveRoll) : 0;
    duck.object.quaternion.premultiply(rollQ.setFromAxisAngle(b(Math.cos(heading), Math.sin(heading), 0), roll));

    const ground = level.water;
    level.ducklings.forEach((k, i) => {
      const d = little[i];
      d.object.visible = k.state !== "washed" && Math.hypot(k.pos.x - s.pos.x, k.pos.y - s.pos.y) < SEEN;
      if (!d.object.visible) return;
      const wave = level.onPond && k.state !== "waiting" && k.state !== "aboard" && k.pos.z <= c.pondZ + 0.05 ? level.waves.heightAt(k.pos.x, k.pos.y) : 0;
      const flying = k.state === "following" ? k.since < 0.5 || (!afloat && k.pos.z > ground + 0.2) : k.high && k.state === "waiting" && !level.onPond;
      const cheep = k.called > 0 || k.state === "aboard" || (k.since < 0.6 && k.state === "following") || (k.state === "waiting" && Math.sin(level.t * 1.4 + 2 * k.id) > 0.8);
      d.setPose({
        turn: THREE.MathUtils.radToDeg(k.state === "waiting" ? k.heading + 0.6 * Math.sin(level.t * 0.8 + k.id) : k.heading),
        beak_open: cheep ? 24 + 14 * Math.sin(level.t * 18) : 0, eyes: k.state === "home" || k.state === "aboard" || k.since < 0.8 ? "happy" : "open",
        wing_flap: flying || cheep ? 40 + 25 * Math.sin(level.t * 30 + k.id) : 0, tail_lift: 10 * Math.sin(level.t * 9 + k.id),
      });
      // (the ones to be jumped for bob in the air, flapping)
      d.object.position.copy(b(k.pos.x, k.pos.y, k.pos.z + wave - 0.03 + (flying && k.state === "waiting" ? 0.2 * Math.sin(level.t * 3 + k.id) : 0.03 * Math.sin(level.t * 3 + 1.7 * k.id))));
    });

    // Mum, on her nest: watching the duck, and quacking for joy as each one gets home; then a great quack for the wave, and off she flies
    const n = level.mum, toDuck = Math.atan2(s.pos.y - n.y, s.pos.x - n.x), just = level.ducklings.some((k) => k.state === "home" && k.since < 0.1);
    mumSqueak = just || level.quacked ? 1 : Math.max(0, mumSqueak - 1.6 * dt);
    const joy = level.done.has("home") && mumSqueak <= 0 ? 0.5 + 0.5 * Math.sin(level.t * 9) : mumSqueak;
    mum.setPose({ turn: n.flying ? 180 * Math.max(0, 1 - 2 * n.flying) : THREE.MathUtils.radToDeg(level.onPond ? toDuck : Math.PI), beak_open: 26 * joy, eyes: joy > 0.05 || level.done.has("home") ? "happy" : "open", wing_flap: n.flying ? 50 + 35 * Math.sin(level.t * 16) : 35 * joy, squash: 1 + 0.02 * Math.sin(level.t * 2), head_pitch: -8 * joy });
    mum.object.position.copy(b(n.x, n.y, n.z + 0.15 * (level.done.has("home") ? joy : 0)));

    level.apples.forEach((a, i) => { appleMesh[i].position.copy(b(a.pos.x, a.pos.y, a.z + 0.12)); appleMesh[i].rotation.set(0.3 * Math.sin(level.t * 2 + i), level.t * 0.4 + i, 0.3); });
    garden.update(dt);
    water.update(dt, level.mode === "water" ? {
      pos: s.pos, vel: through, heading, heaveVel: fl.heaveVel, bump: bump > lastBump + 1e-6 ? bump : 0, squeak: squeak > lastSqueak + 1e-6, runUp: Math.max(s.runUp, riding),
    } : null);
    if (dt > 0) { lastBump = bump; lastSqueak = squeak; }
    hud.update(dt);
    placeCamera(dt);
  };
  snap();
  placeCamera(0);
  return { camera: cam, update, hooks: { level, whiteout: () => light.show, ripplePeak: () => water.ripplePeak() } };
}
