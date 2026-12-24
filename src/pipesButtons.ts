/**
 * The long pipe's lost buttons as drawn: their look, where each sits on the water, and their slow wobble.
 * Which buttons there are, and catching them, live in src/pipesWind.ts; this file only draws them.
 */
import * as THREE from "three";
import { PIPES, radiusOf, type Button, type Pipe, type PipesLevel } from "./pipes";
import { WIND } from "./pipesWind";

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;

/** Lost buttons in the long pipe: their colours, glow, and how long "All buttons!" shows. */
export const BUTTONS_LOOK = { colours: ["#E8574A", "#F2C94C", "#4FA3E0", "#F28DB2", "#6CC06A", "#B07FE0"], glow: 0.7, halo: 2.2, homeShow: 3 };
const wobble = new THREE.Quaternion(), Z_AXIS = new THREE.Vector3(0, 0, 1);
const dir = (v: THREE.Vector3) => new THREE.Vector3(v.x, v.z, -v.y); // a Blender direction in three.js axes

/** A sewing button: a fat disc with a raised rim and four thread holes, glowing its own colour a little so it reads in the blue. */
function makeButtonLook() {
  const r = WIND.buttonRadius;
  const disc = new THREE.CylinderGeometry(r, r, 0.12, 28).rotateX(Math.PI / 2);
  const rim = new THREE.TorusGeometry(r * 0.82, r * 0.12, 8, 28);
  rim.translate(0, 0, 0.06);
  const holes = new THREE.CircleGeometry(r * 0.11, 12);
  const holeMat = new THREE.MeshBasicMaterial({ color: "#2A2238" });
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const x = cv.getContext("2d")!;
  const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,240,200,0.9)"); grad.addColorStop(0.4, "rgba(255,226,160,0.35)"); grad.addColorStop(1, "rgba(255,220,150,0)");
  x.fillStyle = grad; x.fillRect(0, 0, 64, 64);
  const haloMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  // Always behind the button, however it's turned: the halo faces the camera, so without this it cuts through a button seen side-on
  haloMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace("gl_Position = projectionMatrix * mvPosition;",
      `mvPosition.z -= ${(r * 1.1).toFixed(3)};\n\tgl_Position = projectionMatrix * mvPosition;`);
  };
  const mats = new Map<number, THREE.MeshLambertMaterial>();
  return {
    make(pick: number) {
      const colour = BUTTONS_LOOK.colours[pick % BUTTONS_LOOK.colours.length];
      let mat = mats.get(pick % BUTTONS_LOOK.colours.length);
      if (!mat) {
        mat = new THREE.MeshLambertMaterial({ color: colour, emissive: new THREE.Color(colour).multiplyScalar(BUTTONS_LOOK.glow) });
        mats.set(pick % BUTTONS_LOOK.colours.length, mat);
      }
      const g = new THREE.Group();
      // A warm halo behind it, so it shows from far down the pipe
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(BUTTONS_LOOK.halo);
      halo.position.z = -0.1;
      g.add(halo, new THREE.Mesh(disc, mat), new THREE.Mesh(rim, mat));
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const h = new THREE.Mesh(holes, holeMat);
        h.position.set(x * r * 0.26, y * r * 0.26, 0.065);
        g.add(h);
      }
      return g;
    },
  };
}

/** The buttons drawn in the scene: added with their pipe piece, dropped once it's behind the duck. */
export class PipeButtons {
  private readonly look = makeButtonLook();
  private readonly meshes = new Map<Button, THREE.Object3D>();

  constructor(private readonly level: PipesLevel, private readonly scene: THREE.Scene, private readonly b: ToThree) {}

  /** Draw the buttons lying in the long pipe's piece `index`. */
  addPipe(index: number, pipe: Pipe) {
    const { b } = this;
    for (const btn of this.level.wind.buttons) {
      if (btn.pipe !== index) continue;
      const mesh = this.look.make(btn.colour);
      const p = pipe.at(btn.s), a = THREE.MathUtils.degToRad(btn.angle);
      const out = p.up.clone().multiplyScalar(-Math.cos(a)).addScaledVector(p.right, Math.sin(a));
      // Bobbing on the water, where the duck rides, its face to the oncoming duck, standing up off the wall
      const at = p.pos.clone().addScaledVector(out, radiusOf(pipe.spec) - PIPES.depth - WIND.buttonFloat);
      mesh.position.copy(b(at.x, at.y, at.z));
      const face = dir(p.tangent).negate(), upright = dir(out).negate();
      upright.addScaledVector(face, -upright.dot(face)).normalize();
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(upright, face), upright, face));
      mesh.userData.base = mesh.quaternion.clone();
      this.scene.add(mesh);
      this.meshes.set(btn, mesh);
    }
  }

  /** Drop the buttons in pieces the duck has left behind. */
  dropRetired() {
    for (const [btn, mesh] of this.meshes) if (this.level.retired.has(btn.pipe)) { this.scene.remove(mesh); this.meshes.delete(btn); }
  }

  /** Hide caught buttons (and all of them once enough are caught), and wobble the rest. */
  update() {
    const level = this.level;
    for (const [btn, mesh] of this.meshes) {
      mesh.visible = !btn.taken && level.wind.caught < level.wind.need;
      // A slow wobble, so it catches the light and the eye
      mesh.quaternion.copy(mesh.userData.base).multiply(wobble.setFromAxisAngle(Z_AXIS, 0.5 * Math.sin(level.t * 2 + btn.colour)));
    }
  }

  /** Whether a button is drawn and showing (for the test hooks). */
  shown(btn: Button) { return !!this.meshes.get(btn)?.visible; }
}
