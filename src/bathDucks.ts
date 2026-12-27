/**
 * The rubber ducks won for goals: one for each, floating in a row along the far side of the bath. They are toys, not
 * alive. They go with the water and get nudged out of the way, and wander back to their places. One that's new since the
 * last visit drops in with a plop. Plain code; src/bathDucksView.ts draws them.
 */
import type { FlowAt } from "./floaters";
import { POOL_GOALS, type PoolGoal } from "./poolGoals";
import type { Save } from "./save";
import type { Bounds } from "./sim";
import type { PaletteKey } from "./style";
import { angleTo } from "./sums";

export const ROW = {
  /** Between neighbours, and from the far side to the row (units). */
  gap: 0.66, side: 0.42,
  /** Which way they face at home (radians): out into the bath. */
  face: -0.9,
  /** Size of one, and of the player's duck and a living duckling, for nudging. */
  size: 0.22, duck: 0.62, duckling: 0.32,
  /** How quickly they take up the water's flow (per second), and how fast they drift home (units/s). */
  ease: 1.4, home: 0.45,
  /** New ones: seconds before the first and between them, and how high they drop from. */
  wait: 1.2, every: 0.45, high: 3.2, gravity: 14,
} as const;

/** What a duck wears or carries (src/bathDucksView.ts makes them). */
export type Extra = "ring" | "bowl" | "cap" | "nightcap" | "chick" | "propeller" | "sailor" | "handle" | "crown";

/** What each goal's duck looks like: the easy ones are plain, the tricky ones have something on, the hardest are bronze, silver and gold. */
export const DUCKS: Record<PoolGoal, { body: PaletteKey; extra?: Extra }> = {
  feed: { body: "orange" }, pop: { body: "coldTap" }, burp: { body: "bubble" }, fling: { body: "hotTap" },
  three: { body: "leaf" }, baby: { body: "cup" }, lilo: { body: "soap" }, dive: { body: "teal" },
  ring: { body: "leaf", extra: "ring" }, feast: { body: "cup", extra: "bowl" }, strike: { body: "bubble", extra: "cap" }, bowl: { body: "soap", extra: "nightcap" },
  line: { body: "teal", extra: "chick" }, far: { body: "orange", extra: "propeller" }, whirls: { body: "coldTap", extra: "sailor" }, giant: { body: "plug", extra: "handle" },
  bank: { body: "pot" }, quick: { body: "chrome" }, banquet: { body: "bell" }, bullseye: { body: "bell", extra: "crown" },
};

/** Goals with a duck in the bath, easiest first. */
export const wonDucks = (save: Save): PoolGoal[] => POOL_GOALS.map((g) => g.id).filter((id) => id in (save.goals.pool ?? {}));

export interface BathDuck { id: PoolGoal; homeX: number; homeY: number; x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number; starts: number; state: "waiting" | "falling" | "afloat" }

export class BathDucks {
  t = 0;
  readonly ducks: BathDuck[];
  /** Ducks that landed on the water this step. */
  landed: BathDuck[] = [];

  /** `seen`: those that were there on an earlier visit. `wait`: seconds before the first new one drops in. */
  constructor(private readonly bounds: Bounds, ids: readonly PoolGoal[], seen: ReadonlySet<string>, wait: number = ROW.wait) {
    let fresh = 0;
    const mid = (bounds.minX + bounds.maxX) / 2, homeY = bounds.maxY - ROW.side;
    this.ducks = ids.map((id, i) => {
      const homeX = mid + ROW.gap * (i - (ids.length - 1) / 2), old = seen.has(id);
      return { id, homeX, homeY, x: homeX, y: homeY, z: old ? 0 : ROW.high, vx: 0, vy: 0, vz: 0, turn: ROW.face, starts: old ? 0 : wait + ROW.every * fresh++, state: old ? "afloat" : "waiting" };
    });
  }

  /** `movers`: the player's duck and the living ducklings that are on the water, with their sizes. */
  step(dt: number, movers: readonly { x: number; y: number; size: number }[], flowAt: FlowAt) {
    this.landed = [];
    // In small steps, and never far at once: a page that was hidden for a while picks up where it was
    for (let left = Math.min(Math.max(dt, 0), 0.1); left > 1e-6; left -= 1 / 60) this.move(Math.min(left, 1 / 60), movers, flowAt);
  }

  private move(dt: number, movers: readonly { x: number; y: number; size: number }[], flowAt: FlowAt) {
    this.t += dt;
    for (const k of this.ducks) {
      if (k.state === "waiting" && this.t >= k.starts) k.state = "falling";
      if (k.state === "falling") {
        k.vz -= ROW.gravity * dt;
        k.z += k.vz * dt;
        if (k.z <= 0) { k.z = k.vz = 0; k.state = "afloat"; this.landed.push(k); }
      } else if (k.state === "afloat") this.float(k, dt, movers, flowAt);
    }
  }

  private float(k: BathDuck, dt: number, movers: readonly { x: number; y: number; size: number }[], flowAt: FlowAt) {
    const flow = flowAt(k.x, k.y), hx = k.homeX - k.x, hy = k.homeY - k.y, away = Math.hypot(hx, hy), pull = away > 0.02 ? (ROW.home * Math.min(1, away)) / away : 0, ease = 1 - Math.exp(-ROW.ease * dt);
    k.vx += (flow.flowX + hx * pull - k.vx) * ease; k.vy += (flow.flowY + hy * pull - k.vy) * ease;
    // Turned a little by going sideways, and round to face out again at home
    k.turn += (angleTo(ROW.face, k.turn) * Math.max(0, 1 - away) + 0.5 * (k.vx * Math.sin(k.turn) - k.vy * Math.cos(k.turn))) * dt;
    const apart = (o: { x: number; y: number }, size: number, firm: number) => {
      const dx = k.x - o.x, dy = k.y - o.y, r = Math.hypot(dx, dy) || 0.01, over = size - r;
      if (over <= 0) return;
      const out = Math.min(over, 6 * dt);
      k.x += (dx / r) * out; k.y += (dy / r) * out;
      k.vx += (dx / r) * over * firm * dt; k.vy += (dy / r) * over * firm * dt;
    };
    for (const o of movers) apart(o, o.size + ROW.size, 14);
    for (const o of this.ducks) if (o !== k && o.state === "afloat") apart(o, 2 * ROW.size, 6);
    const b = this.bounds, m = ROW.size;
    k.x = Math.min(b.maxX - m, Math.max(b.minX + m, k.x + k.vx * dt));
    k.y = Math.min(b.maxY - m, Math.max(b.minY + m, k.y + k.vy * dt));
  }
}
