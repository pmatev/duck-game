/**
 * Drawn-on faces: eyes, brows, mouth and cheeks painted onto a canvas and laid over the front
 * of a character's head as a thin shell, instead of modelled bumps. Being a picture, a face can
 * later swap expressions (blink, happy, surprised) just by redrawing.
 *
 * Head sizes match art/scenes/npc_sculpt.py (metres, Blender axes: Z up, -Y is the face).
 */
import * as THREE from "three";
import { PALETTE } from "./style";

interface HeadSpec {
  /** Centre and radii of the head ellipsoid, Blender axes, metres. */
  centre: [number, number, number];
  radii: [number, number, number];
  /** Paints the face. `at(x, z)` maps a point on the head (metres, Blender x and z) to canvas pixels; `px(m)` converts metres to pixels. */
  draw(ctx: CanvasRenderingContext2D, at: (x: number, z: number) => [number, number], px: (m: number) => number): void;
}

const INK = PALETTE.eye;

type At = (x: number, z: number) => [number, number];

function blush(ctx: CanvasRenderingContext2D, at: At, px: (m: number) => number, x: number, z: number, r: number, rgb = "217, 112, 98", a = 0.45) {
  const [cx, cy] = at(x, z);
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, px(r));
  g.addColorStop(0, `rgba(${rgb}, ${a})`);
  g.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, px(r), 0, Math.PI * 2); ctx.fill();
}

