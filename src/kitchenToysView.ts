/** Drawing the kitchen's toys, rough version: the top shelf, the scales, the washing-up liquid bottle and its bubbles, and the baking tray. Rules: src/kitchenToys.ts. */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { ROOM, type KitchenLevel } from "./kitchen";
import type { Builder } from "./kitchenFloorView";
import { BUBBLES, SCALES, SHELF, TRAY } from "./kitchenToys";
import type { PaletteKey } from "./style";

/** A soap bubble: clear in the middle, with pink, green and blue swimming round its rim, and a window's glint. */
const bubbleMaterial = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, fade: { value: 1 } },
  vertexShader: `
    varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vP = position;
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform float t, fade; varying vec3 vN; varying vec3 vV; varying vec3 vP;
    void main() {
      vec3 n = normalize(vN);
      float rim = pow(1.0 - max(0.0, dot(n, vV)), 2.0);
      float swim = 3.0 * vP.y + 1.5 * sin(2.0 * vP.x + t) + rim * 5.0 - t * 0.7;
      vec3 sheen = 0.78 + 0.22 * cos(swim + vec3(0.0, 2.1, 4.2));
      float glint = smoothstep(0.90, 0.93, dot(n, normalize(vec3(-0.5, 0.65, 0.6)))) + 0.6 * smoothstep(0.965, 0.98, dot(n, normalize(vec3(0.55, -0.5, 0.65))));
      gl_FragColor = vec4(mix(sheen, vec3(1.0), glint), fade * clamp(0.1 + 0.85 * rim + 0.8 * glint, 0.0, 0.95));
      #include <colorspace_fragment>
    }`,
});

