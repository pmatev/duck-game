/**
 * The pipes levels' mixed camera (Peter's pick): a chase camera behind the duck in the pipes and the
 * bath's fixed-angle follow camera in the chamber, blended when it changes, plus the cuts to the drop
 * down the plughole, the peek out of the drain grate and the garden finale.
 *
 * Only works out where the camera is; src/pipesView.ts shows and hides the scenery to match its `kind`.
 */
import * as THREE from "three";
import { FollowCam } from "./camera";
import { CHAMBER, GRATE, PLUGHOLE, Pipe, PipesLevel, STREAM } from "./pipes";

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

/** Which camera is showing: above the fall, behind the duck, fixed over the chamber, out of the drain grate, or the finale's. */
export type CamKind = "drop" | "chase" | "fixed" | "peek" | "garden";

export interface PipesCameraSetup {
  /** From the duck to the chamber's fixed camera (three.js axes). */
  offset: THREE.Vector3;
  /** The plughole's shaft: heights of the whirlpool at its top and the water at its bottom, and the way that water runs (Blender axes). */
  shaft: { top: number; water: number; downstream: THREE.Vector3 };
  aspect: number;
}

/** The share of the way to go this frame, easing over `secs` seconds (all of it when time stands still). */
const ease = (dt: number, secs: number) => (dt <= 0 ? 1 : 1 - Math.exp(-dt / secs));

