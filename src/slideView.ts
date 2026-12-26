/**
 * Drawing the water slide, rough version (?level=slide): the duck, what it pops and flies through, the camera and the
 * controls. The rules live in src/slide.ts, the course in src/slideCourse.ts and the scenery in src/slideScene.ts.
 */
import * as THREE from "three";
import { Duck } from "./duck";
import { tinted } from "./gardenView";
import { Bits } from "./splash";
import { GamepadInput, TouchStick } from "./input";
import { onwardSearch } from "./levels";
import { SLIDE, SlideLevel } from "./slide";
import { FLUME, POOL, type Spot } from "./slideCourse";
import { PER } from "./slideDucklings";
import { WHIRL } from "./slideWhirl";
import { SlideHud } from "./slideHud";
import { buildSlide } from "./slideScene";
import { celMaterial, flatMaterial, makeSun, sunDirection } from "./style";
import { Whiteout } from "./whiteout";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Camera, in units: riding the slide behind the duck, looking down it; the picture widens with speed. */
const CAMERA = {
  back: 5.3, stretch: 0.035, up: 0.9, ahead: 7, watch: 0.45,
  /** Round a loop it looks more at the duck, which would otherwise drop out of the bottom of the picture. */
  loopWatch: 0.85,
  /** On the pool: further back and higher. */
  pool: { back: 12, up: 4.5 },
  /** Once it has come to rest it looks this much lower, so the family is above the score card, over this long (s). */
  restLower: 3, restEase: 1.2,
  /** In the whirlpool it looks down into the plughole from this far back and up, taking this long to get there (s). */
  whirl: { back: 9.5, up: 9, ease: 0.9 },
  /** Seconds it takes to follow: its height and tilt, where it looks, and its distance. */
  upEase: 0.16, lookEase: 0.1, backEase: 0.5,
  /** The lens (degrees) when slow and at full speed, and the speeds for those. */
  slow: 62, fast: 82, from: 15, to: 36,
};
const SINK = 0.08;
/** The ducklings, as a size of the duck model (the duck is 0.5). */
const DUCKLING = 0.25;
/** One this near the camera isn't drawn: it would fill the picture. */
const DUCKLING_NEAR = 2.2;
/** When the duck comes to rest, Mum paddles her rubber ring over to this far from it (units), taking about this long (s). */
const MUM_NEAR = 6.8, MUM_EASE = 1.3;
/** Seconds after the plug pops out before she flies on ahead to the swimming pool. */
const MUM_OFF = 0.7;
/** The plug popping out: how high it goes, how far off it lands (units), and how long that takes (s). */
const PLUG = { high: 6, far: 12, time: 1.3 };

export interface SlideHooks { level: SlideLevel; ripplePeak: () => number }

