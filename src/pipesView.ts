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
import { CHAMBER, DAMS, OUTFALL, PIPES, PipesLevel, type Pipe } from "./pipes";
import { GamepadInput, TouchStick } from "./input";
import { bake, factor, LIGHT, lightAt, makeGrate, makeLantern, makeSpecks, moodFrom, ROUTE_LIGHT, type BakedLight } from "./pipesLight";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Camera feel. Distances in units (10 cm). */
export const PIPE_CAM = {
  /** Chase: how far behind the duck (along the pipe) and above the pipe's centre line, and how far ahead it looks. */
  behind: 3,
  above: 0.35,
  ahead: 3,
  /** How much the camera rolls with the duck as it climbs the wall (0..1). */
  roll: 0.35,
  /** Seconds the chase camera takes to catch up (smooths the bends). */
  ease: 0.06,
  /** Seconds to blend between the chase and fixed cameras. */
  blend: 0.6,
  /** The chamber's fixed camera: the bath's angle, pulled back this much further. */
  chamberZoom: 1.1,
  /** Lens (vertical field of view, degrees): wide in the pipes for speed, the bath's narrower one over the chamber. */
  chaseFov: 60,
  fixedFov: 30,
};

const COLOURS = { plastic: "#E4DED2", iron: "#8A8C93", clay: "#D08A66", brick: "#C26E52", sock: "#E8796B", daylight: "#FFF6D8" };

export interface PipesHooks {
  level: PipesLevel;
  /** Which camera is showing: the chase camera in a pipe, or the fixed one over the chamber, and how far a blend has got (1 = done). */
  camera(): { kind: "chase" | "fixed"; blend: number };
}

