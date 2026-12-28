/**
 * The levels' on-screen notes. Part of the level kit (docs/level-kit.md): use these instead of making them again.
 * So far: the strip at the bottom that says how to play. The goal note is in goalNote.ts; the counts are still in each level's own file.
 */

/** The paper the strip is printed on. */
const STRIP = { background: "rgba(255,248,236,0.88)", color: "#6b5546", padding: "5px 11px", borderRadius: "8px", fontSize: "13px" };

/** Say how to play in the strip at the bottom: `touch` on a phone or tablet, `keys` with a keyboard. */
export function showHint(words: { touch: string; keys: string }) {
  const hint = document.getElementById("hint");
  if (!hint) return;
  Object.assign(hint.style, STRIP);
  hint.textContent = matchMedia("(pointer: coarse)").matches ? words.touch : words.keys;
}