/** Tall oval eye with a white catch-light. */
function eye(ctx: CanvasRenderingContext2D, at: At, px: (m: number) => number, x: number, z: number, w: number, h: number) {
  const [ex, ey] = at(x, z);
  ctx.fillStyle = INK;
  ctx.beginPath(); ctx.ellipse(ex, ey, px(w), px(h), 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath(); ctx.arc(ex - px(w * 0.38), ey - px(h * 0.36), px(w * 0.32), 0, Math.PI * 2); ctx.fill();
}

/** A curved stroke through three head points (brows, mouths). `bend` pushes the middle down (+) or up (-), in metres. */
function stroke(ctx: CanvasRenderingContext2D, at: At, px: (m: number) => number, pts: [number, number][], width: number, colour: string, bend = 0) {
  const [[x0, y0], [x1, y1], [x2, y2]] = pts.map(([x, z]) => at(x, z));
  ctx.strokeStyle = colour;
  ctx.lineWidth = px(width);
  ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(x1, y1 + px(bend), x2, y2); ctx.stroke();
}

export const HEADS: Partial<Record<string, HeadSpec>> = {
  dad: {
    centre: [0, -0.01, 1.62],
    radii: [0.175, 0.17, 0.2],
    draw(ctx, at, px) {
      for (const s of [-1, 1]) {
        // Cheeks: soft blush on the cheeks
        const [cx, cy] = at(s * 0.085, 1.565);
        const blush = ctx.createRadialGradient(cx, cy, 0, cx, cy, px(0.03));
        blush.addColorStop(0, "rgba(217, 112, 98, 0.45)");
        blush.addColorStop(1, "rgba(217, 112, 98, 0)");
        ctx.fillStyle = blush;
        ctx.beginPath(); ctx.arc(cx, cy, px(0.03), 0, Math.PI * 2); ctx.fill();
        // Eyes: tall ovals with a highlight
        const [ex, ey] = at(s * 0.066, 1.63);
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.ellipse(ex, ey, px(0.016), px(0.025), 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath(); ctx.arc(ex - px(0.006), ey - px(0.009), px(0.005), 0, Math.PI * 2); ctx.fill();
        // Brows: one confident stroke, slightly raised at the outer end
        const [b0x, b0y] = at(s * 0.04, 1.682), [b1x, b1y] = at(s * 0.072, 1.692), [b2x, b2y] = at(s * 0.1, 1.684);
        ctx.strokeStyle = PALETTE.hairDad;
        ctx.lineWidth = px(0.011);
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(b0x, b0y); ctx.quadraticCurveTo(b1x, b1y - px(0.006), b2x, b2y); ctx.stroke();
      }
      // Mouth: a small friendly smile
      const [m0x, m0y] = at(-0.026, 1.545), [m1x, m1y] = at(0, 1.533), [m2x, m2y] = at(0.026, 1.545);
      ctx.strokeStyle = INK;
      ctx.lineWidth = px(0.007);
      ctx.beginPath(); ctx.moveTo(m0x, m0y); ctx.quadraticCurveTo(m1x, m1y + px(0.01), m2x, m2y); ctx.stroke();
    },
  },
  pip: {
    centre: [0, 0, 0.95],
    radii: [0.18, 0.17, 0.185],
    draw(ctx, at, px) {
      for (const s of [-1, 1]) {
        blush(ctx, at, px, s * 0.095, 0.895, 0.032, "226, 110, 100", 0.5);
        for (const [dx, dz] of [[0.0, 0.0], [0.015, 0.008], [0.012, -0.01]]) {  // a few freckles
          const [fx, fy] = at(s * (0.09 + dx), 0.915 + dz);
          ctx.fillStyle = "rgba(120, 70, 50, 0.55)";
          ctx.beginPath(); ctx.arc(fx, fy, px(0.0035), 0, Math.PI * 2); ctx.fill();
        }
        eye(ctx, at, px, s * 0.064, 0.952, 0.019, 0.028);
        // Brows: short and high, so Pip always looks a little delighted
        stroke(ctx, at, px, [[s * 0.042, 1.004], [s * 0.065, 1.012], [s * 0.088, 1.006]], 0.01, PALETTE.hairPip, -0.005);
      }
      // A big open grin
      const [m0x, m0y] = at(-0.03, 0.875), [m2x, m2y] = at(0.03, 0.875), [, mby] = at(0, 0.848);
      ctx.fillStyle = INK;
      ctx.beginPath(); ctx.moveTo(m0x, m0y); ctx.quadraticCurveTo((m0x + m2x) / 2, m0y - px(0.004), m2x, m2y);
      ctx.quadraticCurveTo((m0x + m2x) / 2, mby + px(0.012), m0x, m0y); ctx.fill();
      ctx.fillStyle = "#E07A7A";
      ctx.beginPath(); ctx.ellipse((m0x + m2x) / 2, mby + px(0.002), px(0.012), px(0.006), 0, 0, Math.PI * 2); ctx.fill();
    },
  },
  grandma: {
    centre: [0, 0, 1.25],
    radii: [0.17, 0.16, 0.175],
    draw(ctx, at, px) {
      for (const s of [-1, 1]) {
        blush(ctx, at, px, s * 0.085, 1.195, 0.032, "222, 120, 130", 0.5);
        // Smiling, crinkled eyes: little upward arcs instead of ovals
        stroke(ctx, at, px, [[s * 0.047, 1.25], [s * 0.062, 1.265], [s * 0.077, 1.25]], 0.009, INK, -0.008);
        // Laughter lines at the outer corners
        stroke(ctx, at, px, [[s * 0.092, 1.262], [s * 0.098, 1.255], [s * 0.1, 1.247]], 0.004, "rgba(110, 60, 45, 0.6)");
        // Soft, arched silver brows above the glasses
        stroke(ctx, at, px, [[s * 0.035, 1.302], [s * 0.062, 1.316], [s * 0.09, 1.304]], 0.009, "#9C9CAE", -0.006);
      }
      stroke(ctx, at, px, [[-0.03, 1.17], [0, 1.158], [0.03, 1.17]], 0.007, INK, 0.012);
    },
  },
  biscuit: {
    centre: [0, -0.46, 0.67],
    radii: [0.16, 0.15, 0.15],
    draw(ctx, at, px) {
      for (const s of [-1, 1]) {
        eye(ctx, at, px, s * 0.072, 0.71, 0.021, 0.027);
        // Worried-hopeful puppy brows: soft darker tufts, raised at the inner end
        stroke(ctx, at, px, [[s * 0.045, 0.765], [s * 0.065, 0.762], [s * 0.09, 0.752]], 0.014, "#A8703F", -0.004);
      }
    },
  },
  duchess: {
    centre: [0, -0.06, 0.42],
    radii: [0.085, 0.074, 0.072],
    draw(ctx, at, px) {
      for (const s of [-1, 1]) {
        // Half-closed, unimpressed eyes: a green almond under a heavy, straight lid
        const [ex, ey] = at(s * 0.03, 0.432);
        ctx.fillStyle = "#9FC46A";
        ctx.beginPath(); ctx.ellipse(ex, ey + px(0.002), px(0.018), px(0.009), s * -0.15, 0, Math.PI); ctx.fill();
        ctx.fillStyle = INK;
        ctx.beginPath(); ctx.ellipse(ex, ey + px(0.004), px(0.0025), px(0.007), 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = INK;
        ctx.lineWidth = px(0.005);
        ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(ex - px(0.02), ey + px(0.002 * s)); ctx.lineTo(ex + px(0.02), ey - px(0.002 * s)); ctx.stroke();
      }
    },
  },
};

const PHI_SPAN = 1.7; // how far round the head the face shell reaches (radians)
const THETA_START = 0.75, THETA_SPAN = 1.6; // from the crown down past the chin

/** A thin shell over the front of the head carrying the painted face, in glTF/three model space (metres). */
export function makeDrawnFace(name: string): THREE.Mesh | null {
  const spec = HEADS[name];
  if (!spec) return null;
  const [rx, ry, rz] = spec.radii;
  const W = 512, H = 512;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  // Head point (Blender x, z) -> angles on the shell -> canvas pixels
  const at = (x: number, z: number): [number, number] => {
    const theta = Math.acos(THREE.MathUtils.clamp((z - spec.centre[2]) / rz, -1, 1));
    const phi = Math.asin(THREE.MathUtils.clamp((x - spec.centre[0]) / (rx * Math.sin(theta)), -1, 1));
    return [W * (0.5 + phi / PHI_SPAN), H * ((theta - THETA_START) / THETA_SPAN)];
  };
  const px = (m: number) => (m / (rx * PHI_SPAN)) * W;
  spec.draw(ctx, at, px);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const geo = new THREE.SphereGeometry(1, 64, 48, Math.PI / 2 - PHI_SPAN / 2, PHI_SPAN, THETA_START, THETA_SPAN);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  // Slightly proud of the skin so it never flickers; Blender (x, y, z) -> glTF (x, z, -y)
  mesh.scale.set(rx * 1.004, rz * 1.004, ry * 1.004);
  mesh.position.set(spec.centre[0], spec.centre[2], -spec.centre[1]);
  mesh.renderOrder = 2;
  mesh.name = `${name}-face`;
  return mesh;
}
