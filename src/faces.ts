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

export const HEADS: Partial<Record<string, HeadSpec>> = {
  dad: {
    centre: [0, -0.01, 1.62],
    radii: [0.175, 0.17, 0.2],
    draw(ctx, at, px) {
      for (const s of [-1, 1]) {
        // Cheeks: soft blush under the glasses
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
};

const PHI_SPAN = 1.7; // how far round the head the face shell reaches (radians)
const THETA_START = 0.75, THETA_SPAN = 1.25; // from the crown down past the chin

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
