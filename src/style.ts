/**
 * The game's art style, ported from art/scenes/style.py.
 *
 * Rounded objects (duck, tub, props) use a cel shader computed from camera-space
 * normals: two hard bands, a crisp highlight blob and a faint rim on the shadow side.
 * They are lit flat and never self-shadow, but they still cast shadows.
 *
 * Floors, walls and water are flat colour: an ambient level plus the sun where it is
 * not blocked, so only cast shadows vary across them.
 */
import * as THREE from "three";

export const PALETTE = {
  duck: "#F7CE4A",
  beak: "#EE8A55",
  eye: "#3B3734",
  water: "#93D3DE",
  bubble: "#FBFDFC",
  tub: "#F6F2EA",
  tubIn: "#E6E1D6",
  feet: "#D99A7E",
  grout: "#E9EEDF",
  floor: "#BFD6B6",
  floor2: "#ACC7A4",
  wall: "#F0E2CF",
  trim: "#DCA38B",
  mat: "#EBA1A0",
  soap: "#C8A9DE",
  towel: "#86BDB0",
  mirror: "#CFE7EC",
  frame: "#E7B65B",
  pot: "#D98B6A",
  leaf: "#7DB07A",
  sink: "#F6F2EA",
  /** The bath tap: a pale chrome spout, and red (hot) and blue (cold) handle caps. */
  chrome: "#CFDDE6",
  hotTap: "#E8796B",
  coldTap: "#6FA8DC",
  /** The bath plug (dark rubber). */
  plug: "#4B4A57",
  // The kitchen (src/kitchenView.ts)
  counter: "#E9D3B4",
  counterWet: "#CDAE8C",
  cabinet: "#8FB9A8",
  tile: "#F7EEDF",
  boardWood: "#C98F5F",
  sponge: "#F2C14E",
  spongePad: "#5FA97A",
  lemon: "#F6DC5A",
  orange: "#F0964A",
  bowl: "#7FA8D6",
  cup: "#E58F8F",
  jamJar: "#C75B6B",
  flourJar: "#EFE6D8",
  teaJar: "#6E9E94",
  sky: "#BFE3F2",
  // The garden (src/gardenView.ts)
  lawn: "#A9CF8E",
  hedge: "#6FA36F",
  soil: "#B98A66",
  stone: "#B9B7C2",
  bark: "#A47551",
  hose: "#5FA97A",
  petal: "#FFF8EC",
  tulip: "#E8796B",
  carrot: "#F0964A",
  lilyPad: "#6DB47C",
  duckling: "#F6DC8A",
  hen: "#B08460",
  studio: "#F3E6D6",
  spot: "#EADACB",
  // NPCs (art/scenes/export_npcs.py; look sheets in the NPC visual design doc)
  skin: "#B97A57",
  skinGran: "#C48A66",
  hairPip: "#5A3A2E",
  hairDad: "#3E2A22",
  hairGran: "#D8D8E2",
  pipShirt: "#A893D9",
  denim: "#5E8CCB",
  welly: "#D95B5B",
  gown: "#3F5A8A",
  gownBelt: "#8FB3E0",
  slipper: "#9A9AA6",
  cardigan: "#8E5E94",
  apron: "#74A865",
  teal: "#4F9C9A",
  dogCoat: "#D9A066",
  cream: "#F3E3C8",
  catCoat: "#8C93A8",
  catBib: "#F4F1EC",
  collarRed: "#D9534F",
  bell: "#E0B44C",
  fish: "#F2954A",
  fin: "#F7C08A",
  /** Modelled facial features; hidden when the face is drawn on instead (src/faces.ts). */
  ink: "#3B3734",
  inkBrow: "#3E2A22",
} as const;

export type PaletteKey = keyof typeof PALETTE;

/** Highlight strength per material (0 = no highlight blob). */
const HIGHLIGHT: Partial<Record<PaletteKey, number>> = {
  duck: 0.7, beak: 0.5, eye: 1.0, bubble: 0.9, tub: 0.5, sink: 0.5,
  pot: 0.45, leaf: 0.45, soap: 0.5, feet: 0.4, frame: 0.5, chrome: 0.9, hotTap: 0.6, coldTap: 0.6,
  sponge: 0.2, lemon: 0.6, orange: 0.6, bowl: 0.6, cup: 0.6, jamJar: 0.6, flourJar: 0.4, teaJar: 0.6,
  ink: 1.0, welly: 0.5, teal: 0.5, bell: 0.8, fish: 0.6, collarRed: 0.4,
};

export const AMBIENT = 0.66; // flat base brightness (shadow level)
export const SUN = 0.42; // brightness added where the sun reaches
const SHADOW_TINT = new THREE.Vector3(0.8, 0.74, 0.9); // shadows lean cool and purple
const SUN_COLOR = new THREE.Color(1.0, 0.97, 0.9);

// Screen light, fixed to the camera: upper left, towards the viewer.
// three.js view space has +Z towards the viewer (Cycles has -Z).
const L_CAM = new THREE.Vector3(-0.55, 0.65, 0.55).normalize();
const H_CAM = L_CAM.clone().add(new THREE.Vector3(0, 0, 1)).normalize();

