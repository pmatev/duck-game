/**
 * The game's levels, in playing order: the one list the level menu and main.ts share. A new level needs an entry here,
 * a line in startLevel.ts and a picture (node scripts/level-pictures.mjs); docs/new-level.md has the whole list.
 */
export interface LevelInfo {
  /** Its name in the address (?level=pipes) and of its picture (public/levels/pipes.jpg). */
  id: string;
  title: string;
  blurb: string;
}

export const LEVELS: readonly LevelInfo[] = [
  { id: "bath", title: "The bath", blurb: "Make waves and pull the plug" },
  { id: "pipes", title: "The pipes", blurb: "Ride the water, catch the buttons" },
  { id: "kitchen", title: "The kitchen", blurb: "Flood the sink and surf the counter" },
  { id: "garden", title: "The garden", blurb: "Take the ducklings home to Mum" },
  { id: "slide", title: "The water slide", blurb: "Loops, jumps and a big splash" },
  { id: "pool", title: "The swimming pool", blurb: "Pull the plugs and play with the whirlpools" },
];

/** The level an address asks for; the bath if it names none, or one that doesn't exist. */
export function levelFrom(params: URLSearchParams): string {
  return LEVELS.find((l) => l.id === params.get("level"))?.id ?? "bath";
}

/** The address (its query) that starts a level from its beginning, keeping the settings that aren't about where you are. */
export function levelSearch(search: string, id: string): string {
  const next = new URLSearchParams(search);
  next.delete("from"); // (which level's ending led here: only for the fade in)
  next.delete("view"); // (?view= wins over ?level=)
  next.delete("slide"); // (which water slide: coming back to it later is a new one)
  if (id === "bath") next.delete("level");
  else next.set("level", id);
  return next.toString();
}

/** The address that carries on into a level from the end of another (`from`), keeping the rest of it: test mode, water... */
export function onwardSearch(search: string, id: string, from: string): string {
  const next = new URLSearchParams(search);
  next.delete("view"); // (?view= wins over ?level=)
  next.delete("slide"); // (which water slide)
  next.set("level", id);
  next.set("from", from);
  return next.toString();
}

/** Which card is picked after a step across or down a grid `columns` wide; stays put at the edges. */
export function stepPick(at: number, dx: number, dy: number, columns: number, count: number): number {
  if (dx) {
    const to = at + dx;
    return to >= 0 && to < count && Math.floor(to / columns) === Math.floor(at / columns) ? to : at;
  }
  const to = at + dy * columns;
  return to >= 0 && to < count ? to : at;
}
