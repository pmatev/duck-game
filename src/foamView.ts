/**
 * Draws the soap foam from src/foam.ts in one of a few looks, picked with ?foam=:
 *   mix      (default) cloud puffs mixed with clusters of loose bubbles that pop when the duck touches them
 *            (the foam is made with { bubbles } for this look: see foamOptions)
 *   suds     suds blanket: the puffs melt into one soft foam surface (2D metaballs) that thins
 *            into lacy bubbles at its edges
 *   puffs    cloud puffs: lumpy little meringue domes with soft shading and pale see-through edges
 *   bubbles  airy bubbles: each puff is a cluster of see-through soap bubbles with rainbow rims
 *   balls    the old white balls, but moving with the new foam behaviour (for comparison)
 *   none     no foam drawn (it still moves), to compare against
 * All are cheap: one or two draw calls each, sized for an iPad.
 */
import * as THREE from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { FOAM, mulberry32, type Foam, type FoamOptions, type Puff } from "./foam";
import { AMBIENT, SUN, celMaterial } from "./style";

export const FOAM_LOOKS = ["mix", "suds", "puffs", "bubbles", "balls", "none"] as const;
export type FoamLook = (typeof FOAM_LOOKS)[number];

type ToThree = (x: number, y: number, z: number) => THREE.Vector3;
interface Ctx {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  b: ToThree;
  foam: Foam;
  /** Water surface height at rest (Blender z). */
  z: number;
  /** How far big waves lift the water at (x, y), so the foam rides them. */
  rise?: (x: number, y: number) => number;
}
export interface FoamView {
  /** Follow the foam simulation (cheap, runs every update). */
  update(): void;
  /** Work that only matters for a drawn frame, done just before it is drawn. */
  beforeRender?(): void;
  /** How many foam shapes it is drawing (instances, or blobs in the suds), for tests. */
  drawn(): number;
}

/** Settings for the foam simulation that a look needs. */
export function foamOptions(look: FoamLook): FoamOptions {
  return look === "mix" ? { bubbles: 0.4 } : {};
}

type Filter = (p: Puff) => boolean;
const all: Filter = () => true;

export function makeFoamView(look: FoamLook, ctx: Ctx): FoamView {
  switch (look) {
    case "mix": {
      const views = [puffsView(ctx, (p) => !p.bubbly), bubblesView(ctx, (p) => p.bubbly), popsView(ctx)];
      return { update() { for (const v of views) v.update(); }, drawn: () => views.reduce((n, v) => n + v.drawn(), 0) };
    }
    case "puffs": return puffsView(ctx);
    case "bubbles": return bubblesView(ctx);
    case "balls": return ballsView(ctx);
    case "none": return { update() {}, drawn: () => 0 };
    default:
      // The suds blanket draws into a half-float texture; where the GPU can't, fall back to cloud puffs
      if (ctx.renderer.extensions.has("EXT_color_buffer_half_float") || ctx.renderer.extensions.has("EXT_color_buffer_float")) return sudsView(ctx);
      console.warn("Suds foam is off: this browser can't render to half-float textures. Showing cloud puffs.");
      return puffsView(ctx);
  }
}

// Screen light, the same one the cel shader uses (view space: upper left, towards the viewer).
const L_CAM = new THREE.Vector3(-0.55, 0.65, 0.55).normalize();
const H_CAM = L_CAM.clone().add(new THREE.Vector3(0, 0, 1)).normalize();
const BRIGHT = AMBIENT + SUN;

const dummy = new THREE.Object3D();

/** Puff placement shared by the instanced looks: squashed flatter and wider by a bump, with a slow breathing wobble. */
function placePuff(ctx: Ctx, x: number, y: number, r: number, squish: number, seed: number, t: number, flat = 0.62) {
  const breathe = 1 + 0.04 * Math.sin(t * 1.3 + seed * 20);
  const wob = squish * Math.sin(t * 18 + seed * 10);
  const s = r * breathe;
  dummy.position.copy(ctx.b(x, y, ctx.z + (ctx.rise?.(x, y) ?? 0)));
  dummy.rotation.set(0, seed * Math.PI * 2, 0);
  dummy.scale.set(s * (1 + 0.25 * squish + 0.06 * wob), s * flat * (1 - 0.35 * squish - 0.1 * wob), s * (1 + 0.25 * squish - 0.06 * wob));
  dummy.updateMatrix();
  return dummy.matrix;
}