export function buildToys({ scene, b, C, F, box }: Builder, level: KitchenLevel) {
  const top = ROOM.counterZ, sh = SHELF, k = SCALES;
  const put = (geo: THREE.BufferGeometry, mat: THREE.Material, at: THREE.Vector3, into: THREE.Object3D = scene) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(at);
    m.castShadow = m.receiveShadow = true;
    into.add(m);
    return m;
  };

  // The shelf, on brackets
  box([sh.minX, sh.minY, top + sh.top - 0.35], [sh.maxX, 4, top + sh.top], F("boardWood"), 0.1);
  for (const x of [sh.minX + 1.6, sh.maxX - 1.6]) {
    box([x - 0.12, 3.6, top + sh.top - 2], [x + 0.12, 3.95, top + sh.top - 0.35], C("frame"), 0.05);
    const strut = put(new THREE.BoxGeometry(0.2, 0.2, 2.5), C("frame"), b(x, 2.85, top + sh.top - 1.1));
    strut.rotation.x = -0.72;
  }

  // The scales: a stand with a knob on top, a beam that tips on it, and a pan at each end
  const steel = C("chrome"), red = C("hotTap");
  put(new THREE.CylinderGeometry(0.85, 0.95, 0.22, 36), red, b(k.standX, k.y, top + 0.11));
  put(new THREE.CylinderGeometry(k.standR * 0.7, k.standR, 1.7, 24), red, b(k.standX, k.y, top + 1));
  put(new THREE.SphereGeometry(0.28, 20, 14), C("frame"), b(k.standX, k.y, top + 2));
  const arm = k.farX - k.standX, middle = k.low + k.swing / 2;
  const beam = put(new RoundedBoxGeometry(2 * arm, 0.16, 0.3, 2, 0.06), C("frame"), b(k.standX, k.y, top + middle - 0.3));
  const pan = () => {
    const g = new THREE.Group();
    put(new THREE.LatheGeometry([[0, -0.1], [0.6, -0.1], [0.93, 0.04], [1, 0.12], [0.93, 0.1], [0.6, 0], [0, 0]].map(([x, y]) => new THREE.Vector2(x * k.panR, y)), 40), steel, new THREE.Vector3(), g);
    put(new THREE.CylinderGeometry(0.12, 0.12, 0.25, 14), steel, new THREE.Vector3(0, -0.2, 0), g);
    scene.add(g);
    return g;
  };
  const nearPan = pan(), farPan = pan();

  // The washing-up liquid: a squeezy bottle with a label and a nozzle
  const bt = BUBBLES.bottle, bottle = new THREE.Group();
  bottle.position.copy(b(bt.x, bt.y, top));
  scene.add(bottle);
  put(new THREE.LatheGeometry([[0, 0], [1, 0], [1, 1.5], [0.8, 1.85], [0.4, 2.05], [0.4, 2.15], [0, 2.15]].map(([x, y]) => new THREE.Vector2(x * bt.r, y)), 40), C("leaf"), new THREE.Vector3(), bottle);
  put(new THREE.CylinderGeometry(bt.r * 1.015, bt.r * 1.015, 0.75, 40), C("cream"), new THREE.Vector3(0, 0.85, 0), bottle);
  put(new THREE.CylinderGeometry(0.1, 0.2, 0.45, 20), red, new THREE.Vector3(0, 2.35, 0), bottle);

  // Bubbles: one mesh for each there can be, one round the duck, and one popping
  const ball = new THREE.SphereGeometry(1, 40, 28);
  const makeBubble = () => { const m = new THREE.Mesh(ball, bubbleMaterial()); m.visible = false; m.renderOrder = 5; scene.add(m); return m; };
  const floating = Array.from({ length: BUBBLES.most }, makeBubble), around = makeBubble(), popping = makeBubble();
  const drops = Array.from({ length: 10 }, (_, i) => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), F("bubble"));
    m.visible = false;
    scene.add(m);
    return { m, dir: new THREE.Vector3(Math.cos(i * 2.4) * 0.9, ((i * 0.37) % 1) * 1.6 - 0.5, Math.sin(i * 2.4) * 0.9) };
  });
  let popped = level.popped, sincePop = Infinity, t = 0;

  return {
    update(dt: number) {
      t += dt;
      const { scales, bubbles, sim: s } = level;
      const lift = k.swing * scales.tilt;
      nearPan.position.copy(b(k.panX, k.y, top + k.low + lift));
      farPan.position.copy(b(k.farX, k.y, top + k.low + k.swing - lift));
      beam.rotation.z = Math.atan(k.swing / 2 / arm) * (1 - 2 * scales.tilt);

      const squeeze = Math.max(0, 1 - bubbles.sinceSquirt / 0.5);
      bottle.scale.set(1 - 0.22 * squeeze, 1 + 0.1 * squeeze, 1 - 0.22 * squeeze);

      const wobble = (m: THREE.Mesh, r: number, seed: number) => {
        const w = 0.035 * Math.sin(t * 3.1 + seed);
        m.scale.set(r * (1 + w), r * (1 - w), r * (1 + 0.5 * w));
        (m.material as THREE.ShaderMaterial).uniforms.t.value = t + seed;
        m.visible = true;
      };
      floating.forEach((m, i) => {
        const o = bubbles.all[i];
        if (!o) { m.visible = false; return; }
        const grown = Math.min(1, o.age / BUBBLES.grow);
        wobble(m, BUBBLES.r * (0.1 + 0.9 * grown * (2 - grown)), i * 2);
        m.position.copy(b(o.pos.x, o.pos.y, top + o.z));
        (m.material as THREE.ShaderMaterial).uniforms.fade.value = Math.min(1, (BUBBLES.life - o.age) * 2);
      });
      const middle = b(s.pos.x, s.pos.y, top + level.z + 0.5);
      around.visible = false;
      if (level.mode === "bubble") { wobble(around, BUBBLES.r * (1 + 0.15 * Math.exp(-5 * level.modeFor) * Math.sin(level.modeFor * 18)), 1); around.position.copy(middle); }

      sincePop = level.popped !== popped ? 0 : sincePop + dt;
      if (sincePop === 0 && dt > 0 || level.popped !== popped) popping.position.copy(middle);
      popped = level.popped;
      const gone = sincePop / 0.35;
      popping.visible = gone < 0.4;
      popping.scale.setScalar(BUBBLES.r * (1 + 0.6 * gone));
      (popping.material as THREE.ShaderMaterial).uniforms.fade.value = Math.max(0, 1 - gone * 2.5);
      for (const { m, dir } of drops) {
        m.visible = gone < 1;
        m.position.copy(popping.position).addScaledVector(dir, 1 + gone);
        m.position.y -= gone * gone * 0.9;
        m.scale.setScalar(Math.max(0.01, 1 - gone));
      }
    },
  };
}

/** The baking tray: shallow, with a rolled rim and a handle at each end. Its origin is at the waterline. */
export function makeTray(C: (k: PaletteKey) => THREE.Material): THREE.Object3D {
  const g = new THREE.Group(), { halfX: x, halfY: y } = TRAY;
  const add = (w: number, h: number, d: number, at: [number, number, number], mat: PaletteKey = "chrome") => {
    const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(w, h, d) * 0.45), C(mat));
    m.position.set(...at);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  add(2 * x, 0.1, 2 * y, [0, 0, 0], "plug");
  for (const i of [-1, 1]) {
    add(2 * x + 0.1, 0.32, 0.12, [0, 0.12, i * y]);
    add(0.12, 0.32, 2 * y + 0.1, [i * x, 0.12, 0]);
    add(0.32, 0.08, 0.9, [i * (x + 0.18), 0.24, 0]);
  }
  return g;
}