/** Direction towards the sun in three.js world space (46° up, from behind left). */
export function sunDirection(): THREE.Vector3 {
  // Blender: Euler(90° - elev, 0, az) applied to +Z, then Z-up -> Y-up.
  const elev = THREE.MathUtils.degToRad(46);
  const az = THREE.MathUtils.degToRad(-130);
  const b = new THREE.Vector3(0, 0, 1)
    .applyAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2 - elev)
    .applyAxisAngle(new THREE.Vector3(0, 0, 1), az);
  return new THREE.Vector3(b.x, b.z, -b.y).normalize();
}

const celVertex = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  varying vec3 vNormal;
  void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    vNormal = normalize(transformedNormal);
  }
`;

const celFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uShadow;
  uniform vec3 uHigh;
  uniform vec3 uRim;
  uniform float uHighlight;
  uniform float uBright;
  uniform vec3 uLight;
  uniform vec3 uHalf;
  varying vec3 vNormal;
  void main() {
    vec3 n = normalize(vNormal);
    float lit = smoothstep(0.16, 0.20, dot(n, uLight));          // hard terminator
    vec3 c = mix(uShadow, uColor, lit);
    if (uHighlight > 0.0) {
      float spec = smoothstep(0.982, 0.986, dot(n, uHalf));      // crisp highlight blob
      c = mix(c, uHigh, spec);
    }
    float facing = 1.0 - abs(n.z);
    float rim = smoothstep(0.80, 0.83, facing) * (1.0 - lit);    // rim on the shadow side
    c = mix(c, uRim, rim);
    gl_FragColor = vec4(c * uBright, 1.0);
    #include <colorspace_fragment>
  }
`;

const flatVertex = /* glsl */ `
  #include <common>
  #include <skinning_pars_vertex>
  #include <shadowmap_pars_vertex>
  void main() {
    #include <beginnormal_vertex>
    #include <skinbase_vertex>
    #include <skinnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <skinning_vertex>
    #include <project_vertex>
    #include <worldpos_vertex>
    #include <shadowmap_vertex>
  }
`;

const flatFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uSunColor;
  uniform float uAmbient;
  uniform float uSun;
  #include <common>
  #include <packing>
  #include <bsdfs>
  #include <lights_pars_begin>
  #include <shadowmap_pars_fragment>
  #include <shadowmask_pars_fragment>
  void main() {
    float vis = getShadowMask();
    vec3 c = uColor * (uAmbient + uSun * vis * uSunColor);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }
`;

function linear(hex: string): THREE.Color {
  return new THREE.Color(hex); // three converts sRGB hex to the linear working space
}

/** Cel-shaded material for rounded objects. Works on skinned meshes too. */
export function celMaterial(key: PaletteKey): THREE.ShaderMaterial {
  const col = linear(PALETTE[key]);
  const hl = HIGHLIGHT[key] ?? 0;
  const shadow = new THREE.Color(col.r * SHADOW_TINT.x, col.g * SHADOW_TINT.y, col.b * SHADOW_TINT.z);
  const lift = (amt: number) =>
    new THREE.Color(col.r + (1 - col.r) * amt, col.g + (1 - col.g) * amt, col.b + (1 - col.b) * amt);
  const m = new THREE.ShaderMaterial({
    name: `cel-${key}`,
    vertexShader: celVertex,
    fragmentShader: celFragment,
    uniforms: {
      uColor: { value: col },
      uShadow: { value: shadow },
      uHigh: { value: lift(hl) },
      uRim: { value: lift(0.25) },
      uHighlight: { value: hl },
      uBright: { value: AMBIENT + SUN },
      uLight: { value: L_CAM },
      uHalf: { value: H_CAM },
    },
  });
  return m;
}

/** Flat colour that only varies where something casts a shadow on it. */
export function flatMaterial(key: PaletteKey): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: `flat-${key}`,
    vertexShader: flatVertex,
    fragmentShader: flatFragment,
    lights: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.lights,
      {
        uColor: { value: linear(PALETTE[key]) },
        uSunColor: { value: SUN_COLOR },
        uAmbient: { value: AMBIENT },
        uSun: { value: SUN },
      },
    ]),
  });
}

/** Sun light set up for soft cast shadows over an area of the given half-size. */
/** `halfSize`: half the width of the square the sun casts shadows over; `distance`: how far back the sun sits. */
export function makeSun(halfSize: number, target = new THREE.Vector3(), distance = 30): THREE.DirectionalLight {
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  sun.position.copy(target).addScaledVector(sunDirection(), distance);
  sun.target.position.copy(target);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 6; // soft edges, like the 14° sun in Blender
  sun.shadow.blurSamples = 16;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.02;
  const cam = sun.shadow.camera;
  cam.left = -halfSize; cam.right = halfSize; cam.top = halfSize; cam.bottom = -halfSize;
  cam.near = 1; cam.far = distance + 40;
  return sun;
}
