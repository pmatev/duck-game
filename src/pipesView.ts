/**
 * Drawing the pipes grey-box (?level=pipes): placeholder tubes, flowing water sheets, the brick
 * chamber with its wave pool, seen by the mixed camera (src/pipesCamera.ts).
 *
 * The rules live in src/pipes.ts; this file only draws them and wires up the controls.
 */
import * as THREE from "three";
import { Duck } from "./duck";
import { CAMERA_DISTANCE } from "./camera";
import { STUB_Z } from "./pipesLayout";
import { CHAMBER, DAMS, GRATE, LEDGE, LOST, PIPES, PIPE_SPECS, PLUGHOLE, Pipe, PipesLevel, STREAM, radiusOf } from "./pipes";
import { GARDEN, makeGarden } from "./pipesGarden";
import { PIPE_CAM, PipesCamera, type CamKind } from "./pipesCamera";
import { GamepadInput, TouchStick } from "./input";
import { glowingPaint, piece, placedPiece } from "./pipesArt";
import { PipesHud } from "./pipesHud";
import type { FallSpot } from "./pipesFlow";
import { PipesWater } from "./pipesWater";
import { BUTTONS_LOOK, PipeButtons } from "./pipesButtons";
import { bake, factor, GLOW, lightAt, makeSpecks, ROUTE_LIGHT, seeded, type BakedLight } from "./pipesLight";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** How deep the duck sits in the pipes' water (units): deeper than the bath's 0.06, so from the chase camera behind and above it reads as sat in the water. */
const DUCK_SINK = 0.22;

/** The pipes' inside colours, and the daylight (everything else is painted in art/scenes/pipes_art.py). */
const COLOURS = { plastic: "#E4DED2", iron: "#8A8C93", clay: "#D08A66", daylight: "#FFF6D8" };

export interface PipesHooks {
  level: PipesLevel;
  /** Which camera is showing: the chase camera in a pipe, or the fixed one over the chamber, and how far a blend has got (1 = done). */
  camera(): { kind: CamKind; blend: number };
  /** How deep under the pipes' water the camera is (units; negative = in the air). */
  cameraUnderWater(): number;
  /** How deep in the pipes' water the duck sits (units; negative = above it), and how far the water it measures against strays from the drawn water. */
  duckUnderWater(): { depth: number; drawnError: number };
  /** Which chamber walls are cut down to a low parapet (the ones between the camera and the water). */
  cutWalls(): string[];
  /** The water's look (?flow=), its clock, and where the falls into the chamber land. */
  water(): { time: number; edgeGap: number; falls: FallSpot[]; ripples: boolean; foam: { chamber: number; pipe: number; popped: number; pipeAtEnd: number } };
  /** Tallest live ripple on the chamber's and the current pipe's water (slow: tests only). */
  ripplePeak(): { chamber: number; pipe: number };
  /** The long pipe: its pieces drawn now, and its buttons (which piece, where, caught, showing). */
  wind(): { drawn: string[]; buttons: { pipe: string; s: number; angle: number; taken: boolean; shown: boolean }[] };
}

