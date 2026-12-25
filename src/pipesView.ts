/**
 * Drawing the pipe ride (?level=pipes): the tubes and their joints, the flowing water, the duck and the lost things,
 * seen by the ride's camera (src/pipesCamera.ts), from the plughole to the kitchen sink.
 *
 * The rules live in src/pipes.ts; this file only draws them and wires up the controls.
 */
import * as THREE from "three";
import { Duck } from "./duck";
import { LOST, PIPES, PIPE_SPECS, PLUGHOLE, Pipe, PipesLevel } from "./pipes";
import { PipesCamera, type CamKind } from "./pipesCamera";
import { GamepadInput, TouchStick } from "./input";
import { glowingPaint, piece } from "./pipesArt";
import { PipesHud } from "./pipesHud";
import { PipesWater } from "./pipesWater";
import { BUTTONS_LOOK, PipeButtons } from "./pipesButtons";
import { bake, factor, GLOW, lightAt, makeSpecks, ROUTE_LIGHT, seeded, type BakedLight } from "./pipesLight";
import { Whiteout } from "./whiteout";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** How deep the duck sits in the pipes' water (units): deeper than the bath's 0.06, so from the chase camera behind and above it reads as sat in the water. */
const DUCK_SINK = 0.22;

/** The pipes' inside colours (everything else is painted in art/scenes/pipes_art.py). */
const COLOURS = { plastic: "#E4DED2", iron: "#8A8C93" };

/** How far below the kitchen sink's plughole its light starts to fill the picture (units). */
const BRIGHT_FROM = 4;

export interface PipesHooks {
  level: PipesLevel;
  /** Which camera is showing: above the drop or the chase in the pipes, and how far a blend has got (1 = done). */
  camera(): { kind: CamKind; blend: number };
  /** How deep under the pipes' water the camera is (units; negative = in the air). */
  cameraUnderWater(): number;
  /** How deep in the pipes' water the duck sits (units; negative = above it), and how far the water it measures against strays from the drawn water. */
  duckUnderWater(): { depth: number; drawnError: number };
  /** The water's clock, its foam, and the biggest jumps in it where two pipes meet. */
  water(): { time: number; edgeGap: number; ripples: boolean; foam: { ids: number[]; popped: number; atEnd: number }; joints: ReturnType<PipesWater["jointSteps"]> };
  /** Tallest live ripple on the current pipe's water (slow: tests only). */
  ripplePeak(): number;
  /** How far the kitchen's light has filled the picture (0..1). */
  whiteout(): number;
  /** The long pipe: its pieces drawn now, and its buttons (which piece, where, caught, showing). */
  wind(): { drawn: string[]; buttons: { pipe: string; s: number; angle: number; taken: boolean; shown: boolean }[] };
}