// --- A: cloud puffs ----------------------------------------------------------------------------

/** A lumpy dome, like a dollop of meringue: a sphere with soft bumps pushed out of its top. */
function lumpyDome(seed: number): THREE.BufferGeometry {
  const rand = mulberry32(seed);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 3);
  g.deleteAttribute("normal");
  g.deleteAttribute("uv");
  g = mergeVertices(g);
  const lumps = Array.from({ length: 8 }, () => {
    const a = rand() * Math.PI * 2, up = 0.15 + rand() * 0.85;
    const h = Math.sqrt(1 - up * up);
    return { d: new THREE.Vector3(Math.cos(a) * h, up, Math.sin(a) * h), amp: 0.12 + rand() * 0.16, w: 0.55 + rand() * 0.25 };
  });
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let r = 0.82;
    for (const l of lumps) {
      const c = (v.dot(l.d) - l.w) / (1 - l.w);
      if (c > 0) r += l.amp * Math.sin(c * Math.PI * 0.5);
    }
    v.multiplyScalar(r);
    if (v.y < -0.2) v.y = -0.2; // flat underneath (it sits in the water)
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

const softVertex = /* glsl */ `
  #include <common>
  varying vec3 vNormal;
  void main() {
    #include <beginnormal_vertex>
    #include <defaultnormal_vertex>
    #include <begin_vertex>
    #include <project_vertex>
    vNormal = normalize(transformedNormal);
  }
`;

