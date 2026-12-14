/**
 * Drawing the pipes grey-box (?level=pipes): placeholder tubes, flowing water sheets, the brick
 * chamber with its wave pool, and the mixed camera (Peter's pick): a chase camera behind the duck in
 * the pipes and the bath's fixed-angle follow camera in the chamber, blended when it changes.
 *
 * The rules live in src/pipes.ts; this file only draws them and wires up the controls.
 */
import * as THREE from "three";
import { Duck } from "./duck";
import { CAMERA_DISTANCE, FollowCam } from "./camera";
import { STUB_Z } from "./pipesLayout";
import { CHAMBER, DAMS, GRATE, LEDGE, LOST, PIPES, PLUGHOLE, PipesLevel, STREAM, radiusOf, type Pipe } from "./pipes";
import { GARDEN, makeGarden } from "./pipesGarden";
import { GamepadInput, TouchStick } from "./input";
import { glowingPaint, piece, placedPiece } from "./pipesArt";
import { bake, factor, GLOW, lightAt, litWater, makeSpecks, ROUTE_LIGHT, seeded, type BakedLight } from "./pipesLight";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Camera feel. Distances in units (10 cm). */
export const PIPE_CAM = {
  /**
   * Chase: a loose follow. The camera rides the pipe's centre line `behind` units back (plus `stretch`
   * per unit/s of speed, so it falls back when the duck races), catching up over `ease` seconds and
   * never more than `maxLag` behind. It looks at a point eased over `lookEase` seconds, mostly down the
   * pipe and only `watch` of the way towards the duck, and its up turns with the pipe over `upEase`
   * seconds, so the duck's wobbles and wall climbs don't shake the picture.
   */
  behind: 3,
  stretch: 0.15,
  maxLag: 6,
  above: 0.35,
  ahead: 3,
  watch: 0.35,
  ease: 0.5,
  lookEase: 0.35,
  upEase: 0.5,
  /** The flush: the camera hangs this far above the falling duck, looking straight down the shaft, easing after it over dropEase s. */
  dropAbove: 3.5,
  dropEase: 0.3,
  /**
   * Peeking out of the garden's drain grate: the camera cuts to just behind and above the duck's head
   * (peekBack units back from it, peekUp above the lawn), looking past the duck out across the lawn and down
   * the slope to the stream (peekLook: how far east and south of the grate, and how far below the lawn).
   */
  peekBack: 2.2,
  peekUp: 1.4,
  peekLook: [14, -7, -6] as const,
  /**
   * The finale: the camera cuts outside as the duck shoots out of the outfall, starting on the far bank (liftFrom:
   * Blender x, y from the duck, z above the stream) looking back at the pipe's mouth, and rising over liftTime
   * seconds to liftTo, high up the far bank looking down the stream as the duck floats away.
   */
  liftFrom: [8, -2.5, 2.4] as const,
  liftTo: [3.5, 6.5, 5.5] as const,
  liftTime: 5,
  /** How much of the outfall (units back from its mouth) shows as a solid pipe from the garden. */
  outfallShows: 4,
  /** Seconds to blend between the chase and fixed cameras. */
  blend: 0.6,
  /** The chamber's fixed camera: the bath's angle, pulled back this much further. */
  chamberZoom: 1.1,
  /** Lens (vertical field of view, degrees): wide in the pipes for speed, the bath's narrower one over the chamber. */
  chaseFov: 60,
  fixedFov: 30,
};

/** The pipes' inside colours, and the daylight (everything else is painted in art/scenes/pipes_art.py). */
const COLOURS = { plastic: "#E4DED2", iron: "#8A8C93", clay: "#D08A66", daylight: "#FFF6D8" };

type CamKind = "drop" | "chase" | "fixed" | "peek" | "garden";

export interface PipesHooks {
  level: PipesLevel;
  /** Which camera is showing: the chase camera in a pipe, or the fixed one over the chamber, and how far a blend has got (1 = done). */
  camera(): { kind: CamKind; blend: number };
  /** Which chamber walls are cut down to a low parapet (the ones between the camera and the water). */
  cutWalls(): string[];
}

