/**
 * The pipe ride's camera: above the duck as it drops down the plughole, then a loose chase behind it in the pipes.
 *
 * Only works out where the camera is; src/pipesView.ts draws what it sees.
 */
import * as THREE from "three";
import { PLUGHOLE, Pipe, PipesLevel } from "./pipes";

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
  /** Seconds to blend from the drop to the chase. */
  blend: 0.6,
  /** Lens (vertical field of view, degrees): wide, for speed. */
  fov: 60,
};

/** Which camera is showing: above the fall, or behind the duck. */
export type CamKind = "drop" | "chase";

export interface PipesCameraSetup {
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
  /** Where a blend started from. */
  private readonly from = { pos: new THREE.Vector3(), quat: new THREE.Quaternion() };
  /** Where the camera wants to be this frame (a camera, so lookAt points its -z, the view direction, at the target). */
  private readonly aim = new THREE.PerspectiveCamera();
  /** The chase camera's own state (Blender axes): how far back along the pipes it is, what it looks at, its up. */
  private readonly chase = { ready: false, lag: PIPE_CAM.behind, look: new THREE.Vector3(), up: new THREE.Vector3(0, 0, 1) };
  /** The drop camera's height (Blender z). */
  private dropZ = 0;
  constructor(private readonly level: PipesLevel, private readonly b: ToThree, private readonly setup: PipesCameraSetup) {
    this.cam = new THREE.PerspectiveCamera(PIPE_CAM.fov, setup.aspect, 0.05, 200);
    this.kind = level.mode === "fall" ? "drop" : "chase";
  }

  /** Move the camera on by `dt` seconds. */
  update(dt: number) {
    const { cam, from, aim } = this;
    const want: CamKind = this.level.mode === "fall" ? "drop" : "chase";
    this.aimAs(want, dt);
    if (want !== this.kind) {
      // Start a blend from wherever the camera is now (a restart jumps straight to the drop)
      this.blend = want === "drop" ? 1 : 0;
      this.kind = want;
      from.pos.copy(cam.position);
      from.quat.copy(cam.quaternion);
    }
    if (this.blend < 1) {
      this.blend = Math.min(1, this.blend + dt / PIPE_CAM.blend);
      const e = THREE.MathUtils.smootherstep(this.blend, 0, 1);
      cam.position.lerpVectors(from.pos, aim.position, e);
      cam.quaternion.slerpQuaternions(from.quat, aim.quaternion, e);
    } else {
      cam.position.copy(aim.position);
      cam.quaternion.copy(aim.quaternion);
    }
  }

  /** Point `aim` where the camera of this kind wants to be this frame. */
  private aimAs(want: CamKind, dt: number) {
    if (want === "drop") this.aimDrop(dt);
    else this.aimChase(dt);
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

  /** Loose: lag behind along the pipe, a little more at speed, catching up slowly. */
  private aimChase(dt: number) {
    const { aim, b, chase, level } = this;
    const wantLag = PIPE_CAM.behind + PIPE_CAM.stretch * Math.abs(level.state().speed);
    chase.lag = chase.ready ? THREE.MathUtils.lerp(chase.lag, wantLag, ease(dt, PIPE_CAM.ease)) : wantLag;
    chase.lag = Math.min(PIPE_CAM.maxLag, chase.lag);
    const back = this.behindOnLine(level.pipe, level.s, chase.lag);
    const pipe = level.current;
    const ahead = pipe.at(THREE.MathUtils.clamp(level.s + PIPE_CAM.ahead, 0, pipe.length));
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

  /** A Blender direction in three.js axes. */
  private dir(v: THREE.Vector3) { return new THREE.Vector3(v.x, v.z, -v.y); }
}