export class PipesCamera {
  readonly cam: THREE.PerspectiveCamera;
  kind: CamKind;
  /** How far a blend from the last camera has got (1 = done). */
  blend = 1;
  private readonly follow = new FollowCam(new THREE.Vector2(CHAMBER.minX + 2, 0));
  /** Where a blend started from. */
  private readonly from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: PIPE_CAM.chaseFov };
  /** Where the camera wants to be this frame (a camera, so lookAt points its -z, the view direction, at the target). */
  private readonly aim = new THREE.PerspectiveCamera();
  /** The chase camera's own state (Blender axes): how far back along the pipes it is, what it looks at, its up. */
  private readonly chase = { ready: false, lag: PIPE_CAM.behind, look: new THREE.Vector3(), up: new THREE.Vector3(0, 0, 1) };
  /** The drop camera's height (Blender z). */
  private dropZ = 0;
  /** The finale's camera: seconds since the duck came out, and where it's looking (Blender axes). */
  private gardenFor = 0;
  private readonly gardenLook = new THREE.Vector3();

  constructor(private readonly level: PipesLevel, private readonly b: ToThree, private readonly setup: PipesCameraSetup) {
    this.cam = new THREE.PerspectiveCamera(PIPE_CAM.chaseFov, setup.aspect, 0.05, 200);
    this.kind = level.mode === "fall" ? "drop" : "fixed";
  }

  /** Move the camera on by `dt` seconds. */
  update(dt: number) {
    const { cam, from, aim } = this;
    this.gardenFor = this.level.mode === "daylight" ? this.gardenFor + dt : 0;
    const want = this.wanted();
    this.aimAs(want, dt);
    if (want !== this.kind) {
      // Start a blend from wherever the camera is now (a restart jumps straight to the drop)
      // (popping up through the grate, and dropping back down it, are cuts)
      // (and so is shooting out into the garden)
      this.blend = want === "drop" || want === "peek" || this.kind === "peek" || want === "garden" ? 1 : 0;
      this.kind = want;
      from.pos.copy(cam.position);
      from.quat.copy(cam.quaternion);
      from.fov = cam.fov;
    }
    const fov = this.kind === "fixed" ? PIPE_CAM.fixedFov : PIPE_CAM.chaseFov;
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / PIPE_CAM.blend);
      const e = THREE.MathUtils.smootherstep(this.blend, 0, 1);
      cam.position.lerpVectors(from.pos, aim.position, e);
      cam.quaternion.slerpQuaternions(from.quat, aim.quaternion, e);
      cam.fov = THREE.MathUtils.lerp(from.fov, fov, e);
    } else {
      cam.position.copy(aim.position);
      cam.quaternion.copy(aim.quaternion);
      cam.fov = fov;
    }
    cam.updateProjectionMatrix();
  }

  /** The camera for what the duck is doing now. */
  private wanted(): CamKind {
    const level = this.level;
    if (level.mode === "fall") return "drop";
    if (level.mode === "daylight") return "garden";
    if (level.mode !== "pipe") return "fixed";
    return level.peek > 0 && level.current.spec.name === "gutter" ? "peek" : "chase"; // (peeking out of the garden's drain grate)
  }

  /** Point `aim` where the camera of this kind wants to be this frame. */
  private aimAs(want: CamKind, dt: number) {
    if (want === "drop") this.aimDrop(dt);
    else if (want === "peek") this.aimPeek();
    else if (want === "garden") this.aimGarden(dt);
    else if (want === "chase") this.aimChase(dt);
    else this.aimFixed(dt);
    this.chase.ready = want === "chase"; // (any other camera, and the chase starts afresh next time)
  }

  /** Above the falling duck, looking straight down the shaft, downstream at the top of the screen. */
  private aimDrop(dt: number) {
    const { aim, b } = this, { shaft } = this.setup;
    const duckAt = this.level.pose().pos;
    const want = Math.min(shaft.top + 2.5, duckAt.z + PIPE_CAM.dropAbove);
    this.dropZ = this.kind !== "drop" || dt === 0 ? want : THREE.MathUtils.lerp(this.dropZ, want, ease(dt, PIPE_CAM.dropEase));
    aim.position.copy(b(PLUGHOLE.x, PLUGHOLE.y, this.dropZ));
    aim.up.copy(this.dir(shaft.downstream.clone().setZ(0).normalize()));
    aim.lookAt(b(PLUGHOLE.x, PLUGHOLE.y, shaft.water));
  }

  /** Up through the grate with the duck: just behind its head, looking out over the rainy lawn to the stream. */
  private aimPeek() {
    const { aim, b } = this;
    const [lx, ly, lz] = PIPE_CAM.peekLook;
    const back = PIPE_CAM.peekBack / Math.hypot(lx, ly);
    aim.position.copy(b(GRATE.x - lx * back, GRATE.y - ly * back, GRATE.z + PIPE_CAM.peekUp));
    aim.up.set(0, 1, 0);
    aim.lookAt(b(GRATE.x + lx, GRATE.y + ly, GRATE.z + lz));
  }

  /**
   * The finale: from the far bank, looking back at the pipe's mouth as the duck shoots out, then lifting slowly
   * up the far bank to look down the stream.
   */
  private aimGarden(dt: number) {
    const { aim, b, gardenLook } = this, { garden } = this.level;
    const e = THREE.MathUtils.smootherstep(this.gardenFor, 0, PIPE_CAM.liftTime);
    const [x0, y0, z0] = PIPE_CAM.liftFrom, [x1, y1, z1] = PIPE_CAM.liftTo;
    const at = new THREE.Vector3(x0 + (x1 - x0) * e, y0 + (y1 - y0) * e, z0 + (z1 - z0) * e);
    gardenLook.lerp(garden.pos, this.kind === "garden" && dt > 0 ? ease(dt, 0.3) : 1);
    aim.position.copy(b(gardenLook.x + at.x, gardenLook.y + at.y, STREAM.water + at.z));
    aim.up.set(0, 1, 0);
    // (at first a little above the duck, to take in the pipe's mouth it came out of)
    aim.lookAt(b(gardenLook.x - 1.5 * (1 - e), gardenLook.y - 1.5 * e, STREAM.water + 0.3 + 1.2 * (1 - e)));
    // Left/right steer across the stream as the screen shows it
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(aim.quaternion), ahead = new THREE.Vector3(0, 0, -1).applyQuaternion(aim.quaternion); // three axes
    garden.right.set(right.x, -right.z).normalize();
    garden.ahead.set(ahead.x, -ahead.z).normalize();
  }

  /** Loose: lag behind along the pipe, a little more at speed, catching up slowly. */
  private aimChase(dt: number) {
    const { aim, b, chase, level } = this;
    const wantLag = PIPE_CAM.behind + PIPE_CAM.stretch * Math.abs(level.state().speed);
    chase.lag = chase.ready ? THREE.MathUtils.lerp(chase.lag, wantLag, ease(dt, PIPE_CAM.ease)) : wantLag;
    chase.lag = Math.min(PIPE_CAM.maxLag, chase.lag);
    // Facing upstream (up the washing machine pipe), the camera hangs back downstream of the duck instead
    const back = level.facing > 0 ? this.behindOnLine(level.pipe, level.s, chase.lag) : this.aheadOnLine(level.pipe, level.s, chase.lag);
    const pipe = level.current;
    const ahead = pipe.at(THREE.MathUtils.clamp(level.s + PIPE_CAM.ahead * level.facing, 0, pipe.length));
    const lookWant = ahead.pos.clone().addScaledVector(ahead.up, -0.6).lerp(level.pose().pos, PIPE_CAM.watch);
    if (chase.ready) {
      chase.look.lerp(lookWant, ease(dt, PIPE_CAM.lookEase));
      chase.up.lerp(back.up, ease(dt, PIPE_CAM.upEase)).normalize();
    } else {
      chase.look.copy(lookWant);
      chase.up.copy(back.up);
    }
    const pos = back.pos.clone().addScaledVector(chase.up, PIPE_CAM.above);
    aim.position.copy(b(pos.x, pos.y, pos.z));
    aim.up.copy(this.dir(chase.up));
    aim.lookAt(b(chase.look.x, chase.look.y, chase.look.z));
  }

  /** The bath's fixed angle over the chamber, gliding after the duck (or to where it's about to land). */
  private aimFixed(dt: number) {
    const { aim, follow, level } = this, s = level.chamberSim;
    if (level.mode === "chamber") follow.update(dt, s.pos, s.vel);
    else follow.snap(new THREE.Vector2(level.air.pos.x, level.air.pos.y).add(new THREE.Vector2(level.air.vel.x, level.air.vel.y).multiplyScalar(0.3)));
    const target = this.b(follow.focus.x, follow.focus.y, CHAMBER.z + level.flood);
    aim.position.copy(target).add(this.setup.offset);
    aim.up.set(0, 1, 0);
    aim.lookAt(target);
  }

  /** A point on the pipes' centre line `back` units behind distance `s` along pipe `index`, walking back into feeder pipes (or straight out of the first). */
  private behindOnLine(index: number, s: number, back: number) {
    const { level } = this;
    let pipe = level.pipes[index], at = s - back;
    while (at < 0) {
      // (the newest pipe that runs into this one: a long pipe's piece made again keeps its name)
      let feeder: Pipe | undefined;
      for (let i = level.pipes.length - 1; i >= 0 && !feeder; i--) if (level.pipes[i].spec.next === pipe.spec.name && !level.retired.has(i)) feeder = level.pipes[i];
      if (!feeder) return pipe.samples[0]; // a capped top end: the camera stops at the cap
      pipe = feeder;
      at += feeder.length;
    }
    return pipe.at(at);
  }

  /** A point on a pipe's centre line `ahead` units downstream of `s`, carrying straight on out of its end. */
  private aheadOnLine(index: number, s: number, ahead: number) {
    const pipe = this.level.pipes[index];
    return pipe.at(Math.min(pipe.length - 0.2, s + ahead)); // never out of the mouth, where it would see the pipe from outside
  }

  /** A Blender direction in three.js axes. */
  private dir(v: THREE.Vector3) { return new THREE.Vector3(v.x, v.z, -v.y); }
}