export function setupPipes(scene: THREE.Scene, renderer: THREE.WebGLRenderer, b: ToThree, params: URLSearchParams): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: PipesHooks } {
  const dir = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.z, -v.y); // a Blender direction in three.js axes
  // --- Lighting (src/pipesLight.ts): glowing water. The walls are lit once, here; only the lost things and buttons use scene lights ---
  scene.background = new THREE.Color(GLOW.air);
  scene.fog = new THREE.Fog(GLOW.air, GLOW.fogNear, GLOW.fogFar);
  scene.add(new THREE.HemisphereLight(GLOW.sky, GLOW.ground, GLOW.hemi));
  const key = new THREE.DirectionalLight(GLOW.key, GLOW.keyStrength);
  key.position.set(0, 1, 0.2); // (from high above, a little to one side)
  scene.add(key);
  const lamp = new THREE.PointLight(GLOW.key, 4, 10, 1.4); // follows the camera, so the lost things keep some shape
  scene.add(lamp);

  // The long pipe: ?buttons=N to catch (0: straight home), ?seed=N for its twists (fixed in test mode, new each visit otherwise)
  const need = params.has("buttons") ? Number(params.get("buttons")) : undefined;
  const seed = params.has("seed") ? Number(params.get("seed")) : params.has("test") ? 1 : Math.floor(Math.random() * 1e6);
  const level = new PipesLevel({ need, seed });
  /** Up into the kitchen, keeping the rest of the address (test mode, water...); it fades in from the ride's white light. */
  const goToKitchen = () => {
    const next = new URLSearchParams(location.search);
    next.set("level", "kitchen");
    next.set("from", "pipes");
    location.search = next.toString();
  };
  let leaving = false;
  // Back from the kitchen, the browser may bring this page back just as it was left (all light, the ride over): ride again
  addEventListener("pageshow", (e) => { if (e.persisted) { leaving = false; level.restart(); } });

  // --- The lights: the bathroom down the plughole, the glowing water all along, the kitchen's light at the top of the spiral ---
  const lights: BakedLight[] = [];
  const addLight = (pos: THREE.Vector3, color: string, strength: number, reach: number, wrap: number) =>
    lights.push({ pos, color: factor(color), strength, reach, wrap });
  {
    // From the top of the plughole's shaft, down to the waste pipe below it
    const land = level.pipes[0].at(level.landAt), l = ROUTE_LIGHT.plughole;
    const top = land.pos.z - (PIPES.radius - PIPES.depth) + PIPES.fallFrom;
    addLight(b(PLUGHOLE.x, PLUGHOLE.y, top), l.color, l.strength, l.reach, 0.6);
  }
  const spiral = level.pipes[level.pipeIndex("spiral")], sinkEnd = spiral.at(spiral.length);
  { const end = sinkEnd.pos, l = ROUTE_LIGHT.kitchen; addLight(b(end.x, end.y, end.z), l.color, l.strength, l.reach, 0.5); }
  const rand = seeded(7);
  const specks: THREE.Vector3[] = [];
  /** The glow lights along a pipe's water (and specks drifting over it, if given somewhere to put them). */
  const glowAlong = (pipe: Pipe, out: BakedLight[], speckOut?: THREE.Vector3[], r = rand, upTo = pipe.length) => {
    const R = PIPES.radius;
    for (let s = 1; s < pipe.length && s <= upTo; s += GLOW.glowEvery) {
      const p = pipe.at(s);
      const w = p.pos.clone().addScaledVector(p.up, -R + PIPES.depth + 0.1);
      out.push({ pos: b(w.x, w.y, w.z), color: factor(GLOW.glow), strength: GLOW.glowStrength, reach: GLOW.glowReach, wrap: 1 });
      for (let k = 0; speckOut && k < 2; k++) {
        const q = pipe.at(s + k * 1.2);
        const at = q.pos.clone().addScaledVector(q.up, -R + PIPES.depth + 0.3 + r() * (R - 0.15)).addScaledVector(q.right, (r() - 0.5) * 2);
        speckOut.push(b(at.x, at.y, at.z));
      }
    }
  };
  // (the fixed pipes; the long pipe's pieces are lit as they're made)
  const fixedPipes = level.pipes.slice(0, PIPE_SPECS.length);
  for (const pipe of fixedPipes) glowAlong(pipe, lights, specks);
  // (and the first glow of the long pipe, which always sets off from the bath's pipe the same way)
  glowAlong(level.pipes[level.wind.pieces[0]], lights, undefined, undefined, 1);
  const speckCloud = makeSpecks(specks);
  scene.add(speckCloud);

  // --- Pipes: tubes seen from inside (the near side drops away when the camera is outside), rings, water ---
  /** A pipe's tube, lit by `lit`, and its joints; returns what it added to the scene. */
  const drawPipe = (pipe: Pipe, lit: BakedLight[]): THREE.Object3D[] => {
    const R = PIPES.radius;
    const tube = new THREE.Mesh(
      tubeGeometry(pipe, b, dir),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }),
    );
    // How near the water each point of the wall is (1 at the bottom, 0 from halfway up), for the water's bounce light
    const centres = pipe.samples.map((p) => ({ pos: b(p.pos.x, p.pos.y, p.pos.z), up: dir(p.up) }));
    const lowAt = (v: THREE.Vector3) => {
      let best = centres[0], bd = Infinity;
      for (const ctr of centres) { const d = ctr.pos.distanceToSquared(v); if (d < bd) { bd = d; best = ctr; } }
      const h = v.clone().sub(best.pos).dot(best.up) / R; // -1 bottom .. 1 roof
      return 1 - THREE.MathUtils.smoothstep(h, -0.9, 0.2);
    };
    bake(tube, COLOURS[pipe.spec.kind], lit, lowAt, true);
    scene.add(tube);

    // Joints every couple of units, for a sense of speed: riveted iron bands, plastic push-fit lips.
    // Each is lit where it stands, upright to the pipe (so the rivets sit the same way round every time)
    const count = Math.floor(pipe.length / 2.2);
    const rings = new THREE.InstancedMesh(piece(`joint_${pipe.spec.kind}`), new THREE.MeshBasicMaterial({ vertexColors: true }), count);
    const m = new THREE.Matrix4(), ringLit = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const p = pipe.at((i + 0.5) * 2.2);
      const along = dir(p.tangent).normalize(), upward = dir(p.up), side = new THREE.Vector3().crossVectors(upward, along).normalize();
      upward.crossVectors(along, side);
      m.makeBasis(side, upward, along).setPosition(b(p.pos.x, p.pos.y, p.pos.z));
      rings.setMatrixAt(i, m);
      rings.setColorAt(i, lightAt(b(p.pos.x, p.pos.y, p.pos.z), null, 0.5, lit, ringLit));
    }
    scene.add(rings);
    return [tube, rings];
  };
  const fixedDrawn = fixedPipes.map((pipe) => drawPipe(pipe, lights));

  // --- The plughole: a shaft straight down into the bath's waste pipe, with the whirlpool at its top ---
  const landing = level.pipes[0].at(level.landAt);
  const landWater = landing.pos.z - (PIPES.radius - PIPES.depth);
  const whirlZ = landWater + PIPES.fallFrom + 0.3;
  const shaftR = 1.1, shaftBottom = landing.pos.z + PIPES.radius * 0.6;
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(shaftR, shaftR, whirlZ - shaftBottom, 24, 1, true),
    new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }),
  );
  shaft.position.copy(b(PLUGHOLE.x, PLUGHOLE.y, (whirlZ + shaftBottom) / 2));
  bake(shaft, COLOURS.plastic, lights, () => 0, true);
  scene.add(shaft);
  // Push-fit joints down the shaft, so the fall has something to rush past
  {
    const n = Math.floor((whirlZ - shaftBottom - 1) / 1.6);
    const shaftJoints = new THREE.InstancedMesh(piece("joint_plastic"), new THREE.MeshBasicMaterial({ vertexColors: true }), n);
    const m = new THREE.Matrix4(), lit = new THREE.Color(), s = (shaftR) / PIPES.radius;
    for (let i = 0; i < n; i++) {
      const at = b(PLUGHOLE.x, PLUGHOLE.y, whirlZ - 1 - i * 1.6);
      // The joint's axis (its local z) straight up the shaft, sized to the shaft
      m.makeBasis(new THREE.Vector3(s, 0, 0), new THREE.Vector3(0, 0, -s), new THREE.Vector3(0, s, 0)).setPosition(at);
      shaftJoints.setMatrixAt(i, m);
      shaftJoints.setColorAt(i, lightAt(at, null, 0, lights, lit));
    }
    scene.add(shaftJoints);
  }
  const whirl = new THREE.Mesh(
    new THREE.RingGeometry(shaftR * 0.55, shaftR * 2.6, 40, 3).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: GLOW.water, map: makeSwirlTexture(), side: THREE.DoubleSide }),
  );
  whirl.position.copy(b(PLUGHOLE.x, PLUGHOLE.y, whirlZ));
  scene.add(whirl);
  // The plughole's chrome flange, round the top of the shaft
  // (lit by the bathroom above, so it keeps its own bright paint rather than the pipes' baked light)
  const flange = new THREE.Mesh(piece("flange"), new THREE.MeshBasicMaterial({ vertexColors: true }));
  flange.position.copy(b(PLUGHOLE.x, PLUGHOLE.y, whirlZ - 0.05));
  scene.add(flange);
  // The waste pipe's capped upstream end, and the kitchen sink's plughole seen from below, at the top of the spiral,
  // bright with kitchen light through its strainer
  for (const [name, at, inward] of [["bath", level.pipes[0].samples[0], 1], ["kitchen", sinkEnd, -1]] as const) {
    const cap = new THREE.Mesh(piece(`cap_${name}`).clone(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: name !== "kitchen" }));
    cap.position.copy(b(at.pos.x, at.pos.y, at.pos.z));
    cap.lookAt(cap.position.clone().add(dir(at.tangent).multiplyScalar(inward)));
    if (name === "bath") bake(cap, null, lights, () => 0.3);
    scene.add(cap);
  }
  const whiteout = new Whiteout(scene);

  // Lost things, lying where they washed up, glowing a little so they catch the eye
  const lostPaint = glowingPaint(0.45);
  const lostMeshes = LOST.map((l) => {
    const mesh = new THREE.Mesh(piece(`lost_${l.name}`), lostPaint);
    mesh.scale.setScalar(1.6);
    const p = level.pipes[level.pipeIndex(l.pipe)].at(l.s), a = THREE.MathUtils.degToRad(l.angle);
    const out = p.up.clone().multiplyScalar(-Math.cos(a)).addScaledVector(p.right, Math.sin(a));
    const at = p.pos.clone().addScaledVector(out, PIPES.radius - PIPES.depth - 0.2); // bobbing on the water, where the duck rides
    mesh.position.copy(b(at.x, at.y, at.z));
    scene.add(mesh);
    return { name: l.name, mesh };
  });

  // The to-do list, and the long pipe's button count (src/pipesHud.ts)
  const hud = new PipesHud(level, BUTTONS_LOOK.homeShow);

  // The water: sheets down the pipes (src/pipesWater.ts)
  // Live ripples as in the bath (off with ?water=flat, as most play tests run), read back at once in test mode
  const water = new PipesWater(level, scene, renderer, b, lights, { ripples: params.get("water") !== "flat", sync: params.has("test") });

  // --- The long pipe: each piece is drawn (tube, joints, glow, specks, water, its button) once the piece after it
  // has been made, lit by its own glow and its neighbours' so the joins match; dropped once it's behind the duck ---
  const buttons = new PipeButtons(level, scene, b);
  const drawn = new Map<number, THREE.Object3D[]>();
  const undraw = (objs: THREE.Object3D[]) => {
    for (const o of objs) {
      scene.remove(o);
      if (o instanceof THREE.InstancedMesh) o.dispose(); // (its joint geometry is shared)
      else if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
        o.geometry.dispose();
        const m = o.material as THREE.MeshBasicMaterial;
        m.map?.dispose();
        m.dispose();
      }
    }
  };
  /** The long pipe has found its way home through piece `last`: draw the pipes after it again, lit and flowing on from it. */
  const joinHome = (last: Pipe) => {
    const lit = [...lights];
    glowAlong(last, lit);
    for (let i = level.pipeIndex(last.spec.next); i >= 0; i = level.pipeIndex(level.pipes[i].spec.next)) {
      // (only the first one's walls are near enough to catch the new light)
      if (level.pipes[i].spec.name === last.spec.next) {
        undraw(fixedDrawn[i]);
        fixedDrawn[i] = drawPipe(level.pipes[i], lit);
      }
      water.removePipe(i);
      water.addPipe(i, lit);
    }
  };
  const syncWind = () => {
    for (const [i, objs] of drawn) {
      if (!level.retired.has(i)) continue;
      undraw(objs);
      water.removePipe(i);
      drawn.delete(i);
    }
    buttons.dropRetired();
    level.wind.pieces.forEach((i, k) => {
      if (drawn.has(i) || !level.wind.showing(k)) return;
      const pipe = level.pipes[i];
      const next = level.pipeIndex(pipe.spec.next);
      if (next < 0) return;
      const prev = k > 0 ? level.pipes[level.wind.pieces[k - 1]] : level.pipes[0];
      const lit: BakedLight[] = [];
      const speckPts: THREE.Vector3[] = [];
      glowAlong(prev, lit);
      glowAlong(pipe, lit, speckPts, seeded(i + 11));
      glowAlong(level.pipes[next], lit);
      const objs = drawPipe(pipe, lit);
      const cloud = makeSpecks(speckPts);
      scene.add(cloud);
      objs.push(cloud);
      water.addPipe(i, lit);
      drawn.set(i, objs);
      buttons.addPipe(i, pipe);
      if (next < PIPE_SPECS.length) joinHome(pipe);
    });
  };
  syncWind();

  // --- The duck ---
  const duck = new Duck(0.5);
  scene.add(duck.object);
  const basis = new THREE.Matrix4();

  // --- Controls: arrows/WASD (up paddles on, left/right climbs the walls), space squeaks, R starts again ---
  addEventListener("keydown", (e) => { if (e.code === "KeyR") level.restart(); else level.keyDown(e.code); });
  addEventListener("keyup", (e) => level.keyUp(e.code));
  const touch = new TouchStick(document.body, () => level.squeakNow());
  const pad = new GamepadInput(() => level.squeakNow());
  addEventListener("blur", () => { level.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.squeakNow(); });
  const hint = document.getElementById("hint");
  if (hint) hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to paddle and climb the walls · Tap to squeak"
    : "Up to paddle · Left/Right to climb the walls · Space to squeak · R to start again";

  // --- The camera (src/pipesCamera.ts) ---
  const chase = new PipesCamera(level, b, { shaft: { top: whirlZ, water: landWater, downstream: landing.tangent }, aspect: innerWidth / innerHeight });
  const cam = chase.cam;

  const placeCamera = (dt: number) => {
    chase.update(dt);
    lamp.position.copy(cam.position);
  };

  const update = (dt: number) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    level.setStick(stick.x, stick.y);
    level.step(dt);
    // The picture fills with the kitchen's light as the duck nears the sink's plughole; there the kitchen takes over
    if (level.rideOver && !leaving && dt > 0) { leaving = true; goToKitchen(); }
    whiteout.show = level.pipe === level.pipeIndex("spiral") ? Math.max(0, 1 - (spiral.length - level.s) / BRIGHT_FROM) ** 2 : 0;
    syncWind();
    hud.update(dt);
    buttons.update();
    speckCloud.position.y = 0.12 * Math.sin(level.t * 0.8); // the specks hover gently
    water.update(dt);
    whirl.rotation.y -= 2.5 * dt; // the whirlpool keeps turning overhead
    for (const { name, mesh } of lostMeshes) {
      mesh.visible = !level.found.has(name);
      mesh.rotation.y += dt * 1.5; // a slow turn, so they catch the eye
    }
    // The duck: sat on the water, upright to it, beak along the flow
    const { pos, forward, up } = level.pose();
    const t = level.t;
    const sq = level.squeak > 0 ? Math.sin(level.squeak * Math.PI) : 0;
    const flying = level.mode === "fall", surfing = !!level.surfing;
    duck.object.rotation.set(0, 0, 0);
    duck.setPose({
      squash: 1 - 0.18 * sq + 0.03 * Math.sin(t * 2.1),
      beak_open: 26 * sq + (flying ? 20 : 0),
      eyes: flying ? "wide" : surfing || sq > 0.3 ? "happy" : "open",
      head_pitch: -10 * sq,
      tail_lift: 12 * sq + (surfing ? 15 : 0),
      lean: (surfing ? 8 : 3) + water.float.pitch + water.float.wavePitch, // rocks on its own ripples, as in the bath
      wing_flap: flying ? 55 : surfing ? 25 + 10 * Math.sin(t * 12) : 22 * sq,
    });
    const f = dir(forward).normalize(), u = dir(up);
    u.addScaledVector(f, -u.dot(f)).normalize();
    basis.makeBasis(f, u, new THREE.Vector3().crossVectors(f, u));
    duck.object.quaternion.setFromRotationMatrix(basis);
    // Sat on the water, bobbing on its ripples along the water's up
    const bob = flying ? 0 : water.float.height;
    // In a pipe it floats on the water as drawn (lifted by surges, banked round bends), sunk as deep as in the bath
    const onWater = level.mode === "pipe" ? water.surfaceAt(level.pipe, level.s, level.angle) : undefined;
    if (onWater) duck.object.position.copy(dir(onWater.pos.addScaledVector(onWater.up, bob - DUCK_SINK)));
    else duck.object.position.copy(b(pos.x + up.x * bob, pos.y + up.y * bob, pos.z - DUCK_SINK + up.z * bob));
    placeCamera(dt);
  };

  placeCamera(0);
  return { camera: cam, update, hooks: { level, camera: () => ({ kind: chase.kind, blend: chase.blend }), cameraUnderWater: () => water.depthAt(new THREE.Vector3(cam.position.x, -cam.position.z, cam.position.y)),
    duckUnderWater: () => {
      // (against the drawn water under it; surfaceError checks that is where the water is drawn)
      const at = level.mode === "pipe" ? water.surfaceAt(level.pipe, level.s, level.angle) : undefined;
      if (!at) return { depth: NaN, drawnError: NaN };
      const p = duck.object.position, duckAt = new THREE.Vector3(p.x, -p.z, p.y);
      return { depth: at.pos.sub(duckAt).dot(at.up), drawnError: water.surfaceError(level.pipe) };
    }, water: () => ({ time: water.time, edgeGap: level.mode === "pipe" ? water.edgeGap(level.pipe) : NaN, ripples: water.ripples, foam: water.soapState(), joints: water.jointSteps() }), ripplePeak: () => water.ripplePeak(),
    whiteout: () => whiteout.show,
    wind: () => ({
      drawn: [...drawn.keys()].map((i) => level.pipes[i].spec.name),
      buttons: level.wind.buttons.map((btn) => ({ pipe: level.pipes[btn.pipe].spec.name, s: btn.s, angle: btn.angle, taken: btn.taken, shown: buttons.shown(btn) })),
    }) } };
}