function puffsView(ctx: Ctx, show: Filter = all): FoamView {
  const mat = new THREE.ShaderMaterial({
    name: "foam-puffs",
    vertexShader: softVertex,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor, uShadow, uEdge, uLight;
      uniform float uBright;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        float lit = smoothstep(-0.1, 0.45, dot(n, uLight));     // a soft, wide terminator
        vec3 c = mix(uShadow, uColor, lit);
        float fres = 1.0 - abs(n.z);
        c = mix(c, uEdge, smoothstep(0.45, 1.0, fres) * 0.7);    // pale, watery edges read as see-through
        gl_FragColor = vec4(c * uBright, 1.0);
        #include <colorspace_fragment>
      }
    `,
    uniforms: {
      uColor: { value: new THREE.Color("#FFFFFF").multiplyScalar(0.94) },
      uShadow: { value: new THREE.Color("#D3D9EE") },
      uEdge: { value: new THREE.Color("#C4E6EE") },
      uLight: { value: L_CAM },
      uBright: { value: BRIGHT },
    },
  });
  const variants = [11, 23, 37].map((seed) => {
    const m = new THREE.InstancedMesh(lumpyDome(seed), mat, FOAM.maxCount);
    m.castShadow = true;
    m.frustumCulled = false;
    ctx.scene.add(m);
    return m;
  });
  return {
    update() {
      const counts = [0, 0, 0];
      const t = ctx.foam.t;
      for (const p of ctx.foam.puffs) {
        if (!show(p)) continue;
        const k = p.id % 3;
        variants[k].setMatrixAt(counts[k]++, placePuff(ctx, p.x, p.y, p.shown * 1.05, p.squish, p.seed, t));
      }
      variants.forEach((m, k) => { m.count = counts[k]; m.instanceMatrix.needsUpdate = true; });
    },
    drawn: () => variants.reduce((n, m) => n + m.count, 0),
  };
}

// --- B: suds blanket ---------------------------------------------------------------------------

/** Density at which the foam surface starts, and how tall a lone puff stands (units). */
const SUDS_EDGE = 0.35;
const SUDS_HEIGHT = 0.36;

function sudsView(ctx: Ctx): FoamView {
  const bd = ctx.foam.bounds;
  const W = bd.maxX - bd.minX, H = bd.maxY - bd.minY;
  const texW = 384, texH = Math.round(texW * H / W);

  // 1. Each puff adds a soft blob of "foam density" into a small top-down texture of the water
  //    (half-float, so the slopes the lighting is worked out from stay smooth)
  const rt = new THREE.WebGLRenderTarget(texW, texH, { type: THREE.HalfFloatType, depthBuffer: false });
  const splatPos = new Float32Array(FOAM.maxCount * 3);
  const splatSize = new Float32Array(FOAM.maxCount);
  const splatGeo = new THREE.BufferGeometry();
  splatGeo.setAttribute("position", new THREE.BufferAttribute(splatPos, 3).setUsage(THREE.DynamicDrawUsage));
  splatGeo.setAttribute("size", new THREE.BufferAttribute(splatSize, 1).setUsage(THREE.DynamicDrawUsage));
  const splats = new THREE.Points(splatGeo, new THREE.ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute float size;
      void main() { gl_Position = vec4(position.xy, 0.0, 1.0); gl_PointSize = size; }
    `,
    fragmentShader: /* glsl */ `
      void main() {
        vec2 q = gl_PointCoord * 2.0 - 1.0;
        float d = max(0.0, 1.0 - dot(q, q));
        gl_FragColor = vec4(d * d);
      }
    `,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, depthTest: false, depthWrite: false, transparent: true,
  }));
  splats.frustumCulled = false;
  const splatScene = new THREE.Scene();
  splatScene.add(splats);
  const splatCam = new THREE.Camera();

  // 2. A grid over the water rises where the density is high, and is cut away where it is low
  const geo = new THREE.PlaneGeometry(W, H, 220, Math.round(220 * H / W)).rotateX(-Math.PI / 2);
  const mat = new THREE.ShaderMaterial({
    name: "foam-suds",
    transparent: true,
    uniforms: {
      uDensity: { value: rt.texture },
      uTexel: { value: new THREE.Vector2(1 / texW, 1 / texH) },
      uSize: { value: new THREE.Vector2(W, H) },
      uEdge: { value: SUDS_EDGE },
      uHeight: { value: SUDS_HEIGHT },
      uColor: { value: new THREE.Color("#FFFFFF").multiplyScalar(0.94) },
      uShadow: { value: new THREE.Color("#D3D9EE") },
      uPore: { value: new THREE.Color("#C9E3EC") },
      uLight: { value: L_CAM },
      uBright: { value: BRIGHT },
    },
    vertexShader: /* glsl */ `
      uniform sampler2D uDensity;
      uniform float uEdge, uHeight;
      varying vec2 vUv;
      float heightAt(float d) { float x = clamp((d - uEdge) / (2.2 - uEdge), 0.0, 1.0); return uHeight * x * (2.0 - x); }
      void main() {
        vUv = uv;
        float d = texture2D(uDensity, uv).r;
        vec3 p = position;
        p.y += heightAt(d);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uDensity;
      uniform vec2 uTexel, uSize;
      uniform float uEdge, uHeight, uBright;
      uniform vec3 uColor, uShadow, uPore, uLight;
      varying vec2 vUv;
      float dens(vec2 uv) { return texture2D(uDensity, uv).r; }
      float heightAt(float d) { float x = clamp((d - uEdge) / (2.2 - uEdge), 0.0, 1.0); return uHeight * x * (2.0 - x); }
      vec2 hash2(vec2 p) {
        p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
        return fract(sin(p) * 43758.5453);
      }
      // The nearest of a scatter of points: xy = offset from it, z = distance
      vec3 cells(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        vec3 best = vec3(0.0, 0.0, 9.0);
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 g = vec2(float(x), float(y));
          vec2 o = g + 0.15 + 0.7 * hash2(i + g) - f;
          float l = length(o);
          if (l < best.z) best = vec3(-o, l);
        }
        return best;
      }
      void main() {
        float d = dens(vUv);
        if (d < uEdge) discard;
        // Slope from neighbouring densities: x along the tub, z towards the viewer
        float hx = heightAt(dens(vUv + vec2(uTexel.x, 0.0))) - heightAt(dens(vUv - vec2(uTexel.x, 0.0)));
        float hz = heightAt(dens(vUv + vec2(0.0, uTexel.y))) - heightAt(dens(vUv - vec2(0.0, uTexel.y)));
        vec3 nWorld = normalize(vec3(-hx / (2.0 * uTexel.x * uSize.x), 1.0, hz / (2.0 * uTexel.y * uSize.y)));
        // Lumpy, cottony top: every bubble in the foam is a little dome (big ones and small ones)
        vec2 wp = vUv * uSize;
        vec3 big = cells(wp * 3.2), small = cells(wp * 9.0 + 17.0);
        float thin = 1.0 - smoothstep(uEdge, uEdge + 0.3, d);
        vec2 bump = big.xy * 2.0 * smoothstep(0.75, 0.2, big.z) + small.xy * 0.6;
        nWorld = normalize(nWorld + vec3(bump.x, 0.0, -bump.y) * (1.0 - 0.6 * thin) * smoothstep(0.3, 0.8, nWorld.y));
        vec3 n = normalize(mat3(viewMatrix) * nWorld);
        float lit = smoothstep(-0.05, 0.4, dot(n, uLight));
        vec3 c = mix(uShadow, uColor, lit);
        c = mix(c, uShadow, smoothstep(0.45, 0.75, big.z) * 0.5 * (1.0 - thin)); // creases between the lumps
        // Where the foam thins out it opens into lacy bubbles you can see the water through
        float pore = 1.0 - smoothstep(0.08, 0.13, small.z);
        c = mix(c, uPore, pore * 0.3);
        float hole = 1.0 - smoothstep(0.34, 0.4, small.z);   // inside a bubble
        float ring = smoothstep(0.26, 0.34, small.z) * hole;  // its film
        float alpha = mix(1.0, mix(0.12, 1.0, max(1.0 - hole, ring)), thin);
        alpha *= smoothstep(uEdge, uEdge + 0.06, d);          // soft outline
        gl_FragColor = vec4(c * uBright, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  const surface = new THREE.Mesh(geo, mat);
  surface.position.copy(ctx.b((bd.minX + bd.maxX) / 2, (bd.minY + bd.maxY) / 2, ctx.z + 0.005));
  surface.renderOrder = 2;
  ctx.scene.add(surface);

  const clear = new THREE.Color();
  let drawn = 0;
  return {
    drawn: () => drawn,
    update() {
      const P = ctx.foam.puffs;
      P.forEach((p, i) => {
        const r = p.shown * (1 + 0.2 * p.squish) * (1 + 0.04 * Math.sin(ctx.foam.t * 1.3 + p.seed * 20));
        splatPos[i * 3] = ((p.x - bd.minX) / W) * 2 - 1;
        splatPos[i * 3 + 1] = ((p.y - bd.minY) / H) * 2 - 1;
        splatSize[i] = (2 * 1.65 * r / W) * texW; // the blob's reach; the surface edge lands near r
      });
      splatGeo.setDrawRange(0, P.length);
      drawn = P.length;
      splatGeo.attributes.position.needsUpdate = true;
      splatGeo.attributes.size.needsUpdate = true;
    },
    beforeRender() {
      // Re-draw the density only for frames that are shown, not every simulation step
      const r = ctx.renderer;
      const prevTarget = r.getRenderTarget();
      const prevAlpha = r.getClearAlpha();
      r.getClearColor(clear);
      r.setRenderTarget(rt);
      r.setClearColor(0x000000, 0);
      r.clear(true, false, false);
      r.render(splatScene, splatCam);
      r.setRenderTarget(prevTarget);
      r.setClearColor(clear, prevAlpha);
    },
  };
}

// --- C: airy bubbles ---------------------------------------------------------------------------

function bubblesView(ctx: Ctx, show: Filter = all): FoamView {
  const MAX_PER = 12;
  const mat = new THREE.ShaderMaterial({
    name: "foam-bubbles",
    transparent: true,
    depthWrite: false,
    vertexShader: softVertex,
    fragmentShader: /* glsl */ `
      uniform vec3 uLight, uHalf;
      varying vec3 vNormal;
      void main() {
        vec3 n = normalize(vNormal);
        float fres = 1.0 - abs(n.z);
        // Thin soap film: clear in the middle, a white rim with a faint rainbow sheen
        vec3 sheen = 0.5 + 0.5 * cos(6.2832 * (fres * 1.3 + vec3(0.0, 0.33, 0.67)));
        vec3 c = mix(vec3(1.0), sheen, 0.3 * smoothstep(0.3, 0.8, fres));
        float a = 0.08 + 0.75 * pow(fres, 2.5);
        float spec = smoothstep(0.965, 0.975, dot(n, uHalf));
        float spec2 = smoothstep(0.985, 0.99, dot(n, normalize(vec3(0.3, -0.2, 1.0)))) * 0.6;
        c = mix(c, vec3(1.0), max(spec, spec2));
        a = max(a, max(spec, spec2) * 0.95);
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }
    `,
    uniforms: { uLight: { value: L_CAM }, uHalf: { value: H_CAM } },
  });
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 16, 10), mat, FOAM.maxCount * MAX_PER);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  ctx.scene.add(mesh);
  // Each puff's bubble layout comes from its seed, so a puff keeps its look as it drifts
  const layouts = new Map<number, { x: number; y: number; s: number; h: number }[]>();
  const layout = (seed: number) => {
    const key = Math.round(seed * 1e6);
    let l = layouts.get(key);
    if (!l) {
      const rand = mulberry32(key);
      l = Array.from({ length: MAX_PER }, (_, i) => {
        // Packed in a sunflower spiral: bigger in the middle, smaller round the edge
        const k = (i + 0.5) / MAX_PER, a = i * 2.39996 + rand() * 0.6;
        const rad = Math.sqrt(k) * 0.95;
        return { x: Math.cos(a) * rad, y: Math.sin(a) * rad, s: (0.5 - 0.22 * k) * (0.8 + 0.4 * rand()), h: rand() };
      });
      layouts.set(key, l);
    }
    return l;
  };
  return {
    update() {
      const t = ctx.foam.t;
      let n = 0;
      for (const p of ctx.foam.puffs) {
        if (!show(p)) continue;
        if (layouts.size > 400) layouts.clear();
        const many = Math.min(MAX_PER, Math.round(3 + 9 * (p.shown / FOAM.maxR) ** 2));
        const l = layout(p.seed);
        for (let i = 0; i < many; i++) {
          const q = l[i];
          const r = p.shown * 1.15;
          const jig = 1 + 0.05 * Math.sin(t * (2 + q.h * 2) + q.h * 30);
          mesh.setMatrixAt(n++, placePuff(ctx, p.x + q.x * r, p.y + q.y * r, r * q.s * jig, p.squish, q.h, t, 0.85 - 0.25 * q.h));
        }
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    },
    drawn: () => mesh.count,
  };
}

// --- Pops: a flash ring and a spray of droplets where a bubble cluster burst ---------------------

function popsView(ctx: Ctx): FoamView {
  const MAX = 12, DROPS = 10;
  const ringGeo = new THREE.RingGeometry(0.72, 1, 40).rotateX(-Math.PI / 2);
  const rings = Array.from({ length: MAX }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: "#FFFFFF", transparent: true, depthWrite: false }));
    m.visible = false;
    m.renderOrder = 3;
    ctx.scene.add(m);
    return m;
  });
  const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({ color: "#FFFFFF" }), MAX * DROPS);
  drops.frustumCulled = false;
  ctx.scene.add(drops);
  return {
    update() {
      const pops = ctx.foam.pops.slice(-MAX);
      let n = 0;
      rings.forEach((m, i) => {
        const q = pops[i];
        m.visible = !!q;
        if (!q) return;
        const k = q.age / FOAM.popLife; // 0..1
        const z = ctx.z + (ctx.rise?.(q.x, q.y) ?? 0);
        m.position.copy(ctx.b(q.x, q.y, z + 0.01));
        m.scale.setScalar(q.r * (1.1 + 2.4 * Math.sqrt(k)));
        (m.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k) * (1 - k);
        // Droplets fly out and up, then fall back
        const rand = mulberry32(Math.round(q.x * 1000 + q.y * 7919));
        for (let j = 0; j < DROPS; j++) {
          const a = (j / DROPS) * Math.PI * 2 + rand() * 0.5, sp = 0.9 + rand() * 0.8;
          const t = q.age;
          const out = q.r * 0.6 + sp * t;
          const up = (1.4 + rand()) * t - 6 * t * t;
          if (up < -0.02) continue;
          dummy.position.copy(ctx.b(q.x + Math.cos(a) * out, q.y + Math.sin(a) * out, z + 0.05 + up));
          dummy.rotation.set(0, 0, 0);
          dummy.scale.setScalar(0.055 * (1 - 0.5 * k));
          dummy.updateMatrix();
          drops.setMatrixAt(n++, dummy.matrix);
        }
      });
      drops.count = n;
      drops.instanceMatrix.needsUpdate = true;
    },
    drawn: () => 0, // a passing effect, not foam
  };
}

// --- The old look: white cel balls ---------------------------------------------------------------

function ballsView(ctx: Ctx): FoamView {
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 12), celMaterial("bubble"), FOAM.maxCount);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  ctx.scene.add(mesh);
  return {
    update() {
      ctx.foam.puffs.forEach((p, i) => mesh.setMatrixAt(i, placePuff(ctx, p.x, p.y, p.shown * 0.5, p.squish, p.seed, ctx.foam.t, 0.75)));
      mesh.count = ctx.foam.puffs.length;
      mesh.instanceMatrix.needsUpdate = true;
    },
    drawn: () => mesh.count,
  };
}