export function setupPipes(scene: THREE.Scene, b: ToThree, params: URLSearchParams): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: PipesHooks } {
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
  const level = new PipesLevel(new THREE.Vector2(-offset.x, offset.z));

  // --- The lights: the bathroom down the plughole, the glowing water all along, daylight at the outfall ---
  const c = CHAMBER, cw = c.maxX - c.minX, cd = c.maxY - c.minY;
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
  for (const pipe of level.pipes) {
    const R = radiusOf(pipe.spec);
    for (let s = 1; s < pipe.length; s += GLOW.glowEvery) {
      const p = pipe.at(s);
      const w = p.pos.clone().addScaledVector(p.up, -R + PIPES.depth + 0.1);
      addLight(b(w.x, w.y, w.z), GLOW.glow, GLOW.glowStrength, GLOW.glowReach, 1);
      for (let k = 0; k < 2; k++) {
        const q = pipe.at(s + k * 1.2);
        const at = q.pos.clone().addScaledVector(q.up, -R + PIPES.depth + 0.3 + rand() * (R - 0.15)).addScaledVector(q.right, (rand() - 0.5) * 2 * (R / PIPES.radius));
        specks.push(b(at.x, at.y, at.z));
      }
    }
  }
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
  const waters: { pipe: Pipe; index: number; mesh: THREE.Mesh; tex: THREE.Texture; rows: number }[] = [];
  const stripe = makeStripeTexture();
  level.pipes.forEach((pipe, index) => {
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
    bake(tube, COLOURS[pipe.spec.kind], lights, lowAt, true);
    scene.add(tube);

    // Joints every couple of units, for a sense of speed: riveted iron bands, plastic push-fit lips, clay sockets.
    // Each is lit where it stands, upright to the pipe (so the rivets sit the same way round every time)
    const count = Math.floor(pipe.length / 2.2);
    const rings = new THREE.InstancedMesh(piece(`joint_${pipe.spec.kind}`), new THREE.MeshBasicMaterial({ vertexColors: true }), count);
    const m = new THREE.Matrix4(), lit = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const p = pipe.at((i + 0.5) * 2.2);
      const along = dir(p.tangent).normalize(), upward = dir(p.up), side = new THREE.Vector3().crossVectors(upward, along).normalize();
      upward.crossVectors(along, side);
      const k = R / PIPES.radius; // (narrow pipes get narrower joints)
      m.makeBasis(side.multiplyScalar(k), upward.multiplyScalar(k), along).setPosition(b(p.pos.x, p.pos.y, p.pos.z));
      rings.setMatrixAt(i, m);
      rings.setColorAt(i, lightAt(b(p.pos.x, p.pos.y, p.pos.z), null, 0.5, lights, lit));
    }
    scene.add(rings);
    joints.push(rings);
    // The water: a curved sheet hugging the bottom of the pipe, rising where a surge passes
    const rows = Math.ceil(pipe.length / 0.4) + 1;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(rows * ACROSS * 3), 3));
    const uv = new Float32Array(rows * ACROSS * 2);
    for (let r = 0; r < rows; r++) for (let c = 0; c < ACROSS; c++) { uv[(r * ACROSS + c) * 2] = c / (ACROSS - 1); uv[(r * ACROSS + c) * 2 + 1] = (r * 0.4) / 3; }
    geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < ACROSS - 1; c++) {
      const a = r * ACROSS + c;
      idx.push(a, a + ACROSS, a + 1, a + 1, a + ACROSS, a + ACROSS + 1);
    }
    geo.setIndex(idx);
    const tex = stripe.clone();
    tex.needsUpdate = true;
    // Each row of the water is lit where it rests (it rises a little in a surge, which doesn't show)
    const water = new THREE.Color(GLOW.water), up = new THREE.Vector3(), col = new THREE.Color();
    const rowCols = new Float32Array(rows * ACROSS * 3);
    for (let r = 0; r < rows; r++) {
      const p = pipe.at(Math.min(pipe.length, r * 0.4));
      const at = p.pos.clone().addScaledVector(p.up, -R + PIPES.depth);
      litWater(lightAt(b(at.x, at.y, at.z), up.copy(dir(p.up)), 1, lights, col), water, col);
      for (let k = 0; k < ACROSS; k++) rowCols.set([col.r, col.g, col.b], (r * ACROSS + k) * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(rowCols, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, map: tex, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    waters.push({ pipe, index, mesh, tex, rows });
  });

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

  /** Lay each pipe's water sheet, lifted where surges are. */
  const layWater = (dt: number) => {
    for (const w of waters) {
      const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      let flow = 0;
      for (let r = 0; r < w.rows; r++) {
        const s = Math.min(w.pipe.length, r * 0.4);
        const p = w.pipe.at(s);
        const rad = radiusOf(w.pipe.spec) - PIPES.depth - level.levelAt(w.index, s) + 0.05;
        flow += p.water;
        for (let c = 0; c < ACROSS; c++) {
          const a = THREE.MathUtils.degToRad(-SHEET + (2 * SHEET * c) / (ACROSS - 1));
          const x = p.pos.x + rad * (-Math.cos(a) * p.up.x + Math.sin(a) * p.right.x);
          const y = p.pos.y + rad * (-Math.cos(a) * p.up.y + Math.sin(a) * p.right.y);
          const z = p.pos.z + rad * (-Math.cos(a) * p.up.z + Math.sin(a) * p.right.z);
          pos.setXYZ(r * ACROSS + c, x, z, -y);
        }
      }
      pos.needsUpdate = true;
      w.tex.offset.y -= ((flow / w.rows) / 3) * dt; // streaks drift downstream at about the water's speed
    }
  };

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

  // The to-do list: a little note in the corner, ticked as goals are done
  const note = document.createElement("div");
  note.id = "todo";
  Object.assign(note.style, {
    position: "fixed", top: "12px", left: "12px", padding: "8px 12px", borderRadius: "8px", background: "rgba(255,248,236,0.88)",
    font: "600 13px/1.45 system-ui, sans-serif", color: "#6b5546", pointerEvents: "none", userSelect: "none", whiteSpace: "pre",
  });
  document.body.appendChild(note);
  let noteText = "";
  const writeNote = () => {
    const text = "Things to do\n" + level.goals().map((g) => `${g.done ? "☑" : "☐"} ${g.label}${g.count ? ` (${g.count})` : ""}`).join("\n");
    if (text !== noteText) note.textContent = noteText = text;
  };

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

  // The finale: once the duck is floating down the garden stream, the to-do list comes up with "Ride again"
  const finale = document.createElement("div");
  finale.id = "finale";
  Object.assign(finale.style, {
    position: "fixed", right: "24px", top: "50%", transform: "translateY(-50%)", padding: "16px 22px 18px", borderRadius: "14px",
    background: "rgba(255,248,236,0.94)", font: "600 15px/1.6 system-ui, sans-serif", color: "#6b5546", textAlign: "left",
    boxShadow: "0 6px 24px rgba(60,40,20,0.18)", display: "none", minWidth: "260px",
  });
  const finaleTitle = document.createElement("div");
  Object.assign(finaleTitle.style, { font: "700 22px/1.3 system-ui, sans-serif", marginBottom: "8px", textAlign: "center" });
  finaleTitle.textContent = "Out in the garden!";
  const finaleList = document.createElement("div");
  finaleList.style.whiteSpace = "pre";
  const again = document.createElement("button");
  again.id = "ride-again";
  again.textContent = "Ride again";
  Object.assign(again.style, {
    display: "block", margin: "14px auto 0", padding: "8px 22px", border: "none", borderRadius: "20px", background: "#F2C94C",
    color: "#5a4636", font: "700 16px system-ui, sans-serif", cursor: "pointer",
  });
  // (pointerdown, so the click doesn't also squeak)
  again.addEventListener("pointerdown", (e) => { e.stopPropagation(); level.rideAgain(); });
  again.addEventListener("click", () => { if (level.finished) level.rideAgain(); });
  finale.append(finaleTitle, finaleList, again);
  document.body.appendChild(finale);
  addEventListener("keydown", (e) => { if ((e.code === "Enter" || e.code === "NumpadEnter") && level.finished) level.rideAgain(); });
  let finaleText = "";
  const showFinale = () => {
    const on = level.finished;
    finale.style.display = on ? "block" : "none";
    note.style.display = on ? "none" : "block";
    if (!on) return;
    const text = level.goals().map((g) => `${g.done ? "☑" : "☐"} ${g.label}${g.count ? ` (${g.count})` : ""}`).join("\n");
    if (text !== finaleText) finaleList.textContent = finaleText = text;
  };

  // The chamber's water: a grid lifted by the wave pool
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(cw, cd, level.chamberWaves.nx, level.chamberWaves.ny).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ vertexColors: true }),
  );
  pool.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pool.geometry.getAttribute("position").count * 3), 3));
  const calm = new THREE.Color(GLOW.water), crest = new THREE.Color("#FFFFFF"), trough = new THREE.Color("#4E9FB0"), tint = new THREE.Color();
  pool.position.copy(b((c.minX + c.maxX) / 2, (c.minY + c.maxY) / 2, c.z));
  scene.add(pool);
  // The pool's light, baked once where it rests (the waves only tint it); it never goes darker than a soft glow
  pool.updateMatrixWorld(true);
  const poolLight = (() => {
    const pp = pool.geometry.getAttribute("position"), v = new THREE.Vector3(), l = new THREE.Color(), out: THREE.Color[] = [];
    for (let i = 0; i < pp.count; i++) {
      lightAt(v.fromBufferAttribute(pp, i).applyMatrix4(pool.matrixWorld), new THREE.Vector3(0, 1, 0), 1, lights, l);
      out.push(litWater(l, new THREE.Color(1, 1, 1)));
    }
    return out;
  })();
  let poolVersion = -1;
  const layPool = () => {
    if (level.chamberWaves.version === poolVersion) return;
    poolVersion = level.chamberWaves.version;
    const pos = pool.geometry.getAttribute("position") as THREE.BufferAttribute;
    const col = pool.geometry.getAttribute("color") as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      // Plane local x = Blender x, local z = -Blender y (after the rotation)
      const x = pos.getX(i) + (c.minX + c.maxX) / 2, y = -pos.getZ(i) + (c.minY + c.maxY) / 2;
      const h = level.chamberWaves.heightAt(x, y);
      pos.setY(i, h);
      // Crests whiten and troughs darken, so the waves read from the camera's height
      tint.copy(calm).lerp(h > 0 ? crest : trough, Math.min(1, Math.abs(h) * 1.6));
      tint.multiply(poolLight[i]);
      col.setXYZ(i, tint.r, tint.g, tint.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    pool.geometry.computeVertexNormals();
  };

  // --- The duck ---
  const duck = new Duck(0.5);
  scene.add(duck.object);
  const basis = new THREE.Matrix4();

  // --- Controls: arrows/WASD (up paddles on, left/right climbs the walls), space squeaks, R starts again ---
  addEventListener("keydown", (e) => { if (e.code === "KeyR") level.restart(); else level.keyDown(e.code); });
  addEventListener("keyup", (e) => level.keyUp(e.code));
  const touch = new TouchStick(document.body, () => level.squeakAloud());
  // (at the finale, the pad's squeak button rides again)
  const pad = new GamepadInput(() => (level.finished ? level.rideAgain() : level.squeakAloud()));
  addEventListener("blur", () => { level.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.squeakAloud(); });
  const hint = document.getElementById("hint");
  if (hint) hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to paddle and climb the walls · Tap to squeak"
    : "Up to paddle · Left/Right to climb the walls · Space to squeak · R to start again";

  // --- The mixed camera ---
  const cam = new THREE.PerspectiveCamera(PIPE_CAM.chaseFov, innerWidth / innerHeight, 0.05, 200);
  const follow = new FollowCam(new THREE.Vector2(c.minX + 2, 0));
  let kind: CamKind = "drop", blend = 1;
  const from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: PIPE_CAM.chaseFov };
  const aim = new THREE.PerspectiveCamera(); // a camera, so lookAt points its -z (the view direction) at the target
  const ease = (dt: number, secs: number) => (dt <= 0 ? 1 : 1 - Math.exp(-dt / secs));

  // The chase camera's own state (Blender axes): how far back along the pipes it is, what it looks at, its up
  const chase = { ready: false, lag: PIPE_CAM.behind, look: new THREE.Vector3(), up: new THREE.Vector3(0, 0, 1) };
  /** A point on the pipes' centre line `back` units behind distance `s` along pipe `index`, walking back into feeder pipes (or straight out of the first). */
  const behindOnLine = (index: number, s: number, back: number) => {
    let pipe = level.pipes[index], at = s - back;
    while (at < 0) {
      const feeder = level.pipes.find((p) => p.spec.next === pipe.spec.name);
      if (!feeder) return pipe.samples[0]; // a capped top end: the camera stops at the cap
      pipe = feeder;
      at += feeder.length;
    }
    return pipe.at(at);
  };
  /** A point on a pipe's centre line `ahead` units downstream of `s`, carrying straight on out of its end. */
  const aheadOnLine = (index: number, s: number, ahead: number) => {
    const pipe = level.pipes[index];
    return pipe.at(Math.min(pipe.length - 0.2, s + ahead)); // never out of the mouth, where it would see the pipe from outside
  };
  const dropCam = { z: 0 };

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

  /** The finale's camera: seconds since the duck came out, and where it's looking (Blender axes). */
  let gardenFor = 0;
  const gardenLook = new THREE.Vector3();

  /** Peeking out of the garden's drain grate. */
  const peekingOut = () => level.mode === "pipe" && level.peek > 0 && level.current.spec.name === "gutter";

  /** Where the camera wants to be this frame for the current mode. */
  const goal = (dt: number): { pos: THREE.Vector3; quat: THREE.Quaternion } => {
    if (level.mode === "fall") {
      // Above the falling duck, looking straight down the shaft, downstream at the top of the screen
      const duckAt = level.pose().pos;
      const want = Math.min(whirlZ + 2.5, duckAt.z + PIPE_CAM.dropAbove);
      dropCam.z = kind !== "drop" || dt === 0 ? want : THREE.MathUtils.lerp(dropCam.z, want, ease(dt, PIPE_CAM.dropEase));
      aim.position.copy(b(PLUGHOLE.x, PLUGHOLE.y, dropCam.z));
      aim.up.copy(dir(landing.tangent.clone().setZ(0).normalize()));
      aim.lookAt(b(PLUGHOLE.x, PLUGHOLE.y, landWater));
      chase.ready = false;
      return { pos: aim.position.clone(), quat: aim.quaternion.clone() };
    }
    if (peekingOut()) {
      // Up through the grate with the duck: just behind its head, looking out over the rainy lawn to the stream
      const [lx, ly, lz] = PIPE_CAM.peekLook;
      const back = PIPE_CAM.peekBack / Math.hypot(lx, ly);
      aim.position.copy(b(GRATE.x - lx * back, GRATE.y - ly * back, GRATE.z + PIPE_CAM.peekUp));
      aim.up.set(0, 1, 0);
      aim.lookAt(b(GRATE.x + lx, GRATE.y + ly, GRATE.z + lz));
      chase.ready = false;
      return { pos: aim.position.clone(), quat: aim.quaternion.clone() };
    }
    if (level.mode === "daylight") {
      // The finale: from the far bank, looking back at the pipe's mouth as the duck shoots out, then lifting slowly
      // up the far bank to look down the stream
      const g = level.garden.pos;
      const e = THREE.MathUtils.smootherstep(gardenFor, 0, PIPE_CAM.liftTime);
      const [x0, y0, z0] = PIPE_CAM.liftFrom, [x1, y1, z1] = PIPE_CAM.liftTo;
      const at = new THREE.Vector3(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, z0 + (z1 - z0) * e);
      gardenLook.lerp(g, kind === "garden" && dt > 0 ? ease(dt, 0.3) : 1);
      aim.position.copy(b(gardenLook.x + at.x, gardenLook.y + at.y, STREAM.water + at.z));
      aim.up.set(0, 1, 0);
      // (at first a little above the duck, to take in the pipe's mouth it came out of)
      aim.lookAt(b(gardenLook.x - 1.5 * (1 - e), gardenLook.y - 1.5 * e, STREAM.water + 0.3 + 1.2 * (1 - e)));
      chase.ready = false;
      // Left/right steer across the stream as the screen shows it
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(aim.quaternion), ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(aim.quaternion); // three axes
      level.garden.right.set(right.x, -right.z).normalize();
      level.garden.ahead.set(ahead.x, -ahead.z).normalize();
      return { pos: aim.position.clone(), quat: aim.quaternion.clone() };
    }
    if (level.mode === "pipe") {
      // Loose: lag behind along the pipe, a little more at speed, catching up slowly
      const wantLag = PIPE_CAM.behind + PIPE_CAM.stretch * Math.abs(level.state().speed);
      chase.lag = chase.ready ? THREE.MathUtils.lerp(chase.lag, wantLag, ease(dt, PIPE_CAM.ease)) : wantLag;
      chase.lag = Math.min(PIPE_CAM.maxLag, chase.lag);
      // Facing upstream (up the washing machine pipe), the camera hangs back downstream of the duck instead
      const back = level.facing > 0 ? behindOnLine(level.pipe, level.s, chase.lag) : aheadOnLine(level.pipe, level.s, chase.lag);
      const pipe = level.current;
      const ahead = pipe.at(clamp(level.s + PIPE_CAM.ahead * level.facing, 0, pipe.length));
      const lookWant = ahead.pos.clone().addScaledVector(ahead.up, -0.6).lerp(level.pose().pos, PIPE_CAM.watch);
      if (chase.ready) {
        chase.look.lerp(lookWant, ease(dt, PIPE_CAM.lookEase));
        chase.up.lerp(back.up, ease(dt, PIPE_CAM.upEase)).normalize();
      } else {
        chase.look.copy(lookWant);
        chase.up.copy(back.up);
      }
      chase.ready = true;
      const pos = back.pos.clone().addScaledVector(chase.up, PIPE_CAM.above);
      aim.position.copy(b(pos.x, pos.y, pos.z));
      aim.up.copy(dir(chase.up));
      aim.lookAt(b(chase.look.x, chase.look.y, chase.look.z));
      return { pos: aim.position.clone(), quat: aim.quaternion.clone() };
    }
    chase.ready = false;
    const s = level.chamberSim;
    if (level.mode === "chamber") follow.update(dt, s.pos, s.vel);
    else follow.snap(new THREE.Vector2(level.air.pos.x, level.air.pos.y).add(new THREE.Vector2(level.air.vel.x, level.air.vel.y).multiplyScalar(0.3)));
    const target = b(follow.focus.x, follow.focus.y, c.z + level.flood);
    aim.position.copy(target).add(offset);
    aim.up.set(0, 1, 0);
    aim.lookAt(target);
    return { pos: aim.position.clone(), quat: aim.quaternion.clone() };
  };

  const placeCamera = (dt: number) => {
    gardenFor = level.mode === "daylight" ? gardenFor + dt : 0;
    const want: CamKind = level.mode === "fall" ? "drop" : peekingOut() ? "peek" : level.mode === "daylight" ? "garden" : level.mode === "pipe" ? "chase" : "fixed";
    const g = goal(dt);
    if (want !== kind) {
      // Start a blend from wherever the camera is now (a restart jumps straight to the drop)
      // (popping up through the grate, and dropping back down it, are cuts)
      // (and so is shooting out into the garden)
      blend = want === "drop" || want === "peek" || kind === "peek" || want === "garden" ? 1 : 0;
      kind = want;
      from.pos.copy(cam.position);
      from.quat.copy(cam.quaternion);
      from.fov = cam.fov;
    }
    const fov = kind === "fixed" ? PIPE_CAM.fixedFov : PIPE_CAM.chaseFov;
    // The garden shows while the camera is out in it (the cameras there cut in and out), with its sky and fog:
    // a passing shower when peeking out of the gutter, sunshine for the finale
    const outside = kind === "peek" || kind === "garden";
    const rainy = kind === "peek";
    garden.group.visible = outside;
    garden.setRain(rainy);
    outShell.visible = outside;
    scene.background = !outside ? pipeAir : rainy ? rainySky : sunnySky;
    gardenFog.color.copy(rainy ? rainySky : sunnySky);
    scene.fog = outside ? gardenFog : pipeFog;
    if (blend < 1) {
      blend = Math.min(1, blend + dt / PIPE_CAM.blend);
      const e = THREE.MathUtils.smootherstep(blend, 0, 1);
      cam.position.lerpVectors(from.pos, g.pos, e);
      cam.quaternion.slerpQuaternions(from.quat, g.quat, e);
      cam.fov = THREE.MathUtils.lerp(from.fov, fov, e);
    } else {
      cam.position.copy(g.pos);
      cam.quaternion.copy(g.quat);
      cam.fov = fov;
    }
    cam.updateProjectionMatrix();
    lamp.position.copy(cam.position);
  };

  const update = (dt: number) => {
    pad.poll();
    const stick = Math.hypot(touch.stick.x, touch.stick.y) > 0 ? touch.stick : pad.stick;
    level.setStick(stick.x, stick.y);
    level.step(dt);
    speckCloud.position.y = 0.12 * Math.sin(level.t * 0.8); // the specks hover gently
    layWater(dt);
    layPool();
    whirl.rotation.y -= 2.5 * dt; // the whirlpool keeps turning overhead
    garden.update(dt);
    DAMS.forEach((_, i) => {
      socks[i].visible = !level.dams[i].popped;
      const at = socks[i].position;
      at.y = level.chamberWaterZ(at.x, -at.z) + 0.06;
    });
    pool.position.y = c.z + level.flood;
    for (const { name, mesh } of lostMeshes) {
      mesh.visible = !level.found.has(name);
      mesh.rotation.y += dt * 1.5; // a slow turn, so they catch the eye
    }
    writeNote();
    showFinale();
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
      lean: surfing ? 8 : 3,
      wing_flap: flying ? 55 : surfing ? 25 + 10 * Math.sin(t * 12) : 22 * sq,
      turn: level.mode === "chamber" ? THREE.MathUtils.radToDeg(level.chamberSim.heading) : 0,
    });
    if (level.mode !== "chamber") {
      const f = dir(forward).normalize(), u = dir(up);
      u.addScaledVector(f, -u.dot(f)).normalize();
      basis.makeBasis(f, u, new THREE.Vector3().crossVectors(f, u));
      duck.object.quaternion.setFromRotationMatrix(basis);
    }
    duck.object.position.copy(b(pos.x, pos.y, pos.z - 0.06));
    placeCamera(dt);
    cutWalls();
    for (const j of joints) j.visible = kind !== "fixed" || blend < 1; // hidden once the camera has settled over the chamber
    showOnlyGarden(kind === "garden"); // (last, after everything that shows and hides its own pieces)
  };

  placeCamera(0);
  cutWalls();
  return { camera: cam, update, hooks: { level, camera: () => ({ kind, blend }), cutWalls: () => walls.filter((w) => w.low.visible).map((w) => w.side) } };
}

function clamp(x: number, lo: number, hi: number) { return Math.min(Math.max(x, lo), hi); }

/** Points across a pipe's water sheet, and how far up each wall it reaches (degrees from the bottom). */
const ACROSS = 9;
const SHEET = 72;

/** Pale streaks on the water that drift downstream, so the flow shows. */
function makeStripeTexture(): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  cv.width = 16; cv.height = 64;
  const g = cv.getContext("2d")!;
  g.fillStyle = "#FFFFFF";
  g.fillRect(0, 0, 16, 64);
  g.fillStyle = "#D3EEF2";
  for (const [x, y, h] of [[2, 4, 10], [9, 20, 14], [5, 40, 8], [12, 50, 10], [1, 28, 6]]) g.fillRect(x, y, 3, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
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
