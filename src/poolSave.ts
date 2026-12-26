/** Which chains are off the giant plug, kept in the browser so that the swimming pool can be won over several visits. */
import type { PlugName } from "./pool";

const KEY = "duck-pool-chains", CHAINS: readonly PlugName[] = ["red", "yellow", "green", "blue"];

/** Reads what was kept; anything that isn't a chain is left out. */
export function chainsFrom(kept: string | null): PlugName[] {
  try {
    const list: unknown = JSON.parse(kept ?? "[]");
    return Array.isArray(list) ? CHAINS.filter((name) => list.includes(name)) : [];
  } catch { return []; }
}

// (private windows may refuse to keep anything: then every visit starts with all four chains on)
export function loadChains(): PlugName[] { try { return chainsFrom(localStorage.getItem(KEY)); } catch { return []; } }
export function saveChains(off: Iterable<PlugName>) { try { localStorage.setItem(KEY, JSON.stringify([...off])); } catch { /* not kept */ } }