/** Bright wedges round and round, for beach balls and rubber rings. `along`: which way the stripes go. */
export function striped(colours: string[], along: "x" | "y", count: number) {
  return new THREE.ShaderMaterial({
    name: "slide-striped",
    uniforms: { uC: { value: colours.map((c) => new THREE.Color(c)) } },
    vertexShader: "varying vec2 vUv; varying vec3 vN; void main() { vUv = uv; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 uC[${colours.length}]; varying vec2 vUv; varying vec3 vN;
      void main() {
        int i = int(mod(floor(vUv.${along} * ${count.toFixed(1)}), ${colours.length.toFixed(1)}));
        vec3 c = uC[0]; ${colours.map((_, i) => `if (i == ${i}) c = uC[${i}];`).join(" ")}
        vec3 n = normalize(vN), l = normalize(vec3(-0.55, 0.65, 0.55));
        c = mix(c * vec3(0.8, 0.74, 0.9), c, smoothstep(0.1, 0.14, dot(n, l)));
        c = mix(c, vec3(1.0), 0.6 * smoothstep(0.975, 0.98, dot(n, normalize(l + vec3(0.0, 0.0, 1.0)))));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

export function setupSlide(scene: THREE.Scene, renderer: THREE.WebGLRenderer, b: ToThree, params: URLSearchParams): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: SlideHooks } {
  const zoom = Number(params.get("zoom")) || 1, swept = params.get("from") === "garden", level = new SlideLevel(swept), c = level.course, v3 = (p: THREE.Vector3) => b(p.x, p.y, p.z);
  scene.fog = null;
  const sun = makeSun(30, new THREE.Vector3(), 60);
  sun.shadow.normalBias = 0.14; // (the flume curves away from the sun, which speckles it otherwise)
  scene.add(sun, sun.target);
  const park = buildSlide(scene, renderer, { ripples: params.get("water") !== "flat", sync: params.has("test") }, b, level);
  const duck = new Duck(0.5), little = level.brood.list.map(() => tinted(DUCKLING, "duckling"));
  scene.add(duck.object, ...little.map((k) => k.object));
  /** In from the light at the top of the garden's wave. */
  const light = new Whiteout(scene, swept ? 1 : 0);
  /** Down the plughole and on to the swimming pool. */
  let leaving = false;
  const goToPool = () => { leaving = true; location.search = onwardSearch(location.search, "pool", "slide"); };
  // Back from the pool, the browser may bring this page back just as it was left: start the slide again
  addEventListener("pageshow", (e) => { if (e.persisted && leaving) location.reload(); });

  // Mum, who flew ahead from the garden, watching from a rubber ring in the pool
  const mum = tinted(1.36, "hen"), mumRing = new THREE.Group(), mumAt = park.inPool(8, 17, POOL.z + 0.3);
  {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(2.54, 0.82, 14, 40).rotateX(Math.PI / 2), striped(["#E8796B", "#FFF8EC"], "x", 12));
    ring.castShadow = true;
    mumRing.add(ring, mum.object);
    mumRing.position.copy(mumAt);
    scene.add(mumRing);
  }
  // The paddling pool's plug, which pops out when it's time to go: a fat bath plug with a ring on top
  const plug = new THREE.Group();
  for (const [geo, key, y] of [[new THREE.CylinderGeometry(1.25, 1, 0.8, 28), "hotTap", 0], [new THREE.CylinderGeometry(1.45, 1.45, 0.22, 28), "hotTap", 0.45], [new THREE.TorusGeometry(0.45, 0.13, 10, 24), "chrome", 0.95]] as const) {
    const m = new THREE.Mesh(geo, celMaterial(key));
    m.position.y = y;
    m.castShadow = true;
    plug.add(m);
  }
  plug.visible = false;
  scene.add(plug);

  /** Turn something to face along the slide at a spot, and put it there. */
  const basis = new THREE.Matrix4();
  const stand = (o: THREE.Object3D, at: Spot) => {
    const f = c.frame(at.s);
    o.quaternion.setFromRotationMatrix(basis.makeBasis(v3(f.right), v3(f.up), v3(f.along).negate()));
    o.position.copy(v3(c.place(at)));
    return o;
  };
  const { things } = level;
  const bubbleMat = new THREE.ShaderMaterial({
    name: "slide-bubble", transparent: true, depthWrite: false,
    vertexShader: "varying vec3 vN, vE; void main() { vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * mat3(instanceMatrix) * normal); vE = normalize(-p.xyz); gl_Position = projectionMatrix * p; }",
    fragmentShader: `varying vec3 vN, vE; void main() {
      vec3 n = normalize(vN); float rim = 1.0 - max(0.0, dot(n, normalize(vE)));
      vec3 c = mix(vec3(0.72, 0.92, 1.0), mix(vec3(1.0, 0.72, 0.9), vec3(0.75, 0.8, 1.0), 0.5 + 0.5 * n.x), smoothstep(0.3, 0.9, rim));
      float glint = smoothstep(0.93, 0.95, dot(n, normalize(vec3(-0.5, 0.6, 0.65))));
      gl_FragColor = vec4(mix(c, vec3(1.0), glint), max(glint, 0.28 + 0.65 * smoothstep(0.45, 0.8, rim)));
      #include <colorspace_fragment>
    }`,
  });
  const bubbles = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 20, 14), bubbleMat, things.bubbles.length);
  bubbles.frustumCulled = false;
  scene.add(bubbles);
  const bubbleAt = things.bubbles.map((o) => v3(c.place(o)));
  const ringMat = striped(["#E8556B", "#FFF8EC"], "x", 14);
  const rings = things.rings.map((o) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.36, 16, 56), ringMat);
    m.castShadow = true;
    scene.add(stand(m, o));
    return { m, since: -1 };
  });
  const ballMat = striped(["#E8796B", "#FFF8EC", "#6FA8DC", "#FFF8EC", "#F2C14E", "#FFF8EC"], "x", 6);
  const balls = things.balls.map((o) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.75, 36, 20), ballMat); m.castShadow = true; scene.add(stand(m, o)); return m; });
  const noodleMat = [celMaterial("pipShirt"), celMaterial("hotTap"), celMaterial("leaf")];
  things.noodles.forEach((o, i) => {
    const g = new THREE.Group(), r = FLUME.radius - FLUME.depth - 0.05, arc = 2.3;
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.3, 12, 32, arc).rotateZ(-Math.PI / 2 - arc / 2), noodleMat[i % 3]);
    m.castShadow = true;
    for (const e of [-1, 1]) { const cap = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), noodleMat[i % 3]); cap.position.set(r * Math.sin((e * arc) / 2), -r * Math.cos(arc / 2), 0); g.add(cap); }
    g.add(m);
    stand(g, o);
    g.position.copy(v3(c.frame(o.s).pos));
    scene.add(g);
  });

  const drops = new Bits(scene, b, new THREE.IcosahedronGeometry(1, 1), flatMaterial("bubble"), 360, SLIDE.gravity, (k) => 1 - 0.7 * k);
  let seed = 3;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  /** Drops flying up round a spot, carried along at `v`. */
  const burst = (p: THREE.Vector3, up: THREE.Vector3, v: THREE.Vector3, count: number, hard: number, size = 0.12) => {
    for (let i = 0; i < count; i++) {
      const q = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(5 * hard).addScaledVector(up, (3 + 6 * rnd()) * hard).add(v);
      drops.add(p.x, p.y, p.z, q.x, q.y, q.z, size * (0.6 + 0.9 * rnd()), 0.5 + 0.4 * rnd());
    }
  };

  // Streaks of wind when it's fast
  const STREAKS = 44, wind = new THREE.InstancedMesh(new THREE.BoxGeometry(0.035, 0.035, 1), new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.55, depthWrite: false }), STREAKS);
  wind.frustumCulled = false;
  scene.add(wind);
  const streaks = Array.from({ length: STREAKS }, () => ({ s: -99, turn: 0, out: 0 }));

  const cam = new THREE.PerspectiveCamera(CAMERA.slow, innerWidth / innerHeight, 0.1, 2200);
  const eye = { up: new THREE.Vector3(0, 0, 1), look: new THREE.Vector3(), back: CAMERA.back, pool: 0, rest: 0, whirl: 0, shake: 0, lens: CAMERA.slow };
  let drawnS = level.s;
  const holeSpot = (): Spot => ({ s: level.whirl.s, a: level.whirl.y / PER, h: 0 });
  const hole = new THREE.Vector3();
  const placeCamera = (dt: number) => {
    const k = CAMERA, jump = dt <= 0 || Math.abs(level.s - drawnS) > 8, ease = (secs: number) => (jump ? 1 : 1 - Math.exp(-dt / secs)), { lerp } = THREE.MathUtils;
    drawnS = level.s;
    eye.pool += ((level.kind === "pool" ? 1 : 0) - eye.pool) * ease(0.7);
    eye.back += (lerp(k.back + k.stretch * level.v, k.pool.back, eye.pool) * zoom - eye.back) * ease(k.backEase);
    const at = c.frame(level.s - eye.back), me = c.place(level), ahead = c.frame(level.s + k.ahead);
    const here = c.frame(level.s), looping = THREE.MathUtils.smoothstep(here.curve.dot(here.up), 0.04, 0.1);
    eye.up.lerp(at.up, ease(k.upEase)).normalize();
    const pos = at.pos.clone().addScaledVector(eye.up, lerp(k.up, k.pool.up, eye.pool) * zoom);
    const look = ahead.pos.clone().addScaledVector(ahead.up, -1).lerp(me, lerp(lerp(k.watch, k.loopWatch, looping), 0.75, eye.pool));
    eye.rest += ((level.rest >= 0 ? 1 : 0) - eye.rest) * ease(k.restEase);
    look.z -= k.restLower * eye.rest;
    eye.whirl += ((level.whirl.on ? 1 : 0) - eye.whirl) * ease(k.whirl.ease);
    if (level.whirl.on) {
      // Over the plughole, wherever the duck is carried
      hole.copy(c.place(holeSpot()));
      const from = hole.clone().addScaledVector(at.along, -k.whirl.back * zoom);
      from.z += k.whirl.up * zoom;
      pos.lerp(from, eye.whirl);
    }
    // (follow where it looks as an offset from the duck, so speed never drags it behind)
    look.sub(me);
    eye.look.lerp(look, ease(k.lookEase));
    eye.shake *= Math.exp(-7 * dt);
    pos.addScaledVector(eye.up, 0.35 * eye.shake * Math.sin(level.t * 55));
    cam.position.copy(v3(pos));
    cam.up.copy(v3(eye.up));
    // (steady on the plughole, not swinging about with the duck going round it)
    const aim = eye.look.clone().add(me);
    cam.lookAt(v3(level.whirl.on ? aim.lerp(hole, eye.whirl) : aim));
    const fast = THREE.MathUtils.smoothstep(level.v, k.from, k.to);
    eye.lens += (lerp(k.slow, k.fast, fast) - eye.lens) * ease(0.35);
    if (Math.abs(cam.fov - eye.lens) > 0.01) { cam.fov = eye.lens; cam.updateProjectionMatrix(); }
    // The sun's shadows go along with the duck, in whole steps so their edges don't crawl
    sun.target.position.copy(b(Math.round(me.x / 2) * 2, Math.round(me.y / 2) * 2, Math.round(me.z / 2) * 2));
    sun.position.copy(sun.target.position).addScaledVector(sunDirection(), 60);
  };

  const restart = () => { level.restart(); drops.clear(); park.clear(); for (const r of rings) r.since = -1; mumRing.position.copy(mumAt); mum.object.position.set(0, 0, 0); light.show = 0; placeCamera(0); };
  const hud = new SlideHud(level, restart);
  addEventListener("keydown", (e) => { if (e.code === "KeyR" || (level.carded && e.code === "Enter")) { if (!leaving) restart(); } else level.keyDown(e.code, e.repeat); });
  addEventListener("keyup", (e) => level.keyUp(e.code));
  const touch = new TouchStick(document.body, () => level.press());
  const pad = new GamepadInput(() => (level.carded ? restart() : level.press()));
  addEventListener("blur", () => { level.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.press(); });
  const hint = document.getElementById("hint");
  if (hint) {
    Object.assign(hint.style, { background: "rgba(255,248,236,0.88)", color: "#6b5546", padding: "5px 11px", borderRadius: "8px", fontSize: "13px" });
    hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to steer · Tap to hop, and again in the air to flip" : "Arrow keys or WASD to steer · Space to hop, and again in the air to flip · R to start again";
  }

  const spin = new THREE.Quaternion(), m4 = new THREE.Matrix4(), one = new THREE.Vector3(), popped = new Set<number>();
  let lean = 0, sway = 0, spray = 0, lastSqueak = 0, glugs = 0, wasOn = false, landed = false;
  /** Sit a duck on the slide, `sink` deep, turned from straight ahead by `turn` and part of the way through any flip (about `middle` up it). */
  const seat = (o: THREE.Object3D, at: Spot & { flipping: number; flipSide: number }, sink: number, middle: number, turn: number) => {
    const f = c.frame(at.s), round = at.s >= c.length ? 0 : at.a, fwd = f.along;
    // Up for it: straight out from the wall it's on (or just up, over the pool)
    const up = f.up.clone().multiplyScalar(Math.cos(round)).addScaledVector(f.right, -Math.sin(round));
    // (x forward, y up, z to its right)
    m4.makeBasis(v3(fwd), v3(up), v3(new THREE.Vector3().crossVectors(fwd, up)));
    o.quaternion.setFromRotationMatrix(m4).multiply(spin.setFromAxisAngle(one.set(0, 1, 0), turn));
    o.position.copy(v3(c.place(at).addScaledVector(up, -sink)));
    if (at.flipping >= 0) {
      const k = at.flipping, mid = new THREE.Vector3(0, middle, 0);
      spin.setFromAxisAngle(at.flipSide ? new THREE.Vector3(at.flipSide, 0, 0) : new THREE.Vector3(0, 0, -1), 2 * Math.PI * k * k * (3 - 2 * k));
      o.position.add(mid.clone().sub(mid.clone().applyQuaternion(spin)).applyQuaternion(o.quaternion));
      o.quaternion.multiply(spin);
    }
    return { up, round };
  };
  /** Shrink someone away down the plughole, spinning. */
  const gulp = (o: THREE.Object3D, size: THREE.Vector3, down: number) => {
    o.scale.copy(size).multiplyScalar(Math.max(0.001, 1 - down));
    if (down > 0) { o.rotateY(9 * down); o.position.y -= 1.2 * down; }
  };
  const duckSize = duck.object.scale.clone(), littleSize = little.map((k) => k.object.scale.clone());
  /** Where the duck rested, before the whirlpool took it. */
  const beside = new THREE.Vector3();
  const update = (dt: number) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    level.setStick(stick.x, stick.y);
    level.step(dt);
    const t = level.t, me = c.place(level), f = c.frame(level.s), flying = !level.afloat, sq = level.squeak > 0 ? Math.sin(level.squeak * Math.PI) : 0;
    const wobble = level.wobble * Math.sin((1 - level.wobble) * Math.PI * 4), resting = level.rest >= 0;
    sway += (THREE.MathUtils.clamp(level.av * 0.35, -0.5, 0.5) - sway) * (1 - Math.exp(-dt / 0.08));
    lean += ((flying ? THREE.MathUtils.clamp(-level.vh * 2.4, -24, 24) : Math.min(8, level.extra)) - lean) * (1 - Math.exp(-dt / 0.08));
    duck.setPose({
      squash: 1 - 0.16 * sq * (flying ? -0.7 : 1) - 0.22 * wobble + 0.03 * Math.sin(t * 2.1),
      beak_open: 26 * sq + (flying && !resting ? 16 : 0),
      eyes: level.wobble > 0.4 || (flying && level.kind === "gap" && sq < 0.1) ? "wide" : level.v > 24 || sq > 0.3 || resting ? "happy" : "open",
      head_pitch: -8 * sq + 3 * Math.sin(t * 1.3), tail_lift: 12 * sq + 6 * Math.sin(t * 15), lean,
      wing_flap: flying ? 50 + 25 * Math.sin(t * 28) : level.extra > 3 ? 30 + 12 * Math.sin(t * 22) : 22 * sq,
    });
    const { up, round } = seat(duck.object, level, flying ? 0 : SINK, 0.55, level.turn - sway);
    gulp(duck.object, duckSize, level.down);
    if (level.whirl.light) light.show = level.whirl.light;
    else if (light.show) light.show -= Math.min(dt, 0.05) / 0.5;

    // The ducklings behind it
    level.brood.list.forEach((k, i) => {
      const o = little[i], kind = c.kindAt(k.s), air = k.h > 0.02 || kind === "gap", cheep = air || (resting ? Math.sin(t * 3 + 2 * i) > 0.3 : Math.sin(t * 2 + 2 * i) > 0.7);
      o.setPose({ beak_open: cheep ? 22 + 14 * Math.sin(t * 18 + i) : 0, eyes: level.v > 20 || resting || air ? "happy" : "open", wing_flap: air ? 50 + 28 * Math.sin(t * 30 + i) : cheep ? 20 : 0, tail_lift: 10 * Math.sin(t * 11 + i), squash: 1 + 0.04 * Math.sin(t * 5 + i) });
      // (each weaving a little of its own way)
      const weave = resting ? 0 : 0.06 * Math.sin(2.3 * t + 1.9 * i);
      seat(o.object, { ...k, a: k.a + weave }, air ? 0 : 0.04, 0.28, k.turn);
      gulp(o.object, littleSize[i], k.down);
      o.object.visible = o.object.position.distanceTo(cam.position) > DUCKLING_NEAR;
      if (!k.splashed) return;
      const p = c.place(k), g = c.frame(k.s);
      burst(p, g.up, g.along.clone().multiplyScalar(0.5 * level.v), 9, 0.65, 0.1);
    });

    // Splashes, spray off its flanks, and pops
    const going = f.along.clone().multiplyScalar(level.v);
    if (level.splashed > 0) {
      burst(me, f.up, going.clone().multiplyScalar(0.5), Math.round(16 + 60 * level.splashed), 0.6 + 0.9 * level.splashed, 0.16);
      eye.shake = Math.max(eye.shake, level.splashed > 0.7 ? 1 : 0.3);
      if (level.kind === "pool") park.ripple(me, level.splashed);
    }
    if (!flying && dt > 0) {
      spray += dt * Math.min(110, 5 * Math.max(0, level.v - 9));
      while (spray > 1) {
        spray--;
        const side = rnd() < 0.5 ? -1 : 1, p = me.clone().addScaledVector(f.right, 0.34 * side * Math.cos(round)).addScaledVector(f.along, -0.3), q = going.clone().multiplyScalar(0.55 + 0.2 * rnd()).addScaledVector(f.right, side * (2 + 2 * rnd())).addScaledVector(up, 2.5 + 2.5 * rnd());
        drops.add(p.x, p.y, p.z, q.x, q.y, q.z, 0.05 + 0.07 * rnd(), 0.35 + 0.2 * rnd());
      }
    }
    drops.update(dt);
    bubbleAt.forEach((p, i) => {
      const gone = level.popped.has(i);
      if (gone && !popped.has(i)) burst(c.place(things.bubbles[i]), f.up, going.clone().multiplyScalar(0.8), 6, 0.45, 0.07);
      if (gone) popped.add(i); else popped.delete(i);
      const r = gone ? 0 : 1 + 0.07 * Math.sin(3 * t + i);
      bubbles.setMatrixAt(i, m4.makeScale(r, r, r).setPosition(p.x, p.y + 0.06 * Math.sin(2 * t + 1.7 * i), p.z));
    });
    bubbles.instanceMatrix.needsUpdate = true;
    rings.forEach((r, i) => {
      const through = level.threaded.has(i);
      r.since = through ? Math.max(0, r.since) + dt : -1;
      r.m.rotateZ((through ? 14 : 0.6) * dt);
      const grow = through ? 1 + 1.6 * r.since : 1 + 0.04 * Math.sin(4 * t);
      r.m.scale.setScalar(Math.max(0.001, through ? grow * Math.max(0, 1 - r.since / 0.6) : grow));
      r.m.visible = r.since < 0.6;
    });
    level.balls.forEach((o, i) => {
      const m = balls[i];
      m.visible = o.hit < 4;
      if (o.hit < 0) { m.position.copy(v3(c.place(o.spot))); m.rotation.y = t * 0.8 + i; return; }
      const p = o.from.clone().addScaledVector(o.fly, o.hit);
      m.position.copy(b(p.x, p.y, Math.max(0.75, p.z - 0.5 * SLIDE.gravity * o.hit * o.hit)));
      m.rotation.x = 9 * o.hit;
    });
    // The wind
    const gust = THREE.MathUtils.smoothstep(level.v, 21, 32) * (level.kind === "pool" ? 0 : 1);
    streaks.forEach((w, i) => {
      if (w.s < level.s - 6 || w.s > level.s + 60) { w.s = level.s + 6 + 40 * rnd(); w.turn = rnd() * 2 * Math.PI; w.out = 3.1 + 2.6 * rnd(); }
      const g = c.frame(w.s), p = g.pos.clone().addScaledVector(g.right, w.out * Math.sin(w.turn)).addScaledVector(g.up, w.out * Math.cos(w.turn));
      m4.makeBasis(v3(g.right).multiplyScalar(gust), v3(g.up).multiplyScalar(gust), v3(g.along).multiplyScalar(-(1 + 3 * gust)));
      wind.setMatrixAt(i, m4.setPosition(v3(p)));
    });
    wind.instanceMatrix.needsUpdate = true;
    wind.visible = gust > 0.02;

    // The plughole: it glugs, the plug pops out, and everyone goes round and down
    const { whirl } = level;
    plug.visible = whirl.since >= 0;
    if (whirl.on) {
      const hole = c.place(holeSpot()), still = new THREE.Vector3(), up3 = new THREE.Vector3(0, 0, 1);
      if (!wasOn) park.open(hole);
      if (whirl.since < 0) {
        glugs += dt / 0.22;
        if (glugs > 1) { glugs = 0; burst(hole, up3, still, 7, 0.4 + 0.5 * (whirl.t / WHIRL.glug), 0.14); park.ripple(hole); }
      }
      if (whirl.popped) { burst(hole, up3, still, 60, 1.5, 0.2); park.ripple(hole); eye.shake = 1; }
      for (const i of whirl.gone) burst(hole, up3, still, i < little.length ? 9 : 40, i < little.length ? 0.6 : 1.3, 0.13);
      // Up it goes, over and over, to float beyond the whirlpool
      const k = Math.max(0, whirl.since), u = Math.min(1, k / PLUG.time), go = PLUG.far * u;
      const p = hole.clone().addScaledVector(f.along, 0.6 * go).addScaledVector(f.right, 0.8 * go);
      p.z += 4 * PLUG.high * u * (1 - u) + (u < 1 ? 0 : 0.1 * Math.sin(t * 2) - 0.1);
      plug.position.copy(v3(p));
      plug.rotation.set(0.25 * Math.sin(t * 1.4), 0, 0.2 * Math.cos(t * 1.7) + 4 * Math.PI * u);
      if (u >= 1 && !landed) { burst(p, up3, still, 24, 0.9, 0.16); park.ripple(p); landed = true; }
    } else {
      landed = false;
      beside.copy(duck.object.position);
    }
    wasOn = whirl.on;

    // Mum, cheering as they skim by, then coming over to them, and flying on ahead once the plug is out
    {
      const to = duck.object.position, p = mumRing.position, near = level.kind === "pool", joy = near ? Math.max(0, Math.sin(t * 9)) : 0;
      if (resting) {
        // (without her the ring drifts off, out of the way)
        const side = v3(f.right).multiplyScalar(-MUM_NEAR - (whirl.since > MUM_OFF ? 6 : 0)).add(whirl.on ? beside : to), k = 1 - Math.exp(-dt / MUM_EASE);
        p.x += (side.x - p.x) * k;
        p.z += (side.z - p.z) * k;
      }
      p.y = mumAt.y + 0.12 * Math.sin(t * 1.8) + 0.5 * joy;
      const off = Math.max(0, whirl.since - MUM_OFF), fly = Math.min(1, off / 0.5), ahead = v3(f.along);
      mum.object.position.copy(ahead).multiplyScalar(7 * off * off).setY(5 * off + 1.5 * off * off);
      const look = Math.atan2(-(to.z - p.z), to.x - p.x), on = Math.atan2(-ahead.z, ahead.x), swing = Math.atan2(Math.sin(on - look), Math.cos(on - look));
      mum.setPose({ turn: THREE.MathUtils.radToDeg(look + swing * fly), beak_open: 26 * joy, wing_flap: fly ? 50 + 35 * Math.sin(t * 16) : 50 * joy, eyes: near ? "happy" : "open" });
    }
    const over = level.kind === "pool", way = Math.atan2(f.along.y, f.along.x);
    // (pushing the water no harder than the duck does paddling, or it would all be foam)
    park.update(dt, over ? { pos: new THREE.Vector2(me.x, me.y), vel: new THREE.Vector2(Math.min(level.v, 2), 0).rotateAround(new THREE.Vector2(), way), heading: way, heaveVel: 0, bump: 0, squeak: level.squeak > lastSqueak + 1e-6 } : null, level.afloat);
    if (dt > 0) lastSqueak = level.squeak;
    hud.update(dt);
    placeCamera(dt);
    if (level.finished && !leaving && dt > 0) goToPool();
  };
  placeCamera(0);
  return { camera: cam, update, hooks: { level, ripplePeak: park.ripplePeak } };
}