export function setupPipes(scene: THREE.Scene, b: ToThree, params: URLSearchParams): { camera: THREE.PerspectiveCamera; update: (dt: number) => void; hooks: PipesHooks } {
  const dir = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.z, -v.y); // a Blender direction in three.js axes
  // --- Lighting (src/pipesLight.ts): the walls are lit once, here; only the chamber's pool and the socks use scene lights ---
  const moodName = moodFrom(params);
  const mood = LIGHT[moodName];
  scene.background = new THREE.Color(mood.air);
  scene.fog = new THREE.Fog(mood.air, mood.fogNear, mood.fogFar);
  scene.add(new THREE.HemisphereLight(mood.sky, mood.ground, mood.hemi));
  const sun = new THREE.DirectionalLight(mood.key, mood.keyStrength);
  sun.position.copy(b(33, -6, 30));
  sun.target.position.copy(b(33, 0, 0));
  scene.add(sun, sun.target);
  const lamp = new THREE.PointLight(mood.key, 4, 10, 1.4); // follows the camera, so the socks keep some shape
  scene.add(lamp);

  // Screen-up on the chamber's water: the same three-quarter angle as the bath
  const offset = b(6.8, -5.6, 7.6).sub(b(-0.4, 3.1, 0.9)).multiplyScalar(CAMERA_DISTANCE * PIPE_CAM.chamberZoom * (Number(params.get("zoom")) || 1));
  const level = new PipesLevel(new THREE.Vector2(-offset.x, offset.z));

  // --- The lights: the bathroom above the plughole, the mood's lights along the pipes and in the chamber, daylight at the outfall ---
  const c = CHAMBER, cw = c.maxX - c.minX, cd = c.maxY - c.minY;
  const lights: BakedLight[] = [];
  const addLight = (pos: THREE.Vector3, color: string, strength: number, reach: number, wrap?: number) =>
    lights.push({ pos, color: factor(color), strength, reach, wrap });
  const roofAt = (pipe: Pipe, s: number, drop: number) => { const p = pipe.at(s); return p.pos.clone().addScaledVector(p.up, PIPES.radius - drop); };
  const bath = level.pipes[level.pipeIndex("bath")];
  { const top = roofAt(bath, 0, 0); const l = ROUTE_LIGHT.plughole; addLight(b(top.x, top.y, top.z + 1.5), l.color, l.strength, l.reach, 0.6); }
  const outfall = level.pipes[level.pipeIndex("outfall")];
  { const end = outfall.at(outfall.length).pos; const l = ROUTE_LIGHT.daylight; addLight(b(end.x, end.y, end.z), l.color, l.strength, l.reach, 0.5); }
  const fixtures = new THREE.Group();
  scene.add(fixtures);
  const specks: THREE.Vector3[] = [];
  level.pipes.forEach((pipe) => {
    if (mood.every > 0) {
      for (let s = mood.every * 0.6; s < pipe.length - 2; s += mood.every) {
        if (pipe.spec.name === "outfall" && s > pipe.length - 8) break; // the daylight takes over
        const p = pipe.at(s);
        const lift = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir(p.up));
        if (mood.fixture === "lantern") {
          const at = roofAt(pipe, s, 0.75);
          const lantern = makeLantern(mood.lamp);
          lantern.position.copy(b(at.x, at.y, at.z));
          lantern.quaternion.copy(lift);
          fixtures.add(lantern);
          addLight(lantern.position.clone(), mood.lamp, mood.lampStrength, mood.lampReach, 0.6);
        } else {
          const at = roofAt(pipe, s, 0.02);
          const grate = makeGrate(mood.lamp, PIPES.radius * 1.7);
          grate.position.copy(b(at.x, at.y, at.z));
          grate.quaternion.copy(lift);
          fixtures.add(grate);
          // The sun through the grate lights the water and lower walls below it
          const pool = roofAt(pipe, s, PIPES.radius * 1.2);
          addLight(b(pool.x, pool.y, pool.z), mood.lamp, mood.lampStrength, mood.lampReach, 0.9);
        }
      }
    }
    if (mood.waterGlow > 0) {
      for (let s = 1; s < pipe.length; s += 2.5) {
        const w = roofAt(pipe, s, 2 * PIPES.radius - PIPES.depth - 0.1);
        addLight(b(w.x, w.y, w.z), mood.bounce, mood.waterGlow, 3.2, 1);
        for (let k = 0; k < 2; k++) {
          const p = pipe.at(s + k * 1.2);
          const q = p.pos.clone().addScaledVector(p.up, -PIPES.radius + PIPES.depth + 0.3 + Math.random() * 1.6).addScaledVector(p.right, (Math.random() - 0.5) * 2);
          specks.push(b(q.x, q.y, q.z));
        }
      }
    }
  });
  // The chamber's own lights
  const wallTop = c.z + c.wall - 1;
  if (moodName === "lantern") {
    for (const [x, y] of [[c.minX + 2.5, c.maxY - 0.5], [c.maxX - 2.5, c.maxY - 0.5], [c.minX + 0.5, c.minY + 2.5], [c.maxX - 0.5, c.minY + 3.5]]) {
      const lantern = makeLantern(mood.lamp);
      lantern.scale.setScalar(1.6);
      lantern.position.copy(b(x, y, wallTop));
      fixtures.add(lantern);
      addLight(lantern.position.clone(), mood.lamp, 1.1, 9, 0.6);
    }
  } else if (moodName === "sunbeam") {
    for (const [x, y, r] of [[33, 0.5, 1.6], [29.5, -2.5, 0.9], [36.5, 3, 0.9]]) {
      const grate = makeGrate(mood.lamp, c.wall + 0.2);
      grate.scale.set(r, 1, r);
      grate.position.copy(b(x, y, c.z + c.wall));
      fixtures.add(grate);
      addLight(b(x, y, c.z + 0.3), mood.lamp, 1.2, 4 + 3 * r, 0.9);
    }
  } else {
    for (let x = c.minX + 1.5; x < c.maxX; x += 3) for (let y = c.minY + 1.5; y < c.maxY; y += 3) {
      addLight(b(x, y, c.z), mood.bounce, mood.waterGlow * 0.8, 4.5, 1);
      specks.push(b(x + Math.random() * 2, y + Math.random() * 2, c.z + 0.3 + Math.random() * 2));
    }
  }
  if (specks.length) scene.add(makeSpecks(specks, mood.bounce));

  // --- Pipes: tubes seen from inside (the near side drops away when the camera is outside), rings, water ---
  const waters: { pipe: Pipe; index: number; mesh: THREE.Mesh; tex: THREE.Texture; rows: number }[] = [];
  const stripe = makeStripeTexture();
  level.pipes.forEach((pipe, index) => {
    const curve = new THREE.CatmullRomCurve3(pipe.spec.points.map(([x, y, z]) => b(x, y, z)), false, "centripetal");
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.ceil(pipe.length * 3), PIPES.radius, 24, false),
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }),
    );
    // How near the water each point of the wall is (1 at the bottom, 0 from halfway up), for the water's bounce light
    const centres = pipe.samples.map((p) => ({ pos: b(p.pos.x, p.pos.y, p.pos.z), up: dir(p.up) }));
    const lowAt = (v: THREE.Vector3) => {
      let best = centres[0], bd = Infinity;
      for (const ctr of centres) { const d = ctr.pos.distanceToSquared(v); if (d < bd) { bd = d; best = ctr; } }
      const h = v.clone().sub(best.pos).dot(best.up) / PIPES.radius; // -1 bottom .. 1 roof
      return 1 - THREE.MathUtils.smoothstep(h, -0.9, 0.2);
    };
    bake(tube, COLOURS[pipe.spec.kind], mood, lights, lowAt, true);
    scene.add(tube);
    // Joint rings every couple of units, for a sense of speed
    const ringGeo = new THREE.TorusGeometry(PIPES.radius - 0.04, 0.07, 6, 28);
    const count = Math.floor(pipe.length / 2.2);
    const rings = new THREE.InstancedMesh(ringGeo, new THREE.MeshBasicMaterial(), count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion();
    const ringBase = new THREE.Color(COLOURS[pipe.spec.kind]).multiplyScalar(0.7), lit = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const p = pipe.at((i + 0.5) * 2.2);
      q.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir(p.tangent));
      rings.setMatrixAt(i, m.compose(b(p.pos.x, p.pos.y, p.pos.z), q, new THREE.Vector3(1, 1, 1)));
      rings.setColorAt(i, lightAt(b(p.pos.x, p.pos.y, p.pos.z), null, 0.5, mood, lights, lit).multiply(ringBase));
    }
    scene.add(rings);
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
    const water = new THREE.Color(mood.water), up = new THREE.Vector3(), col = new THREE.Color();
    const rowCols = new Float32Array(rows * ACROSS * 3);
    for (let r = 0; r < rows; r++) {
      const p = pipe.at(Math.min(pipe.length, r * 0.4));
      const at = p.pos.clone().addScaledVector(p.up, -PIPES.radius + PIPES.depth);
      lightAt(b(at.x, at.y, at.z), up.copy(dir(p.up)), 1, mood, lights, col).multiply(water);
      // The water never goes darker than a soft glow, so the route always reads
      col.r = Math.max(col.r, water.r * 0.7); col.g = Math.max(col.g, water.g * 0.7); col.b = Math.max(col.b, water.b * 0.7);
      for (let k = 0; k < ACROSS; k++) rowCols.set([col.r, col.g, col.b], (r * ACROSS + k) * 3);
    }
    geo.setAttribute("color", new THREE.BufferAttribute(rowCols, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, map: tex, side: THREE.DoubleSide }));
    mesh.frustumCulled = false;
    scene.add(mesh);
    waters.push({ pipe, index, mesh, tex, rows });
  });

  /** Lay each pipe's water sheet, lifted where surges are. */
  const layWater = (dt: number) => {
    for (const w of waters) {
      const pos = w.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
      let flow = 0;
      for (let r = 0; r < w.rows; r++) {
        const s = Math.min(w.pipe.length, r * 0.4);
        const p = w.pipe.at(s);
        const rad = PIPES.radius - PIPES.depth - level.levelAt(w.index, s) + 0.05;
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

  // --- The chamber: brick walls (near ones drop away), the stub pipes with socks, the outfall, daylight ---
  const room = new THREE.Mesh(new THREE.BoxGeometry(cw, c.wall + 2, cd, 48, 24, 40), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  room.position.copy(b((c.minX + c.maxX) / 2, (c.minY + c.maxY) / 2, c.z + (c.wall - 2) / 2));
  bake(room, COLOURS.brick, mood, lights, (v) => 1 - THREE.MathUtils.smoothstep(v.y - c.z, 0, 3), true);
  scene.add(room);
  const hole = (x: number, y: number, z: number, normal: THREE.Vector3) => {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(PIPES.radius * 0.9, 24), new THREE.MeshBasicMaterial({ color: mood.mouth }));
    disc.position.copy(b(x, y, z)).add(normal.clone().multiplyScalar(0.02));
    disc.lookAt(disc.position.clone().add(normal));
    scene.add(disc);
  };
  const spoutEnd = level.pipes[level.pipeIndex("spout")].samples.at(-1)!;
  hole(c.minX, spoutEnd.pos.y, spoutEnd.pos.z - 0.6, new THREE.Vector3(1, 0, 0));
  hole(c.maxX, OUTFALL.y, c.z + 0.6, new THREE.Vector3(-1, 0, 0));
  const socks = DAMS.map((d) => {
    const into = d.away > 0 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 0, 1); // Blender +y is three -z
    hole(d.x, d.y, c.z + 0.6, into);
    const sock = new THREE.Mesh(new THREE.CapsuleGeometry(0.6, 1.1, 4, 12), new THREE.MeshLambertMaterial({ color: COLOURS.sock }));
    sock.rotation.z = Math.PI / 2;
    sock.position.copy(b(d.x, d.y, c.z + 0.5)).add(into.clone().multiplyScalar(0.25));
    scene.add(sock);
    return sock;
  });
  const outEnd = level.pipes[level.pipeIndex("outfall")].samples.at(-1)!;
  const daylight = new THREE.Mesh(new THREE.CircleGeometry(PIPES.radius * 1.05, 32), new THREE.MeshBasicMaterial({ color: COLOURS.daylight, fog: false }));
  daylight.position.copy(b(outEnd.pos.x, outEnd.pos.y, outEnd.pos.z));
  daylight.lookAt(daylight.position.clone().sub(dir(outEnd.tangent)));
  scene.add(daylight);

  // The chamber's water: a grid lifted by the wave pool
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(cw, cd, level.chamberWaves.nx, level.chamberWaves.ny).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ vertexColors: true }),
  );
  pool.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pool.geometry.getAttribute("position").count * 3), 3));
  const calm = new THREE.Color(mood.water), crest = new THREE.Color("#FFFFFF"), trough = new THREE.Color("#4E9FB0"), tint = new THREE.Color();
  pool.position.copy(b((c.minX + c.maxX) / 2, (c.minY + c.maxY) / 2, c.z));
  scene.add(pool);
  // The pool's light, baked once where it rests (the waves only tint it); it never goes darker than a soft glow
  pool.updateMatrixWorld(true);
  const poolLight = (() => {
    const pp = pool.geometry.getAttribute("position"), v = new THREE.Vector3(), l = new THREE.Color(), out: THREE.Color[] = [];
    for (let i = 0; i < pp.count; i++) {
      lightAt(v.fromBufferAttribute(pp, i).applyMatrix4(pool.matrixWorld), new THREE.Vector3(0, 1, 0), 1, mood, lights, l);
      out.push(new THREE.Color(Math.max(l.r, 0.55), Math.max(l.g, 0.55), Math.max(l.b, 0.55)));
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
  const touch = new TouchStick(document.body, () => level.squeakNow());
  const pad = new GamepadInput(() => level.squeakNow());
  addEventListener("blur", () => { level.releaseAll(); touch.release(); });
  addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") level.squeakNow(); });
  const hint = document.getElementById("hint");
  if (hint) hint.textContent = matchMedia("(pointer: coarse)").matches ? "Drag to paddle and climb the walls · Tap to squeak"
    : "Up to paddle · Left/Right to climb the walls · Space to squeak · R to start again";

  // --- The mixed camera ---
  const cam = new THREE.PerspectiveCamera(PIPE_CAM.chaseFov, innerWidth / innerHeight, 0.05, 200);
  const follow = new FollowCam(new THREE.Vector2(c.minX + 2, 0));
  let kind: "chase" | "fixed" = "chase", blend = 1;
  const from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: PIPE_CAM.chaseFov };
  const chasePos = new THREE.Vector3();
  let chaseReady = false;
  const aim = new THREE.PerspectiveCamera(); // a camera, so lookAt points its -z (the view direction) at the target

  /** Where the camera wants to be this frame for the current mode. */
  const goal = (dt: number): { pos: THREE.Vector3; quat: THREE.Quaternion } => {
    if (level.mode === "pipe" || level.mode === "daylight") {
      const pipe = level.current;
      // Behind the duck along the pipe; near a pipe's start, back up the pipe that feeds it (or straight out of the first)
      let back = pipe.at(Math.max(0, level.s - PIPE_CAM.behind));
      if (level.s < PIPE_CAM.behind) {
        const feeder = level.pipes.find((p) => p.spec.next === pipe.spec.name);
        if (feeder) back = feeder.at(feeder.length - (PIPE_CAM.behind - level.s));
        else back = { ...back, pos: back.pos.clone().addScaledVector(back.tangent, level.s - PIPE_CAM.behind) };
      }
      const ahead = pipe.at(Math.min(pipe.length, level.s + PIPE_CAM.ahead));
      const roll = THREE.MathUtils.degToRad(level.angle * PIPE_CAM.roll);
      const up = back.up.clone().multiplyScalar(Math.cos(roll)).addScaledVector(back.right, -Math.sin(roll));
      const want = back.pos.clone().addScaledVector(up, PIPE_CAM.above);
      if (!chaseReady || dt === 0) chasePos.copy(want); else chasePos.lerp(want, 1 - Math.exp(-dt / PIPE_CAM.ease));
      // Never let the smoothing cut a corner through the pipe wall
      const off = chasePos.clone().sub(back.pos);
      if (off.length() > PIPES.radius * 0.6) chasePos.copy(back.pos).add(off.setLength(PIPES.radius * 0.6));
      chaseReady = true;
      const duckAt = level.pose().pos;
      const look = duckAt.clone().lerp(ahead.pos.clone().addScaledVector(ahead.up, -0.6), 0.5);
      aim.position.copy(b(chasePos.x, chasePos.y, chasePos.z));
      aim.up.copy(dir(up));
      aim.lookAt(b(look.x, look.y, look.z));
      return { pos: aim.position.clone(), quat: aim.quaternion.clone() };
    }
    chaseReady = false;
    const s = level.chamberSim;
    if (level.mode === "chamber") follow.update(dt, s.pos, s.vel);
    else follow.snap(new THREE.Vector2(level.air.pos.x, level.air.pos.y).add(new THREE.Vector2(level.air.vel.x, level.air.vel.y).multiplyScalar(0.3)));
    const target = b(follow.focus.x, follow.focus.y, c.z);
    aim.position.copy(target).add(offset);
    aim.up.set(0, 1, 0);
    aim.lookAt(target);
    return { pos: aim.position.clone(), quat: aim.quaternion.clone() };
  };

  const placeCamera = (dt: number) => {
    const want = level.mode === "pipe" || level.mode === "daylight" ? "chase" : "fixed";
    const g = goal(dt);
    if (want !== kind) {
      // Start a blend from wherever the camera is now (a restart from daylight jumps straight back)
      kind = want;
      blend = want === "chase" && level.s < 0.5 && level.pipe === 0 ? 1 : 0;
      from.pos.copy(cam.position);
      from.quat.copy(cam.quaternion);
      from.fov = cam.fov;
    }
    const fov = kind === "chase" ? PIPE_CAM.chaseFov : PIPE_CAM.fixedFov;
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
    layWater(dt);
    layPool();
    DAMS.forEach((_, i) => { socks[i].visible = !level.dams[i].popped; });
    // The duck: sat on the water, upright to it, beak along the flow
    const { pos, forward, up } = level.pose();
    const t = level.t;
    const sq = level.squeak > 0 ? Math.sin(level.squeak * Math.PI) : 0;
    const flying = level.mode === "air";
    const surfing = level.mode === "pipe" ? !!level.surfing : level.chamberSim.surfing;
    duck.object.rotation.set(0, 0, 0);
    duck.setPose({
      squash: 1 - 0.18 * sq + 0.03 * Math.sin(t * 2.1),
      beak_open: 26 * sq + (flying ? 20 : 0),
      eyes: flying ? "wide" : surfing || sq > 0.3 ? "happy" : "open",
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
  };

  placeCamera(0);
  return { camera: cam, update, hooks: { level, camera: () => ({ kind, blend }) } };
}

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