export function setupPipes(scene: THREE.Scene, renderer: THREE.WebGLRenderer, b: ToThree, params: URLSearchParams): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: PipesHooks } {
  const dir = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.z, -v.y); // a Blender direction in three.js axes
  // --- Lighting (src/pipesLight.ts): glowing water. The walls are lit once, here; only the socks and caps use scene lights ---
  scene.background = new THREE.Color(GLOW.air);
  scene.fog = new THREE.Fog(GLOW.air, GLOW.fogNear, GLOW.fogFar);
  scene.add(new THREE.HemisphereLight(GLOW.sky, GLOW.ground, GLOW.hemi));
  const sun = new THREE.DirectionalLight(GLOW.key, GLOW.keyStrength);
  sun.position.copy(b(33, -6, 30));
  sun.target.position.copy(b(33, 0, 0));
  scene.add(sun, sun.target);
  const lamp = new THREE.PointLight(GLOW.key, 4, 10, 1.4); // follows the camera, so the socks keep some shape
  scene.add(lamp);

  // Screen-up on the chamber's water: the same three-quarter angle as the bath
  const offset = b(6.8, -5.6, 7.6).sub(b(-0.4, 3.1, 0.9)).multiplyScalar(CAMERA_DISTANCE * PIPE_CAM.chamberZoom * (Number(params.get("zoom")) || 1));
  // The long pipe: ?buttons=N to catch (0: straight home), ?seed=N for its twists (fixed in test mode, new each visit otherwise)
  const need = params.has("buttons") ? Number(params.get("buttons")) : undefined;
  const seed = params.has("seed") ? Number(params.get("seed")) : params.has("test") ? 1 : Math.floor(Math.random() * 1e6);
  // Two levels (Peter's split): ?level=pipes is the ride, from the plughole to the spout; ?level=hub the chamber
  const part = params.get("level") === "hub" ? "hub" : "ride";
  const level = new PipesLevel(new THREE.Vector2(-offset.x, offset.z), { need, seed, part });
  /** Off to the other level, keeping the rest of the address (test mode, water, seed...). */
  const goTo = (to: "pipes" | "hub") => {
    const next = new URLSearchParams(location.search);
    next.set("level", to);
    location.search = next.toString();
  };
  // At the hub's finale, "Ride again" goes back up to the plughole: the ride level
  const rideAgain = () => (part === "hub" ? goTo("pipes") : level.rideAgain());
  let leaving = false;

  // --- The lights: the bathroom down the plughole, the glowing water all along, daylight at the outfall ---
  const c = CHAMBER;
  const lights: BakedLight[] = [];
  const addLight = (pos: THREE.Vector3, color: string, strength: number, reach: number, wrap: number) =>
    lights.push({ pos, color: factor(color), strength, reach, wrap });
  {
    // From the top of the plughole's shaft, down to the waste pipe below it
    const land = level.pipes[0].at(level.landAt), l = ROUTE_LIGHT.plughole;
    const top = land.pos.z - (PIPES.radius - PIPES.depth) + PIPES.fallFrom;
    addLight(b(PLUGHOLE.x, PLUGHOLE.y, top), l.color, l.strength, l.reach, 0.6);
  }
  const outfall = level.pipes[level.pipeIndex("outfall")];
  { const end = outfall.at(outfall.length).pos, l = ROUTE_LIGHT.daylight; addLight(b(end.x, end.y, end.z), l.color, l.strength, l.reach, 0.5); }
  const rand = seeded(7);
  const specks: THREE.Vector3[] = [];
  /** The glow lights along a pipe's water (and specks drifting over it, if given somewhere to put them). */
  const glowAlong = (pipe: Pipe, out: BakedLight[], speckOut?: THREE.Vector3[], r = rand) => {
    const R = radiusOf(pipe.spec);
    for (let s = 1; s < pipe.length; s += GLOW.glowEvery) {
      const p = pipe.at(s);
      const w = p.pos.clone().addScaledVector(p.up, -R + PIPES.depth + 0.1);
      out.push({ pos: b(w.x, w.y, w.z), color: factor(GLOW.glow), strength: GLOW.glowStrength, reach: GLOW.glowReach, wrap: 1 });
      for (let k = 0; speckOut && k < 2; k++) {
        const q = pipe.at(s + k * 1.2);
        const at = q.pos.clone().addScaledVector(q.up, -R + PIPES.depth + 0.3 + r() * (R - 0.15)).addScaledVector(q.right, (r() - 0.5) * 2 * (R / PIPES.radius));
        speckOut.push(b(at.x, at.y, at.z));
      }
    }
  };
  // (the fixed pipes; the long pipe's pieces are lit as they're made)
  const fixedPipes = level.pipes.slice(0, PIPE_SPECS.length);
  for (const pipe of fixedPipes) glowAlong(pipe, lights, specks);
  for (let x = c.minX + 1.5; x < c.maxX; x += GLOW.chamberEvery) for (let y = c.minY + 1.5; y < c.maxY; y += GLOW.chamberEvery) {
    addLight(b(x, y, c.z), GLOW.glow, GLOW.glowStrength * 0.8, GLOW.chamberReach, 1);
    specks.push(b(x + rand() * 2, y + rand() * 2, c.z + 0.3 + rand() * 2));
  }
  // Socks stay bright and warm in the blue glow: they're the things to bump
  const sockMaterial = glowingPaint(GLOW.sockGlow); // stripy socks (art/scenes/pipes_art.py), glowing their own colours
  const speckCloud = makeSpecks(specks);
  scene.add(speckCloud);

  // --- Pipes: tubes seen from inside (the near side drops away when the camera is outside), rings, water ---
  /** The joints only show from inside the pipes: seen from the chamber's camera, a pipe is an open half-pipe, cut away like the walls. */
  const joints: THREE.Object3D[] = [];
  /** A pipe's tube, lit by `lit`, and its joints; returns what it added to the scene. */
  const drawPipe = (pipe: Pipe, lit: BakedLight[]): THREE.Object3D[] => {
    const R = radiusOf(pipe.spec);
    const curve = new THREE.CatmullRomCurve3(pipe.spec.points.map(([x, y, z]) => b(x, y, z)), false, "centripetal");
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.ceil(pipe.length * 3), R, 24, false),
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

    // Joints every couple of units, for a sense of speed: riveted iron bands, plastic push-fit lips, clay sockets.
    // Each is lit where it stands, upright to the pipe (so the rivets sit the same way round every time)
    const count = Math.floor(pipe.length / 2.2);
    const rings = new THREE.InstancedMesh(piece(`joint_${pipe.spec.kind}`), new THREE.MeshBasicMaterial({ vertexColors: true }), count);
    const m = new THREE.Matrix4(), ringLit = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const p = pipe.at((i + 0.5) * 2.2);
      const along = dir(p.tangent).normalize(), upward = dir(p.up), side = new THREE.Vector3().crossVectors(upward, along).normalize();
      upward.crossVectors(along, side);
      const k = R / PIPES.radius; // (narrow pipes get narrower joints)
      m.makeBasis(side.multiplyScalar(k), upward.multiplyScalar(k), along).setPosition(b(p.pos.x, p.pos.y, p.pos.z));
      rings.setMatrixAt(i, m);
      rings.setColorAt(i, lightAt(b(p.pos.x, p.pos.y, p.pos.z), null, 0.5, lit, ringLit));
    }
    scene.add(rings);
    joints.push(rings);
    return [tube, rings];
  };
  for (const pipe of fixedPipes) drawPipe(pipe, lights);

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
  // Capped upstream ends: the waste pipe's screw cap, the washing machine's porthole with laundry behind the glass,
  // and the kitchen sink's plughole seen from below, bright with kitchen light through its strainer
  for (const name of ["bath", "washer", "kitchen"] as const) {
    const first = level.pipes[level.pipeIndex(name)].samples[0];
    const cap = new THREE.Mesh(piece(`cap_${name}`).clone(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: name !== "kitchen" }));
    cap.position.copy(b(first.pos.x, first.pos.y, first.pos.z));
    cap.lookAt(cap.position.clone().add(dir(first.tangent)));
    if (name !== "kitchen") bake(cap, null, lights, () => 0.3);
    scene.add(cap);
  }

  // The gutter's top end: capped, with a short shaft up through its crown to the drain grate in the lawn,
  // and the rainy garden outside (shown only while the duck is near the grate, so it never hides the chamber)
  const gutterPipe = level.pipes[level.pipeIndex("gutter")];
  {
    const first = gutterPipe.samples[0], R = PIPES.gutterRadius;
    const cap = new THREE.Mesh(new THREE.CircleGeometry(R, 20), new THREE.MeshLambertMaterial({ color: COLOURS.iron }));
    cap.position.copy(b(first.pos.x, first.pos.y, first.pos.z));
    cap.lookAt(cap.position.clone().add(dir(first.tangent)));
    scene.add(cap);
    const bottom = first.pos.z + R * 0.5;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.85, R * 0.85, GRATE.z - bottom, 16, 1, true),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
    shaft.position.copy(b(GRATE.x, GRATE.y, (GRATE.z + bottom) / 2));
    bake(shaft, COLOURS.iron, lights, () => 0, true);
    scene.add(shaft);
  }
  const garden = makeGarden(b);
  scene.add(garden.group);
  const rainySky = new THREE.Color(GARDEN.sky), sunnySky = new THREE.Color(GARDEN.sunnySky), pipeAir = new THREE.Color(GLOW.air);
  const gardenFog = new THREE.Fog(GARDEN.sky, GARDEN.fogNear, GARDEN.fogFar), pipeFog = scene.fog;

  // The kitchen pipe's air vent (a dark grate in the floor) and the bubble it burps
  const kitchenPipe = level.pipes[level.pipeIndex("kitchen")];
  const ventS = kitchenPipe.length - PIPES.ventAt;
  {
    const v = kitchenPipe.at(ventS);
    const grate = new THREE.Mesh(piece("vent").clone(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    const floor = v.pos.clone().addScaledVector(v.up, -(PIPES.radius - 0.02));
    grate.position.copy(b(floor.x, floor.y, floor.z));
    grate.lookAt(grate.position.clone().add(dir(v.up)));
    bake(grate, null, lights, () => 1);
    scene.add(grate);
  }
  const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.7, 16, 12), new THREE.MeshLambertMaterial({ color: "#F4FBFC", transparent: true, opacity: 0.75 }));
  bubble.visible = false;
  scene.add(bubble);
  let bubbleAge = Infinity;

  // Echo squeak: a ring round each pipe's mouth that lights up when a squeak's echo comes back from somewhere new
  const echoRings = (["kitchen", "washer", "gutter", "outfall"] as const).map((name) => {
    const p = level.pipes[level.pipeIndex(name)];
    const m = name === "outfall" ? p.samples[0] : p.samples[p.samples.length - 1];
    // Just out from the wall and wider than the mouth's brick arch, so the collar and arch never hide the glow
    const ring = new THREE.Mesh(new THREE.TorusGeometry(radiusOf(p.spec) + 0.6, 0.16, 8, 32), new THREE.MeshBasicMaterial({ color: "#FFE7A0", transparent: true, opacity: 0, fog: false }));
    const intoChamber = name === "outfall" ? -0.35 : 0.35; // the outfall flows out of the chamber, the others into it
    ring.position.copy(b(m.pos.x, m.pos.y, m.pos.z)).addScaledVector(dir(m.tangent).normalize(), intoChamber);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir(m.tangent));
    scene.add(ring);
    return { name, ring };
  });

  // --- The chamber: brick walls with arched pipe mouths (a wall between the camera and the water is cut down
  // to a low parapet, like a doll's house), collars where the pipes come in, the socks, the outfall, daylight ---
  const paint = new THREE.MeshBasicMaterial({ vertexColors: true });
  const nearWater = (v: THREE.Vector3) => 1 - THREE.MathUtils.smoothstep(v.y - c.z, 0, 3);
  const bakedPiece = (name: string) => {
    const mesh = placedPiece(name, paint);
    bake(mesh, null, lights, nearWater);
    scene.add(mesh);
    return mesh;
  };
  /** Each wall, full height and cut away, and when the camera is behind it (Blender xy). */
  const walls = ([["N", (_x: number, y: number) => y > c.maxY], ["S", (_x: number, y: number) => y < c.minY],
    ["W", (x: number) => x < c.minX], ["E", (x: number) => x > c.maxX]] as const).map(([side, behind]) => ({
    side, full: bakedPiece(`wall_${side}`), low: bakedPiece(`wall_${side}_low`), behind: behind as (x: number, y: number) => boolean,
  }));
  const cutWalls = () => {
    const x = cam.position.x, y = -cam.position.z;
    for (const w of walls) { const cut = w.behind(x, y); w.full.visible = !cut; w.low.visible = cut; }
  };
  for (const name of ["spout", "outfall", "kitchen", "washer", "gutter"]) bakedPiece(`mouth_${name}`);
  const hole = (x: number, y: number, z: number, normal: THREE.Vector3, r = PIPES.radius * 0.9) => {
    // Both sides: with its wall cut away, the camera sees a stub's mouth from behind, a dark pipe end in its collar
    const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color: GLOW.mouth, side: THREE.DoubleSide }));
    disc.position.copy(b(x, y, z)).add(normal.clone().multiplyScalar(0.02));
    disc.lookAt(disc.position.clone().add(normal));
    scene.add(disc);
  };
  // The high ledge: a stone shelf on brick pilasters along the south wall, above the gutter sock
  bakedPiece("ledge");
  // Lost things, lying where they washed up, glowing a little so they catch the eye
  const lostPaint = glowingPaint(0.45);
  const lostMeshes = LOST.map((l) => {
    const mesh = new THREE.Mesh(piece(`lost_${l.name}`), lostPaint);
    mesh.scale.setScalar(1.6);
    if (l.ledge) {
      mesh.position.copy(b((LEDGE.minX + LEDGE.maxX) / 2 + 0.9, LEDGE.minY + 0.5, LEDGE.z + 0.28));
    } else {
      const p = level.pipes[level.pipeIndex(l.pipe!)].at(l.s!);
      const a = THREE.MathUtils.degToRad(l.angle!);
      const out = p.up.clone().multiplyScalar(-Math.cos(a)).addScaledVector(p.right, Math.sin(a));
      const at = p.pos.clone().addScaledVector(out, radiusOf(level.pipes[level.pipeIndex(l.pipe!)].spec) - PIPES.depth - 0.2); // bobbing on the water, where the duck rides
      mesh.position.copy(b(at.x, at.y, at.z));
    }
    scene.add(mesh);
    return { name: l.name, mesh };
  });

  // The loose sock: floats on the chamber water until it's pushed into the outfall's mouth
  const looseSock = new THREE.Mesh(piece("sock"), sockMaterial);
  looseSock.scale.setScalar(0.78); // a smaller sock than the ones wedged in the pipes
  scene.add(looseSock);
  const socks = DAMS.map((d) => {
    const into = d.away > 0 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 0, 1); // Blender +y is three -z
    // A stub, until it leads somewhere (the gutter's downpipe is narrower, tucked under the high ledge)
    if (!level.pipes.some((p) => p.spec.name === d.name)) hole(d.x, d.y, c.z + STUB_Z, into, d.name === "gutter" ? 0.85 : PIPES.radius * 0.9);
    const sock = new THREE.Mesh(piece("sock"), sockMaterial);
    // Lying flat on the water across the pipe's mouth, its leg along the wall (it rides the water up and down)
    sock.rotation.z = Math.PI / 2;
    sock.position.copy(b(d.x, d.y, c.z)).add(into.clone().multiplyScalar(0.7));
    scene.add(sock);
    return sock;
  });
  const outEnd = level.pipes[level.pipeIndex("outfall")].samples.at(-1)!;
  const daylight = new THREE.Mesh(new THREE.CircleGeometry(PIPES.radius * 1.05, 32), new THREE.MeshBasicMaterial({ color: COLOURS.daylight, fog: false }));
  daylight.position.copy(b(outEnd.pos.x, outEnd.pos.y, outEnd.pos.z));
  daylight.lookAt(daylight.position.clone().sub(dir(outEnd.tangent)));
  scene.add(daylight);
  // The garden at the end: grass and daisies leaning over the pipe's mouth, against the daylight
  const mouthGarden = new THREE.Mesh(piece("garden"), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
  mouthGarden.position.copy(daylight.position).addScaledVector(dir(outEnd.tangent), -0.05);
  mouthGarden.quaternion.copy(daylight.quaternion);
  scene.add(mouthGarden);
  // From outside, in the garden: the outfall's last few units are a solid clay pipe poking out of the bank above
  // the stream, with its dark open mouth and a little fall of water pouring out of it
  const outfallPipe = level.pipes[level.pipeIndex("outfall")];
  const outShell = new THREE.Group();
  {
    const sun = [{ pos: b(70, -10, 30), color: factor("#FFF4DE"), strength: 1.4, reach: 80, wrap: 0.6 }];
    const pts: THREE.Vector3[] = [];
    for (let s = outfallPipe.length - PIPE_CAM.outfallShows; s <= outfallPipe.length + 0.01; s += 0.5) { const q = outfallPipe.at(s).pos; pts.push(b(q.x, q.y, q.z)); }
    const shell = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, PIPES.radius + 0.15, 24, false), new THREE.MeshBasicMaterial({ vertexColors: true }));
    bake(shell, COLOURS.clay, sun, () => 0);
    const end = outfallPipe.samples.at(-1)!;
    const mouth = new THREE.Mesh(new THREE.CircleGeometry(PIPES.radius + 0.15, 32), new THREE.MeshBasicMaterial({ color: GLOW.mouth }));
    mouth.position.copy(b(end.pos.x, end.pos.y, end.pos.z)).add(dir(end.tangent).multiplyScalar(-0.05));
    mouth.lookAt(mouth.position.clone().add(dir(end.tangent)));
    const lip = new THREE.Mesh(new THREE.TorusGeometry(PIPES.radius + 0.1, 0.18, 8, 32), new THREE.MeshBasicMaterial({ color: "#B8704F" }));
    lip.position.copy(b(end.pos.x, end.pos.y, end.pos.z));
    lip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir(end.tangent));
    // The water pouring over the lip into the stream
    const lipAt = end.pos.clone().addScaledVector(end.up, -(PIPES.radius - PIPES.depth)).addScaledVector(end.tangent, 0.4);
    const fallH = lipAt.z - STREAM.water;
    const fall = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.8, fallH, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: GLOW.water, transparent: true, opacity: 0.75, side: THREE.DoubleSide }));
    fall.position.copy(b(lipAt.x + 0.5 * end.tangent.x, lipAt.y + 0.5 * end.tangent.y, STREAM.water + fallH / 2));
    outShell.add(shell, mouth, lip, fall);
  }
  outShell.visible = false;
  scene.add(outShell);
  // A splash ring where the duck lands in the stream
  const splashRing = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.85, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0 }));
  scene.add(splashRing);
  let splashAge = Infinity;

  // The to-do list, the long pipe's button count and the finale's "Ride again" (src/pipesHud.ts)
  const hud = new PipesHud(level, rideAgain, BUTTONS_LOOK.homeShow);

  // The water: sheets down the pipes, falls into the chamber and its pool (src/pipesWater.ts)
  // Live ripples as in the bath (off with ?water=flat, as most play tests run), read back at once in test mode
  const water = new PipesWater(level, scene, renderer, b, lights, { ripples: params.get("water") !== "flat", sync: params.has("test") });

  // --- The long pipe: each piece is drawn (tube, joints, glow, specks, water, its button) once the piece after it
  // has been made, lit by its own glow and its neighbours' so the joins match; dropped once it's behind the duck ---
  const buttons = new PipeButtons(level, scene, b);
  const drawn = new Map<number, THREE.Object3D[]>();
  const syncWind = () => {
    for (const [i, objs] of drawn) {
      if (!level.retired.has(i)) continue;
      for (const o of objs) {
        scene.remove(o);
        if (joints.includes(o)) joints.splice(joints.indexOf(o), 1);
        if (o instanceof THREE.InstancedMesh) o.dispose(); // (its joint geometry is shared)
        else if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
          o.geometry.dispose();
          const m = o.material as THREE.MeshBasicMaterial;
          m.map?.dispose();
          m.dispose();
        }
      }
      water.removePipe(i);
      drawn.delete(i);
    }
    buttons.dropRetired();
    level.wind.pieces.forEach((i, k) => {
      if (drawn.has(i) || level.retired.has(i)) return;
      const pipe = level.pipes[i];
      const next = level.pipeIndex(pipe.spec.next);
      if (next < 0) return; // (not until the piece after it is made)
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
  const touch = new TouchStick(document.body, () => level.squeakAloud());
  // (at the finale, the pad's squeak button rides again)
  const pad = new GamepadInput(() => (level.finished ? rideAgain() : level.squeakAloud()));
  addEventListener("blur", () => { level.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.squeakAloud(); });
  const hint = document.getElementById("hint");
  if (hint) hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to paddle and climb the walls · Tap to squeak"
    : "Up to paddle · Left/Right to climb the walls · Space to squeak · R to start again";

  // --- The mixed camera (src/pipesCamera.ts) ---
  const mixed = new PipesCamera(level, b, { offset, shaft: { top: whirlZ, water: landWater, downstream: landing.tangent }, aspect: innerWidth / innerHeight });
  const cam = mixed.cam;

  /**
   * Out in the garden only the garden, the duck and the lights show: everything else is pipes and chamber, under
   * the lawn or inside the house. (Things the update shows and hides itself come right again on the next frame.)
   */
  const hiddenOutside = new Set<THREE.Object3D>();
  const showOnlyGarden = (on: boolean) => {
    if (!on) {
      for (const o of hiddenOutside) o.visible = true;
      hiddenOutside.clear();
      return;
    }
    for (const o of scene.children) {
      if (o === garden.group || o === outShell || o === splashRing || o === duck.object || o instanceof THREE.Light || !o.visible) continue;
      o.visible = false;
      hiddenOutside.add(o);
    }
  };

  /** Move the camera, and show the scenery that goes with it. */
  const placeCamera = (dt: number) => {
    mixed.update(dt);
    // The garden shows while the camera is out in it (the cameras there cut in and out), with its sky and fog:
    // a passing shower when peeking out of the gutter, sunshine for the finale
    const rainy = mixed.kind === "peek";
    const outside = rainy || mixed.kind === "garden";
    garden.group.visible = outside;
    garden.setRain(rainy);
    outShell.visible = outside;
    scene.background = !outside ? pipeAir : rainy ? rainySky : sunnySky;
    gardenFog.color.copy(rainy ? rainySky : sunnySky);
    scene.fog = outside ? gardenFog : pipeFog;
    lamp.position.copy(cam.position);
  };

  const update = (dt: number) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    level.setStick(stick.x, stick.y);
    level.step(dt);
    // The ride ends as the duck shoots out of the spout: the hub level takes over, with the duck flying in
    if (level.rideOver && !leaving && dt > 0) { leaving = true; goTo("hub"); }
    syncWind();
    hud.update(dt);
    buttons.update();
    speckCloud.position.y = 0.12 * Math.sin(level.t * 0.8); // the specks hover gently
    water.update(dt);
    whirl.rotation.y -= 2.5 * dt; // the whirlpool keeps turning overhead
    garden.update(dt);
    DAMS.forEach((_, i) => {
      socks[i].visible = !level.dams[i].popped;
      const at = socks[i].position;
      at.y = level.chamberWaterZ(at.x, -at.z) + 0.06;
    });
    for (const { name, mesh } of lostMeshes) {
      mesh.visible = !level.found.has(name);
      mesh.rotation.y += dt * 1.5; // a slow turn, so they catch the eye
    }
    // The splash where the duck lands in the stream
    if (level.mode === "daylight" && level.splashed > 0) { splashAge = 0; splashRing.position.copy(b(level.garden.pos.x, level.garden.pos.y, STREAM.water + 0.03)); }
    splashAge += dt;
    (splashRing.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.8 * (1 - splashAge / 1.2));
    splashRing.scale.setScalar(1 + 2.5 * Math.min(1, splashAge / 1.2));
    // The burp's bubble rushes up the kitchen pipe
    if (level.burped) bubbleAge = 0;
    bubbleAge += dt;
    bubble.visible = bubbleAge < PIPES.burpTime;
    if (bubble.visible) {
      const p = kitchenPipe.at(Math.max(0, ventS - PIPES.burpSpeed * bubbleAge));
      bubble.position.copy(b(p.pos.x, p.pos.y, p.pos.z));
    }
    // Echoes: rings at the mouths of pipes leading somewhere new pulse, fading out
    const lit = level.state().echo;
    const fade = 1 - Math.min(1, level.echo.age / PIPES.echoTime);
    for (const { name, ring } of echoRings) {
      const on = lit.includes(name);
      (ring.material as THREE.MeshBasicMaterial).opacity = on ? fade * (0.6 + 0.4 * Math.sin(level.echo.age * 12)) : 0;
      ring.scale.setScalar(on ? 1 + 0.15 * (1 - fade) : 1);
    }
    const sk = level.sock;
    looseSock.position.copy(b(sk.pos.x, sk.pos.y, level.chamberWaterZ(sk.pos.x, sk.pos.y) + 0.05));
    // Lies across its way of travel; plugged, it's wedged upright-ish in the mouth
    looseSock.rotation.set(sk.plugged ? 0.4 : 0, sk.plugged ? Math.PI / 2 : Math.atan2(sk.vel.x, -sk.vel.y) || 0.6, Math.PI / 2);
    // The duck: sat on the water, upright to it, beak along the flow
    const { pos, forward, up } = level.pose();
    const t = level.t;
    const sq = level.squeak > 0 ? Math.sin(level.squeak * Math.PI) : 0;
    const flying = level.mode === "air" || level.mode === "fall" || (level.mode === "daylight" && !level.garden.afloat);
    const surfing = level.mode === "pipe" ? !!level.surfing : level.chamberSim.surfing;
    duck.object.rotation.set(0, 0, 0);
    duck.setPose({
      squash: 1 - 0.18 * sq + 0.03 * Math.sin(t * 2.1),
      beak_open: 26 * sq + (flying ? 20 : 0),
      eyes: flying ? "wide" : surfing || sq > 0.3 || level.mode === "ledge" ? "happy" : "open",
      head_pitch: -10 * sq,
      tail_lift: 12 * sq + (surfing ? 15 : 0),
      lean: (surfing ? 8 : 3) + water.float.pitch + water.float.wavePitch, // rocks on its own ripples, as in the bath
      wing_flap: flying ? 55 : surfing ? 25 + 10 * Math.sin(t * 12) : 22 * sq,
      turn: level.mode === "chamber" ? THREE.MathUtils.radToDeg(level.chamberSim.heading) : 0,
    });
    if (level.mode !== "chamber") {
      const f = dir(forward).normalize(), u = dir(up);
      u.addScaledVector(f, -u.dot(f)).normalize();
      basis.makeBasis(f, u, new THREE.Vector3().crossVectors(f, u));
      duck.object.quaternion.setFromRotationMatrix(basis);
    }
    // Sat on the water, bobbing on its ripples along the water's up
    const bob = flying ? 0 : water.float.height;
    // In a pipe it floats on the water as drawn (lifted by surges, banked round bends), sunk as deep as in the bath
    const onWater = level.mode === "pipe" && level.peek <= 0 ? water.surfaceAt(level.pipe, level.s, level.angle) : undefined;
    if (onWater) duck.object.position.copy(dir(onWater.pos.addScaledVector(onWater.up, bob - DUCK_SINK)));
    else duck.object.position.copy(b(pos.x + up.x * bob, pos.y + up.y * bob, pos.z - DUCK_SINK + up.z * bob));
    placeCamera(dt);
    cutWalls();
    for (const j of joints) j.visible = mixed.kind !== "fixed" || mixed.blend < 1; // hidden once the camera has settled over the chamber
    showOnlyGarden(mixed.kind === "garden"); // (last, after everything that shows and hides its own pieces)
  };

  placeCamera(0);
  cutWalls();
  return { camera: cam, update, hooks: { level, camera: () => ({ kind: mixed.kind, blend: mixed.blend }), cameraUnderWater: () => water.depthAt(new THREE.Vector3(cam.position.x, -cam.position.z, cam.position.y)),
    duckUnderWater: () => {
      // (against the drawn water under it; surfaceError checks that is where the water is drawn)
      const at = level.mode === "pipe" ? water.surfaceAt(level.pipe, level.s, level.angle) : undefined;
      if (!at) return { depth: NaN, drawnError: NaN };
      const p = duck.object.position, duckAt = new THREE.Vector3(p.x, -p.z, p.y);
      return { depth: at.pos.sub(duckAt).dot(at.up), drawnError: water.surfaceError(level.pipe) };
    }, cutWalls: () => walls.filter((w) => w.low.visible).map((w) => w.side), water: () => ({ time: water.time, edgeGap: level.mode === "pipe" ? water.edgeGap(level.pipe) : NaN, falls: water.fallSpots(), ripples: water.ripples, foam: { chamber: water.chamberFoam.puffs.length, pipe: water.pipeFoam.puffs.length, popped: water.chamberFoam.popped + water.pipeFoam.popped, pipeAtEnd: water.pipeFoamAtEnd() } }), ripplePeak: () => water.ripplePeak(),
    wind: () => ({
      drawn: [...drawn.keys()].map((i) => level.pipes[i].spec.name),
      buttons: level.wind.buttons.map((btn) => ({ pipe: level.pipes[btn.pipe].spec.name, s: btn.s, angle: btn.angle, taken: btn.taken, shown: buttons.shown(btn) })),
    }) } };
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
