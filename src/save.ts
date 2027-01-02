/**
 * What the game remembers between visits, all in one place in the browser: which goals are done, how long each level
 * has been played, and whether the sound is off. Nothing leaves the device. (The slide's and the pool's best scores, and
 * the pool's chains, still have places of their own.)
 */
const KEY = "duck-save";

export interface Save {
  /** By level: the goals done, in the order they were, with the seconds played there at the time. */
  goals: Record<string, Record<string, number>>;
  /** By level: the goal picked to go for ("" = none, just playing). */
  picked: Record<string, string>;
  /** By level, then by day (2026-12-27): seconds played. */
  played: Record<string, Record<string, number>>;
  /** Goals whose rubber ducks have been seen in the bath: any others drop in on the next visit. */
  bath: string[];
  /** The sound is turned off. */
  muted?: boolean;
  /** The water slide: whether the first one has been ridden to the end, and the best score on the slide of the day, with its day. */
  slide?: { ridden: boolean; day: string; best: number };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
/** The entries that are what they should be; anything else is left out. */
const only = <T>(v: unknown, read: (v: unknown) => T | undefined): Record<string, T> =>
  Object.fromEntries(Object.entries(isRecord(v) ? v : {}).flatMap(([k, x]) => { const good = read(x); return good === undefined ? [] : [[k, good]]; }));
const seconds = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined);

/** Reads what was kept, whatever state it's in. */
export function saveFrom(kept: string | null): Save {
  let v: unknown;
  try { v = JSON.parse(kept ?? "{}"); } catch { /* spoilt: start afresh */ }
  const s = isRecord(v) ? v : {};
  return {
    goals: only(s.goals, (x) => only(x, seconds)),
    picked: only(s.picked, (x) => (typeof x === "string" ? x : undefined)),
    played: only(s.played, (x) => only(x, seconds)),
    bath: Array.isArray(s.bath) ? s.bath.filter((x) => typeof x === "string") : [],
    ...(s.muted === true ? { muted: true } : {}),
    ...(isRecord(s.slide) ? { slide: { ridden: s.slide.ridden === true, day: typeof s.slide.day === "string" ? s.slide.day : "", best: seconds(s.slide.best) ?? 0 } } : {}),
  };
}

// (private windows may refuse to keep anything: then every visit starts afresh)
export function loadSave(): Save { try { return saveFrom(localStorage.getItem(KEY)); } catch { return saveFrom(null); } }
/** Change what's kept. Read again first, as another tab may have changed it since. */
export function changeSave(change: (save: Save) => void) {
  const save = loadSave();
  change(save);
  try { localStorage.setItem(KEY, JSON.stringify(save)); } catch { /* not kept */ }
}

export const playedIn = (save: Save, level: string) => Object.values(save.played[level] ?? {}).reduce((sum, s) => sum + s, 0);