/**
 * A pipe's wall: rings of points upright to the pipe (three a unit), so that where two pipes meet their last and first
 * rings are the same and no gap shows between them. Normals point out.
 */
function tubeGeometry(pipe: Pipe, b: ToThree, dir: (v: THREE.Vector3) => THREE.Vector3): THREE.BufferGeometry {
  const rows = Math.ceil(pipe.length * 3), round = 24, pos: number[] = [], nor: number[] = [], idx: number[] = [];
  for (let r = 0; r <= rows; r++) {
    const p = pipe.at((r / rows) * pipe.length), at = b(p.pos.x, p.pos.y, p.pos.z), up = dir(p.up), right = dir(p.right);
    for (let c = 0; c <= round; c++) {
      const a = (c / round) * 2 * Math.PI;
      const out = up.clone().multiplyScalar(-Math.cos(a)).addScaledVector(right, Math.sin(a));
      nor.push(out.x, out.y, out.z);
      pos.push(at.x + PIPES.radius * out.x, at.y + PIPES.radius * out.y, at.z + PIPES.radius * out.z);
      if (r === rows || c === round) continue;
      const i = r * (round + 1) + c, j = i + round + 1;
      idx.push(i, j, i + 1, i + 1, j, j + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}

/** A spiral of pale streaks for the whirlpool's water. */
function makeSwirlTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#FFFFFF";
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "#CFEFF4";
  g.lineWidth = 5;
  for (let arm = 0; arm < 5; arm++) {
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const r = 8 + i * 1.4, a = (arm * 2 * Math.PI) / 5 + i * 0.09;
      const x = 64 + r * Math.cos(a), y = 64 + r * Math.sin(a);
      if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
